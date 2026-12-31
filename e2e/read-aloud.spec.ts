import { expect, Page, test } from '@playwright/test'
import JSZip from 'jszip'
import { writeFileSync } from 'fs'
import { join } from 'path'
import { importFixtures, launchApp, Launched, openReader, selectWords } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// Read aloud (聽書) with the fake voice of the reader's test hook: it speaks nothing and
// tells of words and ends on a timer, as Windows' voices do (a test machine may have none).

let ctx: Launched

async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
  await page.waitForFunction(() => !!(window as any).__folioReader.useReader.getState().relocation, null, { timeout: 30_000 })
}

/** What reading aloud is doing in a reader window. */
async function aloud(page: Page): Promise<any> {
  return page.evaluate(() => {
    const hook = (window as any).__folioReader
    const s = hook.readAloud.state()
    const engine = hook.getEngine()
    return {
      phase: s.phase,
      lang: s.lang,
      voice: s.voice?.id ?? null,
      sentence: s.sentence,
      spoken: hook.readAloud.spoken(),
      location: hook.useReader.getState().relocation?.location,
      section: engine?.pagesInView?.()?.start.index,
      place: hook.useReader.getState().data.readAloud
    }
  })
}

async function useFake(page: Page, options: Record<string, unknown> = {}): Promise<void> {
  await page.evaluate((o) => (window as any).__folioReader.readAloud.useFakeVoices(o), options)
}

/** Whether the mark on the sentence being read is drawn on the pages in view, at a size. */
async function markInView(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const view = document.querySelector('.reader-viewport')!.getBoundingClientRect()
    return [...document.querySelectorAll('g[ref="folio-speech"] rect')].some((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 2 && r.height > 2 && r.left < view.right && r.right > view.left && r.top < view.bottom && r.bottom > view.top
    })
  })
}

/** Text, without its spaces and soft hyphens (the page and the voice part words differently). */
const squeeze = (s: string): string => s.replace(/[\s­]+/g, '')

/** Opens a book, with reading aloud's place forgotten and the fake voice in place. */
async function openBook(title: string, fake: Record<string, unknown> = {}): Promise<Page> {
  await ctx.library.evaluate(async (part) => {
    const book = (await window.folio.getLibrary()).books.find((b) => b.title.includes(part))
    if (book) await window.folio.saveBookData(book.id, { readAloud: undefined })
  }, title)
  const reader = await openReader(ctx.app, ctx.library, title)
  await waitReady(reader)
  await useFake(reader, fake)
  return reader
}

/** Turns to the start of a chapter from the contents. */
async function goToChapter(reader: Page, label: string): Promise<void> {
  await reader.click('button[aria-label="目錄"]')
  await reader.click(`.toc-row:has-text("${label}")`)
  await expect
    .poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation?.chapterLabel ?? ''))
    .toContain(label)
  await reader.waitForTimeout(500)
}

/**
 * Opens the last page with some words on it before a chapter, and gives that chapter's section
 * and the page's text. (On a small window, as on CI, the very last page can hold only a row of
 * asterisks, which reading aloud passes by.)
 */
async function pageBefore(reader: Page, label: string, letters = 40): Promise<{ chapter: number; text: string }> {
  await goToChapter(reader, label)
  const chapter = (await aloud(reader)).section
  const visible = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText())
  for (let turns = 0; turns < 4; turns++) {
    const from = (await aloud(reader)).location
    await reader.keyboard.press('ArrowLeft')
    // (the turn is over when its place is told: on the way into the chapter before, the text of a
    // page in its middle is there for a moment)
    await expect.poll(async () => (await aloud(reader)).location).not.toBe(from)
    const text = await visible()
    if ((text.match(/\p{L}/gu)?.length ?? 0) >= letters) {
      await expect.poll(async () => (await aloud(reader)).section).toBe(chapter - 1)
      return { chapter, text }
    }
  }
  throw new Error(`no page with words before ${label}`)
}

const bar = (reader: Page) => reader.locator('[data-testid="read-aloud-bar"]')

test.describe.serial('Pagewell read aloud', () => {
  test.beforeAll(async () => {
    ctx = await launchApp()
    await importFixtures(ctx.library, ['alice.epub', 'vertical.epub', 'hongloumeng.txt', 'alice.azw3', 'plates.epub'])
  })

  test.afterAll(async () => {
    await ctx?.app.close()
  })

  test('read aloud starts from the page in view and marks the sentence', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 40 })
    await goToChapter(reader, 'CHAPTER I.')
    const visible: string = await reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText())
    await reader.click('button[aria-label="朗讀（Ctrl+Shift+U）"]')
    await expect(bar(reader)).toBeVisible()
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    const state = await aloud(reader)
    // an English book, read by the English voice
    expect(state.lang).toBe('en')
    expect(state.voice).toBe('fake-en-us')
    // from the first sentence on the page, a paragraph at a time
    expect(squeeze(visible).slice(0, 200)).toContain(squeeze(state.spoken[0].text).slice(0, 20))
    await expect.poll(() => markInView(reader)).toBe(true)
    await expect(reader.locator('button.read-aloud-btn')).toHaveAttribute('aria-pressed', 'true')
    // the mark is the page's own: not a highlight of the book
    expect((await reader.evaluate(() => (window as any).__folioReader.useReader.getState().data.annotations.length))).toBe(0)
    await reader.close()
  })

  test('the mark goes from sentence to sentence', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 15 })
    await goToChapter(reader, 'CHAPTER I.')
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).sentence?.index ?? -1).toBeGreaterThanOrEqual(0)
    const first = (await aloud(reader)).sentence
    const box = await reader.locator('g[ref="folio-speech"]').first().boundingBox()
    await expect.poll(async () => (await aloud(reader)).sentence.index, { timeout: 30_000 }).toBeGreaterThan(first.index + 1)
    const later = await reader.locator('g[ref="folio-speech"]').first().boundingBox()
    expect(later).not.toEqual(box)
    // one mark at a time
    expect(await reader.locator('g[ref="folio-speech"]').count()).toBe(1)
    await reader.close()
  })

  test('pause and resume', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 30 })
    await goToChapter(reader, 'CHAPTER I.')
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).sentence?.index ?? -1).toBeGreaterThanOrEqual(1)
    await bar(reader).locator('button[aria-label="暫停"]').click()
    await expect.poll(async () => (await aloud(reader)).phase).toBe('paused')
    const paused = await aloud(reader)
    await reader.waitForTimeout(1500)
    const still = await aloud(reader)
    expect(still.sentence.index).toBe(paused.sentence.index)
    expect(still.spoken.length).toBe(paused.spoken.length)
    // the mark stays on the sentence it paused at
    expect(await markInView(reader)).toBe(true)
    // it goes on from that sentence
    await bar(reader).locator('button[aria-label="播放"]').click()
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    const resumed = await aloud(reader)
    expect(squeeze(resumed.spoken[resumed.spoken.length - 1].text)).toContain(squeeze(paused.sentence.text))
    await expect.poll(async () => (await aloud(reader)).sentence.index, { timeout: 30_000 }).toBeGreaterThan(paused.sentence.index)
    // Space pauses too, and goes on
    await reader.keyboard.press('Space')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('paused')
    await reader.keyboard.press('Space')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    // the sentence before, and back again
    const at = (await aloud(reader)).sentence.index
    await bar(reader).locator('button[aria-label="上一句"]').click()
    await expect.poll(async () => (await aloud(reader)).sentence.index).toBe(at - 1)
    expect((await aloud(reader)).phase).toBe('playing')
    await bar(reader).locator('button[aria-label="下一句"]').click()
    await expect.poll(async () => (await aloud(reader)).sentence.index).toBeGreaterThanOrEqual(at)
    await reader.close()
  })

  test('after a click on the bar, Space still pauses', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 60 })
    await goToChapter(reader, 'CHAPTER I.')
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).sentence?.index ?? -1).toBeGreaterThanOrEqual(0)
    const at = (await aloud(reader)).sentence.index
    await bar(reader).locator('button[aria-label="下一句"]').click()
    await expect.poll(async () => (await aloud(reader)).sentence.index).toBe(at + 1)
    // Space pauses: it does not press "next sentence" again
    await reader.keyboard.press('Space')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('paused')
    expect((await aloud(reader)).sentence.index).toBe(at + 1)
    await reader.close()
  })

  test('the speed is chosen from the bar, and kept', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 30 })
    await goToChapter(reader, 'CHAPTER I.')
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    await bar(reader).locator('button[aria-label^="語速"]').click()
    await reader.click('.menu-item:has-text("1.5×")')
    // the sentence being read is read again, faster
    await expect.poll(async () => (await aloud(reader)).spoken.at(-1).rate).toBe(1.5)
    await expect(bar(reader).locator('button[aria-label^="語速"]')).toContainText('1.5×')
    expect(await reader.evaluate(() => localStorage.getItem('folio:read-aloud-rate'))).toBe('1.5')
    await bar(reader).locator('button[aria-label^="語速"]').click()
    await reader.click('.menu-item:has-text("1×") >> nth=0')
    await expect.poll(async () => (await aloud(reader)).spoken.at(-1).rate).toBe(1)
    await reader.close()
  })

  test('a voice that does not tell where it is reads one sentence at a time', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 8, boundaries: false })
    await goToChapter(reader, 'CHAPTER I.')
    await reader.keyboard.press('Control+Shift+U')
    // each sentence is its own utterance, and the mark follows them
    const seen = new Set<number>()
    await expect
      .poll(
        async () => {
          const state = await aloud(reader)
          const last = state.spoken.at(-1)
          if (state.sentence && last && squeeze(last.text) === squeeze(state.sentence.text)) seen.add(state.sentence.index)
          return seen.size
        },
        { timeout: 30_000, intervals: [50] }
      )
      .toBeGreaterThanOrEqual(3)
    await expect.poll(() => markInView(reader)).toBe(true)
    await reader.close()
  })

  test('a long first sentence from a voice not yet known is given its time', async () => {
    // a voice that tells nothing, at a natural pace: the first sentence of chapter I takes
    // about 12 s, longer than a voice that tells where it is may stay silent
    const reader = await openBook('Wonderland', { msPerChar: 40, boundaries: false })
    await goToChapter(reader, 'CHAPTER I.')
    await reader.evaluate(() => {
      const hook = (window as any).__folioReader
      const view = hook.getEngine().shownSections()[0]
      const p = [...view.document.querySelectorAll('p')].find((el: any) => /^\s*Alice was/.test(el.textContent ?? '')) as Element
      const range = view.document.createRange()
      range.selectNodeContents(p)
      range.collapse(true)
      hook.readAloud.start({ cfi: view.cfiFromRange(range) })
    })
    await expect.poll(async () => (await aloud(reader)).spoken.length).toBeGreaterThan(0)
    const first = (await aloud(reader)).spoken[0].text as string
    expect(first.length).toBeGreaterThan(250)
    await expect.poll(async () => (await aloud(reader)).spoken.length, { timeout: 40_000 }).toBeGreaterThan(1)
    // it was read once, to its end, and reading went on
    const spoken: string[] = (await aloud(reader)).spoken.map((s: any) => s.text)
    expect(spoken.filter((s) => s === first)).toHaveLength(1)
    expect((await aloud(reader)).phase).toBe('playing')
    await reader.close()
  })

  test('the right-click menu reads aloud from the page, and stops', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 30 })
    await goToChapter(reader, 'CHAPTER I.')
    const box = (await reader.locator('.reader-viewport').boundingBox())!
    await reader.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.5, { button: 'right' })
    await reader.click('.menu .menu-item:has-text("從這一頁朗讀")')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    await reader.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.5, { button: 'right' })
    await reader.click('.menu .menu-item:has-text("停止朗讀")')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('off')
    await reader.close()
  })

  test('the page turns by itself as the voice reads on', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 3 })
    await goToChapter(reader, 'CHAPTER I.')
    const start = await aloud(reader)
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).location, { timeout: 30_000 }).not.toBe(start.location)
    const turned = await aloud(reader)
    expect(turned.phase).toBe('playing')
    expect(turned.section).toBe(start.section)
    // the sentence being read is on the new page
    await expect.poll(() => markInView(reader)).toBe(true)
    // and the place saved is the start of that sentence
    await expect.poll(async () => (await aloud(reader)).place ?? '').toMatch(/^epubcfi\(/)
    await reader.close()
  })

  test('reading goes on into the next chapter', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 3 })
    const { chapter: chapterTwo, text: lastPage } = await pageBefore(reader, 'CHAPTER II.')
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).sentence?.section ?? -1, { timeout: 30_000 }).toBe(chapterTwo)
    // it began on chapter I's last page: a page of little text is read before a poll sees it
    expect(squeeze(lastPage)).toContain(squeeze((await aloud(reader)).spoken[0].text).slice(0, 20))
    // the page went with it, and the voice goes on reading
    await expect.poll(async () => (await aloud(reader)).section).toBe(chapterTwo)
    await expect.poll(() => markInView(reader)).toBe(true)
    expect((await aloud(reader)).phase).toBe('playing')
    await reader.close()
  })

  test('laid out anew just as the next chapter is turned to, the book reads that chapter, not the one after', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 3 })
    const { chapter: chapterTwo } = await pageBefore(reader, 'CHAPTER II.')
    // the first turn to it is undone: the layout under way put the book back at its place
    await reader.evaluate(() => {
      const engine = (window as any).__folioReader.getEngine()
      const open = engine.openSection.bind(engine)
      let undone = false
      engine.openSection = async (section: number) => (undone ? open(section) : (undone = true))
    })
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).sentence?.section ?? -1, { timeout: 30_000 }).toBeGreaterThanOrEqual(chapterTwo)
    expect((await aloud(reader)).sentence.section).toBe(chapterTwo)
    await expect.poll(() => markInView(reader)).toBe(true)
    await reader.close()
  })

  test('a minimized window reads on into the next chapter', async () => {
    // a real window, minimized: CI only (a PC in use runs the tests hidden, where Chromium
    // never slows a window down). Minimized, the page gets about one animation frame a
    // second (measured on CI, 2026-12-13), which epub.js waits on to turn a page.
    test.skip(process.env.PAGEWELL_HIDDEN === '1', 'minimizes a real window: runs on CI')
    const reader = await openBook('Wonderland', { msPerChar: 3 })
    const { chapter: chapterTwo } = await pageBefore(reader, 'CHAPTER II.')
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    const minimized = (): Promise<boolean> =>
      ctx.app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))
        win?.minimize()
        return win?.isMinimized() ?? false
      })
    await expect.poll(minimized).toBe(true)
    // with the window minimized, the voice and its page go on into chapter II
    await expect.poll(async () => (await aloud(reader)).sentence?.section ?? -1, { timeout: 30_000 }).toBe(chapterTwo)
    await expect.poll(async () => (await aloud(reader)).section, { timeout: 15_000 }).toBe(chapterTwo)
    expect((await aloud(reader)).phase).toBe('playing')
    await reader.close()
  })

  test('while the next chapter is looked for, the voice is not started again', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 3 })
    const { chapter: chapterTwo } = await pageBefore(reader, 'CHAPTER II.')
    // looking for the next chapter takes a while, as past a long run of pages of pictures
    await reader.evaluate(() => {
      const engine = (window as any).__folioReader.getEngine()
      const hasText = engine.sectionHasText.bind(engine)
      engine.sectionHasText = async (i: number) => {
        await new Promise((r) => setTimeout(r, 12_000))
        return hasText(i)
      }
    })
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).sentence?.section ?? -1, { timeout: 45_000 }).toBe(chapterTwo)
    // the watchdog kept quiet meanwhile: nothing was read twice
    const spoken: string[] = (await aloud(reader)).spoken.map((s: any) => s.text)
    expect(spoken.length).toBeGreaterThan(1)
    expect(new Set(spoken).size).toBe(spoken.length)
    await reader.close()
  })

  test('pages of pictures are passed by, and reading stops at the end of the book', async () => {
    // a cover, a chapter, a full-page plate, and a last chapter
    const reader = await openBook('插圖本', { msPerChar: 2 })
    const title: string = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().book.title)
    expect(title).toBeTruthy()
    expect((await aloud(reader)).section).toBe(0)
    await reader.keyboard.press('Control+Shift+U')
    // the cover has nothing to read: the chapter after it is read
    await expect.poll(async () => (await aloud(reader)).sentence?.section ?? -1).toBe(1)
    expect(squeeze((await aloud(reader)).spoken[0].text)).toMatch(/^第一回/)
    const sections = new Set<number>()
    await expect
      .poll(
        async () => {
          const state = await aloud(reader)
          if (state.sentence) sections.add(state.sentence.section)
          return state.phase
        },
        { timeout: 40_000, intervals: [100] }
      )
      .toBe('off')
    // the plate was passed by; the book's last chapter was read to its end
    expect([...sections].sort()).toEqual([1, 3])
    const spoken = (await aloud(reader)).spoken.map((s: any) => squeeze(s.text)).join('')
    expect(spoken).toContain('製作說明')
    await expect(bar(reader)).toHaveCount(0)
    await reader.close()
  })

  for (const scrollMode of ['paged', 'vertical']) {
    test(`a book the voice has read to its end is finished, after a look elsewhere and back too (${scrollMode})`, async () => {
      const finished = (set?: boolean): Promise<boolean> =>
        ctx.library.evaluate(async (set) => {
          const book = (await window.folio.getLibrary()).books.find((b) => b.title.includes('Published'))!
          if (set !== undefined) await window.folio.updateBook(book.id, { finished: set })
          return !!book.finished
        }, set)
      const setScroll = (scrollMode: string): Promise<unknown> =>
        ctx.library.evaluate((scrollMode) => window.folio.updateSettings({ reader: { scrollMode } as any }), scrollMode)
      if (scrollMode === 'paged') await importFixtures(ctx.library, ['published.epub'])
      await finished(false)
      await setScroll(scrollMode)
      const reader = await openBook('Published', { msPerChar: 2 })
      await goToChapter(reader, 'CHAPTER I.')
      // (a page turned: the way back from the contents is to this page, not to where the book opened)
      const first = (await aloud(reader)).location
      await reader.keyboard.press('PageDown')
      await expect.poll(async () => (await aloud(reader)).location).not.toBe(first)
      await reader.keyboard.press('Control+Shift+U')
      await expect.poll(async () => (await aloud(reader)).sentence?.section ?? -1).toBe(1)
      await reader.click('button[aria-label="目錄"]')
      await reader.click('.toc-row:has-text("Imprint")')
      await expect.poll(async () => (await aloud(reader)).section).toBe(0)
      await reader.keyboard.press('Alt+ArrowLeft')
      await expect.poll(() => reader.evaluate(() => !!(window as any).__folioReader.useReader.getState().jump?.forward)).toBe(true)
      expect(await finished()).toBe(false)
      // (from here on, no key and no click)
      await expect.poll(() => finished(), { timeout: 60_000 }).toBe(true)
      await reader.close()
      await setScroll('paged')
    })
  }

  test('turning the page while it reads: it reads on from the page turned to', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 30 })
    await goToChapter(reader, 'CHAPTER I.')
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).sentence?.index ?? -1).toBeGreaterThanOrEqual(0)
    const first = (await aloud(reader)).sentence.index
    const before = (await aloud(reader)).location
    await reader.click('.page-arrow.right')
    await expect.poll(async () => (await aloud(reader)).location).not.toBe(before)
    // the voice leaves the page it was on for the one turned to
    await expect.poll(async () => (await aloud(reader)).sentence.index).toBeGreaterThan(first + 3)
    await expect.poll(() => markInView(reader)).toBe(true)
    expect((await aloud(reader)).phase).toBe('playing')
    await reader.close()
  })

  // The page is told of a moment after it is turned; a word read in that moment, no longer on the
  // page, turned it back
  test('pages turned while it reads stay turned, however often and whenever', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 4 })
    await goToChapter(reader, 'CHAPTER II.')
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).sentence?.index ?? -1).toBeGreaterThanOrEqual(0)
    const at = (): Promise<{ section: number; left: number }> =>
      reader.evaluate(() => {
        const engine = (window as any).__folioReader.getEngine()
        return { section: engine.pagesInView().start.index, left: engine.rendition.manager.container.scrollLeft }
      })
    /** Whether a chapter is just being put in the place of another: its page is known a moment later. */
    const between = (): Promise<boolean> =>
      reader.evaluate(() => {
        const engine = (window as any).__folioReader.getEngine()
        const [view] = engine.rendition.manager.visible()
        return view?.section.index !== engine.pagesInView().start.index
      })
    const back: string[] = []
    for (let i = 0; i < 24; i++) {
      const before = await at()
      await reader.keyboard.press('ArrowRight')
      // (the voice, quick as it is, can only have gone on from there)
      await reader.waitForTimeout(60 + ((i * 37) % 200))
      await expect.poll(between, { intervals: [20] }).toBe(false)
      const after = await at()
      if (after.section < before.section || (after.section === before.section && after.left <= before.left)) back.push(`${i}: ${JSON.stringify([before, after])}`)
    }
    expect(back).toEqual([])
    expect((await aloud(reader)).phase).toBe('playing')
    await reader.close()
  })

  // Going to a page by its number goes through the pages before it: the voice, told of each, turned back
  test('gone elsewhere while it reads (a page by its number, a search result, Home): it stays there and reads on from there', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 6 })
    const at = (): Promise<{ page: number; section: number; read: number }> =>
      reader.evaluate(() => {
        const { getEngine, useReader, readAloud } = (window as any).__folioReader
        return { page: useReader.getState().relocation.pageLeft, section: getEngine().pagesInView().start.index, read: readAloud.state().sentence?.section ?? -1 }
      })
    const go = (move: string): Promise<void> => reader.evaluate(`(async () => { const engine = window.__folioReader.getEngine(); await ${move} })()`)
    await goToChapter(reader, 'CHAPTER II.')
    await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.pagesCounted), { timeout: 60_000 }).toBe(true)
    const start = (await at()).page
    await reader.keyboard.press('Control+Shift+U')
    const settled = async (what: string): Promise<{ page: number; section: number }> => {
      // (long enough for the voice to have turned back)
      await reader.waitForTimeout(700)
      await expect.poll(async () => { const { section, read } = await at(); return read - section }, { message: `${what}: read where it is` }).toBe(0)
      expect((await aloud(reader)).phase).toBe('playing')
      return at()
    }
    for (const page of [start + 9, start + 3, start + 14]) {
      await expect.poll(async () => (await aloud(reader)).sentence?.index ?? -1).toBeGreaterThanOrEqual(0)
      await go(`engine.goToPage(${page})`)
      const now = await settled(`page ${page}`)
      // (the voice, quick as it is, can only have gone on from there)
      expect(now.page).toBeGreaterThanOrEqual(page - 1)
      expect(now.page).toBeLessThanOrEqual(page + 4)
    }
    // just after the voice has turned a page itself, when what it is told of a move is taken for its own
    const turned = (): Promise<void> =>
      reader.evaluate(async () => {
        const { useReader } = (window as any).__folioReader
        const was = useReader.getState().relocation.location
        while (useReader.getState().relocation.location === was) await new Promise((later) => setTimeout(later, 5))
      })
    await turned()
    await go('engine.goToProgress(0)')
    expect((await settled('Home')).section).toBeLessThanOrEqual(2)
    await turned()
    const found = await reader.evaluate(async () => {
      const engine = (window as any).__folioReader.getEngine()
      const [chapter] = engine.book.spine.spineItems.slice(-3)
      const doc = (await chapter.load(engine.book.load.bind(engine.book))).ownerDocument
      const words = [...doc.querySelectorAll('p')].find((p: any) => p.textContent.length > 200)!
      const cfi = chapter.cfiFromElement(words)
      return { cfi, section: chapter.index }
    })
    await go(`engine.showSearchResult({ location: ${JSON.stringify(found.cfi)} })`)
    expect((await settled('a search result')).section).toBe(found.section)
    await reader.close()
  })

  test('type made larger, which moves the sentence being read to a later page: it is read on from, not the top of the page', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 60 })
    await goToChapter(reader, 'CHAPTER I.')
    await reader.keyboard.press('ArrowRight')
    await reader.waitForTimeout(500)
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    await bar(reader).locator('button[aria-label="暫停"]').click()
    await expect.poll(async () => (await aloud(reader)).phase).toBe('paused')
    // a sentence near the foot of the page: on until the page turns, and back to it
    const page = (await aloud(reader)).location
    const first = (await aloud(reader)).sentence.index
    for (let i = 0; i < 60 && (await aloud(reader)).location === page; i++) {
      await bar(reader).locator('button[aria-label="下一句"]').click()
      await reader.waitForTimeout(250)
    }
    // (the one just before the turn can run over onto the next page, which then stays)
    for (let i = 0; i < 3 && (await aloud(reader)).location !== page; i++) {
      await bar(reader).locator('button[aria-label="上一句"]').click()
      await reader.waitForTimeout(400)
    }
    expect((await aloud(reader)).location).toBe(page)
    const last = (await aloud(reader)).sentence.index
    expect(last).toBeGreaterThan(first)

    const size = async (key: string, times: number): Promise<void> => {
      for (let i = 0; i < times; i++) {
        await reader.keyboard.press(key)
        await reader.waitForTimeout(700)
      }
    }
    // paused: played on from that sentence
    await size('Control+=', 4)
    expect(await markInView(reader), 'the sentence has left the page').toBe(false)
    await bar(reader).locator('button[aria-label="播放"]').click()
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    expect((await aloud(reader)).sentence.index).toBe(last)
    await expect.poll(() => markInView(reader)).toBe(true)

    // playing: it never goes back, whatever is done to the page under it
    await size('Control+-', 4)
    const heard: number[] = []
    for (let i = 0; i < 4; i++) {
      await reader.keyboard.press('Control+=')
      for (let k = 0; k < 6; k++) {
        await reader.waitForTimeout(150)
        heard.push((await aloud(reader)).sentence?.index ?? -1)
      }
    }
    expect(Math.min(...heard)).toBeGreaterThanOrEqual(last)
    await size('Control+-', 4)
    await reader.close()
  })

  /**
   * Watches the voice read on past `more` sentences: the sentences it went through, how often each
   * was marked on the page, and whether the place kept is that of the sentence being read.
   */
  async function readOn(reader: Page, more: number): Promise<{ sentences: number[]; unmarked: number[]; lost: number[] }> {
    return reader.evaluate(async (more) => {
      const { readAloud, getEngine, useReader } = (window as any).__folioReader
      const letters = (s: string): string => s.replace(/[^\p{L}\p{N}]+/gu, '')
      const marked = (): boolean => {
        const view = document.querySelector('.reader-viewport')!.getBoundingClientRect()
        return [...document.querySelectorAll('g[ref="folio-speech"] rect')].some((el) => {
          const r = el.getBoundingClientRect()
          return r.width > 2 && r.height > 2 && r.left < view.right && r.right > view.left && r.top < view.bottom && r.bottom > view.top
        })
      }
      /** the words at the place kept to go on from */
      const kept = (section: number): string => {
        const shown = getEngine().shownSections().find((s: any) => s.index === section)
        const range = shown?.range(useReader.getState().data.readAloud)
        if (!range) return ''
        range.setEndAfter(shown.document.body.lastChild)
        return letters(range.toString().slice(0, 400))
      }
      const seen = new Map<number, { marked: boolean; kept: boolean }>()
      const first = readAloud.state().sentence
      const until = Date.now() + 40_000
      while (Date.now() < until) {
        const now = readAloud.state().sentence
        if (now.section !== first.section || now.index > first.index + more) break
        const was = seen.get(now.index) ?? { marked: false, kept: false }
        seen.set(now.index, { marked: was.marked || marked(), kept: was.kept || kept(now.section).startsWith(letters(now.text).slice(0, 12)) })
        await new Promise((later) => setTimeout(later, 30))
      }
      const all = [...seen]
      return { sentences: all.map(([i]) => i), unmarked: all.filter(([, s]) => !s.marked).map(([i]) => i), lost: all.filter(([, s]) => !s.kept).map(([i]) => i) }
    }, more)
  }

  const setReader = (reader: Record<string, unknown>): Promise<unknown> =>
    ctx.library.evaluate(async (reader) => {
      const { settings } = await window.folio.getLibrary()
      return window.folio.updateSettings({ reader: { ...settings.reader, ...reader } })
    }, reader as any)
  const setWindow = (width: number, height: number): Promise<void> =>
    ctx.app.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))?.setSize(width, height), [width, height])

  // The chapter's page is replaced by another then: its text was still taken for the page's, and
  // the mark, the place kept and the chapter of the sleep timer were looked for on a page long gone
  for (const [what, change, back] of [
    ['larger type', () => setReader({ fontSize: 140 }), () => setReader({ fontSize: 100 })],
    ['a smaller window', () => setWindow(820, 600), () => setWindow(1024, 720)],
    ['the scrolling view', () => setReader({ scrollMode: 'vertical' }), () => setReader({ scrollMode: 'paged' })],
    [
      'several changes, one just after another',
      async () => {
        for (const fontSize of [110, 120, 130]) await setReader({ fontSize })
        await setWindow(900, 640)
        await setReader({ scrollMode: 'vertical' })
        await setReader({ scrollMode: 'paged', fontSize: 120 })
      },
      async () => {
        await setReader({ fontSize: 100 })
        await setWindow(1024, 720)
      }
    ]
  ] as [string, () => Promise<unknown>, () => Promise<unknown>][]) {
    test(`the page laid out anew while it reads (${what}): it reads on, the sentence marked and its place kept`, async () => {
      const reader = await openBook('Wonderland', { msPerChar: 14 })
      try {
        await goToChapter(reader, 'CHAPTER II.')
        await reader.keyboard.press('Control+Shift+U')
        await expect.poll(async () => (await aloud(reader)).sentence?.index ?? -1).toBeGreaterThanOrEqual(3)
        const before = await aloud(reader)
        await change()
        // the mark comes back while the same sentence or the next is read
        await expect.poll(() => markInView(reader)).toBe(true)
        await reader.waitForTimeout(1500)
        const { sentences, unmarked, lost } = await readOn(reader, 6)
        expect(sentences.length).toBeGreaterThan(5)
        expect(sentences[0]).toBeGreaterThanOrEqual(before.sentence.index)
        expect(unmarked, 'sentences read with no mark').toEqual([])
        expect(lost, 'sentences whose place was not kept').toEqual([])
        // the voice was not interrupted: nothing was given to it twice
        const spoken: string[] = (await aloud(reader)).spoken.map((s: any) => s.text)
        expect(spoken.filter((s, i) => spoken.slice(0, i).some((earlier) => earlier.endsWith(s)))).toEqual([])
        // paused and played: from the sentence it paused at
        await reader.keyboard.press('Space')
        await expect.poll(async () => (await aloud(reader)).phase).toBe('paused')
        const paused = await aloud(reader)
        expect(paused.sentence.index).toBeGreaterThanOrEqual(sentences.at(-1)!)
        await reader.keyboard.press('Space')
        await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
        expect((await aloud(reader)).spoken.at(-1).text.startsWith(paused.sentence.text)).toBe(true)
      } finally {
        await back()
        await reader.close()
      }
    })
  }

  test('scrolled on by hand just after the page is laid out anew: what is played on is the page in view', async () => {
    await setReader({ scrollMode: 'vertical' })
    const reader = await openBook('Wonderland', { msPerChar: 60 })
    try {
      await goToChapter(reader, 'CHAPTER II.')
      await reader.keyboard.press('Control+Shift+U')
      await expect.poll(async () => (await aloud(reader)).sentence?.index ?? -1).toBeGreaterThanOrEqual(1)
      await reader.keyboard.press('Space')
      await expect.poll(async () => (await aloud(reader)).phase).toBe('paused')
      const paused = (await aloud(reader)).sentence.index
      const scrollTop = (): Promise<number> => reader.evaluate(() => document.querySelector('.reader-viewport .epub-container')!.scrollTop)
      const { width, height } = await reader.evaluate(() => ({ width: innerWidth, height: innerHeight }))
      await reader.mouse.move(width / 2, height / 2)
      await setReader({ fontSize: 110 })
      await reader.waitForTimeout(500)
      const from = await scrollTop()
      for (let i = 0; i < 8; i++) {
        await reader.mouse.wheel(0, 120)
        await reader.waitForTimeout(50)
      }
      await expect.poll(scrollTop).toBeGreaterThan(from + 700)
      await reader.waitForTimeout(2000)
      const here = await scrollTop()
      await reader.keyboard.press('Space')
      await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
      await reader.waitForTimeout(1000)
      // (the first sentence that begins on this page, moved to where there is text above it, and not
      // the one it paused at, a page and more back)
      expect(await scrollTop()).toBeGreaterThan(here - 500)
      expect((await aloud(reader)).sentence.index).toBeGreaterThan(paused + 3)
    } finally {
      await setReader({ scrollMode: 'paged', fontSize: 100 })
      await reader.close()
    }
  })

  // (so it is for a moment when the scrolling view is chosen in the middle of a very long chapter)
  test('a place told of while no chapter is on the screen: the voice goes on', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 25 })
    await goToChapter(reader, 'CHAPTER II.')
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).sentence?.index ?? -1).toBeGreaterThanOrEqual(2)
    const before = await aloud(reader)
    await reader.evaluate(async () => {
      const { getEngine, useReader } = (window as any).__folioReader
      const { rendition, opts } = getEngine()
      const { relocation } = useReader.getState()
      rendition.manager.clear()
      opts.events.onRelocate({ ...relocation })
      await new Promise((later) => setTimeout(later, 100))
      await rendition.display(relocation.location)
    })
    await expect.poll(async () => (await aloud(reader)).sentence?.index ?? -1).toBeGreaterThan(before.sentence.index + 1)
    const { phase, location, spoken } = await aloud(reader)
    expect(phase).toBe('playing')
    expect(location).toBe(before.location)
    // nothing was given to the voice twice
    const texts: string[] = spoken.map((s: any) => s.text)
    expect(texts.filter((s, i) => texts.slice(0, i).some((earlier) => earlier.endsWith(s)))).toEqual([])
    await reader.close()
  })

  test('the sleep timer pauses at the end of the chapter', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 3 })
    // enough words to pause before they are read (3 ms a letter)
    const { chapter: chapterTwo } = await pageBefore(reader, 'CHAPTER II.', 400)
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    // set while paused in chapter I: a page can be read before a menu is opened
    await reader.keyboard.press('Space')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('paused')
    expect((await aloud(reader)).sentence.section).toBe(chapterTwo - 1)
    await bar(reader).locator('button[aria-label="睡眠計時器"]').click()
    await reader.click('.menu-item:has-text("讀完本章")')
    await reader.keyboard.press('Space')
    await expect
      .poll(
        async () => {
          const now = await aloud(reader)
          return `${now.phase} ${now.sentence?.section}`
        },
        { timeout: 30_000 }
      )
      .toBe(`paused ${chapterTwo}`)
    const paused = await aloud(reader)
    // paused at the first sentence of the next chapter, which it had not read
    expect(paused.sentence.section).toBe(chapterTwo)
    expect(paused.sentence.index).toBe(0)
    expect(paused.spoken.some((s: any) => squeeze(s.text).startsWith(squeeze(paused.sentence.text)))).toBe(false)
    await reader.close()
  })

  test('the sleep timer set to the end of a chapter ends there too once the page was laid out anew', async () => {
    // three chapters in one file (the Kindle book made of it has the same title)
    await importFixtures(ctx.library, ['alice-one-file.epub'])
    await ctx.library.evaluate(async () => {
      const book = (await window.folio.getLibrary()).books.find((b) => b.title === 'Alice in One File' && b.format === 'epub')!
      await window.folio.updateBook(book.id, { title: 'Three Chapters' })
    })
    const reader = await openBook('Three Chapters', { msPerChar: 1 })
    try {
      const chapterAt = (): Promise<string> =>
        reader.evaluate(() => {
          const { getEngine, readAloud, useReader } = (window as any).__folioReader
          return getEngine().chapterAt(readAloud.state().sentence.section, useReader.getState().data.readAloud)
        })
      await goToChapter(reader, 'CHAPTER I.')
      await reader.keyboard.press('Control+Shift+U')
      await expect.poll(async () => (await aloud(reader)).sentence?.index ?? -1).toBeGreaterThanOrEqual(1)
      const { sentence } = await aloud(reader)
      await setReader({ fontSize: 130 })
      await reader.waitForTimeout(1500)
      const first = await chapterAt()
      await bar(reader).locator('button[aria-label="睡眠計時器"]').click()
      await reader.click('.menu-item:has-text("讀完本章")')
      await expect.poll(async () => (await aloud(reader)).phase, { timeout: 60_000 }).toBe('paused')
      const paused = await aloud(reader)
      expect(paused.sentence.section).toBe(sentence.section)
      expect(paused.sentence.text).toMatch(/^CHAPTER II\./)
      expect(await chapterAt()).not.toBe(first)
    } finally {
      await setReader({ fontSize: 100 })
      await reader.close()
    }
  })

  test('a sleep timer that runs out while paused does not pause again on Play', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 60 })
    await goToChapter(reader, 'CHAPTER I.')
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    await bar(reader).locator('button[aria-label="睡眠計時器"]').click()
    await reader.click('.menu-item:has-text("15 分鐘")')
    await bar(reader).locator('button[aria-label="暫停"]').click()
    await expect.poll(async () => (await aloud(reader)).phase).toBe('paused')
    // sixteen minutes go by
    await reader.evaluate(() => {
      const now = Date.now.bind(Date)
      Date.now = () => now() + 16 * 60_000
    })
    await bar(reader).locator('button[aria-label="播放"]').click()
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    await reader.waitForTimeout(800)
    expect((await aloud(reader)).phase).toBe('playing')
    expect(await reader.evaluate(() => (window as any).__folioReader.readAloud.state().sleep)).toBeNull()
    await reader.close()
  })

  test('stop takes the bar and the mark away', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 30 })
    await goToChapter(reader, 'CHAPTER I.')
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(() => markInView(reader)).toBe(true)
    // while a voice reads, the window asks not to be slowed when minimized; paused, it lets go
    const unslowed = (): Promise<boolean | undefined> => ctx.app.evaluate(() => (globalThis as { pagewellReadingAloud?: boolean }).pagewellReadingAloud)
    await expect.poll(unslowed).toBe(true)
    await reader.keyboard.press('Space')
    await expect.poll(unslowed).toBe(false)
    await reader.keyboard.press('Space')
    await expect.poll(unslowed).toBe(true)
    await bar(reader).locator('button[aria-label="停止朗讀"]').click()
    await expect.poll(unslowed).toBe(false)
    await expect(bar(reader)).toHaveCount(0)
    await expect(reader.locator('g[ref="folio-speech"]')).toHaveCount(0)
    const stopped = await aloud(reader)
    expect(stopped.phase).toBe('off')
    await reader.waitForTimeout(1200)
    expect((await aloud(reader)).spoken.length).toBe(stopped.spoken.length)
    await expect(reader.locator('button.read-aloud-btn')).toHaveAttribute('aria-pressed', 'false')
    await reader.close()
  })

  test('read aloud from a selection', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 40 })
    await goToChapter(reader, 'CHAPTER I.')
    // select the start of the last paragraph that begins on the page
    const selected = await selectWords(reader, () => {
      const view = document.querySelector('.reader-viewport')!.getBoundingClientRect()
      for (const iframe of document.querySelectorAll('.reader-viewport iframe')) {
        const doc = (iframe as HTMLIFrameElement).contentDocument
        const win = (iframe as HTMLIFrameElement).contentWindow
        if (!doc || !win) continue
        const fr = iframe.getBoundingClientRect()
        const paragraphs = [...doc.querySelectorAll('p')].filter((el) => {
          const r = el.getBoundingClientRect()
          return (el.textContent ?? '').length > 60 && fr.left + r.left >= view.left && fr.left + r.left < view.right && fr.top + r.top < view.bottom - 40
        })
        const p = paragraphs[paragraphs.length - 1]
        const node = p && document.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode()
        if (!node) continue
        const range = doc.createRange()
        range.setStart(node, 0)
        range.setEnd(node, Math.min(24, node.textContent!.length))
        return range
      }
      return null
    })
    await reader.click('.selection-menu button:has-text("從這裡朗讀")')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    await expect(reader.locator('.selection-menu')).toHaveCount(0)
    const state = await aloud(reader)
    expect(squeeze(state.spoken[0].text).slice(0, squeeze(selected).length)).toBe(squeeze(selected))
    await expect.poll(() => markInView(reader)).toBe(true)
    await reader.close()
  })

  test('the book reopens where reading aloud was, and goes on from that sentence', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 6 })
    await goToChapter(reader, 'CHAPTER I.')
    await reader.keyboard.press('Control+Shift+U')
    // a few sentences in, past a page turn
    const start = (await aloud(reader)).location
    await expect.poll(async () => (await aloud(reader)).location, { timeout: 30_000 }).not.toBe(start)
    await reader.keyboard.press('Space')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('paused')
    const stopped = await aloud(reader)
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('off')
    const place = (await aloud(reader)).place
    expect(place).toMatch(/^epubcfi\(/)
    await reader.close()
    // the place reached the book's data before the window closed
    await expect
      .poll(() =>
        ctx.library.evaluate(async () => {
          const book = (await window.folio.getLibrary()).books.find((b) => b.title.includes('Wonderland'))!
          return (await window.folio.getBookData(book.id)).readAloud
        })
      )
      .toBe(place)
    // reopened (without forgetting the place), it reads on from the sentence it stopped at
    const again = await openReader(ctx.app, ctx.library, 'Wonderland')
    await waitReady(again)
    await useFake(again, { msPerChar: 40 })
    await again.waitForTimeout(600)
    await again.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(again)).spoken.length).toBeGreaterThan(0)
    const resumed = await aloud(again)
    expect(squeeze(resumed.spoken[0].text).startsWith(squeeze(stopped.sentence.text))).toBe(true)
    await again.close()
  })

  // The page last turned in the middle of a sentence: where that began, on the page before, was the
  // place the book opened at, and reading went on from there
  test('closed some sentences after the page turned in one: the book reopens at the sentence read last', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 6 })
    await goToChapter(reader, 'CHAPTER I.')
    await reader.keyboard.press('Control+Shift+U')
    const begunBefore = (): Promise<boolean> =>
      reader.evaluate(() => {
        const { data, relocation } = (window as any).__folioReader.useReader.getState()
        const engine = (window as any).__folioReader.getEngine()
        const [view] = engine.shownSections()
        const [place, page] = [view.range(data.location), view.range(relocation.location)]
        return !!place && !!page && place.compareBoundaryPoints(Range.START_TO_START, page) < 0
      })
    await expect.poll(begunBefore, { timeout: 60_000, intervals: [50] }).toBe(true)
    const turned = await aloud(reader)
    await expect.poll(async () => (await aloud(reader)).sentence.index, { intervals: [50] }).toBeGreaterThanOrEqual(turned.sentence.index + 2)
    const last = await aloud(reader)
    expect(last.location, 'on the same page still').toBe(turned.location)
    const closed = reader.waitForEvent('close')
    await ctx.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))!.close())
    await closed
    const again = await openReader(ctx.app, ctx.library, 'Wonderland')
    await waitReady(again)
    await useFake(again, { msPerChar: 40 })
    await again.waitForTimeout(600)
    await again.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(again)).sentence?.index ?? -1).toBeGreaterThanOrEqual(0)
    expect((await aloud(again)).sentence.index).toBeGreaterThanOrEqual(last.sentence.index)
    await again.close()
  })

  test('the place read is written down now and then, not at every sentence', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 8 })
    await goToChapter(reader, 'CHAPTER I.')
    const id: string = await ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.find((b) => b.title.includes('Wonderland'))!.id)
    const stored = (): Promise<string | null> => ctx.library.evaluate(async (i) => (await window.folio.getBookData(i)).readAloud ?? null, id)
    const page = (await aloud(reader)).location
    await reader.keyboard.press('Control+Shift+U')
    // the first sentence's place is written at once (a new chapter)
    await expect.poll(stored).not.toBeNull()
    const first = await stored()
    await expect.poll(async () => (await aloud(reader)).sentence?.index ?? -1, { timeout: 20_000 }).toBeGreaterThanOrEqual(3)
    // three sentences on, on the same page: the book's data has not been written again
    expect((await aloud(reader)).location).toBe(page)
    expect((await aloud(reader)).place).not.toBe(first)
    expect(await stored()).toBe(first)
    // a pause writes it
    await reader.keyboard.press('Space')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('paused')
    const place = (await aloud(reader)).place
    await expect.poll(stored).toBe(place)
    await reader.close()
  })

  test('paused, then turned away by hand: the book reopens at the page turned to', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 30 })
    await goToChapter(reader, 'CHAPTER I.')
    const chapterOne = (await aloud(reader)).section
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).sentence?.index ?? -1).toBeGreaterThanOrEqual(1)
    await reader.keyboard.press('Space')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('paused')
    // pages turned by hand, on into the next chapter
    for (let i = 0; i < 16 && (await aloud(reader)).section === chapterOne; i++) {
      const before = (await aloud(reader)).location
      await reader.keyboard.press('ArrowRight')
      await expect.poll(async () => (await aloud(reader)).location).not.toBe(before)
      await reader.waitForTimeout(300)
    }
    const left = await aloud(reader)
    expect(left.section).toBe(chapterOne + 1)
    // the page turned to is the place, not the sentence it paused at
    expect(await reader.evaluate(() => (window as any).__folioReader.useReader.getState().data.location)).toBe(left.location)
    await reader.close()
    const again = await openReader(ctx.app, ctx.library, 'Wonderland')
    await waitReady(again)
    await again.waitForTimeout(600)
    expect((await aloud(again)).section).toBe(left.section)
    await again.close()
  })

  test('time spent listening counts toward the reading goals', async () => {
    const seconds = (): Promise<number> =>
      ctx.library.evaluate(async () => {
        const state = await window.folio.getLibrary()
        const book = state.books.find((b) => b.title.includes('Wonderland'))!
        return Object.values(state.stats.books?.[book.id] ?? {}).reduce((n, s) => n + s, 0)
      })
    const reader = await openBook('Wonderland', { msPerChar: 60 })
    await goToChapter(reader, 'CHAPTER III.')
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    // the window is behind another (reading time otherwise counts only in front)
    await reader.evaluate(() => {
      document.hasFocus = () => false
    })
    const before = await seconds()
    // it counts while it reads aloud, in ticks of 15 s
    await expect.poll(seconds, { timeout: 40_000 }).toBeGreaterThanOrEqual(before + 15)
    // and not once it is paused
    await reader.keyboard.press('Space')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('paused')
    await reader.waitForTimeout(1000)
    const paused = await seconds()
    await reader.waitForTimeout(16_000)
    expect(await seconds()).toBe(paused)
    await reader.close()
  })

  test('a vertical Chinese book: read by a Taiwanese voice, its pages turning right to left', async () => {
    const reader = await openBook('直排本', { msPerChar: 2 })
    await expect(reader.locator('.reader-root')).toHaveClass(/is-vertical/)
    const start = await aloud(reader)
    await reader.click('button[aria-label="朗讀（Ctrl+Shift+U）"]')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    const state = await aloud(reader)
    expect(state.lang).toBe('zh-TW')
    expect(state.voice).toBe('fake-zh-tw')
    // the text as shown, ruby readings and note numbers left out
    expect(state.spoken[0].text).toMatch(/[一-鿿]/)
    await expect.poll(() => markInView(reader)).toBe(true)
    // the next page comes by itself, and the sentence read is on it
    await expect.poll(async () => (await aloud(reader)).location, { timeout: 30_000 }).not.toBe(start.location)
    await expect.poll(() => markInView(reader)).toBe(true)
    // Ctrl+← goes on to the next sentence in vertical lines (the left goes on)
    await bar(reader).locator('button[aria-label="暫停"]').click()
    const at = (await aloud(reader)).sentence.index
    await reader.keyboard.press('Control+ArrowLeft')
    await expect.poll(async () => (await aloud(reader)).sentence.index).toBe(at + 1)
    await reader.close()
  })

  test('one window reads aloud at a time', async () => {
    const first = await openBook('Wonderland', { msPerChar: 60 })
    await goToChapter(first, 'CHAPTER I.')
    await first.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(first)).phase).toBe('playing')
    const second = await openBook('直排本', { msPerChar: 60 })
    await second.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(second)).phase).toBe('playing')
    // the first window stops, and leaves the voice to the second
    await expect.poll(async () => (await aloud(first)).phase).toBe('off')
    await expect(bar(first)).toHaveCount(0)
    expect((await aloud(second)).phase).toBe('playing')
    await second.close()
    await first.close()
  })

  test('a TXT and a Kindle book are read aloud as EPUBs are', async () => {
    const txt = await openBook('紅樓夢', { msPerChar: 30 })
    await txt.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(txt)).phase).toBe('playing')
    expect((await aloud(txt)).lang).toMatch(/^zh-/)
    expect((await aloud(txt)).spoken[0].text).toMatch(/[一-鿿]/)
    await expect.poll(() => markInView(txt)).toBe(true)
    await txt.close()
    const kindle = await openBook('Alice in One File', { msPerChar: 30 })
    await kindle.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(kindle)).phase).toBe('playing')
    expect((await aloud(kindle)).voice).toBe('fake-en-us')
    await expect.poll(() => markInView(kindle)).toBe(true)
    await kindle.close()
  })

  test('the voice rests between the words of a Chinese heading and at the end of a line of a poem', async () => {
    const heard = async (title: string, most: number): Promise<string[]> => {
      const reader = await openBook(title, { msPerChar: 0.5 })
      await reader.keyboard.press('Control+Shift+U')
      await expect.poll(async () => (await aloud(reader)).spoken.length >= most || (await aloud(reader)).phase === 'off').toBe(true)
      const spoken: string[] = (await aloud(reader)).spoken.map((s: any) => s.text)
      await reader.close()
      return spoken
    }
    // (賈雨村風塵怀閨秀, as this text has it)
    expect((await heard('紅樓夢', 2))[0]).toMatch(/^第一回，甄士隱夢幻識通靈，賈雨村風塵.閨秀$/)
    await importFixtures(ctx.library, ['poems.epub'])
    const poems = await heard('詩與信', 9)
    expect(poems).toContain('第一章，月夜')
    expect(poems).toContain('那河畔的金柳，是夕陽中的新娘，波光裡的艷影，在我的心頭蕩漾')
    // lines that end in marks are read as they were
    expect(poems.join('')).not.toMatch(/[。；，]，/)
  })

  test('the first letter of a chapter, a picture, is read with its word; no other picture is', async () => {
    const letter = (alt: string): string => `<span style="float: left"> <img alt="${alt}" src="letter.svg"/></span>`
    const body = `<h2>CHAPTER II.</h2><p>${letter('M')}R. BENNET was among the earliest. He came.</p><p>${letter('“I')} hope, my dear, all is well.</p>
      <p><img alt="A" src="letter.svg"/></p><p>Few came with <img alt="a crown" src="letter.svg"/> crowns <img alt="B" src="letter.svg"/> on.</p>
      <p><img alt="T" aria-hidden="true" src="letter.svg"/>HE end.</p>`
    const zip = new JSZip()
    zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
    zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="p.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
    zip.file('letter.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40"/></svg>')
    zip.file('a.xhtml', `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>a</title></head><body>${body}</body></html>`)
    zip.file('nav.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml">A</a></li></ol></nav></body></html>')
    zip.file('p.opf', '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">initials</dc:identifier><dc:title>Pictured Initials</dc:title><dc:language>en</dc:language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="s" href="letter.svg" media-type="image/svg+xml"/><item id="n" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>')
    const file = join(ctx.userData, 'initials.epub')
    writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
    await ctx.library.evaluate((f) => window.folio.importFiles([f]), file)
    await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.map((b) => b.title))).toContain('Pictured Initials')
    const reader = await openBook('Pictured Initials', { msPerChar: 15 })
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).sentence?.text).toBe('MR. BENNET was among the earliest.')
    // the sentence is marked on the page
    await expect.poll(() => markInView(reader)).toBe(true)
    await expect.poll(async () => (await aloud(reader)).phase, { timeout: 30_000 }).toBe('off')
    const spoken: string = (await aloud(reader)).spoken.map((s: any) => s.text).join(' ')
    expect(spoken).toContain('“I hope, my dear, all is well. Few came with crowns on. HE end.')
    await reader.close()
  })

  // One Chinese sentence ends where the next begins, with no space between: its place was taken for
  // the end of the one before
  test('a Chinese book goes on from the sentence it was at, not the one before it', async () => {
    const reader = await openBook('紅樓夢', { msPerChar: 8 })
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).spoken.length, { timeout: 30_000 }).toBeGreaterThanOrEqual(3)
    // paused in the middle of a paragraph
    await reader.evaluate(async () => {
      const { readAloud } = (window as any).__folioReader
      const begun = (): boolean => {
        const [said, now] = [readAloud.spoken().at(-1).text as string, readAloud.state().sentence.text as string]
        return !said.startsWith(now)
      }
      while (!begun()) await new Promise((later) => setTimeout(later, 5))
    })
    await reader.keyboard.press('Space')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('paused')
    const { sentence } = await aloud(reader)
    // stopped, and started again
    await useFake(reader, { msPerChar: 60 })
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    expect((await aloud(reader)).sentence.index).toBe(sentence.index)
    await reader.close()
  })

  test('a scrolled page scrolls with the voice', async () => {
    await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'vertical' } as any }))
    try {
      const reader = await openBook('Wonderland', { msPerChar: 3 })
      await expect(reader.locator('.reader-root')).toHaveClass(/is-scrolled/)
      await goToChapter(reader, 'CHAPTER I.')
      const scrollTop = (): Promise<number> => reader.evaluate(() => document.querySelector('.reader-viewport .epub-container')!.scrollTop)
      const top = await scrollTop()
      await reader.keyboard.press('Control+Shift+U')
      await expect.poll(scrollTop, { timeout: 30_000 }).toBeGreaterThan(top + 100)
      await expect.poll(() => markInView(reader)).toBe(true)
      expect((await aloud(reader)).phase).toBe('playing')
      await reader.close()
    } finally {
      await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'paged' } as any }))
    }
  })

  test('scrolled by hand just as the voice has scrolled the page: it stays there, and is read on from there', async () => {
    await setReader({ scrollMode: 'vertical' })
    const reader = await openBook('Wonderland', { msPerChar: 12 })
    try {
      await goToChapter(reader, 'CHAPTER III.')
      const scrollTop = (): Promise<number> => reader.evaluate(() => document.querySelector('.reader-viewport .epub-container')!.scrollTop)
      const progress = (): Promise<number> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.progress)
      const { width, height } = await reader.evaluate(() => ({ width: innerWidth, height: innerHeight }))
      await reader.mouse.move(width / 2, height / 2)
      await reader.keyboard.press('Control+Shift+U')
      await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
      const chapter = (await aloud(reader)).sentence.section
      const top = await scrollTop()
      await expect.poll(scrollTop, { timeout: 30_000, intervals: [50] }).toBeGreaterThan(top + 40)
      for (let i = 0; i < 6; i++) {
        await reader.mouse.wheel(0, -600)
        await reader.waitForTimeout(30)
      }
      await reader.waitForTimeout(600)
      const here = await progress()
      await reader.waitForTimeout(1500)
      expect(Math.abs((await progress()) - here)).toBeLessThan(0.012)
      const { phase, sentence } = await aloud(reader)
      expect(phase).toBe('playing')
      expect(sentence.section).toBeLessThan(chapter)
      await expect.poll(() => markInView(reader)).toBe(true)

      // an ordinary wheel, notch after notch: each goes on from where the last one left the page
      const from = await scrollTop()
      for (let i = 0; i < 15; i++) {
        await reader.mouse.wheel(0, 120)
        await reader.waitForTimeout(80)
      }
      expect((await scrollTop()) - from).toBeGreaterThan(1700)
    } finally {
      await setReader({ scrollMode: 'paged' })
      await reader.close()
    }
  })

  test('a voice that stops answering is started again at its sentence', async () => {
    const reader = await openBook('Wonderland', { msPerChar: 20, stallFirst: true })
    await goToChapter(reader, 'CHAPTER I.')
    await reader.keyboard.press('Control+Shift+U')
    await expect.poll(async () => (await aloud(reader)).spoken.length).toBe(1)
    const stalled = await aloud(reader)
    // the watchdog starts the same sentence again, and reading goes on
    await expect.poll(async () => (await aloud(reader)).spoken.length, { timeout: 20_000 }).toBeGreaterThan(1)
    const again = await aloud(reader)
    expect(again.spoken[1].text).toBe(stalled.spoken[0].text)
    await expect.poll(async () => (await aloud(reader)).sentence.index, { timeout: 20_000 }).toBeGreaterThan(stalled.sentence.index)
    await reader.close()
  })

  test('with no voice for the book’s language, the bar says so and opens Windows’ speech settings', async () => {
    const reader = await openBook('Wonderland', {
      msPerChar: 30,
      voices: [{ id: 'fake-zh-tw', name: 'Fake Yating - Chinese (Traditional, Taiwan)', lang: 'zh-TW', isDefault: true }]
    })
    await goToChapter(reader, 'CHAPTER I.')
    await reader.keyboard.press('Control+Shift+U')
    await expect(bar(reader)).toContainText('這台電腦沒有安裝英文語音。')
    expect((await aloud(reader)).phase).toBe('novoice')
    expect((await aloud(reader)).spoken.length).toBe(0)
    await bar(reader).locator('button:has-text("新增語音…")').click()
    await expect.poll(() => ctx.app.evaluate(() => (globalThis as { pagewellSpeechSettingsOpened?: boolean }).pagewellSpeechSettingsOpened)).toBe(true)
    // a voice of another language can still be chosen
    await bar(reader).locator('button:has-text("改用其他語音")').click()
    await reader.hover('.menu-item:has-text("其他語言的語音")')
    await reader.click('.menu-item:has-text("Fake Yating")')
    await expect.poll(async () => (await aloud(reader)).phase).toBe('playing')
    expect((await aloud(reader)).voice).toBe('fake-zh-tw')
    await reader.close()
  })
})
