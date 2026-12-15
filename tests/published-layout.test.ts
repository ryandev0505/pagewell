import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { horizontalMarkup, verticalMarkup } from '../src/renderer/src/reader/chinese'
import { pageSpreads, spreadOf } from '../src/renderer/src/reader/engine/fixed-pages'
import { opfLayout, publishedLayout, REFLOWABLE } from '../src/renderer/src/reader/published-layout'

const opf = (language: string, spine: string, meta = ''): string => `<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>書</dc:title><dc:language>${language}</dc:language>${meta}</metadata>
<manifest/>
<spine${spine}><itemref idref="a"/></spine>
</package>`
const RTL = ' page-progression-direction="rtl"'
const FIXED = '<meta property="rendition:layout">pre-paginated</meta>'

describe('opfLayout', () => {
  it('knows a Chinese or Japanese book set in vertical lines: its pages turn right to left', () => {
    const vertical = { vertical: true, fixed: false, rightToLeft: false }
    expect(opfLayout(opf('zh-TW', RTL))).toEqual(vertical)
    expect(opfLayout(opf('ja', ` toc="ncx"${RTL}`))).toEqual(vertical)
    expect(opfLayout(opf('zh', " page-progression-direction='rtl'"))).toEqual(vertical)
  })

  it('leaves a horizontal Chinese book as it is', () => {
    expect(opfLayout(opf('zh-TW', ''))).toEqual(REFLOWABLE)
    expect(opfLayout(opf('zh-TW', ' page-progression-direction="ltr"'))).toEqual(REFLOWABLE)
  })

  it('turns the pages of an Arabic or a Hebrew book right to left, in horizontal lines', () => {
    expect(opfLayout(opf('ar', RTL))).toEqual({ vertical: false, fixed: false, rightToLeft: true })
    expect(opfLayout(opf('he', RTL))).toEqual({ vertical: false, fixed: false, rightToLeft: true })
  })

  it('knows a book of fixed pages, and a manga, whose fixed pages turn right to left', () => {
    expect(opfLayout(opf('fr', '', FIXED))).toEqual({ vertical: false, fixed: true, rightToLeft: false })
    // not vertical text to set: its pages are pictures
    expect(opfLayout(opf('ja', RTL, FIXED))).toEqual({ vertical: false, fixed: true, rightToLeft: true })
    expect(opfLayout(opf('en', '', '<meta property="rendition:layout">reflowable</meta>'))).toEqual(REFLOWABLE)
  })

  it('turns fixed pages as the book says, or right to left when it is Japanese and does not say', () => {
    const turns = (language: string, spine: string): boolean => opfLayout(opf(language, spine, FIXED)).rightToLeft
    expect(turns('ja', '')).toBe(true)
    expect(turns('ja-JP', ' page-progression-direction="default"')).toBe(true)
    expect(turns('ja', ' page-progression-direction="ltr"')).toBe(false)
    expect(turns('zh-TW', '')).toBe(false)
    expect(turns('zh-TW', RTL)).toBe(true)
    // (text that reflows is left to right unless it says otherwise)
    expect(opfLayout(opf('ja', ''))).toEqual(REFLOWABLE)
  })

  it('knows fixed pages that are never set side by side', () => {
    expect(opfLayout(opf('en', '', `${FIXED}<meta property="rendition:spread">none</meta>`)).onePage).toBe(true)
    expect(opfLayout(opf('en', '', `${FIXED}<meta property="rendition:spread">auto</meta>`)).onePage).toBeUndefined()
  })
})

describe('publishedLayout', () => {
  const epub = async (packageDocument: string): Promise<ArrayBuffer> => {
    const zip = new JSZip()
    zip.file('mimetype', 'application/epub+zip')
    zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OPS/package.opf"/></rootfiles></container>')
    zip.file('OPS/package.opf', packageDocument)
    return zip.generateAsync({ type: 'arraybuffer' })
  }

  it("reads the book's package document", async () => {
    expect((await publishedLayout(await epub(opf('ja', RTL)))).vertical).toBe(true)
    expect(await publishedLayout(await epub(opf('en', '')))).toEqual(REFLOWABLE)
  })

  it('takes a file without one for a book that reflows', async () => {
    const zip = new JSZip()
    zip.file('mimetype', 'application/epub+zip')
    expect(await publishedLayout(await zip.generateAsync({ type: 'arraybuffer' }))).toEqual(REFLOWABLE)
  })
})

describe('a chapter made in vertical lines', () => {
  const chapter = '<html><head><style>html { writing-mode: vertical-rl }</style></head><body><p>“山路”</p></body></html>'

  it('is set in horizontal lines by a rule after the book’s own, for every element', () => {
    const out = horizontalMarkup(chapter)
    expect(out.indexOf('horizontal-tb !important')).toBeGreaterThan(out.indexOf('vertical-rl'))
    expect(out).toContain('html, body, body *')
    // the space the book left before and after its vertical blocks doesn't narrow the column
    expect(out).toContain(':is(div, section, article, p, h1, h2, h3, h4, h5, h6) { margin-left: 0 !important; margin-right: 0 !important; }')
    // the text is the book's: only vertical lines change its quotation marks
    expect(out).toContain('“山路”')
    expect(verticalMarkup(chapter)).toContain('「山路」')
  })

  it('takes the rule before its body when it has no head', () => {
    expect(horizontalMarkup('<html><body><p>文</p></body></html>')).toContain('}</style><body>')
  })
})

describe('pageSpreads', () => {
  it('pairs the pages of a book that turns left to right: a cover alone on the right, then left and right', () => {
    const sides = [undefined, 'left', 'right', 'left', 'right'] as const
    expect(pageSpreads([...sides], false, true)).toEqual([{ right: 0 }, { left: 1, right: 2 }, { left: 3, right: 4 }])
    // the same without a word from the book about sides
    expect(pageSpreads([undefined, undefined, undefined, undefined], false, true)).toEqual([{ right: 0 }, { left: 1, right: 2 }, { left: 3 }])
  })

  it('reads a spread from its right page in a book that turns right to left (a manga)', () => {
    expect(pageSpreads([undefined, 'right', 'left', 'right', 'left'], true, true)).toEqual([{ left: 0 }, { right: 1, left: 2 }, { right: 3, left: 4 }])
    // 草枕's comic sample starts on a left page: its right pages have nothing before them to face
    expect(pageSpreads(['left', 'right', 'left'], true, true)).toEqual([{ left: 0 }, { right: 1, left: 2 }])
  })

  it('leaves a page alone when the next says the same side, and sets a centred page by itself', () => {
    expect(pageSpreads(['right', 'right', 'left', 'left'], false, true)).toEqual([{ right: 0 }, { right: 1 }, { left: 2 }, { left: 3 }])
    expect(pageSpreads(['left', 'center', 'right'], false, true)).toEqual([{ left: 0 }, { center: 1 }, { right: 2 }])
  })

  it('shows one page at a time when there is no room for two', () => {
    expect(pageSpreads(['left', 'right', undefined], true, false)).toEqual([{ center: 0 }, { center: 1 }, { center: 2 }])
  })

  it('finds the spread a page is on', () => {
    const spreads = pageSpreads([undefined, 'right', 'left', 'right', 'left'], true, true)
    expect([0, 1, 2, 3, 4].map((page) => spreadOf(spreads, page))).toEqual([0, 1, 1, 2, 2])
    expect(spreadOf(spreads, 9)).toBe(-1)
  })
})
