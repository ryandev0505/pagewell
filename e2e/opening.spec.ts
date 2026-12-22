// A window resized or maximised while its book is opening. epub.js takes the chapter it is
// loading away for the new size and shows none in its place until it has shown a first page:
// the book stayed on its loading ring for good, at its saved place above all.
import { expect, Page, test } from '@playwright/test'
import { importFixtures, launchApp, Launched } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

let ctx: Launched
test.beforeAll(async () => {
  ctx = await launchApp()
  await importFixtures(ctx.library, ['hongloumeng.txt', 'alice.epub', 'xiyouji.epub', 'manga.cbz'])
})
test.afterAll(async () => ctx?.app.close())

const idOf = (file: string): Promise<string> =>
  ctx.library.evaluate(async (name) => (await window.folio.getLibrary()).books.find((b) => b.originalPath?.endsWith(name))!.id, file)

async function open(id: string): Promise<Page> {
  const [page] = await Promise.all([
    ctx.app.waitForEvent('window', (p) => p.url().includes(id)),
    ctx.library.evaluate((bookId) => window.folio.openBook(bookId), id)
  ])
  return page
}

async function close(page: Page): Promise<void> {
  const closed = page.waitForEvent('close')
  await page.evaluate(() => window.folio.closeWindow()).catch(() => undefined)
  await closed
}

const savedPlace = (id: string): Promise<string | undefined> =>
  ctx.library.evaluate(async (bookId) => (await window.folio.getBookData(bookId)).location, id)

/** The book is open: its page is uncovered, and tells its place, which is in view. */
async function shown(page: Page): Promise<{ location: string; place: string }> {
  const state = (): Promise<any> =>
    page.evaluate(() => {
      const { useReader, getEngine } = (window as any).__folioReader ?? {}
      if (!getEngine?.()) return { open: false, status: 'loading its engine' }
      const { status, relocation } = useReader.getState()
      const frame = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')
      const uncovered = !!frame && getComputedStyle(frame).visibility === 'visible'
      const engine = getEngine()
      return {
        open: status === 'ready' && !!relocation && uncovered && engine.inView(relocation.location),
        status,
        uncovered,
        location: relocation?.location,
        place: relocation?.place
      }
    })
  await expect.poll(async () => ((await state()).open ? 'open' : JSON.stringify(await state())), { timeout: 15_000 }).toBe('open')
  // (and stays so: the page is laid out again once the window has settled)
  await page.waitForTimeout(1500)
  const settled = await state()
  expect(settled.open).toBe(true)
  return settled
}

/** Opens a book and changes its window's size at a moment while it loads, then once more. */
async function openResized(id: string, moment: 'frame' | 'styles'): Promise<Page> {
  const page = await open(id)
  await page.waitForFunction(
    (when) => {
      const frame = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')
      return when === 'frame' ? !!frame : !!frame?.contentDocument?.getElementById('folio-reader-style')
    },
    moment,
    { polling: 'raf', timeout: 60_000 }
  )
  const resize = (width: number, height: number): Promise<void> =>
    ctx.app.evaluate(
      ({ BrowserWindow }, [bookId, w, h]) => BrowserWindow.getAllWindows().find((win) => win.webContents.getURL().includes(String(bookId)))!.setContentSize(Number(w), Number(h)),
      [id, width, height]
    )
  await resize(900, 640)
  await page.waitForTimeout(60)
  await resize(980, 700)
  return page
}

for (const moment of ['frame', 'styles'] as const) {
  test(`a book opened for the first time shows its beginning, its window resized at its ${moment}`, async () => {
    // (a book's first page is its cover, or its text)
    for (const file of ['hongloumeng.txt', 'alice.epub', 'manga.cbz']) {
      const id = await idOf(file)
      const begins = async (page: Page): Promise<string> => {
        await shown(page)
        const { index, displayed } = await page.evaluate(() => (window as any).__folioReader.getEngine().location.start)
        await close(page)
        await ctx.library.evaluate((bookId) => window.folio.saveBookData(bookId, { location: undefined }), id)
        return `section ${index}, page ${displayed.page}`
      }
      const asItOpens = await begins(await open(id))
      expect(await begins(await openResized(id, moment)), file).toBe(asItOpens)
    }
  })

  test(`a book opens at the place it was left at, its window resized at its ${moment}`, async () => {
    for (const [file, turns] of [
      ['alice.epub', 4],
      ['xiyouji.epub', 5],
      ['manga.cbz', 3]
    ] as const) {
      const id = await idOf(file)
      const left = await open(id)
      await shown(left)
      const forward = file === 'manga.cbz' ? 'ArrowLeft' : 'ArrowRight'
      for (let i = 0; i < turns; i++) {
        const before = await left.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)
        await left.keyboard.press(forward)
        await expect.poll(() => left.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)).not.toBe(before)
      }
      await shown(left)
      await close(left)
      const place = await savedPlace(id)
      expect(place, file).toBeTruthy()

      // (in the scrolling view too, which has another manager in epub.js)
      for (const scrollMode of file === 'alice.epub' ? ['paged', 'vertical'] : ['paged']) {
        await ctx.library.evaluate((mode) => window.folio.updateSettings({ reader: { scrollMode: mode } } as never), scrollMode)
        const page = await openResized(id, moment)
        const there = await shown(page)
        // (the reader's place: in a window of another size its page can begin a line before it)
        expect(there.place, `${file}, ${scrollMode}`).toBe(place)
        await close(page)
        expect(await savedPlace(id), `${file}, ${scrollMode}`).toBe(place)
      }
      await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'paged' } } as never))
      // back at the beginning, for the next moment
      await ctx.library.evaluate((bookId) => window.folio.saveBookData(bookId, { location: undefined }), id)
    }
  })
}

// In the scrolling view epub.js asks for a chapter again when it finds it in view before it
// is shown (as it looks while the page scrolls): it loaded the chapter's frame once more, the
// first showing, which the reader waited for, never ended, and the page stayed blank.
test('a chapter gone to in the scrolling view is shown, however often epub.js asks for it meanwhile', async () => {
  const id = await idOf('hongloumeng.txt')
  await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'vertical' } } as never))
  const page = await open(id)
  try {
    await shown(page)
    for (const n of [20, 57, 94, 31]) {
      const went = await page.evaluate(async (n) => {
        const engine = (window as any).__folioReader.getEngine()
        const manager = engine.rendition.manager
        const going = engine.goToToc(engine.flatToc[n].item).then(() => 'went')
        // as scrolling does, each frame while the chapter is on its way
        const until = Date.now() + 1500
        await new Promise<void>((done) => {
          const look = (): void => {
            manager.update()
            if (Date.now() < until) requestAnimationFrame(look)
            else done()
          }
          requestAnimationFrame(look)
        })
        return Promise.race([going, new Promise((r) => setTimeout(() => r('still on its way after 15 s'), 15_000))])
      }, n)
      expect(went, `chapter ${n}`).toBe('went')
      // ...and the page is not blank: the chapter asked for is in view
      const section = await page.evaluate((n) => (window as any).__folioReader.getEngine().flatToc[n].spineIndex, n)
      await expect
        .poll(() => page.evaluate(() => (window as any).__folioReader.getEngine().rendition.manager.views.all().filter((v: any) => v.displayed).map((v: any) => v.section.index)), {
          message: `chapter ${n}`
        })
        .toContain(section)
    }
  } finally {
    await close(page)
    await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'paged' } } as never))
  }
})

// The scrolling view lets go of a chapter far out of view, and shows it again when the reader
// comes back to it: it was shown as it had been, with no frame, a blank the height of the
// chapter, and the reader could not get back above it.
test('chapters read past in the scrolling view are there again on the way back up', async () => {
  await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'vertical' } } as never))
  try {
    for (const [file, start] of [
      ['alice.epub', 4],
      ['hongloumeng.txt', 3]
    ] as const) {
      const page = await open(await idOf(file))
      try {
        await shown(page)
        await page.evaluate((n) => { const e = (window as any).__folioReader.getEngine(); return e.goTo(e.book.spine.spineItems[n].href) }, start)
        await page.waitForTimeout(1500)
        // the chapter at the middle of the window, and whether it shows its text
        const middle = (): Promise<{ at: number | null; text: number }> =>
          page.evaluate(() => {
            const box = document.querySelector('.epub-container')!.getBoundingClientRect()
            const y = box.top + box.height / 2
            const views = (window as any).__folioReader.getEngine().rendition.manager.views.all()
            const view = views.find((v: any) => { const b = v.element.getBoundingClientRect(); return b.top <= y && b.bottom >= y })
            return { at: view ? view.index : null, text: view?.iframe?.contentDocument?.body?.textContent?.trim().length ?? 0 }
          })
        const height = await page.evaluate(() => document.querySelector('.epub-container')!.clientHeight)
        const scroll = (by: number): Promise<void> => page.evaluate((by) => document.querySelector('.epub-container')!.scrollBy(0, by), by)
        const textOf = (section: number): Promise<number> =>
          page.evaluate((n) => {
            const view = (window as any).__folioReader.getEngine().rendition.manager.views.all().find((v: any) => v.index === n)
            return view?.iframe?.contentDocument?.body?.textContent?.trim().length ?? 0
          }, section)
        const blanks: string[] = []
        const look = async (step: string): Promise<{ at: number | null; text: number }> => {
          const now = await middle()
          if (now.at === null || now.text) return now
          // (a chapter on its way has no text for a moment, on a busy PC longer: a blank one stays so)
          let text = 0
          for (let i = 0; i < 10 && !text; i++) {
            await page.waitForTimeout(100)
            text = await textOf(now.at)
          }
          if (!text) blanks.push(`${step}: section ${now.at}`)
          return now
        }
        let at = start
        for (let i = 0; i < 160 && at < start + 3; i++) {
          await scroll(height * 0.9)
          await page.waitForTimeout(250)
          at = (await look(`down ${i}`)).at ?? at
        }
        expect(at, `${file}, read down`).toBeGreaterThanOrEqual(start + 3)
        for (let i = 0; i < 240 && at > start - 1; i++) {
          await scroll(-height * 0.9)
          await page.waitForTimeout(250)
          at = (await look(`up ${i}`)).at ?? at
        }
        expect(at, `${file}, back up`).toBeLessThanOrEqual(start - 1)
        expect(blanks, file).toEqual([])
      } finally {
        await close(page)
      }
    }
  } finally {
    await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'paged' } } as never))
  }
})

// A place that names only its chapter (epubcfi(/6/10)), as other readers and old saves have it:
// epub.js could not read it, and the book stayed on its loading ring for good.
test('a place that names only its chapter opens at that chapter, and one that names none at the beginning', async () => {
  const id = await idOf('alice.epub')
  const opens = async (place: string | undefined, scrollMode = 'paged', then?: (page: Page) => Promise<void>): Promise<number> => {
    await ctx.library.evaluate((mode) => window.folio.updateSettings({ reader: { scrollMode: mode } } as never), scrollMode)
    await ctx.library.evaluate(({ id, place }) => window.folio.saveBookData(id, { location: place }), { id, place })
    const page = await open(id)
    try {
      await shown(page)
      await then?.(page)
      return await page.evaluate(() => (window as any).__folioReader.getEngine().location.start.index)
    } finally {
      await close(page)
    }
  }
  try {
    for (const place of ['epubcfi(/6/10)', 'epubcfi(/6/10!)', 'epubcfi(/6/10[chapter])']) expect(await opens(place), place).toBe(4)
    expect(await opens('epubcfi(/6/10)', 'vertical'), 'scrolling').toBe(4)
    // ...and gone to from within the book
    const goneTo = async (page: Page): Promise<void> => {
      await page.evaluate(() => (window as any).__folioReader.getEngine().goTo('epubcfi(/6/12)'))
      await expect.poll(() => page.evaluate(() => (window as any).__folioReader.getEngine().location.start.index)).toBe(5)
    }
    expect(await opens('epubcfi(/6/10)', 'paged', goneTo)).toBe(5)
    // one that names no chapter: the beginning, where a book opened for the first time opens
    const beginning = await opens(undefined)
    for (const place of ['epubcfi(/6)', 'epubcfi(/6/999)']) expect(await opens(place), place).toBe(beginning)
  } finally {
    await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'paged' } } as never))
    await ctx.library.evaluate((bookId) => window.folio.saveBookData(bookId, { location: undefined }), id)
  }
})
