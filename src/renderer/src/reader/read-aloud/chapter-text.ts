/**
 * Read aloud: a chapter's text as the page shows it (in the other characters, when the
 * book is shown so), in blocks and sentences, each sentence a range of the page. The page
 * is only read: nothing in it changes.
 */

import { SOFT_BREAK_ATTR, WRAPPED_ATTR } from '../chinese-paragraphs'
import { isNoteMark, linkKind } from '../engine/notes'
import { pictureInitial } from '../engine/picture-initials'
import { joinPieces, LINE_BREAK, splitSentences } from './sentences'

/** A paragraph, a heading, a list item: text read in one breath. */
export interface Block {
  /** the text as it is read */
  text: string
  /** for each character of text, the piece it came from: an index into nodes */
  piece: Int32Array
  /** for each character of text, its offset in that piece */
  offset: Int32Array
  /** the text nodes the block's text is in (null: a line break, read as a space or a rest, or a letter that is a picture) */
  nodes: (Text | null)[]
}

export interface Sentence {
  block: number
  /** where it starts and ends in its block's text */
  start: number
  end: number
}

export interface ChapterText {
  /** the chapter's place in the book's spine */
  section: number
  document: Document
  blocks: Block[]
  sentences: Sentence[]
  /** Project Gutenberg's licence starts in this chapter: the book's own text ends here */
  endsBook: boolean
}

const EPUB_NS = 'http://www.idpf.org/2007/ops'
/** elements whose text is not read: ruby's readings, code, pictures and forms */
const UNREAD = new Set([
  'rt', 'rp', 'rtc', 'script', 'style', 'noscript', 'template', 'svg', 'math', 'img', 'audio', 'video', 'object', 'iframe',
  'canvas', 'select', 'textarea', 'input', 'button'
])
/** notes (read where they are linked from, not in the middle of the text) and page numbers */
const UNREAD_ROLES = /\b(footnote|endnote|endnotes|rearnote|rearnotes|doc-footnote|doc-endnote|doc-endnotes|pagebreak|doc-pagebreak)\b/
/** Project Gutenberg's last line, which starts its licence: the book's text ends before it */
const GUTENBERG_END = /^\*{3}\s*end of (the|this) project gutenberg/i

/** elements of a line of text that a float makes into blocks (a drop cap): their text stays the paragraph's */
const FLOATED_INLINE = new Set(['span', 'b', 'i', 'em', 'strong', 'small', 'a', 'font'])

/**
 * Whether an element's text is a block of its own (a paragraph, a heading, a list item) or
 * part of the block round it. A drop cap, a span floated to the left (<span style="float:
 * left">T</span>he), is shown as a block but read as the first letter of its word.
 */
export function startsBlock(tag: string, display: string, float: string): boolean {
  if (display.startsWith('inline') || display.startsWith('ruby') || display === 'contents') return false
  return float === 'none' || !FLOATED_INLINE.has(tag)
}

/**
 * Whether raised text is the number of a note, left unread: marked up as a reference to a
 * note, or a note's mark (1, [2], *) in a link. Raised text of the text's own, as the e of
 * XIXe or the 2 of m², is read.
 */
export function isNoteSup(text: string, roles: string, linked: boolean): boolean {
  if (/\b(noteref|doc-noteref)\b/.test(roles)) return true
  return linked && isNoteMark(text)
}

function roles(el: Element): string {
  const type = el.getAttributeNS(EPUB_NS, 'type') ?? el.getAttribute('epub:type') ?? ''
  return `${type} ${el.getAttribute('role') ?? ''}`.toLowerCase()
}

/** Reads the text of a chapter on the screen. */
export function readChapter(doc: Document, section: number): ChapterText {
  const chapter: ChapterText = { section, document: doc, blocks: [], sentences: [], endsBook: false }
  const body = doc.body
  const win = doc.defaultView
  if (!body || !win) return chapter
  const styles = new Map<Element, CSSStyleDeclaration>()
  const style = (el: Element): CSSStyleDeclaration => {
    let s = styles.get(el)
    if (!s) {
      s = win.getComputedStyle(el)
      styles.set(el, s)
    }
    return s
  }
  const blockOf = new Map<Element, Element>()
  /** the paragraph (or other block) an element's text is part of */
  const blockElement = (el: Element): Element => {
    const known = blockOf.get(el)
    if (known) return known
    let block: Element = body
    for (let e: Element | null = el; e && e !== body; e = e.parentElement) {
      const s = style(e)
      if (startsBlock(e.localName, s.display, s.cssFloat || 'none')) {
        block = e
        break
      }
    }
    blockOf.set(el, block)
    return block
  }
  let current: { el: Element; pieces: string[]; nodes: (Text | null)[] } | null = null
  /** the letter a picture is, at the head of a word of its paragraph */
  const initial = (el: Element): string => {
    if (el.localName !== 'img' || !el.parentElement) return ''
    const block = blockElement(el.parentElement)
    const before = (): string => (current?.el === block ? current.pieces.join('') : '')
    return pictureInitial(el, (text) => !!text.parentElement && blockElement(text.parentElement) === block, before)
  }
  /** whether an element (and all in it) is left unread: hidden, off the page, a note or a page number */
  const unread = (el: Element): boolean => {
    if (UNREAD.has(el.localName) && !initial(el)) return true
    if (el.getAttribute('aria-hidden') === 'true' || el.id === 'pg-header') return true
    if (UNREAD_ROLES.test(roles(el))) return true
    // the number of a note: a link to it, or raised text marked as one
    if (el.localName === 'a' && el.hasAttribute('href') && linkKind(el) !== 'jump') return true
    if (el.localName === 'sup' && isNoteSup(el.textContent ?? '', roles(el), !!el.closest('a[href]') || !!el.querySelector('a[href]'))) {
      return true
    }
    const s = style(el)
    if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse') return true
    if (s.position === 'absolute' || s.position === 'fixed') {
      // kept for screen readers and moved off the page (or clipped to a pixel)
      const r = el.getBoundingClientRect()
      if (r.right <= 0 || r.bottom <= 0 || (r.width <= 1 && r.height <= 1)) return true
    }
    return false
  }

  const wrapped = doc.documentElement.hasAttribute(WRAPPED_ATTR)
  const flush = (): void => {
    if (!current) return
    const { pieces, nodes } = current
    current = null
    const joined = joinPieces(pieces, wrapped)
    if (!joined.text) return
    if (GUTENBERG_END.test(joined.text)) {
      chapter.endsBook = true
      return
    }
    chapter.blocks.push({ ...joined, nodes })
  }
  /** Puts one more piece in the text of the block an element is in (`within`), or of the one being read. */
  const add = (piece: string, node: Text | null, within?: Element): void => {
    const block = within ? blockElement(within) : current?.el
    if (!block) return
    if (current?.el !== block) flush()
    current ??= { el: block, pieces: [], nodes: [] }
    current.pieces.push(piece)
    current.nodes.push(node)
  }

  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => {
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT
      const el = node as Element
      if (el.id === 'pg-footer') return NodeFilter.FILTER_ACCEPT
      if (unread(el)) return NodeFilter.FILTER_REJECT
      return el.localName === 'br' || el.localName === 'img' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
    }
  })
  for (let node = walker.nextNode(); node && !chapter.endsBook; node = walker.nextNode()) {
    if (node.nodeType !== Node.TEXT_NODE) {
      const el = node as Element
      if (el.id === 'pg-footer') {
        flush()
        chapter.endsBook = true
        break
      }
      if (el.localName === 'img') add(initial(el), null, el.parentElement!)
      // a line break: a space between the lines, where one only wraps prose
      else add(el.hasAttribute(SOFT_BREAK_ATTR) ? ' ' : LINE_BREAK, null)
      continue
    }
    const text = node as Text
    if (!text.data) continue
    if (text.parentElement) add(text.data, text, text.parentElement)
  }
  if (!chapter.endsBook) flush()

  chapter.blocks.forEach((block, b) => {
    for (const s of splitSentences(block.text)) chapter.sentences.push({ block: b, start: s.start, end: s.end })
  })
  return chapter
}

/** A stretch of a block's text on the page, or null when it has nothing on the page. */
export function blockRange(chapter: ChapterText, b: number, start: number, end: number): Range | null {
  const block = chapter.blocks[b]
  if (!block) return null
  let s = Math.max(0, start)
  let e = Math.min(block.text.length, end) - 1
  // a line break has no text node: begin and end on characters that do
  while (s <= e && !block.nodes[block.piece[s]]) s++
  while (e >= s && !block.nodes[block.piece[e]]) e--
  if (s > e) return null
  const first = block.nodes[block.piece[s]]!
  const last = block.nodes[block.piece[e]]!
  if (!first.isConnected || !last.isConnected) return null
  try {
    const range = chapter.document.createRange()
    range.setStart(first, block.offset[s])
    range.setEnd(last, Math.min(last.length, block.offset[e] + 1))
    return range
  } catch {
    return null
  }
}

/** A sentence on the page. */
export function sentenceRange(chapter: ChapterText, i: number): Range | null {
  const s = chapter.sentences[i]
  return s ? blockRange(chapter, s.block, s.start, s.end) : null
}

/** The text of a sentence as it is read. */
export function sentenceText(chapter: ChapterText, i: number): string {
  const s = chapter.sentences[i]
  return s ? chapter.blocks[s.block].text.slice(s.start, s.end) : ''
}

/**
 * The sentence a point of the page is in, or the first after it: the first sentence that does
 * not end before the point, nor at it (where the next Chinese sentence begins, with no space
 * between). sentences.length when every sentence ends before it.
 */
export function sentenceAt(chapter: ChapterText, node: Node, offset: number): number {
  let lo = 0
  let hi = chapter.sentences.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    const range = sentenceRange(chapter, mid)
    let endsBefore = false
    try {
      endsBefore = !!range && (range.comparePoint(node, offset) > 0 || (range.endContainer === node && range.endOffset === offset))
    } catch {
      endsBefore = false
    }
    if (endsBefore) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * Whether the chapter's text is still on the page. A new layout puts another document in the
 * chapter's place: the text stays in the old one, which no window shows any more.
 */
export function isLive(chapter: ChapterText): boolean {
  const first = chapter.blocks[0]?.nodes.find((n) => n)
  return !!chapter.document.defaultView && !!first?.isConnected && first.ownerDocument === chapter.document
}
