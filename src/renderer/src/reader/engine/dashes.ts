/**
 * A dash keeps to the word before it, as a book in English is set: a line may break after a
 * dash, never before one ("barely twenty— | and it was soon done", not "barely twenty |
 * —and"). A browser breaks on either side of an em dash, and after the space before a
 * spaced dash, so a line could start with one.
 *
 * - An em dash set close (twenty—and) gets a word joiner (U+2060) before it; one a quotation
 *   follows (said—“No”) gets a zero-width space after it too, where a browser lets no line
 *   break either. That puts characters into the text: CFIs leave out the ones put in
 *   (epub-patches.ts, as they do soft hyphens), so positions, highlights and bookmarks are
 *   where they were.
 * - The space before a spaced dash (twenty – and, twenty — and) becomes a no-break space, a
 *   character for a character, so nothing moves.
 *
 * A dash that opens a paragraph, one that belongs to the word after it (Millcote, ——shire),
 * one beside Chinese, Japanese or Korean text (網兒——好大面皮, set as a Chinese book sets it,
 * in a book that does not say it is in Chinese as well), and a book's own joiners (Standard
 * Ebooks put one before each em dash) are left as they are.
 */
import { SKIP_TAGS } from './hyphenation'

const WORD_JOINER = '\u2060'
const ZERO_WIDTH_SPACE = '\u200b'
const NO_BREAK_SPACE = '\u00a0'
/** Quotation marks that open a quotation (a straight one may close one as well) */
const OPENING_QUOTES = '\u201c\u2018'

/** Dashes a browser lets a line start with when one is set close to the word before it (Unicode line break class B2). */
const CLOSE_DASHES = '\u2014\u2e3a\u2e3b'
/** Dashes set with a space on either side, as an em or an en rule. */
const SPACED_DASHES = '\u2014\u2013\u2e3a\u2e3b'
/** A character no line breaks after (a no-break space, a joiner, another dash of the run): a dash after one is already held. */
const HOLDS = /[\u00a0\u202f\u2007\u2011\u2060\ufeff\u2014\u2e3a\u2e3b]/
/** White space a browser may break a line at. */
const BREAKING_SPACE = /[ \t\n\r\f]/
const ANY_DASH = /[\u2013\u2014\u2e3a\u2e3b]/
/** What may follow a spaced dash: a space, the end of the paragraph, or a mark that closes what went before. */
const AFTER_SPACED = /^$|^[\s\u00a0”’"'»›)\]}.,;:!?]/
/** Chinese, Japanese and Korean text: its characters, and the punctuation set among them (「」，、). */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\u3000-\u303f\ufe30-\ufe4f\uff00-\uffef]/u

/**
 * Whether Chinese, Japanese or Korean text is beside a run of `text` from `start` up to `end`:
 * in the two characters before it or the two after it (“——” and 「——」 among Chinese), in this
 * text or the paragraph's beside it.
 */
function besideCjk(text: string, start: number, end: number, before: string, after: string): boolean {
  const left = (before + text.slice(0, start)).slice(-2)
  const right = (text.slice(end) + after).slice(0, 2)
  return CJK.test(left + right)
}

/** The end of the run of dashes that starts at `i`. */
function dashRunEnd(text: string, i: number): number {
  let end = i
  while (end < text.length && ANY_DASH.test(text[end])) end++
  return end
}

/**
 * `text` with each dash held to the word before it (see the module's comment), and the
 * offsets in the result of the characters put in. `before` and `after`: the paragraph's
 * text before and after `text` (in the text nodes beside it), '' at its start and its end.
 */
export function holdDashes(text: string, before = '', after = ''): { text: string; inserted: number[] } {
  if (!ANY_DASH.test(text)) return { text, inserted: [] }
  let out = ''
  let from = 0
  let changed = false
  const inserted: number[] = []
  const insert = (at: number, char: string): void => {
    out += text.slice(from, at)
    inserted.push(out.length)
    out += char
    from = at
    changed = true
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (OPENING_QUOTES.includes(c)) {
      // a quotation after a dash set close to a word: the line may break between them
      let run = i
      while (run > 0 && CLOSE_DASHES.includes(text[run - 1])) run--
      const word = run > 0 ? text[run - 1] : before.slice(-1)
      if (run < i && word && !BREAKING_SPACE.test(word) && !besideCjk(text, run, i, before, after)) insert(i, ZERO_WIDTH_SPACE)
      continue
    }
    if (!SPACED_DASHES.includes(c)) continue
    const prev = i > 0 ? text[i - 1] : before.slice(-1)
    if (!prev) continue // the paragraph starts with it
    if (BREAKING_SPACE.test(prev)) {
      // a spaced dash: the space before it no longer breaks (a run of white space shows as
      // one space: the rest of it becomes word joiners, a character for a character)...
      let start = i
      while (start > 0 && BREAKING_SPACE.test(text[start - 1])) start--
      const word = start > 0 ? text[start - 1] : before.slice(-1)
      // (white space in the node before as well, or nothing: the paragraph starts with it)
      if (start === i || !word || BREAKING_SPACE.test(word)) continue
      // ...unless the dash belongs to the word after it (——shire), or is set among Chinese
      const end = dashRunEnd(text, i)
      if (!AFTER_SPACED.test(end < text.length ? text[end] : after.slice(0, 1))) continue
      if (besideCjk(text, start, end, before, after)) continue
      out += text.slice(from, start) + WORD_JOINER.repeat(i - start - 1) + NO_BREAK_SPACE
      from = i
      changed = true
    } else if (CLOSE_DASHES.includes(c) && !HOLDS.test(prev) && !besideCjk(text, i, dashRunEnd(text, i), before, after)) {
      insert(i, WORD_JOINER)
    }
  }
  return changed ? { text: out + text.slice(from), inserted } : { text, inserted }
}

/** The characters holdDocumentDashes put into a text node, by their offsets in it. */
const added = new WeakMap<Text, readonly number[]>()

/** Offsets of the characters this reader put into a text node (not the book's): CFIs do not count them. */
export function insertedIn(node: Node): readonly number[] | undefined {
  return added.get(node as Text)
}

/** The blocks a paragraph's text runs on in: the text beside a dash is looked for in the same one. */
const BLOCK = 'p, div, li, dd, dt, td, th, blockquote, figcaption, caption, section, h1, h2, h3, h4, h5, h6, body'

/** A text node of a chapter, in order: its text, its paragraph, and whether it is left as it is (code). */
export interface TextPiece {
  text: string
  block: unknown
  kept?: boolean
}

/**
 * The dashes of a chapter's text nodes held (holdDashes), each node with the text beside it
 * in its paragraph: none past code, which is left as it is (the dash after <code>ls</code>
 * is not held to it), nor past the paragraph's end. Null for a node left as it was.
 */
export function holdPieces(pieces: readonly TextPiece[]): ({ text: string; inserted: number[] } | null)[] {
  const beside = (k: number, block: unknown): string => {
    const other = pieces[k]
    return other && !other.kept && other.block === block ? other.text : ''
  }
  return pieces.map(({ text, block, kept }, k) => {
    if (kept || !ANY_DASH.test(text)) return null
    const held = holdDashes(text, beside(k - 1, block).slice(-2), beside(k + 1, block).slice(0, 2))
    return held.text === text ? null : held
  })
}

/** Holds the dashes of a content document to the words before them (once). */
export function holdDocumentDashes(doc: Document): void {
  const body = doc.body
  if (!body || body.hasAttribute('data-folio-dashes')) return
  body.setAttribute('data-folio-dashes', '')
  const nodes: Text[] = []
  const pieces: TextPiece[] = []
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (!n.data) continue
    let kept = false
    for (let el = n.parentElement; el && el !== body && !kept; el = el.parentElement) kept = SKIP_TAGS.has(el.tagName.toUpperCase())
    nodes.push(n)
    pieces.push({ text: n.data, block: n.parentElement?.closest(BLOCK) ?? null, kept })
  }
  holdPieces(pieces).forEach((held, k) => {
    if (!held) return
    nodes[k].data = held.text
    if (held.inserted.length) added.set(nodes[k], held.inserted)
  })
}
