import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { importFixtures, launchApp, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

/** The page's background, as [r, g, b]. */
async function pageColor(reader: Page): Promise<number[]> {
  const css = await reader.evaluate(() => getComputedStyle(document.body).backgroundColor)
  return (css.match(/\d+/g) ?? []).slice(0, 3).map(Number)
}
const isDark = (rgb: number[]): boolean => rgb.reduce((a, b) => a + b, 0) < 3 * 96

test('an Automatic page follows Pagewell between dark and light', async () => {
  // the app's own colour scheme, not Playwright's light one; set explicitly, so the PC's
  // Windows theme doesn't matter
  const { app, library } = await launchApp(undefined, {}, { systemColors: true })
  try {
    await importFixtures(library, ['alice.epub'])
    await library.evaluate(() => window.folio.updateSettings({ appearance: 'dark', reader: { background: 'auto' } as any }))
    const reader = await openReader(app, library, 'Alice')
    await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
    await expect.poll(async () => isDark(await pageColor(reader))).toBe(true)
    // and live, without reopening the book
    await library.evaluate(() => window.folio.updateSettings({ appearance: 'light' }))
    await expect.poll(async () => isDark(await pageColor(reader))).toBe(false)
  } finally {
    await app.close()
  }
})

/** A Chinese book of one paragraph with a footnote. */
async function notedBook(): Promise<string> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  )
  zip.file(
    'c.opf',
    '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">notes</dc:identifier><dc:title>有註的書</dc:title><dc:language>zh-TW</dc:language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="n" href="n.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>'
  )
  zip.file('n.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml">一</a></li></ol></nav></body></html>')
  zip.file(
    'a.xhtml',
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="zh-TW"><head><title>一</title></head><body><p>那一年的冬天特別長<a id="r1" href="#n1" epub:type="noteref">1</a>，雪一直下到三月。</p><aside id="n1" epub:type="footnote"><p>縣志裡也這麼寫。</p></aside></body></html>'
  )
  const file = join(mkdtempSync(join(tmpdir(), 'pagewell-e2e-')), 'notes.epub')
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}

test('a note in a Chinese book is set in the font chosen for Chinese books, as its page is', async () => {
  const { app, library } = await launchApp()
  try {
    await library.evaluate((file) => window.folio.importFiles([file]), await notedBook())
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(1)
    // Chinese books in 標楷體; books in Latin letters keep their own style
    await library.evaluate(() => window.folio.updateSettings({ reader: { typeStyle: 'classic', chineseTypeStyle: 'ming', customizations: { ming: { fontFamily: 'kai' } } } as any }))
    const reader = await openReader(app, library, '有註的書')
    await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
    const page = reader.frameLocator('.reader-viewport iframe').first()
    await expect.poll(() => page.locator('p').first().evaluate((p) => getComputedStyle(p).fontFamily)).toMatch(/^DFKai-SB/)
    await page.locator('#r1').click()
    const text = reader.locator('.book-note-text')
    await expect(text).toContainText('縣志裡也這麼寫。')
    expect(await text.evaluate((el) => getComputedStyle(el).fontFamily)).toContain('DFKai-SB, KaiTi')
  } finally {
    await app.close()
  }
})
