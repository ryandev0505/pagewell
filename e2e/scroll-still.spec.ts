import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { launchApp, Launched, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// The scrolling view moves as far as the reader scrolls it, and not at all while they don't.

let ctx: Launched
const folder = mkdtempSync(join(tmpdir(), 'pagewell-still-'))

interface Chapter {
  head?: string
  body: string
}

/** An EPUB of these chapters; `spine`: what its package document says of them (which way its pages turn). */
async function epub(title: string, lang: string, chapters: Chapter[], spine = ''): Promise<string> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`)
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${title}</dc:identifier><dc:title>${title}</dc:title><dc:language>${lang}</dc:language><meta property="dcterms:modified">2027-01-02T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="p" href="p.svg" media-type="image/svg+xml"/>${chapters.map((_, i) => `<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine${spine}>${chapters.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`
  )
  zip.file('OEBPS/nav.xhtml', `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>${chapters.map((_, i) => `<li><a href="c${i}.xhtml">Chapter ${i}</a></li>`).join('')}</ol></nav></body></html>`)
  zip.file('OEBPS/p.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400"><rect width="600" height="400" fill="#987"/></svg>')
  chapters.forEach(({ head = '', body }, i) => zip.file(`OEBPS/c${i}.xhtml`, `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${i}</title>${head}</head><body>${body}</body></html>`))
  const path = join(folder, `${title}.epub`)
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer', mimeType: 'application/epub+zip' }))
  return path
}

const paragraphs = (n: number, text: (i: number) => string): string => Array.from({ length: n }, (_, i) => `<p>${text(i)}</p>`).join('')

async function open(title: string): Promise<Page> {
  const page = await openReader(ctx.app, ctx.library, title)
  await page.waitForFunction(
    () => {
      const state = (window as any).__folioReader?.useReader.getState()
      return state?.status === 'ready' && !!state.relocation
    },
    null,
    { timeout: 60_000 }
  )
  await watch(page)
  return page
}

/**
 * From now on notes, each time the page is drawn, how far the line has moved that was the first to
 * begin on it when it was drawn before.
 */
const watch = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const moves: number[] = ((window as any).__moves = [])
    let line: { frame: Element; range: Range; top: number } | undefined
    const drawn = (): void => {
      const { manager } = (window as any).__folioReader.getEngine().rendition
      if (line?.frame.isConnected) {
        const by = line.frame.getBoundingClientRect().top + line.range.getBoundingClientRect().top - line.top
        if (Math.abs(by) > 0.5) moves.push(by)
      }
      line = undefined
      const page = manager.container.getBoundingClientRect()
      for (let y = page.top + 1; y < page.bottom && !line; y += 12) {
        const view = manager.views.all().find((v: any) => v.element.getBoundingClientRect().top <= y && v.element.getBoundingClientRect().bottom > y)
        // (laid out, but not seen yet)
        if (!view?.contents || view.element.style.visibility === 'hidden') continue
        const frame = view.iframe.getBoundingClientRect()
        const range: Range | null = view.contents.document.caretRangeFromPoint(page.left + page.width / 2 - frame.left, y - frame.top)
        const text = range?.startContainer
        if (!range || !text || text.nodeType !== Node.TEXT_NODE || range.startOffset >= (text as Text).length) continue
        range.setEnd(text, range.startOffset + 1)
        const box = range.getBoundingClientRect()
        if (box.height && frame.top + box.top >= page.top - 1) line = { frame: view.iframe, range, top: frame.top + box.top }
      }
    }
    // (an observer made anew in each frame is called last of all, just before the page is painted)
    const look = (): void => {
      const last = new ResizeObserver(() => {
        last.disconnect()
        drawn()
      })
      last.observe(document.documentElement)
      requestAnimationFrame(look)
    }
    look()
  })

/** How far the line at the top has moved since this was last asked, and the moves that took it up and down. */
const moved = (page: Page): Promise<{ by: number; up: number[]; down: number[] }> =>
  page.evaluate(() => {
    const moves: number[] = (window as any).__moves.splice(0)
    return { by: Math.round(moves.reduce((sum, d) => sum + d, 0)), up: moves.filter((d) => d < -2), down: moves.filter((d) => d > 2) }
  })

/**
 * Turns the wheel, a notch each 50 ms (up when `notches` is negative), and rests. The text goes
 * the way of the wheel and no further: that it does is looked at here, how far it went is given.
 */
async function wheel(page: Page, notches: number): Promise<number> {
  const room = (await page.locator('.reader-viewport').boundingBox())!
  await page.mouse.move(room.x + room.width / 2, room.y + room.height / 2)
  await moved(page)
  for (let i = 0; i < Math.abs(notches); i++) {
    await page.mouse.wheel(0, 120 * Math.sign(notches))
    await page.waitForTimeout(50)
  }
  await page.waitForTimeout(1500)
  const { by, up, down } = await moved(page)
  expect(notches > 0 ? down : up, `${notches} notches: moves against the wheel`).toEqual([])
  expect(Math.abs(by), `${notches} notches: no further than the wheel`).toBeLessThanOrEqual(Math.abs(notches) * 120 + 2)
  return -by
}

/** The chapter at the top of the view. */
const atTop = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const { manager } = (window as any).__folioReader.getEngine().rendition
    const top = manager.container.getBoundingClientRect().top
    return manager.views.all().find((v: any) => v.element.getBoundingClientRect().bottom > top + 1).section.index
  })

const jump = async (page: Page, chapter: number): Promise<void> => {
  await page.evaluate((n) => {
    const engine = (window as any).__folioReader.getEngine()
    return engine.goToToc(engine.flatToc[n].item)
  }, chapter)
  await page.waitForTimeout(1000)
}

/** Where a chapter's picture begins and ends, down the view. */
const picture = (page: Page, chapter: number, n: number): Promise<{ top: number; bottom: number }> =>
  page.evaluate(
    ([chapter, n]) => {
      const { manager } = (window as any).__folioReader.getEngine().rendition
      const view = manager.views.all().find((v: any) => v.section.index === chapter)
      const { top, bottom } = view.contents.document.querySelectorAll('img')[n].getBoundingClientRect()
      const off = view.iframe.getBoundingClientRect().top - manager.container.getBoundingClientRect().top
      return { top: off + top, bottom: off + bottom }
    },
    [chapter, n]
  )

/** Scrolls by so much, closes the book and opens it again. */
async function reopenedAt(page: Page, by: number): Promise<Page> {
  await page.evaluate((by) => (window as any).__folioReader.getEngine().scrollBy(by), by)
  await page.waitForTimeout(1500)
  await page.close()
  const again = await open('Late Pictures')
  await again.waitForTimeout(3000)
  return again
}

test.describe.serial('The scrolling view', () => {
  test.beforeAll(async () => {
    ctx = await launchApp()
    await ctx.app.context().addInitScript(() => {
      // (each chapter's pictures, taken out as its frame loads and put in again one by one; a chapter
      // that is a picture alone is as high as that is)
      const late = (e: Event): void => {
        const pictures = (e.target as HTMLIFrameElement).contentDocument?.querySelectorAll('p:not(:only-child) > img') ?? []
        ;(pictures as NodeListOf<HTMLImageElement>).forEach((picture, i) => {
          const { src } = picture
          picture.removeAttribute('src')
          const comesIn = (): void => void (picture.src = src)
          // (or when the test says so)
          const waiting: (() => void)[] | undefined = (window as any).__waiting
          if (waiting) waiting.push(comesIn)
          else setTimeout(comesIn, 200 + ((i * 3) % 7) * 120)
        })
      }
      document.addEventListener('load', late, true)
      // (what each observer of sizes looks at)
      const { observe, disconnect } = ResizeObserver.prototype
      const watched: Map<ResizeObserver, Element[]> = ((window as any).__watched = new Map())
      ResizeObserver.prototype.observe = function (target, options) {
        watched.set(this, [...(watched.get(this) ?? []), target])
        observe.call(this, target, options)
      }
      ResizeObserver.prototype.disconnect = function () {
        watched.delete(this)
        disconnect.call(this)
      }
    })
    await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'vertical' } } as never))
    const hebrew = 'בראשית ברא אלהים את השמים ואת הארץ והארץ היתה תהו ובהו וחשך על פני תהום. '
    await ctx.library.evaluate((paths) => window.folio.importFiles(paths), [
      await epub('Right to Left', 'he', Array.from({ length: 6 }, (_, c) => ({ body: `<div dir="rtl"><h2>${c}</h2>${paragraphs(c % 2 ? 4 : 16, (i) => `${c}.${i} ${hebrew.repeat(4)}`)}</div>` })), ' page-progression-direction="rtl"'),
      await epub(
        'A Vertical Chapter',
        'zh-TW',
        Array.from({ length: 7 }, (_, c) => ({
          head: c === 2 || c === 4 ? `<style>${c === 2 ? 'html' : 'body'} { writing-mode: vertical-rl }</style>` : '',
          body: `<h2>第${c}回</h2>${paragraphs(10, (i) => `${c}.${i} ${'話說天下大勢，分久必合，合久必分。周末七國分爭，并入於秦。'.repeat(5)}`)}`
        }))
      ),
      await epub(
        'Late Pictures',
        'en',
        Array.from({ length: 8 }, (_, c) => ({ body: c === 6 ? '<p><img src="p.svg" alt=""/></p>' : `<h2>Chapter ${c}</h2>${paragraphs(14, (i) => (i % 2 ? '<img src="p.svg" alt=""/>' : `${c}.${i} ${'It was the age of wisdom, it was the age of foolishness, it was the epoch of belief. '.repeat(4)}`))}` }))
      ),
      // (each a screen or two, and a little longer than the one before)
      await epub(
        'Sixty Chapters',
        'en',
        Array.from({ length: 60 }, (_, c) => ({ body: `<h2>Chapter ${c}</h2>${paragraphs(11 + (c % 7), (i) => `${c}.${i} ${'It was the age of wisdom, it was the age of foolishness, it was the epoch of belief. '.repeat(1 + (c % 2))}${'word '.repeat((c * 7 + i) % 23)}`)}` }))
      ),
      await epub(
        'A Page by Share',
        'en',
        Array.from({ length: 3 }, (_, c) => ({
          head: '<style>html, body { height: 100%; position: relative } div { position: absolute; bottom: 0 }</style>',
          body: `<h2>Chapter ${c}</h2>${paragraphs(14, () => 'It was the age of wisdom, it was the age of foolishness. '.repeat(6))}<div>At the foot of the page.</div>`
        }))
      )
    ])
    const books = 5
    await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length), { timeout: 60_000 }).toBe(books)
    await ctx.library.evaluate(async () => {
      for (const book of (await window.folio.getLibrary()).books) await window.folio.saveBookData(book.id, { chinese: { asked: true } } as never)
    })
  })

  test.afterAll(async () => {
    await ctx?.app.close()
  })

  // epub.js took how far down the page is for how far to the left: the chapter before came in, up
  // to the first, and the one after never
  test('a book whose pages turn right to left is read on from chapter to chapter, and back', async () => {
    const reader = await open('Right to Left')
    await jump(reader, 2)
    await wheel(reader, 60)
    const top = await atTop(reader)
    expect(top, 'the chapter read on to').toBeGreaterThan(2)
    await wheel(reader, -70)
    expect(await atTop(reader), 'the chapter read back to').toBeLessThan(top)
    await reader.close()
  })
  // One in vertical lines turned the whole view sideways: its own lines ran off the right edge (or
  // it was one letter high), and the page was thrown back a chapter at each scroll beside it
  test('a chapter its publisher set in vertical lines is scrolled like the others', async () => {
    const reader = await open('A Vertical Chapter')
    await jump(reader, 1)
    const seen = new Map<number, { height: number; off: number }>()
    for (let i = 0; i < 12 && (await atTop(reader)) < 5; i++) {
      await wheel(reader, 12)
      const chapters = await reader.evaluate(() => {
        const { manager } = (window as any).__folioReader.getEngine().rendition
        const { clientWidth, scrollWidth } = manager.container
        return manager.views
          .all()
          .filter((v: any) => v.contents)
          .map((v: any) => {
            const lines = Array.from(v.contents.document.querySelectorAll('p') as NodeListOf<Element>).map((p) => p.getBoundingClientRect())
            return [v.section.index, { height: Math.round(v.element.getBoundingClientRect().height), off: scrollWidth - clientWidth + lines.filter((p) => p.left < 0 || p.right > clientWidth).length }]
          })
      })
      for (const [n, chapter] of chapters) seen.set(n, chapter)
    }
    expect(await atTop(reader), 'the chapter read on to').toBeGreaterThanOrEqual(5)
    for (const n of [2, 4]) {
      expect(seen.get(n)?.off, `chapter ${n}: off the side`).toBe(0)
      expect(Math.abs(seen.get(n)!.height - seen.get(3)!.height), `chapter ${n}: as high as the one between`).toBeLessThan(100)
    }
    await wheel(reader, -40)
    await reader.close()
  })
  // The next chapter has to be in below it for it to be at the top: it was seen lower down first,
  // and moved up once that had come in
  test('a place near the end of its chapter is seen where it stays', async () => {
    const reader = await open('A Vertical Chapter')
    await jump(reader, 1)
    const place: string = await reader.evaluate(() => {
      const view = (window as any).__folioReader.getEngine().rendition.manager.views.all().find((v: any) => v.section.index === 1)
      return view.contents.cfiFromNode(view.contents.document.querySelector('p:last-of-type'))
    })
    await jump(reader, 6)
    await moved(reader)
    await reader.evaluate((place) => (window as any).__folioReader.getEngine().goTo(place), place)
    await reader.waitForTimeout(1500)
    expect(await atTop(reader)).toBe(1)
    expect(await moved(reader)).toMatchObject({ up: [], down: [] })
    await reader.close()
  })

  // The place was the first letter in view: the book opened past the picture that was being looked at
  test('a book left at a picture opens at it', async () => {
    let reader = await open('Late Pictures')
    await jump(reader, 2)
    await reader.waitForTimeout(1000)
    reader = await reopenedAt(reader, (await picture(reader, 2, 1)).top + 60)
    expect(Math.abs((await picture(reader, 2, 1)).top), 'most of it in view: its top').toBeLessThan(10)
    reader = await reopenedAt(reader, (await picture(reader, 2, 1)).bottom - 60)
    expect((await picture(reader, 2, 1)).bottom, 'the end of it in view: the text under it').toBeLessThan(10)
    // (a chapter that is a picture alone, and the next one's text)
    await jump(reader, 6)
    await reader.waitForTimeout(1000)
    reader = await reopenedAt(reader, (await picture(reader, 6, 0)).bottom - 60)
    expect(await atTop(reader), 'the end of the last in its chapter: the next chapter').toBe(7)
    await reader.close()
  })

  // A picture that comes in after its chapter is laid out, in the chapter being read or scrolled back
  // into, pushed the words on the page down by its height
  test('pictures that come in late move nothing the reader sees', async () => {
    let reader = await open('Late Pictures')
    await jump(reader, 5)
    // (fast, back through the chapters before as their pictures come in)
    for (const notches of [-45, 15, -40]) await wheel(reader, notches)

    // closed and opened again, it stays at the line it was left at while those above it come in
    // (in a paragraph with four pictures before it, its first line gone up out of view)
    await jump(reader, 3)
    await reader.waitForTimeout(1000)
    await reader.evaluate(() => {
      const { manager } = (window as any).__folioReader.getEngine().rendition
      const view = manager.views.all().find((v: any) => v.section.index === 3)
      const text: Element = view.contents.document.querySelectorAll('p')[8]
      manager.container.scrollTop += view.iframe.getBoundingClientRect().top + text.getBoundingClientRect().top - manager.container.getBoundingClientRect().top + 30
    })
    await reader.waitForTimeout(1500)
    const place: string = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.place)
    await reader.close()
    reader = await open('Late Pictures')
    await reader.waitForTimeout(3000)
    expect(await moved(reader)).toMatchObject({ up: [], down: [] })
    const top = await reader.evaluate((place) => {
      const { manager } = (window as any).__folioReader.getEngine().rendition
      const view = manager.views.all().find((v: any) => v.contents && place.startsWith(`epubcfi(${v.section.cfiBase}!`))
      const at: Range = view.contents.range(place)
      if (at.collapsed) at.setEnd(at.startContainer, at.startOffset + 1)
      return view.iframe.getBoundingClientRect().top + at.getBoundingClientRect().top - manager.container.getBoundingClientRect().top
    }, place)
    expect(Math.abs(top), 'the line it was left at is at the top').toBeLessThan(40)
    await reader.close()
  })

  // Shown again, a chapter that had let go of its text was blank until its type was in, and its end
  // was held: its first lines then went with that end as the pictures between came in
  test('scrolled back into, a chapter stays at the line seen first', async () => {
    const reader = await open('Late Pictures')
    await reader.evaluate(() => void ((window as any).__waiting = []))
    /** Puts in the next picture of those of the chapters loaded last. */
    const comesIn = (): Promise<void> =>
      reader.evaluate(() => {
        ;(window as any).__waiting.shift()()
        return new Promise<void>((done) => setTimeout(done, 300))
      })
    const scrollBy = (by: number): Promise<void> => reader.evaluate((by) => void ((window as any).__folioReader.getEngine().rendition.manager.container.scrollTop += by), by)
    const first = (): Promise<string> =>
      reader.evaluate(() => {
        const view = (window as any).__folioReader.getEngine().rendition.manager.views.all()[0]
        return `${view.section.index} ${!view.iframe ? 'let go' : view.element.style.visibility === 'hidden' ? 'blank' : 'shown'}`
      })
    await jump(reader, 3)
    await jump(reader, 0)
    await reader.evaluate(() => void ((window as any).__waiting = (window as any).__waiting.slice(-7)))
    await comesIn()
    await expect.poll(async () => (await scrollBy(200), first()), { intervals: [100] }).toBe('0 let go')
    await reader.evaluate(() => void ((window as any).__waiting = []))
    await scrollBy(-100_000)
    await expect.poll(first).toBe('0 shown')
    await moved(reader)
    for (let i = 0; i < 4; i++) await comesIn()
    expect(await moved(reader)).toMatchObject({ up: [], down: [] })
    await reader.close()
  })
  // (as on a slow PC, where both come between two frames: until the chapter had its new height the next
  // one lay over its end, and was taken for what the reader saw there)
  test('a picture that comes in as the page is scrolled moves nothing either', async () => {
    const reader = await open('A Vertical Chapter')
    await jump(reader, 1)
    /** How far down the view the second chapter begins. */
    const begins = (): Promise<number> =>
      reader.evaluate(() => {
        const { manager } = (window as any).__folioReader.getEngine().rendition
        return manager.views.all().find((v: any) => v.section.index === 1).element.getBoundingClientRect().top - manager.container.getBoundingClientRect().top
      })
    await reader.evaluate((by) => (window as any).__folioReader.getEngine().scrollBy(by), (await begins()) - 200)
    await reader.waitForTimeout(1000)
    const before = await begins()
    await reader.evaluate(() => {
      const { manager } = (window as any).__folioReader.getEngine().rendition
      manager.views.all().find((v: any) => v.section.index === 0).contents.document.querySelectorAll('p')[3].style.paddingTop = '300px'
      manager.container.scrollTop -= 100
    })
    await reader.waitForTimeout(1000)
    expect(Math.abs((await begins()) - before - 100)).toBeLessThan(2)
    await reader.close()
  })
  // (a key's scroll is told of a moment after it: a chapter that changed in between had the line read
  // past taken for the one still at the top, and held it from then on)
  test('after a key, the line held is the one now at the top', async () => {
    const reader = await open('A Vertical Chapter')
    await jump(reader, 1)
    await reader.evaluate(() => (window as any).__folioReader.getEngine().scrollBy(100))
    await reader.waitForTimeout(1000)
    const change = (by: number, paragraph: number): Promise<void> =>
      reader.evaluate(
        ([by, paragraph]) => {
          const { manager } = (window as any).__folioReader.getEngine().rendition
          const view = manager.views.all().find((v: any) => v.section.index === 1)
          manager.container.scrollTop += by
          view.contents.document.querySelectorAll('p')[paragraph].style.paddingBottom = '300px'
          view.expand()
        },
        [by, paragraph]
      )
    await change(500, 9)
    await reader.waitForTimeout(500)
    await moved(reader)
    await change(0, 1)
    await reader.waitForTimeout(500)
    expect(await moved(reader)).toMatchObject({ up: [], down: [] })
    await reader.close()
  })

  // (the box of a letter is as high as its font's letters can be, whatever line it is in)
  test('a font that comes in late leaves the lines where they are', async () => {
    const reader = await open('A Vertical Chapter')
    await jump(reader, 1)
    await reader.evaluate(() => (window as any).__folioReader.getEngine().scrollBy(400))
    await reader.waitForTimeout(1000)
    const moved = await reader.evaluate(async () => {
      const { manager } = (window as any).__folioReader.getEngine().rendition
      const doc: Document = manager.views.all().find((v: any) => v.section.index === 1).contents.document
      const begins = (): number => doc.querySelector('p')!.getBoundingClientRect().top - manager.container.scrollTop
      const before = begins()
      const style = doc.createElement('style')
      style.textContent = `@font-face { font-family: Tall; src: local('Arial'); ascent-override: 180%; descent-override: 20% }
        p { font-family: Tall !important } p:last-of-type { padding-bottom: 10px }`
      doc.head.append(style)
      await new Promise((done) => setTimeout(done, 1000))
      return Math.abs(begins() - before)
    })
    expect(moved).toBeLessThan(1)
    await reader.close()
  })
  // The place was taken while the chapter at the top was blank: the next one's first line, as far down
  // as the foot of the view, and it stayed that once the lines above it were there
  test('a stop in a chapter that is blank yet is a place in that chapter', async () => {
    const reader = await open('A Vertical Chapter')
    await jump(reader, 0)
    const scroll = (by: number): Promise<void> => reader.evaluate((by) => void ((window as any).__folioReader.getEngine().rendition.manager.container.scrollTop += by), by)
    const first = (): Promise<{ letGo: boolean; bottom: number }> =>
      reader.evaluate(() => {
        const { manager } = (window as any).__folioReader.getEngine().rendition
        const view = manager.views.all()[0]
        return { letGo: view.section.index === 0 && !view.iframe, bottom: view.element.getBoundingClientRect().bottom - manager.container.getBoundingClientRect().top }
      })
    await expect.poll(async () => (await scroll(200), (await first()).letGo), { intervals: [100] }).toBe(true)
    // (as on a slow PC)
    await reader.evaluate(() => {
      const view = (window as any).__folioReader.getEngine().rendition.manager.views.all()[0]
      const chapter = view.sectionRender
      view.sectionRender = new Promise((done) => setTimeout(done, 700)).then(() => chapter)
    })
    await scroll((await first()).bottom - 400)
    await reader.waitForTimeout(2000)
    expect(await atTop(reader)).toBe(0)
    expect(await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.place)).toMatch(/^epubcfi\(\/6\/2!/)
    await reader.close()
  })
  // (what holds the line must never take back what the reader does: steps back as long as the chapter
  // just put in above were undone once, for a turn of the wheel that had gone wrong, without end)
  test('a key held down goes on through the chapters put in above', async () => {
    const reader = await open('Sixty Chapters')
    await jump(reader, 55)
    const at: number[] = [55]
    for (let i = 0; i < 240; i++) {
      await reader.keyboard.down('PageUp')
      await reader.waitForTimeout(33)
      if (i % 40 === 39) at.push(await atTop(reader))
    }
    await reader.keyboard.up('PageUp')
    // (at least a chapter in each second and a half, until the book's first)
    expect(at.filter((chapter, i) => i && chapter && chapter >= at[i - 1]), at.join(' ')).toEqual([])
    await reader.close()
  })

  test('the scroll bar held at its top goes on to the start of the book', async () => {
    const reader = await open('Sixty Chapters')
    await jump(reader, 20)
    await reader.evaluate(() => (window as any).__folioReader.getEngine().scrollBy(700))
    await reader.waitForTimeout(1200)
    const { x, top, thumb } = await reader.evaluate(() => {
      const view: HTMLElement = (window as any).__folioReader.getEngine().rendition.manager.container
      const box = view.getBoundingClientRect()
      const long = Math.max(20, box.height ** 2 / view.scrollHeight)
      return { x: box.right - (view.offsetWidth - view.clientWidth) / 2, top: box.top, thumb: box.top + (view.scrollTop / view.scrollHeight) * box.height + long / 2 }
    })
    const mouse = await reader.context().newCDPSession(reader)
    const send = (type: string, y: number): Promise<unknown> =>
      mouse.send('Input.dispatchMouseEvent', { type: type as 'mouseMoved', x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: type === 'mouseMoved' ? 0 : 1 })
    await send('mousePressed', thumb)
    for (let y = thumb; y > top - 40; y -= 10) {
      await send('mouseMoved', y)
      await reader.waitForTimeout(40)
    }
    await expect.poll(() => atTop(reader), { timeout: 15_000 }).toBe(0)
    await send('mouseReleased', top - 40)
    await reader.close()
  })
  // (an observer left on one had the window draw sixty frames a second for as long as it was open)
  test('a chapter that is gone is looked at no longer', async () => {
    const reader = await open('Sixty Chapters')
    for (const chapter of [30, 10, 50]) await jump(reader, chapter)
    await wheel(reader, 20)
    const left = await reader.evaluate(() => [...((window as any).__watched as Map<unknown, Element[]>).values()].flat().filter((target) => !target.ownerDocument.defaultView).length)
    expect(left).toBe(0)
    await reader.close()
  })
  // (a page as high as its frame, and a frame as high as all that is in the page: with a line set at the
  // foot of the page, below its margin, the two grew by each other for as long as the book was open)
  test('a page that is a share of its frame has its own height', async () => {
    const reader = await open('A Page by Share')
    await jump(reader, 1)
    const height = (): Promise<number> => reader.evaluate(() => (window as any).__folioReader.getEngine().rendition.manager.container.scrollHeight)
    const before = await height()
    await reader.waitForTimeout(1000)
    expect(await height()).toBe(before)
    await reader.close()
  })
})
