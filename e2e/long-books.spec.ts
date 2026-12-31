import { expect, Page, test } from '@playwright/test'
import { createHash } from 'crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { FIXTURES, importFixtures, launchApp, Launched, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// Long books, as Taiwan reads web novels: TXT files of 10 to 30 MB, in hundreds of chapters.

async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const s = (window as any).__folioReader?.useReader.getState()
    return s?.status === 'ready' && !!s.relocation
  }, null, { timeout: 60_000 })
}

/** Notes each hidden rendition the engine makes to count pages (as performance.spec.ts does). */
async function watchCounting(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as any
    const book = w.__folioReader.getEngine().book
    w.__counting = { renditions: 0 }
    const renderTo = book.renderTo.bind(book)
    book.renderTo = (...args: unknown[]) => {
      w.__counting.renditions++
      return renderTo(...args)
    }
  })
}

async function counting(page: Page): Promise<{ renditions: number }> {
  return page.evaluate(() => (window as any).__counting)
}

async function closeReader(page: Page): Promise<void> {
  const closed = page.waitForEvent('close')
  await page.close()
  await closed
}

/** A book's saved locations once they are taken: how many, a hash of them all, the first and the last. */
async function savedLocations(ctx: Launched, title: string): Promise<{ count: number; sha256: string; first: string; last: string }> {
  const id = await ctx.library.evaluate(async (part) => (await window.folio.getLibrary()).books.find((b) => b.title.includes(part))!.id, title)
  const reader = await openReader(ctx.app, ctx.library, title)
  await waitReady(reader)
  let saved: string | undefined
  await expect
    .poll(async () => (saved = (await ctx.library.evaluate((bookId) => window.folio.getBookData(bookId), id)).locations), { timeout: 120_000 })
    .toBeTruthy()
  await closeReader(reader)
  const cfis: string[] = JSON.parse(saved!)
  return { count: cfis.length, sha256: createHash('sha256').update(saved!).digest('hex'), first: cfis[0], last: cfis[cfis.length - 1] }
}

test.describe.serial('Pagewell long books', () => {
  let ctx: Launched

  test.beforeAll(async () => {
    ctx = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
    await importFixtures(ctx.library, ['alice.epub', 'xiyouji.epub', 'hongloumeng.txt'])
  })

  test.afterAll(async () => {
    await ctx?.app.close()
  })

  test("a book's locations are the ones taken before they were taken faster: saved places and highlights stay where they were", async () => {
    // Taken by Pagewell 1.9 (fe95e97), before the locations were read without a rest. A
    // change that means to move them raises LOCATIONS_VERSION (pages.ts) and takes these again.
    // (紅樓夢's say since 1.11 which way its chapters were made: txt-places.ts moves older ones.)
    const before: Record<string, Awaited<ReturnType<typeof savedLocations>>> = {
      Alice: {
        count: 168,
        sha256: '3f140873161cd508f34426099b04c5962b7814c560747a1da08ebf4eb2669468',
        first: 'epubcfi(/6/4!/4,/2[pg-header]/2[pg-header-heading]/1:0,/18/2/6/4/1:14)',
        last: 'epubcfi(/6/30!/4/2[pg-footer],/86/1:210,/96/1:253)'
      },
      西遊記: {
        count: 754,
        sha256: 'b3f98efe6a19933eb00910035837f445146af6d2282284d81c82f9ee1abf20f9',
        first: 'epubcfi(/6/4!/4,/2[pg-header]/2[pg-header-heading]/1:0,/10[id00003]/1:117)',
        last: 'epubcfi(/6/26!/4/2[pg-footer],/86/1:239,/96/1:253)'
      },
      紅樓夢: {
        count: 920,
        sha256: '5860747a344a953432867d4765989c9c1a09f8b730db238d14850bb065a8eace',
        first: 'epubcfi(/6/2[c2-1]!/4,/2/1:0,/20/1:48)',
        last: 'epubcfi(/6/246[c2-123]!/4,/156/1:212,/162/1:251)'
      }
    }
    for (const title of Object.keys(before)) expect(await savedLocations(ctx, title), title).toEqual(before[title])
  })

  test('the chapters the page count lays out are let go again: none is held once the count is done', async () => {
    const id = await ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.find((b) => b.title.includes('紅樓夢'))!.id)
    await ctx.library.evaluate((bookId) => window.folio.saveBookData(bookId, { pageCounts: [] }), id)
    const reader = await openReader(ctx.app, ctx.library, '紅樓夢')
    await waitReady(reader)
    await expect.poll(() => reader.evaluate(() => !!(window as any).__folioReader.getEngine().paginator?.done), { timeout: 180_000 }).toBe(true)
    const held = await reader.evaluate(() => {
      const engine = (window as any).__folioReader.getEngine()
      const shown = engine.rendition.manager.views.all().map((v: any) => v.section.index)
      return {
        sections: engine.book.spine.spineItems.length,
        // a chapter epub.js holds keeps its document (and its markup, once laid out)
        held: engine.book.spine.spineItems.filter((s: any) => s.document || s.output).map((s: any) => s.index),
        shown
      }
    })
    expect(held.sections).toBeGreaterThan(100)
    // only what the page shows
    expect(held.held.filter((index: number) => !held.shown.includes(index))).toEqual([])
    await closeReader(reader)
  })
})

/**
 * A web novel as it is saved: its title and author at the top, then chapter after chapter,
 * three times the text of 紅樓夢 (about 2.6 million characters).
 */
function webNovel(): string {
  const lines = readFileSync(join(FIXTURES, 'hongloumeng.txt'), 'utf8').split(/\r?\n/)
  const start = lines.findIndex((line) => line.startsWith('*** START OF'))
  const end = lines.findIndex((line) => line.startsWith('*** END OF'))
  const text = lines.slice(start + 1, end).join('\n')
  return ['長夜書（測試長篇）', '作者：測試', '', text, text, text].join('\n')
}

test.describe.serial('Pagewell a web novel too long to count', () => {
  let ctx: Launched
  let reader: Page

  test.beforeAll(async () => {
    ctx = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
    const file = join(mkdtempSync(join(tmpdir(), 'pagewell-novel-')), 'web-novel.txt')
    writeFileSync(file, webNovel())
    await ctx.library.evaluate((p) => window.folio.importFiles([p]), file)
    await expect
      .poll(async () => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books[0]?.metadataReady), { timeout: 60_000 })
      .toBe(true)
  })

  test.afterAll(async () => {
    await ctx?.app.close()
  })

  test('the library names it by the title and author at its top, not by its file', async () => {
    const book = await ctx.library.evaluate(async () => (await window.folio.getLibrary()).books[0])
    expect({ title: book.title, author: book.author }).toEqual({ title: '長夜書（測試長篇）', author: '測試' })
  })

  test("it shows how far it is read, and each chapter's pages, without counting the book's", async () => {
    reader = await openReader(ctx.app, ctx.library, '長夜書')
    await waitReady(reader)
    await watchCounting(reader)
    await reader.waitForFunction(() => (window as any).__folioReader.useReader.getState().relocation?.progressGuessed === false, null, {
      timeout: 120_000
    })
    const locations = await reader.evaluate(() => (window as any).__folioReader.getEngine().book.locations.length())
    expect(locations).toBeGreaterThan(2000)
    // no page laid out in the background, now or later
    await reader.waitForTimeout(4000)
    expect((await counting(reader)).renditions).toBe(0)
    const r = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation)
    expect(r).toMatchObject({ tooLongToCount: true, pagesCounted: false })
    // the footer: how far into the book, and what is left of the chapter, counted on the page
    await expect(reader.locator('.footer-count')).toHaveText(/^\d+%$/)
    await expect(reader.locator('.footer-left')).toBeVisible()
    // the contents list chapters without pages, which would be estimates
    await reader.keyboard.press('Control+t')
    await expect(reader.locator('.toc-row').first()).toBeVisible()
    expect(await reader.locator('.toc-row').count()).toBeGreaterThan(300)
    await expect(reader.locator('.toc-page')).toHaveCount(0)
    await reader.keyboard.press('Escape')
  })

  test('it names no page, which would be an estimate: not in a jump back, in search, or to go to', async () => {
    // a jump through the contents: back, not back to page 3,512
    await reader.keyboard.press('Control+t')
    await reader.locator('.toc-row').nth(40).click()
    await expect(reader.locator('.jump-btn.left')).toHaveText('返回')
    // search: results without pages...
    await reader.keyboard.press('Control+f')
    await reader.locator('.search-panel input').fill('劉姥姥')
    await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().searchDone), { timeout: 60_000 }).toBe(true)
    expect(await reader.locator('.result-row').count()).toBeGreaterThan(0)
    await expect(reader.locator('.result-page')).toHaveCount(0)
    // ...and no page to go to
    await reader.locator('.search-panel input').fill('3000')
    await expect(reader.locator('.result-row')).toHaveCount(0)
    await expect(reader.locator('.goto-row')).toHaveCount(0)
    await reader.keyboard.press('Escape')
  })

  test('it names no pages either once every chapter is measured, as each is when shown', async () => {
    await reader.evaluate(() => {
      const engine = (window as any).__folioReader.getEngine()
      for (let i = 0; i < engine.estimator.sectionCount; i++) if (!engine.estimator.isMeasured(i)) engine.estimator.measure(i, 5)
      engine.emitRelocation()
    })
    expect(await reader.evaluate(() => (window as any).__folioReader.getEngine().estimator.complete)).toBe(true)
    expect(await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.tooLongToCount)).toBe(true)
    await expect(reader.locator('.footer-count')).toHaveText(/^\d+%$/)
    await reader.keyboard.press('Control+t')
    await expect(reader.locator('.toc-row').first()).toBeVisible()
    await expect(reader.locator('.toc-page')).toHaveCount(0)
    await reader.keyboard.press('Escape')
  })

  test('a page turn moves how far the book is read', async () => {
    const before = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.progress)
    for (let i = 0; i < 3; i++) {
      const location = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)
      await reader.keyboard.press('ArrowRight')
      await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)).not.toBe(location)
    }
    const after = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.progress)
    expect(after).toBeGreaterThan(before)
    await closeReader(reader)
  })
})
