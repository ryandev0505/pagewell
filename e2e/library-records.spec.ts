// What the library keeps of the reader's books: what was read and when, which can't be read, and
// the order of the collections.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { expect, Locator, Page, test } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { FIXTURES, importFixtures, Launched, launchApp, openReader } from './launch'

const YEAR = String(new Date().getFullYear())

const idOf = (library: Page, title: string): Promise<string> =>
  library.evaluate(async (part) => (await window.folio.getLibrary()).books.find((b) => b.title.includes(part))!.id, title)

/** Chooses a command from the menu of a book, or of the books selected with it. */
async function choose(library: Page, id: string, command: string): Promise<void> {
  await library.locator(`.book-tile[data-book-id="${id}"]`).click({ button: 'right' })
  await library.locator('.menu-item', { hasText: command }).click()
}

test.describe.serial('books read before, and books removed', () => {
  let ctx: Launched
  let toast: Locator
  let years: Locator
  const shelf = (heading: string): Locator => years.filter({ has: ctx.library.locator('h2', { hasText: heading }) }).locator('.book-tile')

  test.beforeAll(async () => {
    ctx = await launchApp(undefined, { PAGEWELL_IMPORT_PATHS: JSON.stringify([join(FIXTURES, 'alice.epub')]) })
    toast = ctx.library.locator('.toast')
    years = ctx.library.locator('.timeline-year')
    await importFixtures(ctx.library, ['alice.epub', 'sample.pdf', 'hongloumeng.txt'])
    // half an hour of Alice; the others were never opened
    await ctx.library.evaluate(async () => {
      const alice = (await window.folio.getLibrary()).books.find((b) => b.title.includes('Alice'))!
      window.folio.addReadingTime(1800, alice.id)
      await window.folio.updateBook(alice.id, { lastOpenedAt: Date.now(), progress: 0.7 })
    })
  })
  test.afterAll(async () => ctx?.app.close())

  test('only the books read here count this year; the guess is told, and turned round with one click', async () => {
    const { library } = ctx
    const alice = await idOf(library, 'Alice')
    const pdf = await idOf(library, 'Sample PDF')
    await library.click('nav >> text="全部"')
    await expect(library.locator('.book-tile')).toHaveCount(3)
    await library.keyboard.press('Control+a')
    await expect(library.locator('.book-tile.selected')).toHaveCount(3)
    await choose(library, alice, '標示為已讀完')
    await expect(toast).toContainText('2 本書記為以前讀過，不計入今年')
    await expect(toast).toContainText("《Alice's Adventures in Wonderland》記為今天讀完")
    // (a book that is read isn't a new one)
    await expect(library.locator('.book-tile .cover-new')).toHaveCount(0)

    await library.click('nav >> text="已讀完"')
    await expect(years.locator('h2')).toHaveText([YEAR, '以前讀過'])
    await expect(shelf(YEAR)).toHaveCount(1)
    await expect(shelf('以前讀過')).toHaveCount(2)
    await library.click('nav >> text="首頁"')
    await expect(library.locator('[data-testid="goal-year"] .goal-main')).toHaveText('1 本，目標 3 本')

    // one more read this year, the guess was wrong: the message's button, and back
    await library.click('nav >> text="已讀完"')
    await library.evaluate((id) => window.folio.updateBook(id, { finished: false }), pdf)
    await library.click('nav >> text="全部"')
    await expect(library.locator(`[data-book-id="${pdf}"] .badge`)).toHaveCount(0)
    await choose(library, pdf, '標示為已讀完')
    await expect(toast).toContainText('《Pagewell Sample PDF》記為以前讀過')
    await toast.getByRole('button', { name: '改為今天讀完' }).click()
    await expect(toast).toContainText('《Pagewell Sample PDF》記為今天讀完')
    await library.click('nav >> text="已讀完"')
    await expect(shelf(YEAR)).toHaveCount(2)
    await choose(library, pdf, '改為以前讀過')
    await expect(shelf('以前讀過')).toHaveCount(2)
  })

  test('a book read before takes the day it is given, and so do several', async () => {
    const { library } = ctx
    const pdf = await idOf(library, 'Sample PDF')
    await toast.getByRole('button', { name: '關閉' }).click()
    await expect(toast).toHaveCount(0)
    await library.click('nav >> text="已讀完"')
    for (const tile of await shelf('以前讀過').all()) await tile.click({ modifiers: ['Control'] })
    await choose(library, pdf, '編輯讀完日期')
    await library.locator('.dialog input[type="date"]').fill('2019-08-03')
    await library.keyboard.press('Enter')
    await expect(years.locator('h2')).toHaveText([YEAR, '2019'])
    await expect(shelf('2019')).toHaveCount(2)
  })

  test('the message leaves a question its buttons, and the focus where it was', async () => {
    const { app, library } = ctx
    // (an open menu closes as the page is told of the new size: none is opened before that)
    const size = async (width: number, height: number): Promise<void> => {
      const told = library.evaluate(() => new Promise<void>((done) => window.addEventListener('resize', () => setTimeout(done, 100), { once: true })))
      await app.evaluate(({ BrowserWindow }, to) => BrowserWindow.getAllWindows()[0].setContentSize(to.width, to.height), { width, height })
      await told
    }
    const before = await library.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    const tile = library.locator(`.book-tile[data-book-id="${await idOf(library, 'Alice')}"]`)
    const mark = async (as: 'finished' | 'unfinished'): Promise<void> => {
      await tile.focus()
      await library.keyboard.press('Shift+F10')
      await expect(library.locator('.menu-item').nth(1)).toHaveText(`Mark as ${as}`)
      for (const key of ['ArrowDown', 'ArrowDown', 'Enter']) await library.keyboard.press(key)
      await expect(tile.locator('.badge')).toHaveCount(as === 'finished' ? 1 : 0)
    }
    await library.evaluate(() => window.folio.updateSettings({ language: 'en' }))
    await library.click('nav >> text="Library"')
    await size(760, 500)
    await mark('unfinished')
    await mark('finished')
    await expect(toast).toContainText('is marked as finished today')
    // the question would have it over Remove and Cancel
    await tile.focus()
    await library.keyboard.press('Delete')
    await expect(library.locator('.dialog')).toBeVisible()
    // (sooner than it would go by itself)
    await expect(toast).toHaveCount(0, { timeout: 3000 })
    await library.keyboard.press('Escape')
    await expect(tile).toBeFocused()

    // closed with its own button, and gone by itself while one has the focus
    for (const close of [true, false]) {
      await mark('unfinished')
      await mark('finished')
      const button = toast.getByRole('button', { name: close ? 'Close' : 'Change to read before' })
      await button.focus()
      if (close) await library.keyboard.press('Enter')
      await expect(toast).toHaveCount(0, { timeout: close ? 3000 : 20_000 })
      await expect(tile).toBeFocused()
    }
    await library.evaluate(() => window.folio.updateSettings({ language: 'zh-TW' }))
    await size(before.width, before.height)
  })

  test('a book read before that is read to its end here, or listened to, is finished today', async () => {
    const { app, library } = ctx
    const dir = mkdtempSync(join(tmpdir(), 'pagewell-e2e-again-'))
    const path = join(dir, 'Short.txt')
    writeFileSync(path, `Short\n\n${'A line of a short book that goes on for a while, so that it has pages.\n\n'.repeat(160)}`)
    await library.evaluate((p) => window.folio.importFiles([p]), path)
    await importFixtures(library, ['tone-audiobook.wav'])
    const book = (title: string): Promise<{ finished: boolean; day: string | null }> =>
      library.evaluate(async (part) => {
        const { finished, finishedAt } = (await window.folio.getLibrary()).books.find((b) => b.title.includes(part))!
        return { finished, day: finishedAt ? new Date(finishedAt).toDateString() : null }
      }, title)
    const today = { finished: true, day: new Date().toDateString() }
    for (const title of ['Short', 'tone-audiobook']) {
      await library.evaluate((id) => window.folio.markFinished([id]), await idOf(library, title))
      expect(await book(title)).toEqual({ finished: true, day: null })
    }

    const reader = await openReader(app, library, 'Short')
    await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready')
    // (turned as by a reader, page by page, until it is told of)
    await expect
      .poll(async () => {
        await reader.keyboard.press('PageDown')
        return (await book('Short')).day
      }, { intervals: [150], timeout: 60_000 })
      .toBe(today.day)
    await expect(reader.locator('.toast')).toContainText('已加入「已讀完」')
    await reader.close()

    const player = await openReader(app, library, 'tone-audiobook')
    await player.waitForFunction(() => (document.querySelector('audio')?.readyState ?? 0) > 0)
    // (its end, without the sound)
    await player.evaluate(() => document.querySelector('audio')!.dispatchEvent(new Event('ended')))
    await expect.poll(() => book('tone-audiobook')).toEqual(today)
    await expect(player.locator('.toast')).toContainText('已加入「已讀完」')
    await player.close()
    rmSync(dir, { recursive: true, force: true })
    // (these two leave no record: they go as not finished)
    for (const title of ['Short', 'tone-audiobook']) {
      const id = await idOf(library, title)
      await library.evaluate(async (gone) => {
        await window.folio.updateBook(gone, { finished: false })
        await window.folio.removeBooks([gone])
      }, id)
    }
  })

  test('a finished book that is removed counts in its year still, and added again is a new book', async () => {
    const { app, library } = ctx
    const dialog = library.locator('.dialog')
    const records = library.locator('.removed-read li')
    const goal = library.locator('[data-testid="goal-year"] .goal-main')
    const remove = async (title: string, year: string): Promise<void> => {
      await library.click('nav >> text="已讀完"')
      await choose(library, await idOf(library, title), '移除…')
      await expect(dialog).toContainText(`讀完的紀錄會留著，仍計入 ${year} 年。`)
      await dialog.getByRole('button', { name: '移除' }).click()
      await expect(dialog).toHaveCount(0)
    }
    await remove('Alice', YEAR)
    await expect(years.locator('h2')).toHaveText([YEAR, '2019'])
    await expect(shelf(YEAR)).toHaveCount(0)
    await expect(records).toHaveCount(1)
    await expect(records).toContainText("Alice's Adventures in Wonderland")
    await expect(library.locator('.removed-read p')).toHaveText(`讀完後移除的書，仍計入 ${YEAR} 年`)
    // the goal, whose books are drawn, and the review, which has its reading time too
    await library.click('nav >> text="首頁"')
    await expect(goal).toHaveText('1 本，目標 3 本')
    await expect(library.locator('.goal-book .generated-cover')).toHaveCount(1)
    await library.click('[data-testid="open-review"]')
    await expect(library.locator('.review-dialog .rc-colophon')).toContainText('讀畢一冊')
    await expect(library.locator('.review-dialog .rc-colophon')).toContainText("最久《Alice's Adventures in Wonderland》")
    await library.keyboard.press('Escape')

    // added to be read again: unread, and under Continue reading once it is; its record stays
    const [reader] = await Promise.all([app.waitForEvent('window'), library.getByRole('button', { name: '加入書籍' }).click()])
    await reader.close()
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.every((b) => b.metadataReady))).toBe(true)
    const again = await idOf(library, 'Alice')
    await library.evaluate((id) => window.folio.updateBook(id, { progress: 0.2 }), again)
    await expect(library.locator('.continue-shelf .current-book-title')).toContainText('Alice')
    await expect(goal).toHaveText('1 本，目標 3 本')
    // finished again in the same year it counts once, and in another year in each
    await library.evaluate((id) => window.folio.updateBook(id, { finished: true }), again)
    await expect(library.locator('.continue-shelf')).toHaveCount(0)
    await expect(goal).toHaveText('1 本，目標 3 本')
    await library.click('nav >> text="已讀完"')
    await expect(shelf(YEAR)).toHaveCount(1)
    await expect(records).toHaveCount(0)
    await library.evaluate((id) => window.folio.updateBook(id, { finishedAt: new Date(2019, 1, 1).getTime() }), again)
    await expect(shelf('2019')).toHaveCount(3)
    await expect(records).toHaveCount(1)

    // the records are taken out one by one with the keys, which are never lost
    for (const title of ['Alice', 'Sample PDF']) await remove(title, '2019')
    await expect(records).toHaveCount(3)
    for (const left of [2, 1, 0]) {
      const line = left === 2 ? records.first() : records.last()
      const title = (await line.locator('.removed-read-title').textContent())!
      await line.getByRole('button', { name: `刪除《${title}》的讀完紀錄` }).focus()
      await library.keyboard.press('Enter')
      await dialog.getByRole('button', { name: '刪除' }).focus()
      await library.keyboard.press('Enter')
      await expect(records).toHaveCount(left)
      // (the other one of its year, or the page itself in the sidebar)
      await expect(left === 1 ? records.getByRole('button') : library.locator('.nav-item.selected')).toBeFocused()
    }
    await expect(years.locator('h2')).toHaveText(['2019'])
  })

  test('clearing the reading history takes the records along, and says so', async () => {
    const { library } = ctx
    const dialog = library.locator('.dialog')
    const said = '讀完後移除的書，讀完紀錄也會一起刪除'
    const clear = async (): Promise<void> => {
      await library.keyboard.press('Control+,')
      await library.locator('.settings-card', { hasText: '清除閱讀紀錄' }).getByRole('button').click()
      await expect(dialog).toContainText('要清除所有閱讀時間紀錄嗎？')
    }
    await clear()
    await expect(dialog).not.toContainText(said)
    await library.keyboard.press('Escape')
    // (one book of 2019 is left)
    const id = await library.evaluate(async () => (await window.folio.getLibrary()).books[0].id)
    await importFixtures(library, ['sample.pdf'])
    await library.evaluate(async (gone) => {
      const pdf = (await window.folio.getLibrary()).books.find((b) => b.id !== gone)!
      await window.folio.markFinished([pdf.id], 'today')
      await window.folio.removeBooks([gone])
    }, id)
    await library.click('nav >> text="已讀完"')
    await expect(library.locator('.removed-read li')).toHaveCount(1)
    await clear()
    await expect(dialog).toContainText(said)
    await dialog.getByRole('button', { name: '刪除' }).click()
    await library.click('nav >> text="已讀完"')
    await expect(years.locator('h2')).toHaveText([YEAR])
    await expect(shelf(YEAR)).toHaveCount(1)
    await expect(library.locator('.removed-read')).toHaveCount(0)
  })
})

test('a book locked by DRM is added, and the message and its badge say that it cannot be read', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pagewell-e2e-locked-'))
  // as a Kindle book is sold: its text marked as encrypted
  const bytes = readFileSync(join(FIXTURES, 'alice.azw3'))
  bytes.writeUInt16BE(2, bytes.readUInt32BE(78) + 12)
  const path = join(dir, 'Bought.azw3')
  writeFileSync(path, bytes)
  const { app, library } = await launchApp(undefined, { PAGEWELL_IMPORT_PATHS: JSON.stringify([path]) })
  try {
    await importFixtures(library, ['sample.pdf'])
    await library.click('nav >> text="全部"')
    await library.getByRole('button', { name: '加入書籍' }).click()
    await expect(library.locator('.toast')).toHaveText('《Bought》有版權保護（DRM），頁頁無法開啟')
    const tile = library.locator('.book-tile', { hasText: 'Alice' })
    await expect(tile.locator('.badge.locked')).toHaveText('版權保護')
    await expect(tile).toHaveAttribute('aria-label', /版權保護$/)
    await expect(library.locator('.badge')).toHaveCount(1)
    // (one book picked opens, but not one that can't)
    expect(app.windows()).toHaveLength(1)
    await library.evaluate(() => window.folio.updateSettings({ libraryView: 'list' }))
    await expect(library.locator('.bl-row', { hasText: 'Alice' }).locator('.badge.locked')).toBeVisible()
    await library.click('nav >> text="首頁"')
    await expect(library.locator('.shelf-item .badge.locked')).toHaveCount(1)

    // (nor is one picked with it opened in its place: two were picked)
    await library.evaluate(async () => window.folio.removeBooks((await window.folio.getLibrary()).books.map((b) => b.id)))
    await expect(library.locator('.shelf-item')).toHaveCount(0)
    await app.evaluate((_, paths) => (process.env.PAGEWELL_IMPORT_PATHS = paths), JSON.stringify([path, join(FIXTURES, 'sample.pdf')]))
    await library.evaluate(() => window.folio.updateSettings({ libraryView: 'grid' }))
    await library.keyboard.press('Control+o')
    await expect(library.locator('.toast')).toHaveText('已加入 2 本書；《Bought》有版權保護（DRM），頁頁無法開啟')
    await expect(library.locator('.shelf-item', { hasText: 'Alice' }).locator('.badge.locked')).toHaveCount(1)
    expect(await library.evaluate(async () => (await window.folio.getLibrary()).books.map((b) => !!b.lastOpenedAt))).toEqual([false, false])

    // one that was added by an earlier version says so once it was tried
    const id = await idOf(library, 'Alice')
    await library.evaluate((book) => window.folio.updateBook(book, { locked: false }), id)
    await expect(library.locator('.badge.locked')).toHaveCount(0)
    const [reader] = await Promise.all([app.waitForEvent('window'), library.evaluate((book) => window.folio.openBook(book), id)])
    await expect(reader.locator('.reader-overlay.error')).toContainText('這本書有版權保護（DRM）')
    await expect(library.locator('.badge.locked')).toHaveCount(1)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('collections are put in order by dragging, from their menu and with the keys, and stay so', async () => {
  let { app, library, userData } = await launchApp()
  const shelves = (): Locator => library.locator('.nav-scroll .nav-item[draggable="true"]')
  const shelf = (name: string): Locator => shelves().filter({ hasText: name })
  const inOrder = async (...names: string[]): Promise<void> => {
    await expect(shelves()).toHaveText(names)
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).collections.map((c) => c.name))).toEqual(names)
  }
  try {
    await importFixtures(library, ['alice.epub'])
    await library.evaluate(async () => {
      for (const name of ['小說', '歷史', '詩', '散文']) await window.folio.createCollection(name)
    })
    await inOrder('小說', '歷史', '詩', '散文')

    // dropped on the upper half of one it stands above it, on the lower half below
    const { width, height } = (await shelf('小說').boundingBox())!
    await shelf('散文').dragTo(shelf('小說'), { targetPosition: { x: width / 2, y: 4 } })
    await inOrder('散文', '小說', '歷史', '詩')
    await shelf('小說').dragTo(shelf('詩'), { targetPosition: { x: width / 2, y: height - 4 } })
    await inOrder('散文', '歷史', '詩', '小說')
    await expect(library.locator('.drop-above, .drop-below, .dragged')).toHaveCount(0)
    // (a book dropped on one goes into it still)
    await library.click('nav >> text="全部"')
    await library.locator('.book-tile').dragTo(shelf('詩'))
    await shelf('詩').click()
    await expect(library.locator('.book-tile')).toHaveCount(1)
    await inOrder('散文', '歷史', '詩', '小說')

    // its menu, which has no way further at either end
    await shelf('散文').click({ button: 'right' })
    await expect(library.locator('.menu-item', { hasText: '上移' })).toHaveAttribute('aria-disabled', 'true')
    await library.locator('.menu-item', { hasText: '下移' }).click()
    await inOrder('歷史', '散文', '詩', '小說')

    // the keys, one after the other: it keeps the focus, and is told of
    await shelf('小說').focus()
    await library.keyboard.press('Alt+ArrowUp')
    await library.keyboard.press('Alt+ArrowUp')
    await inOrder('歷史', '小說', '散文', '詩')
    await expect(shelf('小說')).toBeFocused()
    await expect(library.locator('.nav-scroll [role="status"]')).toHaveText('「小說」移到第 2 個，共 4 個')
    await library.keyboard.press('Alt+ArrowDown')
    await inOrder('歷史', '散文', '小說', '詩')
    await expect(shelf('小說')).toBeFocused()

    await app.close()
    ;({ app, library } = await launchApp(userData))
    await inOrder('歷史', '散文', '小說', '詩')
  } finally {
    await app.close()
  }
})
