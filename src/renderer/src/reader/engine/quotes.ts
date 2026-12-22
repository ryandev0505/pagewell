// The words a highlight or a bookmark is on, kept beside its CFI (C1). A CFI says where they are
// in the book file it was made in; another copy of the book (a new edition, another PC's file),
// or a new version of our conversion of a TXT, MOBI or FB2, can hold other words there. The
// quote says what they are, so that it can be told, and they can be found again.

import search from 'approx-string-match'
import type { TextQuote } from '@shared/types'
import { hasHan } from '../chinese'

/** Letters of the text kept on each side of a quote. */
export const QUOTE_CONTEXT = 32

/** Letters a bookmark keeps of the start of its page. */
export const PAGE_QUOTE = 40

/** How far a quote's context is looked for: enough for QUOTE_CONTEXT letters among spaces. */
const REACH = QUOTE_CONTEXT * 8

/** What a page never shows as text. */
const NEVER_SHOWN: ReadonlySet<string> = new Set(['script', 'style', 'noscript', 'template'])

/** What the text of a line doesn't hold: a ruby gloss (read in the page's own line), what isn't drawn. */
const LEFT_OUT: ReadonlySet<string> = new Set([...NEVER_SHOWN, 'rt', 'rp'])

/** Characters a page or a book file can put in a word without it being another word. */
const INVISIBLE = /[\u00ad\u200b\u200c\u200d\u2060\ufeff]/g

/** A chapter's text, as quotes are taken from it and looked for in it. */
export interface ChapterText {
  /** its text nodes' text, one after another */
  text: string
  nodes: Node[]
  /** where each node's text starts in `text` */
  starts: number[]
  /** each node's place in `nodes` */
  index: Map<Node, number>
}

/** The text of a chapter's body, in the order it is read, without ruby glosses, scripts or styles. */
export function chapterText(body: Node, leftOut = LEFT_OUT): ChapterText {
  const nodes: Node[] = []
  const starts: number[] = []
  let text = ''
  const walk = (node: Node): void => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3 || child.nodeType === 4) {
        nodes.push(child)
        starts.push(text.length)
        text += child.nodeValue ?? ''
      } else if (child.nodeType === 1 && !leftOut.has(((child as Element).localName ?? '').toLowerCase())) {
        walk(child)
      }
    }
  }
  walk(body)
  return { text, nodes, starts, index: new Map(nodes.map((node, i) => [node, i])) }
}

/** The text of a chapter's body with its ruby glosses: what a selection on the page is taken from. */
export const chapterTextWithGlosses = (body: Node): ChapterText => chapterText(body, NEVER_SHOWN)

/**
 * Where a point of the document (a node and an offset, as a range has them) is in the chapter's
 * text. A point between elements, or in text the chapter's text leaves out, is where the next
 * text it holds begins.
 */
export function textOffset(chapter: ChapterText, container: Node, offset: number): number {
  const i = chapter.index.get(container)
  if (i !== undefined) return chapter.starts[i] + Math.min(offset, (container.nodeValue ?? '').length)
  // the next text from that point on, in the order the document is read
  let node: Node | null
  if (container.nodeType === 1 && offset < container.childNodes.length) node = container.childNodes[offset]
  else node = after(container)
  while (node) {
    const at = chapter.index.get(node)
    if (at !== undefined) return chapter.starts[at]
    node = node.firstChild ?? after(node)
  }
  return chapter.text.length
}

/** The point of the document a place in a chapter's text is at (`ending`: as the end of a range, so of the text before it). */
export function pointAt({ starts, nodes }: ChapterText, offset: number, ending = false): [Node, number] | null {
  if (!nodes.length) return null
  let lo = 0
  let hi = starts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (starts[mid] < offset || (!ending && starts[mid] === offset)) lo = mid
    else hi = mid - 1
  }
  return [nodes[lo], Math.max(0, Math.min(offset - starts[lo], (nodes[lo].nodeValue ?? '').length))]
}

/** The node that follows a node and all it holds. */
function after(node: Node): Node | null {
  for (let at: Node | null = node; at; at = at.parentNode) if (at.nextSibling) return at.nextSibling
  return null
}

/** Text as it is kept in a quote: without soft hyphens and such, its spaces one space. */
function tidy(text: string): string {
  return text.replace(INVISIBLE, '').replace(/\s+/g, ' ')
}

/** The first or the last `n` letters of a text (a letter outside the BMP is one letter). */
const head = (text: string, n: number): string => Array.from(text).slice(0, n).join('')
const tail = (text: string, n: number): string => (n > 0 ? Array.from(text).slice(-n).join('') : '')

/** The quote of the chapter's text from `start` to `end`. */
export function quoteAt(chapter: ChapterText, start: number, end: number): TextQuote {
  const { text } = chapter
  // (a space at its ends is the text's around it)
  while (start < end && SPACE.test(text[start])) start++
  while (end > start && SPACE.test(text[end - 1])) end--
  return {
    exact: tidy(text.slice(start, end)).trim(),
    prefix: tail(tidy(text.slice(Math.max(0, start - REACH), start)), QUOTE_CONTEXT),
    suffix: head(tidy(text.slice(end, end + REACH)), QUOTE_CONTEXT)
  }
}

/** The quote of the start of a page: PAGE_QUOTE letters from `start`, and the text on each side. */
export function pageQuoteAt(chapter: ChapterText, start: number): TextQuote {
  const { text } = chapter
  const from = Array.from(tidy(text.slice(start, start + REACH)).trimStart())
  return {
    exact: from.slice(0, PAGE_QUOTE).join('').trimEnd(),
    prefix: tail(tidy(text.slice(Math.max(0, start - REACH), start)), QUOTE_CONTEXT),
    suffix: from.slice(PAGE_QUOTE, PAGE_QUOTE + QUOTE_CONTEXT).join('')
  }
}

const QUOTE_MARKS = /['"‘’‚‛“”„‟′″‹›«»「」『』〝〞〟＂＇]/
const DASHES = /[‐‑‒–—―⸺⸻−─━]/
const SPACE = /\s/
const INVISIBLE_ONE = /[\u00ad\u200b\u200c\u200d\u2060\ufeff]/

/**
 * A letter as two copies of a book are compared: no space (a TXT's lines are put back
 * together, a CJK paragraph has none) and no soft hyphen and such; one kind of quotation mark
 * and of dash; a full-width letter or sign as a narrow one (NFKC); in small letters.
 */
function foldLetter(letter: string): string {
  const code = letter.charCodeAt(0)
  // (most letters of most books: as they are, or in small letters)
  if (code >= 0x4e00 && code <= 0x9fff) return letter
  if (code < 0x80 && /[a-z0-9]/i.test(letter)) return letter.toLowerCase()
  if (SPACE.test(letter) || INVISIBLE_ONE.test(letter)) return ''
  let out = ''
  for (const c of letter.normalize('NFKC')) {
    if (SPACE.test(c) || INVISIBLE_ONE.test(c)) continue
    out += QUOTE_MARKS.test(c) ? '"' : DASHES.test(c) ? '-' : c.toLowerCase()
  }
  return out
}

/** A text as fold() has it, and where each of its letters is in the text. */
export interface FoldedText {
  text: string
  /** the text itself */
  source: string
  /** where the letter each code unit of `text` comes from starts, and ends, in the text */
  from: Int32Array
  to: Int32Array
}

/** A text as two copies of a book are compared in (foldLetter), and where its letters came from. */
export function foldWithPlaces(text: string): FoldedText {
  let out = ''
  const from: number[] = []
  const to: number[] = []
  for (let i = 0; i < text.length; ) {
    const letter = String.fromCodePoint(text.codePointAt(i)!)
    const next = i + letter.length
    const folded = foldLetter(letter)
    for (let k = 0; k < folded.length; k++) {
      from.push(i)
      to.push(next)
    }
    out += folded
    i = next
  }
  return { text: out, source: text, from: Int32Array.from(from), to: Int32Array.from(to) }
}

/** Text as two copies of a book are compared in (foldLetter). */
export function fold(text: string): string {
  let out = ''
  for (const letter of text) out += foldLetter(letter)
  return out
}

/** Letters of a page's start compared with a bookmark's excerpt, at most. */
const PAGE_START_COMPARED = 12

/**
 * Whether a page starts with the words a bookmark's excerpt does (the excerpt went on into the
 * next paragraph: only its start is compared). Too short an excerpt tells nothing.
 */
export function sameStart(pageText: string, excerpt: string): boolean {
  const a = fold(excerpt)
  const b = fold(pageText)
  const n = Math.min(PAGE_START_COMPARED, a.length, b.length)
  return n >= 4 && a.slice(0, n) === b.slice(0, n)
}

/**
 * How sure it is that the words at a CFI are the ones a highlight was made on: the `same`, letter
 * for letter; `nearly` those, so the same in a file that didn't change (in one that did, they
 * may begin a few letters on); partly `alike`, which tells neither way; or `other` words.
 */
export type Held = 'same' | 'nearly' | 'alike' | 'other'

/**
 * How much of a highlight's words are at its CFI, or of the words there in the highlight's, for
 * them to be nearly the same, or alike. (Text of the same length anywhere else in a book has 0.8
 * of them once in 10,000 places, from 8 letters on, and 0.6 of them once in 1,000; "Chapter VII.
 * A Mad Tea-Party" has 0.4 of "Chapter VIII. The Queen's Croquet-Ground".)
 */
const HELD = { nearly: 0.8, nearlyFrom: 8, alike: 0.6 }

/** Letters a line holds, at most. */
const A_LINE = 200

/** How far before a range its line is looked back over: more than a line holds. */
const LINE_BACK = 1000

/** fold(), and whatever a style sheet makes of the letters: capitals (straße: STRASSE), in Greek without their accents. */
const loose = (text: string): string => fold(text.toUpperCase().normalize('NFD').replace(/\p{M}/gu, ''))

const runsOf = (text: string, n: number): Set<string> => new Set(Array.from({ length: Math.max(0, text.length - n + 1) }, (_, i) => text.slice(i, i + n)))

/**
 * How much of a text is in another, in runs of letters: 0 to 1. (Two Chinese characters are a
 * word, three other letters rarely chance; but most such runs of a language are somewhere in a
 * few pages of it: a letter more for each four times as many as a line or two holds.) A row of
 * dashes is in every other: that says nothing.
 */
function shareIn(text: string, other: string): number {
  const n = Math.min((hasHan(text) ? 2 : 3) + Math.max(0, Math.floor(Math.log2(other.length / 100) / 2)), text.length)
  if (!n) return 0
  const [runs, there] = [runsOf(text, n), runsOf(other, n)]
  if (text.length >= HELD.nearlyFrom && runs.size < HELD.nearlyFrom / 2) return 0
  return [...runs].filter((run) => there.has(run)).length / runs.size
}

/**
 * How sure it is that the words a mark is known by are those of a place, both folded alike, by how
 * much of them they share. (The words can have more than the place by a line: see wordsHeld.)
 */
function heldByShare(a: string, b: string): Held {
  const share = Math.max(shareIn(a, b), a.length - b.length < A_LINE ? shareIn(b, a) : 0)
  if (share >= HELD.nearly && Math.min(a.length, b.length) >= HELD.nearlyFrom) return 'nearly'
  return share >= HELD.alike ? 'alike' : 'other'
}

/**
 * Whether the words `shown` when a highlight was made are those of the chapter (with its glosses)
 * from `start` to `end`. They were taken as the browser gives a selection, which is not the
 * range's own text: it leaves out what the page hides (a gloss's parentheses, a printer's page
 * number); starting just after a ruby, it goes back to where that line begins; and it has the
 * letters the page shows (`display`: the book in the other Chinese characters, each text node
 * converted whole, its length kept). So they are read back from the range's end, a text node at
 * a time, past those that aren't in them, to its start or beyond.
 */
export function wordsHeld(shown: string, chapter: ChapterText, start: number, end: number, display?: (text: string) => string): Held {
  const words = loose(shown)
  const { nodes, starts } = chapter
  const piece = (i: number, from: number, to: number): string => {
    const text = nodes[i].nodeValue ?? ''
    return loose((display ? display(text) : text).slice(Math.max(0, from - starts[i]), Math.max(0, to - starts[i])))
  }
  let i = nodes.length - 1
  while (i >= 0 && starts[i] >= end) i--
  let left = words
  let there = ''
  let startsThere = false
  for (; i >= 0 && starts[i] + (nodes[i].nodeValue ?? '').length > start; i--) {
    const text = piece(i, start, end)
    if (!text) continue
    there = text + there
    startsThere = left.endsWith(text)
    if (startsThere) left = left.slice(0, -text.length)
  }
  if (!words || !there) return 'other'
  // (what is left of them, if anything, is that line's text before the range)
  for (let k = i + 1; startsThere && left && k >= 0 && start - starts[k] < LINE_BACK; k--) {
    const text = piece(k, 0, start)
    if (!text) continue
    if (left.endsWith(text)) left = left.slice(0, -text.length)
    else if (text.endsWith(left)) left = ''
  }
  return startsThere && !left ? 'same' : heldByShare(words, there)
}

/**
 * Where a highlight's words are now, letter for letter, when the file changed a little before
 * them: over the text from `start` to `end`, where they were, or no further from it than `reach`
 * letters. Of `several` such places, the one clearly nearest; too few letters are anywhere.
 */
export function slidTo(shown: string, { text, from, to }: FoldedText, start: number, end: number, reach: number): [start: number, end: number] | 'several' | null {
  const words = fold(shown)
  if (words.length < FIND.alone) return null
  const places: [number, number][] = []
  for (let k = text.indexOf(words); k >= 0; k = text.indexOf(words, k + 1)) {
    const place: [number, number] = [from[k], to[k + words.length - 1]]
    if (place[0] < end + reach && place[1] > start - reach) places.push(place)
  }
  const by = ([at]: [number, number]): number => Math.abs(at - start)
  const [first, ...others] = places.sort((a, b) => by(a) - by(b))
  // (in a row of dashes they are at every letter of it)
  const second = others.find((place) => place[0] >= first[1] || place[1] <= first[0])
  return second && by(first) > FIND.nearer * by(second) ? 'several' : (first ?? null)
}

/** The same of a bookmark: whether the page from `start` on is the one its excerpt was taken from (`excerpt`: as one taken there now). */
export function pageHeld(shown: string, chapter: ChapterText, start: number, excerpt: string): Held {
  if (fold(shown) === fold(excerpt)) return 'same'
  const text = chapter.text.slice(start, start + REACH)
  if (sameStart(text, shown)) return 'same'
  // (an excerpt of a few letters tells nothing of another page)
  const words = loose(shown).slice(0, PAGE_QUOTE)
  return words.length < 4 || heldByShare(words, loose(text).slice(0, 2 * words.length)) !== 'other' ? 'alike' : 'other'
}

// ------------------------------------------------------------- finding them again (C1 step 2)

/**
 * The limits of finding a quote's words in a copy of the book where its CFI no longer holds
 * them. A highlight on the wrong words is worse than one that says it can't find its own, so
 * when in doubt, it is not found.
 */
export const FIND = {
  /** words told apart from other words alike only by the text around them: fewer letters than this */
  alone: 8,
  /** the text around words tells something from this many letters on (on one side, or both together)... */
  contextLetters: 12,
  /** ...and is the text that was around them if it agrees this far at least */
  contextAgrees: 0.8,
  /** of two places alike, the one whose text around agrees this much better is taken (likeness)... */
  contextGap: 0.25,
  /** ...or if both agree as well as each other (within so much), the one nearer to where the words were... */
  contextSame: 0.05,
  /** ...if it is this much nearer */
  nearer: 0.5,
  /** words not found as they were are looked for with at most this share of letters changed... */
  errors: 0.2,
  /** ...if they have this many letters at least */
  fuzzyFrom: 12,
  /** more places of the same words in a chapter (a letter, a comma) aren't weighed: not found */
  most: 300
}

/** A place a quote's words were found at: in which of the chapters looked in, and where (text offsets). */
export interface QuoteFound {
  chapter: number
  start: number
  end: number
  /** found with some letters changed */
  fuzzy: boolean
}

interface Place extends Around {
  chapter: number
  /** in the folded text */
  start: number
  end: number
  errors: number
  /** from where the words were, in the text, if that is known */
  distance: number
}

/** How the text around a place agrees with the text a quote had around it: 1 the same, 0 not at all. */
interface Around {
  /** on the whole (0 when the quote has none) */
  context: number
  /** where it agrees best, of what is long enough to tell: a side, or both together; -1 when nothing is */
  agrees: number
}

/** Letters of the scripts that part their words with spaces, and digits. */
const IN_WORD = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}\p{Nd}]/u

/** Whether two letters, one after the other, are in one word. */
const joined = (a: string | undefined, b: string | undefined): boolean => IN_WORD.test(a ?? '') && IN_WORD.test(b ?? '')

/**
 * How many letters of the text beside a quote's words are beside a place, both read from the
 * words outward: those it has, less the letters put in, left out or changed (edit distance).
 */
function lettersBeside(text: string, beside: string): number {
  const room = Math.min(text.length, beside.length + 8)
  let row = Array.from({ length: room + 1 }, (_, i) => i)
  for (let i = 1; i <= beside.length; i++) {
    const next = [i]
    for (let j = 1; j <= room; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (beside[i - 1] === text[j - 1] ? 0 : 1)))
    row = next
  }
  return beside.length - Math.min(beside.length, ...row)
}

const backwards = (text: string): string => text.split('').reverse().join('')

/**
 * How far the text around a place agrees with the quote's prefix and suffix. A few letters agree
 * by chance: at a chapter's start or end, where a side has only those, they tell nothing alone.
 */
function around(text: string, start: number, end: number, prefix: string, suffix: string): Around {
  const before = lettersBeside(backwards(text.slice(Math.max(0, start - prefix.length - 8), start)), backwards(prefix))
  const after = lettersBeside(text.slice(end, end + suffix.length + 8), suffix)
  const both = prefix.length + suffix.length
  const telling = ([[before, prefix.length], [after, suffix.length], [before + after, both]] as const).filter(([, letters]) => letters >= FIND.contextLetters)
  return {
    context: both ? (before + after) / both : 0,
    agrees: Math.max(-1, ...telling.map(([agreeing, letters]) => agreeing / letters))
  }
}

/**
 * Whether a quote's words are in a chapter from `start` to `end` (a page's: from `start` on), with
 * the text that was around them: a letter, or a line of a refrain, is in many places. `here`: it
 * was found there before, in this very copy, where a few of its letters may be changed.
 */
export function isAt(quote: TextQuote, chapter: ChapterText, start: number, end: number, { page, here }: { page?: boolean; here?: boolean }): boolean {
  const there = page ? pageQuoteAt(chapter, start) : quoteAt(chapter, start, end)
  const exact = fold(quote.exact)
  const words = fold(there.exact)
  const same = page ? words.startsWith(exact) : words === exact
  if (here) return same || heldByShare(exact, words) !== 'other'
  if (!same) return false
  const [prefix, suffix, before, after] = [quote.prefix, quote.suffix, there.prefix, there.suffix].map(fold)
  const { agrees } = around(before + exact + after, before.length, before.length + exact.length, prefix, suffix)
  return agrees < 0 ? exact.length >= FIND.alone || (before === prefix && after === suffix) : agrees >= FIND.contextAgrees
}

/** One place of each group of places that overlap: the one whose context agrees best. */
function apart(places: Place[]): Place[] {
  const sorted = [...places].sort((a, b) => a.chapter - b.chapter || a.start - b.start)
  const out: Place[] = []
  for (const p of sorted) {
    const last = out[out.length - 1]
    if (last && last.chapter === p.chapter && p.start < last.end) {
      if (p.errors < last.errors || (p.errors === last.errors && p.context > last.context)) out[out.length - 1] = p
    } else out.push(p)
  }
  return out
}

/**
 * How well the text around a place agrees, to tell it from others: on the whole, and on its better
 * side. (An edition changes the text on one side of the words, and leaves the other as it was;
 * the lines of a refrain are half alike on both.)
 */
const likeness = (p: Place): number => p.context + p.agrees

/**
 * The one place of several the words must be at: the best agreeing by the text around them, by
 * a clear margin; or, among those agreeing the same (a passage there twice), the one clearly
 * nearest where the words were. None when they can't be told apart.
 */
function choose(places: Place[]): Place | null {
  if (places.length <= 1) return places[0] ?? null
  const ranked = [...places].sort((a, b) => a.errors - b.errors || likeness(b) - likeness(a))
  const [best, second] = ranked
  if (best.errors < second.errors || likeness(best) - likeness(second) >= FIND.contextGap) return best
  const alike = ranked.filter((p) => p.errors === best.errors && likeness(best) - likeness(p) < FIND.contextGap)
  if (alike.some((p) => likeness(best) - likeness(p) > FIND.contextSame)) return null
  const near = [...alike].sort((a, b) => a.distance - b.distance)
  if (Number.isFinite(near[0].distance) && near[0].distance <= FIND.nearer * near[1].distance) return near[0]
  return null
}

/**
 * Where a quote's words are in some chapters of a copy of the book (their folded texts), and
 * where they were expected in each (a text offset, or undefined): as they were, where the text
 * around them agrees; failing that, with a few letters changed (`fuzzy`), where it agrees too.
 * A quote with too little text around it to tell by (none, for a highlight made before quotes
 * were kept) is not found so: some chapters say nothing of the others (placing.ts).
 */
export function findQuote(
  quote: TextQuote,
  chapters: FoldedText[],
  expected: (number | undefined)[],
  options: { fuzzy: boolean }
): QuoteFound | null {
  const exact = fold(quote.exact)
  const prefix = fold(quote.prefix)
  const suffix = fold(quote.suffix)
  if (!exact) return null
  const distance = (chapter: number, start: number): number => {
    const at = expected[chapter]
    return at === undefined ? Infinity : Math.abs(chapters[chapter].from[start] - at)
  }
  const found = (p: Place): QuoteFound => {
    const { from, to } = chapters[p.chapter]
    return { chapter: p.chapter, start: from[p.start], end: to[p.end - 1], fuzzy: p.errors > 0 }
  }
  if (prefix.length + suffix.length < FIND.contextLetters) return null

  // a word they start or end with starts or ends there too: "come" is not in "comes"
  const cut = [joined(quote.prefix.at(-1), quote.exact[0]), joined(quote.exact.at(-1), quote.suffix[0])]
  const places: Place[] = []
  for (const [chapter, { text, source, from, to }] of chapters.entries()) {
    for (let k = text.indexOf(exact), n = 0; k >= 0; k = text.indexOf(exact, k + 1)) {
      const [start, end] = [from[k], to[k + exact.length - 1]]
      // (the letter before a letter or two, or the one after, is the same there: few places are left to weigh)
      if (exact.length < 3 && (!prefix || text[k - 1] !== prefix.at(-1)) && (!suffix || text[k + exact.length] !== suffix[0])) continue
      if (joined(source[start - 1], source[start]) !== cut[0] || joined(source[end - 1], source[end]) !== cut[1]) continue
      if (++n > FIND.most) return null
      places.push({ chapter, start: k, end: k + exact.length, errors: 0, ...around(text, k, k + exact.length, prefix, suffix), distance: distance(chapter, k) })
    }
  }
  if (places.length) {
    // (the same words elsewhere, the passage itself gone, are not its words)
    const best = choose(places)
    return best && best.agrees >= FIND.contextAgrees ? found(best) : null
  }
  if (!options.fuzzy || exact.length < FIND.fuzzyFrom) return null
  const most = Math.floor(exact.length * FIND.errors)
  const fuzzy: Place[] = []
  chapters.forEach(({ text }, chapter) => {
    for (const m of search(text, exact, most)) {
      const by = around(text, m.start, m.end, prefix, suffix)
      // (found with letters changed: only where the text around it agrees)
      if (by.agrees < FIND.contextAgrees) continue
      fuzzy.push({ chapter, start: m.start, end: m.end, errors: m.errors, ...by, distance: distance(chapter, m.start) })
    }
  })
  const best = choose(apart(fuzzy))
  return best ? found(best) : null
}
