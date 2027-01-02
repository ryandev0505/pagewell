import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  completeUtf8,
  decodeText,
  escapeXml,
  isChapterHeading,
  parseTxt,
  plainText,
  splitChapters,
  txtMetadata,
  txtToEpub,
  unwrapLines,
  wrapWidth
} from '../src/renderer/src/lib/txt'
import { workSince } from './work'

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

  it('reads UTF-8 with a few bytes missing as UTF-8, those characters replaced', () => {
    const text = SAMPLE_HANT.repeat(20)
    const bytes = new TextEncoder().encode(text)
    const [lost, stray] = [5, 700].map((n) => new TextEncoder().encode(text.slice(0, n)).length)
    // the last two bytes of 開 lost, and further on a byte that is none of UTF-8's
    const damaged = new Uint8Array([...bytes.subarray(0, lost - 2), ...bytes.subarray(lost, stray), 0xff, ...bytes.subarray(stray)])
    expect(decodeText(damaged)).toEqual({ text: `${text.slice(0, 4)}\ufffd${text.slice(5, 700)}\ufffd${text.slice(700)}`, encoding: 'utf-8' })
    // ...cut in the middle of a character too, as the first 64 KB of a file are
    for (const cut of [1, 2]) {
      const start = decodeText(damaged.subarray(0, damaged.length - 1 - cut))
      expect(start.encoding).toBe('utf-8')
      expect(start.text.endsWith('遠方的天空'), start.text.slice(-5)).toBe(true)
    }
  })

  it('recognises UTF-16 without a mark, of either order, cut anywhere', () => {
    const utf16 = (text: string, little: boolean): Uint8Array => {
      const out = new Uint8Array(text.length * 2)
      const view = new DataView(out.buffer)
      for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), little)
      return out
    }
    const texts = [
      SAMPLE_HANT,
      SAMPLE_HANS,
      // no line break, no space: not one byte of it is a NUL
      '他說這是我們的時候了，大家都在等著看他要做什麼。',
      'It was the best of times, it was the worst of times.\r\n',
      'それは私の本です。昨日、友達から借りました。\n'
    ]
    for (const text of texts) {
      for (const [little, encoding] of [[true, 'utf-16le'], [false, 'utf-16be']] as const) {
        const bytes = utf16(text, little)
        expect(decodeText(bytes)).toEqual({ text, encoding })
        expect(decodeText(bytes.subarray(0, bytes.length - 1)).text.slice(0, -1), 'cut in a character').toBe(text.slice(0, -1))
      }
    }
  })

  it('tells the older encodings apart as before, whatever a few of their bytes look like', () => {
    const japanese = 'それは私の本です。昨日、友達から借りました。第一章を読んでいます。\n'
    const samples: [string, string][] = [
      [SAMPLE_HANT, 'big5'],
      [SAMPLE_HANS, 'gbk'],
      [japanese, 'shift_jis'],
      // letters whose bytes in GBK make characters of UTF-8 (the two of 联通 are the known case)
      ['联通的电话，他说是我们的。', 'gbk']
    ]
    for (const [text, encoding] of samples) {
      const bytes = encode(text.repeat(10), encoding)
      expect(decodeText(bytes), encoding).toEqual({ text: text.repeat(10), encoding })
      expect(decodeText(bytes.subarray(0, bytes.length - 2)).encoding, `${encoding}, cut`).toBe(encoding)
    }
    // English with an accent or two in Windows-1252
    const cafe = new Uint8Array([...'The caf'].map((c) => c.charCodeAt(0)).concat(0xe9, ...[...' was closed for the winter.'].map((c) => c.charCodeAt(0))))
    expect(decodeText(cafe)).toEqual({ text: 'The café was closed for the winter.', encoding: 'windows-1252' })
  })
})

describe('chapter detection', () => {
  it('recognises common heading styles', () => {
    const headings = ['第一章', '第十二章 風起', '第3回：大鬧天宮', '第一百零八章', '楔子', '序章 黎明', 'Chapter 1', 'CHAPTER XII. The End', '番外 一']
    for (const h of headings) expect(isChapterHeading(h), h).toBe(true)
    const prose = ['他說第一章很好看，可是後來就不行了，真的不行了，完全不行了啦啦啦啦啦啦啦啦啦啦啦啦啦', '今天天氣很好', 'chapterhouse', '']
    for (const s of prose) expect(isChapterHeading(s), s).toBe(false)
  })

  it('reads a circle in a number as its zero: 第一○○回', () => {
    // (as text-headings.ts does in other books; a place saved before in a TXT book follows its
    // words, see txt-places.test.ts)
    const chapters = splitChapters('第九十八回 甲\n內容一\n第九十九回 乙\n內容二\n第一○○回 丙\n內容三', { bookTitle: '書', partLabel })
    expect(chapters.map((c) => c.title)).toEqual(['第九十八回 甲', '第九十九回 乙', '第一○○回 丙'])
  })

  it('splits by headings and keeps a preface', () => {
    const chapters = splitChapters('作者的話\n\n第一章 甲\n內容一\n內容二\n第二章 乙\n內容三', { bookTitle: '書', partLabel })
    expect(chapters.map((c) => c.title)).toEqual(['書', '第一章 甲', '第二章 乙'])
    expect(chapters[1].paragraphs).toEqual(['內容一', '內容二'])
  })

  it('cuts a line as long as a book into paragraphs, at the ends of sentences', () => {
    // a file with no line breaks at all: one line of 120,000 characters
    const sentence = '他說這是我們的時候了，大家都在等著看他要做什麼。'
    const text = sentence.repeat(5000)
    const chapters = splitChapters(text, { bookTitle: '書', partLabel })
    const paragraphs = chapters.flatMap((c) => c.paragraphs)
    expect(paragraphs.join('')).toBe(text)
    expect(Math.max(...paragraphs.map((p) => p.length))).toBeLessThanOrEqual(20_000)
    expect(paragraphs.every((p) => p.endsWith('。'))).toBe(true)
    expect(chapters.length).toBeGreaterThan(3)
  })

  it('opens at the first chapter when all that stands before it is 書名： and 作者：', () => {
    const chapters = splitChapters('書名：老子道德經\n作者：老子\n\n第一章\n道可道\n第二章\n天下皆知', { bookTitle: '老子道德經', partLabel })
    expect(chapters.map((c) => c.title)).toEqual(['第一章', '第二章'])
    // with anything else before the first chapter, the lines stay where they are
    const kept = splitChapters('書名：老子道德經\n作者：老子\n內容簡介：五千言。\n第一章\n道可道\n第二章\n天下皆知', { bookTitle: '老子道德經', partLabel })
    expect(kept.map((c) => c.title)).toEqual(['老子道德經', '第一章', '第二章'])
    expect(kept[0].paragraphs).toEqual(['書名：老子道德經', '作者：老子', '內容簡介：五千言。'])
  })

  it('falls back to fixed-size parts without headings', () => {
    const text = Array.from({ length: 50 }, (_, i) => `這是第 ${i} 段，` + '字'.repeat(300)).join('\n')
    const chapters = splitChapters(text, { bookTitle: '書', partLabel, maxPartChars: 3000 })
    expect(chapters.length).toBeGreaterThan(3)
    expect(chapters[0].title).toBe('第 1 部分')
    expect(chapters.flatMap((c) => c.paragraphs)).toHaveLength(50)
  })
})

/** A novel of these chapters, each a few hundred characters of text long. */
function novel(headings: string[], also: Record<number, string[]> = {}): string {
  const paragraphs = Array.from({ length: 12 }, (_, i) => `夜色沉沉，青石鎮外的官道上只剩下一盞搖搖晃晃的燈籠，他數了${'一二三四五六七八九十'[i % 10]}遍，還是沒有人來。`)
  return headings.map((h, i) => [h, ...paragraphs.slice(0, 6), ...(also[i] ?? []), ...paragraphs.slice(6)].join('\n')).join('\n')
}
const titlesOf = (text: string): string[] => splitChapters(text, { bookTitle: '書', partLabel }).map((c) => c.title)

describe('the chapters of web novels', () => {
  it('finds titles run into their number, in brackets, or after 正文', () => {
    for (const headings of [
      ['第一章雪夜歸人', '第二章斷劍', '第三章「燈市」——求月票！', '第四章你是誰？', '第五章（上）', '第五章（下）'],
      ['第1章雪夜歸人', '第2章斷劍', '第4章驛站', '第5章故人來'],
      ['第一章已死之人', '第二章明日之星', '第三章送上門來', '第四章今晚的月色', '第五章開始'],
      ['【第一章】雪夜歸人', '【第二章】斷劍', '【第三章】'],
      ['[第001章]雪夜归人', '[第002章]断剑'],
      ['正文 第一章 雪夜歸人', '正文 第二章 斷劍', '正文第三章驛站', '正文第四章故人來'],
      ['第1章雪夜歸人（1）', '第1章雪夜歸人（2）', '第2章斷劍（1）', '第2章斷劍（2）'],
      ['第一章總則', '第一節通則', '第二節附則', '第二章罰則', '第一節通則', '第二節附則'],
      ['第一百九十九章雪夜歸人', '第二○○章斷劍', '第二○一章 驛站'],
      ['楔子', '第一章雪夜歸人', '第二章斷劍', '番外一 阿福的一天', '番外：很久以後', '番外結婚', '番外明月夜', '後記']
    ]) {
      expect(titlesOf(novel(headings))).toEqual(headings)
    }
  })

  it('takes no sentence for a title', () => {
    const headings = ['第一章 雪夜歸人', '第二章 斷劍', '第三章 驛站', '第四章 故人來']
    const sentences = [
      '第一章講的是雪夜，大家還記得嗎',
      '第一章裡的那個人又來了',
      '第二章、第三章都寫完了。',
      '第四章會晚一點更新，抱歉。',
      '第三回合開始了！',
      '第三章的劍，原來在他手裡。',
      '番外寫完了，謝謝大家一路陪伴，我們下一本書見。',
      '番外明天更新',
      '第三章裡那個人是誰？',
      '第四章晚點來，見諒！',
      '第一卷 完',
      '第三章 完',
      '（第三章完）',
      '正文到此結束'
    ]
    for (const [at, sentence] of sentences.entries()) {
      expect(titlesOf(novel(headings, { 2: [sentence] })), `${at}: ${sentence}`).toEqual(headings)
    }
    // ...nor where the titles are run into their numbers
    const runIn = ['第一章雪夜歸人', '第二章斷劍', '第三章驛站', '第四章故人來']
    for (const sentence of sentences) expect(titlesOf(novel(runIn, { 2: [sentence] })), sentence).toEqual(runIn)
  })

  it('finds chapters that are only numbered by their run through the book', () => {
    for (const headings of [
      ['一、雪夜歸人', '二、斷劍', '三、驛站', '四、故人來'],
      ['01', '02', '03', '04', '05'],
      ['1. 雪夜歸人', '2. 斷劍', '3. 1988年的夏天', '4. 故人來'],
      ['1、雪夜歸人', '2、斷劍', '3、我來了，你呢？'],
      ['001 雪夜歸人', '002 斷劍', '003 驛站'],
      ['（一）', '（二）', '（三）'],
      ['一', '二', '三', '四'],
      ['１．雪夜歸人', '２．斷劍', '３．驛站'],
      // one number missing, and what has none
      ['楔子', '1. 雪夜歸人', '2. 斷劍', '4. 故人來', '5. 燈市', '後記'],
      // the second half of a book
      ['51. 雪夜歸人', '52. 斷劍', '53. 驛站', '54. 故人來'],
      // numbered anew in each volume
      ['第一卷 青石鎮', '1. 雪夜歸人', '2. 斷劍', '3. 驛站', '第二卷 長安', '1. 燈市', '2. 北行']
    ]) {
      expect(titlesOf(novel(headings))).toEqual(headings)
    }
  })

  it('takes what an author tells the readers for none, in a book whose chapters are only numbered too', () => {
    const notes = { 3: ['第四章送上，求月票！', '第五章晚點更新'], 5: ['第一節車廂裡沒有人', '第二節車廂也是'], 6: ['第一回見到他是在冬天', 'Chapter 11 of the regulations says so'] }
    for (const form of [(n: number) => `${n}、${n}號`, (n: number) => `00${n} 斷劍`, (n: number) => `${'一二三四五六七八九'[n - 1]}、斷劍`, (n: number) => `第${n}章斷劍`, (n: number) => `第${n}章 斷劍`]) {
      const headings = Array.from({ length: 9 }, (_, i) => form(i + 1))
      const found = titlesOf(novel(headings, notes))
      expect(found.filter((title) => !title.startsWith('Chapter 11')), headings[0]).toEqual(headings)
    }
  })

  it('counts chapters anew in each volume, one of them missing or its title like what an author says', () => {
    const chapters = (titles: Record<number, string> = {}, missing = 0): string[] =>
      ['雪夜歸人', '斷劍', '驛站', '故人來', '燈市', '北行'].flatMap((name, i) => (i + 1 === missing ? [] : [`第${'一二三四五六'[i]}章${titles[i + 1] ?? name}`]))
    const volume = (n: number, list: string[]): string[] => [`第${'一二三'[n - 1]}卷 ${n}`, ...list]
    for (const [second, last] of [
      [chapters({}, 2), chapters()],
      [chapters({ 2: '明天會更好' }), chapters({ 6: '結束了' })],
      [chapters({ 1: '送上門來', 2: '寫完的信' }, 3), chapters({}, 2)]
    ]) {
      const headings = [...volume(1, chapters()), ...volume(2, second), ...volume(3, last)]
      expect(titlesOf(novel(headings))).toEqual(headings)
    }
    // without the volumes' titles, and at the top of the book
    const headings = [...chapters({}, 2), ...chapters({ 6: '結束了' })]
    expect(titlesOf(novel(headings))).toEqual(headings)
    // ...and what an author does say, of a chapter that comes or has been, is still none
    const notes = { 1: ['第三章明天會有'], 2: ['第三章寫完了', '第四章晚點更新'], 5: ['第六章結束了，明天開始新的一卷'] }
    expect(titlesOf(novel(chapters(), notes))).toEqual(chapters())
  })

  it('takes a volume’s title run on only right over a chapter’s, and 番外 only with a text of its own', () => {
    const headings = ['第一卷青石鎮', '第一章雪夜歸人', '第二章斷劍', '第二卷長安', '第三章驛站', '第四章故人來', '番外結婚']
    const [text] = [novel(headings.filter((h) => !h.includes('卷'))).replace('第一章', '第一卷青石鎮\n第一章').replace('第三章', '第二卷長安\n\n第三章')]
    expect(titlesOf(text)).toEqual(headings)
    const told = text.replace(/\n(第二章斷劍)/, '\n第一部電影上映時他才六歲\n番外不收費\n$1').replace(/\n(第四章故人來)/, '\n第二部戲裡沒有他\n第三卷明天開始！\n$1')
    expect(titlesOf(told)).toEqual(headings)
  })

  it('takes no list, date or number in the text for a chapter', () => {
    const chapters = ['第一章 雪夜歸人', '第二章 斷劍', '第三章 驛站', '第四章 故人來']
    const list = ['1. 米', '2. 鹽', '3. 燈油']
    // sections inside chapters
    expect(titlesOf(novel(chapters, { 0: ['一、'], 1: ['二、'], 2: ['三、'], 3: ['四、'] }))).toEqual(chapters)
    // a list in a chapter that is numbered as well
    const numbered = ['1. 雪夜歸人', '2. 斷劍', '3. 驛站', '4. 故人來', '5. 燈市']
    expect(titlesOf(novel(numbered, { 1: list, 3: list }))).toEqual(numbered)
    // the contents before the chapters
    expect(titlesOf(`${numbered.join('\n')}\n${novel(numbered)}`).slice(-5)).toEqual(numbered)
    for (const [lines] of [
      [list],
      [['一、二、三！', '「一、二、三！」', '一、二、三，走！']],
      [['1月3日', '2月4日', '3月5日']],
      [['2027.1.1 晴', '2027.1.2 雨', '2027.1.3 晴']],
      [['1.5 公里', '2.5 公里', '3.5 公里']]
    ]) {
      const text = novel(['他走進屋裡。', '他坐了下來。', '他睡著了。', '他醒了。'], { 0: [lines[0]], 1: [lines[1]], 2: [lines[2]] })
      if (lines !== list) expect(titlesOf(text).every((t) => /^第 \d+ 部分$/.test(t)), lines[0]).toBe(true)
      const together = novel(['他走進屋裡。', '他坐了下來。', '他睡著了。', '他醒了。'], { 1: lines })
      expect(titlesOf(together).every((t) => /^第 \d+ 部分$/.test(t)), lines[0]).toBe(true)
    }
    // sections of one piece among others: their run is over long before the book is
    const piece = novel(['1. 緣起', '2. 經過', '3. 結語'])
    expect(titlesOf(`${piece}\n${novel(Array.from({ length: 8 }, () => '他走進屋裡。'))}`).every((t) => /^第 \d+ 部分$/.test(t))).toBe(true)
  })

  it('keeps a heading that another follows directly, the first one too', () => {
    const [volumes, chapters] = [['第一卷 青石鎮', '第二卷 長安'], ['第一章雪夜歸人', '第二章斷劍']]
    const text = volumes.map((volume) => `${volume}\n${novel(chapters)}`).join('\n')
    expect(titlesOf(text)).toEqual([volumes[0], ...chapters, volumes[1], ...chapters])
    expect(titlesOf(`《青禾行》\n作者：雪落無聲\n${text}`)).toEqual([volumes[0], ...chapters, volumes[1], ...chapters])
  })

  it('takes a title that is said again under itself once, and keeps both lines', () => {
    for (const headings of [['第一章 雪夜歸人', '第二章 斷劍', '第三章 驛站'], ['第一章雪夜歸人', '第二章斷劍', '第三章驛站'], ['1. 雪夜歸人', '2. 斷劍', '3. 驛站']]) {
      const chapters = splitChapters(novel(headings).replace(/^([第\d].*)$/gmu, '$1\n\n$1'), { bookTitle: '書', partLabel })
      expect(chapters.map((c) => c.title)).toEqual(headings)
      expect(chapters.map((c) => c.paragraphs[0])).toEqual(headings)
    }
  })

  it('leaves a list of contents whole, for the chapters it names', () => {
    const headings = ['第一章雪夜歸人', '第二章斷劍', '第三章驛站', '第四章故人來']
    const chapters = splitChapters(`目錄\n${headings.join('\n')}\n${novel(headings)}`, { bookTitle: '書', partLabel })
    expect(chapters.map((c) => c.title)).toEqual(['書', ...headings])
    expect(chapters[0].paragraphs).toEqual(['目錄', ...headings])
  })

  it('reads a file made to be slow in time', () => {
    const lines = [
      '第' + '一'.repeat(60_000),
      '【第一章' + ' '.repeat(60_000) + '】',
      '番外' + '（'.repeat(60_000),
      '&#'.repeat(60_000),
      '&nbsp'.repeat(30_000),
      ...Array.from({ length: 60_000 }, (_, i) => `${(i % 9) + 1}. ${'　'.repeat(10)}一`),
      ...Array.from({ length: 60_000 }, (_, i) => `第${(i % 9) + 1}章一${' '.repeat(20)}：`),
      ...Array.from({ length: 60_000 }, (_, i) => `第${i}章 完`)
    ]
    const started = process.cpuUsage()
    splitChapters(plainText(lines.join('\n')), { bookTitle: '書', partLabel })
    expect(workSince(started)).toBeLessThan(3000)
  })
})

describe('what a text says at its top, and what is left in it of where it was', () => {
  const chapters = '第一章 甲\n道可道\n第二章 乙\n天下皆知'
  const titles = (head: string): string[] => splitChapters(`${head}\n${chapters}`, { bookTitle: '青禾行', partLabel }).map((c) => c.title)

  it('opens at the first chapter when its title and author are all that stands before it', () => {
    for (const head of ['《青禾行》', '《青禾行》\n作者：雪落無聲', '青禾行\n\n作者：雪落無聲\n====================', '《青禾行》作者：雪落無聲', '《青禾行》\n作者 雪落無聲', '【青禾行】\n作者：雪落無聲\n']) {
      expect(titles(head), head).toEqual(['第一章 甲', '第二章 乙'])
    }
  })

  it('is told in time from long lines made to look like one', () => {
    const lines = [`《甲》${'('.repeat(18_000)}`, `《甲》\n作者：${'('.repeat(18_000)}`, `《甲》作${' '.repeat(18_000)}x`, `a${' '.repeat(18_000)}b`]
    for (const line of lines) {
      const started = process.cpuUsage()
      expect(titles(Array.from({ length: 8 }, () => line).join('\n'))).toHaveLength(3)
      expect(workSince(started), line.slice(0, 5)).toBeLessThan(400)
    }
    // (a rule may be long)
    expect(titles(`《青禾行》\n作者：雪落無聲\n${'='.repeat(300)}`)).toEqual(['第一章 甲', '第二章 乙'])
  })

  it('keeps all else that stands before it, and the title with it', () => {
    for (const head of ['青禾行', '《青禾行》\n作者：雪落無聲\n簡介：一個工程師的故事。', '《青禾行》\n作者：雪落無聲\n獻給阿福', '夜色沉沉。\n作者：雪落無聲', '內容簡介', '他說：「走。」']) {
      const kept = splitChapters(`${head}\n${chapters}`, { bookTitle: '青禾行', partLabel })
      expect(kept.map((c) => c.title), head).toEqual(['青禾行', '第一章 甲', '第二章 乙'])
      expect(kept[0].paragraphs, head).toEqual(head.split('\n'))
    }
  })

  it('has the spaces and marks a web page wrote as &nbsp; or &hellip;, and none of a bulletin board’s colours', () => {
    expect(plainText('&nbsp;&nbsp;&nbsp;&nbsp;夜色沉沉&hellip;&hellip;&ldquo;走。&rdquo;&#160;他說&#8212;&#x4e00;&quot;&#39;')).toBe('    夜色沉沉……“走。” 他說—一"\'')
    expect(plainText('\u001b[1;33m推 \u001b[33mreader01\u001b[m\u001b[33m: 好看\u001b[m')).toBe('推 reader01: 好看')
    // what may be the text's own stays as it is
    for (const text of ['a < b && c > d', 'AT&T; R&D', '<br/>', '&lt;p&gt; &amp;nbsp;', '&#60;&#38;&#0;&#27;&#150;&#xd800;&#99999999;', '&nbsp', '&foo;', '[1;33m']) expect(plainText(text)).toBe(text)
    const book = parseTxt(new TextEncoder().encode('第一章 甲\n&nbsp;&nbsp;夜色&nbsp;沉沉\n第二章 乙\n\u001b[1m天下\u001b[m皆知'), '書', partLabel)
    expect(book.chapters.map((c) => c.paragraphs)).toEqual([['夜色 沉沉'], ['天下皆知']])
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

  it('keeps the gaps of a Chinese chapter heading, and sets a line of dashes as a rule', async () => {
    const text = '第一回 甄士隱夢幻識通靈 賈雨村風塵怀閨秀\n' + '-'.repeat(60) + '\n此開卷第一回也。\n* * * * *\n第二回 賈夫人仙逝揚州城\n詩云\n'
    const { epub } = await txtToEpub(new TextEncoder().encode(text), '紅樓夢', partLabel)
    const zip = await JSZip.loadAsync(epub)
    const ch1 = await zip.file('OEBPS/text/ch0001.xhtml')!.async('string')
    // spaces between Chinese characters are closed up on the page: ideographic ones stay
    expect(ch1).toContain('<h2>第一回　甄士隱夢幻識通靈　賈雨村風塵怀閨秀</h2>')
    expect(ch1).toContain('<title>第一回 甄士隱夢幻識通靈 賈雨村風塵怀閨秀</title>')
    expect(ch1.match(/<hr\/>/g)).toHaveLength(2)
    expect(ch1).not.toContain('---')
    expect(ch1).toContain('<p>此開卷第一回也。</p>')
    // ...and a heading too long for its line is broken at one of them, not inside a phrase
    expect(await zip.file('OEBPS/style.css')!.async('string')).toMatch(/h2\{[^}]*word-break:keep-all;[^}]*text-wrap:balance;/)
    // the contents keep the heading as the file has it
    expect(await zip.file('OEBPS/nav.xhtml')!.async('string')).toContain('>第一回 甄士隱夢幻識通靈 賈雨村風塵怀閨秀</a>')
    // a part's label is no heading of the book's: its spaces are not between Chinese characters
    const parts = await txtToEpub(new TextEncoder().encode('他說這是我們的時候了。\n'), '書', partLabel)
    expect(await (await JSZip.loadAsync(parts.epub)).file('OEBPS/text/ch0001.xhtml')!.async('string')).toContain('<h2>第 1 部分</h2>')
  })

  it('escapes XML special and control characters', () => {
    expect(escapeXml('a<b>&"c"\u0001')).toBe('a&lt;b&gt;&amp;&quot;c&quot;')
  })
})

describe("Project Gutenberg's notice and licence in a TXT book", () => {
  // as Project Gutenberg's files are made now (e2e/fixtures/hongloumeng.txt)
  const NOTICE = [
    'The Project Gutenberg eBook of 紅樓夢',
    '    ',
    // (one line: so short a file is not taken for one wrapped at a fixed width)
    'This eBook is for the use of anyone anywhere in the United States and most other parts of the world at no cost and with almost no restrictions whatsoever.',
    '',
    'Title: 紅樓夢',
    '',
    'Author: Xueqin Cao',
    '',
    'Language: Chinese',
    '',
    '',
    '*** START OF THE PROJECT GUTENBERG EBOOK 紅樓夢 ***',
    '',
    '',
    ''
  ]
  const LICENCE = [
    '',
    '',
    '*** END OF THE PROJECT GUTENBERG EBOOK 紅樓夢 ***',
    '',
    'Updated editions will replace the previous one—the old editions will',
    'be renamed.',
    '',
    'START: FULL LICENSE',
    '',
    'THE FULL PROJECT GUTENBERG LICENSE',
    ''
  ]
  const TEXT = ['第一回　甄士隱夢幻識通靈', '此開卷第一回也。', '第二回　賈夫人仙逝揚州城', '詩云：由來同一夢，休笑世人痴！']
  const file = [...NOTICE, ...TEXT, ...LICENCE].join('\r\n')

  it('keeps the notice to a chapter of its own, headed by its first line, and the licence to one at the end', () => {
    const chapters = splitChapters(file, { bookTitle: '紅樓夢', partLabel })
    expect(chapters.map((c) => [c.title, c.role])).toEqual([
      ['The Project Gutenberg eBook of 紅樓夢', 'notice'],
      ['第一回 甄士隱夢幻識通靈', undefined],
      ['第二回 賈夫人仙逝揚州城', undefined],
      ['The Project Gutenberg License', 'licence']
    ])
    // the notice ends with its last line, as Project Gutenberg's EPUBs have it
    expect(chapters[0].paragraphs).toEqual([
      'This eBook is for the use of anyone anywhere in the United States and most other parts of the world at no cost and with almost no restrictions whatsoever.',
      'Title: 紅樓夢',
      'Author: Xueqin Cao',
      'Language: Chinese',
      '*** START OF THE PROJECT GUTENBERG EBOOK 紅樓夢 ***'
    ])
    // the last chapter ends where the book does
    expect(chapters[2].paragraphs).toEqual(['詩云：由來同一夢，休笑世人痴！'])
    expect(chapters[3].paragraphs[0]).toBe('*** END OF THE PROJECT GUTENBERG EBOOK 紅樓夢 ***')
    expect(chapters[3].paragraphs).toContain('THE FULL PROJECT GUTENBERG LICENSE')
  })

  it("finds an older file's lines, and parts begin with the text", () => {
    // as the Big5 files of 2003 have them: the end of the book said twice, the small print
    // after it, and no chapter headings (管子)
    const old = [
      'The Project Gutenberg EBook of guan zi, by zhong guan',
      '',
      'Title: guan zi',
      '',
      '*** START OF THE PROJECT GUTENBERG EBOOK GUAN ZI ***',
      '',
      'Produced by Yingta Pan',
      '',
      '牧民',
      '凡有地牧民者，務在四時，守在倉廩。',
      '',
      'End of the Project Gutenberg EBook of guan zi, by zhong guan',
      '',
      '*** END OF THE PROJECT GUTENBERG EBOOK GUAN ZI ***',
      '',
      '***START**THE SMALL PRINT!**FOR PUBLIC DOMAIN EBOOKS**START***',
      'Why is this "Small Print!" statement here?',
      '*END THE SMALL PRINT! FOR PUBLIC DOMAIN EBOOKS*Ver.02/11/02*END*'
    ].join('\n')
    const chapters = splitChapters(old, { bookTitle: 'guan zi', partLabel })
    expect(chapters.map((c) => c.role)).toEqual(['notice', undefined, 'licence'])
    expect(chapters[1]).toEqual({ title: '第 1 部分', titleAdded: true, paragraphs: ['Produced by Yingta Pan', '牧民', '凡有地牧民者，務在四時，守在倉廩。'] })
    expect(chapters[2].paragraphs[0]).toBe('End of the Project Gutenberg EBook of guan zi, by zhong guan')

    // the oldest files have the small print at the top, and the text after it
    const oldest = [
      '**The Project Gutenberg Etext of Some Book**',
      '*END*THE SMALL PRINT! FOR PUBLIC DOMAIN ETEXTS*Ver.04.29.93*END*',
      '',
      '第一章',
      '他說這是我們的時候了。',
      '第二章',
      '她不想再說下去。',
      '',
      'End of Project Gutenberg Etext of Some Book'
    ].join('\n')
    expect(splitChapters(oldest, { bookTitle: '書', partLabel }).map((c) => [c.title, c.role])).toEqual([
      ['**The Project Gutenberg Etext of Some Book**', 'notice'],
      ['第一章', undefined],
      ['第二章', undefined],
      ['The Project Gutenberg License', 'licence']
    ])
  })

  it('leaves a book alone that only speaks of Project Gutenberg', () => {
    // the small print's last line, with no start of the text before it, ends no notice
    const text = ['第一章', '他說這是我們的時候了。', '第二章', '她不想再說下去。', '*END*THE SMALL PRINT! FOR PUBLIC DOMAIN ETEXTS*END*'].join('\n')
    expect(splitChapters(text, { bookTitle: '書', partLabel }).map((c) => c.role)).toEqual([undefined, undefined])
  })

  it('leaves the notice out of the contents, and opens the book past it', async () => {
    const { epub, start } = await txtToEpub(new TextEncoder().encode(file), '紅樓夢', partLabel)
    const zip = await JSZip.loadAsync(epub)
    const opf = await zip.file('OEBPS/content.opf')!.async('string')
    expect(opf.match(/<itemref /g)).toHaveLength(4)
    const nav = await zip.file('OEBPS/nav.xhtml')!.async('string')
    expect(nav.match(/<li>/g)).toHaveLength(3)
    expect(nav).not.toContain('The Project Gutenberg eBook')
    expect(nav).toContain('>The Project Gutenberg License</a>')
    const ncx = await zip.file('OEBPS/toc.ncx')!.async('string')
    expect(ncx.match(/<navPoint /g)).toHaveLength(3)
    expect(ncx).toContain('<navPoint id="np1" playOrder="1"><navLabel><text>第一回 甄士隱夢幻識通靈</text>')
    expect(start).toBe('text/ch0002.xhtml')
    expect(await zip.file('OEBPS/text/ch0001.xhtml')!.async('string')).toContain('<h2>The Project Gutenberg eBook of 紅樓夢</h2>')
    // a book without the notice opens at its beginning
    expect((await txtToEpub(new TextEncoder().encode(SAMPLE_HANT), '書', partLabel)).start).toBeUndefined()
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

  it('take a labelled author whole, however long, and leave out only the labels after a plain name', () => {
    expect(txtMetadata('書名：東方快車謀殺案\n作者：[英] 阿加莎·克里斯蒂 (Agatha Christie)\n', 'a')).toEqual({
      title: '東方快車謀殺案',
      author: '[英] 阿加莎·克里斯蒂 (Agatha Christie)'
    })
    expect(txtMetadata('作者：F. Scott Fitzgerald（史考特．費茲傑羅）\n', 'a')).toEqual({ author: 'F. Scott Fitzgerald（史考特．費茲傑羅）' })
    expect(txtMetadata('作者：猫腻　　类别：玄幻\n', 'a')).toEqual({ author: '猫腻' })
  })

  it("don't take an author's note under the first line for its author", () => {
    expect(txtMetadata('雜記\n作者 按：此文寫於一九九零年，今略作修改。\n', 'a')).toEqual({})
    expect(txtMetadata('雜記\n作者 按此文寫於一九九零年，今略作修改。\n', 'a')).toEqual({})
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

  it('come from the title and author a web novel states at its top', () => {
    const chapter = '\n\n第1章 陨落的天才\n\n“斗之力，三段！”望着测验魔石碑上面闪亮得甚至有些刺眼的五个大字，少年面无表情。\n'
    // the name alone on the first line, its author on the next
    expect(txtMetadata('斗破苍穹（测试长篇）\n作者：测试' + chapter, 'web-novel-gbk')).toEqual({ title: '斗破苍穹（测试长篇）', author: '测试' })
    expect(txtMetadata(String.fromCharCode(0xfeff) + '  斗破苍穹\r\n\r\n作者:天蚕土豆\r\n' + chapter, 'dpcq')).toEqual({ title: '斗破苍穹', author: '天蚕土豆' })
    expect(txtMetadata('斗破蒼穹\n作者 天蠶土豆\n' + chapter, 'dpcq')).toEqual({ title: '斗破蒼穹', author: '天蠶土豆' })
    // 《書名》 and 【書名】, with the author under it or beside it
    expect(txtMetadata('《凡人修仙传》\n作者：忘语\n内容简介：\n一个普通山村小子……' + chapter, 'a')).toEqual({ title: '凡人修仙传', author: '忘语' })
    expect(txtMetadata('《凡人修仙傳》全本 作者：忘語\n' + chapter, 'a')).toEqual({ title: '凡人修仙傳', author: '忘語' })
    expect(txtMetadata('【诡秘之主】\n作者：爱潜水的乌贼\n' + chapter, 'a')).toEqual({ title: '诡秘之主', author: '爱潜水的乌贼' })
    expect(txtMetadata('【詭秘之主】作者：愛潛水的烏賊\n' + chapter, 'a')).toEqual({ title: '詭秘之主', author: '愛潛水的烏賊' })
    // 書名 作者：某某 on one line; the labels after the author left out
    expect(txtMetadata('雪中悍刀行 作者：烽火戏诸侯\n' + chapter, 'a')).toEqual({ title: '雪中悍刀行', author: '烽火戏诸侯' })
    expect(txtMetadata('《将夜》\n作者：猫腻　　类别：玄幻\n' + chapter, 'a')).toEqual({ title: '将夜', author: '猫腻' })
    // 《書名》 alone on the first line states the title
    expect(txtMetadata('《紅樓夢》\n\n第一回　甄士隱夢幻識通靈\n', 'a')).toEqual({ title: '紅樓夢' })
    // a rule and a site's notice before a title in brackets are passed over
    const notice = '==============================\n本书由书友上传至本站，仅供试读\n更多精彩，请访问 www.example.com\n==============================\n'
    expect(txtMetadata(notice + '《斗破苍穹》\n作者：天蚕土豆\n' + chapter, 'a')).toEqual({ title: '斗破苍穹', author: '天蚕土豆' })
  })

  it('are not taken from a chapter heading, a sentence or a notice at the top', () => {
    // a chapter heading first: the book's name is its file's
    expect(txtMetadata('第一章 陨落的天才\n作者：天蚕土豆\n', '斗破苍穹')).toEqual({ author: '天蚕土豆' })
    expect(txtMetadata('第1章 測試章節1\n\n正文……', '測試')).toEqual({})
    // prose first
    expect(txtMetadata('那一年，他十五歲，第一次離開家。\n作者：某某\n', 'a')).toEqual({ author: '某某' })
    expect(txtMetadata('那一年，他十五歲，第一次離開家\n作者：某某\n', 'a')).toEqual({ author: '某某' })
    expect(txtMetadata('“斗之力，三段！”\n少年面无表情。', 'a')).toEqual({})
    expect(txtMetadata('《史記》載：項羽本紀。\n他讀了一夜。', 'a')).toEqual({})
    // a name alone, with no author under it, is only a line
    expect(txtMetadata('序\n很久很久以前，有一座山。', 'a')).toEqual({})
    expect(txtMetadata('斗破苍穹\n\n第1章 陨落的天才\n', 'a')).toEqual({})
    // a site's notice in 【】 is no title; a name alone after it is no title either
    expect(txtMetadata('【本书由八零电子书网整理】\n斗破苍穹\n作者：天蚕土豆\n', 'a')).toEqual({ author: '天蚕土豆' })
    expect(txtMetadata('【更多精彩小说请访问www.example.com】\n作者：天蚕土豆\n', 'a')).toEqual({ author: '天蚕土豆' })
    // a label, not a title
    expect(txtMetadata('内容简介：\n作者：天蚕土豆\n', 'a')).toEqual({ author: '天蚕土豆' })
  })

  it("are not taken from a site's notice, a label or a date on the first line", () => {
    expect(txtMetadata('更多精彩请访问\n作者：天蚕土豆\n', 'a')).toEqual({ author: '天蚕土豆' })
    expect(txtMetadata('txt小说下载尽在八零电子书\n作者：天蚕土豆\n', 'a')).toEqual({ author: '天蚕土豆' })
    expect(txtMetadata('来源：起点中文网\n作者：天蚕土豆\n', 'a')).toEqual({ author: '天蚕土豆' })
    expect(txtMetadata('更新时间：2018-05-03\n作者：天蚕土豆\n', 'a')).toEqual({ author: '天蚕土豆' })
    expect(txtMetadata('譯者：張三\n作者：李四\n', 'a')).toEqual({ author: '李四' })
    expect(txtMetadata('2018年5月3日\n作者：天蚕土豆\n', 'a')).toEqual({ author: '天蚕土豆' })
    expect(txtMetadata('二〇一八年五月\n作者：天蚕土豆\n', 'a')).toEqual({ author: '天蚕土豆' })
  })

  it('leave a book named by its file the name, when its first lines name the first work in it', () => {
    // a collection: the first story, or the first poem
    expect(txtMetadata('孔乙己\n作者：魯迅\n\n魯鎮的酒店的格局，是和別處不同的。', '吶喊')).toEqual({ author: '魯迅' })
    expect(txtMetadata('《靜夜思》\n\n床前明月光，疑是地上霜。', '唐詩三百首')).toEqual({})
    // ...but a file named after the same work, or after nothing, gives way to the text
    expect(txtMetadata('斗破苍穹（测试长篇）\n作者：测试\n', '斗破苍穹')).toEqual({ title: '斗破苍穹（测试长篇）', author: '测试' })
    expect(txtMetadata('《斗破苍穹》\n作者：天蚕土豆\n', '斗破苍穹_天蚕土豆_TXT全本')).toEqual({ title: '斗破苍穹', author: '天蚕土豆' })
    expect(txtMetadata('斗破苍穹\n作者：天蚕土豆\n', '12345')).toEqual({ title: '斗破苍穹', author: '天蚕土豆' })
  })

  it("come from a file name cleaned of a site's address and its tags", () => {
    expect(txtMetadata('', '[www.example.com]斗破苍穹')).toEqual({ title: '斗破苍穹' })
    expect(txtMetadata('', '【www.qisuu.la】斗破苍穹')).toEqual({ title: '斗破苍穹' })
    expect(txtMetadata('', '斗破苍穹全本')).toEqual({ title: '斗破苍穹' })
    expect(txtMetadata('', '斗破苍穹 TXT下载')).toEqual({ title: '斗破苍穹' })
    expect(txtMetadata('', '斗破苍穹(精校版)')).toEqual({ title: '斗破苍穹' })
    expect(txtMetadata('', '斗破蒼穹（精校版全本）完結')).toEqual({ title: '斗破蒼穹' })
    expect(txtMetadata('', '斗破苍穹（作者：天蚕土豆）')).toEqual({ title: '斗破苍穹', author: '天蚕土豆' })
    expect(txtMetadata('', '《凡人修仙传》全本 作者：忘语')).toEqual({ title: '凡人修仙传', author: '忘语' })
    expect(txtMetadata('', '斗破苍穹_天蚕土豆_TXT全本')).toEqual({ title: '斗破苍穹', author: '天蚕土豆' })
    // what is part of a title stays
    expect(txtMetadata('', '魯迅全集')).toEqual({})
    expect(txtMetadata('', '完美世界')).toEqual({})
    expect(txtMetadata('', '三體（上）')).toEqual({})
    expect(txtMetadata('', 'notes on txt')).toEqual({})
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

describe('text wrapped at a fixed width', () => {
  // 《老子》, as Project Gutenberg's Big5 file has it: every line ends after 34 characters
  const LAOZI: [string, string][] = [
    ['第一章', '道可道，非常道。名可名，非常名。無，名天地之始；有，名萬物之母。故常無，欲以觀其妙；常有，欲以觀其徼。此兩者，同出而異名，同謂之玄。玄之又玄，眾妙之門。'],
    ['第二章', '天下皆知美之為美，斯惡矣；皆知善之為善，斯不善矣。故有無相生，難易相成，長短相形，高下相傾，音聲相和，前後相隨。是以聖人處「無為」之事，行「不言」之教。萬物作焉而不辭，生而不有，為而不恃，功成而弗居。夫唯弗居，是以不去。'],
    ['第三章', '不尚賢，使民不爭；不貴難得之貨，使民不為盜；不見可欲，使民心不亂。是以「聖人」之治，虛其心，實其腹，弱其志，強其骨。常使民無知無欲。使夫智者不敢為也。為「無為」，則無不治。'],
    ['第四章', '「道」沖，而用之或不盈。淵兮，似萬物之宗；挫其銳，解其紛，和其光，同其塵；湛兮似或存。吾不知誰之子？象帝之先。'],
    ['第五章', '天地不仁，以萬物為芻狗；聖人不仁，以百姓為芻狗。天地之間，其猶橐籥乎？虛而不屈，動而愈出。多言數窮，不如守中。'],
    ['第六章', '谷神不死，是謂玄牝。玄牝之門，是謂天地根。綿綿若存，用之不勤。'],
    ['第七章', '天長地久。天地所以能長且久者，以其不自生，故能長久。是以聖人後其身而身先，外其身而身存。非以其無私邪？故能成其私。'],
    ['第八章', '上善若水。水善利萬物而不爭。處眾人之所惡，故幾於道。居善地，心善淵，與善仁，言善信，政善治，事善能，動善時。夫唯不爭，故無尤。'],
    ['第九章', '持而盈之，不如其已；揣而銳之，不可長保。金玉滿堂，莫之能守；富貴而驕，自遺其咎。功遂身退，天之道也。'],
    ['第十章', '載營魄抱一，能無離乎？專氣致柔，能如嬰兒乎？滌除玄覽，能無疵乎？愛民治國，能無為乎？天門開闔，能為雌乎？明白四達，能無知乎？生之畜之，生而不有，為而不恃，長而不宰，是謂玄德。']
  ]
  const cut = (text: string, width: number): string[] => (text.match(new RegExp(`.{1,${width}}`, 'gu')) ?? [])
  const wrapped = LAOZI.flatMap(([heading, text]) => [heading, '', ...cut(text, 34), ''])

  it('is found by its width, in columns', () => {
    expect(wrapWidth(wrapped)).toBe(68)
    // paragraphs each on a line of their own: no width
    expect(wrapWidth(LAOZI.flatMap(([heading, text]) => [heading, text]))).toBe(0)
    // verse: lines of one length, but too short to be a width text was wrapped to
    expect(wrapWidth(Array.from({ length: 40 }, () => '關關雎鳩，在河之洲。'))).toBe(0)
  })

  it('gives each paragraph back as one line', () => {
    const lines = unwrapLines(wrapped)
    expect(lines.filter(Boolean)).toEqual(LAOZI.flat())
    // the blank lines between paragraphs stay
    expect(lines.filter((l) => !l)).toHaveLength(LAOZI.length * 2)
  })

  it('joins a line of nothing but the marks that end a sentence, cut from it', () => {
    // 紅樓夢 has 亦是此書立意本旨 at the end of a line, and ． alone on the next
    for (const end of ['。', '．', '」', '！」', '。”', '……」', "'。”"]) {
      const paragraphs = LAOZI.map(([, text]) => text.slice(0, 67).replace(/.$/u, '也') + end)
      const lines = paragraphs.flatMap((p) => [...cut(`　${p}`, 34), ''])
      expect(lines.filter((l) => l === end).length, end).toBeGreaterThan(3)
      expect(unwrapLines(lines).filter(Boolean).map((l) => l.trim()), end).toEqual(paragraphs)
    }
    // a paragraph of dots, a rule, or a mark after a blank line stays by itself
    const text = [...wrapped, ...cut(LAOZI[0][1].slice(0, 68), 34), '……', ...cut(LAOZI[0][1].slice(0, 68), 34), '***', '', '」']
    expect(unwrapLines(text).slice(-6)).toEqual([LAOZI[0][1].slice(0, 68), '……', LAOZI[0][1].slice(0, 68), '***', '', '」'])
  })

  it('ends a paragraph at an indent, without a blank line', () => {
    const body = LAOZI.map(([, text]) => cut(`　　${text}`, 34)).flat()
    expect(unwrapLines(body).map((l) => l.trim())).toEqual(LAOZI.map(([, text]) => text))
  })

  it('joins English words with a space, and a word broken at a hyphen without one', () => {
    const paragraph =
      'Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, and what is the use of a book, thought Alice, without pictures or conversations? So she was considering in her own mind, as well as she could, for the hot day made her feel very sleepy and stupid, whether the pleasure of making a daisy-chain would be worth the trouble of getting up and picking the daisies.'
    const fill = (text: string, width: number): string[] => {
      const out: string[] = []
      let line = ''
      for (const word of text.split(' ')) {
        if (line && line.length + 1 + word.length > width) {
          out.push(line)
          line = word
        } else line = line ? `${line} ${word}` : word
      }
      return [...out, line]
    }
    const text = ['CHAPTER I.', 'Down the Rabbit-Hole', '', ...fill(paragraph, 70), '', ...fill(paragraph.replace('Alice was', 'She was'), 70), '', ...fill(paragraph, 70)]
    expect(wrapWidth(text)).toBeGreaterThan(60)
    const lines = unwrapLines(text).filter(Boolean)
    expect(lines).toEqual(['CHAPTER I.', 'Down the Rabbit-Hole', paragraph, paragraph.replace('Alice was', 'She was'), paragraph])
    // "a well-" at the end of a line, "known" at the start of the next
    const hyphen = ['x'.repeat(63) + ' well-', 'known ' + 'y'.repeat(64), ...Array.from({ length: 30 }, () => 'z'.repeat(70))]
    expect(unwrapLines(hyphen)[0]).toContain(' well-known ')
  })

  it('keeps a rule on a line of its own, and takes each chapter at its own width', () => {
    const rule = '-'.repeat(66)
    // the first chapter typed 33 characters to the line, the second 35
    const text = ['第一回', rule, ...cut(LAOZI[1][1] + LAOZI[2][1] + LAOZI[9][1], 33), '', '第二回', rule, ...cut(LAOZI.map(([, t]) => t).join(''), 35)]
    expect(unwrapLines(text)).toEqual(['第一回', rule, LAOZI[1][1] + LAOZI[2][1] + LAOZI[9][1], '', '第二回', rule, LAOZI.map(([, t]) => t).join('')])
  })

  it('ends a paragraph that never ends: no line, and no part of the book, grows with the file', () => {
    // every line full, no blank line, no indent, no heading: by the lines alone, one paragraph
    const endless = Array.from({ length: 60_000 }, () => '道可道非常道名可名非常名無名天地之始有名萬物之母故常無欲以觀其妙常有欲')
    const started = process.cpuUsage()
    const lines = unwrapLines(endless)
    expect(workSince(started)).toBeLessThan(3000)
    expect(lines.join('')).toBe(endless.join(''))
    expect(Math.max(...lines.map((l) => l.length))).toBeLessThanOrEqual(8000 + 34)
    // ...so the parts a book without headings is cut into stay parts
    const parts = splitChapters(endless.join('\n'), { bookTitle: '書', partLabel })
    expect(parts.length).toBeGreaterThan(100)
    expect(Math.max(...parts.map((c) => c.paragraphs.join('').length))).toBeLessThan(20_000)
  })

  it('leaves text alone whose lines are paragraphs', () => {
    const text = ['第一章 開始', '他說這是我們的時候了。', '她不想再說下去，只是看著遠方的天空，' + '字'.repeat(120), '好。']
    expect(unwrapLines(text)).toEqual(text)
  })

  it('makes one paragraph of each in a book', () => {
    const chapters = splitChapters(wrapped.join('\r\n'), { bookTitle: '老子', partLabel })
    expect(chapters.map((c) => c.title)).toEqual(LAOZI.map(([heading]) => heading))
    expect(chapters.map((c) => c.paragraphs)).toEqual(LAOZI.map(([, text]) => [text]))
  })
})
