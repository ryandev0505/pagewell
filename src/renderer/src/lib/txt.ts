import JSZip from 'jszip'
import { chapterHeadings, isChapterHeading, NUMERALS } from './chapter-headings'

export { isChapterHeading }

// ---------------------------------------------------------------------------
// Encoding detection

const COMMON_HANT = '的一是不了在人有我他這個們中來上大為和國地到以說時要就出會可也你對生能而子那得於著下自之年過發後作裡用道行所然家種事成方多經麼去法學如都同現當沒動面起看定天分還進好小部其些主樣理心她本前開但因只從想實'
const COMMON_HANS = '的一是不了在人有我他这个们中来上大为和国地到以说时要就出会可也你对生能而子那得于着下自之年过发后作里用道行所然家种事成方多经么去法学如都同现当没动面起看定天分还进好小部其些主样理心她本前开但因只从想实'
const COMMON_SET = new Set([...COMMON_HANT, ...COMMON_HANS].map((ch) => ch.charCodeAt(0)))

const CANDIDATES = ['big5', 'gbk', 'shift_jis', 'euc-kr', 'windows-1252'] as const

function scoreDecoded(text: string, encoding: string): number {
  let common = 0
  let replacement = 0
  let kana = 0
  let hangul = 0
  let letters = 0
  // (by code units: none of what is counted takes two)
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code === 0xfffd) replacement++
    else if (COMMON_SET.has(code)) common++
    else if (code >= 0x3040 && code <= 0x30ff) kana++
    else if (code >= 0xac00 && code <= 0xd7a3) hangul++
    else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) letters++
  }
  let score = common * 4 + kana * 2 - replacement * 30
  if (encoding === 'euc-kr') score += hangul * 2
  if (encoding === 'windows-1252') score += letters * 0.02
  return score
}

export interface DecodedText {
  text: string
  encoding: string
}

/**
 * The bytes without a UTF-8 character left incomplete at the end, as when only the start of
 * a file is read: 紅 (E7 B4 85) cut after E7 B4 would make the whole text fail as UTF-8.
 */
export function completeUtf8(bytes: Uint8Array): Uint8Array {
  let i = bytes.length - 1
  let continuation = 0
  while (i >= 0 && continuation < 3 && (bytes[i] & 0xc0) === 0x80) {
    i--
    continuation++
  }
  if (i < 0) return bytes
  const lead = bytes[i]
  const length = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1
  return length > continuation + 1 ? bytes.subarray(0, i) : bytes
}

/** The punctuation of Chinese text, and the marks quotations are set in. */
const PUNCTUATION_SET = new Set([...'，。、：；？！「」『』“”…　'].map((ch) => ch.charCodeAt(0)))

/**
 * The order of the bytes of UTF-16 text without a mark to tell it: the one in which the start
 * of the file reads as common Chinese characters, kana, ASCII and their punctuation. (Three
 * quarters of a novel are; of text in any other encoding read as UTF-16, a twentieth at most.)
 */
function utf16Order(sample: Uint8Array): 'utf-16le' | 'utf-16be' | undefined {
  const units = sample.length >> 1
  let little = 0
  let big = 0
  const known = (code: number): boolean =>
    (code >= 0x20 && code < 0x7f) || code === 0x0a || code === 0x0d || (code >= 0x3041 && code <= 0x30fe) || COMMON_SET.has(code) || PUNCTUATION_SET.has(code)
  for (let i = 0; i < units * 2; i += 2) {
    if (known(sample[i] | (sample[i + 1] << 8))) little++
    if (known((sample[i] << 8) | sample[i + 1])) big++
  }
  if (Math.max(little, big) <= units * 0.15) return undefined
  return little > big ? 'utf-16le' : 'utf-16be'
}

/**
 * Whether bytes that aren't all UTF-8 are but for a few: a novel passed from site to site has
 * lost some. Far more characters read right than wrong; of text in Big5 or GBK, whose bytes
 * now and then make a character of UTF-8, as many at most (measured on pieces of 60 bytes).
 */
function mostlyUtf8(probe: Uint8Array): boolean {
  const text = new TextDecoder('utf-8').decode(completeUtf8(probe))
  let right = 0
  let wrong = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code === 0xfffd) wrong++
    else if (code >= 0x80) right++
  }
  return right > wrong * 2
}

/** Decode a text file whose encoding is unknown (UTF-8/16, Big5, GBK, Shift_JIS, EUC-KR, Latin-1). */
export function decodeText(bytes: Uint8Array): DecodedText {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'utf-8' }
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'utf-16le' }
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'utf-16be' }
  }
  const sample = bytes.subarray(0, 4096)
  const utf16 = utf16Order(sample)
  // (English in UTF-16 is UTF-8 too, with a NUL after every letter: no other text has one)
  if (utf16 && sample.includes(0)) return { text: new TextDecoder(utf16).decode(bytes), encoding: utf16 }
  // (without the character the start of a file may be cut in)
  const whole = completeUtf8(bytes)
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(whole), encoding: 'utf-8' }
  } catch {
    // not UTF-8, or not all of it
  }
  if (utf16) return { text: new TextDecoder(utf16).decode(bytes), encoding: utf16 }

  const probe = bytes.subarray(0, Math.min(bytes.length, 256 * 1024))
  if (mostlyUtf8(probe)) return { text: new TextDecoder('utf-8').decode(whole), encoding: 'utf-8' }
  let best: { encoding: string; score: number } = { encoding: 'windows-1252', score: -Infinity }
  for (const encoding of CANDIDATES) {
    let decoded: string
    try {
      decoded = new TextDecoder(encoding).decode(probe)
    } catch {
      continue
    }
    const score = scoreDecoded(decoded, encoding)
    if (score > best.score) best = { encoding, score }
  }
  return { text: new TextDecoder(best.encoding).decode(bytes), encoding: best.encoding }
}

/** Spaces and marks of a web page, as its source can have them (a text saved from one keeps some). */
const PAGE_MARKS: Record<string, string> = {
  nbsp: ' ', ensp: ' ', emsp: '　', hellip: '…', mdash: '—', ndash: '–', middot: '·', bull: '•',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', quot: '"'
}
const PAGE_MARK = new RegExp(`&(?:(${Object.keys(PAGE_MARKS).join('|')})|#(\\d{2,7})|#[xX]([\\da-fA-F]{2,6}));`, 'g')
/** A colour, or a move of the cursor, in a post saved from a bulletin board (PTT): ESC [1;33m */
const BOARD_CODE = new RegExp(`${String.fromCharCode(27)}\\[[\\d;]*[A-Za-z]`, 'g')

/**
 * A text without what a bulletin board or a web page left in it: colour codes, and spaces and
 * marks written as &nbsp; or &#8230;. Not &lt; or &amp;, which can be what the text is about.
 */
export function plainText(text: string): string {
  let plain = text
  if (plain.includes('\u001b[')) plain = plain.replace(BOARD_CODE, '')
  if (!plain.includes('&')) return plain
  return plain.replace(PAGE_MARK, (whole, name?: string, decimal?: string, hex?: string) => {
    if (name) return PAGE_MARKS[name]
    const code = decimal ? Number(decimal) : parseInt(hex!, 16)
    if (code === 0xa0) return ' '
    // (not &, < or >, a control character, or a number that is no character)
    if (code < 0x20 || code === 0x26 || code === 0x3c || code === 0x3e || (code >= 0x7f && code < 0xa0)) return whole
    return code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? whole : String.fromCodePoint(code)
  })
}

/** Where in a text as its file has it the code starts that `at` is inside of (&nb|sp;), which plainText takes out whole; or `at`. */
export function outOfCode(text: string, at: number): number {
  for (const code of [BOARD_CODE, PAGE_MARK]) {
    for (const found of text.matchAll(code)) if (found.index < at && at < found.index + found[0].length) return found.index
  }
  return at
}

// ---------------------------------------------------------------------------
// Lines wrapped at a fixed width

/** Whether a character takes two columns in a fixed-width face (Chinese, kana, hangul, full-width forms). */
function isWide(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    code >= 0x20000
  )
}

/**
 * The columns a line takes in a fixed-width face. In Chinese text the dashes, ellipses and
 * quotation marks of General Punctuation (— … “ ”) are two columns as well, as Big5 and GBK
 * have them.
 */
function columns(line: string, cjk: boolean): number {
  // (by code units, not characters: a novel has millions of them)
  let n = line.length
  for (let i = 0; i < line.length; i++) {
    const code = line.charCodeAt(i)
    if (code < 0x1100) continue
    if (code >= 0xd800 && code <= 0xdbff) {
      // two units for one character: its two columns, or one too many
      const whole = line.codePointAt(i)!
      if (whole <= 0xffff) continue
      if (!isWide(whole)) n--
      i++
    } else if (isWide(code) || (cjk && code >= 0x2000 && code < 0x2e80)) n++
  }
  return n
}

/** Fewer lines than this say nothing about a width. */
const MIN_WRAPPED_LINES = 20

/**
 * The width plain text was wrapped to, in columns; 0 when its lines are paragraphs.
 *
 * Text typed or converted for a fixed-width screen (most Big5 files, Project Gutenberg's
 * .txt) ends every line at one width, 34 characters or 70 columns say, and a paragraph runs
 * over several lines. Such text is known by its lines. Hardly any is wider than a screen:
 * where every line is a paragraph, many are. Chinese lines are cut at the same character
 * count, so one width is far more common than any other (the width; an English notice in
 * the file may be wrapped a little wider), and they are cut anywhere: verse and lists have
 * lines of one length too, but theirs end with a punctuation mark. English lines end where
 * the next word did not fit, so most are nearly as wide as the widest.
 */
export function wrapWidth(lines: string[]): number {
  return widthOf(measured(lines))
}

/** Lines without the blanks at their ends, and the columns each takes. */
interface Measured {
  cjk: boolean
  lines: string[]
  widths: number[]
}

function measured(lines: string[]): Measured {
  const cjk = isCjkText(lines.slice(0, 400).join('\n'))
  const ended = lines.map((line) => line.trimEnd())
  // (too few to say anything of a width: not measured)
  if (ended.filter(Boolean).length < MIN_WRAPPED_LINES) return { cjk, lines: ended, widths: [] }
  return { cjk, lines: ended, widths: ended.map((line) => columns(line, cjk)) }
}

/** Some of the lines measured: as they are if their language is that of the whole, or measured by their own. */
function partOf(whole: Measured, lines: string[], from: number, to: number): Measured {
  if (isCjkText(lines.slice(from, Math.min(to, from + 400)).join('\n')) !== whole.cjk) return measured(lines.slice(from, to))
  return { cjk: whole.cjk, lines: whole.lines.slice(from, to), widths: whole.widths.slice(from, to) }
}

function widthOf({ cjk, lines, widths }: Measured): number {
  // how many lines there are of each width (a blank line has none)
  const count: number[] = []
  let written = 0
  for (const w of widths) {
    if (!w) continue
    count[w] = (count[w] ?? 0) + 1
    written++
  }
  if (written < MIN_WRAPPED_LINES) return 0
  const wider = (than: number): number => count.reduce((n, lines, w) => (w >= than ? n + lines : n), 0)
  let widest = 0
  for (let n = 0; n <= Math.floor((written - 1) * 0.98); widest++) n += count[widest + 1] ?? 0
  if (widest > MAX_WRAP_WIDTH) return 0
  if (!cjk) {
    if (widest < 60) return 0
    return wider(widest * 0.8) >= written / 2 ? widest : 0
  }
  let width = 0
  let most = 0
  // (a line ends a character early where punctuation may not start the next)
  for (let w = 40; w <= MAX_WRAP_WIDTH; w++) {
    const n = (count[w] ?? 0) + (count[w - 1] ?? 0) + (count[w - 2] ?? 0)
    if (n > most) {
      most = n
      width = w
    }
  }
  if (most < written / 10) return 0
  const stopped = lines.filter((line, i) => widths[i] >= width - 2 && LINE_END_MARK.test(line)).length
  return stopped > wider(width - 2) * 0.6 ? 0 : width
}

/** The widest a fixed-width screen is: 80 columns, and some to spare. */
const MAX_WRAP_WIDTH = 100
/** A punctuation mark at the end of a line: where a line of verse, an entry of a list, or a paragraph ends. */
const LINE_END_MARK = /[，。、；：？！．,.;:?!」』”’）)〉》…—]$/

function indentOf(line: string): number {
  if (line.charCodeAt(0) > 32 && line[0] !== '　') return 0
  return columns(/^[ \t　]*/.exec(line)![0], true)
}

/** A letter or a digit: what a line of text has and a rule (-----, * * *) has not. */
const WORD = /[\p{L}\p{N}]/u
/** A line of nothing but marks that end a sentence or a quotation (。, ！」, ……」): no paragraph is that alone. */
const CLOSING_MARKS = /^[…—]*[，。、；：？！．,.;:?!」』”’"'）)〉》】][，。、；：？！．,.;:?!」』”’"'）)〉》】…—]*$/

/** What a line starts with that could not be broken: a Chinese character, or a word. */
function firstUnit(text: string): string {
  const first = String.fromCodePoint(text.codePointAt(0)!)
  if (isWide(first.codePointAt(0)!)) return first
  let end = 0
  for (const ch of text) {
    if (/\s/.test(ch) || isWide(ch.codePointAt(0)!)) break
    end += ch.length
  }
  return text.slice(0, end)
}

/** What goes between two lines of one paragraph: a space between English words, nothing between Chinese characters. */
function between(a: string, b: string): string {
  // (a character beyond the BMP ends in a low surrogate: read it from its first half)
  const tail = a.charCodeAt(a.length - 1)
  const last = tail >= 0xdc00 && tail <= 0xdfff ? a.codePointAt(a.length - 2)! : tail
  const first = b.codePointAt(0)!
  if (isWide(last) || isWide(first) || CLOSING_MARKS.test(b)) return ''
  // a word broken at its hyphen: well-| known
  if (/[A-Za-z]-$/.test(a) && /^[a-z]/.test(b)) return ''
  return ' '
}

/**
 * The longest a paragraph put back together may grow, in characters. A file whose every
 * line is full, with no blank line, indent or heading anywhere, reads as one paragraph:
 * it is ended here, so that no paragraph, and no part of the book, grows with the file.
 */
const MAX_UNWRAPPED = 8000

/**
 * The lines of plain text with every paragraph on one line, when the text was wrapped at a
 * fixed width (see wrapWidth); the lines as they are otherwise. A line is continued by the
 * next when the next one's first word or character would not have fitted on it, or when the
 * next is the end of its sentence, a 。 or 」 cut from it. A blank line, a chapter heading, and
 * a line indented further than the one before start anew; so does any indented line, unless
 * most of the text is indented (a block set in as a whole). A rule of dashes or asterisks stays
 * a line of its own. No paragraph grows past MAX_UNWRAPPED characters. `asBefore`: as the versions before 1.11 did it (SplitOptions).
 */
export function unwrapLines(lines: string[], asBefore = false): string[] {
  const all = measured(lines)
  const whole = widthOf(all)
  if (!whole) return lines
  const { cjk } = all
  // (Chinese lines typed by hand end a character or two early here and there)
  const slack = cjk ? 4 : 0
  const texts = all.lines.map((line) => line.trim())
  // (the lines of the contents are no chapters, but each stays a line of its own)
  const heading = headingsOf(texts, asBefore).map((found, i) => found || isChapterHeading(texts[i]))
  const written = all.lines.filter((_, i) => texts[i])
  const indentStarts = written.filter((line) => indentOf(line) > 0).length < written.length / 2
  const out: string[] = []
  // the lines of the paragraph being put together, joined once it ends (appending to one
  // growing string, and reading its end each time, took time with the square of its length)
  let parts: string[] = []
  let length = 0
  let open = false
  let width = whole
  for (let i = 0; i < lines.length; i++) {
    const line = all.lines[i]
    const text = texts[i]
    // A chapter may have a width of its own: a long book was typed by several hands
    // (Project Gutenberg's 紅樓夢: 33 characters to the line in the first chapter, 35 after).
    if (i === 0 || heading[i]) {
      let end = i + 1
      while (end < lines.length && !heading[end]) end++
      width = widthOf(partOf(all, lines, i, end)) || whole
    }
    if (open) {
      parts.push(between(all.lines[i - 1], text), text)
    } else {
      if (parts.length) out.push(parts.join(''))
      parts = [line]
      length = 0
    }
    length += text.length
    const next = all.lines[i + 1] ?? ''
    const nextText = texts[i + 1] ?? ''
    const ends = cjk && !asBefore && CLOSING_MARKS.test(nextText)
    open =
      !!text &&
      !!nextText &&
      !heading[i] &&
      !heading[i + 1] &&
      WORD.test(text) &&
      (ends || WORD.test(nextText)) &&
      indentOf(next) <= indentOf(line) &&
      !(indentStarts && indentOf(next) > 0) &&
      length < MAX_UNWRAPPED &&
      (ends || all.widths[i] + (isWide(nextText.codePointAt(0)!) ? 0 : 1) + columns(firstUnit(nextText), cjk) > width - slack)
  }
  if (parts.length) out.push(parts.join(''))
  return out
}

// ---------------------------------------------------------------------------
// Chapter detection

export interface TxtChapter {
  title: string
  /** the title isn't in the text: 第 1 部分, or the book's */
  titleAdded?: boolean
  paragraphs: string[]
  /** Project Gutenberg's notice before the text, or its licence after it */
  role?: 'notice' | 'licence'
}

export function isCjkText(text: string): boolean {
  const sample = text.slice(0, 20000)
  let cjk = 0
  let letters = 0
  for (let i = 0; i < sample.length; i++) {
    const c = sample.charCodeAt(i)
    if ((c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3040 && c <= 0x30ff) || (c >= 0xac00 && c <= 0xd7a3)) cjk++
    else if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)) letters++
  }
  return cjk > letters / 4
}

const HAN_CHAR = /[㐀-鿿豈-﫿]/

function tidy(value: string | undefined): string | undefined {
  const s = value?.replace(/\s+/g, ' ').replace(/^[\s:：、,，.。\-—–_·]+|[\s:：、,，.。\-—–_·]+$/g, '')
  return s || undefined
}

/** A web address, as the sites that pass web novels around stamp them: www.example.com */
const SITE = /(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|net|org|cc|cn|tw|hk|la|info|me|co|xyz|top|vip)\b\S*/i
/** ...outside brackets, only where it says it is one: an English name may have a dot in it */
const SITES = /(?:https?:\/\/|www\.)[^\s\]】）)]+/gi
/** What a site adds to a book's name to say what it offers: the whole book, checked, in plain text. */
const EDITION_WORD = /全本|精校版|精校|校對版|校对版|完結|完结|完本|完整版|TXT|txt|下載|下载/g
const EDITION_TAIL = new RegExp(`(?:[\\s_\\-—–]*(?:${EDITION_WORD.source}))+$`)
/** Brackets around a part of a name: [www.example.com], (精校版), （作者：某某） */
const NAME_BRACKETS = /[[【（(〔［]([^\]】）)〕］]*)[\]】）)〕］]/g
/** 作者：某某, 作者:某某, 作者 某某 */
const AUTHOR_LABEL = /^作\s*者\s*(?:[：:]|[ \t　]+)\s*(\S.*)$/
/** A line that only draws a rule: =====, -----, ***** */
const RULE_LINE = /^[\s=\-_*~—─━═#·.]+$/
/** In 【】 at the top of a file, a site's notice rather than a title: 【本書由某某網整理】 */
const NOTICE_WORDS = /本书|本書|整理|下载|下載|访问|訪問|更多|声明|聲明|网|網|书友|書友|收藏|推荐|推薦|免费|免費|版权|版權|上传|上傳|仅供|僅供/
/** A date: 2018年5月3日, 2018-05-03, 二〇一八年 */
const DATE = /\d{4}\s*[年\-/.]\s*\d{1,2}|[〇零一二三四五六七八九]{4}\s*年/
/** What other labels a line of the opening may carry after its author: 類別：玄幻 */
const NEXT_LABEL = /[\s　]+(?:类别|類別|分类|分類|类型|類型|字数|字數|状态|狀態|简介|簡介|更新|来源|來源)\s*[：:]/

/** A name with a site's address and its edition tags taken out, and an author given in brackets. */
function cleanName(name: string): { name: string; author?: string } {
  let author: string | undefined
  let s = name.replace(NAME_BRACKETS, (whole, inner: string) => {
    const labelled = AUTHOR_LABEL.exec(inner.trim())
    if (labelled) {
      author ??= labelled[1]
      return ' '
    }
    if (SITE.test(inner) || !inner.replace(EDITION_WORD, '').replace(/[\s_\-—–、,，+&]/g, '')) return ' '
    return whole
  })
  s = s.replace(SITES, ' ')
  // 斗破苍穹全本, 斗破苍穹 TXT下载; not an English name that ends in "txt"
  if (HAN_CHAR.test(s)) s = s.replace(EDITION_TAIL, '')
  return { name: tidy(s) ?? '', author }
}

/**
 * An author as the opening of a book names one: a name, without the labels that follow it on
 * its line; not a sentence (作者按：…。) or a label, known by its stop or its colon before they
 * are tidied away.
 */
function authorName(value: string | undefined): string | undefined {
  const name = value?.split(NEXT_LABEL)[0].split(/\s{2,}|　/)[0]
  if (!name || /[。！？!?：:]/.test(name)) return undefined
  const s = tidy(name.replace(/\s*著$/, ''))
  return s && [...s].length <= 20 ? s : undefined
}

/**
 * Whether a line reads as a title: short, not a chapter heading, a label (簡介：) or a
 * web address, and not a sentence.
 */
function titleLike(s: string): boolean {
  return (
    [...s].length <= 40 &&
    /\p{L}/u.test(s) &&
    !isChapterHeading(s) &&
    !new RegExp(`第\\s*[${NUMERALS}]+\\s*[章回節节卷集部篇]`).test(s) &&
    !/^(?:書名|书名|作\s*者|内容简介|內容簡介|简介|簡介|类别|類別|状态|狀態|字数|字數)/.test(s) &&
    !/[。；;]|[：:！？!?…，,]$|[，,].*[，,]/.test(s) &&
    !SITE.test(s)
  )
}

/**
 * A line that may be the book's title, with the author when it is on the same line:
 * 《書名》 or 【書名】 with what follows (作者：某某, 全本), or, on the first line only, a
 * name alone or 書名 作者：某某.
 */
function titleLine(line: string, first: boolean): { title: string; author?: string; titleMarks: boolean } | null {
  const bracketed = /^(?:《([^《》]+)》|【([^【】]+)】)(.*)$/.exec(line)
  let title: string
  let author: string | undefined
  if (bracketed) {
    title = bracketed[1] ?? bracketed[2]
    if (bracketed[2] && (NOTICE_WORDS.test(title) || SITE.test(title))) return null
    // what follows the title: its author, or a tag (全集 too, here); anything else is a sentence
    // that starts with a title
    const rest = cleanName(bracketed[3].replace(EDITION_WORD, ' ').replace(/全集/g, ' '))
    const labelled = AUTHOR_LABEL.exec(rest.name)
    author = labelled ? labelled[1] : rest.author
    if (rest.name && !labelled) return null
  } else if (first) {
    const labelled = /^(.+?)[\s　]*作\s*者\s*[：:]\s*(.+)$/.exec(line)
    title = labelled ? labelled[1] : line
    author = labelled?.[2]
    // a site's notice, a label (來源：…, 譯者：…) or a date heads some files, and is no title
    if (NOTICE_WORDS.test(title) || /^[^\s：:]{1,8}\s*[：:]/.test(title) || DATE.test(title)) return null
  } else {
    return null
  }
  // (a sentence is known by the stop that cleaning takes off its end)
  const cleaned = cleanName(title).name
  if (!cleaned || !titleLike(title.trim()) || !titleLike(cleaned)) return null
  return { title: cleaned, author: authorName(author), titleMarks: !!bracketed?.[1] }
}

/** Whether two titles name one work: one holds the other, its brackets and spaces aside (斗破苍穹 and 《斗破苍穹》全本). */
function sameWork(a: string, b: string): boolean {
  const key = (s: string): string => s.replace(/[\s《》【】「」『』（）()[\]_\-—–·・:：,，.。!！?？]/g, '')
  const [x, y] = [key(a), key(b)]
  return !!x && !!y && (x.includes(y) || y.includes(x))
}

/**
 * The title and author a web novel states at its top, as it is usually saved: 《書名》,
 * 【書名】, or the name alone on the first line, with 作者：某某 on its line or the next;
 * 《書名》 alone on the first line too. Lines of a rule are passed over, and so is a site's
 * notice before a title in brackets.
 */
function openingMetadata(head: string): { title?: string; author?: string } {
  const lines = head
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !RULE_LINE.test(l))
    .slice(0, 8)
  for (const [i, line] of lines.entries()) {
    const found = titleLine(line, i === 0)
    if (!found) continue
    const next = AUTHOR_LABEL.exec(lines[i + 1] ?? '')
    const author = found.author ?? authorName(next?.[1])
    if (author) return { title: found.title, author }
    if (i === 0 && found.titleMarks) return { title: found.title }
  }
  return {}
}

/**
 * A plain-text book's title and author: from Project Gutenberg's header (Title:, Author:),
 * from 書名： and 作者： lines at the top, from the title and author a web novel states at
 * its top (openingMetadata), or from the file's name, as Chinese books are named: 《書名》作者,
 * 【書名】作者, 書名 作者：某某, 書名_作者, 書名-作者, the name cleaned of a site's address
 * and tags (全本, 精校版). Only what is found is returned; a book keeps its file name as its
 * title otherwise.
 */
export function txtMetadata(text: string, fileName: string): { title?: string; author?: string } {
  const head = text.slice(0, 6000).replace(/\r\n?/g, '\n')
  let title: string | undefined
  let author: string | undefined
  if (/project gutenberg/i.test(head)) {
    title = tidy(/^Title:[ \t]*(.+)$/m.exec(head)?.[1])
    author = tidy(/^Author:[ \t]*(.+)$/m.exec(head)?.[1])
  }
  for (const line of head.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 12)) {
    title ??= tidy(/^(?:書名|书名)\s*[：:]\s*(.+)$/.exec(line)?.[1])
    // (a labelled author is taken whole when it isn't a plain name: 作者：[英] 阿加莎·克里斯蒂 (Agatha Christie))
    const labelled = /^作\s*者\s*[：:]\s*(.+)$/.exec(line)?.[1]
    author ??= authorName(labelled) ?? tidy(labelled)
  }
  const opening = openingMetadata(head)
  const original = fileName.replace(/\.txt$/i, '').trim()
  const { name, author: bracketedAuthor } = cleanName(original)
  // A file named as a book is (吶喊.txt) keeps its name over the first work in it (孔乙己,
  // 《靜夜思》): only a name that says nothing (web-novel-gbk) or names the same work gives way.
  const named = HAN_CHAR.test(name) && titleLike(name) && !!opening.title && !sameWork(name, opening.title)
  if (!named) title ??= opening.title
  author ??= opening.author
  author ??= authorName(bracketedAuthor)
  const bracketed = /^[《【\[]([^》】\]]+)[》】\]](.*)$/.exec(name)
  const labelled = /^(.+?)\s*作\s*者\s*[：:]?\s*(.+)$/.exec(name)
  const joined = /^(.+?)\s*[_\-—–]\s*([^_\-—–]+)$/.exec(name)
  if (bracketed) {
    title ??= tidy(bracketed[1])
    author ??= tidy(bracketed[2].replace(EDITION_WORD, ' ').replace(/^\s*作\s*者\s*[：:]?/, ''))
  } else if (labelled && HAN_CHAR.test(labelled[1])) {
    title ??= tidy(labelled[1])
    author ??= tidy(labelled[2])
  } else if (joined && HAN_CHAR.test(joined[1]) && HAN_CHAR.test(joined[2]) && [...joined[2].trim()].length <= 6) {
    // 三體_劉慈欣; not an English file name with a hyphen in it
    title ??= tidy(joined[1])
    author ??= tidy(joined[2])
  }
  // a name cleaned of a site's address or its tags
  if (!title && name && name !== original) title = name
  return { ...(title ? { title } : {}), ...(author ? { author } : {}) }
}

/** 書名：… or 作者：…, as txtMetadata reads them. */
const LABEL_LINE = /^(?:書名|书名|作\s*者)\s*[：:]/

/**
 * Whether the lines before the first chapter are only the book's title and author, which the
 * library has read (txtMetadata), with a rule under them perhaps: 《青禾行》, 作者：雪落無聲, =====.
 */
function isTitlePage(lines: string[]): boolean {
  if (lines.every((line) => LABEL_LINE.test(line))) return true
  // (short lines: to read long ones for a title takes time)
  if (lines.some((line) => line.length > 200 && !RULE_LINE.test(line))) return false
  const { title, author } = openingMetadata(lines.join('\n'))
  return lines.every((line, i) => {
    if (LABEL_LINE.test(line) || RULE_LINE.test(line)) return true
    return (!!title && titleLine(line, i === 0)?.title === title) || (!!author && authorName(AUTHOR_LABEL.exec(line)?.[1]) === author)
  })
}

/** The longest a paragraph may be, in characters: a file without line breaks is one line. */
const MAX_PARAGRAPH = 20_000

/** A line longer than a paragraph may be, as several: cut after a sentence where one ends near the limit. */
function cutLong(line: string): string[] {
  if (line.length <= MAX_PARAGRAPH) return [line]
  const out: string[] = []
  let from = 0
  while (line.length - from > MAX_PARAGRAPH) {
    const limit = from + MAX_PARAGRAPH
    let to = limit
    for (let i = limit; i > limit - 400; i--) {
      if ('。！？.!?'.includes(line[i - 1])) {
        to = i
        break
      }
    }
    out.push(line.slice(from, to))
    from = to
  }
  out.push(line.slice(from))
  return out
}

// ---------------------------------------------------------------------------
// Project Gutenberg's notice and licence

/** The last line of Project Gutenberg's notice: *** START OF THE PROJECT GUTENBERG EBOOK 紅樓夢 *** */
const PG_START = /^\*{3}\s*START OF (?:THE|THIS) PROJECT GUTENBERG E-?(?:BOOK|TEXT)\b.*\*{3}$/i
/** ...in the oldest files, the last line of the small print they start with */
const PG_SMALL_PRINT_END = /^\*END\*?\s*THE SMALL PRINT!/i
/** The first line of the licence after the text: *** END OF THE PROJECT GUTENBERG EBOOK 紅樓夢 *** */
const PG_END = /^\*{3}\s*END OF (?:THE|THIS) PROJECT GUTENBERG E-?(?:BOOK|TEXT)\b.*\*{3}$/i
/** A line older files put just before it, or have instead: End of the Project Gutenberg EBook of guan zi */
const PG_END_LINE = /^End of (?:the )?Project Gutenberg\b/i
/** What the contents call the licence, whichever of its forms the file has */
export const PG_LICENCE_TITLE = 'The Project Gutenberg License'

/**
 * Where the text of a Project Gutenberg file starts and ends, as indices into its lines:
 * after the line that ends the notice, and at the line that starts the licence (or the
 * one that says the book has ended, just before it). Undefined for a file with neither.
 */
function gutenbergBounds(lines: string[]): { start: number; end: number } | undefined {
  const marked = lines.map((line) => line.trim())
  const last = (pattern: RegExp): number => {
    for (let i = marked.length - 1; i >= 0; i--) if (pattern.test(marked[i])) return i
    return -1
  }
  let end = last(PG_END)
  if (end >= 0) {
    // End of the Project Gutenberg EBook of …, blank lines, then *** END OF …
    let before = end - 1
    while (before >= 0 && !marked[before]) before--
    if (before >= 0 && PG_END_LINE.test(marked[before])) end = before
  } else {
    end = last(PG_END_LINE)
  }
  if (end < 0) end = lines.length
  let start = marked.slice(0, end).findIndex((line) => PG_START.test(line))
  // (the small print's last line ends a notice only at the top of a file: newer files have
  // it at the end, after the text)
  if (start < 0) start = marked.slice(0, Math.min(end, lines.length / 2)).findIndex((line) => PG_SMALL_PRINT_END.test(line))
  if (start < 0 && end === lines.length) return undefined
  return { start: start + 1, end }
}

export interface SplitOptions {
  bookTitle: string
  partLabel: (n: number) => string
  maxPartChars?: number
  /**
   * the chapters as the versions before 1.11 made them, which places kept by those are in
   * (txt-places.ts): only a line's own look made it a heading, and a 。 cut from its sentence
   * was a paragraph; the text was as the file has it, without plainText; and only 書名： and
   * 作者： were no page of their own
   */
  asBefore?: boolean
}

const headingsOf = (lines: string[], asBefore = false): boolean[] => (asBefore ? lines.map(isChapterHeading) : chapterHeadings(lines))

/** The lines that have something on them, trimmed. */
function paragraphsOf(lines: string[]): string[] {
  return lines.map((line) => line.trim()).filter(Boolean)
}

/**
 * Split plain text into chapters using common Chinese/English heading patterns,
 * falling back to fixed-size parts when the text has no recognisable headings. Text
 * wrapped at a fixed width gets its paragraphs back first; no paragraph is longer than
 * MAX_PARAGRAPH, whatever the file.
 *
 * A file from Project Gutenberg starts with a notice in English and ends with its
 * licence. Each is a chapter of its own, as in Project Gutenberg's EPUBs: the notice is
 * headed by its first line, which names the book, and the text's first chapter does not
 * start with it; the last one does not run on into the licence.
 */
export function splitChapters(text: string, options: SplitOptions): TxtChapter[] {
  const lines = unwrapLines(text.replace(/\r\n?/g, '\n').split('\n'), options.asBefore).flatMap(cutLong)
  const bounds = gutenbergBounds(lines)
  const body = bounds && textChapters(lines.slice(bounds.start, bounds.end), options)
  if (!bounds || !body?.some((c) => c.paragraphs.length)) return textChapters(lines, options)
  const notice = paragraphsOf(lines.slice(0, bounds.start))
  const licence = paragraphsOf(lines.slice(bounds.end))
  // The Project Gutenberg eBook of 紅樓夢
  const named = notice.length > 1 && /project gutenberg/i.test(notice[0]) && notice[0].length <= 120
  return [
    ...(notice.length
      ? [{ title: named ? notice[0] : options.bookTitle, titleAdded: !named, paragraphs: named ? notice.slice(1) : notice, role: 'notice' as const }]
      : []),
    ...body,
    ...(licence.length ? [{ title: PG_LICENCE_TITLE, titleAdded: true, paragraphs: licence, role: 'licence' as const }] : [])
  ]
}

/** The chapters of the text itself: by its headings, or in parts of about one length. */
function textChapters(lines: string[], options: SplitOptions): TxtChapter[] {
  const headings = headingsOf(lines, options.asBefore)
  const chapters: TxtChapter[] = []

  if (headings.filter(Boolean).length >= 2) {
    let current: TxtChapter = { title: options.bookTitle, titleAdded: true, paragraphs: [] }
    for (const [i, raw] of lines.entries()) {
      const line = raw.trim()
      if (headings[i]) {
        // (第一卷 at the very top, 第一章 right under it: a chapter of its own, which was left out before)
        if (current.paragraphs.length || (options.asBefore ? chapters.length : !current.titleAdded)) chapters.push(current)
        current = { title: line.replace(/\s+/g, ' '), paragraphs: [] }
      } else if (line) {
        current.paragraphs.push(line)
      }
    }
    chapters.push(current)
    // the book opens at its first chapter, not at a page that says its title twice
    const [front] = chapters
    if (chapters.length > 1 && (options.asBefore ? front.paragraphs.every((p) => LABEL_LINE.test(p)) : front.titleAdded && isTitlePage(front.paragraphs))) front.paragraphs = []
    return chapters.filter((c, i) => c.paragraphs.length > 0 || i > 0 || (!options.asBefore && !c.titleAdded))
  }

  const maxChars = options.maxPartChars ?? 6000
  let current: TxtChapter = { title: options.partLabel(1), titleAdded: true, paragraphs: [] }
  let size = 0
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    if (size > maxChars) {
      chapters.push(current)
      current = { title: options.partLabel(chapters.length + 1), titleAdded: true, paragraphs: [] }
      size = 0
    }
    current.paragraphs.push(line)
    size += line.length
  }
  if (current.paragraphs.length || chapters.length === 0) chapters.push(current)
  return chapters
}

// ---------------------------------------------------------------------------
// EPUB generation

/** Characters XML 1.0 can't have: they are left out of the pages. */
// eslint-disable-next-line no-control-regex
export const NOT_IN_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(NOT_IN_XML, '')
}

/** A line of dashes, asterisks or the like, which plain text draws a rule with (-----, * * *). */
const RULE = /^(?:[-=_*—─~]\s*){5,}$/
export const isRule = (line: string): boolean => RULE.test(line)
/**
 * What the id of every chapter starts with in the EPUB, so that a CFI says that it was made in
 * the chapters as they are made now (epubcfi(/6/8[c2-4]!…)). To be changed whenever they are made
 * otherwise, with what `asBefore` makes (SplitOptions), and LOCATIONS_VERSION raised: places kept
 * in them are then moved to where their words are.
 */
export const CHAPTERS_ID = 'c2-'
/** Spaces between two Chinese characters. */
const HAN_GAP = /(?<=[㐀-鿿豈-﫿])[ \t]+(?=[㐀-鿿豈-﫿])/g

function chapterXhtml(chapter: TxtChapter, lang: string): string {
  const body = chapter.paragraphs.map((p) => (isRule(p) ? '<hr/>' : `<p>${escapeXml(p)}</p>`)).join('\n')
  // 第一回 甄士隱夢幻識通靈 賈雨村風塵怀閨秀: the reader closes up spaces left between Chinese
  // characters (they come from wrapped lines), which ran a heading's parts together. An
  // ideographic space stays.
  const heading = chapter.title.replace(HAN_GAP, '　')
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}">
<head><meta charset="utf-8"/><title>${escapeXml(chapter.title)}</title><link rel="stylesheet" type="text/css" href="../style.css"/></head>
<body>
<h2>${escapeXml(heading)}</h2>
${body}
</body>
</html>`
}

export interface TxtBook {
  chapters: TxtChapter[]
  encoding: string
  cjk: boolean
  lang: string
}

export function parseTxt(bytes: Uint8Array, bookTitle: string, partLabel: (n: number) => string): TxtBook {
  const { text: decoded, encoding } = decodeText(bytes)
  const text = plainText(decoded)
  const cjk = isCjkText(text)
  const chapters = splitChapters(text, { bookTitle, partLabel })
  return { chapters, encoding, cjk, lang: cjk ? 'zh-Hant' : 'en' }
}

/**
 * Convert a plain-text file to an in-memory EPUB 3 so it can use the EPUB reader. Where a
 * book opens the first time, when not at its beginning: past Project Gutenberg's notice,
 * which the contents leave out, as Project Gutenberg's EPUBs do.
 */
export async function txtToEpub(
  bytes: Uint8Array,
  bookTitle: string,
  partLabel: (n: number) => string
): Promise<{ epub: ArrayBuffer; book: TxtBook; start?: string }> {
  const book = parseTxt(bytes, bookTitle, partLabel)
  const { chapters, cjk, lang } = book
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`
  )
  const css = cjk
    ? // a printed Chinese book: indented two characters, no space between paragraphs, lines
      // justified (a TXT book had a ragged right edge); a heading longer than its line breaks
      // at a gap between its parts, the lines of about one length (第六十回　茉莉粉替去薔薇硝 /
      // 玫瑰露引來茯苓霜, not …玫瑰露引 / 來茯苓霜), and it takes whole lines of the text, a line
      // of space above and below it, so the pages of a spread end on the same line (the
      // reader measures the text's leading into --folio-leading)
      'body{margin:0;padding:0;}h2{font-size:1.35em;text-align:center;line-height:calc(var(--folio-leading,1.75)*1em/1.35);margin:calc(var(--folio-leading,1.75)*1em/1.35) 0;font-weight:bold;word-break:keep-all;overflow-wrap:anywhere;text-wrap:balance;}p{text-indent:2em;margin:0;line-height:1.75;text-align:justify;}'
    : 'body{margin:0;padding:0;}h2{font-size:1.4em;text-align:center;margin:1.2em 0 1.6em;}p{text-indent:1.5em;margin:0;line-height:1.6;}'
  // a rule: a short hairline in the text's colour, in the middle of the column, a line of
  // the text high with the space around it
  zip.file('OEBPS/style.css', css + 'hr{border:0;border-top:1px solid;opacity:.4;width:30%;margin:calc(var(--folio-leading,1.6)*0.5em - 0.5px) auto;}')

  const ids = chapters.map((_, i) => `ch${String(i + 1).padStart(4, '0')}`)
  // (as bytes: JSZip turns text into them a character at a time)
  const utf8 = new TextEncoder()
  chapters.forEach((ch, i) => zip.file(`OEBPS/text/${ids[i]}.xhtml`, utf8.encode(chapterXhtml(ch, lang))))

  const listed = chapters.map((ch, i) => ({ ch, id: ids[i] })).filter(({ ch }) => ch.role !== 'notice')
  const navItems = listed.map(({ ch, id }) => `<li><a href="text/${id}.xhtml">${escapeXml(ch.title)}</a></li>`).join('\n')
  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}">
<head><meta charset="utf-8"/><title>${escapeXml(bookTitle)}</title></head>
<body><nav epub:type="toc" id="toc"><ol>
${navItems}
</ol></nav></body></html>`
  )
  const navPoints = listed
    .map(
      ({ ch, id }, i) =>
        `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${escapeXml(ch.title)}</text></navLabel><content src="text/${id}.xhtml"/></navPoint>`
    )
    .join('\n')
  zip.file(
    'OEBPS/toc.ncx',
    `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="folio-txt"/></head>
<docTitle><text>${escapeXml(bookTitle)}</text></docTitle>
<navMap>${navPoints}</navMap>
</ncx>`
  )
  const manifest = ids
    .map((id) => `<item id="${id}" href="text/${id}.xhtml" media-type="application/xhtml+xml"/>`)
    .join('\n')
  const spine = ids.map((id, i) => `<itemref id="${CHAPTERS_ID}${i + 1}" idref="${id}"/>`).join('\n')
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">folio-txt-${escapeXml(bookTitle)}</dc:identifier>
<dc:title>${escapeXml(bookTitle)}</dc:title>
<dc:language>${lang}</dc:language>
<meta property="dcterms:modified">2024-01-01T00:00:00Z</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="css" href="style.css" media-type="text/css"/>
${manifest}
</manifest>
<spine toc="ncx">
${spine}
</spine>
</package>`
  )
  const epub = await zip.generateAsync({ type: 'arraybuffer', mimeType: 'application/epub+zip' })
  const start = chapters[0]?.role === 'notice' && ids.length > 1 ? `text/${ids[1]}.xhtml` : undefined
  return { epub, book, ...(start ? { start } : {}) }
}
