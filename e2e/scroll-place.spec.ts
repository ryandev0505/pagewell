import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { FIXTURES, launchApp, Launched, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// Scrolling view, where a chapter comes into memory above the page as the reader nears its end
// from below. Its height was added to the page's place twice: a jump to the start of a chapter
// landed in the middle of it or in a later one, and reading back leapt on at every chapter's start.

let ctx: Launched

/** A book of nine files, three chapters in every third of them, and a page of links at its start. */
async function sharedFiles(): Promise<string> {
  const page = (body: string): string =>
    `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${body}</body></html>`
  const sentence = 'It was the best of times, it was the worst of times, it was the age of wisdom, it was the age of foolishness. '
  let chapter = 0
  const toc: string[] = []
  const files = Array.from({ length: 9 }, (_, file) => {
    const chapters = Array.from({ length: file % 3 === 1 ? 3 : 1 }, () => {
      const n = ++chapter
      toc.push(`<li><a href="f${file}.xhtml#ch${n}">Chapter ${n}</a></li>`)
      return `<h2 id="ch${n}">Chapter ${n}</h2>${Array.from({ length: 14 }, (_, i) => `<p>Paragraph ${n}.${i}. ${sentence.repeat(2 + (i % 3))}</p>`).join('')}`
    })
    const links = file ? '' : '<p id="links"><a href="f4.xhtml#ch7">Chapter 7</a> <a href="f7.xhtml#ch12">Chapter 12</a></p>'
    return page(links + chapters.join(''))
  })
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`)
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">shared-files</dc:identifier><dc:title>Shared Files</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-17T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${files.map((_, i) => `<item id="f${i}" href="f${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${files.map((_, i) => `<itemref idref="f${i}"/>`).join('')}</spine></package>`
  )
  zip.file('OEBPS/nav.xhtml', `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>${toc.join('')}</ol></nav></body></html>`)
  files.forEach((html, i) => zip.file(`OEBPS/f${i}.xhtml`, html))
  const path = join(mkdtempSync(join(tmpdir(), 'pagewell-scroll-')), 'shared-files.epub')
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer', mimeType: 'application/epub+zip' }))
  return path
}

/**
 * A book of short chapters, less than a page each, with long ones and pages with a picture alone
 * between them; or (`even`) of chapters all of one height.
 */
async function shortChapters(even = false): Promise<string> {
  const title = even ? 'Even Chapters' : 'Short Chapters'
  const sentence = 'It was the season of light, it was the season of darkness, it was the spring of hope. '
  const text = (n: number): string => Array.from({ length: n }, () => `<p>${sentence.repeat(3)}</p>`).join('')
  const bodies = Array.from({ length: 16 }, (_, i) => `<h2>Chapter ${i}</h2>${[text(2), '<p><img src="p.svg" alt=""/></p>', text(30) + '<p><img src="p.svg" alt=""/></p>', text(1)][even ? 1 : i % 4]}${even ? text(3) : ''}`)
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`)
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${title}</dc:identifier><dc:title>${title}</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-23T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="p" href="p.svg" media-type="image/svg+xml"/>${bodies.map((_, i) => `<item id="c${i}" href="c${i}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${bodies.map((_, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`
  )
  zip.file('OEBPS/nav.xhtml', `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>${bodies.map((_, i) => `<li><a href="c${i}.xhtml">Chapter ${i}</a></li>`).join('')}</ol></nav></body></html>`)
  zip.file('OEBPS/p.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1400" viewBox="0 0 900 1400"><rect width="900" height="1400" fill="#987"/></svg>')
  bodies.forEach((body, i) => zip.file(`OEBPS/c${i}.xhtml`, `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body>${body}</body></html>`))
  const path = join(mkdtempSync(join(tmpdir(), 'pagewell-scroll-')), `${title}.epub`)
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer', mimeType: 'application/epub+zip' }))
  return path
}

/** A book of one chapter: a line, a gap the height of a few windows with no letter in it, then long paragraphs. */
async function gapBook(): Promise<string> {
  const text = Array.from({ length: 60 }, (_, i) => `<p>Paragraph ${i}. ${'All work and no play makes Jack a dull boy, and every line of it is long. '.repeat(11)}</p>`).join('')
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`)
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">gap-book</dc:identifier><dc:title>Gap Book</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-20T00:00:00Z</meta></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>`
  )
  zip.file('OEBPS/c.xhtml', `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Gap</title></head><body><p>Before the gap.</p><div style="height: 2600px"></div>${text}</body></html>`)
  const path = join(mkdtempSync(join(tmpdir(), 'pagewell-scroll-')), 'gap-book.epub')
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer', mimeType: 'application/epub+zip' }))
  return path
}

async function open(title: string): Promise<Page> {
  const page = await openReader(ctx.app, ctx.library, title)
  await page.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
  await page.waitForFunction(() => !!(window as any).__folioReader.useReader.getState().relocation, null, { timeout: 30_000 })
  await still(page)
  return page
}

/** Waits until the chapters in memory, and the page, have been still for a while. */
async function still(page: Page): Promise<void> {
  let last = ''
  let same = 0
  for (let i = 0; i < 100 && same < 4; i++) {
    await page.waitForTimeout(150)
    const now = await page.evaluate(() => {
      const { manager } = (window as any).__folioReader.getEngine().rendition
      return JSON.stringify([manager.container.scrollTop, manager.views.all().map((v: any) => [v.section.index, v.displayed, v.element.offsetHeight])])
    })
    same = now === last ? same + 1 : 0
    last = now
  }
  expect(same, 'the page comes to rest').toBe(4)
}

/** How far below the top of the page a chapter's first line is (its file's top, if it starts the file), in px. */
const chapterTop = (page: Page, n: number): Promise<number | null> =>
  page.evaluate((n) => {
    const engine = (window as any).__folioReader.getEngine()
    const { manager } = engine.rendition
    const { item, spineIndex } = engine.flatToc[n]
    const view = manager.views.all().find((v: any) => v.section.index === spineIndex && v.contents)
    if (!view) return null
    const id = item.target.split('#')[1]
    const heading = id ? view.contents.document.getElementById(id) : view.contents.document.documentElement
    return Math.round(view.iframe.getBoundingClientRect().top + heading.getBoundingClientRect().top - manager.container.getBoundingClientRect().top)
  }, n)

/** ...and how far words of the book are: what a CFI points at. */
const wordsTop = (page: Page, cfi: string): Promise<number | null> =>
  page.evaluate((cfi) => {
    const { manager } = (window as any).__folioReader.getEngine().rendition
    const view = manager.views.all().find((v: any) => v.contents && cfi.startsWith(`epubcfi(${v.section.cfiBase}!`))
    const at = view?.contents.range(cfi)?.getBoundingClientRect()
    return at ? Math.round(view.iframe.getBoundingClientRect().top + at.top - manager.container.getBoundingClientRect().top) : null
  }, cfi)

/** Chooses a chapter in the contents. */
async function jump(page: Page, n: number): Promise<void> {
  await page.evaluate((n) => {
    const engine = (window as any).__folioReader.getEngine()
    return engine.goToToc(engine.flatToc[n].item)
  }, n)
  await still(page)
}

/** Scrolls by hand until a chapter's start is this far below the top of the page, wherever the page is now. */
async function scrollTo(page: Page, n: number, top: number): Promise<void> {
  for (let i = 0; i < 60; i++) {
    const at = await chapterTop(page, n)
    if (at !== null && Math.abs(at - top) <= 1) return
    await page.evaluate((by) => {
      const engine = (window as any).__folioReader.getEngine()
      engine.scrollBy(by)
    }, at === null ? 500 : at - top)
    await still(page)
  }
  throw new Error(`chapter ${n} does not come to ${top}`)
}

/** Within a line of the top of the page. */
const landed = (top: number | null): boolean => top !== null && Math.abs(top) <= 40

/**
 * Turns the wheel until `done`, and returns every move of the reader's words between two frames
 * that went against it, in px: reading back, the words on the page never go up. (The words near
 * the top of the page and in its middle, each frame, where the frame before had them.)
 */
async function wheel(page: Page, by: number, done: () => Promise<boolean>): Promise<number[]> {
  await page.evaluate((back) => {
    const w = window as any
    const { manager } = w.__folioReader.getEngine().rendition
    const against: number[] = (w.__against = [])
    let words: { view: any; range: Range; top: number }[] = []
    w.__watching = true
    const look = (): void => {
      for (const { view, range, top } of words) {
        if (!view.iframe || !range.startContainer.isConnected) continue
        const moved = view.iframe.getBoundingClientRect().top + range.getBoundingClientRect().top - top
        if (back ? moved < -5 : moved > 5) against.push(Math.round(moved))
      }
      words = []
      const page = manager.container.getBoundingClientRect()
      for (const y of [page.top + page.height * 0.04, page.top + page.height / 2]) {
        const view = manager.views.all().find((v: any) => {
          const box = v.element.getBoundingClientRect()
          return v.iframe && v.contents && box.top <= y && box.bottom > y
        })
        if (!view) continue
        const frame = view.iframe.getBoundingClientRect()
        const at = view.contents.document.caretRangeFromPoint(page.left + page.width / 2 - frame.left, y - frame.top)
        if (!at || at.startContainer.nodeType !== Node.TEXT_NODE || at.startOffset >= (at.startContainer as Text).length) continue
        const range = view.contents.document.createRange()
        range.setStart(at.startContainer, at.startOffset)
        range.setEnd(at.startContainer, at.startOffset + 1)
        const rect = range.getBoundingClientRect()
        if (rect.height) words.push({ view, range, top: frame.top + rect.top })
      }
      if (w.__watching) requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  }, by < 0)
  const viewport = (await page.locator('.reader-viewport').boundingBox())!
  await page.mouse.move(viewport.x + viewport.width / 2, viewport.y + viewport.height / 2)
  for (let i = 0; i < 400 && !(await done()); i++) {
    await page.mouse.wheel(0, by)
    await page.waitForTimeout(60)
  }
  expect(await done(), 'the wheel got there').toBe(true)
  await still(page)
  return page.evaluate(() => {
    const w = window as any
    w.__watching = false
    return w.__against
  })
}

test.describe.serial('The place in a scrolled book', () => {
  test.beforeAll(async () => {
    ctx = await launchApp()
    await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'vertical' } } as never))
    await ctx.library.evaluate((paths) => window.folio.importFiles(paths), [join(FIXTURES, 'hongloumeng.txt'), await sharedFiles()])
    await expect
      .poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length), { timeout: 60_000 })
      .toBe(2)
    await ctx.library.evaluate(async () => {
      for (const book of (await window.folio.getLibrary()).books) await window.folio.saveBookData(book.id, { chinese: { asked: true } } as never)
    })
  })

  test.afterAll(async () => {
    await ctx?.app.close()
  })

  test('a chapter chosen in the contents opens at its start, in a file of its own and in a shared one', async () => {
    for (const [title, chapters] of [
      ['紅樓夢', [5, 40, 41, 80, 12]],
      // (the first of a file, the second, the last; a file further on, and back)
      ['Shared Files', [6, 7, 1, 3, 11, 5, 0]]
    ] as [string, number[]][]) {
      const reader = await open(title)
      const tops: Record<number, number | null> = {}
      for (const n of chapters) {
        await jump(reader, n)
        tops[n] = await chapterTop(reader, n)
      }
      const off = Object.fromEntries(Object.entries(tops).filter(([, top]) => !landed(top)))
      expect(off, `chapters of ${title} off the top of the page`).toEqual({})
      await reader.close()
    }
  })

  // The chapter put in above such a one was as high as the page could be scrolled, not as high as
  // it is, and once it reached into the page its pictures pushed the chapter gone to out of view
  test('a chapter shorter than the page opens at its start, whatever comes in around it', async () => {
    await ctx.library.evaluate((paths) => window.folio.importFiles(paths), [await shortChapters(), await shortChapters(true)])
    await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(4)
    const reader = await open('Short Chapters')
    const off: string[] = []
    for (const n of [15, 3, 4, 5, 0, 8, 7, 11, 12, 1, 13, 9, 14, 15, 2, 6]) {
      await jump(reader, n)
      const top = await chapterTop(reader, n)
      // (near the end of the book there may not be a page's worth below it)
      const atEnd = await reader.evaluate(() => {
        const { container } = (window as any).__folioReader.getEngine().rendition.manager
        return container.scrollTop >= container.scrollHeight - container.clientHeight - 1
      })
      if (!landed(top) && !(atEnd && top !== null && top > 0 && top < 640)) off.push(`${n} at ${top}`)
    }
    expect(off, 'chapters off the top of the page').toEqual([])
    await reader.close()
  })

  // (epub.js lets a picture be as high as nearly all of its chapter: nothing, of a chapter whose
  // text was kept back until its type was in)
  test('pictures have their size in the scrolling view', async () => {
    const reader = await open('Short Chapters')
    for (const n of [1, 2]) {
      await jump(reader, n)
      const picture = await reader.evaluate((n) => {
        const { manager } = (window as any).__folioReader.getEngine().rendition
        const view = manager.views.all().find((v: any) => v.section.index === n && v.contents)
        const box = view.contents.document.querySelector('img').getBoundingClientRect()
        return { width: box.width, height: box.height }
      }, n)
      expect(picture.width, `chapter ${n}`).toBeGreaterThan(200)
      expect(picture.height, `chapter ${n}`).toBeGreaterThan(300)
    }
    await reader.close()
  })

  test('of two chapters gone to one right after the other, the second is where the view rests', async () => {
    const reader = await open('Shared Files')
    const off: string[] = []
    // (three chapters share a file; each pair is in one that isn't in view)
    for (const [n, gap] of [0, 15, 40, 80, 120, 180].entries()) {
      const file = [1, 6, 11][n % 3]
      const [first, second] = n % 2 ? [file, file + 2] : [file + 2, file]
      await reader.evaluate(
        async ([first, second, gap]) => {
          const engine = (window as any).__folioReader.getEngine()
          void engine.goToToc(engine.flatToc[first].item)
          await new Promise((resolve) => setTimeout(resolve, gap))
          void engine.goToToc(engine.flatToc[second].item)
        },
        [first, second, gap]
      )
      await still(reader)
      const top = await chapterTop(reader, second)
      if (!landed(top)) off.push(`${gap} ms apart: ${top}`)
    }
    expect(off, 'pairs that rest elsewhere').toEqual([])
    await reader.close()
  })

  // (what was gone to is kept in place by how far down the view is: as far down again, among other
  // chapters, the view went back to it)
  test('a chapter gone to and scrolled away from is left for good', async () => {
    const reader = await open('Even Chapters')
    const top = (): Promise<string> =>
      reader.evaluate(() => {
        const { manager } = (window as any).__folioReader.getEngine().rendition
        const page = manager.container.getBoundingClientRect().top
        const view = manager.views.all().find((v: any) => v.element.getBoundingClientRect().bottom > page + 1)
        return `${view.section.index} at ${Math.round(view.element.getBoundingClientRect().top - page)}`
      })
    await jump(reader, 8)
    const reads = (by: number): Promise<void> =>
      reader.evaluate((by) => {
        const { container } = (window as any).__folioReader.getEngine().rendition.manager
        container.scrollTop += by
        return new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
      }, by)
    await reads(800)
    await still(reader)
    // up to the start of what is in memory, where the chapter before comes in above
    await reads(-100_000)
    const at = await top()
    await still(reader)
    expect(await top()).toBe(at)
    await reader.close()
  })

  test('a book left near the start of a chapter opens there again', async () => {
    for (const [title, n] of [['紅樓夢', 40], ['Shared Files', 6]] as const) {
      const reader = await open(title)
      await jump(reader, n)
      await scrollTo(reader, n, -150)
      const place: string = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.place)
      await reader.close()

      const again = await open(title)
      expect(landed(await wordsTop(again, place)), `${title}: the words at ${await wordsTop(again, place)} px`).toBe(true)
      await again.close()
    }
  })

  test('reading back past the start of a chapter goes on to the end of the one before', async () => {
    const reader = await open('Shared Files')
    await jump(reader, 9)
    await scrollTo(reader, 9, 0)
    const at = (file: number): Promise<boolean> =>
      reader.evaluate((file) => {
        const { manager } = (window as any).__folioReader.getEngine().rendition
        const top = manager.container.getBoundingClientRect().top
        return manager.views.all().some((v: any) => v.section.index === file && v.element.getBoundingClientRect().top <= top && v.element.getBoundingClientRect().bottom > top)
      }, file)
    // on through two files, which are read past and let go of, then back over them and two more
    expect(await wheel(reader, 250, () => at(8)), 'reading on').toEqual([])
    expect(await wheel(reader, -250, () => at(2)), 'reading back').toEqual([])
    await reader.close()
  })

  test('a chapter above the page can change height, put in there or read past', async () => {
    let reader = await open('Shared Files')
    /** A picture without a size of its own, which comes late, at the end of the chapter before. */
    const picture = (n: number): Promise<void> =>
      reader.evaluate((n) => {
        const engine = (window as any).__folioReader.getEngine()
        const view = engine.rendition.manager.views.all().find((v: any) => v.section.index === engine.flatToc[n].spineIndex - 1)
        const img = view.contents.document.createElement('img')
        img.style.display = 'block'
        view.contents.document.body.append(img)
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="400"><rect width="100" height="400"/></svg>'
        return new Promise<void>((done) => {
          img.onload = () => done()
          setTimeout(() => (img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`), 300)
        })
      }, n)
    /** Notes where the reader's place is drawn at every frame and every relocation from now on. */
    const watch = (): Promise<void> =>
      reader.evaluate(() => {
        const w = window as any
        const engine = w.__folioReader.getEngine()
        const { manager } = engine.rendition
        const place: string = w.__folioReader.useReader.getState().relocation.place
        const top = (): number | null => {
          const view = manager.views.all().find((v: any) => v.contents && place.startsWith(`epubcfi(${v.section.cfiBase}!`))
          const at = view?.contents.range(place)?.getBoundingClientRect()
          return at ? view.iframe.getBoundingClientRect().top + at.top - manager.container.getBoundingClientRect().top : null
        }
        const seen: (number | null)[] = (w.__seen = [top()])
        const look = (): void => {
          seen.push(top())
          if (w.__seen === seen) requestAnimationFrame(look)
        }
        requestAnimationFrame(look)
        engine.rendition.on('relocated', () => w.__seen === seen && seen.push(top()))
      })
    /** How far the place was drawn from where it was at the start, at the furthest. */
    const furthest = (): Promise<number> =>
      reader.evaluate(() => {
        const w = window as any
        const seen: (number | null)[] = w.__seen
        w.__seen = null
        return Math.max(...seen.map((at) => (at === null ? Infinity : Math.abs(at - seen[0]!))))
      })
    const tops: Record<string, unknown> = {}
    for (const [how, from] of [['put in above', 6], ['read past', 5]] as const) {
      await jump(reader, 11)
      await jump(reader, from)
      await scrollTo(reader, 6, -50)
      const before = await chapterTop(reader, 6)
      const place: string = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.place)
      await watch()
      await picture(6)
      await still(reader)
      tops[how] = { chapter: [before, await chapterTop(reader, 6)], 'the place moved at most': Math.round(await furthest()) }
      // the place is the same words, and the book opens on them again
      expect(await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.place)).toBe(place)
      await reader.close()
      reader = await open('Shared Files')
      expect(landed(await wordsTop(reader, place)), `${how}: opened again`).toBe(true)
    }
    expect(tops).toEqual({
      'put in above': { chapter: [-50, -50], 'the place moved at most': 0 },
      'read past': { chapter: [-50, -50], 'the place moved at most': 0 }
    })
    await reader.close()
  })

  test('a place shown again while it is on its way is gone to once', async () => {
    // (as a book opens and the window changes size twice: the place is shown each time)
    const reader = await open('Shared Files')
    // the third chapter of a file, far into it
    await jump(reader, 8)
    const place: string = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.place)
    await jump(reader, 0)
    await reader.evaluate((place) => {
      const { rendition } = (window as any).__folioReader.getEngine()
      const index = rendition.book.spine.get(place).index
      void rendition.display(place)
      return new Promise<void>((done) => {
        const again = (): void => {
          if (rendition.manager.views.all().some((v: any) => v.section.index === index)) void rendition.display(place).then(done)
          else setTimeout(again, 1)
        }
        again()
      })
    }, place)
    await still(reader)
    const top = await wordsTop(reader, place)
    expect(landed(top), `the words at ${top} px`).toBe(true)
    await reader.close()
  })

  test('a search result, a bookmark, a link, the way back and a new size of type land on their words', async () => {
    const reader = await open('Shared Files')
    const off: Record<string, number | null> = {}
    const note = (what: string, top: number | null): void => {
      if (!landed(top)) off[what] = top
    }
    // the first words after a file's start
    const result = await reader.evaluate(async () => {
      const engine = (window as any).__folioReader.getEngine()
      const found: any[] = []
      await engine.search('Paragraph 12.1.', (r: any[]) => void found.splice(0, found.length, ...r), new AbortController().signal)
      await engine.showSearchResult(found[0])
      return found[0].location as string
    })
    await still(reader)
    note('the search result', await wordsTop(reader, result))

    await jump(reader, 1)
    await reader.evaluate((cfi) => (window as any).__folioReader.getEngine().goTo(cfi), result)
    await still(reader)
    note('the bookmark', await wordsTop(reader, result))

    await reader.keyboard.press('Control+Equal')
    await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).settings.reader.fontSize)).toBeGreaterThan(100)
    await still(reader)
    note('a larger type', await wordsTop(reader, result))
    await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { fontSize: 100 } } as never))
    await reader.waitForTimeout(500)
    await still(reader)
    note('the type as it was', await wordsTop(reader, result))

    await jump(reader, 0)
    const start: string = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.place)
    for (const [id, n] of [['ch7', 6], ['ch12', 11]] as const) {
      await reader.evaluate((id) => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          frame.contentDocument!.querySelector<HTMLElement>(`#links a[href$="#${id}"]`)?.click()
        }
      }, id)
      await expect(reader.locator('.jump-btn.left')).toBeVisible()
      await still(reader)
      note(`the link to ${id}`, await chapterTop(reader, n))
      await reader.locator('.jump-btn.left').click()
      await expect(reader.locator('.jump-btn.left')).toHaveCount(0)
      await still(reader)
      note(`back from ${id}`, await wordsTop(reader, start))
    }
    expect(off).toEqual({})
    await reader.close()
  })
  // epub.js names the start of the text where the page begins, often a paragraph whose first lines
  // have gone up out of view: the place was lines above the top, and a new size, a new type or
  // opening the book again showed those lines again
  test('after the page is scrolled, the place is on the first line in view', async () => {
    await ctx.library.evaluate((paths) => window.folio.importFiles(paths), [join(FIXTURES, 'alice.epub')])
    await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.every((b) => b.metadataReady)), { timeout: 60_000 }).toBe(true)
    const reader = await open('Wonderland')
    await ctx.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))!.setContentSize(1000, 720)
    })
    await still(reader)
    await jump(reader, 3)
    /** How many lines above the top of the page the place is drawn: 0 when its line is in view. */
    const above = (): Promise<{ place: string; lines: number } | null> =>
      reader.evaluate(() => {
        const r = (window as any).__folioReader
        const place: string = r.useReader.getState().relocation?.place
        const { manager } = r.getEngine().rendition
        const view = manager.views.all().find((v: any) => v.contents && place?.startsWith(`epubcfi(${v.section.cfiBase}!`))
        const range: Range | null = view?.contents.range(place) ?? null
        if (!range) return null
        // (the letter itself, not the point before it, which can be at the end of the line above)
        if (range.collapsed && range.startContainer.nodeType === Node.TEXT_NODE) range.setEnd(range.startContainer, Math.min(range.startOffset + 1, range.startContainer.nodeValue!.length))
        const box = range.getBoundingClientRect()
        const element = (range.startContainer.nodeType === Node.TEXT_NODE ? range.startContainer.parentElement : range.startContainer) as Element
        // (a line height of "normal": about 1.2 times the type)
        const style = getComputedStyle(element)
        const line = parseFloat(style.lineHeight) || 1.2 * parseFloat(style.fontSize)
        const below = view.iframe.getBoundingClientRect().top + box.bottom - manager.container.getBoundingClientRect().top
        return { place, lines: below > 1 ? 0 : Math.round((1 - below / line) * 10) / 10 }
      })
    const off: string[] = []
    await reader.mouse.move(500, 400)
    for (const by of [110, 99, 412, 396, 130, 358, 258, 114, 376, 142, 425, 368, 47]) {
      await reader.mouse.wheel(0, by)
      await still(reader)
      // (the place is told once the page is still)
      await reader.waitForTimeout(600)
      const now = await above()
      if (!now || now.lines !== 0) off.push(`${now?.lines} lines above, after ${by} px: ${now?.place}`)
    }
    expect(off).toEqual([])
    await reader.close()
  })
  test('the End key goes to the foot of the book, and Home to its top', async () => {
    for (const title of ['紅樓夢', 'Shared Files']) {
      const reader = await open(title)
      /** how far the view is from the top, and from the foot, of what is laid out */
      const from = (): Promise<{ top: number; foot: number }> =>
        reader.evaluate(() => {
          const view = document.querySelector('.epub-container')!
          return { top: Math.round(view.scrollTop), foot: Math.round(view.scrollHeight - view.clientHeight - view.scrollTop) }
        })
      const atEnd = (): Promise<boolean> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.atEnd)
      await reader.keyboard.press('End')
      await expect.poll(atEnd, title).toBe(true)
      await reader.waitForTimeout(800)
      expect((await from()).foot, title).toBeLessThanOrEqual(1)
      // (Home pressed right after End, too: the reader's last word counts)
      for (const wait of [800, 0, 150]) {
        await reader.keyboard.press('End')
        await reader.waitForTimeout(wait)
        await reader.keyboard.press('Home')
        await expect.poll(atEnd, title).toBe(false)
        await reader.waitForTimeout(1000)
        // (at its first letter, a margin down)
        expect((await from()).top, `${title}, ${wait} ms after End`).toBeLessThan(60)
      }
      await reader.close()
    }
  })

  // A page that shows no letter, a gap or a picture with long text below: every letter of the
  // texts below was looked at for the first in view, seconds' worth at every move
  test('a page that shows no letter is placed at once', async () => {
    await ctx.library.evaluate(async (path) => window.folio.importFiles([path]), await gapBook())
    await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.every((b) => b.metadataReady)), { timeout: 60_000 }).toBe(true)
    const reader = await open('Gap Book')
    await reader.evaluate(() => (window as any).__folioReader.getEngine().scrollBy(1200))
    await still(reader)
    const found = await reader.evaluate(() => {
      const engine = (window as any).__folioReader.getEngine()
      const { manager } = engine.rendition
      const doc: Document = manager.views.first().contents.document
      const host = manager.container.getBoundingClientRect()
      const frame = manager.views.first().iframe.getBoundingClientRect()
      // (no letter in view: the gap fills it)
      const texts = Array.from(doc.querySelectorAll('p')).filter((p) => {
        const box = p.getBoundingClientRect()
        return frame.top + box.bottom > host.top && frame.top + box.top < host.bottom
      })
      const start = performance.now()
      engine.topOf(engine.location)
      return { inView: texts.length, ms: performance.now() - start }
    })
    expect(found.inView).toBe(0)
    expect(found.ms).toBeLessThan(50)
    await reader.close()
  })
})
