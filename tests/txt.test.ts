import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { completeUtf8, decodeText, escapeXml, isChapterHeading, splitChapters, txtMetadata, txtToEpub } from '../src/renderer/src/lib/txt'

const partLabel = (n: number): string => `第 ${n} 部分`

/** Build legacy-encoded fixtures by brute-force lookup (TextEncoder only does UTF-8). */
function encode(text: string, encoding: string): Uint8Array {
  const decoder = new TextDecoder(encoding)
  const table = new Map<string, number[]>()
  for (let lead = 0x81; lead <= 0xfe; lead++) {
    for (let trail = 0x40; trail <= 0xfe; trail++) {
      const ch = decoder.decode(new Uint8Array([lead, trail]))
      if (ch.length === 1 && ch !== '�' && !table.has(ch)) table.set(ch, [lead, trail])
    }
  }
  const out: number[] = []
  for (const ch of text) {
    if (ch.charCodeAt(0) < 0x80) out.push(ch.charCodeAt(0))
    else {
      const bytes = table.get(ch)
      if (!bytes) throw new Error(`cannot encode ${ch} in ${encoding}`)
      out.push(...bytes)
    }
  }
  return new Uint8Array(out)
}

const SAMPLE_HANT =
  '第一章 開始\n他說這是我們的時候了，大家都在等著看他要做什麼。\n第二章 結束\n她不想再說下去，只是看著遠方的天空。\n'
const SAMPLE_HANS =
  '第一章 开始\n他说这是我们的时候了，大家都在等着看他要做什么。\n第二章 结束\n她不想再说下去，只是看着远方的天空。\n'

describe('decodeText', () => {
  it('decodes UTF-8 with and without BOM', () => {
    const bytes = new TextEncoder().encode('哈囉 world')
    expect(decodeText(bytes)).toEqual({ text: '哈囉 world', encoding: 'utf-8' })
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...bytes])
    expect(decodeText(withBom).text).toBe('哈囉 world')
  })

  it('decodes UTF-16LE with BOM', () => {
    const text = '中文 abc'
    const buf = new Uint8Array(2 + text.length * 2)
    buf[0] = 0xff
    buf[1] = 0xfe
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i)
      buf[2 + i * 2] = c & 0xff
      buf[3 + i * 2] = c >> 8
    }
    expect(decodeText(buf)).toEqual({ text, encoding: 'utf-16le' })
  })

  it('detects Big5 (Traditional Chinese)', () => {
    const result = decodeText(encode(SAMPLE_HANT, 'big5'))
    expect(result.encoding).toBe('big5')
    expect(result.text).toBe(SAMPLE_HANT)
  })

  it('detects GBK (Simplified Chinese)', () => {
    const result = decodeText(encode(SAMPLE_HANS, 'gbk'))
    expect(result.encoding).toBe('gbk')
    expect(result.text).toBe(SAMPLE_HANS)
  })
})

describe('chapter detection', () => {
  it('recognises common heading styles', () => {
    const headings = ['第一章', '第十二章 風起', '第3回：大鬧天宮', '第一百零八章', '楔子', '序章 黎明', 'Chapter 1', 'CHAPTER XII. The End', '番外 一']
    for (const h of headings) expect(isChapterHeading(h), h).toBe(true)
    const prose = ['他說第一章很好看，可是後來就不行了，真的不行了，完全不行了啦啦啦啦啦啦啦啦啦啦啦啦啦', '今天天氣很好', 'chapterhouse', '']
    for (const s of prose) expect(isChapterHeading(s), s).toBe(false)
  })

  it('splits by headings and keeps a preface', () => {
    const chapters = splitChapters('作者的話\n\n第一章 甲\n內容一\n內容二\n第二章 乙\n內容三', { bookTitle: '書', partLabel })
    expect(chapters.map((c) => c.title)).toEqual(['書', '第一章 甲', '第二章 乙'])
    expect(chapters[1].paragraphs).toEqual(['內容一', '內容二'])
  })

  it('falls back to fixed-size parts without headings', () => {
    const text = Array.from({ length: 50 }, (_, i) => `這是第 ${i} 段，` + '字'.repeat(300)).join('\n')
    const chapters = splitChapters(text, { bookTitle: '書', partLabel, maxPartChars: 3000 })
    expect(chapters.length).toBeGreaterThan(3)
    expect(chapters[0].title).toBe('第 1 部分')
    expect(chapters.flatMap((c) => c.paragraphs)).toHaveLength(50)
  })
})

describe('txtToEpub', () => {
  it('produces a valid EPUB container', async () => {
    const { epub, book } = await txtToEpub(new TextEncoder().encode(SAMPLE_HANT + '<b>&</b>'), '測試 & 書', partLabel)
    expect(book.cjk).toBe(true)
    const zip = await JSZip.loadAsync(epub)
    const names = Object.keys(zip.files)
    expect(names[0]).toBe('mimetype')
    expect(await zip.file('mimetype')!.async('string')).toBe('application/epub+zip')
    const opf = await zip.file('OEBPS/content.opf')!.async('string')
    expect(opf).toContain('<dc:title>測試 &amp; 書</dc:title>')
    expect(opf.match(/<itemref /g)).toHaveLength(2)
    const ch2 = await zip.file('OEBPS/text/ch0002.xhtml')!.async('string')
    expect(ch2).toContain('&lt;b&gt;&amp;&lt;/b&gt;')
  })

  it('escapes XML special and control characters', () => {
    expect(escapeXml('a<b>&"c"\u0001')).toBe('a&lt;b&gt;&amp;&quot;c&quot;')
  })
})

describe("a TXT book's title and author", () => {
  it("come from Project Gutenberg's header", () => {
    const text = 'The Project Gutenberg eBook of 紅樓夢\r\n\r\nTitle: 紅樓夢\r\n\r\nAuthor: Xueqin Cao\r\n\r\n*** START ***'
    expect(txtMetadata(text, 'hongloumeng')).toEqual({ title: '紅樓夢', author: 'Xueqin Cao' })
  })

  it('come from 書名 and 作者 lines at the top', () => {
    expect(txtMetadata('書名：三體\n作者：劉慈欣\n\n第一章 科學邊界\n', 'santi')).toEqual({ title: '三體', author: '劉慈欣' })
    expect(txtMetadata('作  者：魯迅\n正文', '吶喊')).toEqual({ author: '魯迅' })
  })

  it("come from a Chinese file name's usual forms", () => {
    expect(txtMetadata('', '《三體》作者：劉慈欣')).toEqual({ title: '三體', author: '劉慈欣' })
    expect(txtMetadata('', '【三體】劉慈欣')).toEqual({ title: '三體', author: '劉慈欣' })
    expect(txtMetadata('', '三體 作者：劉慈欣')).toEqual({ title: '三體', author: '劉慈欣' })
    expect(txtMetadata('', '三體_劉慈欣')).toEqual({ title: '三體', author: '劉慈欣' })
    expect(txtMetadata('', '三體-劉慈欣')).toEqual({ title: '三體', author: '劉慈欣' })
    expect(txtMetadata('', '《紅樓夢》')).toEqual({ title: '紅樓夢' })
  })

  it('leave an ordinary file name alone', () => {
    expect(txtMetadata('Once upon a time', 'pride-and-prejudice')).toEqual({})
    expect(txtMetadata('從前從前', '我的日記')).toEqual({})
  })
})

describe('the start of a UTF-8 file', () => {
  it('decodes as UTF-8 even when it ends inside a character', () => {
    const bytes = new TextEncoder().encode('Title: 紅樓夢\nAuthor: Xueqin Cao\n紅樓夢')
    // cut inside the last 夢 (three bytes)
    const cut = bytes.subarray(0, bytes.length - 1)
    const { text, encoding } = decodeText(cut)
    expect(encoding).toBe('utf-8')
    expect(text).toBe('Title: 紅樓夢\nAuthor: Xueqin Cao\n紅樓')
    expect(completeUtf8(cut).length).toBe(bytes.length - 3)
    expect(completeUtf8(bytes).length).toBe(bytes.length)
  })
})
