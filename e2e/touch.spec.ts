import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { importFixtures, launchApp, Launched, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * A finger on the reader's window, by the events a touchscreen gives (window coordinates), at the
 * pace of one: put down and lifted in no time at all, it is at times no tap to Chromium.
 */
async function fingerOn(reader: Page): Promise<{ swipe(from: [number, number], to: [number, number]): Promise<void>; tap(x: number, y: number): Promise<void> }> {
  const cdp = await reader.context().newCDPSession(reader)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number): Promise<unknown> =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y: y! }] })
  return {
    async swipe([x1, y1], [x2, y2]) {
      await send('touchStart', x1, y1)
      for (let i = 1; i <= 12; i++) {
        await send('touchMove', x1 + ((x2 - x1) * i) / 12, y1 + ((y2 - y1) * i) / 12)
        await reader.waitForTimeout(8)
      }
      await send('touchEnd')
    },
    async tap(x, y) {
      await send('touchStart', x, y)
      await reader.waitForTimeout(60)
      await send('touchEnd')
    }
  }
}

const state = (reader: Page): Promise<any> =>
  reader.evaluate(() => {
    const { relocation, chromeVisible, panel, selection, activeAnnotation } = (window as any).__folioReader.useReader.getState()
    return { place: relocation?.location, chromeVisible, panel, selection: selection?.text ?? null, annotation: activeAnnotation?.id ?? null }
  })

/** The place shown once the pages have come to rest. */
async function restsAt(reader: Page): Promise<string> {
  let last = ''
  await expect
    .poll(async () => {
      const before = last
      last = String((await state(reader)).place)
      return last === before
    }, { intervals: [250] })
    .toBe(true)
  return last
}

/** The page's box, and the points a finger is put down at: near its sides and in its middle. */
async function spots(reader: Page): Promise<{ left: [number, number]; middle: [number, number]; right: [number, number] }> {
  const box = (await reader.locator('.reader-stage').boundingBox())!
  const at = (share: number): [number, number] => [Math.round(box.x + box.width * share), Math.round(box.y + box.height * 0.45)]
  return { left: at(0.18), middle: at(0.5), right: at(0.82) }
}

async function openBook(run: Launched, title: string, scrollMode: 'paged' | 'vertical'): Promise<Page> {
  await run.library.evaluate((mode) => window.folio.updateSettings({ reader: { scrollMode: mode } } as any), scrollMode)
  const reader = await openReader(run.app, run.library, title)
  await reader.waitForFunction(() => {
    const s = (window as any).__folioReader?.useReader.getState()
    return s?.status === 'ready' && !!s.relocation
  })
  return reader
}

async function hideToolbar(reader: Page): Promise<void> {
  await reader.evaluate(() => (window as any).__folioReader.useReader.setState({ chromeVisible: false }))
}

/** Three places one after the other, as the page keys turn to them; the reader is left at the second. */
async function threePlaces(reader: Page): Promise<[string, string, string]> {
  await reader.keyboard.press('PageDown')
  await restsAt(reader)
  await reader.keyboard.press('PageDown')
  const first = await restsAt(reader)
  await reader.keyboard.press('PageDown')
  const second = await restsAt(reader)
  await reader.keyboard.press('PageDown')
  const third = await restsAt(reader)
  expect(new Set([first, second, third]).size).toBe(3)
  await reader.keyboard.press('PageUp')
  expect(await restsAt(reader)).toBe(second)
  return [first, second, third]
}

/** A book with a table wider than its page, in a box that scrolls, and a slider. */
async function wideBook(): Promise<string> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  zip.file('c.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">wide</dc:identifier><dc:title>Wide Table</dc:title><dc:language>en</dc:language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="n" href="n.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>')
  zip.file('n.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml">One</a></li></ol></nav></body></html>')
  const cells = Array.from({ length: 30 }, (_, i) => `<td>column ${i}</td>`).join('')
  const text = Array.from({ length: 30 }, (_, i) => `<p>Paragraph ${i} ${'of words that fill the page. '.repeat(12)}</p>`).join('')
  zip.file('a.xhtml', `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>One</title></head><body><div id="box" style="overflow-x: auto"><table style="white-space: nowrap"><tr>${cells}</tr><tr>${cells}</tr><tr>${cells}</tr><tr>${cells}</tr></table></div><p><input id="slide" type="range" min="0" max="100" value="10" style="width: 300px"/></p>${text}</body></html>`)
  const file = join(mkdtempSync(join(tmpdir(), 'pagewell-wide-')), 'wide.epub')
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}

test.describe.serial('A finger on the page', () => {
  let run: Launched
  test.beforeAll(async () => {
    run = await launchApp()
    await importFixtures(run.library, ['alice.epub', 'vertical.epub', 'sample.pdf', 'fixed.epub'])
  })
  test.afterAll(async () => {
    await run.app.close()
  })

  test('swiped, it turns one page; tapped at the sides, too; the middle shows the toolbar', async () => {
    const reader = await openBook(run, 'Alice', 'paged')
    const finger = await fingerOn(reader)
    const { left, middle, right } = await spots(reader)
    const [first, second, third] = await threePlaces(reader)
    // to the left, however far: one page on; to the right: one page back
    await finger.swipe(right, left)
    expect(await restsAt(reader)).toBe(third)
    await finger.swipe(left, right)
    expect(await restsAt(reader)).toBe(second)
    await finger.swipe(middle, [middle[0] + 70, middle[1]])
    expect(await restsAt(reader)).toBe(first)
    // up or down, a page turned stays as it is
    await finger.swipe(middle, [middle[0] + 8, middle[1] - 200])
    expect(await restsAt(reader)).toBe(first)
    await finger.tap(...right)
    expect(await restsAt(reader)).toBe(second)
    await finger.tap(...left)
    expect(await restsAt(reader)).toBe(first)
    // the margin beside the page is part of its side
    const stage = (await reader.locator('.reader-stage').boundingBox())!
    await finger.tap(stage.x + stage.width - 12, middle[1])
    expect(await restsAt(reader)).toBe(second)
    // (its arrow is for the mouse, and shows under it again)
    const arrow = reader.locator('.page-arrow.right')
    await expect(arrow).toHaveCSS('opacity', '0')
    await reader.mouse.move(stage.x + stage.width - 14, middle[1])
    await expect(arrow).toHaveCSS('opacity', '1')
    await finger.swipe([stage.x + 10, middle[1]], [stage.x + 160, middle[1]])
    expect(await restsAt(reader)).toBe(first)

    await hideToolbar(reader)
    await finger.tap(...middle)
    await expect.poll(async () => (await state(reader)).chromeVisible).toBe(true)
    await finger.tap(...middle)
    await expect.poll(async () => (await state(reader)).chromeVisible).toBe(false)
    expect(await restsAt(reader)).toBe(first)
    expect((await state(reader)).selection).toBeNull()
    // the mouse still turns no page where it is clicked
    await reader.mouse.click(...right)
    expect(await restsAt(reader)).toBe(first)
    await reader.close()
  })

  test('a tap puts away what is open, follows a link, opens a highlight; none of these turns the page', async () => {
    const reader = await openBook(run, 'Alice', 'paged')
    const finger = await fingerOn(reader)
    const { right } = await spots(reader)
    await reader.evaluate(() => {
      const { getEngine, useReader } = (window as any).__folioReader
      return getEngine().goToToc(useReader.getState().toc.find((t: any) => /CHAPTER III\b/.test(t.label)))
    })
    await restsAt(reader)
    await reader.evaluate(() => (window as any).__folioReader.useReader.setState({ panel: 'search', chromeVisible: true }))
    await expect(reader.locator('#search-panel')).toBeVisible()
    const before = await restsAt(reader)
    const panel = (await reader.locator('#search-panel').boundingBox())!
    const { left } = await spots(reader)
    await finger.tap(...(panel.x > left[0] ? left : right))
    await expect.poll(async () => (await state(reader)).panel).toBeNull()
    expect(await restsAt(reader)).toBe(before)

    // a highlight over words near the right side
    const spot = await reader.evaluate(() => {
      const engine = (window as any).__folioReader.getEngine()
      const contents = engine.rendition.getContents()[0]
      const frame = contents.window.frameElement.getBoundingClientRect()
      const view = document.querySelector('.reader-stage')!.getBoundingClientRect()
      const doc: Document = contents.document
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        for (let i = 0; i + 6 < node.textContent!.length; i += 6) {
          const range = doc.createRange()
          range.setStart(node, i)
          range.setEnd(node, i + 6)
          const rects = range.getClientRects()
          const r = rects[0]
          if (rects.length !== 1 || r.width < 20) continue
          const x = frame.left + r.left + r.width / 2
          const y = frame.top + r.top + r.height / 2
          if (x < view.left + view.width * 0.78 || x > view.right - 70 || y < view.top + 40 || y > view.bottom - 120) continue
          return { x, y, cfi: contents.cfiFromRange(range), text: range.toString() }
        }
      }
      return null
    })
    expect(spot).not.toBeNull()
    await reader.evaluate((s) => {
      const { getEngine, useReader } = (window as any).__folioReader
      const mark = { id: 'tapped', kind: 'highlight', color: 'yellow', cfi: s!.cfi, text: s!.text, createdAt: 1 }
      useReader.setState((v: any) => ({ data: { ...v.data, annotations: [mark] } }))
      getEngine().setAnnotations([mark])
    }, spot)
    await finger.tap(spot!.x, spot!.y)
    await expect.poll(async () => (await state(reader)).annotation).toBe('tapped')
    expect(await restsAt(reader)).toBe(before)
    await finger.tap(spot!.x, spot!.y - 60)
    await expect.poll(async () => (await state(reader)).annotation).toBeNull()
    expect(await restsAt(reader)).toBe(before)

    // a link, in the book's own list of chapters
    const link = await reader.evaluate(async () => {
      const engine = (window as any).__folioReader.getEngine()
      const links = (): { x: number; y: number; label: string }[] =>
        engine.rendition.getContents().flatMap((contents: any) => {
          const frame = contents.window.frameElement.getBoundingClientRect()
          return [...contents.document.querySelectorAll('a[href]')]
            .filter((a: any) => /CHAPTER V\b/.test(a.textContent))
            .map((a: any) => ({ r: a.getBoundingClientRect(), label: a.textContent.trim() }))
            .map(({ r, label }) => ({ x: frame.left + r.left + r.width / 2, y: frame.top + r.top + r.height / 2, label }))
            .filter(({ x }) => x > 0 && x < window.innerWidth)
        })
      await engine.goToToc((window as any).__folioReader.useReader.getState().toc.find((t: any) => /CHAPTER I\b/.test(t.label)))
      for (let i = 0; i < 6 && !links().length; i++) {
        engine.prev()
        await new Promise((done) => setTimeout(done, 400))
      }
      return links()[0] ?? null
    })
    expect(link).not.toBeNull()
    await finger.tap(link!.x, link!.y)
    await expect
      .poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.chapterLabel))
      .toMatch(/CHAPTER V\b/)
    await reader.close()
  })

  test('the first tap on a hidden toolbar only shows it', async () => {
    const reader = await openBook(run, 'Alice', 'paged')
    const finger = await fingerOn(reader)
    await restsAt(reader)
    const button = (await reader.locator('.bookmark-btn').boundingBox())!
    const pressed = (): Promise<string | null> => reader.locator('.bookmark-btn').getAttribute('aria-pressed')
    await hideToolbar(reader)
    await finger.tap(button.x + button.width / 2, button.y + button.height / 2)
    await expect.poll(async () => (await state(reader)).chromeVisible).toBe(true)
    await reader.waitForTimeout(300)
    expect(await pressed()).toBe('false')
    await finger.tap(button.x + button.width / 2, button.y + button.height / 2)
    await expect.poll(pressed).toBe('true')
    await reader.close()
  })

  test('in vertical lines the pages turn the other way', async () => {
    const book = await openBook(run, '直排本', 'paged')
    expect(await book.evaluate(() => (window as any).__folioReader.getEngine().vertical)).toBe(true)
    const finger = await fingerOn(book)
    const { left, right } = await spots(book)
    const [first, second, third] = await threePlaces(book)
    await finger.swipe(left, right)
    expect(await restsAt(book)).toBe(third)
    await finger.swipe(right, left)
    expect(await restsAt(book)).toBe(second)
    await finger.tap(...left)
    expect(await restsAt(book)).toBe(third)
    await finger.tap(...right)
    expect(await restsAt(book)).toBe(second)
    expect(first).not.toBe(second)
    await book.close()
  })

  test('in the scrolling view it scrolls, and a tap only shows the toolbar', async () => {
    const reader = await openBook(run, 'Alice', 'vertical')
    const finger = await fingerOn(reader)
    const { middle, right } = await spots(reader)
    await restsAt(reader)
    const top = (): Promise<number> => reader.evaluate(() => (window as any).__folioReader.getEngine().rendition.manager.container.scrollTop)
    const before = await top()
    await finger.swipe([middle[0], middle[1] + 150], [middle[0], middle[1] - 150])
    await expect.poll(top).toBeGreaterThan(before + 100)
    // (while it still scrolls, a tap only stops it)
    const still = async (): Promise<boolean> => {
      const was = await top()
      await reader.waitForTimeout(1200)
      return (await top()) === was
    }
    await expect.poll(still).toBe(true)
    const at = await top()
    await hideToolbar(reader)
    await finger.tap(...right)
    await expect.poll(async () => (await state(reader)).chromeVisible).toBe(true)
    await finger.swipe(right, [right[0] - 200, right[1]])
    await restsAt(reader)
    expect(Math.abs((await top()) - at)).toBeLessThan(4)
    await reader.close()
  })

  test('a table that scrolls by itself, and a slider, move under it; the page stays', async () => {
    await run.library.evaluate((file) => window.folio.importFiles([file]), await wideBook())
    await expect.poll(() => run.library.evaluate(async () => (await window.folio.getLibrary()).books.every((b) => b.metadataReady))).toBe(true)
    const reader = await openBook(run, 'Wide Table', 'paged')
    const finger = await fingerOn(reader)
    const place = await restsAt(reader)
    const part = (id: string): Promise<{ x: number; y: number; width: number; height: number; moved: number }> =>
      reader.evaluate((id) => {
        const contents = (window as any).__folioReader.getEngine().rendition.getContents()[0]
        const frame = contents.window.frameElement.getBoundingClientRect()
        const el = contents.document.getElementById(id)
        const r = el.getBoundingClientRect()
        return { x: frame.left + r.left, y: frame.top + r.top, width: r.width, height: r.height, moved: id === 'box' ? el.scrollLeft : Number(el.value) }
      }, id)
    const box = await part('box')
    await finger.swipe([box.x + box.width * 0.8, box.y + box.height / 2], [box.x + box.width * 0.2, box.y + box.height / 2])
    await expect.poll(async () => (await part('box')).moved).toBeGreaterThan(80)
    expect(await restsAt(reader)).toBe(place)
    const slide = await part('slide')
    await finger.swipe([slide.x + slide.width * 0.12, slide.y + slide.height / 2], [slide.x + slide.width * 0.7, slide.y + slide.height / 2])
    await expect.poll(async () => (await part('slide')).moved).toBeGreaterThan(30)
    expect(await restsAt(reader)).toBe(place)
    // (beside them it turns, as anywhere)
    const { left, right } = await spots(reader)
    await finger.swipe([right[0], right[1] + 100], [left[0], left[1] + 100])
    expect(await restsAt(reader)).not.toBe(place)
    await reader.close()
  })

  test('a PDF turns by it too, and is moved about when it is larger than the window', async () => {
    const title = await run.library.evaluate(async () => (await window.folio.getLibrary()).books.find((b) => b.format === 'pdf')!.title)
    const reader = await openBook(run, title, 'paged')
    const finger = await fingerOn(reader)
    const { left, middle, right } = await spots(reader)
    const page = (): Promise<number> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location as number).then(Number)
    await restsAt(reader)
    const start = await page()
    await finger.swipe(right, left)
    await expect.poll(page).toBeGreaterThan(start)
    await restsAt(reader)
    const next = await page()
    await finger.tap(...left)
    await expect.poll(page).toBe(start)
    await finger.tap(...right)
    await expect.poll(page).toBe(next)
    // larger than the window: moved about under the finger, not turned
    await reader.evaluate(() => {
      const engine = (window as any).__folioReader.getEngine()
      for (let i = 0; i < 6; i++) engine.zoom(1)
    })
    await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.getEngine().larger)).toBe(true)
    const scrolled = (): Promise<number> => reader.evaluate(() => document.querySelector('.pdf-scroller')!.scrollTop)
    const from = await scrolled()
    await finger.swipe([middle[0], middle[1] + 120], [middle[0], middle[1] - 120])
    await expect.poll(scrolled).toBeGreaterThan(from + 60)
    // (sideways, from one page of the two to the other)
    const across = (): Promise<number> => reader.evaluate(() => document.querySelector('.pdf-scroller')!.scrollLeft)
    const start2 = await across()
    await finger.swipe(right, left)
    await expect.poll(across).toBeGreaterThan(start2 + 60)
    expect(await page()).toBeLessThanOrEqual(next + 1)
    await reader.close()
  })

  test('a book of fixed pages turns by it', async () => {
    const reader = await openBook(run, '固定版面', 'paged')
    const finger = await fingerOn(reader)
    const { left, right } = await spots(reader)
    const rtl = await reader.evaluate(() => !!(window as any).__folioReader.useReader.getState().rtlBook)
    const start = await restsAt(reader)
    await finger.swipe(...((rtl ? [left, right] : [right, left]) as [[number, number], [number, number]]))
    await expect.poll(async () => String((await state(reader)).place)).not.toBe(start)
    await restsAt(reader)
    await finger.tap(...(rtl ? right : left))
    await expect.poll(async () => String((await state(reader)).place)).toBe(start)
    // larger than the window: moved about under the finger, as a PDF's page is
    await reader.evaluate(() => {
      const engine = (window as any).__folioReader.getEngine()
      for (let i = 0; i < 6; i++) engine.zoom(1)
    })
    const scrolled = (): Promise<number> => reader.evaluate(() => document.querySelector('.epub-container')!.scrollTop)
    const from = await scrolled()
    const { middle } = await spots(reader)
    await finger.swipe([middle[0], middle[1] + 120], [middle[0], middle[1] - 120])
    await expect.poll(scrolled).toBeGreaterThan(from + 60)
    await finger.swipe(left, right)
    await reader.waitForTimeout(500)
    expect(String((await state(reader)).place)).toBe(start)
    // ...and turned by it again once it fits
    await reader.evaluate(() => (window as any).__folioReader.getEngine().zoomToFit())
    await finger.swipe(...((rtl ? [left, right] : [right, left]) as [[number, number], [number, number]]))
    await expect.poll(async () => String((await state(reader)).place)).not.toBe(start)
    await reader.close()
  })
})

// The wheel, the keys, a finger and the footer went by what the reader had chosen for books in
// general: with the scrolling view chosen, they did nothing in these, whose pages always turn.
for (const name of ['vertical.epub', 'manga.cbz']) {
  test(`with the scrolling view chosen, the pages of ${name} are turned all the same`, async () => {
    const { app, library }: Launched = await launchApp()
    try {
      await library.evaluate(() => window.folio.updateSettings({ reader: { scrollMode: 'vertical' } } as never))
      await importFixtures(library, [name])
      const [book] = await library.evaluate(async () => (await window.folio.getLibrary()).books)
      const reader = await openReader(app, library, book.title)
      await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().relocation?.pageLeft)
      const { left, right, middle } = await spots(reader)
      const finger = await fingerOn(reader)
      await reader.mouse.move(...middle)
      let last = await restsAt(reader)
      // (these go on to the left)
      for (const [how, turn] of [
        ['the wheel', () => reader.mouse.wheel(0, 120)],
        ['a key', () => reader.keyboard.press('ArrowDown')],
        ['a swipe', () => finger.swipe(left, right)],
        ['a tap', () => finger.tap(...left)]
      ] as const) {
        await reader.waitForTimeout(400)
        await turn()
        await expect.poll(() => restsAt(reader), how).not.toBe(last)
        last = await restsAt(reader)
      }
      // ...and the footer gives the page, which a scrolling view has none of
      await expect(reader.getByTestId('page-number')).toContainText(/\d+ \/ \d+/)
    } finally {
      await app.close()
    }
  })
}
