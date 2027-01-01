/**
 * What the reader's CSS (themes.ts) can't tell of a chapter by itself, marked on it once it
 * is laid out in the book's own style: the language its pages are in, which paragraphs open
 * with a large letter, and for a Chinese book, whether its publisher names a font, how
 * close it sets its lines, which paragraphs it sets with no margins, and on a horizontal
 * Simplified page, which have English quotation marks. Attributes and a custom property
 * only, so no CFI moves. The pages in view and the pages counted in the background are
 * marked alike.
 */

import { type ChineseScript, scriptLang } from '@shared/language'
import { hasHan } from './chinese'
import { CREDIT_ATTR, HEADING_ATTR, setApart } from './chinese-paragraphs'

/** a Chinese page whose publisher names no font: under As published it is set as a Chinese book */
export const PLAIN_ATTR = 'data-folio-plain'
/** ...whose lines are set closer than Chinese text wants */
export const LEADING_ATTR = 'data-folio-leading'
/** a paragraph that opens with a large letter of text (a drop cap), not a picture of one */
export const INITIAL_ATTR = 'data-folio-initial'
/** a paragraph of text in Latin letters set justified (by its publisher or by the reader): its word spaces may close up a little */
export const JUSTIFIED_ATTR = 'data-folio-justified'
/** a paragraph of a Chinese page as wide as its box, with no margins of its publisher's: its lines can be made whole characters long */
export const MEASURE_ATTR = 'data-folio-measure'
/** an element of a horizontal Simplified page with an English apostrophe or single quotation mark in its own text (It’s, ‘good’) */
export const LATIN_QUOTES_ATTR = 'data-folio-latin-quotes'
/** a paragraph that the book itself centres or sets to the right: it stays so where the reader justifies the text */
export const ALIGNED_ATTR = 'data-folio-aligned'
/** on <html>, once those are known: the text is justified from then on */
export const ALIGNMENTS_KNOWN_ATTR = 'data-folio-alignments-known'
/** the leading of a Chinese page's paragraphs, a multiple of their size: headings and poems take whole lines of it */
export const LEADING_VAR = '--folio-leading'
/** The least leading Chinese text is set at: a book that sets it closer gets CHINESE_LEADING. */
export const MIN_CHINESE_LEADING = 1.7
export const CHINESE_LEADING = 1.75

const XML_NS = 'http://www.w3.org/XML/1998/namespace'

export interface PageMarkOptions {
  /** the book's language, as its package names it */
  language?: string
  /** the book is Chinese, and its pages show these characters */
  chinese: boolean
  /** the book is in Chinese, Japanese or Korean (its words are not set apart by spaces, or not only) */
  cjk?: boolean
  script: ChineseScript
  /** the fonts the reader gives a book that names none (As published); '' when a type style sets the font */
  bookFont: string
  /** the reader sets the line spacing */
  lineSpacing: boolean
  /** the pages are set in vertical lines */
  vertical: boolean
}

/** Marks a chapter laid out in its style (see the module's comment). */
export function markPage(doc: Document, opts: PageMarkOptions): void {
  const root = doc.documentElement
  const view = doc.defaultView
  if (!root || !view) return
  const lang = pageLang(opts)
  if (lang && !root.getAttribute('lang') && !root.getAttributeNS(XML_NS, 'lang')) root.setAttribute('lang', lang)
  if (!root.hasAttribute(ALIGNMENTS_KNOWN_ATTR)) markAligned(doc, view)
  if (!opts.vertical) markInitials(doc, view)
  if (!opts.chinese && !opts.cjk && !opts.vertical) markJustified(doc, view)
  if (!opts.chinese) return
  if (!opts.vertical) markMeasures(doc, view)
  if (!opts.vertical && opts.script === 'hans') markLatinQuotes(doc)
  const sample = textParagraph(doc)
  if (!sample) return
  // the book's own setting, before the marks change it
  root.removeAttribute(PLAIN_ATTR)
  root.removeAttribute(LEADING_ATTR)
  const own = view.getComputedStyle(sample)
  const plain = !!opts.bookFont && sameFamilies(own.fontFamily, opts.bookFont)
  if (plain) root.setAttribute(PLAIN_ATTR, '')
  if (plain && !opts.lineSpacing && leading(own) < MIN_CHINESE_LEADING) root.setAttribute(LEADING_ATTR, '')
  root.style.setProperty(LEADING_VAR, String(Math.round(leading(view.getComputedStyle(sample)) * 1000) / 1000))
}

/**
 * The language a chapter that names none is in: its book's. A Chinese book's "zh" says
 * nothing of its characters, and a browser takes it for Simplified Chinese (its fallback
 * fonts, where its punctuation sits): the characters its pages show are named.
 */
export function pageLang(opts: Pick<PageMarkOptions, 'language' | 'chinese' | 'script'>): string | undefined {
  const lang = opts.language?.trim()
  if (opts.chinese && (!lang || /^zh$/i.test(lang))) return scriptLang(opts.script)
  return lang || undefined
}

/**
 * A paragraph of the chapter's Chinese text, not a heading or a credit, to measure: one
 * without English quotation marks where there is one, as a page marked plain sets those in
 * other fonts (themes.ts); else one with them (a bilingual reader's, all of them): measured
 * before the page is marked plain, it is set as the rest of the page is.
 */
export function textParagraph(doc: Pick<Document, 'getElementsByTagNameNS'>): Element | undefined {
  let quoting: Element | undefined
  for (const p of Array.from(doc.getElementsByTagNameNS('*', 'p'))) {
    const text = p.textContent ?? ''
    if (p.hasAttribute(HEADING_ATTR) || p.hasAttribute(CREDIT_ATTR) || !hasHan(text) || text.trim().length <= 12) continue
    if (!p.hasAttribute(LATIN_QUOTES_ATTR)) return p
    quoting ??= p
  }
  return quoting
}

/** A Latin letter (café) or a digit ('90s), but not one of the full-width letters Chinese text sets (ＯＫ). */
function isLatin(char: string): boolean {
  return /^[\p{Script=Latin}0-9]$/u.test(char) && !/[Ａ-Ｚａ-ｚ]/.test(char)
}

/**
 * Whether a text has ‘ or ’ beside a Latin letter or a digit: an English apostrophe or
 * quotation mark (It’s, café’s, ’90s, ‘Hello’), not a Chinese quotation mark. `before` and
 * `after`: the characters on either side of the text, for a mark alone in an element
 * (Don<i>’</i>t).
 */
export function hasLatinQuote(text: string, before = '', after = ''): boolean {
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== '‘' && text[i] !== '’') continue
    if (isLatin(i > 0 ? text[i - 1] : before) || isLatin(i + 1 < text.length ? text[i + 1] : after)) return true
  }
  return false
}

/**
 * Marks the elements with an English apostrophe or single quotation mark in their own text
 * (他說：It’s a “good” day): ’ is the Chinese closing quotation mark too, which a horizontal
 * Simplified page sets a character wide (themes.ts), and an English word would part at it
 * (It’ s): they keep the marks they had. It looks before a Traditional book's 『』 are shown
 * as ‘’ (chinese.ts): those are Chinese quotation marks, around an English word too.
 */
function markLatinQuotes(doc: Document): void {
  const walker = doc.createTreeWalker(doc.body ?? doc.documentElement, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.nodeValue ?? ''
    if (!text.includes('‘') && !text.includes('’')) continue
    // the characters beside it: its own siblings', or its element's (Don<i>’</i>t)
    const before = edgeChar(node.previousSibling ?? node.parentElement?.previousSibling, 'last')
    const after = edgeChar(node.nextSibling ?? node.parentElement?.nextSibling, 'first')
    if (hasLatinQuote(text, before, after)) node.parentElement?.setAttribute(LATIN_QUOTES_ATTR, '')
  }
}

/** How many nodes edgeChar steps through, into an element and past empty text, before it gives up. */
const EDGE_STEPS = 32
const TEXT_NODE = 3

/**
 * The first or last character of a node: of its text, or of the text at that edge inside it,
 * found in a few steps (EDGE_STEPS) or not at all (''). Never the whole text of an element:
 * a hostile or a huge chapter would make that the work of every text node beside it.
 */
export function edgeChar(node: Node | null | undefined, edge: 'first' | 'last'): string {
  let at = node
  for (let steps = 0; at && steps < EDGE_STEPS; steps++) {
    if (at.nodeType === TEXT_NODE) {
      const text = at.nodeValue ?? ''
      if (text) return edge === 'last' ? text.slice(-1) : text.charAt(0)
      at = edge === 'last' ? at.previousSibling : at.nextSibling
    } else {
      at = edge === 'last' ? at.lastChild : at.firstChild
    }
  }
  return ''
}

/**
 * Marks the paragraphs whose publisher sets no margin beside them: the reader may narrow
 * them to a whole number of characters (themes.ts). A quotation set in from both sides, or a
 * signature set to the right, keeps the margins its publisher gave it. A paragraph is only
 * ever marked, never unmarked: once marked, the reader's own margins are what it shows.
 */
function markMeasures(doc: Document, view: Window): void {
  // (all are read before any is marked, which has the browser work out the styles again)
  const even = Array.from(doc.getElementsByTagNameNS('*', 'p')).filter((p) => {
    if (p.hasAttribute(MEASURE_ATTR)) return false
    const style = view.getComputedStyle(p)
    return parseFloat(style.marginLeft) === 0 && parseFloat(style.marginRight) === 0
  })
  for (const p of even) p.setAttribute(MEASURE_ATTR, '')
}

/**
 * Marks the paragraphs that the book centres or sets to the right (a dedication, a signature, a
 * line under a picture), by whatever rule of its own: read once, before the reader's justified
 * text applies to the chapter, which it does only once these are known (themes.ts).
 */
function markAligned(doc: Document, view: Window): void {
  const aligned = Array.from(doc.getElementsByTagNameNS('*', 'p')).filter((p) => setApart(view.getComputedStyle(p)))
  for (const p of aligned) p.setAttribute(ALIGNED_ATTR, '')
  doc.documentElement.setAttribute(ALIGNMENTS_KNOWN_ATTR, '')
}

/** Chinese, Japanese or Korean characters. */
const CJK_TEXT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

/**
 * Marks the paragraphs set justified, by the book's style or the reader's: their word
 * spaces may close up a little (themes.ts). A browser only ever widens the spaces of a
 * justified line; a typesetter also lets them narrow, so that a line can take one word
 * more instead of opening wide gaps. A chapter is marked as it is laid out: a change of
 * the reader's setting lays it out again. A paragraph with Chinese, Japanese or Korean in it
 * is set as it was (a book that does not say it is in Chinese is taken for one in Latin
 * letters).
 */
function markJustified(doc: Document, view: Window): void {
  for (const p of Array.from(doc.getElementsByTagNameNS('*', 'p'))) {
    p.toggleAttribute(JUSTIFIED_ATTR, view.getComputedStyle(p).textAlign === 'justify' && !CJK_TEXT.test(p.textContent ?? ''))
  }
}

/** Line height as a multiple of the text's size ('normal' is about 1.2). */
function leading(style: CSSStyleDeclaration): number {
  const ratio = parseFloat(style.lineHeight) / parseFloat(style.fontSize)
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1.2
}

/** Whether two font-family lists name the same fonts ('A', B as the browser gives "A", B). */
export function sameFamilies(a: string, b: string): boolean {
  const names = (list: string): string =>
    list
      .split(',')
      .map((name) => name.trim().replace(/^["']|["']$/g, '').toLowerCase())
      .join(',')
  return names(a) === names(b)
}

/**
 * Marks the paragraphs that open with a large letter of text, floated (Project Gutenberg's
 * <span class="letra">I</span>T is a truth…): the reader sets it two lines high.
 */
function markInitials(doc: Document, view: Window): void {
  for (const p of Array.from(doc.getElementsByTagNameNS('*', 'p'))) {
    const first = p.firstElementChild
    if (!first || first.localName !== 'span' || first.querySelector('img, svg, image')) continue
    let before = ''
    for (let node = p.firstChild; node && node !== first; node = node.nextSibling) before += node.textContent ?? ''
    const letters = (first.textContent ?? '').trim()
    if (before.trim() || !/^\p{L}{1,2}$/u.test(letters)) continue
    if (view.getComputedStyle(first).float === 'none') continue
    p.setAttribute(INITIAL_ATTR, '')
  }
}
