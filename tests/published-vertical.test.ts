import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { horizontalMarkup, verticalMarkup } from '../src/renderer/src/reader/chinese'
import { opfReadsVertically, readsVertically } from '../src/renderer/src/reader/published-vertical'

const opf = (language: string, spine: string): string => `<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>書</dc:title><dc:language>${language}</dc:language></metadata>
<manifest/>
<spine${spine}><itemref idref="a"/></spine>
</package>`

describe('opfReadsVertically', () => {
  it('knows a Chinese or Japanese book whose pages turn right to left', () => {
    expect(opfReadsVertically(opf('zh-TW', ' page-progression-direction="rtl"'))).toBe(true)
    expect(opfReadsVertically(opf('ja', ' toc="ncx" page-progression-direction="rtl"'))).toBe(true)
    expect(opfReadsVertically(opf('zh', " page-progression-direction='rtl'"))).toBe(true)
  })

  it('leaves a horizontal Chinese book, and an Arabic one, as they are', () => {
    expect(opfReadsVertically(opf('zh-TW', ''))).toBe(false)
    expect(opfReadsVertically(opf('zh-TW', ' page-progression-direction="ltr"'))).toBe(false)
    expect(opfReadsVertically(opf('ar', ' page-progression-direction="rtl"'))).toBe(false)
    expect(opfReadsVertically(opf('he', ' page-progression-direction="rtl"'))).toBe(false)
  })
})

describe('readsVertically', () => {
  const epub = async (packageDocument: string): Promise<ArrayBuffer> => {
    const zip = new JSZip()
    zip.file('mimetype', 'application/epub+zip')
    zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OPS/package.opf"/></rootfiles></container>')
    zip.file('OPS/package.opf', packageDocument)
    return zip.generateAsync({ type: 'arraybuffer' })
  }

  it("reads the book's package document", async () => {
    expect(await readsVertically(await epub(opf('ja', ' page-progression-direction="rtl"')))).toBe(true)
    expect(await readsVertically(await epub(opf('en', '')))).toBe(false)
  })

  it('says no for a file without one', async () => {
    const zip = new JSZip()
    zip.file('mimetype', 'application/epub+zip')
    expect(await readsVertically(await zip.generateAsync({ type: 'arraybuffer' }))).toBe(false)
  })
})

describe('a chapter made in vertical lines', () => {
  const chapter = '<html><head><style>html { writing-mode: vertical-rl }</style></head><body><p>“山路”</p></body></html>'

  it('is set in horizontal lines by a rule after the book’s own, for every element', () => {
    const out = horizontalMarkup(chapter)
    expect(out.indexOf('horizontal-tb !important')).toBeGreaterThan(out.indexOf('vertical-rl'))
    expect(out).toContain('html, body, body *')
    // the space the book left before and after its vertical blocks doesn't narrow the column
    expect(out).toMatch(/:is\(div, section, article, p, h1[^)]*\) \{ margin-left: 0 !important; margin-right: 0 !important; \}/)
    // the text is the book's: only vertical lines change its quotation marks
    expect(out).toContain('“山路”')
    expect(verticalMarkup(chapter)).toContain('「山路」')
  })

  it('takes the rule before its body when it has no head', () => {
    expect(horizontalMarkup('<html><body><p>文</p></body></html>')).toMatch(/<style>[^<]+<\/style><body>/)
  })
})
