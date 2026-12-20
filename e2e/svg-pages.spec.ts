import { expect, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { launchApp, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// A page of a book of fixed pages may be an SVG document of its own (EPUB 3 allows it in the
// spine, its viewBox the page's size). epub.js read such a file as text, not as a document,
// and the page was never shown: the window stayed blank there.

/** Three fixed pages, the second an SVG document of 600 by 800, drawn green with a white disc. */
async function book(): Promise<string> {
  const VP = '<meta name="viewport" content="width=600, height=800"/>'
  const page = (n: number): string =>
    `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${n}</title>${VP}<style>body { margin: 0 } p { font-size: 48px }</style></head><body><p>Page ${n}</p></body></html>`
  const svg =
    '<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n' +
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" width="100%" height="100%" viewBox="0 0 600 800" onload="document.documentElement.setAttribute(\'data-ran\', \'svg onload\')">' +
    '<rect id="ground" width="600" height="800" fill="#2a7"/><circle cx="300" cy="400" r="200" fill="#fff"/>' +
    // what a book's page may carry that must never run, as on any other page
    '<script>document.documentElement.setAttribute("data-ran", "script"); parent.__ranInBook = true</script>' +
    '<g onload="document.documentElement.setAttribute(\'data-ran\', \'onload\')"/>' +
    '<foreignObject width="10" height="10"><img xmlns="http://www.w3.org/1999/xhtml" src="nothing.png" onerror="document.documentElement.setAttribute(\'data-ran\', \'onerror\')"/></foreignObject></svg>'
  const files: [string, string, string][] = [
    ['p1', 'p1.xhtml', page(1)],
    ['p2', 'p2.svg', svg],
    ['p3', 'p3.xhtml', page(3)]
  ]
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="O/p.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  for (const [, href, body] of files) zip.file(`O/${href}`, body)
  zip.file('O/nav.xhtml', '<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>n</title></head><body><nav epub:type="toc"><ol><li><a href="p1.xhtml">Start</a></li></ol></nav></body></html>')
  zip.file(
    'O/p.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i" prefix="rendition: http://www.idpf.org/vocab/rendition/#"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">svg-pages</dc:identifier><dc:title>SVG Pages</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-20T00:00:00Z</meta><meta property="rendition:layout">pre-paginated</meta><meta property="rendition:spread">none</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${files.map(([id, href]) => `<item id="${id}" href="${href}" media-type="${href.endsWith('.svg') ? 'image/svg+xml' : 'application/xhtml+xml'}"/>`).join('')}</manifest><spine>${files.map(([id]) => `<itemref idref="${id}"/>`).join('')}</spine></package>`
  )
  const path = join(mkdtempSync(join(tmpdir(), 'pagewell-svg-')), 'svg-pages.epub')
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer', mimeType: 'application/epub+zip' }))
  return path
}

test('a fixed page that is an SVG document is shown, whole and in its proportions', async () => {
  const { app, library } = await launchApp()
  try {
    await library.evaluate((path) => window.folio.importFiles([path]), await book())
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books[0]?.metadataReady)).toBe(true)
    const reader = await openReader(app, library, 'SVG Pages')
    await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
    const shown = (): Promise<{ page: number; width: number; height: number; inside: boolean } | null> =>
      reader.evaluate(() => {
        const frame = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')
        const ground = frame?.contentDocument?.getElementById('ground')
        if (!frame || !ground) return null
        const f = frame.getBoundingClientRect()
        const g = ground.getBoundingClientRect()
        const stage = document.querySelector('.reader-viewport')!.getBoundingClientRect()
        const [top, bottom] = [f.top + g.top, f.top + g.bottom]
        return {
          page: (window as any).__folioReader.useReader.getState().relocation?.pageLeft,
          width: g.width,
          height: g.height,
          inside: top >= stage.top - 1 && bottom <= stage.bottom + 1
        }
      })
    await reader.keyboard.press('ArrowRight')
    await expect.poll(shown, { timeout: 20_000 }).not.toBeNull()
    const page = (await shown())!
    expect(page.page).toBe(2)
    // scaled to the window as the other pages are, in the proportions of its viewBox
    expect(page.width / page.height).toBeCloseTo(600 / 800, 2)
    expect(page.inside).toBe(true)
    // in a frame that runs nothing, as the other pages are (epub.js's sandbox, without scripts; the
    // window's script-src, which a page written into its frame keeps): its script and handlers did not run
    await reader.waitForTimeout(500)
    expect(
      await reader.evaluate(() => {
        const frame = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')!
        return { sandbox: frame.getAttribute('sandbox'), ran: frame.contentDocument!.documentElement.getAttribute('data-ran'), parent: (window as any).__ranInBook ?? null }
      })
    ).toEqual({ sandbox: 'allow-same-origin', ran: null, parent: null })
    // and the page after it turns to as the others do
    await reader.keyboard.press('ArrowRight')
    await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation?.pageLeft)).toBe(3)
  } finally {
    await app.close()
  }
})
