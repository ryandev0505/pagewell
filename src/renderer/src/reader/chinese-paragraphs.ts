/**
 * Chinese paragraphs as a printed book sets them: indented two characters, with no space
 * between them, and chapter headings that stand apart.
 *
 * Project Gutenberg's Chinese books are converted from plain text and need two repairs,
 * made where epub.js loads a chapter, so that the page, search, the locations and every
 * CFI see the same markup:
 * - one <p> often holds several paragraphs, each starting on a new line with an indent of
 *   two ideographic spaces; each becomes a paragraph of its own;
 * - chapter headings (第一回 …) are plain paragraphs; they are marked, so they can be set
 *   as headings and give a book without contents its chapters.
 */

import { isChapterHeading } from '../lib/txt'
import { hasHan } from './chinese'

/** a paragraph that already starts with an indent of ideographic spaces */
export const LEAD_ATTR = 'data-folio-lead'
/** a paragraph that is a chapter heading */
export const HEADING_ATTR = 'data-folio-heading'
/** a centred or right-aligned paragraph: it keeps no indent */
export const NO_INDENT_CLASS = 'folio-no-indent'

/** A new line, then an indent of two ideographic spaces: where a paragraph of plain text starts. */
const RUN_ON = /\n[ \t]*　　/g

function paragraphs(doc: Document): Element[] {
  return Array.from(doc.getElementsByTagNameNS('*', 'p'))
}

/**
 * Splits paragraphs that run on into the next: `…不知年。」\n　　一朝天氣…` becomes two
 * paragraphs. The text is kept as it is; the line break stays at the end of the first.
 * Returns the number of paragraphs added.
 */
export function splitRunOnParagraphs(doc: Document): number {
  let added = 0
  for (const p of paragraphs(doc)) {
    if (!hasHan(p.textContent ?? '')) continue
    const splits: { node: Text; offset: number }[] = []
    let before = ''
    for (const child of Array.from(p.childNodes)) {
      if (child.nodeType === 3) {
        const text = (child as Text).data
        for (const m of text.matchAll(RUN_ON)) {
          // a paragraph that merely starts on a new line is not split
          if ((before + text.slice(0, m.index)).trim()) splits.push({ node: child as Text, offset: m.index + 1 })
        }
      }
      before += child.textContent ?? ''
    }
    // from the last split back, so the earlier offsets stay valid
    for (const { node, offset } of splits.reverse()) {
      const range = doc.createRange()
      range.setStart(node, offset)
      range.setEndAfter(p.lastChild as Node)
      const next = doc.createElementNS(p.namespaceURI, p.localName)
      const cls = p.getAttribute('class')
      if (cls) next.setAttribute('class', cls)
      next.appendChild(range.extractContents())
      p.after(next)
      added++
    }
  }
  return added
}

/**
 * Marks paragraphs that start with an ideographic indent of their own, and paragraphs that
 * are chapter headings (with an id, so the contents can link to them).
 */
export function markParagraphs(doc: Document): void {
  let n = 0
  for (const p of paragraphs(doc)) {
    const text = p.textContent ?? ''
    if (/^\s*　/.test(text)) p.setAttribute(LEAD_ATTR, '')
    if (hasHan(text) && isChapterHeading(text.replace(/\s+/g, ' '))) {
      p.setAttribute(HEADING_ATTR, '')
      if (!p.getAttribute('id')) p.setAttribute('id', `folio-heading-${n}`)
      n++
      keepHeadingGap(p)
    }
  }
}

/**
 * 第二回     悟徹菩提真妙理: plain text puts spaces between the chapter number and its title,
 * and spaces between Chinese characters are tidied away on the page. The first becomes an
 * ideographic space, which stays (the length is unchanged).
 */
function keepHeadingGap(heading: Element): void {
  const text = Array.from(heading.childNodes).find((node) => node.nodeType === 3 && /\S/.test((node as Text).data)) as Text | undefined
  if (text) text.data = text.data.replace(/(?<=\S)[ \t](?=[ \t]*\S)/, '　')
}

/** Both repairs, for a chapter of a Chinese book as epub.js loads it. */
export function prepareChineseChapter(doc: Document): void {
  splitRunOnParagraphs(doc)
  markParagraphs(doc)
}

/** The rules that set Chinese paragraphs as a book does (injected with the reader's CSS). */
export function chineseParagraphCss(): string[] {
  return [
    `p { text-indent: 2em !important; margin: 0 !important; }`,
    `p[${LEAD_ATTR}], p.${NO_INDENT_CLASS} { text-indent: 0 !important; }`,
    // verse, set line by line with <br>: a block indented as a whole, with a little air around it
    `p:has(> br) { text-indent: 0 !important; padding-inline-start: 2em !important; margin-block: 0.8em !important; }`,
    `p[${HEADING_ATTR}] { text-indent: 0 !important; text-align: center !important; font-weight: 700 !important; font-size: 1.15em !important; margin-block: 2em 1.2em !important; }`
  ]
}

/** Marks the paragraphs of a rendered page that are centred or set right: they keep no indent. */
export function markUnindented(doc: Document): void {
  const view = doc.defaultView
  if (!view) return
  for (const p of paragraphs(doc)) {
    const align = view.getComputedStyle(p).textAlign
    if (align === 'center' || align === 'right' || align === 'end') p.classList.add(NO_INDENT_CLASS)
  }
}
