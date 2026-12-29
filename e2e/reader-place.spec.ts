import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { FIXTURES, importFixtures, launchApp, Launched, openReader, overlap, textUnder } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// The place a reader is at, through every new layout of the book: another size of type or of
// window, one page or two, vertical lines. Each used to show the page the last one began on,
// and take where that page began for the place: four sizes up and four down, and the reader
// was pages back from where they had been.

let ctx: Launched

interface At {
  section: number
  page: number
  total: number
  words: string
  location: string
  place: string
  saved: string
}

/** Where the pages in view are, or null while they are being laid out. */
async function at(page: Page): Promise<At | null> {
  return page.evaluate(() => {
    const { useReader, getEngine } = (window as any).__folioReader
    const { relocation, data } = useReader.getState()
    const engine = getEngine()
    const start = engine?.location?.start
    if (!relocation || !start) return null
    return {
      section: start.index,
      page: start.displayed.page,
      total: start.displayed.total,
      words: engine.visibleText().replace(/\s+/g, '').slice(0, 20),
      location: relocation.location,
      place: relocation.place,
      saved: data.location
    }
  })
}

/** ...once they have been still for a while. */
async function settled(page: Page): Promise<At> {
  let last = ''
  let still = 0
  for (let i = 0; i < 75; i++) {
    await page.waitForTimeout(200)
    const now = await at(page)
    // (on a busy PC epub.js can lay a new size of type out for longer than the page is looked at)
    const busy = await page.evaluate(() => !!(window as any).__folioReader.getEngine()?.rendition?.q?.running)
    const key = JSON.stringify(now)
    still = now && !busy && key === last ? still + 1 : 0
    last = key
    if (still >= 3) return now!
  }
  throw new Error(`the page does not come to rest: ${last}`)
}

async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
  await page.waitForFunction(() => !!(window as any).__folioReader.useReader.getState().relocation, null, { timeout: 30_000 })
}

/** (Sizes a 1024×768 screen can show, as CI's is.) */
async function resize(width: number, height: number): Promise<void> {
  await ctx.app.evaluate(
    ({ BrowserWindow }, box) => {
      const reader = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))!
      reader.setContentSize(box.width, box.height)
    },
    { width, height }
  )
}

/** Opens a book in a window of one size on every PC, and turns some pages into one of its chapters. */
async function openAt(title: string, chapter: number, turns: number, forward = 'ArrowRight'): Promise<{ reader: Page; home: At }> {
  const reader = await openReader(ctx.app, ctx.library, title)
  await waitReady(reader)
  await resize(1000, 700)
  await settled(reader)
  await reader.evaluate((n) => {
    const engine = (window as any).__folioReader.getEngine()
    return engine.goToToc(engine.flatToc[n].item)
  }, chapter)
  await settled(reader)
  for (let i = 0; i < turns; i++) {
    const { location } = (await at(reader))!
    await reader.keyboard.press(forward)
    await expect.poll(async () => (await at(reader))?.location).not.toBe(location)
  }
  return { reader, home: await settled(reader) }
}

/** Presses keys one after another, each once the page has been laid out for the one before. */
async function press(reader: Page, ...keys: string[]): Promise<At> {
  let now = await settled(reader)
  for (const key of keys) {
    await reader.keyboard.press(key)
    now = await settled(reader)
  }
  return now
}

const LARGER = 'Control+='
const SMALLER = 'Control+-'
const times = (n: number, key: string): string[] => Array(n).fill(key)

async function setVertical(reader: Page): Promise<At> {
  await reader.click('button[aria-label="閱讀設定"]')
  await reader.locator('.reading-pane .rp-toggle:has-text("直排") button').click()
  await reader.keyboard.press('Escape')
  await reader.waitForTimeout(500)
  return settled(reader)
}

test.describe.serial('The place a reader is at', () => {
  test.beforeAll(async () => {
    ctx = await launchApp()
    await importFixtures(ctx.library, [
      'alice.epub',
      'alice-one-file.epub',
      'xiyouji.epub',
      'vertical.epub',
      'fixed.epub',
      'sample.pdf'
    ])
  })

  test.afterAll(async () => {
    await ctx?.app.close()
  })

  for (const book of [
    { name: 'English', title: 'Wonderland', chapter: 3, forward: 'ArrowRight' },
    { name: 'Chinese', title: '西遊記', chapter: 3, forward: 'ArrowRight' },
    { name: 'Chinese in vertical lines', title: '直排本', chapter: 0, forward: 'ArrowLeft' }
  ]) {
    test(`${book.name}: sizes of type and window tried, and back, come back to the page`, async () => {
      const { reader, home } = await openAt(book.title, book.chapter, 4, book.forward)
      expect(home.page, 'well into its chapter').toBeGreaterThan(3)

      for (const [tried, sizes] of [
        ['four sizes up and back', [...times(4, LARGER), ...times(4, SMALLER)]],
        ['three sizes down and back', [...times(3, SMALLER), ...times(3, LARGER)]]
      ] as const) {
        // at every size the words the reader was at are on the page (the line they begin can
        // go on over it), and the place saved is still theirs
        for (const key of sizes) {
          const now = await press(reader, key)
          expect(now.saved, `the place saved, ${tried}`).toBe(home.saved)
          expect(now.place).toBe(home.place)
          const shown: string = await reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText().replace(/\s+/g, ''))
          expect(shown).toContain(home.words.slice(0, 3))
        }
        expect(await settled(reader), tried).toEqual(home)
      }

      for (const [width, height] of [[820, 640], [900, 560], [1000, 700]]) {
        await resize(width, height)
        await settled(reader)
      }
      expect(await settled(reader), 'the window resized and back').toEqual(home)

      // moved on, the reader is at the new page
      await reader.keyboard.press(book.forward)
      await expect.poll(async () => (await at(reader))?.page).toBeGreaterThan(home.page)
      const next = await settled(reader)
      expect(next.place).toBe(next.location)
      expect(next.saved).toBe(next.location)
      await reader.close()
    })
  }

  test('one page or two, vertical lines or horizontal ones: back as they were, the page is too', async () => {
    const { reader, home } = await openAt('西遊記', 3, 3)
    const onePage = (one: boolean): Promise<unknown> =>
      ctx.library.evaluate(
        (customizations) => window.folio.updateSettings({ reader: { customizations } } as never),
        one ? Object.fromEntries(['book', 'classic', 'elegant', 'clear', 'ming', 'hei'].map((style) => [style, { multipleColumns: false }])) : {}
      )
    const across = (): Promise<number> => reader.evaluate(() => (window as any).__folioReader.getEngine().pagesAcross)
    const two = await across()
    for (let i = 0; i < 2; i++) {
      await onePage(true)
      await expect.poll(across).toBe(1)
      await settled(reader)
      await onePage(false)
      await expect.poll(across).toBe(two)
      expect(await settled(reader)).toEqual(home)
    }
    for (let i = 0; i < 2; i++) {
      expect((await setVertical(reader)).place).toBe(home.place)
      expect(await setVertical(reader)).toEqual(home)
    }
    await reader.close()
  })

  test('closed at a size being tried, a book opens on the words it was left at', async () => {
    const { reader, home } = await openAt('西遊記', 5, 3)
    const tried = await press(reader, ...times(3, LARGER))
    expect(tried.saved).toBe(home.saved)
    await reader.close()

    const again = await openReader(ctx.app, ctx.library, '西遊記')
    await waitReady(again)
    const asOpened = await settled(again)
    expect(asOpened.place).toBe(home.place)
    // (a window opened again can be a little larger or smaller)
    await resize(1000, 700)
    expect(await settled(again)).toEqual(tried)
    expect(await press(again, ...times(3, SMALLER))).toEqual(home)
    await again.close()
  })

  test('a bookmark made at another size, and the way back from a jump, keep to the reader’s place', async () => {
    const { reader, home } = await openAt('Wonderland', 4, 4)
    const marked = reader.locator('.bookmark-btn.on')
    await press(reader, ...times(3, LARGER))
    await reader.keyboard.press('Control+d')
    await expect(marked).toHaveCount(1)
    expect(await press(reader, ...times(3, SMALLER))).toEqual(home)
    // the bookmark is of the words the reader was at: this page still has it, and gives it up
    await expect(marked).toHaveCount(1)
    await reader.keyboard.press('Control+d')
    await expect(marked).toHaveCount(0)

    // gone to another chapter and back, from another size
    await press(reader, ...times(2, LARGER))
    await reader.keyboard.press('Control+t')
    await reader.click('.toc-row:has-text("CHAPTER IX.")')
    await expect.poll(async () => (await at(reader))?.section).not.toBe(home.section)
    await settled(reader)
    await reader.click('.jump-btn.left')
    await expect.poll(async () => (await at(reader))?.place).toBe(home.place)
    expect(await press(reader, ...times(2, SMALLER))).toEqual(home)
    await reader.close()
  })

  test('a chapter gone to that begins partway down a page stays in view at every size', async () => {
    const { reader, home } = await openAt('Alice in One File', 1, 0)
    for (const key of [...times(3, LARGER), ...times(3, SMALLER)]) {
      await press(reader, key)
      const shown: string = await reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText().replace(/\s+/g, ''))
      expect(shown).toContain('CHAPTERII.')
    }
    expect(await settled(reader)).toEqual(home)
    await reader.close()
  })

  test('in a narrow window, where the margins follow the size of type, each size shows whole columns', async () => {
    const { reader } = await openAt('Alice in One File', 2, 3)
    await resize(700, 640)
    await settled(reader)
    for (const key of [...times(3, SMALLER), ...times(4, LARGER), SMALLER]) {
      await press(reader, key)
      const page = await reader.evaluate(() => {
        const { manager } = (window as any).__folioReader.getEngine().rendition
        return { off: manager.container.scrollLeft % manager.layout.delta, width: manager.layout.delta }
      })
      expect(Math.min(page.off, page.width - page.off), `how far the column is from the page's edge after ${key}`).toBeLessThanOrEqual(1)
    }
    await reader.close()
  })

  test('the scrolling view: sizes tried keep the place at the top; scrolled by any means, the new top is the place', async () => {
    await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'vertical' } } as never))
    try {
      let reader = await openReader(ctx.app, ctx.library, 'Wonderland')
      await waitReady(reader)
      await resize(1000, 700)
      await settled(reader)
      await reader.evaluate(() => {
        const engine = (window as any).__folioReader.getEngine()
        return engine.goToToc(engine.flatToc[3].item)
      })
      await settled(reader)
      await reader.mouse.move(500, 350)
      await reader.mouse.wheel(0, 700)
      const home = await settled(reader)
      // how far below the top of the view the place's first letter is
      const placeAt = (page: Page): Promise<number | null> =>
        page.evaluate(() => {
          const { useReader, getEngine } = (window as any).__folioReader
          const place: string = useReader.getState().relocation.place
          const engine = getEngine()
          const contents = engine.rendition.getContents().find((c: any) => c.sectionIndex === engine.sectionOf(place))
          const range: Range | null = contents?.range(place)
          if (!range) return null
          const letter = range.cloneRange()
          letter.setEnd(range.startContainer, Math.min(range.startOffset + 1, (range.startContainer.textContent ?? '').length))
          const top = contents.window.frameElement.getBoundingClientRect().top + letter.getBoundingClientRect().top
          return Math.round(top - document.querySelector('.epub-container')!.getBoundingClientRect().top)
        })
      // (at the top: a heading can stand a little below it, with the space set above it)
      const near = async (page: Page): Promise<boolean> => {
        const at = await placeAt(page)
        return at !== null && at > -40 && at < 160
      }
      expect(await near(reader), 'scrolled by the wheel: the place is the top').toBe(true)

      for (const key of [...times(3, LARGER), ...times(3, SMALLER)]) {
        const now = await press(reader, key)
        expect(now.place, `the place after ${key}`).toBe(home.place)
        expect(now.saved).toBe(home.saved)
        expect(await near(reader), `the place at the top after ${key}`).toBe(true)
      }

      // scrolled without the wheel, a key or the mouse, as Narrator or a touchpad can
      await reader.evaluate(() => {
        document.querySelector('.epub-container')!.scrollTop += 1500
      })
      await expect.poll(async () => (await at(reader))?.saved).not.toBe(home.saved)
      const scrolled = await settled(reader)
      expect(scrolled.place).toBe(scrolled.saved)
      expect(await near(reader)).toBe(true)

      // Ctrl+End in the book, then Ctrl+Home
      await reader.mouse.click(500, 350)
      for (const key of ['Control+End', 'Control+Home']) {
        const before = (await settled(reader)).saved
        await reader.keyboard.press(key)
        await expect.poll(async () => (await at(reader))?.saved, `the place saved after ${key}`).not.toBe(before)
        await settled(reader)
        await expect.poll(() => near(reader), `the place at the top after ${key}`).toBe(true)
      }
      const last = await settled(reader)
      await reader.close()
      reader = await openReader(ctx.app, ctx.library, 'Wonderland')
      await waitReady(reader)
      expect((await settled(reader)).place).toBe(last.place)
      await expect.poll(() => near(reader)).toBe(true)
      await reader.close()
    } finally {
      await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'paged' } } as never))
    }
  })

  test('the scrolling view: a picture that comes in late above the place leaves it the place', async () => {
    await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'vertical' } } as never))
    try {
      const reader = await openReader(ctx.app, ctx.library, 'Alice in One File')
      await waitReady(reader)
      await resize(1000, 700)
      await settled(reader)
      await reader.evaluate(() => {
        const engine = (window as any).__folioReader.getEngine()
        return engine.goToToc(engine.flatToc[1].item)
      })
      await settled(reader)
      await reader.mouse.move(500, 350)
      await reader.mouse.wheel(0, 900)
      const home = await settled(reader)
      // a block above the place grows, as a picture does when it arrives: the text moves down
      await reader.evaluate(() => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const chapter = frame.contentDocument?.getElementById('pgepubid00004')
          if (chapter) (chapter.children[3] as HTMLElement).style.paddingTop = '600px'
        }
      })
      await reader.waitForTimeout(1200)
      const after = await settled(reader)
      expect(after.place).toBe(home.place)
      expect(after.saved).toBe(home.saved)
      // ...and the next scroll makes the top of the view the place
      await reader.mouse.wheel(0, 100)
      await expect.poll(async () => (await at(reader))?.saved).not.toBe(home.saved)
      await reader.close()
    } finally {
      await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'paged' } } as never))
    }
  })

  test('a saved place that points at nothing opens its chapter, and a real place is saved', async () => {
    // (in a book read from left to right, and in one read from right to left, whose chapters
    // begin at their right)
    const zip = await JSZip.loadAsync(readFileSync(join(FIXTURES, 'alice.epub')))
    const file = 'OEBPS/4040227324556390537_11-h-2.htm.xhtml'
    const paragraphs = (await zip.file(file)!.async('string')).split('</p>')
    // a name the chapter has but doesn't draw, partway through it
    paragraphs[12] += '</p><p id="hidden-note" style="display: none">A note.'
    zip.file(file, paragraphs.join('</p>'))
    const opf = await zip.file('OEBPS/content.opf')!.async('string')
    zip.file(
      'OEBPS/content.opf',
      opf
        .replace('<spine toc="ncx2">', '<spine toc="ncx2" page-progression-direction="rtl">')
        .replace("Alice's Adventures in Wonderland", 'Alice from the Right')
        .replace(/(<dc:identifier[^>]*>)/, '$1rtl-')
    )
    const path = join(mkdtempSync(join(tmpdir(), 'pagewell-rtl-')), 'rtl.epub')
    writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
    const books = await ctx.library.evaluate(async (p) => {
      const count = (await window.folio.getLibrary()).books.length
      await window.folio.importFiles([p])
      return count
    }, path)
    await expect
      .poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length))
      .toBe(books + 1)

    for (const title of ['Wonderland', 'Alice from the Right']) {
      const id = await ctx.library.evaluate(async (t) => (await window.folio.getLibrary()).books.find((b) => b.title.includes(t))!.id, title)
      // chapter II's file: past the end of a paragraph's text (as a place saved in another edition
      // can be), down a path that leads to nothing, and a name it doesn't draw (or doesn't have)
      const chapter = 'epubcfi(/6/8!/4/2[pgepubid00004]'
      for (const damaged of [`${chapter}/12/1:99999)`, `${chapter}/900/1:0)`, '4040227324556390537_11-h-2.htm.xhtml#hidden-note']) {
        await ctx.library.evaluate(([book, location]) => window.folio.saveBookData(book, { location, progress: 0.1 }), [id, damaged])
        const reader = await openReader(ctx.app, ctx.library, title)
        await waitReady(reader)
        const opened = await settled(reader)
        expect(opened.section, `${title} opened at ${damaged}`).toBe(3)
        expect(opened.page, `${title} at ${damaged}: the chapter's first page`).toBe(1)
        expect(opened.place).not.toBe(damaged)
        expect(opened.saved).toBe(opened.place)
        // ...a place there is
        expect(
          await reader.evaluate((place) => {
            const engine = (window as any).__folioReader.getEngine()
            const contents = engine.rendition.getContents().find((c: any) => c.sectionIndex === engine.sectionOf(place))
            return !!contents?.range(place)
          }, opened.place)
        ).toBe(true)
        await reader.close()
      }
    }
  })

  test('a highlight on text that is no longer there leaves the others on their words', async () => {
    const id = await ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.find((b) => b.title.includes('Wonderland'))!.id)
    // chapter III: two highlights, and between them one past the end of its paragraph (as one
    // saved in another edition of the book can be)
    const chapter = 'epubcfi(/6/10!/4/2[pgepubid00005]'
    const good = [`${chapter}/34,/1:0,/1:20)`, `${chapter}/40,/1:0,/1:30)`]
    // (the words each good one is on, as a highlight keeps them: one on other words is looked for)
    await ctx.library.evaluate(([book, location]) => window.folio.saveBookData(book, { annotations: [], location } as never), [id, `${chapter}/34/1:0)`] as const)
    let reader = await openReader(ctx.app, ctx.library, 'Wonderland')
    await waitReady(reader)
    await settled(reader)
    const texts: string[] = await reader.evaluate((cfis) => {
      const contents = (window as any).__folioReader.getEngine().rendition.getContents().find((c: any) => c.sectionIndex === 4)
      return cfis.map((cfi) => contents.range(cfi).toString().replace(/\u00ad/g, ''))
    }, good)
    await reader.close()
    const now = Date.now()
    const mark = (n: number, cfi: string, text: string): Record<string, unknown> => ({ id: `place-test-${n}`, color: 'yellow', cfi, text, createdAt: now, updatedAt: now })
    const annotations = [mark(1, good[0], texts[0]), mark(2, `${chapter}/34,/1:99990,/1:99999)`, 'x'), mark(3, good[1], texts[1])]
    await ctx.library.evaluate(([book, list, location]) => window.folio.saveBookData(book as string, { annotations: list, location } as never), [id, annotations, `${chapter}/34/1:0)`] as const)
    reader = await openReader(ctx.app, ctx.library, 'Wonderland')
    await waitReady(reader)
    await resize(1000, 700)
    await settled(reader)
    // where each good highlight's words are, and where the marks are drawn
    const drawn = (): Promise<{ words: string[]; marks: string[] }> =>
      reader.evaluate((cfis) => {
        const engine = (window as any).__folioReader.getEngine()
        const contents = engine.rendition.getContents().find((c: any) => c.sectionIndex === 4)
        const frame = contents.window.frameElement.getBoundingClientRect()
        const at = (r: DOMRect): string => `${Math.round(r.left)},${Math.round(r.top)}`
        const words = cfis.map((cfi) => {
          const first = contents.range(cfi).getClientRects()[0]
          return at(new DOMRect(frame.left + first.left, frame.top + first.top))
        })
        const marks = [...document.querySelectorAll('.reader-viewport svg g.folio-hl')].map((g) => at(g.getBoundingClientRect()))
        return { words: words.sort(), marks: marks.sort() }
      }, good)
    const check = async (after: string): Promise<void> => {
      const { words, marks } = await drawn()
      expect(marks, `the marks ${after}`).toEqual(words)
    }
    await check('as opened')
    for (const key of [LARGER, SMALLER]) {
      await press(reader, key)
      await check(`after ${key}`)
    }
    await resize(820, 640)
    await settled(reader)
    await check('in a smaller window')
    await resize(1000, 700)
    await reader.close()
    await ctx.library.evaluate((book) => window.folio.saveBookData(book, { annotations: [] } as never), id)
  })

  test('highlights and bookmarks keep the words they are on, as the book file has them', async () => {
    const book = await ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.find((b) => b.title.includes('Wonderland'))!)
    const data = (): Promise<any> => ctx.library.evaluate((id) => window.folio.getBookData(id), book.id)
    const fold = (text: string): string => text.replace(/[\s\u00ad\u200b\u2060]+/g, '')
    await ctx.library.evaluate((id) => window.folio.saveBookData(id, { annotations: [], bookmarks: [] } as never), book.id)
    let { reader } = await openAt('Wonderland', 3, 1)
    /** The n-th paragraph of the page in view: a range of its first words, its CFI and its words as shown. */
    const paragraph = (n: number, select: boolean): Promise<{ cfi: string; text: string } | null> =>
      reader.evaluate(
        ([n, select]) => {
          const view = document.querySelector('.reader-viewport')!.getBoundingClientRect()
          const engine = (window as any).__folioReader.getEngine()
          for (const contents of engine.rendition.getContents()) {
            const doc: Document = contents.document
            const frame = contents.window.frameElement as HTMLIFrameElement
            if (getComputedStyle(frame).visibility === 'hidden') continue
            const shown = [...doc.querySelectorAll('p')].filter((p) => {
              const r = p.getBoundingClientRect()
              const left = frame.getBoundingClientRect().left + r.left
              return (p.textContent ?? '').length > 60 && left >= view.left && left < view.right
            })
            const node = shown[n] && doc.createTreeWalker(shown[n], NodeFilter.SHOW_TEXT).nextNode()
            if (!node) continue
            const range = doc.createRange()
            range.setStart(node, 0)
            range.setEnd(node, Math.min(30, node.textContent!.length))
            if (select) {
              contents.window.getSelection().removeAllRanges()
              contents.window.getSelection().addRange(range)
              doc.dispatchEvent(new Event('selectionchange'))
            }
            return { cfi: contents.cfiFromRange(range), text: range.toString().replace(/[\u00ad\u200b\u2060]/g, '').trim() }
          }
          return null
        },
        [n, select] as const
      )
    // made by hand: a highlight and a bookmark
    await expect
      .poll(
        async () => {
          if (!(await paragraph(0, true))) return false
          await reader.waitForTimeout(400)
          return reader.locator('.selection-menu').isVisible()
        },
        { timeout: 30_000 }
      )
      .toBe(true)
    await reader.click('.sel-color >> nth=1')
    await reader.click('.bookmark-btn')
    await expect.poll(async () => (await data()).annotations[0]?.quote?.exact ?? null, { timeout: 15_000 }).not.toBeNull()
    await expect.poll(async () => (await data()).bookmarks[0]?.quote?.exact ?? null, { timeout: 15_000 }).not.toBeNull()
    let saved = await data()
    const made = saved.annotations[0]
    expect(fold(made.quote.exact)).toBe(fold(made.text))
    expect(made.quote.prefix.length + made.quote.suffix.length).toBeGreaterThan(0)
    expect(made.anchoredIn).toMatch(new RegExp(`^${book.hash}/\\d+$`))
    // (taking its quote is no edit of it)
    expect(made.updatedAt).toBe(made.createdAt)
    expect(saved.bookmarks[0].anchoredIn).toBe(made.anchoredIn)

    // made before quotes were kept: one on its words, and one whose words are no longer at its CFI
    const good = (await paragraph(1, false))!
    const moved = (await paragraph(2, false))!
    await reader.close()
    const old = (id: string, at: { cfi: string; text: string }): Record<string, unknown> => ({ id, color: 'green', ...at, createdAt: 1, updatedAt: 1 })
    await ctx.library.evaluate(
      ([id, list]) => window.folio.saveBookData(id, { annotations: list } as never),
      [book.id, [made, old('old-good', good), old('old-moved', { cfi: moved.cfi, text: 'Words this highlight was made on, elsewhere.' })]] as const
    )
    reader = await openReader(ctx.app, ctx.library, 'Wonderland')
    await waitReady(reader)
    await expect.poll(async () => (await data()).annotations.find((a: any) => a.id === 'old-good')?.quote?.exact ?? null, { timeout: 20_000 }).not.toBeNull()
    await reader.waitForTimeout(1000)
    saved = await data()
    const byId = Object.fromEntries(saved.annotations.map((a: any) => [a.id, a]))
    expect(fold(byId['old-good'].quote.exact)).toBe(fold(good.text))
    expect(byId['old-good'].updatedAt).toBe(1)
    expect(byId['old-moved'].quote, 'no quote of words the highlight was not made on').toBeUndefined()
    expect(byId[made.id].quote).toEqual(made.quote)
    await reader.close()
    await ctx.library.evaluate((id) => window.folio.saveBookData(id, { annotations: [], bookmarks: [] } as never), book.id)
  })

  test('in another copy of the book, highlights are found on their words, or said to be lost', async () => {
    // Edition A, and B: an edited copy of it (paragraphs put in before, a word changed in one
    // highlighted passage, another highlighted passage taken out). A's highlights reach B as a
    // sync between PCs with different files of the book brings them.
    const original = await JSZip.loadAsync(readFileSync(join(FIXTURES, 'alice-one-file.epub')))
    const xhtml = await original.file('OEBPS/chapters.xhtml')!.async('string')
    const opf = await original.file('OEBPS/content.opf')!.async('string')
    const edition = async (name: string, chapters: string): Promise<string> => {
      const zip = await JSZip.loadAsync(readFileSync(join(FIXTURES, 'alice-one-file.epub')))
      zip.file('OEBPS/chapters.xhtml', chapters)
      zip.file('OEBPS/content.opf', opf.replaceAll('Alice in One File', name).replace(/(<dc:identifier[^>]*>)/, `$1${name}-`))
      const path = join(mkdtempSync(join(tmpdir(), 'pagewell-edition-')), `${name}.epub`)
      writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
      return path
    }
    const importBook = async (path: string, title: string): Promise<string> => {
      await ctx.library.evaluate((p) => window.folio.importFiles([p]), path)
      await expect.poll(() => ctx.library.evaluate(async (t) => (await window.folio.getLibrary()).books.find((b) => b.title === t && b.metadataReady)?.id ?? null, title), { timeout: 30_000 }).not.toBeNull()
      return ctx.library.evaluate(async (t) => (await window.folio.getLibrary()).books.find((b) => b.title === t)!.id, title)
    }
    const a = await importBook(await edition('Edition A', xhtml), 'Edition A')
    const data = (id: string): Promise<any> => ctx.library.evaluate((b) => window.folio.getBookData(b), id)

    // four highlights in A, the first words of long paragraphs through the book
    let reader = await openReader(ctx.app, ctx.library, 'Edition A')
    await waitReady(reader)
    await settled(reader)
    const marks: { index: number; cfi: string; text: string }[] = await reader.evaluate(() => {
      const contents = (window as any).__folioReader.getEngine().rendition.getContents()[0]
      const all = [...contents.document.querySelectorAll('p')] as HTMLParagraphElement[]
      const long = all.map((p, index) => ({ p, index })).filter(({ p }) => (p.textContent ?? '').length > 120)
      return [10, 20, 30, 40].map((n) => {
        const { p, index } = long[n]
        const node = contents.document.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode()!
        const range = contents.document.createRange()
        range.setStart(node, 0)
        range.setEnd(node, Math.min(node.textContent!.length, 60))
        return { index, cfi: contents.cfiFromRange(range), text: range.toString().replace(/[\u00ad\u200b\u2060]/g, '').trim() }
      })
    })
    await reader.close()
    await ctx.library.evaluate(
      ([id, list]) =>
        window.folio.saveBookData(id, { annotations: list.map((m, i) => ({ id: `ed-${i}`, color: 'yellow', cfi: m.cfi, text: m.text, createdAt: 1, updatedAt: 1 })) } as never),
      [a, marks] as const
    )
    // opened again, A takes their quotes
    reader = await openReader(ctx.app, ctx.library, 'Edition A')
    await waitReady(reader)
    await expect.poll(async () => (await data(a)).annotations.filter((x: any) => x.quote).length, { timeout: 20_000 }).toBe(4)
    await reader.close()

    // B: the paragraphs of A, split as they end ('</p>': the n-th is the n-th <p>)
    const parts = xhtml.split('</p>')
    const [same1, same2, changed, gone] = marks
    /** where the n-th part's paragraph starts (its <p>) */
    const opening = (part: string): number => Math.max(...[...part.matchAll(/<p[\s>]/g)].map((m) => m.index!))
    const at0 = opening(parts[changed.index])
    let changedOne = false
    // (the first long word of its text, not of its markup, one letter changed)
    parts[changed.index] =
      parts[changed.index].slice(0, at0) +
      parts[changed.index].slice(at0).replace(/>([^<]*)/g, (all, text: string) =>
        changedOne ? all : `>${text.replace(/[A-Za-z]{5,}/, (w) => ((changedOne = true), `${w.slice(0, -1)}${w.endsWith('e') ? 'a' : 'e'}`))}`
      )
    const at1 = opening(parts[gone.index])
    const tag = parts[gone.index].slice(at1, parts[gone.index].indexOf('>', at1) + 1)
    parts[gone.index] = `${parts[gone.index].slice(0, at1)}${tag}A paragraph the new edition has instead, about something else altogether`
    // (a paragraph put in just before each of the first two: their place among their chapter's paragraphs moves)
    for (const m of [same1, same2]) parts[m.index - 1] += '</p><p>A paragraph the new edition puts in, long enough to move the words after it on.'
    const b = await importBook(await edition('Edition B', parts.join('</p>')), 'Edition B')
    await ctx.library.evaluate(([id, list]) => window.folio.saveBookData(id, { annotations: list } as never), [b, (await data(a)).annotations] as const)

    reader = await openReader(ctx.app, ctx.library, 'Edition B')
    await waitReady(reader)
    // (each one looked for in B: seen in B's file, or said to be lost in it)
    const inB = (await ctx.library.evaluate(async (id) => (await window.folio.getLibrary()).books.find((x) => x.id === id)!.hash, b)) + '/'
    const lookedFor = (x: any): boolean => (x.anchoredIn ?? '').startsWith(inB) || (x.lostIn ?? '').startsWith(inB)
    await expect.poll(async () => (await data(b)).annotations.filter(lookedFor).length, { timeout: 30_000 }).toBe(4)
    const placed = Object.fromEntries((await data(b)).annotations.map((x: any) => [x.id, x]))
    // the words at each one's CFI in B now
    const at = (cfi: string): Promise<string> =>
      reader.evaluate((c) => {
        const contents = (window as any).__folioReader.getEngine().rendition.getContents()[0]
        return (contents.range(c)?.toString() ?? '').replace(/[\s\u00ad\u200b\u2060]+/g, ' ').trim()
      }, cfi)
    const fold = (s: string): string => s.replace(/[\s\u00ad\u200b\u2060]+/g, '')
    for (const [id, m] of [['ed-0', same1], ['ed-1', same2]] as const) {
      expect(placed[id].earlierCfi, `${id} moved`).toBe(m.cfi)
      expect(fold(await at(placed[id].cfi)), `${id} on its words`).toBe(fold(m.text))
    }
    // (B's paragraph there: two more paragraphs are put in before it)
    const changedNow: string = await reader.evaluate((n) => {
      const contents = (window as any).__folioReader.getEngine().rendition.getContents()[0]
      return contents.document.querySelectorAll('p')[n].textContent ?? ''
    }, changed.index + 2)
    expect(placed['ed-2'].anchoredIn, 'a word changed: found').toBeTruthy()
    expect(fold(await at(placed['ed-2'].cfi)).slice(0, 25), 'a word changed: on the changed words').toBe(fold(changedNow).slice(0, 25))
    expect(placed['ed-3'].lostIn, 'a passage taken out: lost').toBeTruthy()
    expect(placed['ed-3'].cfi).toBe(gone.cfi)
    for (const x of Object.values(placed) as any[]) expect(x.updatedAt, 'no edit of them').toBe(1)
    // three drawn, the lost one not; the footer says so, once, and it can be removed
    await expect.poll(() => reader.locator('g[ref="folio-hl"]').count()).toBe(3)
    const notice = reader.locator('.lost-notice')
    await expect(notice.locator('.zh-prompt-text')).toHaveText('有 1 則畫線找不到原文，已保留在筆記裡')
    await notice.locator('button', { hasText: '查看' }).click()
    await expect(notice).toHaveCount(0)
    const lost = reader.locator('.note-card.lost')
    await expect(lost).toHaveCount(1)
    await expect(lost.locator('.note-card-lost')).toHaveText('找不到原文')
    await lost.locator('.note-card-actions .btn', { hasText: '移除畫線' }).click()
    await expect.poll(async () => (await data(b)).annotations.length).toBe(3)
    await reader.close()
    for (const id of [a, b]) await ctx.library.evaluate((x) => window.folio.removeBooks([x]), id)
  })

  test('highlights on ruby and in a table, as 1.10.2 kept them, stay on their words', async () => {
    // What the browser gives of a selection in ruby, and 1.10.2 kept, isn't the text of the book: it
    // has the glosses and not their parentheses, and just after a ruby it starts where the line does. And the
    // page's markup is read as HTML, which puts a <tbody> in the path of a table's CFIs.
    const zip = await JSZip.loadAsync(readFileSync(join(FIXTURES, 'alice-one-file.epub')))
    const ruby = (c: string, gloss: string): string => `<ruby>${c}<rp>(</rp><rt>${gloss}</rt><rp>)</rp></ruby>`
    const line = `窗外的${ruby('雨', 'ㄩˇ')}${ruby('聲', 'ㄕㄥ')}漸漸停了，孩子們還在夢裡數著${ruby('花', 'ㄏㄨㄚ')}瓣，${ruby('不', 'ㄅㄨˋ')}${ruby('知', 'ㄓ')}道昨夜的風有多大。`
    const xhtml = await zip.file('OEBPS/chapters.xhtml')!.async('string')
    zip.file('OEBPS/chapters.xhtml', xhtml.replace(/<body[^>]*>[\s\S]*<\/body>/, `<body><h1>第一課</h1>${Array.from({ length: 6 }, (_, i) => `<p>${line}第${i + 1}段。</p>`).join('')}<table><tr><td>星期一</td><td>下雨</td></tr><tr><td>星期二</td><td>天晴</td></tr></table></body>`))
    const opf = await zip.file('OEBPS/content.opf')!.async('string')
    zip.file('OEBPS/content.opf', opf.replaceAll('Alice in One File', '注音的書').replace(/(<dc:identifier[^>]*>)/, '$1ruby-').replace(/<dc:language>[^<]*</, '<dc:language>zh-TW<'))
    const path = join(mkdtempSync(join(tmpdir(), 'pagewell-ruby-')), 'ruby.epub')
    writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
    await ctx.library.evaluate((p) => window.folio.importFiles([p]), path)
    await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.find((b) => b.title === '注音的書' && b.metadataReady)?.id ?? null), { timeout: 30_000 }).not.toBeNull()
    const id = await ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.find((b) => b.title === '注音的書')!.id)
    const data = (): Promise<any> => ctx.library.evaluate((b) => window.folio.getBookData(b), id)

    let reader = await openReader(ctx.app, ctx.library, '注音的書')
    await waitReady(reader)
    await settled(reader)
    /** Highlights some letters of the n-th paragraph (the last: the table), from one text node of it to another, as the reader does. */
    const highlight = async (n: number, [from, a]: [string, number], [to, b]: [string, number]): Promise<void> => {
      const before = (await data()).annotations.length
      await expect
        .poll(
          async () => {
            await reader.evaluate(
              ([n, from, a, to, b]) => {
                const contents = (window as any).__folioReader.getEngine().rendition.getContents()[0]
                const texts: Text[] = []
                const walker = contents.document.createTreeWalker(contents.document.querySelectorAll('p, table')[n], NodeFilter.SHOW_TEXT)
                for (let t = walker.nextNode(); t; t = walker.nextNode()) texts.push(t)
                const find = (words: string): Text => texts.find((t) => t.data.startsWith(words))!
                contents.window.getSelection().setBaseAndExtent(find(from), a, find(to), b)
                contents.document.dispatchEvent(new Event('selectionchange'))
              },
              [n, from, a, to, b] as const
            )
            await reader.waitForTimeout(400)
            return reader.locator('.selection-menu').isVisible()
          },
          { timeout: 30_000 }
        )
        .toBe(true)
      await reader.click('.sel-color >> nth=1')
      await expect.poll(async () => (await data()).annotations.length).toBe(before + 1)
    }
    await highlight(0, ['雨', 0], ['漸漸停了', 4])
    await highlight(1, ['道昨夜', 0], ['道昨夜', 3])
    await highlight(2, ['知', 0], ['知', 1])
    await highlight(6, ['天晴', 0], ['天晴', 2])
    const quotes = ['雨聲漸漸停了', '道昨夜', '知', '天晴']
    await expect.poll(async () => (await data()).annotations.map((a: any) => a.quote?.exact), { timeout: 15_000 }).toEqual(quotes)
    const made = (await data()).annotations
    expect(made.map((a: any) => a.text), 'taken without the glosses').toEqual(quotes)
    await reader.close()
    // the same highlights as 1.10.2 kept them, and the book opened again
    const kept = ['雨ㄩˇ聲ㄕㄥ漸漸停了', '花ㄏㄨㄚ瓣，不ㄅㄨˋ知ㄓ道昨夜', '知', '天晴']
    await ctx.library.evaluate(
      ([book, list]) => window.folio.saveBookData(book as string, { annotations: list } as never),
      [id, made.map(({ quote: _q, anchoredIn: _a, ...rest }: any, i: number) => ({ ...rest, text: kept[i] }))] as const
    )
    reader = await openReader(ctx.app, ctx.library, '注音的書')
    await waitReady(reader)
    await expect.poll(async () => (await data()).annotations.map((a: any) => a.quote?.exact), { timeout: 15_000 }).toEqual(quotes)
    const now = (await data()).annotations
    expect(now.map((a: any) => [a.cfi, a.lostIn])).toEqual(made.map((a: any) => [a.cfi, undefined]))
    await expect(reader.locator('g[ref="folio-hl"]')).toHaveCount(4)
    await reader.close()
    await ctx.library.evaluate((x) => window.folio.removeBooks([x]), id)
  })

  test('a lost highlight’s card by the keyboard, and the bookmark button where a lost bookmark falls', async () => {
    const book = await ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.find((b) => b.title.includes('Wonderland'))!)
    const data = (): Promise<any> => ctx.library.evaluate((id) => window.folio.getBookData(id), book.id)
    const { reader } = await openAt('Wonderland', 3, 1)
    const here = await settled(reader)
    await reader.close()
    const words = { exact: 'words this copy of the book has not', prefix: 'nothing of the text before them ', suffix: ' and nothing of the text after it' }
    const gone = (id: string): Record<string, unknown> => ({ id, color: 'yellow', cfi: `epubcfi(/6/16!/4/2,/1:0,/1:4)`, text: words.exact, quote: words, anchoredIn: 'another-file/4', createdAt: 1, updatedAt: 1 })
    await ctx.library.evaluate(
      ([id, annotations, bookmarks, location]) => window.folio.saveBookData(id as string, { annotations, bookmarks, location } as never),
      [book.id, [gone('one'), gone('two')], [{ id: 'mark', cfi: here.location, excerpt: words.exact, quote: words, anchoredIn: 'another-file/4', createdAt: 1 }], here.location] as const
    )
    const page = await openReader(ctx.app, ctx.library, 'Wonderland')
    await waitReady(page)
    await expect.poll(async () => [...(await data()).annotations, ...(await data()).bookmarks].filter((x: any) => x.lostIn).length, { timeout: 20_000 }).toBe(3)
    await settled(page)

    // the page the lost bookmark's old CFI falls on has no bookmark: the button puts one there
    const button = page.locator('.bookmark-btn')
    await expect(button).not.toHaveClass(/\bon\b/)
    await button.click()
    await expect.poll(async () => (await data()).bookmarks.length).toBe(2)
    await expect(button).toHaveClass(/\bon\b/)
    await button.click()
    await expect.poll(async () => (await data()).bookmarks.map((b: any) => b.id)).toEqual(['mark'])

    await page.evaluate(() => (window as any).__folioReader.useReader.setState({ notesOpen: true, notesTab: 'notes' }))
    const cards = page.locator('.note-card.lost')
    await expect(cards).toHaveCount(2)
    // (the pane beside it, the page is set again)
    const place = (await settled(page)).location
    await cards.first().hover()
    await expect(cards.first().locator('button:visible')).toHaveText(['到原章節', '移除畫線'])
    // Tab goes from the card to its buttons; Enter on "remove" removes it, and goes nowhere
    await cards.first().focus()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await expect(cards.first().locator('.btn', { hasText: '移除畫線' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(cards).toHaveCount(1)
    expect((await settled(page)).location, 'the page stays').toBe(place)
    await expect(page.locator('.jump-history')).toHaveCount(0)
    // (Space, too)
    await cards.first().locator('.btn', { hasText: '移除畫線' }).focus()
    await page.keyboard.press('Space')
    await expect(cards).toHaveCount(0)
    expect((await settled(page)).location, 'the page stays').toBe(place)
    // one that can't be told of, while a chapter can't be read, is shown the same
    await page.evaluate((mark) => (window as any).__folioReader.useReader.setState((s: any) => ({ unread: new Set(['unread']), data: { ...s.data, annotations: [mark] } })), gone('unread'))
    await expect(cards.first().locator('.note-card-lost')).toHaveText('找不到原文')
    // the card itself goes to its place by either key
    for (const key of ['Enter', 'Space']) {
      await page.evaluate((mark) => (window as any).__folioReader.useReader.setState((s: any) => ({ data: { ...s.data, annotations: [mark] } })), gone('three'))
      await page.evaluate((cfi) => (window as any).__folioReader.getEngine().goTo(cfi), place)
      await settled(page)
      await page.locator('.note-card').focus()
      await page.keyboard.press(key)
      await expect.poll(async () => (await at(page))?.section, { message: key }).toBe(7)
    }
    await page.close()
    await ctx.library.evaluate((id) => window.folio.saveBookData(id, { annotations: [], bookmarks: [] } as never), book.id)
  })

  test('word of a highlight not found in this copy stands below the page, over no line of it', async () => {
    const idOf = (title: string): Promise<string> =>
      ctx.library.evaluate(async (t) => (await window.folio.getLibrary()).books.find((b) => b.title.includes(t))!.id, title)
    const lose = (id: string): Promise<unknown> =>
      ctx.library.evaluate(
        (book) => window.folio.saveBookData(book, { annotations: [{ id: 'not-here', color: 'yellow', cfi: 'epubcfi(/6/4!/4/2,/1:0,/1:4)', text: '這本書裡沒有這一句話', createdAt: 1, updatedAt: 1 }] } as never),
        id
      )
    const clear = async (reader: Page, where: string): Promise<void> => {
      for (const [w, h] of [[1280, 800], [1000, 700], [560, 440]]) {
        await resize(w, h)
        await settled(reader)
        await expect(reader.locator('.lost-notice'), `${where}, ${w}x${h}`).toBeVisible()
        await expect.poll(() => textUnder(reader, '.lost-notice'), { message: `lines under it, ${where}, ${w}x${h}`, timeout: 10_000 }).toEqual([])
        expect(await overlap(reader, '.lost-notice', '.footer-count'), `${where}, ${w}x${h}`).toBe(false)
        for (const button of await reader.locator('.lost-notice button').all()) await expect(button).toBeInViewport({ ratio: 1 })
      }
      await resize(1000, 700)
      await settled(reader)
    }

    const upright = await idOf('直排本')
    await lose(upright)
    let reader = await openReader(ctx.app, ctx.library, '直排本')
    await waitReady(reader)
    await clear(reader, 'vertical lines')
    await reader.close()
    // said once for this copy, answered or not: the book was closed
    reader = await openReader(ctx.app, ctx.library, '直排本')
    await waitReady(reader)
    await settled(reader)
    await expect(reader.locator('.lost-notice')).toHaveCount(0)
    await reader.close()

    const book = await idOf('西遊記')
    await lose(book)
    reader = (await openAt('西遊記', 3, 1)).reader
    await clear(reader, 'pages')
    // (not said yet, and found missing again, so that the notice comes once the book is laid out,
    // as the first time)
    await reader.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('folio:lost-notice:')).forEach((k) => localStorage.removeItem(k)))
    await reader.close()
    await lose(book)
    await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'vertical' } } as never))
    try {
      reader = await openReader(ctx.app, ctx.library, '西遊記')
      await waitReady(reader)
      await expect(reader.locator('.lost-notice')).toBeVisible()
      // a page key goes on by what shows above it: no line is passed over. (Nothing is asked of
      // the engine first, as settled() does: it would measure the page again. The book was laid
      // out before the notice came, and the first key went on by all the room there was.)
      await reader.waitForTimeout(800)
      await reader.evaluate(() => {
        const box = document.querySelector('.reader-viewport')!.getBoundingClientRect()
        ;(window as any).__chapter = document.elementFromPoint(box.left + box.width / 2, box.top + 40)
      })
      const scroll = (): Promise<{ top: number; height: number; room: number }> =>
        reader.evaluate(() => ({
          top: -(window as any).__chapter.getBoundingClientRect().top,
          height: document.querySelector('.reader-viewport .epub-container')!.clientHeight,
          room: document.querySelector('.reader-viewport')!.clientHeight
        }))
      const before = await scroll()
      expect(before.height).toBe(before.room - 40)
      await reader.keyboard.press('PageDown')
      await expect.poll(async () => Math.round((await scroll()).top - before.top), { message: 'on by a page' }).toBe(before.height)
      await clear(reader, 'scrolling')
      // closed, it is said no more, and the page has its room back
      await reader.locator('.footer-notice-close').click()
      await expect(reader.locator('.lost-notice')).toHaveCount(0)
      const after = await scroll()
      expect(after.height).toBe(after.room)
    } finally {
      await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'paged' } } as never))
    }
    await reader.close()
    reader = await openReader(ctx.app, ctx.library, '西遊記')
    await waitReady(reader)
    await settled(reader)
    await expect(reader.locator('.lost-notice')).toHaveCount(0)
    await reader.close()
    for (const id of [upright, book]) await ctx.library.evaluate((x) => window.folio.saveBookData(x, { annotations: [] } as never), id)
  })

  test('a page turned while the page is set again for a new window size stays turned', async () => {
    const { reader } = await openAt('西遊記', 3, 3)
    const turnedFrom = (await settled(reader)).location
    // The order a slow PC gives a window made larger: epub.js clears the page and shows the place
    // again, which takes a while for a long chapter; the page's own resize comes late, with the
    // size noted already and the page not laid out yet; the reader turns back meanwhile.
    await reader.evaluate(async () => {
      const engine = (window as any).__folioReader.getEngine()
      engine.rendition.manager.clear()
      void engine.rendition.display(engine.placeToShow())
      // (the chapter is in its frame, and being set in its type)
      await new Promise<void>((done) => {
        const look = (): void => (engine.rendition.getContents().length ? done() : void setTimeout(look, 5))
        look()
      })
      engine.lastSize = ''
      engine.resize()
      engine.prev()
    })
    const before = (where: string): Promise<boolean> =>
      reader.evaluate(([at, from]) => (window as any).__folioReader.getEngine().cfiHelper.compare(at, from) < 0, [where, turnedFrom])
    await expect.poll(async () => before((await at(reader))?.location ?? turnedFrom)).toBe(true)
    // ...and once it has all been shown, the page is still the one turned to
    const after = await settled(reader)
    expect(await before(after.location), `turned from ${turnedFrom}, now ${after.location}`).toBe(true)
    await reader.close()
  })

  test('a page turned the moment one page or two is chosen is turned', async () => {
    const { reader, home } = await openAt('西遊記', 3, 3)
    const onePage = (one: boolean): Promise<unknown> =>
      ctx.library.evaluate(
        (customizations) => window.folio.updateSettings({ reader: { customizations } } as never),
        one ? Object.fromEntries(['book', 'classic', 'elegant', 'clear', 'ming', 'hei'].map((style) => [style, { multipleColumns: false }])) : {}
      )
    // the turn comes as the new pages are made, before epub.js has started them
    await reader.evaluate(() => {
      const w = window as any
      const engine = w.__folioReader.getEngine()
      const make = engine.createRendition
      engine.createRendition = function (...args: unknown[]) {
        engine.createRendition = make
        const made = make.apply(this, args)
        try {
          engine.next()
        } catch (err) {
          w.__refused = String(err)
        }
        return made
      }
    })
    await onePage(true)
    await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.getEngine().pagesAcross)).toBe(1)
    const turned = await settled(reader)
    expect(await reader.evaluate(() => (window as any).__refused ?? null), 'the turn refused').toBeNull()
    const after = await reader.evaluate(([at, from]) => (window as any).__folioReader.getEngine().cfiHelper.compare(at, from) > 0, [turned.location, home.place])
    expect(after, `turned from ${home.place} to ${turned.location}`).toBe(true)
    await onePage(false)
    await settled(reader)
    await reader.close()
  })

  test('the scrolling view: a scroll made the moment it is chosen stands', async () => {
    const { reader, home } = await openAt('Wonderland', 3, 2)
    // the page is scrolled as the place is first shown in the new view (the place was shown again
    // a moment later, and the scroll was put back)
    await reader.evaluate(() => {
      const engine = (window as any).__folioReader.getEngine()
      const make = engine.createRendition
      engine.createRendition = function (...args: unknown[]) {
        engine.createRendition = make
        const made = make.apply(this, args)
        engine.rendition.once('relocated', () => engine.scrollBy(400))
        return made
      }
    })
    await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'vertical' } } as never))
    try {
      await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.getEngine().settings.scrolled)).toBe(true)
      await reader.waitForTimeout(800)
      await settled(reader)
      const top = await reader.evaluate((place) => {
        const engine = (window as any).__folioReader.getEngine()
        return Math.round(engine.screenTop(place) - engine.rendition.manager.container.getBoundingClientRect().top)
      }, home.place)
      expect(top, 'the place, scrolled up past the top').toBeLessThan(-300)
    } finally {
      await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'paged' } } as never))
    }
    await reader.close()
  })

  test('a page that holds only a picture stays in view', async () => {
    // a plate on a page of its own in the middle of a chapter, as Project Gutenberg's illustrated books have
    const zip = await JSZip.loadAsync(readFileSync(join(FIXTURES, 'alice-one-file.epub')))
    const chapters = (await zip.file('OEBPS/chapters.xhtml')!.async('string')).split('</p>')
    chapters[8] += '</p><div id="plate" style="break-before: column; break-after: column"><svg xmlns="http://www.w3.org/2000/svg" width="200" height="260"><rect width="200" height="260" fill="#678"/></svg></div><p>After the plate.'
    zip.file('OEBPS/chapters.xhtml', chapters.join('</p>'))
    const opf = await zip.file('OEBPS/content.opf')!.async('string')
    zip.file('OEBPS/content.opf', opf.replaceAll('Alice in One File', 'Alice with a Plate').replace(/(<dc:identifier[^>]*>)/, '$1plate-'))
    const path = join(mkdtempSync(join(tmpdir(), 'pagewell-plate-')), 'plate.epub')
    writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
    const books = await ctx.library.evaluate(async (p) => {
      const count = (await window.folio.getLibrary()).books.length
      await window.folio.importFiles([p])
      return count
    }, path)
    await expect
      .poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length))
      .toBe(books + 1)

    const reader = await openReader(ctx.app, ctx.library, 'Alice with a Plate')
    await waitReady(reader)
    await resize(700, 640)
    await settled(reader)
    const plateIn = (page: Page): Promise<boolean> =>
      page.evaluate(() => {
        const view = document.querySelector('.reader-viewport')!.getBoundingClientRect()
        return [...document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')].some((frame) => {
          const picture = frame.contentDocument?.querySelector('#plate svg')?.getBoundingClientRect()
          const left = picture && frame.getBoundingClientRect().left + picture.left
          return left !== undefined && left >= view.left && left + picture!.width <= view.right
        })
      })
    for (let i = 0; i < 20 && !(await plateIn(reader)); i++) await press(reader, 'ArrowRight')
    const home = await settled(reader)
    expect(await plateIn(reader)).toBe(true)
    expect(home.words, 'the plate has its page to itself').toBe('')

    for (const key of [LARGER, LARGER, SMALLER, SMALLER, SMALLER, LARGER]) {
      await press(reader, key)
      expect(await plateIn(reader), `the plate in view after ${key}`).toBe(true)
    }
    expect(await settled(reader)).toEqual(home)

    // A new size of window, in the order epub.js can take it: it lays the page out for the width
    // the page had before the window's margins followed the window, and places it at the plate
    // there; it then tells where the page is laid out for the width it has, and the page's own
    // resize comes after that.
    await reader.evaluate(async () => {
      const engine = (window as any).__folioReader.getEngine()
      const room: HTMLElement = engine.opts.container
      room.style.width = `${room.clientWidth + 150}px`
      engine.rendition.manager.resize()
      room.style.width = ''
      await new Promise((done) => engine.rendition.once('relocated', done))
      engine.lastSize = ''
      engine.resize()
    })
    expect((await settled(reader)).place, 'the place').toBe(home.place)
    expect(await plateIn(reader), 'the plate in view after a new size of window').toBe(true)

    // and the book opens on it again, not on the page after it
    await reader.close()
    const again = await openReader(ctx.app, ctx.library, 'Alice with a Plate')
    await waitReady(again)
    expect((await settled(again)).place).toBe(home.place)
    expect(await plateIn(again)).toBe(true)
    await again.close()
  })

  test('a book of fixed pages comes back from two pages to the one it was at', async () => {
    const reader = await openReader(ctx.app, ctx.library, '固定版面')
    await waitReady(reader)
    const pages = async (): Promise<number[]> =>
      reader.evaluate(() => {
        const r = (window as any).__folioReader.useReader.getState().relocation
        return [r.pageLeft, r.pageRight].filter(Boolean)
      })
    for (const page of [3, 5]) {
      await resize(620, 700)
      await reader.evaluate((n) => (window as any).__folioReader.getEngine().goToPage(n), page)
      await expect.poll(pages).toEqual([page])
      await resize(1000, 600)
      await expect.poll(pages).toEqual([page - 1, page])
      await resize(620, 700)
      await expect.poll(pages).toEqual([page])
    }
    await reader.close()
  })

  test('a PDF comes back from two pages to the one it was at', async () => {
    const reader = await openReader(ctx.app, ctx.library, 'Sample PDF')
    await waitReady(reader)
    const pages = async (): Promise<number[]> =>
      reader.evaluate(() => {
        const r = (window as any).__folioReader.useReader.getState().relocation
        return [r.pageLeft, r.pageRight].filter(Boolean)
      })
    for (const page of [2, 5]) {
      await resize(620, 700)
      await reader.evaluate((n) => (window as any).__folioReader.getEngine().goToPage(n), page)
      await expect.poll(pages).toEqual([page])
      await resize(1000, 600)
      await expect.poll(pages).toEqual(page === 2 ? [1, 2] : [5, 6])
      await resize(620, 700)
      await expect.poll(pages).toEqual([page])
    }
    // turned back, two pages at a time: the place is the first of the two, the page a single page
    // then shows, saved, and bookmarked (from 3 and 4, and from the last two)
    const place = (): Promise<{ place: string; saved: string }> =>
      reader.evaluate(() => {
        const { relocation, data } = (window as any).__folioReader.useReader.getState()
        return { place: relocation.place, saved: data.location }
      })
    const total = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.totalPages)
    for (const [from, back] of [[3, 1], [total, total - 3]]) {
      await resize(1000, 600)
      await reader.evaluate((n) => (window as any).__folioReader.getEngine().goToPage(n), from)
      await expect.poll(pages).toContain(from)
      // (two pages across, and still, before the turn)
      let last = ''
      await expect
        .poll(async () => {
          const [was, now] = [last, (last = JSON.stringify(await pages()))]
          return was === now
        }, { intervals: [400] })
        .toBe(true)
      await reader.keyboard.press('ArrowLeft')
      await expect.poll(pages).toEqual([back, back + 1])
      await expect.poll(place).toEqual({ place: String(back), saved: String(back) })
      await resize(620, 700)
      await expect.poll(pages).toEqual([back])
    }
    await reader.close()
  })

  test('the pages left in a chapter are named once it is known where the chapter ends, not the file', async () => {
    // three chapters in one file
    const reader = await openReader(ctx.app, ctx.library, 'Alice in One File')
    const seen: (number | undefined)[] = await reader.evaluate(
      () =>
        new Promise((done) => {
          const left: (number | undefined)[] = []
          const from = performance.now()
          const look = (): void => {
            const r = (window as any).__folioReader?.useReader.getState().relocation
            if (r) left.push(r.pagesLeftInChapter)
            if (performance.now() - from < 5000) setTimeout(look, 10)
            else done(left)
          }
          look()
        })
    )
    const named = seen.filter((n) => n !== undefined)
    expect(named.length, 'named in the end').toBeGreaterThan(0)
    const total = (await settled(reader)).total
    expect(Math.max(...named)).toBeLessThan(total / 2)
    await reader.close()
  })
})
