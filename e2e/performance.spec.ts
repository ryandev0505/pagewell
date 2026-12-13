import { expect, Page, test } from '@playwright/test'
import { join } from 'path'
import { importFixtures, launchApp, Launched, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// Work the reader does in the background, and what a page turn costs elsewhere: page counts
// kept for each layout and counted when the reader is idle.

async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const s = (window as any).__folioReader?.useReader.getState()
    return s?.status === 'ready' && !!s.relocation
  }, null, { timeout: 60_000 })
}

/** The state of the background page count when the reader became ready, and the pages it showed. */
async function countState(page: Page): Promise<{ complete: boolean; done: boolean; total: number }> {
  return page.evaluate(() => {
    const w = window as any
    const engine = w.__folioReader.getEngine()
    return { complete: !!engine.estimator?.complete, done: !!engine.paginator?.done, total: w.__folioReader.useReader.getState().relocation.totalPages }
  })
}

/** Notes each hidden rendition the engine makes to count pages, and when it lays out a chapter. */
async function watchCounting(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as any
    const book = w.__folioReader.getEngine().book
    w.__counting = { renditions: 0, displays: [] as number[], turns: [] as number[] }
    const renderTo = book.renderTo.bind(book)
    book.renderTo = (...args: unknown[]) => {
      const rendition = renderTo(...args)
      w.__counting.renditions++
      const display = rendition.display.bind(rendition)
      rendition.display = (...a: unknown[]) => {
        w.__counting.displays.push(Date.now())
        return display(...a)
      }
      return rendition
    }
  })
}

async function counting(page: Page): Promise<{ renditions: number; displays: number[]; turns: number[] }> {
  return page.evaluate(() => (window as any).__counting)
}

async function complete(page: Page): Promise<boolean> {
  return page.evaluate(() => !!(window as any).__folioReader.getEngine()?.estimator?.complete)
}

async function closeReader(page: Page): Promise<void> {
  const closed = page.waitForEvent('close')
  await page.close()
  await closed
}

async function setReaderSize(ctx: Launched, width: number, height: number): Promise<void> {
  await ctx.app.evaluate(({ BrowserWindow }, size) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))!
    win.setBounds(size)
  }, { width, height })
}

test.describe.serial('Pagewell background work', () => {
  let ctx: Launched

  test.beforeAll(async () => {
    ctx = await launchApp()
    await importFixtures(ctx.library, ['alice.epub', 'xiyouji.epub'])
  })

  test.afterAll(async () => {
    await ctx?.app.close()
  })

  test('pages counted in a layout are kept: the next open in it counts nothing and shows exact numbers', async () => {
    let reader = await openReader(ctx.app, ctx.library, 'Alice')
    await waitReady(reader)
    await expect.poll(() => complete(reader), { timeout: 90_000 }).toBe(true)
    // the count is saved with the book, for this layout
    const id = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().bookId)
    await expect
      .poll(async () => (await ctx.library.evaluate((bookId) => window.folio.getBookData(bookId), id)).pageCounts?.length ?? 0)
      .toBe(1)
    const total = (await countState(reader)).total
    await closeReader(reader)

    reader = await openReader(ctx.app, ctx.library, 'Alice')
    await waitReady(reader)
    // from the first page shown: every page known, nothing to count
    expect(await countState(reader)).toEqual({ complete: true, done: true, total })
    await watchCounting(reader)
    await reader.waitForTimeout(2500)
    expect((await counting(reader)).renditions).toBe(0)
    await closeReader(reader)
  })

  test('pages are counted again only once a window has stopped changing size, and a size seen before needs no count', async () => {
    const reader = await openReader(ctx.app, ctx.library, 'Alice')
    await waitReady(reader)
    expect(await complete(reader)).toBe(true)
    const before = await ctx.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))!.getBounds())
    await watchCounting(reader)
    // a window dragged to another size: it changes again and again
    for (let i = 0; i < 6; i++) {
      await setReaderSize(ctx, 900 + i * 24, 700)
      await reader.waitForTimeout(350)
    }
    expect((await counting(reader)).renditions).toBe(0)
    // ...and once it stops, the new size is counted, once
    await expect.poll(() => complete(reader), { timeout: 90_000 }).toBe(true)
    expect((await counting(reader)).renditions).toBe(1)
    // back to the size it had: counted before, so nothing to count
    await setReaderSize(ctx, before.width, before.height)
    await reader.waitForTimeout(2500)
    expect(await complete(reader)).toBe(true)
    expect((await counting(reader)).renditions).toBe(1)
    await closeReader(reader)
  })

  test('the page count stands aside while pages turn: no chapter is laid out in the second after a turn', async () => {
    const reader = await openReader(ctx.app, ctx.library, '西遊記')
    await waitReady(reader)
    await watchCounting(reader)
    // the count has started (after the book's locations are taken)
    await expect.poll(async () => (await counting(reader)).displays.length, { timeout: 60_000 }).toBeGreaterThan(0)
    const turns: number[] = []
    for (let i = 0; i < 8; i++) {
      turns.push(Date.now())
      await reader.keyboard.press('ArrowRight')
      await reader.waitForTimeout(300)
    }
    await reader.waitForTimeout(2500)
    const { displays } = await counting(reader)
    // it went on once the pages were still...
    expect(displays.some((d) => d > turns[turns.length - 1])).toBe(true)
    // ...and never started a chapter just after a turn
    const tooSoon = displays.filter((d) => turns.some((t) => d >= t && d < t + 900))
    expect(tooSoon, `turns ${turns.join(' ')}; chapters laid out at ${displays.join(' ')}`).toEqual([])
    await expect.poll(() => complete(reader), { timeout: 120_000 }).toBe(true)
    await closeReader(reader)
  })
})
