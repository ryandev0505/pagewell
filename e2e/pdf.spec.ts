import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { launchApp, Launched, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// What PDFs have that a sample of even pages has not: pages of several sizes, citations, words
// parted at the ends of lines, Chinese, headings far down a page, pages that are pictures.

interface Sheet {
  width?: number
  height?: number
  /** lines of text, from a height on the page */
  lines?: [y: number, text: string][]
  /** a link over that line, to a height on a page */
  link?: { y: number; page: number; to: number }
  /** pictures of one colour (red, green, blue), and white in every other column where it is a drawing */
  pictures?: { left: number; foot: number; size: number; colour: [number, number, number]; drawing?: boolean }[]
}

/** A PDF of these pages, with entries in its contents. */
function pdf(title: string, sheets: Sheet[], outline: { title: string; page: number; to: number }[] = []): Buffer {
  const objects: string[] = []
  const add = (body: string): number => objects.push(body)
  const utf16 = (text: string): string => Buffer.from(text, 'utf16le').swap16().toString('hex')
  // (the first two are the catalog and the tree of pages)
  add('')
  add('')
  const latin = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  const info = add('<< /Type /FontDescriptor /FontName /MSung-Light /Flags 6 /FontBBox [-160 -249 1015 888] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 93 >>')
  const letters = add(`<< /Type /Font /Subtype /CIDFontType0 /BaseFont /MSung-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (CNS1) /Supplement 0 >> /FontDescriptor ${info} 0 R /DW 1000 >>`)
  const chinese = add(`<< /Type /Font /Subtype /Type0 /BaseFont /MSung-Light /Encoding /UniCNS-UCS2-H /DescendantFonts [${letters} 0 R] >>`)
  const pages = sheets.map(() => add(''))
  sheets.forEach(({ width = 595, height = 842, lines = [], link, pictures = [] }, i) => {
    const drawn = pictures.map(({ colour, drawing }) => {
      const pixels = Array.from({ length: 64 }, (_, n) => (drawing && n % 8 ? [255, 255, 255] : colour)).flat()
      return add(`<< /Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /ASCIIHexDecode /Length 385 >>\nstream\n${Buffer.from(pixels).toString('hex')}>\nendstream`)
    })
    const content = [...pictures.map(({ left, foot, size }, n) => `q ${size} 0 0 ${size} ${left} ${foot} cm /P${n} Do Q`), ...lines
      .map(([y, text]) => {
        const han = /[^\x20-\x7e]/.test(text)
        return `BT /${han ? 'C' : 'L'} 14 Tf 1 0 0 1 60 ${y} Tm ${han ? `<${utf16(text)}>` : `(${text})`} Tj ET`
      })]
      .join('\n')
    const stream = add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
    const annotation = link && add(`<< /Type /Annot /Subtype /Link /Rect [60 ${link.y - 4} 200 ${link.y + 14}] /Border [0 0 0] /Dest [${pages[link.page - 1]} 0 R /XYZ 0 ${link.to} 3] >>`)
    objects[pages[i] - 1] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /L ${latin} 0 R /C ${chinese} 0 R >> /XObject << ${drawn.map((n, k) => `/P${k} ${n} 0 R`).join(' ')} >> >> /Contents ${stream} 0 R ${annotation ? `/Annots [${annotation} 0 R]` : ''} >>`
  })
  const root = outline.length ? add('') : 0
  const entries = outline.map(() => add(''))
  outline.forEach(({ title, page, to }, i) => {
    objects[entries[i] - 1] = `<< /Title <feff${utf16(title)}> /Parent ${root} 0 R /Dest [${pages[page - 1]} 0 R /XYZ 0 ${to} null] ${i ? `/Prev ${entries[i - 1]} 0 R` : ''} ${entries[i + 1] ? `/Next ${entries[i + 1]} 0 R` : ''} >>`
  })
  if (root) objects[root - 1] = `<< /Type /Outlines /First ${entries[0]} 0 R /Last ${entries.at(-1)} 0 R /Count ${entries.length} >>`
  objects[0] = `<< /Type /Catalog /Pages 2 0 R ${root ? `/Outlines ${root} 0 R` : ''} >>`
  objects[1] = `<< /Type /Pages /Kids [${pages.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>`
  const about = add(`<< /Title <feff${utf16(title)}> >>`)
  let file = '%PDF-1.7\n'
  const at = objects.map((body, i) => {
    const start = file.length
    file += `${i + 1} 0 obj\n${body}\nendobj\n`
    return start
  })
  const table = file.length
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${about} 0 R >>\nstartxref\n${table}\n%%EOF\n`
  return Buffer.from(file, 'latin1')
}

const FILLER: [number, string][] = Array.from({ length: 30 }, (_, i) => [780 - i * 22, `A line of the paper, number ${i + 1}, to fill the page`])
const PAPER = pdf(
  'Mixed Paper',
  [
    { width: 842, height: 595, lines: [[500, 'A slide lies on its side']] },
    { lines: FILLER },
    { lines: [...FILLER.slice(0, 20), [300, 'a new meth-'], [278, 'od for all, as in'], [256, 'citation'], [200, '這是本研究的重要線'], [178, '索與結論']], link: { y: 256, page: 8, to: 400 } },
    { lines: FILLER },
    { lines: [...FILLER.slice(0, 24), [150, 'A heading far down']] },
    { lines: FILLER },
    { lines: FILLER },
    { lines: [[780, 'References'], ...FILLER.slice(1)] }
  ],
  [
    { title: 'Start', page: 1, to: 595 },
    { title: 'Far down', page: 5, to: 170 }
  ]
)

// the first page has a note near the foot of the third of four, and the third one on itself
const NOTED = pdf('Noted Paper', [
  { lines: [[256, 'to a note'], ...FILLER.slice(0, 20)], link: { y: 256, page: 3, to: 130 } },
  { lines: FILLER },
  { lines: [[256, 'to a note'], ...FILLER.slice(0, 20)], link: { y: 256, page: 3, to: 130 } },
  { lines: FILLER }
])

const PHOTOS = pdf('Photographs', [
  {
    lines: [[780, 'A photograph, and a drawing']],
    pictures: [
      { left: 60, foot: 500, size: 200, colour: [200, 120, 40] },
      { left: 320, foot: 500, size: 200, colour: [200, 120, 40], drawing: true }
    ]
  }
])

let run: Launched
const at = (reader: Page): Promise<{ page: number; atEnd: boolean; place: string; chapter?: string }> =>
  reader.evaluate(() => {
    const { pageLeft, atEnd, place, chapterLabel } = (window as any).__folioReader.useReader.getState().relocation
    return { page: pageLeft, atEnd, place, chapter: chapterLabel }
  })
const book = (title: string): Promise<any> => run.library.evaluate(async (title) => (await window.folio.getLibrary()).books.find((b) => b.title === title), title)
const set = (reader: Record<string, unknown>): Promise<unknown> => run.library.evaluate((reader) => window.folio.updateSettings({ reader } as never), reader)
async function open(title: string): Promise<Page> {
  const reader = await openReader(run.app, run.library, title)
  await reader.waitForFunction(() => {
    const state = (window as any).__folioReader?.useReader.getState()
    return state?.relocation && state.status === 'ready'
  })
  return reader
}
/** the page shown, or the first of two, and the window it is in */
const shown = (reader: Page, page: number): Promise<{ top: number; bottom: number; left: number; right: number; window: { top: number; bottom: number; left: number; right: number } }> =>
  reader.evaluate((page) => {
    const box = (el: Element): { top: number; bottom: number; left: number; right: number } => {
      const { top, bottom, left, right } = el.getBoundingClientRect()
      return { top, bottom, left, right }
    }
    return { ...box(document.querySelector(`.page[data-page-number="${page}"]`)!), window: box(document.querySelector('.pdf-scroller')!) }
  }, page)

test.describe.serial('A PDF', () => {
  test.beforeAll(async () => {
    run = await launchApp()
    const dir = mkdtempSync(join(tmpdir(), 'pagewell-pdf-'))
    const files = Object.entries({ 'paper.pdf': PAPER, 'scan.pdf': pdf('A Scan', [{}, {}, {}]), 'photos.pdf': PHOTOS, 'noted.pdf': NOTED }).map(([name, data]) => {
      writeFileSync(join(dir, name), data)
      return join(dir, name)
    })
    await run.library.evaluate((files) => window.folio.importFiles(files), files)
    await expect.poll(() => run.library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(4)
  })
  test.afterAll(async () => {
    await run?.app.close()
  })

  test('is shown one page at a time when the reader says so, each whole whatever its size', async () => {
    const reader = await open('Mixed Paper')
    await reader.click('button[aria-label="閱讀設定"]')
    await reader.locator('.reading-pane .rp-toggle:has-text("兩頁並排") button').click()
    await reader.keyboard.press('Escape')
    await expect.poll(() => run.library.evaluate(async () => (await window.folio.getLibrary()).settings.reader)).toMatchObject({ pdfTwoPages: false, customizations: {} })
    await expect.poll(() => reader.locator('.pdfViewer .page').count()).toBe(1)
    // a page on its side first, then upright ones, which were cut off at the size that fitted it
    for (const page of [1, 2, 3]) {
      await expect.poll(async () => (await at(reader)).page).toBe(page)
      await reader.waitForTimeout(300)
      const { window, ...box } = await shown(reader, page)
      expect(box.top).toBeGreaterThanOrEqual(window.top)
      expect(box.bottom).toBeLessThanOrEqual(window.bottom)
      expect(box.right).toBeLessThanOrEqual(window.right)
      // (and as large as that)
      expect(Math.max((box.bottom - box.top) / (window.bottom - window.top), (box.right - box.left) / (window.right - window.left))).toBeGreaterThan(0.9)
      await reader.keyboard.press('ArrowRight')
    }
    await reader.close()
  })

  test('is read down a page larger than the window, by the keys, before the next', async () => {
    const reader = await open('Mixed Paper')
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goTo('2'))
    await reader.evaluate(() => {
      for (let i = 0; i < 6; i++) (window as any).__folioReader.getEngine().zoom(1)
    })
    const down = (): Promise<number> => reader.evaluate(() => document.querySelector('.pdf-scroller')!.scrollTop)
    await reader.waitForTimeout(400)
    const from = await down()
    await reader.keyboard.press('Space')
    await expect.poll(down).toBeGreaterThan(from + 100)
    expect((await at(reader)).page).toBe(2)
    for (let i = 0; i < 6 && (await at(reader)).page === 2; i++) {
      await reader.keyboard.press('PageDown')
      await reader.waitForTimeout(300)
    }
    expect((await at(reader)).page).toBe(3)
    await reader.keyboard.press('Control+0')
    await reader.close()
  })

  test('has a way back from a citation, and is not finished by one', async () => {
    const reader = await open('Mixed Paper')
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goTo('3'))
    const scale = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().pageZoom)
    await reader.locator('.page[data-page-number="3"] .annotationLayer a').click()
    await expect.poll(async () => await at(reader)).toMatchObject({ page: 8, atEnd: true })
    // (the link names a size of its own: the pages stay as large as they were)
    expect(await reader.evaluate(() => (window as any).__folioReader.useReader.getState().pageZoom)).toBe(scale)
    await reader.waitForTimeout(500)
    expect((await book('Mixed Paper')).finished).toBe(false)
    await reader.locator('.jump-btn').first().click()
    await expect.poll(async () => (await at(reader)).page).toBe(3)
    // read to its end, it is
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goTo('7'))
    await expect.poll(async () => (await at(reader)).page).toBe(7)
    await reader.keyboard.press('ArrowRight')
    await expect.poll(async () => (await book('Mixed Paper')).finished).toBe(true)
    await reader.close()
  })

  test('is finished by reading on, and not by where a link leads', async () => {
    await set({ pdfScrollMode: 'vertical' })
    let reader = await open('Noted Paper')
    await reader.locator('.page[data-page-number="1"] .annotationLayer a').click()
    // (the window begins near the foot of the third page: most of it is the last, which is told of a moment later)
    await expect.poll(async () => (await at(reader)).atEnd).toBe(true)
    await reader.waitForTimeout(600)
    expect((await book('Noted Paper')).finished).toBe(false)
    await reader.close()
    // nor by being opened there again
    reader = await open('Noted Paper')
    await expect.poll(async () => (await at(reader)).atEnd).toBe(true)
    await reader.waitForTimeout(600)
    expect((await book('Noted Paper')).finished).toBe(false)
    await reader.close()

    await set({ pdfScrollMode: 'paged' })
    reader = await open('Noted Paper')
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goTo('3'))
    await expect.poll(async () => (await at(reader)).page).toBe(3)
    // a link to the page it is on, and then the end
    await reader.locator('.page[data-page-number="3"] .annotationLayer a').click()
    await expect(reader.locator('.jump-btn')).toHaveCount(1)
    await reader.keyboard.press('ArrowRight')
    await expect.poll(async () => (await book('Noted Paper')).finished).toBe(true)
    await reader.close()
  })

  test('stays fitted to the window through its changes of size', async () => {
    await set({ pdfTwoPages: true })
    // (opened at the second page of two)
    const { id } = await book('Noted Paper')
    await run.library.evaluate((id) => window.folio.saveBookData(id, { location: '4', progress: 1 }), id)
    const reader = await open('Noted Paper')
    const window = await run.app.browserWindow(reader)
    const was = await window.evaluate((window) => window.getBounds())
    const scale = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.getEngine().scale)
    for (const [width, height] of [[1130, 860], [800, 860], [1130, 860], [800, 1000], [1280, 800], [960, 900], [1300, 800], [700, 500]]) {
      await window.evaluate((window, size) => window.setBounds(size), { width, height })
      await reader.waitForTimeout(350)
      // (the notes beside the page make its room narrower, and wide again)
      for (let i = 0; i < 2; i++) {
        await reader.keyboard.press('Control+Shift+N')
        await reader.waitForTimeout(350)
      }
      expect(await scale(), `${width} × ${height}`).toBe('page-fit')
      expect(await reader.evaluate(() => (window as any).__folioReader.getEngine().larger), `${width} × ${height}`).toBe(false)
      expect((await at(reader)).place).toBe('4')
    }
    await window.evaluate((window, was) => window.setBounds(was), was)
    await reader.close()
    await set({ pdfTwoPages: false })
  })

  test('is searched for words parted at the end of a line, and gives Chinese without spaces', async () => {
    const reader = await open('Mixed Paper')
    await reader.click('button[aria-label="搜尋"]')
    await reader.fill('.search-panel input', 'method')
    await expect(reader.locator('.result-row')).toHaveCount(1)
    await expect(reader.locator('.result-row mark')).toHaveText('method')
    await reader.locator('.result-row').click()
    await expect.poll(async () => (await at(reader)).page).toBe(3)
    await expect(reader.locator('.textLayer .highlight.selected').first()).toBeVisible()
    // (cleared, it says nothing of what was found before)
    await reader.fill('.search-panel input', '')
    await expect(reader.locator('.result-row')).toHaveCount(0)
    await reader.keyboard.press('Escape')
    await reader.evaluate(() => {
      const spans = [...document.querySelectorAll('.page[data-page-number="3"] .textLayer span')].filter((s) => /重要線|結論/.test(s.textContent ?? ''))
      const range = document.createRange()
      range.setStart(spans[0].firstChild!, 0)
      range.setEnd(spans[1].firstChild!, 4)
      getSelection()!.removeAllRanges()
      getSelection()!.addRange(range)
      spans[1].dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
    })
    await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().selection?.text)).toBe('這是本研究的重要線索與結論')
    await reader.close()
  })

  test('scrolled, opens as far down its page as it was left, and at its headings', async () => {
    await set({ pdfScrollMode: 'vertical' })
    const reader = await open('Mixed Paper')
    // (the pages below the first have its size until pdf.js has read them)
    await reader.evaluate(() => (window as any).__folioReader.getEngine().viewer.pagesPromise)
    const down = (page: number, reader: Page): Promise<number> =>
      reader.evaluate((page) => {
        const scroller = document.querySelector('.pdf-scroller')!
        const sheet = document.querySelector<HTMLElement>(`.page[data-page-number="${page}"]`)!
        return (scroller.scrollTop - sheet.offsetTop) / sheet.offsetHeight
      }, page)
    await reader.evaluate(() => {
      const sheet = document.querySelector<HTMLElement>('.page[data-page-number="4"]')!
      document.querySelector('.pdf-scroller')!.scrollTop = sheet.offsetTop + sheet.offsetHeight * 0.4
    })
    await expect.poll(async () => (await at(reader)).place).toMatch(/^4@0\.(39|4)/)
    const { id } = await book('Mixed Paper')
    await expect.poll(() => run.library.evaluate(async (id) => (await window.folio.getBookData(id)).location, id)).toMatch(/^4@0\.(39|4)/)
    await reader.close()
    const again = await open('Mixed Paper')
    await expect.poll(() => down(4, again)).toBeCloseTo(0.4, 1)
    // the place is the same after a change of size, and when its pages are turned for once
    await again.waitForTimeout(500)
    const { place } = await at(again)
    const window = await run.app.browserWindow(again)
    const was = await window.evaluate((window) => window.getBounds())
    await window.evaluate((window) => window.setBounds({ width: 760, height: 640 }))
    await again.waitForTimeout(700)
    expect((await at(again)).place).toBe(place)
    await set({ pdfScrollMode: 'paged' })
    await expect.poll(() => again.locator('.pdfViewer .page').count()).toBe(1)
    await again.waitForTimeout(400)
    expect((await at(again)).place).toBe(place)
    await set({ pdfScrollMode: 'vertical' })
    await window.evaluate((window, was) => window.setBounds(was), was)
    await expect.poll(() => down(4, again)).toBeCloseTo(0.4, 1)
    // the entry's heading is most of the way down page 5
    await again.click('button[aria-label="目錄"]')
    await again.locator('.toc-row', { hasText: 'Far down' }).click()
    await expect.poll(() => down(5, again)).toBeGreaterThan(0.6)
    await again.close()
    await set({ pdfScrollMode: 'paged' })
  })

  test('is drawn anew for a display of another scale', async () => {
    const reader = await open('Mixed Paper')
    const drawn = (): Promise<number> =>
      reader.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('.pdfViewer .page canvas')
        return canvas ? canvas.width / canvas.getBoundingClientRect().width : 0
      })
    await expect.poll(drawn).toBeCloseTo(await reader.evaluate(() => devicePixelRatio), 1)
    const size = await reader.evaluate(() => ({ width: innerWidth, height: innerHeight }))
    const cdp = await reader.context().newCDPSession(reader)
    await cdp.send('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 2, mobile: false })
    await expect.poll(drawn).toBeCloseTo(2, 1)
    await cdp.send('Emulation.clearDeviceMetricsOverride')
    await reader.close()
  })

  test('has its photographs as they were printed on a dark paper, and its drawings turned over with the text', async () => {
    const reader = await open('Photographs')
    /** what is painted at a point of the page, as shares of it */
    const painted = async (across: number, down: number): Promise<number[]> => {
      const { left, top, right, bottom } = await shown(reader, 1)
      // (of the whole window: a picture of a part of it has pdf.js fit the page anew)
      const png = await reader.screenshot({ scale: 'css' })
      return reader.evaluate(
        async ([data, x, y]) => {
          const img = new Image()
          img.src = `data:image/png;base64,${data}`
          await img.decode()
          const ctx = document.createElement('canvas').getContext('2d')!
          ctx.drawImage(img, -x, -y)
          return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3)
        },
        [png.toString('base64'), Math.round(left + across * (right - left)), Math.round(top + down * (bottom - top))] as const
      )
    }
    const [photo, drawing, paper] = [[160 / 595, 242 / 842], [470 / 595, 242 / 842], [0.5, 0.9]] as [number, number][]
    await expect.poll(() => painted(...photo)).toEqual([200, 120, 40])
    await set({ background: 'dark' })
    await expect.poll(async () => Math.max(...(await painted(...paper)))).toBeLessThan(60)
    // (dimmed a little, as an EPUB's pictures are on a dark paper: it was blue)
    for (const [i, value] of [200, 120, 40].entries()) await expect.poll(async () => Math.abs((await painted(...photo))[i] - value)).toBeLessThan(32)
    expect(Math.max(...(await painted(...drawing)))).toBeLessThan(60)
    await set({ background: 'light' })
    await expect.poll(() => painted(...photo)).toEqual([200, 120, 40])
    await reader.close()
  })

  test('that is pictures of pages says so to a search, and to reading aloud', async () => {
    const reader = await open('A Scan')
    await reader.click('button[aria-label="搜尋"]')
    await reader.fill('.search-panel input', 'anything')
    await expect(reader.locator('.search-panel')).toContainText('沒有文字可以搜尋')
    await reader.keyboard.press('Escape')
    await reader.keyboard.press('Control+Shift+U')
    await expect(reader.locator('.toast')).toContainText('沒有文字可以朗讀')
    await reader.close()
  })
})
