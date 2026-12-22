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

// As Project Gutenberg's 紅樓夢 has it, in both sets of characters; and as a Simplified book does
const CHINESE = `<p>寶玉听了，忙笑道：「林妹妹來了。」眾人都笑起來，說這話說得有趣，不知是從那里學來的。</p>
<p>話說黛玉自那日棄舟登岸時，便有榮國府打發了轎子并拉行李的車輛久候了。${'這林黛玉常听得母親說過，他外祖母家与別家不同。'.repeat(3)}因此步步留心。</p>`
const SIMPLIFIED = `<p>他在网上下载了一个软件，放在电脑里面。${'这个程序用起来很方便，大家听了都说要试一试。'.repeat(8)}</p>`

interface Made {
  title: string
  language: string
  body: string
}

async function makeBook({ title, language, body }: Made = { title: 'The Log', language: 'en', body: BODY }): Promise<string> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  )
  zip.file(
    'c.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">search ${title}</dc:identifier><dc:title>${title}</dc:title><dc:language>${language}</dc:language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/><item id="n" href="n.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>`
  )
  zip.file('n.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml">One</a></li><li><a href="b.xhtml">Two</a></li></ol></nav></body></html>')
  const page = (title: string, body: string): string =>
    `<html xmlns="http://www.w3.org/1999/xhtml" lang="${language}"><head><title>${title}</title><style>.cap { font-size: 3em } .gone { display: none }</style></head><body><h2>${title}</h2>${body}</body></html>`
  zip.file('a.xhtml', page('One', '<p>Nothing to be found here.</p>'))
  zip.file('b.xhtml', page('Two', body))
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

/** The words marked in each result of a search. */
async function marks(reader: Page, typed: string): Promise<string[]> {
  return reader.evaluate(async (typed) => {
    let found: { excerpt: string; matchIndex: number; matchLength: number }[] = []
    await (window as any).__folioReader.getEngine().search(typed, (r: typeof found) => (found = r), new AbortController().signal)
    return found.map((r) => r.excerpt.slice(r.matchIndex, r.matchIndex + r.matchLength))
  }, typed)
}

test('finds Chinese in either set of characters, however the page shows it', async () => {
  const { app, library } = await launchApp()
  try {
    const files = [await makeBook({ title: '夢', language: 'zh-TW', body: CHINESE }), await makeBook({ title: '软件', language: 'zh-CN', body: SIMPLIFIED })]
    await library.evaluate((files) => window.folio.importFiles(files), files)
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(2)
    const ready = (reader: Page): Promise<unknown> => reader.waitForFunction(() => !!(window as any).__folioReader?.useReader.getState().relocation, null, { timeout: 60_000 })

    // 听 among Traditional characters: typed as either writes it, or as the book has it
    const mixed = await openReader(app, library, '夢')
    await ready(mixed)
    for (const typed of ['寶玉聽了', '宝玉听了', '寶玉听了']) expect(await marks(mixed, typed), typed).toEqual(['寶玉听了'])
    // one character alone is found as it is: not each 裡 for 里
    expect(await marks(mixed, '听')).toHaveLength(4)
    expect(await marks(mixed, '聽')).toEqual([])
    // ...and shown in Traditional throughout, what is seen is found
    await mixed.click('.zh-prompt-btn:has-text("統一為繁體")')
    await expect.poll(() => mixed.evaluate(() => (window as any).__folioReader.getEngine().converter !== null)).toBe(true)
    for (const typed of ['寶玉聽了', '宝玉听了']) expect(await marks(mixed, typed), typed).toEqual(['寶玉聽了'])
    expect(await marks(mixed, '聽')).toEqual(['聽', '聽', '聽', '聽'])
    await mixed.close()

    // a Simplified book, shown with Taiwan's words for things
    const simplified = await openReader(app, library, '软件')
    await ready(simplified)
    expect(await marks(simplified, '網上下載')).toEqual(['网上下载'])
    await simplified.click('.zh-prompt-btn.accent')
    await simplified.click('button[aria-label="閱讀設定"]')
    await simplified.click('.rp-chinese .rp-toggle:has-text("台灣用語") button')
    await expect.poll(() => marks(simplified, '軟體')).toEqual(['軟體'])
    for (const typed of ['软件', '軟件']) expect(await marks(simplified, typed), typed).toEqual(['軟體'])
    await simplified.close()
  } finally {
    await app.close()
  }
})

test('finds Chinese in a PDF in either set of characters, and marks it on the page', async () => {
  const { app, library } = await launchApp()
  try {
    const pdf = await app.evaluate(async ({ BrowserWindow }, page) => {
      const win = new BrowserWindow({ show: false, webPreferences: { javascript: false } })
      await win.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(page).toString('base64')}`)
      const pdf = await win.webContents.printToPDF({})
      win.destroy()
      return pdf.toString('base64')
    }, `<html lang="zh-CN"><head><title>网页</title></head><body><p>第一页</p><p style="break-before: page">他在网上下载了一个软件。</p></body></html>`)
    const file = join(mkdtempSync(join(tmpdir(), 'pagewell-e2e-')), 'page.pdf')
    writeFileSync(file, Buffer.from(pdf, 'base64'))
    await library.evaluate((file) => window.folio.importFiles([file]), file)
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(1)
    const title = await library.evaluate(async () => (await window.folio.getLibrary()).books[0].title)
    const reader = await openReader(app, library, title)
    await reader.click('button[aria-label="搜尋"]')
    await reader.fill('.search-panel input', '網上下載')
    await expect(reader.locator('.result-excerpt mark')).toHaveText(['网上下载'], { timeout: 30_000 })
    await reader.locator('.result-row').click()
    await expect(reader.locator('.textLayer .highlight.selected')).toHaveText('网上下载')
  } finally {
    await app.close()
  }
})
