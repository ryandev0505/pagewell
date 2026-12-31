import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { launchApp, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// A page of a book of fixed pages may give no size (an afterword, a colophon in a comic). It is
// laid out in the window, and what of its text was longer than that was cut off, for good.

const LINES = 60

/** A picture page, a page of text longer than any window here, and a picture page; the text again, twice. */
async function book(): Promise<string> {
  const page = (body: string, head = ''): string => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>p</title>${head}<style>body { margin: 0 } p { font-size: 24px; margin: 8px 40px }</style></head><body>${body}</body></html>`
  const picture = page('<p>A picture</p>', '<meta name="viewport" content="width=600, height=800"/>')
  const lines = Array.from({ length: LINES }, (_, i) => `<p id="l${i}">Line ${i} of the afterword</p>`).join('')
  const files: [string, string][] = [
    ['p1', picture],
    ['p2', page(lines, '<style>html { scroll-behavior: smooth }</style>')],
    ['p3', picture],
    // (this one can't be scrolled: it must not hold the reader up)
    ['p4', page(lines, '<style>html { overflow: clip !important }</style>')],
    ['p5', page(lines)]
  ]
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="p.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  for (const [id, body] of files) zip.file(`${id}.xhtml`, body)
  zip.file('nav.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>n</title></head><body><nav epub:type="toc"><ol><li><a href="p1.xhtml">Start</a></li></ol></nav></body></html>')
  zip.file(
    'p.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">afterword</dc:identifier><dc:title>Afterword</dc:title><dc:language>en</dc:language><meta property="rendition:layout">pre-paginated</meta><meta property="rendition:spread">none</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${files.map(([id]) => `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${files.map(([id]) => `<itemref idref="${id}"/>`).join('')}</spine></package>`
  )
  const path = join(mkdtempSync(join(tmpdir(), 'pagewell-afterword-')), 'afterword.epub')
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
  return path
}

/** The page shown, and its lines that can be read whole. */
const shown = (reader: Page): Promise<{ page: number; lines: number[] }> =>
  reader.evaluate(() => {
    const frame = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')
    // (none while one page takes another's place)
    if (!frame?.contentDocument) return { page: 0, lines: [] }
    const lines = [...frame.contentDocument.querySelectorAll('p[id]')].filter((p) => {
      const { top, bottom } = p.getBoundingClientRect()
      return top >= 0 && bottom <= frame.clientHeight
    })
    return { page: (window as any).__folioReader.useReader.getState().relocation?.pageLeft, lines: lines.map((p) => Number(p.id.slice(1))) }
  })

test('a page of text longer than the window, in a book of fixed pages, is read by turning the page', async () => {
  const { app, library } = await launchApp()
  try {
    await library.evaluate((path) => window.folio.importFiles([path]), await book())
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books[0]?.metadataReady)).toBe(true)
    const reader = await openReader(app, library, 'Afterword')
    await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().relocation)
    const turn = async (key: string): Promise<{ page: number; lines: number[] }> => {
      await reader.keyboard.press(key)
      await reader.waitForTimeout(400)
      return shown(reader)
    }
    // on through the text, every line of it, to the page after it
    const read = new Set<number>()
    let at = await turn('ArrowRight')
    expect(at).toMatchObject({ page: 2 })
    expect(at.lines[0]).toBe(0)
    for (let turns = 0; at.page === 2 && turns < 20; turns++) {
      at.lines.forEach((line) => read.add(line))
      at = await turn('ArrowRight')
    }
    expect([...read].sort((a, b) => a - b)).toEqual(Array.from({ length: LINES }, (_, i) => i))
    expect(at.page).toBe(3)
    // back to its end, and to its start before the page that comes before it
    at = await turn('ArrowLeft')
    expect(at.page).toBe(2)
    expect(at.lines).toContain(LINES - 1)
    let first = at
    for (let turns = 0; at.page === 2 && turns < 20; turns++) {
      first = at
      at = await turn('ArrowLeft')
    }
    expect(first.lines[0]).toBe(0)
    expect(at.page).toBe(1)
    // a place in it, as one found by a search is, with the part of the page it is in
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goTo('epubcfi(/6/4!/4/96[l47]/1:0)'))
    await expect.poll(async () => (await shown(reader)).page).toBe(2)
    expect((await shown(reader)).lines).toContain(47)
    // over one that can't be scrolled, and back
    at = await turn('ArrowRight')
    for (let turns = 0; at.page < 5 && turns < 20; turns++) at = await turn('ArrowRight')
    expect(at.page).toBe(5)
    for (let turns = 0; at.page > 3 && turns < 20; turns++) at = await turn('ArrowLeft')
    expect(at.page).toBe(3)
    // as the book's last page: it can be turned until all of it was shown
    await reader.keyboard.press('End')
    await expect.poll(async () => (await shown(reader)).page).toBe(5)
    const atEnd = (): Promise<boolean> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.atEnd)
    expect(await atEnd()).toBe(false)
    for (let turns = 0; !(await atEnd()) && turns < 20; turns++) await turn('ArrowRight')
    expect((await shown(reader)).lines).toContain(LINES - 1)
  } finally {
    await app.close()
  }
})
