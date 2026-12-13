import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { importFixtures, launchApp, Launched, openReader } from './launch'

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
    // from the command bar, Tab goes to the books: one stop for the whole grid
    await library.locator('.command-bar button').last().focus()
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
    await expect(library.locator('.menu .menu-item').first()).toHaveText('打開')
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
    await library.locator('.command-bar button').last().focus()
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

