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
 * - prose is often wrapped at a fixed width with <br>, as verse is set; a <br> after a line
 *   that fills that width is marked, and the page hides it, so the prose runs on as a
 *   paragraph (only in such books: any other's <br>s are its publisher's);
 * - the punctuation of Big5-era text is set in the forms a book is printed in, one
 *   character for one (chinese.ts), but for the punctuation of code;
 * - lines of Latin letters before the text (Produced by …, Language: Chinese) are marked,
 *   and set as a small colophon on the notice's last page.
 * Apart from the first, only attributes change, and characters one for one: no CFI moves.
 */

import { isChapterHeading } from '../lib/txt'
import { CODE, convertDocument, fullWidthPunctuation, hasHan } from './chinese'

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
/** a chapter of a book wrapped at a fixed width (Project Gutenberg's, plain text), whose headings are paragraphs */
export const WRAPPED_ATTR = 'data-folio-wrapped'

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
 * 學而第一, 始計第一: the title of a book's part, as 論語 and 孫子兵法 head theirs, taken for
 * one only beside the part before or after it (為政第二), so that a paragraph that only reads
 * 天下第一 is no title. 卷一: a volume (聊齋志異), whose volumes fill a file or more each.
 * Only in a book's markup: a plain-text book keeps the chapters it had.
 */
const PART_TITLE = /^[^\s第]{1,6}第([一二三四五六七八九十百]{1,4})$/
const VOLUME_TITLE = /^卷[一二三四五六七八九十百]{1,4}$/

/** 十二 → 12, 二十一 → 21, 一百 → 100. */
export function chineseNumber(text: string): number {
  let total = 0
  let digit = 0
  for (const c of text) {
    const value = '〇一二三四五六七八九'.indexOf(c)
    if (value >= 0) digit = value
    else if (c === '十' || c === '百') {
      total += (digit || 1) * (c === '十' ? 10 : 100)
      digit = 0
    }
  }
  return total + digit
}

/**
 * Marks paragraphs that start with an ideographic indent of their own, and paragraphs that
 * are chapter headings (with an id, so the contents can link to them). A chapter heading's
 * id counts the chapter headings before it, as in 1.8; a section title (PART_TITLE,
 * VOLUME_TITLE, new in 1.9) counts its own, so the ids of the chapter headings after it,
 * which saved places name, stay what they were.
 */
export function markParagraphs(doc: Document): void {
  const found = paragraphs(doc).map((p) => {
    const text = p.textContent ?? ''
    if (/^\s*　/.test(text)) p.setAttribute(LEAD_ATTR, '')
    const line = hasHan(text) ? text.replace(/\s+/g, ' ').trim() : ''
    const part = PART_TITLE.exec(line)
    return { p, chapter: !!line && isChapterHeading(line), part: part ? chineseNumber(part[1]) : 0, volume: VOLUME_TITLE.test(line) }
  })
  const parts = new Set(found.map((f) => f.part).filter(Boolean))
  let chapters = 0
  let sections = 0
  for (const { p, chapter, part, volume } of found) {
    const section = volume || (part > 0 && (parts.has(part - 1) || parts.has(part + 1)))
    if (!chapter && !section) continue
    p.setAttribute(HEADING_ATTR, '')
    if (!p.getAttribute('id')) p.setAttribute('id', chapter ? `folio-heading-${chapters}` : `folio-section-${sections}`)
    if (chapter) chapters++
    else sections++
    keepHeadingGap(p)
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

/** Spaces a browser shows: an indent of no-break or ideographic spaces (verse). Source line breaks and spaces are not. */
const INDENT = /^[ \t\r\n]*[ 　]/
/**
 * The shortest measure taken for prose wrapped at a fixed width: Project Gutenberg's run 33
 * to 38 characters. Below it are the lines of poems, lyrics and addresses, and the chapter
 * headings of a book that ends each paragraph with <br> (儒林外史's, 19 characters).
 */
const MIN_MEASURE = 24

/** A line's length in characters, without the spaces around and inside it. */
function lineLength(line: string): number {
  return [...line.replace(/[\s 　]+/g, '')].length
}

/** Whether the line after `lines[i]` goes on from it: both have text, and the next is not indented as verse is. */
function runsOn(lines: string[], i: number): boolean {
  return !!lines[i].trim() && !!lines[i + 1]?.trim() && !INDENT.test(lines[i + 1])
}

/** Whether a line of `length` characters fills the measure (a first line is short by its indent; a few marks are half width). */
function fills(length: number, measure: number): boolean {
  return length >= measure - 3 && length <= measure + 2
}

/**
 * The measure a chapter's prose is wrapped at with <br>, as Project Gutenberg's Chinese
 * books are: the length most of its lines that run on share, if it is a measure of prose
 * (MIN_MEASURE); 0 when its lines are not wrapped at a fixed width. `paragraphs` holds each
 * paragraph's lines, split at its <br>s.
 */
export function wrapMeasure(paragraphs: string[][]): number {
  const counts = new Map<number, number>()
  let total = 0
  for (const lines of paragraphs) {
    for (let i = 0; i < lines.length - 1; i++) {
      if (!runsOn(lines, i)) continue
      const length = lineLength(lines[i])
      counts.set(length, (counts.get(length) ?? 0) + 1)
      total++
    }
  }
  const measure = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]?.[0] ?? 0
  if (measure < MIN_MEASURE) return 0
  let near = 0
  for (const [length, count] of counts) if (fills(length, measure)) near += count
  return near * 2 >= total ? measure : 0
}

/**
 * Which of the line breaks of a paragraph set with <br> (between `lines[i]` and the next)
 * only wrap prose at the chapter's fixed `measure` (wrapMeasure): the line before fills the
 * measure, and the line after goes on from it, not indented as verse is. With no measure,
 * none: a poem, a lyric or an address keeps every line.
 *
 * 及黃昏時⏎，卻與眾就寢 (the line is 34 characters of 35): soft. 正是那：⏎　　月明清露冷: hard.
 */
export function softBreaks(lines: string[], measure: number): boolean[] {
  return lines.slice(0, -1).map((line, i) => measure > 0 && runsOn(lines, i) && fills(lineLength(line), measure))
}

/**
 * Marks the <br>s of Chinese paragraphs that only wrap prose (softBreaks), and the
 * paragraphs whose every line is a line of verse. Only a book whose text was wrapped at a
 * fixed width (`hardWrapped`: Project Gutenberg's, one made from plain text) has soft breaks;
 * in any other, every <br> is the publisher's.
 */
export function markLineBreaks(doc: Document, hardWrapped: boolean): void {
  const set: { p: Element; breaks: Element[]; lines: string[]; chinese: boolean }[] = []
  for (const p of paragraphs(doc)) {
    const breaks = Array.from(p.childNodes).filter((node) => node.nodeName.toLowerCase() === 'br') as Element[]
    if (!breaks.length) continue
    const lines: string[] = ['']
    for (const node of Array.from(p.childNodes)) {
      if (node.nodeName.toLowerCase() === 'br') lines.push('')
      else lines[lines.length - 1] += node.textContent ?? ''
    }
    set.push({ p, breaks, lines, chinese: hasHan(p.textContent ?? '') })
  }
  const measure = hardWrapped ? wrapMeasure(set.filter((s) => s.chinese).map((s) => s.lines)) : 0
  for (const { p, breaks, lines, chinese } of set) {
    const soft = chinese ? softBreaks(lines, measure) : []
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

/**
 * The repairs, for a chapter of a Chinese book as epub.js loads it. `hardWrapped`: the book's
 * text was wrapped at a fixed width (Project Gutenberg's, one made from plain text).
 * `fullStops`: the book ends its sentences with ． (endsWithFullStops, read from its opening
 * text): each is shown as 。.
 */
export function prepareChineseChapter(doc: Document, hardWrapped: boolean, fullStops = false): void {
  if (hardWrapped) doc.documentElement?.setAttribute(WRAPPED_ATTR, '')
  splitRunOnParagraphs(doc)
  markParagraphs(doc)
  markLineBreaks(doc, hardWrapped)
  markCredits(doc)
  convertDocument(doc, (text) => fullWidthPunctuation(text, fullStops), `script, style, ${CODE}`)
}

/**
 * Chapter headings keep to their text, and its title breaks where its two halves meet
 * (議溫明董卓叱丁原，／餽金珠李肅說呂布) rather than wherever the line is full, in lines of
 * about one length. In a book wrapped at a fixed width (WRAPPED_ATTR), whose headings are
 * paragraphs, each chapter (回) starts a page, as in a printed novel; another book's
 * headings are its publisher's to place, and a paragraph that only reads like one (番外…)
 * forces no page. For every Chinese book (themes.ts).
 */
export function chineseHeadingCss(): string[] {
  return [
    `p[${HEADING_ATTR}] { break-after: avoid; word-break: keep-all; overflow-wrap: anywhere; text-wrap: balance; }`,
    `html[${WRAPPED_ATTR}] p[${HEADING_ATTR}] { break-before: column; }`
  ]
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

/** Whether a line is centred, or set to where its lines end: at the right, and at the left in Arabic. */
export function setApart({ textAlign, direction }: CSSStyleDeclaration): boolean {
  // (<center> and align="right" have names of their own: -webkit-center)
  return /center$|^end$/.test(textAlign) || textAlign.endsWith(direction === 'rtl' ? 'left' : 'right')
}

/** Marks the paragraphs of a rendered page that are centred or set right: they keep no indent. */
export function markUnindented(doc: Document): void {
  const view = doc.defaultView
  if (!view) return
  for (const p of paragraphs(doc)) {
    if (setApart(view.getComputedStyle(p))) p.classList.add(NO_INDENT_CLASS)
  }
}
