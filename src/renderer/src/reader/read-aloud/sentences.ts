/**
 * Read aloud: the text of a block as it is read, and where its sentences start and end.
 * Pure functions, so the rules can be tested without a page.
 */

import { bookApostrophes } from '../apostrophes'

/** A stretch of a block's text: from `start` up to (not including) `end`. */
export interface Span {
  start: number
  end: number
}

/** The text of a block as it is read, and for each of its characters the text node it is in and where. */
export interface JoinedText {
  text: string
  /** the index of the piece each character comes from (-1: a space put between pieces) */
  piece: Int32Array
  /** each character's offset in its piece */
  offset: Int32Array
}

const SOFT_HYPHEN = '­'
/**
 * What the page puts in and no one reads: a word joiner and a zero-width space hold a dash to
 * the word before it and let a line break after it (dashes.ts), or stand for a gap between
 * Chinese characters.
 */
const UNREAD = /[\u2060\u200b]/
const SPACE = /[\s 　]/
/** CJK characters and punctuation, between which a line break or a space is not read */
const CJK = /[⺀-⿟、-〿぀-ヿ㄀-ㄯ㆐-㇯㐀-䶿一-鿿豈-﫿︰-﹏＀-￯\ud840-𯰀-\udfff]/

/** Among a block's pieces, a line break the page shows (<br>). One in the source is a space like any other. */
export const LINE_BREAK = '\u2028'
/** White space, and what the page puts in it that no one reads. */
const GAP = /[\s\u00ad\u200b\u2060]+/g
/** What parts words in one: a line break (the lines of a poem), a full-width space (第一回　甄士隱夢幻識通靈). */
const PARTS = /[\u2028\u3000]/
/** Words on both sides of a gap, with no mark there to rest at. */
const WORD_BEFORE = /[\p{L}\p{N}][”’"'」』）)\]］}｝】〕〉》｣﹂﹄»›]{0,3}$/u
const WORD_AFTER = /^[“‘"'「『（(\[［{｛【〔〈《｢﹁﹃«‹]{0,3}[\p{L}\p{N}]/u
/** One letter on both sides: a title spaced letter by letter (目　錄, 作　者：). */
const LETTER_BEFORE = /(?<![\p{L}\p{N}])[\p{L}\p{N}]$/u
const LETTER_AFTER = /^[\p{L}\p{N}](?![\p{L}\p{N}])/u
/** The marks of a line set with punctuation. */
const PUNCTUATED = /[，、。；！？．]/
/** What a voice is given for a gap that parts Chinese words: it rests at a comma, and says nothing for it. */
const REST = '，'

/**
 * Where in a text the gaps that part its words start. In a book whose text was wrapped at a fixed
 * width (`wrapped`) none in a line with punctuation: a line of prose, or of a song written on as
 * prose is, that ends in no mark was cut in the middle of its words (卻沒有我閑時節的好處。有詩為⏎證).
 */
function partings(text: string, wrapped: boolean): Set<number> {
  const found = new Set<number>()
  let line = { end: -1, punctuated: false }
  for (const { 0: gap, index } of text.matchAll(GAP)) {
    if (!PARTS.test(gap)) continue
    if (wrapped && index > line.end) {
      const next = text.indexOf(LINE_BREAK, index)
      const end = next < 0 ? text.length : next
      line = { end, punctuated: PUNCTUATED.test(text.slice(text.lastIndexOf(LINE_BREAK, index - 1) + 1, end)) }
    }
    // (the letters nearest to it, and the marks that can stand between)
    const before = text.slice(Math.max(0, index - 5), index)
    const after = text.slice(index + gap.length, index + gap.length + 5)
    if (line.punctuated || !WORD_BEFORE.test(before) || !WORD_AFTER.test(after)) continue
    if (!LETTER_BEFORE.test(before) || !LETTER_AFTER.test(after)) found.add(index)
  }
  return found
}

/**
 * Joins the text of a block's pieces (its text nodes, and LINE_BREAK for each line break) as
 * it is read: soft hyphens, word joiners and zero-width spaces left out, each run of white
 * space one space, none at either end, and none between two Chinese or Japanese characters,
 * but a rest where it parts their words. The text on the page is not changed: each character
 * keeps the piece and the offset it came from.
 */
export function joinPieces(pieces: readonly string[], wrapped = false): JoinedText {
  let total = 0
  for (const p of pieces) total += p.length
  const chars: string[] = []
  const piece = new Int32Array(total)
  const offset = new Int32Array(total)
  let n = 0
  // a run of white space waits until the next character, to see whether it is read
  let pending: { piece: number; offset: number } | null = null
  const parted = partings(pieces.join(''), wrapped)
  let parts = false
  let at = 0
  for (let i = 0; i < pieces.length; i++) {
    const text = pieces[i]
    for (let j = 0; j < text.length; j++) {
      const c = text[j]
      if (parted.has(at++)) parts = true
      if (c === SOFT_HYPHEN || UNREAD.test(c)) continue
      if (SPACE.test(c)) {
        if (!pending) pending = { piece: i, offset: j }
        continue
      }
      if (pending) {
        const beside = n > 0 ? [chars[n - 1], c].filter((mark) => CJK.test(mark)).length : 0
        const read = parts && beside ? REST : beside < 2 ? ' ' : ''
        if (n > 0 && read) {
          chars.push(read)
          piece[n] = pending.piece
          offset[n] = pending.offset
          n++
        }
        pending = null
        parts = false
      }
      chars.push(bookApostrophes(c))
      piece[n] = i
      offset[n] = j
      n++
    }
  }
  return { text: chars.join(''), piece: piece.slice(0, n), offset: offset.slice(0, n) }
}

/** Ends a Chinese or Japanese sentence wherever it stands (with the small forms older texts use: ﹔ ﹒) */
const CJK_STOPS = '。！？；｡︒︕︖﹒﹔﹖﹗'
/** Ellipses end a sentence in any script, unless a small letter or a comma follows. */
const ELLIPSES = '…‥'
/** Closing quotation marks and brackets, which stay with the sentence they close. */
const CLOSERS = '”’"\'」』）)]］}｝】〕〉》｣﹂﹄»›'
/** Marks after which a sentence goes on: a comma, a colon, a semicolon. */
const GOES_ON = /[，、：,:;]/
const LOWER = /\p{Ll}/u
/** Something worth reading: a letter or a number (not a row of stars or dashes). */
const WORDS = /[\p{L}\p{N}]/u

/** Words shortened with a full stop that do not end a sentence: Mr. Smith, e.g. this, St. Paul. */
const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'mme', 'mlle', 'messrs', 'dr', 'st', 'jr', 'sr', 'prof', 'rev', 'hon', 'gen', 'col', 'capt', 'lt',
  'sgt', 'mt', 'vs', 'cf', 'viz', 'e.g', 'i.e'
])

/** The word just before a full stop at `dot`: letters and the full stops inside it (e.g, U.S). */
function wordBefore(text: string, dot: number): { word: string; start: number } {
  let start = dot
  while (start > 0 && /[\p{L}.]/u.test(text[start - 1])) start--
  return { word: text.slice(start, dot), start }
}

/** Whether a full stop after `word` belongs to the word: a title, e.g., an initial. */
function isAbbreviation(text: string, word: string, start: number): boolean {
  if (!word) return false
  const lower = word.toLowerCase()
  if (ABBREVIATIONS.has(lower)) return true
  // an initial (J. R. R. Tolkien), or initials run together (U.S.)
  if (/^(\p{Lu}\.)*\p{Lu}$/u.test(word)) {
    // ...but "I." after a word in small letters is the end of a sentence: "than I. Then"
    if (word === 'I') {
      const before = text.slice(Math.max(0, start - 20), start).trimEnd()
      const last = before.split(/\s/).pop() ?? ''
      return !/^\p{Ll}/u.test(last)
    }
    return true
  }
  return false
}

/** The next character that is not white space, from `i`. */
function nextVisible(text: string, i: number): string | undefined {
  while (i < text.length && SPACE.test(text[i])) i++
  return text[i]
}

/**
 * Where a sentence ends when one ends at the mark at `i`: past the marks and closing
 * quotes that follow it; or -1 when the sentence goes on.
 */
function sentenceEnd(text: string, i: number): number {
  const mark = text[i]
  let end = i + 1
  // a run of marks: ？！, ……, ?!, ...
  while (end < text.length && (CJK_STOPS.includes(text[end]) || ELLIPSES.includes(text[end]) || '.!?'.includes(text[end]))) end++
  while (end < text.length && CLOSERS.includes(text[end])) end++
  if (end >= text.length) return end
  const after = text[end]
  const next = nextVisible(text, end)
  if (next === undefined) return end
  if (GOES_ON.test(next)) return -1
  if (CJK_STOPS.includes(mark)) return end
  if (ELLIPSES.includes(mark)) return LOWER.test(next) ? -1 : end
  // . ! ? end an English sentence before a space and anything but a small letter; ! and ?
  // also before Chinese text, which leaves no space ("什麼?他說")
  if (mark === '!' || mark === '?') {
    if (CJK.test(after)) return end
    return SPACE.test(after) && !LOWER.test(next) ? end : -1
  }
  // a full stop: not inside a number or a web address, not after Mr. or an initial
  if (!SPACE.test(after) || LOWER.test(next)) return -1
  const { word, start } = wordBefore(text, i)
  if (text.slice(i, end).startsWith('..')) return end
  return isAbbreviation(text, word, start) ? -1 : end
}

/**
 * The longest stretch read as one sentence. Chromium does not speak a text over 32,767
 * characters, and classical Chinese typed without punctuation can run on for a chapter: a
 * longer stretch is cut where it pauses (a comma), else at a space, else where it must be.
 */
export const LONGEST_SENTENCE = 400
const PAUSES = /[，、；：,;:﹐﹑﹔﹕]/

/** A stretch cut into pieces of at most `most` characters, each cut after a pause or a space if there is one. */
function cutLong(text: string, start: number, end: number, most: number): Span[] {
  const pieces: Span[] = []
  while (end - start > most) {
    const limit = start + most
    const least = start + Math.floor(most / 2)
    let cut = -1
    for (let i = limit - 1; i >= least && cut < 0; i--) if (PAUSES.test(text[i])) cut = i + 1
    for (let i = limit - 1; i >= least && cut < 0; i--) if (SPACE.test(text[i])) cut = i + 1
    if (cut < 0) {
      cut = limit
      // not between the two halves of a character beyond the first 65,536 (𠀀)
      if (/[\udc00-\udfff]/.test(text[cut])) cut--
    }
    pieces.push({ start, end: cut })
    start = cut
  }
  pieces.push({ start, end })
  return pieces
}

/**
 * The sentences of a block of text, in order. Chinese and Japanese sentences end after
 * 。！？；…, with the closing marks after them (」』）); English ones after . ! ? and a
 * space, but not after Mr. Mrs. Dr. St. e.g. i.e. or an initial. White space at either end
 * of a sentence is left out, and so is a stretch with nothing to read (* * *, ——). A
 * sentence longer than LONGEST_SENTENCE is read in pieces.
 */
export function splitSentences(text: string): Span[] {
  const spans: Span[] = []
  let start = 0
  const push = (end: number): void => {
    for (const piece of cutLong(text, start, end, LONGEST_SENTENCE)) {
      let s = piece.start
      let e = piece.end
      while (s < e && SPACE.test(text[s])) s++
      while (e > s && SPACE.test(text[e - 1])) e--
      if (e > s && WORDS.test(text.slice(s, e))) spans.push({ start: s, end: e })
    }
    start = end
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (!(CJK_STOPS.includes(c) || ELLIPSES.includes(c) || c === '.' || c === '!' || c === '?')) continue
    const end = sentenceEnd(text, i)
    if (end < 0) continue
    push(end)
    i = end - 1
  }
  if (start < text.length) push(text.length)
  return spans
}
