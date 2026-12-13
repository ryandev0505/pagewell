import { expect, Page, test } from '@playwright/test'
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
})

