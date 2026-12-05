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

const INLINE = new Set<NoteTag>(['em', 'i', 'b', 'strong', 'sup', 'sub', 'cite', 'q', 'ruby', 'rt', 'rp', 'small', 'u', 's'])
const BLOCKS: Record<string, NoteTag> = { p: 'p', blockquote: 'blockquote', li: 'p', div: 'div', dd: 'p', ul: 'div', ol: 'div', td: 'p' }
const DROPPED = new Set(['script', 'style', 'img', 'svg', 'video', 'audio', 'iframe', 'object', 'math', 'head', 'template'])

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
 * note's text (a book shown in the other Chinese characters).
 */
export function noteContent(note: Element, refId: string | null, text: (s: string) => string = (s) => s): NoteNode[] {
  const isBacklink = (el: Element): boolean => {
    if (el.localName !== 'a') return false
    const href = el.getAttribute('href') ?? ''
    return BACKLINK_ROLE.test(roles(el)) || RETURN_MARK.test(el.textContent ?? '') || (!!refId && href.endsWith(`#${refId}`))
  }
  const walk = (node: Node): NoteNode[] => {
    // the page's text may carry the soft hyphens of auto-hyphenation; a line break in the markup is a space
    if (node.nodeType === 3) return node.nodeValue ? [text(stripSoftHyphens(node.nodeValue).replace(/\s+/g, ' '))] : []
    if (node.nodeType !== 1) return []
    const el = node as Element
    const name = el.localName.toLowerCase()
    if (DROPPED.has(name) || isBacklink(el)) return []
    if (name === 'br') return [{ tag: 'br', children: [] }]
    const children = Array.from(el.childNodes).flatMap(walk)
    const tag = INLINE.has(name as NoteTag) ? (name as NoteTag) : BLOCKS[name]
    if (!tag) return children
    if (!noteText(children).trim()) return []
    return [{ tag, children: BLOCKS[name] ? trimmed(children) : children }]
  }
  const nodes = trimmed(Array.from(note.childNodes).flatMap(walk))
  // a note that is bare text (an <li> or <aside> with no paragraph in it) is one paragraph
  const blocks = nodes.some((node) => typeof node !== 'string' && (node.tag === 'p' || node.tag === 'div' || node.tag === 'blockquote'))
  if (blocks) return nodes.filter((node) => typeof node !== 'string' || node.trim() !== '')
  return [{ tag: 'p', children: nodes }]
}
