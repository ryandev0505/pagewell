// What the library keeps of the reader's books: what was read and when, which can't be read, and
// the order of the collections.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { expect, Locator, Page, test } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { importFixtures, Launched, launchApp, openReader } from './launch'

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
    ctx = await launchApp()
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
  })
})
