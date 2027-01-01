import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, readFileSync, statSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { importFixtures, launchApp, Launched, openReader, slowWindows } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// Work the reader does in the background, and what a page turn costs elsewhere: page counts
// kept for each layout and counted when the reader is idle; how far a book is read, sent to
// the library alone and written to library.json within 10 s.

async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const s = (window as any).__folioReader?.useReader.getState()
    return s?.status === 'ready' && !!s.relocation
  }, null, { timeout: 60_000 })
}

/** The state of the background page count when the reader became ready, and the pages it showed (a moment later: once it is known where the story ends). */
async function countState(page: Page): Promise<{ complete: boolean; done: boolean; total: number }> {
  await page.waitForFunction(() => (window as any).__folioReader.useReader.getState().relocation.totalPages !== undefined)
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

  test('saved counts a chapter shown contradicts (another edition, other fonts) are counted again', async () => {
    const id = await ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.find((b) => b.title.includes('Alice'))!.id)
    let reader = await openReader(ctx.app, ctx.library, 'Alice')
    await waitReady(reader)
    expect(await complete(reader)).toBe(true)
    const total = (await countState(reader)).total
    await closeReader(reader)
    // counts saved for another edition: every chapter a page longer
    const saved = (await ctx.library.evaluate((bookId) => window.folio.getBookData(bookId), id)).pageCounts!
    const wrong = saved.map((c) => ({ key: c.key, pages: c.pages.map((n) => (n ? n + 1 : 0)) }))
    await ctx.library.evaluate(([bookId, pageCounts]) => window.folio.saveBookData(bookId as string, { pageCounts } as never), [id, wrong])

    reader = await openReader(ctx.app, ctx.library, 'Alice')
    await waitReady(reader)
    await watchCounting(reader)
    // the page shown has fewer pages than saved: the layout is counted again, and saved so
    await expect.poll(() => complete(reader), { timeout: 90_000 }).toBe(true)
    expect((await counting(reader)).renditions).toBe(1)
    expect((await countState(reader)).total).toBe(total)
    await expect
      .poll(async () => {
        const counts = (await ctx.library.evaluate((bookId) => window.folio.getBookData(bookId), id)).pageCounts!
        // the layout counted again, saved first, with the pages first counted for it
        return JSON.stringify(counts[0].pages) === JSON.stringify(saved.find((c) => c.key === counts[0].key)?.pages)
      })
      .toBe(true)
    await closeReader(reader)
  })

  // A Chinese novel's chapter runs to 70,000 characters, and to lay it out is most of what opening
  // the book takes: it was laid out as it loaded, in the reader's style, and in its own fonts
  test('a long chapter is laid out once as its book opens, with highlights in it too', async () => {
    const id = await ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.find((b) => b.title.includes('西遊記'))!.id)
    await ctx.library.evaluate((id) => window.folio.saveBookData(id, { chinese: { asked: true } } as never), id)
    /** Opens the book: how much of the layouts of its chapter was done again, and the chapter's marks. */
    const layouts = async (): Promise<{ whole: number; page: Page }> => {
      const events: any[] = []
      const [page] = await Promise.all([
        ctx.app.waitForEvent('window', (p) => p.url().includes(id)),
        ctx.library.evaluate((id) => window.folio.openBook(id), id)
      ])
      const cdp = await page.context().newCDPSession(page)
      cdp.on('Tracing.dataCollected', ({ value }) => events.push(...value))
      await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline'] } })
      await waitReady(page)
      const done = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve))
      await cdp.send('Tracing.end')
      await done
      // (the chapter has over 1,000 things to lay out, the window around it a few hundred)
      const whole = events.filter((e) => e.name === 'Layout' && e.args?.beginData?.dirtyObjects > 1000).length
      return { whole, page }
    }
    const first = await layouts()
    expect(first.whole, 'layouts of the whole chapter').toBe(1)
    const cfis: string[] = await first.page.evaluate(() => {
      const contents = (window as any).__folioReader.getEngine().rendition.getContents()[0]
      const paragraphs = [...contents.document.querySelectorAll('p')].filter((p: any) => p.textContent.length > 100)
      return [0, 1].map((n) => {
        const text = contents.document.createTreeWalker(paragraphs[n], NodeFilter.SHOW_TEXT).nextNode()
        const range = contents.document.createRange()
        range.setStart(text, 0)
        range.setEnd(text, 12)
        return contents.cfiFromRange(range)
      })
    })
    await closeReader(first.page)
    const now = Date.now()
    const annotations = cfis.map((cfi, n) => ({ id: `once-${n}`, color: 'yellow', cfi, text: '', createdAt: now, updatedAt: now }))
    await ctx.library.evaluate(([id, annotations]) => window.folio.saveBookData(id as string, { annotations } as never), [id, annotations] as const)
    const marked = await layouts()
    expect(marked.whole, 'layouts of the whole chapter, with highlights').toBe(1)
    // ...and they are drawn on their words
    await expect
      .poll(() =>
        marked.page.evaluate((cfi) => {
          const contents = (window as any).__folioReader.getEngine().rendition.getContents()[0]
          const frame = contents.window.frameElement.getBoundingClientRect()
          const words = contents.range(cfi).getClientRects()[0]
          const mark = document.querySelector('.reader-viewport g.epubjs-hl rect, .reader-viewport g[data-epubcfi] rect')?.getBoundingClientRect()
          return mark ? [Math.round(mark.left - frame.left - words.left), Math.round(mark.top - frame.top - words.top)].map(Math.abs) : null
        }, cfis[0])
      )
      .toEqual([0, 0])
    await ctx.library.evaluate((id) => window.folio.saveBookData(id, { annotations: [] } as never), id)
    await closeReader(marked.page)
  })

  // epub.js gives a chapter its layout anew at every turn, and where its text falls was worked out
  // again each time (another size of page does need that: reader-place.spec)
  test('turning a page works nothing out again', async () => {
    const id = await ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.find((b) => b.title.includes('西遊記'))!.id)
    await ctx.library.evaluate((id) => window.folio.saveBookData(id, { chinese: { asked: true } } as never), id)
    const reader = await openReader(ctx.app, ctx.library, '西遊記')
    await waitReady(reader)
    const place = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)
    await reader.evaluate(async () => {
      const { getEngine, useReader } = (window as any).__folioReader
      await getEngine().goToToc(useReader.getState().toc[0])
    })
    await reader.waitForTimeout(500)
    await reader.evaluate(() => {
      const [contents] = (window as any).__folioReader.getEngine().rendition.getContents()
      const set = contents.onTypeSet
      ;(window as any).__set = 0
      contents.onTypeSet = () => {
        ;(window as any).__set++
        set.call(contents)
      }
    })
    const times = (): Promise<number> => reader.evaluate(() => (window as any).__set)
    for (let i = 0; i < 4; i++) {
      const here = await place()
      await reader.keyboard.press('ArrowRight')
      await expect.poll(place).not.toBe(here)
    }
    expect(await times()).toBe(0)
    await closeReader(reader)
  })

  // Read anew for each chapter, the faces had the size of every character worked out again: half a
  // second at every chapter of a Chinese novel. What a chapter keeps after it is gone, all its
  // text would be kept by.
  test("a chapter is lent the window's Chinese faces, and gives them back", async () => {
    const page = await openReader(ctx.app, ctx.library, '西遊記')
    await waitReady(page)
    const lent = await page.evaluate(async () => {
      const w = window as any
      const engine = w.__folioReader.getEngine()
      const doc = (): Document => engine.rendition.getContents()[0].document
      const chinese = (of: Document): FontFace[] => [...of.fonts].filter((face) => /Noto Serif TC"?$/.test(face.family))
      const first = doc()
      const faces = chinese(first)
      const sections = engine.book.spine.spineItems
      await engine.goTo(sections[Math.floor(sections.length / 2)].href)
      const second = doc()
      const now = chinese(second)
      return {
        faces: faces.length,
        another: second !== first,
        same: now.length === faces.length && now.every((face, i) => face === faces[i]),
        inUse: now.filter((face) => face.status === 'loaded').length,
        left: chinese(first).length
      }
    })
    expect(lent).toMatchObject({ another: true, same: true, left: 0 })
    expect(lent.faces).toBeGreaterThan(100)
    // (the characters are in one file, each of the marks in another)
    expect(lent.inUse).toBeGreaterThan(5)
    await closeReader(page)
  })

  test('the page count stands aside while pages turn: no chapter is laid out in the second after a turn', async () => {
    const reader = await openReader(ctx.app, ctx.library, '西遊記')
    await waitReady(reader)
    await watchCounting(reader)
    // the count has started (after the book's locations are taken)
    await expect.poll(async () => (await counting(reader)).displays.length, { timeout: 60_000 }).toBeGreaterThan(0)
    // (the chapter waited for can have started in the very millisecond of the first turn)
    const started = (await counting(reader)).displays.length
    const turns: number[] = []
    for (let i = 0; i < 8; i++) {
      turns.push(Date.now())
      await reader.keyboard.press('ArrowRight')
      await reader.waitForTimeout(300)
    }
    await reader.waitForTimeout(2500)
    const displays = (await counting(reader)).displays.slice(started)
    // it went on once the pages were still...
    expect(displays.some((d) => d > turns[turns.length - 1])).toBe(true)
    // ...and never started a chapter just after a turn
    const tooSoon = displays.filter((d) => turns.some((t) => d >= t && d < t + 900))
    expect(tooSoon, `turns ${turns.join(' ')}; chapters laid out at ${displays.join(' ')}`).toEqual([])
    await expect.poll(() => complete(reader), { timeout: 120_000 }).toBe(true)
    await closeReader(reader)
  })

  test("Search offers to go to a page as soon as the book's page count reaches it", async () => {
    const reader = await openReader(ctx.app, ctx.library, 'Alice')
    await waitReady(reader)
    await reader.keyboard.press('Control+f')
    await reader.locator('.search-panel input').fill('500')
    // the search for the text is done, and the book has fewer pages
    await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().searchDone)).toBe(true)
    await expect(reader.locator('.goto-row')).toHaveCount(0)
    // the page count grows (a smaller window, a larger type): the offer follows it
    await reader.evaluate(() => {
      const { useReader } = (window as any).__folioReader
      useReader.setState((s: any) => ({ relocation: { ...s.relocation, totalPages: 900 } }))
    })
    await expect(reader.locator('.goto-row')).toBeVisible()
    await closeReader(reader)
  })

  test("a Chinese book's chapters are counted at the pages the page shows them on", async () => {
    // counted afresh: what the hidden page counts, before any chapter is shown
    const id = await ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.find((b) => b.title.includes('西遊記'))!.id)
    await ctx.library.evaluate((bookId) => window.folio.saveBookData(bookId, { pageCounts: [] }), id)
    const reader = await openReader(ctx.app, ctx.library, '西遊記')
    await waitReady(reader)
    await expect.poll(() => reader.evaluate(() => !!(window as any).__folioReader.getEngine().paginator?.done), { timeout: 120_000 }).toBe(true)
    const counted: number[] = await reader.evaluate(() => (window as any).__folioReader.getEngine().estimator.measuredCounts())
    // each chapter shown, and the pages it has on the page
    const shown: number[] = []
    for (let i = 0; i < counted.length; i++) {
      const total: number = await reader.evaluate(async (index) => {
        const engine = (window as any).__folioReader.getEngine()
        await engine.rendition.display(engine.book.spine.spineItems[index].href)
        await new Promise((r) => setTimeout(r, 1000))
        return engine.location?.start?.index === index ? engine.location.start.displayed.total : -1
      }, i)
      // (a section outside the reading order isn't shown on its own)
      shown.push(total < 0 ? counted[i] : total)
    }
    expect(counted.length).toBeGreaterThan(10)
    expect(shown).toEqual(counted)
    await closeReader(reader)
  })
})

async function relocation(page: Page): Promise<{ location: string; progress: number }> {
  return page.evaluate(() => {
    const r = (window as any).__folioReader.useReader.getState().relocation
    return { location: r.location, progress: r.progress }
  })
}

/** Turns pages once the book's text is measured (until then its progress is a guess, made good later). */
async function turnPages(reader: Page, n: number): Promise<void> {
  await reader.waitForFunction(() => (window as any).__folioReader.useReader.getState().relocation?.progressGuessed === false, null, {
    timeout: 60_000
  })
  for (let i = 0; i < n; i++) {
    const before = (await relocation(reader)).location
    await reader.keyboard.press('ArrowRight')
    await expect.poll(async () => (await relocation(reader)).location).not.toBe(before)
    await reader.waitForTimeout(250)
  }
}

async function libraryProgress(library: Page): Promise<number> {
  return library.evaluate(async () => (await window.folio.getLibrary()).books[0].progress)
}

const libraryFile = (userData: string): string => join(userData, 'library', 'library.json')

test.describe.serial('Pagewell reading progress', () => {
  test('a page turn tells the library only how far the book is read, and library.json is written within 10 s, not at every turn', async () => {
    const ctx = await launchApp()
    try {
      await importFixtures(ctx.library, ['alice.epub'])
      await ctx.library.click('nav >> text="全部"')
      const id = await ctx.library.evaluate(async () => (await window.folio.getLibrary()).books[0].id)
      const reader = await openReader(ctx.app, ctx.library, 'Alice')
      await waitReady(reader)
      await reader.waitForTimeout(1500)
      await ctx.library.evaluate(() => {
        const w = window as any
        w.__heard = { library: 0, progress: 0, stats: 0 }
        window.folio.onLibraryChanged(() => w.__heard.library++)
        window.folio.onBookProgress(() => w.__heard.progress++)
        window.folio.onStatsChanged(() => w.__heard.stats++)
      })
      // every write of library.json while the pages turn
      let writtenAt = statSync(libraryFile(ctx.userData)).mtimeMs
      let writes = 0
      const watch = setInterval(() => {
        const at = statSync(libraryFile(ctx.userData), { throwIfNoEntry: false })?.mtimeMs
        if (at && at !== writtenAt) {
          writes++
          writtenAt = at
        }
      }, 5)
      const start = Date.now()
      await turnPages(reader, 8)
      clearInterval(watch)
      const heard = await ctx.library.evaluate(() => (window as any).__heard)
      expect(heard.progress).toBeGreaterThanOrEqual(8)
      expect(heard.library).toBe(0)
      // at most one write in 10 s (it was one a turn)
      expect(writes).toBeLessThanOrEqual(Math.ceil((Date.now() - start) / 10_000))
      // the book's tile shows how far it is read
      const { progress } = await relocation(reader)
      await expect(ctx.library.locator(`.book-tile[data-book-id="${id}"] .progress-text`)).toHaveText(`${Math.max(1, Math.floor(progress * 100))}%`)
      // reading time, added every 15 s of reading, is sent alone too
      const stats = await ctx.library.evaluate(() => (window as any).__heard.stats)
      await reader.evaluate((bookId) => window.folio.addReadingTime(15, bookId), id)
      await expect.poll(() => ctx.library.evaluate(() => (window as any).__heard.stats)).toBe(stats + 1)
      expect(await ctx.library.evaluate(() => (window as any).__heard.library)).toBe(0)
      await expect
        .poll(() => JSON.parse(readFileSync(libraryFile(ctx.userData), 'utf8')).books[0].progress, { timeout: 15_000 })
        .toBe(progress)
    } finally {
      await ctx.app.close()
    }
  })

  test('turning pages, quitting and opening the book again keeps the place', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'pagewell-e2e-progress-'))
    let ctx = await launchApp(userData)
    let place: { location: string; progress: number }
    try {
      await importFixtures(ctx.library, ['alice.epub'])
      const reader = await openReader(ctx.app, ctx.library, 'Alice')
      await waitReady(reader)
      await turnPages(reader, 6)
      place = await relocation(reader)
    } finally {
      await ctx.app.close()
    }
    ctx = await launchApp(userData)
    try {
      expect(await libraryProgress(ctx.library)).toBe(place.progress)
      const reader = await openReader(ctx.app, ctx.library, 'Alice')
      await waitReady(reader)
      expect(await relocation(reader)).toEqual(place)
    } finally {
      await ctx.app.close()
    }
  })

  // Where the story of a book ends, before its licence, was found a moment after the page was shown:
  // a book left at 76% opened at 49%, and the library was told so.
  test('how far a book is read is told right from the first as it opens again, on a slow PC', async () => {
    const ctx = await launchApp()
    try {
      await ctx.app.context().addInitScript(() => {
        const told: unknown[] = ((window as any).__told = [])
        let reader: any
        Object.defineProperty(window, '__folioReader', {
          configurable: true,
          get: () => reader,
          set: (given) => {
            reader = given
            given.useReader.subscribe((s: any, was: any) => {
              if (s.relocation && s.relocation !== was.relocation) told.push([s.relocation.progress, s.relocation.totalPages, s.relocation.storyEnded])
            })
          }
        })
      })
      const told = (page: Page): Promise<[number, number | undefined, boolean][]> => page.evaluate(() => (window as any).__told)
      for (const [i, file] of ['alice.azw3', 'alice.epub'].entries()) {
        await importFixtures(ctx.library, [file])
        const id = await ctx.library.evaluate(async (ending) => (await window.folio.getLibrary()).books.find((b) => b.originalPath?.endsWith(ending))!.id, file)
        const open = async (): Promise<Page> => {
          const [page] = await Promise.all([ctx.app.waitForEvent('window', (p) => p.url().includes(id)), ctx.library.evaluate((id) => window.folio.openBook(id), id)])
          await waitReady(page)
          return page
        }
        const first = await open()
        await first.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0.42))
        await turnPages(first, 2)
        await first.waitForFunction(() => (window as any).__folioReader.useReader.getState().relocation.pagesCounted, null, { timeout: 60_000 })
        const left = (await told(first)).at(-1)!
        await closeReader(first)
        if (!i) await slowWindows(ctx.app, 4)
        const again = await open()
        await again.waitForTimeout(2500)
        const places = await told(again)
        // (the number of its pages not before it is known, and no other)
        for (const [progress, pages] of places) expect([progress, pages ?? left[1]], file).toEqual(left.slice(0, 2))
        expect(places.at(-1), file).toEqual(left)
        await closeReader(again)
      }
    } finally {
      await ctx.app.close()
    }
  })

  test("quitting (Ctrl+Q) writes what the windows save as they close: the place read and the reader's size", async () => {
    const userData = mkdtempSync(join(tmpdir(), 'pagewell-e2e-quit-'))
    const ctx = await launchApp(userData)
    try {
      await importFixtures(ctx.library, ['alice.epub'])
      const reader = await openReader(ctx.app, ctx.library, 'Alice')
      await waitReady(reader)
      await turnPages(reader, 2)
      await setReaderSize(ctx, 900, 700)
      // the place the window saves as it closes (its last relocation, not sent yet)
      await reader.evaluate(() => (window as any).__folioReader.useReader.setState((s: any) => ({ data: { ...s.data, progress: 0.777 } })))
      const closed = ctx.app.waitForEvent('close')
      await ctx.library.evaluate(() => window.folio.quit())
      await closed
    } finally {
      await ctx.app.close().catch(() => undefined)
    }
    const saved = JSON.parse(readFileSync(libraryFile(userData), 'utf8'))
    expect(saved.books[0].progress).toBe(0.777)
    expect(saved.settings.readerBounds.width).toBe(900)
  })

  test('Windows signing out or shutting down writes the progress that waits', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'pagewell-e2e-session-'))
    let ctx = await launchApp(userData)
    let progress = 0
    try {
      await importFixtures(ctx.library, ['alice.epub'])
      const reader = await openReader(ctx.app, ctx.library, 'Alice')
      await waitReady(reader)
      // pages turned since library.json was last written
      for (let i = 0; i < 3 && JSON.parse(readFileSync(libraryFile(userData), 'utf8')).books[0].progress === progress; i++) {
        await turnPages(reader, 1)
        progress = (await relocation(reader)).progress
      }
      expect(JSON.parse(readFileSync(libraryFile(userData), 'utf8')).books[0].progress).not.toBe(progress)
      // the session ends (Windows says so to every window), and the app is ended without a quit
      await ctx.app.evaluate(({ BrowserWindow }) => {
        for (const win of BrowserWindow.getAllWindows()) win.emit('session-end')
      })
      const pid = await ctx.app.evaluate(() => process.pid)
      const closed = ctx.app.waitForEvent('close')
      process.kill(pid)
      await closed
    } catch (err) {
      await ctx.app.close()
      throw err
    }
    expect(JSON.parse(readFileSync(libraryFile(userData), 'utf8')).books[0].progress).toBe(progress)
    ctx = await launchApp(userData)
    try {
      expect(await libraryProgress(ctx.library)).toBe(progress)
    } finally {
      await ctx.app.close()
    }
  })

  test('after a crash the place in the book is kept, and the library has the progress of 10 s before', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'pagewell-e2e-crash-'))
    let ctx = await launchApp(userData)
    let written: number
    let place: { location: string; progress: number }
    try {
      await importFixtures(ctx.library, ['alice.epub'])
      const reader = await openReader(ctx.app, ctx.library, 'Alice')
      await waitReady(reader)
      await turnPages(reader, 4)
      written = (await relocation(reader)).progress
      // the progress waits at most 10 s to be written...
      await expect
        .poll(() => JSON.parse(readFileSync(libraryFile(userData), 'utf8')).books[0].progress, { timeout: 15_000 })
        .toBe(written)
      // ...and the place in the book less than a second
      await turnPages(reader, 3)
      place = await relocation(reader)
      await reader.waitForTimeout(1000)
    } finally {
      // the app's own process, ended as a crash ends it (the process Playwright started is a shell)
      const pid = await ctx.app.evaluate(() => process.pid)
      const closed = ctx.app.waitForEvent('close')
      process.kill(pid)
      await closed
    }
    ctx = await launchApp(userData)
    try {
      expect(await libraryProgress(ctx.library)).toBe(written)
      const reader = await openReader(ctx.app, ctx.library, 'Alice')
      await waitReady(reader)
      expect((await relocation(reader)).location).toBe(place.location)
      await expect.poll(() => libraryProgress(ctx.library)).toBe(place.progress)
    } finally {
      await ctx.app.close()
    }
  })
})

/** Which reading libraries a window has run, from the sources of its scripts: epub.js, pdf.js. */
async function librariesRun(page: Page): Promise<{ epubjs: boolean; pdfjs: boolean }> {
  const cdp = await page.context().newCDPSession(page)
  const scripts: string[] = []
  cdp.on('Debugger.scriptParsed', (e) => {
    if (/\/assets\//.test(e.url)) scripts.push(e.scriptId)
  })
  // (enabling the debugger reports every script the page has parsed)
  await cdp.send('Debugger.enable')
  await page.waitForTimeout(300)
  const run = { epubjs: false, pdfjs: false }
  for (const scriptId of scripts) {
    const { scriptSource } = await cdp.send('Debugger.getScriptSource', { scriptId })
    // (its keys in storage; Pagewell's own code reads places, which begin with epubcfi()
    run.epubjs ||= scriptSource.includes('epubjs:')
    run.pdfjs ||= scriptSource.includes('GlobalWorkerOptions')
  }
  await cdp.detach()
  return run
}

test.describe.serial('Pagewell reader windows', () => {
  test('an EPUB window runs no pdf.js, and a PDF window no epub.js', async () => {
    const ctx = await launchApp()
    try {
      await importFixtures(ctx.library, ['alice.epub', 'sample.pdf'])
      const epub = await openReader(ctx.app, ctx.library, 'Alice')
      await waitReady(epub)
      expect(await librariesRun(epub)).toEqual({ epubjs: true, pdfjs: false })
      await closeReader(epub)
      const pdf = await openReader(ctx.app, ctx.library, 'Sample PDF')
      await waitReady(pdf)
      expect(await librariesRun(pdf)).toEqual({ epubjs: false, pdfjs: true })
    } finally {
      await ctx.app.close()
    }
  })

  test("an engine that won't load is the app's files to repair, not a damaged book", async () => {
    const ctx = await launchApp()
    try {
      await importFixtures(ctx.library, ['alice.epub'])
      // the EPUB engine's file can't be read (a damaged or partly removed install)
      await ctx.app.evaluate(({ session }) => {
        session.defaultSession.webRequest.onBeforeRequest({ urls: ['file://*/*'] }, (details, callback) =>
          callback({ cancel: /\/assets\/epub-engine-[^/]*\.js$/.test(details.url) })
        )
      })
      const reader = await openReader(ctx.app, ctx.library, 'Alice')
      const overlay = reader.locator('.reader-overlay.error')
      await expect(overlay).toContainText('頁頁缺少開啟這本書需要的檔案')
      await expect(overlay).toContainText('修復頁頁')
      await expect(overlay).not.toContainText('損毀')
    } finally {
      await ctx.app.close()
    }
  })
})
