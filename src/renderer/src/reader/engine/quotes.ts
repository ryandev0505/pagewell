// The words a highlight or a bookmark is on, kept beside its CFI (C1). A CFI says where they are
// in the book file it was made in; another copy of the book (a new edition, another PC's file),
// or a new version of our conversion of a TXT, MOBI or FB2, can hold other words there. The
// quote says what they are, so that it can be told, and they can be found again.

import search from 'approx-string-match'
import type { TextQuote } from '@shared/types'

/** Letters of the text kept on each side of a quote. */
export const QUOTE_CONTEXT = 32

/** Letters a bookmark keeps of the start of its page. */
export const PAGE_QUOTE = 40

/** How far a quote's context is looked for: enough for QUOTE_CONTEXT letters among spaces. */
const REACH = QUOTE_CONTEXT * 8

/** What the text of a line doesn't hold: a ruby gloss (read in the page's own line), what isn't drawn. */
const LEFT_OUT: ReadonlySet<string> = new Set(['rt', 'rp', 'script', 'style', 'noscript', 'template'])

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
export function chapterText(body: Node): ChapterText {
  const nodes: Node[] = []
  const starts: number[] = []
  let text = ''
  const walk = (node: Node): void => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3 || child.nodeType === 4) {
        nodes.push(child)
        starts.push(text.length)
        text += child.nodeValue ?? ''
      } else if (child.nodeType === 1 && !LEFT_OUT.has(((child as Element).localName ?? '').toLowerCase())) {
        walk(child)
      }
    }
  }
  walk(body)
  return { text, nodes, starts, index: new Map(nodes.map((node, i) => [node, i])) }
}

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
  return { text: out, from: Int32Array.from(from), to: Int32Array.from(to) }
}

/** Text as two copies of a book are compared in (foldLetter). */
export function fold(text: string): string {
  let out = ''
  for (const letter of text) out += foldLetter(letter)
  return out
}

/** Whether two texts are the same words, as fold() compares them. */
export const sameWords = (a: string, b: string): boolean => fold(a) === fold(b)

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

// ------------------------------------------------------------- finding them again (C1 step 2)

/**
 * The limits of finding a quote's words in a copy of the book where its CFI no longer holds
 * them. A highlight on the wrong words is worse than one that says it can't find its own, so
 * when in doubt, it is not found.
 */
export const FIND = {
  /** words told apart from other words alike only by the text around them: fewer letters than this */
  alone: 8,
  /** what the text on each side must agree in, at least, for words alike to be told apart by it */
  contextGap: 0.25,
  /** words not found as they were are looked for with at most this share of letters changed... */
  errors: 0.2,
  /** ...if they have this many letters at least... */
  fuzzyFrom: 12,
  /** ...and the text before or after them agrees this far at least */
  fuzzyContext: 0.5,
  /** of two places alike, the nearer to where the words were is taken if it is this much nearer */
  nearer: 0.5,
  /** at most this many places of the same words are weighed in a chapter */
  most: 100
}

/** A place a quote's words were found at: in which of the chapters looked in, and where (text offsets). */
export interface QuoteFound {
  chapter: number
  start: number
  end: number
  /** found with some letters changed */
  fuzzy: boolean
}

interface Place {
  chapter: number
  /** in the folded text */
  start: number
  end: number
  errors: number
  /** how far the text on each side agrees with the quote's, on the whole: 0 to 1, or -1 when it has none */
  context: number
  /** ...on the side that agrees better */
  agrees: number
  /** from where the words were, in the text, if that is known */
  distance: number
}

/** How far a text agrees with a short one: 1 the same, 0 not at all (approximate matching). */
function agreement(text: string, short: string): number {
  if (!short) return -1
  if (!text) return 0
  const best = search(text, short, short.length)
  const errors = best.length ? Math.min(...best.map((m) => m.errors)) : short.length
  return 1 - errors / short.length
}

/** How far the text around a place agrees with the quote's prefix and suffix: on the whole, and on the better side. */
function contextAt(text: string, start: number, end: number, prefix: string, suffix: string): { context: number; agrees: number } {
  const before = agreement(text.slice(Math.max(0, start - prefix.length - 8), start), prefix)
  const after = agreement(text.slice(end, end + suffix.length + 8), suffix)
  const known = [before, after].filter((x) => x >= 0)
  if (!known.length) return { context: -1, agrees: -1 }
  return { context: known.reduce((a, b) => a + b, 0) / known.length, agrees: Math.max(...known) }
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
 * The one place of several the words must be at: the best agreeing by the text around them,
 * by a clear margin; or, among those agreeing alike, the one clearly nearest where the words
 * were. None when they can't be told apart.
 */
function choose(places: Place[]): Place | null {
  if (places.length <= 1) return places[0] ?? null
  const ranked = [...places].sort((a, b) => a.errors - b.errors || b.context - a.context)
  const [best, second] = ranked
  if (best.errors < second.errors || best.context - second.context >= FIND.contextGap) return best
  const alike = ranked.filter((p) => p.errors === best.errors && best.context - p.context < FIND.contextGap)
  const near = [...alike].sort((a, b) => a.distance - b.distance)
  if (Number.isFinite(near[0].distance) && near[0].distance <= FIND.nearer * near[1].distance) return near[0]
  return null
}

/**
 * Where a quote's words are in some chapters of a copy of the book (their folded texts), and
 * where they were expected in each (a text offset, or undefined). As they were; failing that,
 * with a few letters changed (`fuzzy`), where the text around them agrees too. `strict`: only as
 * they were, and only if they are there once (a quote without the text around it).
 */
export function findQuote(
  quote: TextQuote,
  chapters: FoldedText[],
  expected: (number | undefined)[],
  options: { fuzzy: boolean; strict?: boolean }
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

  const places: Place[] = []
  chapters.forEach(({ text }, chapter) => {
    for (let k = text.indexOf(exact), n = 0; k >= 0 && n < FIND.most; k = text.indexOf(exact, k + 1), n++) {
      places.push({ chapter, start: k, end: k + exact.length, errors: 0, ...contextAt(text, k, k + exact.length, prefix, suffix), distance: distance(chapter, k) })
    }
  })
  if (options.strict) return places.length === 1 && exact.length >= FIND.alone ? found(places[0]) : null
  if (places.length) {
    const best = choose(places)
    if (!best) return null
    // The text around them agrees, where there is some (the same words elsewhere, the passage
    // itself gone, are not its words); a few letters are told only by it.
    if (best.agrees >= 0 ? best.agrees < FIND.fuzzyContext : exact.length < FIND.alone) return null
    return found(best)
  }
  if (!options.fuzzy || exact.length < FIND.fuzzyFrom) return null
  const most = Math.floor(exact.length * FIND.errors)
  const fuzzy: Place[] = []
  chapters.forEach(({ text }, chapter) => {
    for (const m of search(text, exact, most)) {
      const around = contextAt(text, m.start, m.end, prefix, suffix)
      // (found with letters changed: only where the text around it agrees)
      if (around.agrees < FIND.fuzzyContext) continue
      fuzzy.push({ chapter, start: m.start, end: m.end, errors: m.errors, ...around, distance: distance(chapter, m.start) })
    }
  })
  const best = choose(apart(fuzzy))
  return best ? found(best) : null
}
