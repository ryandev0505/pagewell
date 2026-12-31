import { ElectronApplication, expect, Locator, Page, test } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { writeBackup } from '../src/main/backup'
import { FIXTURES, importFixtures, launchApp, Launched, openReader, ROOT, selectWords } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
  await page.waitForFunction(() => !!(window as any).__folioReader.useReader.getState().relocation, null, { timeout: 30_000 })
}

/** The reader windows open now. */
function readers(ctx: Launched): Page[] {
  return ctx.app.windows().filter((w) => w.url().includes('window=reader'))
}

/** Waits for a reader window of a book to open, and returns it. */
async function readerOf(ctx: Launched, bookId: string): Promise<Page> {
  await expect.poll(() => readers(ctx).some((w) => w.url().includes(bookId))).toBe(true)
  return readers(ctx).find((w) => w.url().includes(bookId))!
}

async function closeReaders(ctx: Launched): Promise<void> {
  for (const w of readers(ctx)) await w.close()
  await expect.poll(() => readers(ctx).length).toBe(0)
}

async function idOf(ctx: Launched, title: string): Promise<string> {
  return ctx.library.evaluate(async (t) => (await window.folio.getLibrary()).books.find((b) => b.title.includes(t))!.id, title)
}

test.describe.serial('Pagewell books open with a click or the keys', () => {
  let ctx: Launched

  test.beforeAll(async () => {
    ctx = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
    await importFixtures(ctx.library, ['alice.epub', 'xiyouji.epub', 'sample.pdf'])
  })

  test.afterAll(async () => {
    await ctx?.app.close()
  })

  test('a single click on a book opens it; Ctrl+click selects it instead', async () => {
    const { library } = ctx
    // Home: the cover is the way in
    const alice = await idOf(ctx, 'Alice')
    await library.click(`.home-view [data-book-id="${alice}"] .book-cover`)
    await readerOf(ctx, alice)
    await closeReaders(ctx)
    // All: a click opens too, and Ctrl+click and Shift+click select without opening
    await library.click('nav >> text="全部"')
    const tiles = library.locator('.book-tile')
    await expect(tiles).toHaveCount(3)
    await tiles.nth(0).click({ modifiers: ['Control'] })
    await tiles.nth(2).click({ modifiers: ['Shift'] })
    await expect(library.locator('.book-tile.selected')).toHaveCount(3)
    await library.waitForTimeout(500)
    expect(readers(ctx)).toHaveLength(0)
    await tiles.nth(1).click({ modifiers: ['Control'] })
    await expect(library.locator('.book-tile.selected')).toHaveCount(2)
    // a plain click opens that book and leaves the selection
    const second = (await tiles.nth(1).getAttribute('data-book-id'))!
    await tiles.nth(1).click()
    await readerOf(ctx, second)
    await expect(library.locator('.book-tile.selected')).toHaveCount(0)
    await closeReaders(ctx)
  })

  test('Tab reaches the books, the arrows move between them, Enter opens one', async () => {
    const { library } = ctx
    await library.click('nav >> text="全部"')
    await library.locator('.page-title').click()
    // after the filters, Tab goes to the books: one stop for the whole grid
    await library.locator('.chip-group .chip[aria-checked="true"]').focus()
    await library.keyboard.press('Tab')
    const first = library.locator('.book-tile').first()
    await expect(first).toBeFocused()
    // the book's menu button shows while the book has the focus, and is the next stop
    await expect(first.locator('.tile-more')).toHaveCSS('opacity', '1')
    await library.keyboard.press('Tab')
    await expect(first.locator('.tile-more')).toBeFocused()
    await expect(first.locator('.tile-more')).toHaveCSS('opacity', '1')
    await library.keyboard.press('Shift+Tab')
    await expect(first).toBeFocused()
    await library.keyboard.press('ArrowRight')
    const second = library.locator('.book-tile').nth(1)
    await expect(second).toBeFocused()
    await library.keyboard.press('End')
    await expect(library.locator('.book-tile').last()).toBeFocused()
    await library.keyboard.press('Home')
    await expect(first).toBeFocused()
    // Space selects, Ctrl+Space adds to the selection or takes out
    await library.keyboard.press('Space')
    await expect(first).toHaveAttribute('aria-selected', 'true')
    await library.keyboard.press('ArrowRight')
    await library.keyboard.press('Control+Space')
    await expect(library.locator('.book-tile[aria-selected="true"]')).toHaveCount(2)
    await library.keyboard.press('Control+Space')
    await expect(library.locator('.book-tile[aria-selected="true"]')).toHaveCount(1)
    // the Menu key opens the book's menu
    await library.keyboard.press('ContextMenu')
    await expect(library.locator('.menu .menu-item').first()).toHaveText('開啟')
    await library.keyboard.press('Escape')
    await expect(library.locator('.menu')).toHaveCount(0)
    // Enter opens the focused book
    const id = (await second.getAttribute('data-book-id'))!
    await second.focus()
    await library.keyboard.press('Enter')
    await readerOf(ctx, id)
    await closeReaders(ctx)
    // and the list view's rows likewise
    await library.evaluate(() => window.folio.updateSettings({ libraryView: 'list' }))
    const rows = library.locator('.bl-row[data-book-id]')
    await expect(rows).toHaveCount(3)
    await library.locator('.chip-group .chip[aria-checked="true"]').focus()
    // (with no book selected, the first takes the tab stop)
    await library.keyboard.press('Escape')
    await library.keyboard.press('Tab')
    await expect(rows.first()).toBeFocused()
    await library.keyboard.press('ArrowDown')
    await expect(rows.nth(1)).toBeFocused()
    const row = (await rows.nth(1).getAttribute('data-book-id'))!
    await library.keyboard.press('Enter')
    await readerOf(ctx, row)
    await closeReaders(ctx)
    await library.evaluate(() => window.folio.updateSettings({ libraryView: 'grid' }))
  })

  test("Enter on a button is the button's, never the selected books'", async () => {
    const { library } = ctx
    await library.click('nav >> text="全部"')
    await library.locator('.book-tile').first().click({ modifiers: ['Control'] })
    await expect(library.locator('.book-tile.selected')).toHaveCount(1)
    // the view menu opens; no book does
    const view = library.locator('.command-bar button[aria-haspopup="menu"]').first()
    await view.focus()
    await library.keyboard.press('Enter')
    await expect(library.locator('.menu')).toBeVisible()
    await library.keyboard.press('Escape')
    await library.waitForTimeout(600)
    expect(readers(ctx)).toHaveLength(0)
    // Delete on a button asks nothing
    await view.focus()
    await library.keyboard.press('Delete')
    await library.waitForTimeout(300)
    await expect(library.locator('.dialog-backdrop')).toHaveCount(0)
    await library.keyboard.press('Escape')
  })

  test('in the reader, Space presses a focused button and the arrows choose in a group; on the page they turn it', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    const place = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation?.location ?? '')
    // on the page the keys turn it
    const start = await place()
    await reader.keyboard.press('ArrowRight')
    await expect.poll(place).not.toBe(start)
    // a click on a toolbar button leaves the keys with the page
    const turned = await place()
    await reader.click('button[aria-label="加入書籤"]')
    await reader.keyboard.press('ArrowRight')
    await expect.poll(place).not.toBe(turned)
    // Space on a focused toolbar button presses it: the contents open, the page stays
    const before = await place()
    await reader.locator('button[aria-label="目錄"]').focus()
    await reader.keyboard.press('Space')
    await expect(reader.locator('.popover .toc-row').first()).toBeVisible()
    await reader.waitForTimeout(400)
    expect(await place()).toBe(before)
    await reader.keyboard.press('Escape')
    // the toolbar stays in view while the keyboard is in it
    await reader.locator('button[aria-label="閱讀設定"]').focus()
    await reader.waitForTimeout(3500)
    await expect(reader.locator('.reader-toolbar .tb-commands')).toHaveCSS('opacity', '1')
    // in Reading settings, the arrows move through the papers and choose; the page stays
    await reader.keyboard.press('Enter')
    await expect(reader.locator('.reading-pane')).toBeVisible()
    const paper = (): Promise<string> => reader.evaluate(async () => (await window.folio.getLibrary()).settings.reader.paper)
    const was = await paper()
    await reader.locator('.paper-swatch[aria-checked="true"]').focus()
    await reader.keyboard.press('ArrowRight')
    await expect.poll(paper).not.toBe(was)
    await expect(reader.locator('.paper-swatch[aria-checked="true"]')).toBeFocused()
    await expect(reader.locator('.reading-pane')).toBeVisible()
    expect(await place()).toBe(before)
    await reader.keyboard.press('ArrowLeft')
    await expect.poll(paper).toBe(was)
    await reader.keyboard.press('Escape')
    await reader.close()
  })
})

/** Serves 西遊記 (Project Gutenberg #23962, the first classic offered) from the fixtures. */
async function serveXiyouji(ctx: Launched): Promise<void> {
  const epub = readFileSync(join(FIXTURES, 'xiyouji.epub')).toString('base64')
  await ctx.app.evaluate(({ session }, epubBase64) => {
    const g = globalThis as unknown as { __downloads: number }
    g.__downloads = 0
    for (const ses of [session.defaultSession, session.fromPartition('store-net')]) {
      ses.protocol.handle('https', async (req) => {
        const url = new URL(req.url)
        if (url.hostname === 'www.gutenberg.org' && url.pathname === '/ebooks/23962.epub3.images') {
          g.__downloads++
          // slow enough for the ring over the cover to be seen
          await new Promise((r) => setTimeout(r, 600))
          return new Response(Buffer.from(epubBase64, 'base64'), { headers: { 'content-type': 'application/epub+zip' } })
        }
        return new Response('not found', { status: 404 })
      })
    }
  }, epub)
}

/** The text on the page of a reader window. */
async function shownText(page: Page): Promise<string> {
  await waitReady(page)
  return page.evaluate(() => (window as any).__folioReader.getEngine().visibleText() as string)
}

test.describe.serial('Pagewell, the first minute', () => {
  test('one click on a classic on the welcome screen opens it at its first chapter', async () => {
    const ctx = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
    try {
      await serveXiyouji(ctx)
      const { library } = ctx
      const tile = library.locator('.welcome-row .store-tile').first()
      await expect(tile.locator('.store-tile-title')).toHaveText('西遊記')
      await tile.click()
      // while it downloads, a ring over its cover
      await expect(tile.locator('.download-ring')).toBeVisible()
      await expect(tile).toHaveAttribute('aria-busy', 'true')
      const book = await expect
        .poll(() => readers(ctx).length, { timeout: 60_000 })
        .toBe(1)
        .then(() => readers(ctx)[0])
      await expect.poll(() => shownText(book)).toContain('第一回')
      // no sheet to close, no second click; the library has the book
      await expect(library.locator('.store-sheet')).toHaveCount(0)
      await expect(library.locator('.welcome')).toHaveCount(0)
      expect((await library.evaluate(() => window.folio.getLibrary())).books.map((b) => b.title)).toEqual(['西遊記'])
      expect(await ctx.app.evaluate(() => (globalThis as unknown as { __downloads: number }).__downloads)).toBe(1)
    } finally {
      await ctx.app.close()
    }
  })

  test('Read free in Free books opens the book; a book already taken opens at once', async () => {
    const ctx = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
    try {
      await serveXiyouji(ctx)
      const { library } = ctx
      await library.click('nav >> text="免費書庫"')
      await library.locator('[data-shelf="gutenberg-zh"] .store-tile', { hasText: '西遊記' }).click()
      const get = library.locator('.store-sheet [data-testid="store-get"]')
      await expect(get).toHaveText('免費閱讀')
      await get.click()
      await expect.poll(() => readers(ctx).length, { timeout: 60_000 }).toBe(1)
      await expect(library.locator('.store-sheet')).toHaveCount(0)
      await closeReaders(ctx)
      // its sheet now opens it
      await library.locator('[data-shelf="gutenberg-zh"] .store-tile', { hasText: '西遊記' }).click()
      await library.locator('.store-sheet .store-get').click()
      await expect.poll(() => readers(ctx).length).toBe(1)
      expect(await ctx.app.evaluate(() => (globalThis as unknown as { __downloads: number }).__downloads)).toBe(1)
    } finally {
      await ctx.app.close()
    }
  })

  test('one book added through Add books opens; several stay in the library', async () => {
    const ctx = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
    try {
      const { app, library } = ctx
      const pick = (paths: string[]): Promise<void> =>
        app.evaluate(({ dialog }, p) => {
          ;(dialog as unknown as { showOpenDialog: () => Promise<unknown> }).showOpenDialog = async () => ({ canceled: false, filePaths: p })
        }, paths)
      await pick([join(FIXTURES, 'hongloumeng.txt')])
      await library.click('.welcome-add .btn.accent')
      await expect.poll(() => readers(ctx).length, { timeout: 30_000 }).toBe(1)
      await expect.poll(() => shownText(readers(ctx)[0])).toContain('第一回')
      await closeReaders(ctx)
      // two at once: they are added, and the library says so
      await pick([join(FIXTURES, 'alice.epub'), join(FIXTURES, 'sample.pdf')])
      await library.click('.command-bar .btn.accent')
      await expect(library.locator('.toast')).toContainText('2')
      await library.waitForTimeout(800)
      expect(readers(ctx)).toHaveLength(0)
      // the same file again: it is there already, and opens
      await pick([join(FIXTURES, 'hongloumeng.txt')])
      await library.click('.command-bar .btn.accent')
      await expect.poll(() => readers(ctx).length).toBe(1)
    } finally {
      await ctx.app.close()
    }
  })
})

test.describe.serial('Pagewell Home', () => {
  let ctx: Launched

  test.beforeAll(async () => {
    ctx = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
    await importFixtures(ctx.library, ['alice.epub', 'xiyouji.epub', 'hongloumeng.txt', 'sample.pdf'])
    // three books being read, the last read first
    for (const [title, progress, at] of [
      ['Alice', 0.42, 3],
      ['西遊記', 0.07, 2],
      ['紅樓夢', 0.004, 1]
    ] as const) {
      const id = await idOf(ctx, title)
      await ctx.library.evaluate(({ id, progress, at }) => window.folio.updateBook(id, { progress, lastOpenedAt: Date.now() - at * 60_000 }), {
        id,
        progress,
        at
      })
    }
    await ctx.library.click('nav >> text="首頁"')
  })

  test.afterAll(async () => {
    await ctx?.app.close()
  })

  test('Continue reading: the large cover lines up with the covers beside it, top and foot', async () => {
    const { library } = ctx
    const hero = library.locator('.continue-shelf .current-book .book-cover')
    const next = library.locator('.continue-shelf .shelf-item').first()
    await expect(hero).toBeVisible()
    const h = (await hero.boundingBox())!
    const n = (await next.locator('.book-cover').boundingBox())!
    expect(Math.abs(h.y - n.y)).toBeLessThanOrEqual(1)
    // the large cover's foot is the small one's progress line
    const progress = (await next.locator('.tile-progress').boundingBox())!
    expect(Math.abs(h.y + h.height - (progress.y + progress.height))).toBeLessThanOrEqual(3)
    // and its button is at that foot too
    const button = (await library.locator('.current-book .btn.accent').boundingBox())!
    expect(Math.abs(button.y + button.height - (h.y + h.height))).toBeLessThanOrEqual(1)
  })

  test('a book being read shows once, with one progress', async () => {
    const { library } = ctx
    const id = await idOf(ctx, '紅樓夢')
    await expect(library.locator(`.home-view [data-book-id="${id}"]`)).toHaveCount(1)
    await expect(library.locator(`.home-view [data-book-id="${id}"] .progress-text`)).toHaveText('1%')
  })

  test('quiet badges: a dot on a new cover, no pill a shelf already says', async () => {
    const { library } = ctx
    // Recently added is all new books: no marks there at all
    const recent = library.locator('.home-shelf', { has: library.locator('h2', { hasText: '最近加入' }) })
    await expect(recent.locator('.shelf-item')).toHaveCount(1)
    await expect(recent.locator('.cover-new, .badge')).toHaveCount(0)
    // in All, a book never opened has a dot on its cover and no pill; the others none
    await library.click('nav >> text="全部"')
    const pdf = await idOf(ctx, 'Sample PDF')
    await expect(library.locator(`.book-tile[data-book-id="${pdf}"] .cover-new`)).toHaveCount(1)
    await expect(library.locator('.book-tile .cover-new')).toHaveCount(1)
    await expect(library.locator('.book-tile .badge')).toHaveCount(0)
    // once opened, it has none
    await library.evaluate((id) => window.folio.updateBook(id, { lastOpenedAt: Date.now() }), pdf)
    await expect(library.locator('.book-tile .cover-new')).toHaveCount(0)
    // a finished book says so in All, but not on the page of finished books
    const alice = await idOf(ctx, 'Alice')
    await library.evaluate((id) => window.folio.updateBook(id, { finished: true, finishedAt: Date.now() }), alice)
    await expect(library.locator(`.book-tile[data-book-id="${alice}"] .badge.finished`)).toHaveText('已讀完')
    await library.click('nav >> text="已讀完"')
    await expect(library.locator('.book-tile')).toHaveCount(1)
    await expect(library.locator('.book-tile .badge')).toHaveCount(0)
    await library.click('nav >> text="首頁"')
    const finished = library.locator('.home-shelf', { has: library.locator('h2', { hasText: '已讀完' }) })
    await expect(finished.locator('.shelf-item')).toHaveCount(1)
    await expect(finished.locator('.badge')).toHaveCount(0)
  })

  test('an empty page says what comes here and gives the next step', async () => {
    const { library } = ctx
    const empty = library.locator('.page-empty')
    // Want to read: how a book gets here, and Free books to find one
    await library.click('nav >> text="想讀"')
    await expect(empty.locator('h2')).toHaveText('還沒有想讀的書')
    await expect(empty.locator('p')).toContainText('右鍵')
    await empty.locator('button').click()
    await expect(library.locator('.store-view')).toBeVisible()
    // a collection: back to the books to add some
    const cid = await library.evaluate(async () => (await window.folio.createCollection('週末')).id)
    await library.click('nav >> text="週末"')
    await expect(empty.locator('h2')).toHaveText('這個收藏還沒有書')
    await empty.locator('button').click()
    await expect(library.locator('.page-title')).toHaveText('全部')
    await library.evaluate((id) => window.folio.deleteCollection(id), cid)
    // Finished: the book read last, to go on with it
    const alice = await idOf(ctx, 'Alice')
    await library.evaluate((id) => window.folio.updateBook(id, { finished: false }), alice)
    await library.click('nav >> text="已讀完"')
    await expect(empty.locator('h2')).toHaveText('還沒有讀完的書')
    const pdf = await idOf(ctx, 'Sample PDF')
    await expect(empty.locator('button')).toHaveText('繼續讀《Pagewell Sample PDF》')
    await empty.locator('button').click()
    await readerOf(ctx, pdf)
    await closeReaders(ctx)
  })
})

test.describe.serial('Pagewell, a shorter sidebar', () => {
  test("books, audiobooks and PDFs are filters of All; Free audiobooks is a tab of Free books", async () => {
    const ctx = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
    try {
      const { app, library } = ctx
      // no catalogue answers: this is about the pages, not their shelves
      await app.evaluate(({ session }) => {
        for (const ses of [session.defaultSession, session.fromPartition('store-net')]) {
          ses.protocol.handle('https', () => new Response('offline', { status: 503 }))
        }
      })
      await importFixtures(library, ['alice.epub', 'sample.pdf', 'tone-audiobook.wav'])
      // Home, the library, Want to read, Finished, Free books; then collections and Settings
      await expect(library.locator('.nav-item .nav-label')).toHaveText(['首頁', '全部', '想讀', '已讀完', '免費書庫', '新增收藏', '設定'])
      await library.click('nav >> text="全部"')
      const chips = library.locator('.chip-group .chip')
      await expect(chips).toHaveText(['全部', '書籍', '有聲書', 'PDF'])
      await expect(chips.first()).toHaveAttribute('aria-checked', 'true')
      await expect(library.locator('.book-tile')).toHaveCount(3)
      await chips.filter({ hasText: 'PDF' }).click()
      await expect(library.locator('.book-tile')).toHaveCount(1)
      await expect(library.locator('.book-tile')).toContainText('Sample PDF')
      // the arrow keys choose among them
      await library.keyboard.press('ArrowLeft')
      await expect(chips.filter({ hasText: '有聲書' })).toHaveAttribute('aria-checked', 'true')
      await expect(library.locator('.book-tile')).toHaveCount(1)
      await expect(library.locator('.book-tile')).toContainText('tone-audiobook')
      await chips.filter({ hasText: '書籍' }).click()
      await expect(library.locator('.book-tile')).toHaveCount(1)
      await expect(library.locator('.book-tile')).toContainText('Alice')
      // a page left and come back to shows the whole library again
      await library.click('nav >> text="首頁"')
      await library.click('nav >> text="全部"')
      await expect(chips.first()).toHaveAttribute('aria-checked', 'true')
      await expect(library.locator('.book-tile')).toHaveCount(3)
      // Free books: books, and audiobooks in a tab of their own
      await library.click('nav >> text="免費書庫"')
      const tabs = library.locator('.store-view .chip')
      await expect(tabs).toHaveText(['書籍', '有聲書'])
      await expect(library.locator('.store-view .page-description')).toContainText('Project Gutenberg')
      await tabs.filter({ hasText: '有聲書' }).click()
      await expect(library.locator('.store-view .page-description')).toContainText('LibriVox')
      await expect(library.locator('[data-shelf="librivox-classics"]')).toBeVisible()
    } finally {
      await ctx.app.close()
    }
  })
})

test.describe.serial('Pagewell without samples', () => {
  // up to 1.8 a free book could be taken as a "sample": the whole book, closed at a tenth by a
  // page that opened it for nothing
  test('a sample from 1.8 is a book like any other, read to its end', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'pagewell-samples-'))
    const before = await launchApp(userData, { PAGEWELL_HIDDEN: '1' })
    await importFixtures(before.library, ['alice.epub'])
    await before.app.close()
    const file = join(userData, 'library', 'library.json')
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    saved.books[0].sample = true
    saved.books[0].source = 'gutenberg:11'
    writeFileSync(file, JSON.stringify(saved))

    const ctx = await launchApp(userData, { PAGEWELL_HIDDEN: '1' })
    try {
      const { app, library } = ctx
      await expect(library.locator('.nav-item', { hasText: '我的試讀本' })).toHaveCount(0)
      await library.click('nav >> text="全部"')
      await expect(library.locator('.book-tile')).toHaveCount(1)
      await expect(library.locator('.book-tile')).not.toContainText('試讀')
      // (a library of one kind has nothing to filter)
      await expect(library.locator('.chip-group')).toHaveCount(0)
      expect((await library.evaluate(() => window.folio.getLibrary())).books[0]).not.toHaveProperty('sample')
      const reader = await openReader(app, library, 'Alice')
      await waitReady(reader)
      await reader.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0.5))
      await expect
        .poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation?.progress ?? 0))
        .toBeGreaterThan(0.4)
      await expect(reader.locator('.reader-overlay')).toHaveCount(0)
      // the pages go on
      const place = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation?.location ?? '')
      const here = await place()
      await reader.keyboard.press('ArrowRight')
      await expect.poll(place).not.toBe(here)
      await reader.close()
    } finally {
      await ctx.app.close()
    }
  })
})

test.describe.serial('Pagewell on Windows', () => {
  // File Explorer's "Open with" starts Pagewell with the file's path, as here
  test('a TXT novel or an old Kindle book opened from File Explorer opens in the reader', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pagewell-openwith-'))
    const prc = join(dir, 'alice.prc')
    writeFileSync(prc, readFileSync(join(FIXTURES, 'alice.mobi')))
    for (const [file, chapter] of [
      [join(FIXTURES, 'hongloumeng.txt'), /^第一回/],
      [prc, /^CHAPTER I\b/]
    ] as const) {
      const launched = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' }, { open: [file] })
      const { app } = launched
      try {
        // (it may have opened before the library window was ready)
        await expect.poll(() => readers(launched).length, { timeout: 60_000 }).toBeGreaterThan(0)
        const reader = readers(launched)[0]
        await waitReady(reader)
        // the book itself, its chapters read from the file
        const toc = (): Promise<string[]> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().toc.map((i: { label: string }) => i.label))
        await expect.poll(async () => (await toc()).some((label) => chapter.test(label))).toBe(true)
      } finally {
        await app.close()
      }
    }
  })

  test('zips opened from File Explorer that are no comics each say why they were not added, at a first start and later', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pagewell-openwith-'))
    const [docs, notes] = ['docs.zip', 'notes.zip'].map((name) => join(dir, name))
    for (const path of [docs, notes]) writeFileSync(path, await new JSZip().file('readme.txt', `no comic: ${path}`).generateAsync({ type: 'nodebuffer' }))
    // a backup as Settings makes one, with a cover in it
    const backup = join(dir, 'Pagewell-backup-2026-12-15-2100.zip')
    await writeBackup(backup, { app: 'Pagewell', version: '1.10.0', createdAt: 1, books: 0, includesBooks: false }, [
      { name: 'library.json', data: Buffer.from('{"books":[]}') },
      { name: 'covers/a.jpg', file: join(ROOT, 'resources', 'icon.png') }
    ])
    // a file opened while Pagewell is running comes as a second start of it, as each of several does
    const openWith = (app: ElectronApplication, ...paths: string[]): Promise<void> =>
      app.evaluate(({ app: electronApp }, files) => {
        for (const file of files) electronApp.emit('second-instance', {}, ['Pagewell.exe', file], process.cwd())
      }, paths)
    const both = ['docs.zip（裡面沒有頁頁能讀的書或圖片）', 'Pagewell-backup-2026-12-15-2100.zip（這是頁頁的備份，請到「設定 › 你的資料 › 從備份還原」）']
    try {
      // the two files selected, at a first start: the second comes before the library window can say anything
      const { app: first, library: firstLibrary } = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' }, { open: [docs] })
      try {
        await openWith(first, backup)
        const toast = firstLibrary.locator('.toast')
        await expect(toast).toContainText('2 個檔案無法加入')
        for (const reason of both) await expect(toast).toContainText(reason)
      } finally {
        await first.close()
      }

      // and with the library open: the second is added to what is said of the first
      const { app, library } = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
      try {
        await expect(library.locator('.welcome')).toBeVisible()
        const toast = library.locator('.toast')
        await openWith(app, docs)
        await expect(toast).toHaveText('1 個檔案無法加入：docs.zip（裡面沒有頁頁能讀的書或圖片）')
        // (in one piece: the name of the app in it stands in a column of its own otherwise)
        await expect(toast.locator(':scope > *')).toHaveCount(1)
        await expect(toast.locator(':scope > *')).toHaveText(/^1 個檔案無法加入.*圖片）$/)
        await openWith(app, backup)
        await expect(toast).toContainText('2 個檔案無法加入')
        for (const reason of both) await expect(toast).toContainText(reason)
        // two at once
        await openWith(app, notes, docs)
        await expect(toast).toContainText('3 個檔案無法加入')
        await expect(toast).toContainText('notes.zip（裡面沒有頁頁能讀的書或圖片）')
        expect(await library.evaluate(async () => (await window.folio.getLibrary()).books.length)).toBe(0)

        // and while reading with the library closed: both come before its window opens again
        await importFixtures(library, ['alice.epub'])
        await openReader(app, library, 'Alice')
        await library.close()
        const [reopened] = await Promise.all([app.waitForEvent('window'), openWith(app, docs, backup)])
        await expect(reopened.locator('.toast')).toContainText('2 個檔案無法加入')
        for (const reason of both) await expect(reopened.locator('.toast')).toContainText(reason)
      } finally {
        await app.close()
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("Settings has a button to make Pagewell the default, which opens Windows' Default apps", async () => {
    const { app, library } = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
    try {
      await expect(library.locator('.welcome')).toBeVisible()
      await library.keyboard.press('Control+,')
      const card = library.locator('.settings-card', { hasText: '預設電子書閱讀器' })
      await expect(card).toContainText('EPUB')
      await card.getByRole('button', { name: '設為預設…' }).click()
      // (a test records the page instead of opening Settings; on this PC no installer registered Pagewell)
      await expect
        .poll(() => app.evaluate(() => (globalThis as { pagewellDefaultAppsOpened?: string }).pagewellDefaultAppsOpened))
        .toMatch(/^ms-settings:defaultapps(\?registeredAppUser=Pagewell)?$/)
    } finally {
      await app.close()
    }
  })

  test("an audiobook shows in Windows' media flyout: title, author, chapter and its buttons", async () => {
    const { app, library } = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
    try {
      // a LibriVox book of two chapters, each the test tone
      const wav = readFileSync(join(FIXTURES, 'tone-audiobook.wav')).toString('base64')
      await app.evaluate(({ session }, b64) => {
        for (const ses of [session.defaultSession, session.fromPartition('store-net')]) {
          ses.protocol.handle('https', (req) =>
            new URL(req.url).hostname.endsWith('archive.org')
              ? new Response(Buffer.from(b64, 'base64'), { headers: { 'content-type': 'audio/wav' } })
              : new Response('not found', { status: 404 })
          )
        }
      }, wav)
      // the flyout's buttons are what the page hands the media session: keep them to press
      await app.context().addInitScript(() => {
        const handlers: Record<string, ((details: object) => void) | null> = {}
        ;(window as any).__media = handlers
        ;(window as any).__mediaCalls = 0
        const session = navigator.mediaSession
        const original = session.setActionHandler.bind(session)
        session.setActionHandler = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
          handlers[action] = handler as ((details: object) => void) | null
          ;(window as any).__mediaCalls++
          original(action, handler)
        }
      })
      const added = await library.evaluate(() =>
        window.folio.storeGet({
          kind: 'audiobook',
          source: 'librivox:test',
          title: '秘密花園',
          author: 'Frances Hodgson Burnett',
          tracks: [
            { title: '第一章', url: 'https://archive.org/download/test/01.wav', duration: 6 },
            { title: '第二章', url: 'https://archive.org/download/test/02.wav', duration: 6 }
          ]
        })
      )
      const [player] = await Promise.all([app.waitForEvent('window'), library.evaluate((id) => window.folio.openBook(id), added.book.id)])
      await player.waitForSelector('.audio-root')
      const shown = (): Promise<unknown> =>
        player.evaluate(() => {
          const m = navigator.mediaSession.metadata
          return m && [m.title, m.artist, m.album]
        })
      await expect.poll(shown).toEqual(['秘密花園', 'Frances Hodgson Burnett', '第一章'])
      const buttons = (): Promise<string[]> =>
        player.evaluate(() =>
          Object.entries((window as any).__media as Record<string, unknown>)
            .filter(([, handler]) => !!handler)
            .map(([action]) => action)
            .sort()
        )
      // at the first chapter there is no previous one
      await expect.poll(buttons).toEqual(['nexttrack', 'pause', 'play', 'seekbackward', 'seekforward', 'seekto'])
      await player.evaluate(() => (window as any).__media.play({ action: 'play' }))
      await expect.poll(() => player.evaluate(() => navigator.mediaSession.playbackState)).toBe('playing')
      await player.evaluate(() => (window as any).__media.nexttrack({ action: 'nexttrack' }))
      await expect(player.locator('[data-testid="audio-chapter"]')).toContainText(/^2\//)
      await expect.poll(shown).toEqual(['秘密花園', 'Frances Hodgson Burnett', '第二章'])
      await expect.poll(buttons).toEqual(['pause', 'play', 'previoustrack', 'seekbackward', 'seekforward', 'seekto'])
      // playing redraws the player many times a second; its handlers are handed over once
      const handedOver = (): Promise<number> => player.evaluate(() => (window as any).__mediaCalls as number)
      const before = await handedOver()
      await player.waitForTimeout(1500)
      expect(await handedOver()).toBe(before)
      await player.evaluate(() => (window as any).__media.pause({ action: 'pause' }))
      await expect.poll(() => player.evaluate(() => navigator.mediaSession.playbackState)).toBe('paused')
      await player.close()
    } finally {
      await app.close()
    }
  })

  test('the portable copy, which Windows does not know, has no Default reader card', async () => {
    const { library, app } = await launchApp(undefined, { PAGEWELL_HIDDEN: '1', PAGEWELL_PORTABLE: '1' })
    try {
      await expect(library.locator('.welcome')).toBeVisible()
      await library.keyboard.press('Control+,')
      await expect(library.locator('.settings-card', { hasText: '自動斷字' })).toBeVisible()
      await expect(library.locator('.settings-card', { hasText: '預設電子書閱讀器' })).toHaveCount(0)
    } finally {
      await app.close()
    }
  })
})

test.describe.serial('Pagewell, keys and clicks that act on what they should', () => {
  let ctx: Launched

  test.beforeAll(async () => {
    ctx = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
    await importFixtures(ctx.library, ['alice.epub', 'xiyouji.epub', 'hongloumeng.txt'])
  })

  test.afterAll(async () => {
    await ctx?.app.close()
  })

  test('on Home, Ctrl+A selects nothing, and Delete and Enter act on the one book focused', async () => {
    const { library } = ctx
    await library.click('nav >> text="首頁"')
    const shelf = library.locator('.home-view .shelf-item')
    await expect(shelf).toHaveCount(3)
    await library.locator('.page-title').click()
    await library.keyboard.press('Control+A')
    await shelf.first().focus()
    const title = (await shelf.first().locator('.shelf-title').textContent())!
    await library.keyboard.press('Delete')
    const dialog = library.locator('.dialog')
    // the one book, and the dialog starts on Cancel: Enter keeps the library whole
    await expect(dialog).toContainText(`《${title}》`)
    await expect(dialog.getByRole('button', { name: '取消' })).toBeFocused()
    await library.keyboard.press('Enter')
    await expect(dialog).toHaveCount(0)
    expect((await library.evaluate(() => window.folio.getLibrary())).books).toHaveLength(3)
    // Enter opens that book alone
    const id = (await shelf.first().getAttribute('data-book-id'))!
    await shelf.first().focus()
    await library.keyboard.press('Enter')
    await readerOf(ctx, id)
    await library.waitForTimeout(800)
    expect(readers(ctx)).toHaveLength(1)
    await closeReaders(ctx)
  })

  test("a book's menu takes the arrow keys and Enter; the click that closes it opens nothing", async () => {
    const { library } = ctx
    await library.click('nav >> text="全部"')
    const tiles = library.locator('.book-tile')
    await tiles.nth(1).focus()
    await library.keyboard.press('ContextMenu')
    const menu = library.locator('.menu')
    await expect(menu).toBeVisible()
    // the arrows go through the menu, not the books
    await library.keyboard.press('ArrowRight')
    await expect(tiles.nth(1)).toBeFocused()
    await library.keyboard.press('ArrowDown')
    await library.keyboard.press('ArrowDown')
    await expect(menu.locator('.menu-item.active')).toHaveText('標示為已讀完')
    await library.keyboard.press('Enter')
    await expect(menu).toHaveCount(0)
    const id = (await tiles.nth(1).getAttribute('data-book-id'))!
    await expect.poll(async () => (await library.evaluate(() => window.folio.getLibrary())).books.find((b) => b.id === id)?.finished).toBe(true)
    expect(readers(ctx)).toHaveLength(0)
    // a shortcut puts it away as well: Enter is then for what the shortcut opened
    await tiles.nth(1).focus()
    await library.keyboard.press('ContextMenu')
    await expect(menu).toBeVisible()
    await library.keyboard.press('Control+f')
    await expect(menu).toHaveCount(0)
    await expect(library.locator('input[type="search"], .search-box input').first()).toBeFocused()
    await library.keyboard.press('Escape')
    // a click elsewhere puts a menu away, and does nothing more
    await tiles.nth(0).click({ button: 'right' })
    await expect(menu).toBeVisible()
    await tiles.nth(2).click()
    await expect(menu).toHaveCount(0)
    await library.waitForTimeout(800)
    expect(readers(ctx)).toHaveLength(0)
    // the next click opens as ever
    const third = (await tiles.nth(2).getAttribute('data-book-id'))!
    await tiles.nth(2).click()
    await readerOf(ctx, third)
    await closeReaders(ctx)
  })

  test("the reader's toolbar stays while the keys are in its menu, and has the focus again after it", async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    const toolbar = reader.locator('.reader-toolbar')
    const more = toolbar.locator('.tb-btn[aria-haspopup="menu"]')
    // (hidden while reading, but for a key that has brought the focus into it)
    await reader.evaluate(() => (window as any).__folioReader.useReader.setState({ chromeVisible: false }))
    await expect(toolbar).toHaveClass(/idle/)
    await expect(toolbar.locator('.tb-commands')).toHaveCSS('opacity', '0')
    await reader.keyboard.press('Tab')
    await more.focus()
    await reader.keyboard.press('Enter')
    await reader.keyboard.press('ArrowDown')
    await expect(reader.locator('.menu-item.active')).toBeFocused()
    await expect(more).toHaveAttribute('aria-expanded', 'true')
    // (it would take a third of a second to fade)
    await reader.waitForTimeout(600)
    await expect(toolbar).toHaveClass(/idle/)
    await expect(toolbar.locator('.tb-commands')).toHaveCSS('opacity', '1')
    await reader.keyboard.press('Escape')
    await expect(reader.locator('.menu')).toHaveCount(0)
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await expect(more).toBeFocused()
    await closeReaders(ctx)
  })

  test('removing books asks about this book, or these', async () => {
    const { library } = ctx
    await library.click('nav >> text="全部"')
    const tiles = library.locator('.book-tile')
    const dialog = library.locator('.dialog-backdrop')
    await tiles.first().focus()
    await library.keyboard.press('Delete')
    await expect(dialog).toContainText('以及這本書的畫線、筆記與書籤')
    await library.keyboard.press('Escape')
    await library.keyboard.press('Control+a')
    await library.keyboard.press('Delete')
    await expect(dialog).toContainText(`要從書櫃移除 ${await tiles.count()} 本書嗎？`)
    await expect(dialog).toContainText('以及這些書的畫線、筆記與書籤')
    await library.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await library.keyboard.press('Escape')
    await expect(library.locator('.book-tile.selected')).toHaveCount(0)
  })

  test('Shift+click stretches the selection from one fixed book', async () => {
    const { library } = ctx
    await library.click('nav >> text="全部"')
    const tiles = library.locator('.book-tile')
    await tiles.nth(1).click({ modifiers: ['Control'] })
    await tiles.nth(2).click({ modifiers: ['Shift'] })
    await expect(library.locator('.book-tile.selected')).toHaveCount(2)
    // from the same book the other way: the first two, not the first three
    await tiles.nth(0).click({ modifiers: ['Shift'] })
    const selected = await library.locator('.book-tile.selected').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.bookId))
    expect(selected).toEqual([await tiles.nth(0).getAttribute('data-book-id'), await tiles.nth(1).getAttribute('data-book-id')])
    await library.keyboard.press('Escape')
  })

  test('a free book that fails to download leaves its sheet open, to try again', async () => {
    const { app, library } = ctx
    await app.evaluate(({ session }) => {
      for (const ses of [session.defaultSession, session.fromPartition('store-net')]) {
        ses.protocol.handle('https', () => new Response('offline', { status: 503 }))
      }
    })
    await library.click('nav >> text="免費書庫"')
    await library.locator('[data-shelf="gutenberg-zh"] .store-tile', { hasText: '論語' }).click()
    const sheet = library.locator('.store-sheet')
    await sheet.locator('[data-testid="store-get"]').click()
    await expect(library.locator('.toast')).toBeVisible({ timeout: 30_000 })
    await expect(sheet).toBeVisible()
    await expect(sheet.locator('[data-testid="store-get"]')).toBeEnabled()
    await library.keyboard.press('Escape')
  })

  test('in a PDF, the keys turn pages after a click on the page', async () => {
    const { app, library } = ctx
    await importFixtures(library, ['alice.epub', 'xiyouji.epub', 'hongloumeng.txt', 'sample.pdf'])
    const reader = await openReader(app, library, 'Sample PDF')
    await waitReady(reader)
    await reader.waitForSelector('.textLayer span', { timeout: 30_000 })
    const page = (): Promise<number> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.pageLeft as number)
    const box = await reader.evaluate(() => {
      const spans = [...document.querySelectorAll('.textLayer span')].filter((s) => {
        const r = s.getBoundingClientRect()
        return r.width > 20 && r.top > 0 && r.left > 0 && r.bottom < innerHeight && r.right < innerWidth
      })
      const r = spans[0].getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })
    await reader.mouse.click(box.x, box.y)
    for (const key of ['ArrowRight', 'PageDown', 'Space']) {
      const before = await page()
      await reader.keyboard.press(key)
      await expect.poll(page, { message: key }).toBeGreaterThan(before)
    }
    await reader.close()
  })

  test('after a mouse pick in Reading settings, or a click on the way back, the arrows turn the page', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    const place = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)
    const paper = (): Promise<string> => library.evaluate(async () => (await window.folio.getLibrary()).settings.reader.paper)
    await reader.click('button[aria-label="閱讀設定"]')
    await reader.click('.paper-row [role="radio"] >> nth=1')
    await expect.poll(paper).toBe(await reader.locator('.paper-row [role="radio"] >> nth=1').getAttribute('data-paper'))
    const picked = await paper()
    const here = await place()
    await reader.keyboard.press('ArrowRight')
    await expect.poll(place).not.toBe(here)
    expect(await paper()).toBe(picked)
    await library.evaluate(() => window.folio.updateSettings({ reader: { paper: 'white' } as never }))
    // the way back after a jump: clicked, it leaves the keys with the page too
    const start = await place()
    await reader.keyboard.press('Control+t')
    await reader.click('.toc-row:has-text("CHAPTER V.")')
    await expect.poll(place).not.toBe(start)
    const fifth = await place()
    await reader.keyboard.press('Control+t')
    await reader.click('.toc-row:has-text("CHAPTER VIII.")')
    await expect.poll(place).not.toBe(fifth)
    const eighth = await place()
    await reader.locator('.jump-btn').first().click()
    await expect.poll(place).toBe(start)
    // (and by the keys that go back and on in a browser, which turned a page and lost the way)
    await reader.keyboard.press('Alt+ArrowRight')
    await expect.poll(place).toBe(eighth)
    await reader.keyboard.press('Alt+ArrowLeft')
    await expect.poll(place).toBe(start)
    await reader.keyboard.press('Alt+ArrowRight')
    await expect.poll(place).toBe(eighth)
    // (and by the buttons at a mouse's side)
    const mouse = await reader.context().newCDPSession(reader)
    const { width, height } = await reader.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    const press = async (button: 'back' | 'forward'): Promise<void> => {
      for (const type of ['mousePressed', 'mouseReleased'] as const) await mouse.send('Input.dispatchMouseEvent', { type, button, x: width / 2, y: height / 2, clickCount: 1 })
    }
    await press('back')
    await expect.poll(place).toBe(start)
    await press('forward')
    await expect.poll(place).toBe(eighth)
    await reader.keyboard.press('ArrowRight')
    await expect.poll(place).not.toBe(eighth)
    await expect(reader.locator('.jump-btn')).toHaveCount(0)
    await reader.close()
  })

  test('a menu opened on the page of a book has the keys, and the page has them again after it', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    const place = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)
    const { width, height } = await reader.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    const opened = await place()
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0.3))
    await expect.poll(place).not.toBe(opened)
    // (a click first: the frame of the page has the focus, as when a reader has turned pages)
    await reader.mouse.click(width / 2, height / 2)
    const here = await place()
    await reader.mouse.click(width / 3, height / 2, { button: 'right' })
    await expect(reader.locator('.menu')).toBeVisible()
    await reader.keyboard.press('Space')
    await reader.keyboard.press('PageDown')
    // (a page turned is told of a moment later)
    await reader.waitForTimeout(500)
    expect(await place()).toBe(here)
    await reader.keyboard.press('ArrowDown')
    await expect(reader.locator('.menu .menu-item.active')).toHaveCount(1)
    await reader.keyboard.press('Escape')
    await expect(reader.locator('.menu')).toHaveCount(0)
    expect(await place()).toBe(here)
    await reader.keyboard.press('ArrowRight')
    await expect.poll(place).not.toBe(here)

    // words selected on the page: it has the keys again after Esc, and before the C of a Ctrl+C
    // (which is not pressed here: the clipboard is the PC's)
    const selected = await selectWords(reader, () => {
      for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
        const at = frame.getBoundingClientRect()
        for (const p of frame.contentDocument!.querySelectorAll('p')) {
          const text = p.firstChild
          if (text?.nodeType !== Node.TEXT_NODE || text.nodeValue!.trim().length < 20) continue
          const range = frame.contentDocument!.createRange()
          range.setStart(text, text.nodeValue!.search(/\S/))
          range.setEnd(text, text.nodeValue!.search(/\S/) + 12)
          const r = range.getBoundingClientRect()
          if (at.left + r.left >= 0 && at.left + r.right <= innerWidth && r.top >= 0 && at.top + r.bottom <= innerHeight) return range
        }
      }
      return null
    })
    const pageHas = (): Promise<string | null> =>
      reader.evaluate(() => (document.activeElement instanceof HTMLIFrameElement ? document.activeElement.contentDocument!.getSelection()!.toString().trim() : null))
    const words = await reader.evaluate(() => {
      const r = (window as any).__folioReader.useReader.getState().selection.clientRect
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })
    for (const key of ['Escape', 'Control']) {
      await reader.mouse.click(words.x, words.y, { button: 'right' })
      await expect(reader.locator('.menu')).toBeVisible()
      expect(await pageHas()).toBeNull()
      await reader.keyboard.press(key)
      await expect(reader.locator('.menu')).toHaveCount(0)
      expect(await pageHas()).toContain(selected)
    }
    await reader.close()
  })

  test('the click on a page that puts a menu away follows no link', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    const place = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)
    // the book's own list of its chapters
    const opened = await place()
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0.3))
    await expect.poll(place).not.toBe(opened)
    const link = (): Promise<{ x: number; y: number } | null> =>
      reader.evaluate(() => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const at = frame.getBoundingClientRect()
          for (const a of frame.contentDocument!.querySelectorAll('a[href^="#"], a[href*="html"]')) {
            const r = a.getBoundingClientRect()
            const [x, y] = [at.left + r.left + r.width / 2, at.top + r.top + r.height / 2]
            if (r.width > 20 && x > 0 && x < innerWidth && y > 40 && y < innerHeight - 40) return { x, y }
          }
        }
        return null
      })
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0))
    for (let turns = 0; turns < 8 && !(await link()); turns++) {
      const from = await place()
      await reader.keyboard.press('ArrowRight')
      await expect.poll(place).not.toBe(from)
      await reader.waitForTimeout(300)
    }
    const at = (await link())!
    const here = await place()
    await reader.mouse.click(at.x, at.y + 60, { button: 'right' })
    await expect(reader.locator('.menu')).toBeVisible()
    await reader.mouse.click(at.x, at.y)
    await expect(reader.locator('.menu')).toHaveCount(0)
    await reader.waitForTimeout(800)
    expect(await place()).toBe(here)
    // the next click follows it, also right after a menu closed by a key
    await reader.mouse.click(at.x, at.y + 60, { button: 'right' })
    await expect(reader.locator('.menu')).toBeVisible()
    await reader.keyboard.press('Escape')
    await expect(reader.locator('.menu')).toHaveCount(0)
    await reader.mouse.click(at.x, at.y)
    await expect.poll(place).not.toBe(here)
    await reader.close()
  })

  test('a page of the library opens at its top, however far down the last one was', async () => {
    const { app, library } = ctx
    const bounds = await app.evaluate(({ BrowserWindow }, id) => {
      const window = BrowserWindow.fromId(id)!
      const was = window.getBounds()
      window.setBounds({ width: 760, height: 500 })
      return was
    }, await (await app.browserWindow(library)).evaluate((window) => window.id))
    const down = (): Promise<number> => library.evaluate(() => document.querySelector('.lib-content')!.scrollTop)
    await library.click('nav >> text="首頁"')
    await expect.poll(() => library.evaluate(() => window.innerHeight)).toBeLessThan(560)
    await library.evaluate(() => document.querySelector('.lib-content')!.scrollTo(0, 150))
    await expect.poll(down).toBe(150)
    // (the sidebar has only its icons at this size)
    await library.keyboard.press('Control+,')
    await expect(library.locator('.page-title')).toHaveText('設定')
    expect(await down()).toBe(0)
    await (await app.browserWindow(library)).evaluate((window, was) => window.setBounds(was), bounds)
  })
})

test.describe.serial("Pagewell a book's menu, with more collections than the window has room for", () => {
  let ctx: Launched
  const names = Array.from({ length: 36 }, (_, i) => `書單 ${i + 1}`)
  const menus = (): Locator => ctx.library.locator('.menu')
  const active = (menu: number): Locator => menus().nth(menu).locator('.menu-item.active')

  /** Whether all of an element is inside the window, under the title bar, and inside the menu it is in. */
  const inView = (el: Locator): Promise<boolean> =>
    el.evaluate((node) => {
      const box = node.closest('.menu')!.getBoundingClientRect()
      const r = node.getBoundingClientRect()
      const sees = (outer: { top: number; bottom: number; left: number; right: number }): boolean =>
        r.top >= outer.top && r.bottom <= outer.bottom && r.left >= outer.left && r.right <= outer.right
      return sees(box) && sees({ top: 48, bottom: innerHeight, left: 0, right: innerWidth })
    })

  const inCollection = (name: string): Promise<number> =>
    ctx.library.evaluate(async (name) => (await window.folio.getLibrary()).collections.find((c) => c.name === name)!.bookIds.length, name)

  /** The menu of the first book, opened with the keys, on 加入收藏. */
  async function openOnCollections(): Promise<void> {
    await ctx.library.locator('.book-tile').first().focus()
    await ctx.library.keyboard.press('ContextMenu')
    await expect(menus()).toHaveCount(1)
    for (let i = 0; i < 4; i++) await ctx.library.keyboard.press('ArrowDown')
    await expect(active(0)).toHaveText('加入收藏')
  }

  test.beforeAll(async () => {
    ctx = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
    const { app, library } = ctx
    await importFixtures(library, ['alice.epub', 'xiyouji.epub', 'sample.pdf'])
    await library.evaluate(async (names) => {
      for (const name of names) await window.folio.createCollection(name, [])
    }, names)
    await (await app.browserWindow(library)).evaluate((window) => window.setBounds({ width: 1100, height: 620 }))
    await expect.poll(() => library.evaluate(() => innerHeight)).toBeLessThan(630)
    await library.click('nav >> text="全部"')
    await expect(library.locator('.book-tile')).toHaveCount(3)
  })

  test.afterAll(async () => {
    await ctx?.app.close()
  })

  test('a long submenu stays in the window and scrolls with the wheel to its last item', async () => {
    const { library } = ctx
    await library.locator('.book-tile').first().click({ button: 'right' })
    await library.hover('.menu-item:has-text("加入收藏")')
    const sub = menus().nth(1)
    await expect(sub.locator('.menu-item')).toHaveCount(37)
    const box = (): Promise<DOMRect> => sub.evaluate((el) => el.getBoundingClientRect().toJSON())
    const height = await library.evaluate(() => innerHeight)
    // (it comes down into its place)
    await expect.poll(async () => (await box()).top).toBeGreaterThanOrEqual(48)
    expect((await box()).bottom).toBeLessThanOrEqual(height)
    // (the pointer rests on an item as the wheel turns: the one that comes under it is the one pointed at)
    await sub.locator('.menu-item').nth(5).hover()
    await library.mouse.wheel(0, 5000)
    const last = sub.locator('.menu-item').last()
    await expect.poll(() => inView(last)).toBe(true)
    await expect(active(1)).toHaveCount(1)
    await expect(active(1)).not.toHaveText('書單 6')
    const chosen = names[34]
    await sub.locator('.menu-item', { hasText: chosen }).click()
    await expect(menus()).toHaveCount(0)
    await expect.poll(() => inCollection(chosen)).toBe(1)
  })

  test('a submenu with no room on the right opens on the left, beside its menu and not over it', async () => {
    const { library } = ctx
    // (the last book of the row, whose menu ends near the window's edge)
    const width = await library.evaluate(() => innerWidth)
    const tile = (await library.locator('.book-tile').last().boundingBox())!
    await library.mouse.click(tile.x + tile.width - 10, tile.y + 60, { button: 'right' })
    await expect(menus()).toHaveCount(1)
    await library.hover('.menu-item:has-text("加入收藏")')
    await expect(menus()).toHaveCount(2)
    const [first, second] = await menus().evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))
    expect(first.right + second.width).toBeGreaterThan(width)
    expect(second.left).toBeGreaterThanOrEqual(0)
    expect(second.right).toBeLessThanOrEqual(first.left + 8)
    await library.keyboard.press('Escape')
    await expect(menus()).toHaveCount(0)
  })

  test('the keys go into a submenu, through it and back, and choose in it', async () => {
    const { library } = ctx
    await openOnCollections()
    const row = menus().first().locator('.menu-item', { hasText: '加入收藏' })
    await expect(row).toHaveAttribute('aria-haspopup', 'menu')
    await expect(row).toHaveAttribute('aria-expanded', 'false')
    // → opens it on its first item, which has the focus, for a screen reader to say
    await library.keyboard.press('ArrowRight')
    await expect(menus()).toHaveCount(2)
    await expect(row).toHaveAttribute('aria-expanded', 'true')
    await expect(menus().nth(1)).toHaveAttribute('role', 'menu')
    await expect(active(1)).toHaveText('書單 1')
    await expect(active(1)).toBeFocused()
    // beside the item it belongs to
    const at = (await row.boundingBox())!
    expect((await menus().nth(1).boundingBox())!.x).toBeGreaterThan(at.x + at.width - 8)
    // the arrows go through the submenu alone, and what they are on is in view
    await library.keyboard.press('ArrowDown')
    await expect(active(1)).toHaveText('書單 2')
    await expect(active(0)).toHaveText('加入收藏')
    for (let i = 0; i < 28; i++) await library.keyboard.press('ArrowDown')
    await expect(active(1)).toHaveText('書單 30')
    await expect.poll(() => inView(active(1))).toBe(true)
    // ← goes back to the menu, on the same item; Enter opens it again, and Esc goes back too
    await library.keyboard.press('ArrowLeft')
    await expect(menus()).toHaveCount(1)
    await expect(active(0)).toHaveText('加入收藏')
    await expect(active(0)).toBeFocused()
    await library.keyboard.press('Enter')
    await expect(active(1)).toHaveText('書單 1')
    await library.keyboard.press('Escape')
    await expect(menus()).toHaveCount(1)
    await library.keyboard.press('ArrowDown')
    await expect(active(0)).toHaveText('編輯資訊…')
    await library.keyboard.press('ArrowUp')
    // from the first item up to the last, in view
    await library.keyboard.press('ArrowRight')
    await library.keyboard.press('ArrowUp')
    await expect(active(1)).toHaveText('新增收藏…')
    await expect.poll(() => inView(active(1))).toBe(true)
    await library.keyboard.press('ArrowUp')
    await expect(active(1)).toHaveText('書單 36')
    await library.keyboard.press('Enter')
    await expect(menus()).toHaveCount(0)
    await expect.poll(() => inCollection('書單 36')).toBe(1)
    // and the focus is the book's again, as before the menu
    await expect(library.locator('.book-tile').first()).toBeFocused()
    await library.keyboard.press('ArrowRight')
    await expect(library.locator('.book-tile').nth(1)).toBeFocused()
  })

  test('Esc closes a menu from its own items, and a dialog opened from one gives the focus back to the book', async () => {
    const { library } = ctx
    const first = library.locator('.book-tile').first()
    await openOnCollections()
    await library.keyboard.press('Escape')
    await expect(menus()).toHaveCount(0)
    await expect(first).toBeFocused()
    // the last item, from none: 移除…
    await library.keyboard.press('ContextMenu')
    await library.keyboard.press('ArrowUp')
    await expect(active(0)).toHaveText('移除…')
    await library.keyboard.press('Enter')
    await expect(library.locator('.dialog-backdrop')).toBeVisible()
    await library.keyboard.press('Escape')
    await expect(library.locator('.dialog-backdrop')).toHaveCount(0)
    await expect(first).toBeFocused()
  })

  test('the pointer resting on a menu leaves the highlight to the keys, and takes it when it moves', async () => {
    const { library } = ctx
    await library.locator('.book-tile').first().click({ button: 'right' })
    await library.hover('.menu-item:has-text("加入收藏")')
    const sub = menus().nth(1)
    await sub.locator('.menu-item').nth(12).hover()
    await expect(active(1)).toHaveText('書單 13')
    for (let i = 0; i < 17; i++) await library.keyboard.press('ArrowDown')
    // (the list has scrolled under the pointer)
    await library.waitForTimeout(300)
    await expect(active(1)).toHaveText('書單 30')
    const pointed = (await sub.locator('.menu-item').nth(26).boundingBox())!
    await library.mouse.move(pointed.x + 40, pointed.y + 16)
    await expect(active(1)).toHaveText('書單 27')
    await library.keyboard.press('Escape')
    await library.keyboard.press('Escape')
    await expect(menus()).toHaveCount(0)
  })
})
