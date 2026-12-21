// The words a highlight or a bookmark is on, kept beside its CFI (C1). A CFI says where they are
// in the book file it was made in; another copy of the book (a new edition, another PC's file),
// or a new version of our conversion of a TXT, MOBI or FB2, can hold other words there. The
// quote says what they are, so that it can be told, and they can be found again.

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

const QUOTE_MARKS = /['"‘’‚‛“”„‟′″‹›«»「」『』〝〞〟＂＇]/g
const DASHES = /[‐‑‒–—―⸺⸻−─━]/g

/**
 * Text as two copies of a book are compared in: without spaces (a TXT's lines are put back
 * together, a CJK paragraph has none), soft hyphens and such; one kind of quotation mark and
 * of dash; full-width letters and signs as narrow ones (NFKC); in small letters.
 */
export function fold(text: string): string {
  return text.normalize('NFKC').replace(INVISIBLE, '').replace(/\s+/g, '').replace(QUOTE_MARKS, '"').replace(DASHES, '-').toLowerCase()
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
