import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { launchApp, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// The search in a book, as a reader types: with a keyboard's quotation marks, and words that have
// a tag, the end of a line or a gloss among them in the file.

const BODY = `<p class="first"><span class="cap">O</span>nce more the <i>Pequod</i> sailed, with <abbr>Mr.</abbr> Starbuck at
      the helm; “I don’t care,” said Ahab.</p>
<p>A page <span class="pagenum">[Pg 12]</span>of the log, and a <span class="gone">secret harbour</span>.</p>
<p>The Rhine sweats<br/>Oil and tar</p><p>The end of one</p><p>paragraph.</p>
<p><ruby>花<rp>(</rp><rt>ㄏㄨㄚ</rt><rp>)</rp></ruby><ruby>瓣<rp>(</rp><rt>ㄅㄢˋ</rt><rp>)</rp></ruby>落了。</p>`

async function makeBook(): Promise<string> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  )
  zip.file(
    'c.opf',
    '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">search</dc:identifier><dc:title>The Log</dc:title><dc:language>en</dc:language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/><item id="n" href="n.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>'
  )
  zip.file('n.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml">One</a></li><li><a href="b.xhtml">Two</a></li></ol></nav></body></html>')
  const page = (title: string, body: string): string =>
    `<html xmlns="http://www.w3.org/1999/xhtml" lang="en"><head><title>${title}</title><style>.cap { font-size: 3em } .gone { display: none }</style></head><body><h2>${title}</h2>${body}</body></html>`
  zip.file('a.xhtml', page('One', '<p>Nothing to be found here.</p>'))
  zip.file('b.xhtml', page('Two', BODY))
  const file = join(mkdtempSync(join(tmpdir(), 'pagewell-e2e-')), 'log.epub')
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}

test('finds what is typed, whatever stands among the words in the file, and goes to it', async () => {
  const { app, library } = await launchApp()
  try {
    await library.evaluate((file) => window.folio.importFiles([file]), await makeBook())
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(1)
    const reader: Page = await openReader(app, library, 'The Log')
    await reader.waitForFunction(() => !!(window as any).__folioReader?.useReader.getState().relocation, null, { timeout: 60_000 })
    await reader.click('button[aria-label="搜尋"]')
    /** What is typed, and the words marked in each result. */
    const marked = async (typed: string): Promise<string[]> => {
      // (the results of the words before are listed until the search for these begins)
      await reader.evaluate(() => (window as any).__folioReader.useReader.setState({ searchDone: false }))
      await reader.fill('.search-panel input', typed)
      await reader.keyboard.press('Enter')
      await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().searchDone)).toBe(true)
      return reader.locator('.result-row .result-excerpt mark').allTextContents()
    }
    for (const [typed, found] of [
      ["i don't care", 'I don’t care'],
      ['"I don', '“I don'],
      ['the pequod sailed', 'the Pequod sailed'],
      ['once more', 'Once more'],
      ['Mr. Starbuck at the helm', 'Mr. Starbuck at the helm'],
      ['sweats oil', 'sweats Oil'],
      ['花瓣落了', '花瓣落了'],
      ['ㄏㄨㄚ', 'ㄏㄨㄚ']
    ]) {
      expect(await marked(typed), typed).toEqual([found])
    }
    // what the page doesn't show is not found, nor words of two paragraphs as one
    for (const typed of ['secret harbour', 'one paragraph']) expect(await marked(typed), typed).toEqual([])

    // gone to, and marked on the page: over all its words, whatever element each is in
    expect(await marked('the pequod sailed')).toHaveLength(1)
    await reader.locator('.result-row').click()
    await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.chapterLabel)).toBe('Two')
    const words = await reader.evaluate(() => {
      const engine = (window as any).__folioReader.getEngine()
      return engine.rendition.getContents().map((c: any) => c.range(engine.searchMark)?.toString().replace(/\u00ad/g, '')).filter(Boolean)
    })
    expect(words).toEqual(['the Pequod sailed'])
    await expect(reader.locator('g.folio-search, g[ref="folio-search"]').first()).toBeAttached()
  } finally {
    await app.close()
  }
})
