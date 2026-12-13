/**
 * Chinese paragraphs as a printed book sets them: indented two characters, with no space
 * between them, and chapter headings that stand apart.
 *
 * Project Gutenberg's Chinese books are converted from plain text and need repairs, made
 * where epub.js loads a chapter, so that the page, search, the locations and every CFI see
 * the same markup:
 * - one <p> often holds several paragraphs, each starting on a new line with an indent of
 *   two ideographic spaces; each becomes a paragraph of its own;
 * - chapter headings (第一回 …) are plain paragraphs; they are marked, so they can be set
 *   as headings and give a book without contents its chapters;
 * - prose is often wrapped at a fixed width with <br>, as verse is set; a <br> that ends no
 *   sentence is marked, and the page hides it, so the prose runs on as a paragraph;
 * - the punctuation of Big5-era text is set in the forms a book is printed in, one
 *   character for one (chinese.ts);
 * - lines of Latin letters before the text (Produced by …, Language: Chinese) are marked,
 *   and set as a small colophon on the notice's last page.
 * Apart from the first, only attributes change, and characters one for one: no CFI moves.
 */

import { isChapterHeading } from '../lib/txt'
import { convertDocument, endsWithFullStops, fullWidthPunctuation, hasHan } from './chinese'

/** a paragraph that already starts with an indent of ideographic spaces */
export const LEAD_ATTR = 'data-folio-lead'
/** a paragraph that is a chapter heading */
export const HEADING_ATTR = 'data-folio-heading'
/** a centred or right-aligned paragraph: it keeps no indent */
export const NO_INDENT_CLASS = 'folio-no-indent'
/** a <br> in prose that ends no sentence: a line wrapped at a fixed width, which the page runs on */
export const SOFT_BREAK_ATTR = 'data-folio-soft'
/** a paragraph of verse, set line by line with <br> */
export const VERSE_ATTR = 'data-folio-verse'
/** a line of Latin letters before a Chinese book's text: Produced by …, Language: Chinese */
export const CREDIT_ATTR = 'data-folio-credit'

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
 * 學而第一, 始計第一: the title of a book's part, as 論語 and 孫子兵法 head theirs; 卷一, a
 * volume (聊齋志異). Only in a book's markup: a plain-text book keeps the chapters it had.
 */
const SECTION_TITLE = /^(?:[^\s第]{1,6}第|卷)[一二三四五六七八九十百]{1,4}$/

/**
 * Marks paragraphs that start with an ideographic indent of their own, and paragraphs that
 * are chapter headings (with an id, so the contents can link to them).
 */
export function markParagraphs(doc: Document): void {
  let n = 0
  for (const p of paragraphs(doc)) {
    const text = p.textContent ?? ''
    if (/^\s*　/.test(text)) p.setAttribute(LEAD_ATTR, '')
    const line = text.replace(/\s+/g, ' ').trim()
    if (hasHan(text) && (isChapterHeading(line) || SECTION_TITLE.test(line))) {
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

/** Where a sentence (or a clause that a quotation or a poem follows) ends. */
const SENTENCE_END = /[。！？」』”…：．!?]$/
/** Spaces a browser shows: an indent of no-break or ideographic spaces (verse). Source line breaks and spaces are not. */
const INDENT = /^[ \t\r\n]*[ 　]/

/** A line's length in characters, without the spaces around and inside it. */
function lineLength(line: string): number {
  return [...line.replace(/[\s 　]+/g, '')].length
}

/**
 * Which of the line breaks of a paragraph set with <br> (between `lines[i]` and the next)
 * only wrap prose at a fixed width: the line before ends no sentence, or fills the measure
 * the prose is wrapped at, and the line after is not indented as verse is.
 *
 * 及黃昏時⏎，卻與眾就寢: soft. 正是那：⏎　　月明清露冷: hard, as is every break of a poem.
 */
export function softBreaks(lines: string[]): boolean[] {
  const text = lines.map((line) => line.trim())
  const runsOn = (i: number): boolean => !!text[i] && !!text[i + 1] && !INDENT.test(lines[i + 1])
  // the measure: the length of most lines that end mid-sentence
  const counts = new Map<number, number>()
  for (let i = 0; i < lines.length - 1; i++) {
    if (runsOn(i) && !SENTENCE_END.test(text[i])) counts.set(lineLength(text[i]), (counts.get(lineLength(text[i])) ?? 0) + 1)
  }
  const measure = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 0
  return lines.slice(0, -1).map((_, i) => runsOn(i) && (!SENTENCE_END.test(text[i]) || (measure > 8 && lineLength(text[i]) >= measure)))
}

/**
 * Marks the <br>s of Chinese paragraphs that only wrap prose (softBreaks), and the
 * paragraphs whose every line is a line of verse.
 */
export function markLineBreaks(doc: Document): void {
  for (const p of paragraphs(doc)) {
    const breaks = Array.from(p.childNodes).filter((node) => node.nodeName.toLowerCase() === 'br') as Element[]
    if (!breaks.length || !hasHan(p.textContent ?? '')) continue
    const lines: string[] = ['']
    for (const node of Array.from(p.childNodes)) {
      if (node.nodeName.toLowerCase() === 'br') lines.push('')
      else lines[lines.length - 1] += node.textContent ?? ''
    }
    const soft = softBreaks(lines)
    breaks.forEach((br, i) => {
      if (soft[i]) br.setAttribute(SOFT_BREAK_ATTR, '')
    })
    if (!soft.some(Boolean)) p.setAttribute(VERSE_ATTR, '')
  }
}

/**
 * Marks the lines of Latin letters that come before the text of a Chinese book from Project
 * Gutenberg, after its notice: Produced by Jian-Lun Huang, Language: Chinese.
 */
export function markCredits(doc: Document): void {
  for (let el = doc.getElementById('pg-header')?.nextElementSibling; el; el = el.nextElementSibling) {
    const text = el.textContent ?? ''
    if (hasHan(text) || !/[A-Za-z]/.test(text) || text.length > 200) break
    el.setAttribute(CREDIT_ATTR, '')
  }
}

/** The repairs, for a chapter of a Chinese book as epub.js loads it. */
export function prepareChineseChapter(doc: Document): void {
  splitRunOnParagraphs(doc)
  markParagraphs(doc)
  markLineBreaks(doc)
  markCredits(doc)
  const fullStops = endsWithFullStops((doc.body ?? doc.documentElement)?.textContent ?? '')
  convertDocument(doc, (text) => fullWidthPunctuation(text, fullStops))
}

/**
 * Chapter headings keep to their text, and each chapter (回) starts a page, as in a printed
 * novel; its title breaks where its two halves meet (議溫明董卓叱丁原，／餽金珠李肅說呂布)
 * rather than wherever the line is full, in lines of about one length. For every Chinese
 * book (themes.ts).
 */
export function chineseHeadingCss(): string[] {
  return [`p[${HEADING_ATTR}] { break-before: column; break-after: avoid; word-break: keep-all; overflow-wrap: anywhere; text-wrap: balance; }`]
}

/** A heading's text, a little larger than the paragraphs'. */
const HEADING_SIZE = 1.15

/**
 * The rules that set Chinese paragraphs as a book does (injected with the reader's CSS).
 * A heading and a poem take whole lines of the page, so facing pages end on the same line:
 * a line above and below each, in the paragraphs' leading (`--folio-leading`, measured on
 * the page, page-marks.ts), and the heading's own line is one too.
 */
export function chineseParagraphCss(): string[] {
  const lines = (n: number, size = 1): string => `calc(var(--folio-leading, 1.75) * ${n / size}em)`
  return [
    `p { text-indent: 2em !important; margin: 0 !important; }`,
    `p[${LEAD_ATTR}], p.${NO_INDENT_CLASS} { text-indent: 0 !important; }`,
    // verse, set line by line with <br>: a block indented as a whole
    `p[${VERSE_ATTR}] { text-indent: 0 !important; padding-inline-start: 2em !important; margin-block: ${lines(1)} !important; }`,
    `p[${HEADING_ATTR}] { text-indent: 0 !important; text-align: center !important; font-weight: 700 !important; font-size: ${HEADING_SIZE}em !important; ` +
      `line-height: ${lines(1, HEADING_SIZE)} !important; margin-block: ${lines(1, HEADING_SIZE)} !important; }`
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
