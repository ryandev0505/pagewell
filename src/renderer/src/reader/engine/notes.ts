/**
 * Notes: a link in a book's text that points at a footnote or an endnote shows the note
 * over the page instead of leaving the page for it.
 */

import { stripSoftHyphens } from './hyphenation'

const EPUB_NS = 'http://www.idpf.org/2007/ops'

/**
 * A piece of a note, ready to show: text, or one of a few known elements with its pieces.
 * The app draws the note from these, so none of the book's own markup reaches its page.
 */
export type NoteNode = string | { tag: NoteTag; children: NoteNode[] }
export type NoteTag = 'p' | 'blockquote' | 'div' | 'em' | 'i' | 'b' | 'strong' | 'sup' | 'sub' | 'cite' | 'q' | 'ruby' | 'rt' | 'rp' | 'br' | 'small' | 'u' | 's'

/** An element's EPUB and ARIA roles: epub:type and role, in lower case. */
function roles(el: Element | null): string {
  if (!el) return ''
  const type = el.getAttributeNS(EPUB_NS, 'type') ?? el.getAttribute('epub:type') ?? ''
  return `${type} ${el.getAttribute('role') ?? ''}`.toLowerCase()
}

const NOTE_ROLE = /\b(footnote|endnote|rearnote|doc-footnote|doc-endnote)\b/
const NOTEREF_ROLE = /\b(noteref|doc-noteref)\b/
const BACKLINK_ROLE = /\b(backlink|doc-backlink)\b/
/** a link back to the text: ↩ and its kin, with or without a variation selector */
const RETURN_MARK = /^[\s︎️]*[↩↑⏎↵←⮌⤴^][\s︎️]*$/

/**
 * Whether a link's text is a reference mark, as books without EPUB's note markup have
 * them (Project Gutenberg: [1]): a number, a small letter or a symbol, alone or in
 * brackets, or 註 and 注 with a number. (A capital is a chapter's number: I, V, X.)
 */
export function isNoteMark(text: string): boolean {
  const mark = text.replace(/\s+/g, '')
  if (!mark || mark.length > 8) return false
  const inner = mark.replace(/^[[(（〔【［]/, '').replace(/[\])）〕】］]$/, '')
  return /^(\d{1,4}|[*†‡§¶‖#]{1,3}|[a-z]|[ivxlc]{2,6}|[①-⑳㊀-㊉⑴-⒇]|[註注][\d一二三四五六七八九十百]{0,4}|[一二三四五六七八九十百]{1,3})$/.test(inner)
}

const BLOCK = 'li, aside, dd, td, blockquote, p, div, section'

/** Whether a link is the first thing in its block: the label of a note, which links back to the text. */
function startsItsBlock(anchor: Element): boolean {
  const block = anchor.closest(BLOCK)
  if (!block) return false
  const before = block.ownerDocument.createRange()
  before.setStart(block, 0)
  before.setEndBefore(anchor)
  return before.toString().trim() === ''
}

/** How a link in the text is taken: 'note' shows what it points at, 'jump' goes there. */
export function linkKind(anchor: Element): 'note' | 'mark' | 'jump' {
  const role = roles(anchor)
  if (BACKLINK_ROLE.test(role)) return 'jump'
  if (NOTEREF_ROLE.test(role)) return 'note'
  const text = anchor.textContent ?? ''
  if (RETURN_MARK.test(text)) return 'jump'
  const raised = !!anchor.closest('sup') || !!anchor.querySelector('sup')
  if ((raised || isNoteMark(text)) && text.trim().length <= 8 && !startsItsBlock(anchor)) return 'mark'
  return 'jump'
}

/**
 * Marks a link that opens a note (markNoteLinks): the reader's CSS sets it as a book's note
 * mark. Its value is "digits" for a mark of one or two figures, set upright in vertical lines.
 */
export const NOTE_MARK_ATTR = 'data-folio-note'

/** Whether a link leaves the book (a web address, an e-mail address): it is never a note's mark. */
const OUT_OF_BOOK = /^[a-z][a-z0-9+.-]*:/i

/**
 * Marks the links of a chapter that open a note where they are, as a click takes them
 * (linkKind), for the reader's CSS to set them as a book sets its note marks rather than
 * as links on a web page (themes.ts). An attribute only, so no CFI moves.
 */
export function markNoteLinks(doc: Document): void {
  for (const anchor of doc.querySelectorAll('a[href]')) {
    if (OUT_OF_BOOK.test(anchor.getAttribute('href') ?? '') || linkKind(anchor) === 'jump') continue
    anchor.setAttribute(NOTE_MARK_ATTR, /^\d{1,2}$/.test((anchor.textContent ?? '').trim()) ? 'digits' : '')
  }
}

/**
 * How many pieces of text either side of a mark are passed over for the letter next to it
 * (markup with nothing in it, white space): the book sets what is in a block, so this is
 * bounded whatever the book holds.
 */
const LINE_NEIGHBOURS = 64

/** Where the letter nearest one end of a text is (`last`: its end), or -1 for white space only. */
function letterAt(text: string, last: boolean): number {
  const visible = /[^\s\u00ad]/
  if (last) {
    for (let i = text.length - 1; i >= 0; i--) if (visible.test(text[i])) return i
  } else {
    for (let i = 0; i < text.length; i++) if (visible.test(text[i])) return i
  }
  return -1
}

/**
 * How lines run: across the page, one under the other, or down it, one beside the other,
 * read right to left (vertical-rl, sideways-rl: Chinese and Japanese) or left to right
 * (vertical-lr, sideways-lr: Mongolian).
 */
export type LineFlow = 'horizontal' | 'vertical-rl' | 'vertical-lr'

/** How the lines of a writing mode (CSS writing-mode, as computed) run. */
export function lineFlow(writingMode: string): LineFlow {
  if (!writingMode || writingMode.startsWith('horizontal')) return 'horizontal'
  return writingMode.endsWith('-lr') ? 'vertical-lr' : 'vertical-rl'
}

/**
 * The line a note's mark is on, in its chapter's coordinates: the letters set beside the
 * mark with the spacing between their line and the lines either side (in vertical lines,
 * from its left to its right), so its note can open clear of it, over whole lines of the
 * others. The mark alone is no guide: raised, it ends above the foot of its line. Only the
 * letter just before the mark and the one just after it are measured, so a block of any
 * size costs no more. `flow`: how the mark's lines run.
 */
export function markedLine(anchor: Element): { line: DOMRect; flow: LineFlow } {
  const doc = anchor.ownerDocument
  const view = doc.defaultView
  const flow = lineFlow(view?.getComputedStyle(anchor).writingMode ?? '')
  const vertical = flow !== 'horizontal'
  const mark = anchor.getBoundingClientRect()
  const [markStart, markEnd] = vertical ? [mark.left, mark.right] : [mark.top, mark.bottom]
  const middle = (markStart + markEnd) / 2
  const block = anchor.closest(BLOCK) ?? anchor.parentElement ?? anchor
  const range = doc.createRange()
  let start = Infinity
  let end = -Infinity
  // a letter next to the mark, where it is set across the mark's middle: on its line
  const measure = (node: Node, at: number): void => {
    range.setStart(node, at)
    range.setEnd(node, at + 1)
    for (const r of range.getClientRects()) {
      if (!r.width || !r.height) continue
      const [from, to] = vertical ? [r.left, r.right] : [r.top, r.bottom]
      if (from > middle || to < middle) continue
      start = Math.min(start, from)
      end = Math.max(end, to)
    }
  }
  const walker = doc.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  for (const before of [true, false]) {
    walker.currentNode = anchor
    for (let i = 0; i < LINE_NEIGHBOURS; i++) {
      const node = before ? walker.previousNode() : walker.nextNode()
      if (!node) break
      if (anchor.contains(node)) continue
      const at = letterAt(node.nodeValue ?? '', before)
      if (at < 0) continue
      measure(node, at)
      break
    }
  }
  if (start > end) [start, end] = [markStart, markEnd]
  // ...and half the spacing to the next line on each side: its line box, as far as the
  // paragraph's line height tells, whose edge is the edge of the lines either side
  // (a line height of "normal" is the font's own: about 1.2 times its size)
  const style = view?.getComputedStyle(block)
  const lineHeight = parseFloat(style?.lineHeight ?? '')
  const fontSize = parseFloat(style?.fontSize ?? '')
  const lineBox = Number.isFinite(lineHeight) ? lineHeight : Number.isFinite(fontSize) ? 1.2 * fontSize : 0
  const half = Math.max(0, (lineBox - (end - start)) / 2)
  start -= half
  end += half
  // ...and the mark's own figures, raised a little past it (by 3.4 px in a book set in its
  // own line spacing): the mark stays in view whole
  range.selectNodeContents(anchor)
  for (const r of range.getClientRects()) {
    if (!r.width || !r.height) continue
    const [from, to] = vertical ? [r.left, r.right] : [r.top, r.bottom]
    if (from > middle || to < middle) continue
    start = Math.min(start, from)
    end = Math.max(end, to)
  }
  const line = vertical ? new DOMRect(start, mark.top, end - start, mark.height) : new DOMRect(mark.left, start, mark.width, end - start)
  return { line, flow }
}

/** The most text a note has when only its link's mark says it is one. */
const LONGEST_UNMARKED_NOTE = 2500

/**
 * The element holding the note a link points at, or null when the link points at
 * something else (a chapter, a page of the text). `sure`: the link itself is marked up as
 * a reference to a note.
 */
export function noteElement(target: Element, sure: boolean): Element | null {
  let note: Element | null = target
  if (target.localName === 'dt') note = target.nextElementSibling
  // an anchor or a label inside the note: the note is the block round it
  else if (!target.matches(BLOCK) || !(target.textContent ?? '').trim()) note = target.closest(BLOCK)
  if (!note || note === note.ownerDocument.body) return null
  if (NOTE_ROLE.test(roles(note)) || NOTE_ROLE.test(roles(target))) return note
  const length = (note.textContent ?? '').trim().length
  if (!length) return null
  if (sure) return note
  if (length > LONGEST_UNMARKED_NOTE || note.querySelector('h1, h2, h3, h4, h5, h6')) return null
  return note
}

/** The elements a note keeps. The popover draws these and no others (BookNotePopover.tsx). */
export const NOTE_TAGS: ReadonlySet<string> = new Set<NoteTag>([
  'p', 'blockquote', 'div', 'em', 'i', 'b', 'strong', 'sup', 'sub', 'cite', 'q', 'ruby', 'rt', 'rp', 'br', 'small', 'u', 's'
])
const INLINE: ReadonlySet<string> = new Set<NoteTag>(['em', 'i', 'b', 'strong', 'sup', 'sub', 'cite', 'q', 'ruby', 'rt', 'rp', 'small', 'u', 's'])
// a Map: a book's element can have any name (constructor, toString), which an object would answer for
const BLOCKS: ReadonlyMap<string, NoteTag> = new Map<string, NoteTag>([
  ['p', 'p'], ['blockquote', 'blockquote'], ['li', 'p'], ['div', 'div'], ['dd', 'p'], ['ul', 'div'], ['ol', 'div'], ['td', 'p']
])
const DROPPED: ReadonlySet<string> = new Set(['script', 'style', 'img', 'svg', 'video', 'audio', 'iframe', 'object', 'math', 'head', 'template'])

/** The most of a note the slip shows; a longer one ends in … there, and Go to note opens it whole. */
export const LONGEST_NOTE_SHOWN = 6000
/** How deep a note's markup is followed (a file can nest elements without end). */
const DEEPEST_NOTE = 32
/** How many pieces of markup a note is read for: text needs few, a file of empty elements has no end. */
const MOST_NOTE_NODES = 4000

/** A block's pieces without the white space at its start and end (what its label and its link back leave). */
function trimmed(nodes: NoteNode[]): NoteNode[] {
  const out = [...nodes]
  const first = out[0]
  if (typeof first === 'string') out[0] = first.trimStart()
  const last = out[out.length - 1]
  if (typeof last === 'string') out[out.length - 1] = last.trimEnd()
  return out.filter((node) => node !== '')
}

/** The text of a note's pieces. */
export function noteText(nodes: NoteNode[]): string {
  return nodes.map((node) => (typeof node === 'string' ? node : noteText(node.children))).join('')
}

/**
 * A note for the popover: its text in paragraphs with emphasis kept; links, pictures and
 * every attribute left out, and the link back to the text with them. `text` maps the
 * note's text (a book shown in the other Chinese characters). The book says what a note
 * is, so its length and depth are bounded here whatever the book says.
 */
export function noteContent(note: Element, refId: string | null, text: (s: string) => string = (s) => s): NoteNode[] {
  const isBacklink = (el: Element): boolean => {
    if (el.localName !== 'a') return false
    const href = el.getAttribute('href') ?? ''
    return BACKLINK_ROLE.test(roles(el)) || RETURN_MARK.test(el.textContent ?? '') || (!!refId && href.endsWith(`#${refId}`))
  }
  let room = LONGEST_NOTE_SHOWN
  let nodesLeft = MOST_NOTE_NODES
  const walk = (node: Node, depth: number): NoteNode[] => {
    if (room <= 0 || nodesLeft-- <= 0 || depth > DEEPEST_NOTE) return []
    if (node.nodeType === 3) {
      if (!node.nodeValue) return []
      // the page's text may carry the soft hyphens of auto-hyphenation; a line break in the markup is a space
      const shown = text(stripSoftHyphens(node.nodeValue).replace(/\s+/g, ' '))
      room -= shown.length
      return [room < 0 ? `${shown.slice(0, shown.length + room)}…` : shown]
    }
    if (node.nodeType !== 1) return []
    const el = node as Element
    const name = el.localName.toLowerCase()
    if (DROPPED.has(name) || isBacklink(el)) return []
    if (name === 'br') return [{ tag: 'br', children: [] }]
    const children = Array.from(el.childNodes).flatMap((child) => walk(child, depth + 1))
    const block = BLOCKS.get(name)
    const tag = block ?? (INLINE.has(name) ? (name as NoteTag) : undefined)
    if (!tag) return children
    if (!noteText(children).trim()) return []
    return [{ tag, children: block ? trimmed(children) : children }]
  }
  const nodes = trimmed(Array.from(note.childNodes).flatMap((child) => walk(child, 0)))
  // a note that is bare text (an <li> or <aside> with no paragraph in it) is one paragraph
  const blocks = nodes.some((node) => typeof node !== 'string' && (node.tag === 'p' || node.tag === 'div' || node.tag === 'blockquote'))
  if (blocks) return nodes.filter((node) => typeof node !== 'string' || node.trim() !== '')
  return [{ tag: 'p', children: nodes }]
}
