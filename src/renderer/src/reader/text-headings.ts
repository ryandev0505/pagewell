/**
 * Chapter headings in the text of a book whose contents don't name its chapters (Project
 * Gutenberg's classics made from plain text list only their licence), read from a chapter
 * as epub.js loads it. Three kinds; the book takes the first that gives it chapters
 * (pickHeadings):
 * - headings in markup, h1 to h3;
 * - numbered headings, known by their look (isChapterHeading: 第三回 …, 楔子; those of a
 *   plain-text book are found by more, chapterHeadings), a volume's (卷之一梁惠王上, 卷一‧周鄭
 *   交質), a part's beside its neighbour (學而第一) and a numbered piece's beside its neighbour
 *   (45.  柏舟), at the start of a line (or running into the chapter's first words, 話說…); or a
 *   chapter's run on after the end of the one before, as Project Gutenberg's text has some
 *   (…且聽下回分解。第三回　姬昌解圍進妲己), never inside a sentence. A title line just above one of
 *   them names the section it opens (國風, 周南 above 1.  關睢);
 * - for a book with neither, a short line without the punctuation of a sentence, followed by
 *   prose: alone in its paragraph, first in one, or last in a short one (under the date of the
 *   piece before): 南山經, 藤野先生. An ordinary short line ends with its punctuation (詩曰：,
 *   不題。); lines of verse or a list come several together, and a line of a table comes
 *   again and again: none of them is taken.
 * Nothing on the page changes (a saved place stays where it was): a heading is where its
 * first letter is in a text, which a CFI names.
 */

import { isChapterHeading } from '../lib/txt'
import { chineseNumber } from './chinese-paragraphs'

/** A heading: its words, where it starts (a letter of a text), and the paragraph it is in. */
export interface TextHeading {
  node: Text
  offset: number
  label: string
  element: Element
}

export interface Headings<T> {
  markup: T[]
  numbered: T[]
  alone: T[]
}

/** Elements that hold lines of text, or blocks that do. */
const BLOCKS = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'dd', 'div', 'dl', 'dt', 'figcaption', 'figure', 'footer',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table',
  'tbody', 'td', 'th', 'thead', 'tr', 'ul'
])
const MARKUP = new Set(['h1', 'h2', 'h3'])
/** Project Gutenberg's notice and licence (pg-header, pg-footer …) */
const NOT_TEXT = /^pg-/
const NOT_A_CHAPTER = /project gutenberg|licen[cs]e/i

const NUMBER = '〇○零一二三四五六七八九十百千'
/** 卷之一梁惠王上, 卷一‧周鄭交質　　左傳‧隱公三年, 卷三 */
const VOLUME = new RegExp(`^卷之?[${NUMBER}]{1,4}(?![${NUMBER}])[\\s‧·・:：、.．\\-—]*[^，。！？；]{0,30}$`)
/** 學而第一 */
const PART = new RegExp(`^[^\\s第]{1,6}第([${NUMBER}]{1,4})$`)
/** 45.  柏舟 */
const PIECE = /^(\d{1,3})[.．、]\s*([^\s，。．！？；：、,.!?;:]{1,12})$/
/** a chapter heading run on after the end of a sentence, to the end of the line */
const RUN_ON = new RegExp(`[。！？」』”][\\s\\u3000]*(第[${NUMBER}]{1,4}[回章節节][\\s\\u00a0\\u3000]+[^，。！？；：「」『』“”]{2,40})$`)
/** the punctuation of a sentence or a phrase: a line with it is no title */
const SENTENCE = /[，。．｡！？；：、,.!?;:「」『』“”（）()【】…—]/
/** what prose has, and a table's or a list's lines don't */
const PROSE = /[，。．｡！？；：]/
const HAN = /[㐀-鿿豈-﫿]/
/** a line of numbers only, as a table's (十二, 閏十三) */
const NUMBERS = new RegExp(`^[閏${NUMBER}]+$`)
/** the longest title taken for one by its look (and the longest line above it, a date) */
const MOST_TITLE = 12
/** a heading that is its number alone: 第三回 */
const NUMBER_ONLY = new RegExp(`^第[${NUMBER}0-9０-９]+[回章節节]$`)
/** a line drawn with dashes, as plain text rules off a heading: ——————— */
const RULE = /^[\s\-—─－_=~*·]+$/
/** how many characters of text after a title another short line without punctuation makes it a table's */
const CLOSE = 100
/** the first words of a chapter of a Chinese novel, which plain text can run on from its heading */
const TELLING = /(?<=.{4})(?:話說|卻說|话说|却说)/

/**
 * A chapter's heading by its look, with a circle read as a zero (三國志演義's 第一○○回), one
 * character for one, as in a TXT book. (Not where the page marks its headings: a heading new
 * there would move the places saved after it.)
 */
function chapterHeading(line: string): boolean {
  return isChapterHeading(line.includes('○') ? line.replace(/○/g, '〇') : line)
}

function tag(node: Node): string {
  return ((node as Element).localName ?? '').toLowerCase()
}

function excluded(el: Element): boolean {
  for (let at: Node | null = el; at && at.nodeType === 1; at = at.parentNode) {
    const element = at as Element
    if (NOT_TEXT.test(element.getAttribute('id') ?? '') || /\bpg-boilerplate\b/.test(element.getAttribute('class') ?? '')) return true
  }
  return false
}

/** The elements that hold lines of text, in reading order: blocks with no block inside. */
function leafBlocks(root: Node): Element[] {
  const out: Element[] = []
  const visit = (node: Node): boolean => {
    let hasBlock = false
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType !== 1) continue
      if (visit(child) || BLOCKS.has(tag(child))) hasBlock = true
    }
    if (node.nodeType === 1 && BLOCKS.has(tag(node)) && !hasBlock) out.push(node as Element)
    return hasBlock
  }
  visit(root)
  return out
}

interface Line {
  text: string
  /** where it starts in its block's text */
  start: number
}

interface Block {
  element: Element
  lines: Line[]
  /** the texts the block's text is made of, each with where it starts in it (a <br> is a new line in none) */
  texts: { node: Text; start: number }[]
}

/** A block's lines (a <br> or a new line ends one), and the texts they are made of. */
function readBlock(element: Element): Block {
  let text = ''
  const texts: Block['texts'] = []
  const visit = (node: Node): void => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3) {
        texts.push({ node: child as Text, start: text.length })
        text += (child as Text).data
      } else if (child.nodeType === 1) {
        if (tag(child) === 'br') text += '\n'
        else visit(child)
      }
    }
  }
  visit(element)
  const lines: Line[] = []
  let start = 0
  for (const piece of text.split('\n')) {
    if (piece.trim()) lines.push({ text: piece.trim(), start: start + piece.length - piece.trimStart().length })
    start += piece.length + 1
  }
  return { element, lines, texts }
}

/** The text and letter that character `at` of a block's text is (none for a <br>'s new line), found by halves. */
function placeIn(block: Block, at: number): { node: Text; offset: number } | undefined {
  let low = 0
  let high = block.texts.length - 1
  let found = -1
  while (low <= high) {
    const middle = (low + high) >> 1
    if (block.texts[middle].start <= at) {
      found = middle
      low = middle + 1
    } else high = middle - 1
  }
  const text = block.texts[found]
  return text && at - text.start < text.node.data.length ? { node: text.node, offset: at - text.start } : undefined
}

/** How many Han characters a text has (HAN's), counted without making anything. */
function hanCount(text: string): number {
  let count = 0
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if ((c >= 0x3400 && c <= 0x9fff) || (c >= 0xf900 && c <= 0xfaff)) count++
  }
  return count
}

/** A heading's words on one line, as the contents show them. */
function labelOf(text: string): string {
  const line = text.replace(/[\s 　]+/g, ' ').trim()
  const telling = TELLING.exec(line)
  return (telling ? line.slice(0, telling.index) : line).trim()
}

/** Whether a line could be a title by its look: short, Chinese, without a sentence's punctuation. */
function titleLike(line: string): boolean {
  const words = line.replace(/[\s 　]+/g, '')
  return words.length >= 2 && words.length <= MOST_TITLE && HAN.test(words) && !SENTENCE.test(words) && !NUMBERS.test(words)
}

/** The headings in a chapter's text, of each kind, in reading order. `title`: the book's. */
export function textHeadings(doc: Document, title = ''): Headings<TextHeading> {
  const blocks = leafBlocks(doc.documentElement)
    .filter((element) => !excluded(element))
    .map(readBlock)
    .filter((block) => block.lines.length > 0)
  const heading = (block: Block, start: number, words: string): TextHeading | undefined => {
    const place = placeIn(block, start)
    const label = labelOf(words)
    return place && label ? { node: place.node, offset: place.offset, label, element: block.element } : undefined
  }
  const markup: TextHeading[] = []
  const alone: TextHeading[] = []
  // numbered lines, by block and line: a part's or a piece's number, to be checked against its neighbours'
  const numbered: { block: number; line: number; heading: TextHeading; part?: number; piece?: number }[] = []
  for (const [b, block] of blocks.entries()) {
    if (MARKUP.has(tag(block.element))) {
      const words = block.lines.map((l) => l.text).join(' ')
      const found = NOT_A_CHAPTER.test(words) ? undefined : heading(block, block.lines[0].start, words)
      if (found) markup.push(found)
      continue
    }
    for (const [l, line] of block.lines.entries()) {
      if (!HAN.test(line.text)) continue
      const part = PART.exec(line.text)
      const piece = PIECE.exec(line.text)
      if (chapterHeading(line.text) || VOLUME.test(line.text) || part || (piece && HAN.test(piece[2]))) {
        const found = heading(block, line.start, line.text)
        if (found) numbered.push({ block: b, line: l, heading: found, part: part ? chineseNumber(part[1]) : undefined, piece: piece ? Number(piece[1]) : undefined })
        continue
      }
      // run into the chapter's first words (…倪廷璽安慶招親話說鮑文卿到城北去…), or on after the chapter before
      const telling = TELLING.exec(line.text)
      const runOn = RUN_ON.exec(line.text)
      const words = telling && chapterHeading(line.text.slice(0, telling.index)) ? line.text.slice(0, telling.index) : undefined
      const found = words ? heading(block, line.start, words) : runOn && heading(block, line.start + line.text.lastIndexOf(runOn[1]), runOn[1])
      if (found) numbered.push({ block: b, line: l, heading: found })
    }
  }
  // a part's title or a numbered piece only beside its neighbour: 天下第一, 3. 先生 alone are no headings
  const parts = new Set(numbered.map((n) => n.part))
  const pieces = new Set(numbered.map((n) => n.piece))
  const kept = numbered.filter(
    (n) =>
      (n.part === undefined || parts.has(n.part - 1) || parts.has(n.part + 1)) &&
      (n.piece === undefined || pieces.has(n.piece - 1) || pieces.has(n.piece + 1))
  )
  // the title lines just above a numbered heading: in its block, or paragraphs of their own
  const above: typeof kept = []
  for (const n of kept) {
    let b = n.block
    let l = n.line - 1
    for (let taken = 0; taken < 2; taken++) {
      if (l < 0) {
        b--
        if (b < 0 || blocks[b].lines.length !== 1) break
        l = 0
      }
      const line = blocks[b].lines[l]
      if (!titleLike(line.text) || kept.some((k) => k.block === b && k.line === l) || above.some((a) => a.block === b && a.line === l)) break
      const found = heading(blocks[b], line.start, line.text)
      if (found) above.push({ block: b, line: l, heading: found })
      l--
    }
  }
  // a heading of a number alone (第三回) takes its title from the line after it, past rules (———)
  const after = (b: number, l: number): { block: number; line: number }[] => {
    const out: { block: number; line: number }[] = []
    for (let at = b, next = l + 1; at < blocks.length && out.length < 4; at++, next = 0) {
      for (let k = next; k < blocks[at].lines.length && out.length < 4; k++) out.push({ block: at, line: k })
    }
    return out
  }
  for (const n of kept) {
    if (!NUMBER_ONLY.test(n.heading.label)) continue
    for (const { block, line } of after(n.block, n.line)) {
      const text = blocks[block].lines[line].text
      if (RULE.test(text)) continue
      if (HAN.test(text) && !PROSE.test(text) && text.length <= 40 && !kept.some((k) => k.block === block && k.line === line)) {
        n.heading = { ...n.heading, label: `${n.heading.label} ${labelOf(text)}` }
      }
      break
    }
  }
  // the same heading twice, with next to no text between (at the foot of the chapter before, and
  // again at the head of its own), is one
  const order = (a: { block: number; line: number }, z: { block: number; line: number }): number => a.block - z.block || a.line - z.line
  const sorted = [...kept, ...above].sort(order)
  /** whether fewer than CLOSE Han characters come between a heading's words and the next line given */
  const close = (a: { block: number; line: number; heading: TextHeading }, z: { block: number; line: number }): boolean => {
    let between = -hanCount(a.heading.label)
    for (let b = a.block, l = a.line; b < z.block || (b === z.block && l < z.line); ) {
      between += hanCount(blocks[b].lines[l].text)
      if (between >= CLOSE) return false
      if (++l >= blocks[b].lines.length) {
        b++
        l = 0
      }
    }
    return true
  }
  const once = sorted.filter((n, i) => {
    const before = sorted[i - 1]
    return !before || before.heading.label !== n.heading.label || !close(before, n)
  })
  const numberedHeadings = once.map((n) => n.heading)

  // a short title line before text: alone, two together (國風, then 周南; more are verse or a
  // list), or the last of a short paragraph; a line of the book's title and a name (史記
  // 五帝本紀) heads text wherever it is
  const single = blocks.map((block) => block.lines.length === 1 && titleLike(block.lines[0].text))
  const named = (text: string): boolean => !!title && text.startsWith(`${title} `) && titleLike(text)
  const prose = (lines: Line[]): boolean => lines.some((line) => HAN.test(line.text) && PROSE.test(line.text))
  const bare = (block: Block): boolean => block.lines.length === 1 && block.lines[0].text.length <= MOST_TITLE && !SENTENCE.test(block.lines[0].text)
  /** whether another short line without punctuation comes within a few lines of text after block `b` */
  const tableAfter = (b: number): boolean => {
    let read = 0
    for (let next = b + 1; next < blocks.length && read < CLOSE; next++) {
      if (bare(blocks[next])) return true
      read += blocks[next].lines.reduce((n, line) => n + line.text.length, 0)
    }
    return false
  }
  for (let b = 0; b < blocks.length; b++) {
    const block = blocks[b]
    if (MARKUP.has(tag(block.element))) continue
    if (!single[b]) {
      const first = block.lines[0]
      const last = block.lines[block.lines.length - 1]
      const several = block.lines.length > 1
      const under = (): boolean => block.lines.slice(0, -1).every((line) => line.text.replace(/\s+/g, '').length <= MOST_TITLE)
      // first in its paragraph, its text after it (阿長與山海經⏎長媽媽，已經說過…)
      if (several && titleLike(first.text) && prose(block.lines.slice(1))) {
        const found = heading(block, first.start, first.text)
        if (found) alone.push(found)
      } else if (several && titleLike(last.text) && under() && b + 1 < blocks.length && prose(blocks[b + 1].lines)) {
        // last in a short paragraph, under the date of the piece before (五月十日。⏎五猖會)
        const found = heading(block, last.start, last.text)
        if (found) alone.push(found)
      }
      continue
    }
    let end = b
    while (end + 1 < blocks.length && single[end + 1]) end++
    // (a table set as paragraphs has a short line every few: 正北, 十二無大餘…, 焉逢攝提格太初元年。, 十二)
    const textFollows = end + 1 < blocks.length && prose(blocks[end + 1].lines) && !tableAfter(end)
    for (let k = b; k <= end; k++) {
      const line = blocks[k].lines[0]
      if (!textFollows || (end - b >= 2 && !named(line.text))) continue
      const found = heading(blocks[k], line.start, line.text)
      if (found) alone.push(found)
    }
    b = end
  }
  return { markup, numbered: numberedHeadings, alone }
}

/**
 * The headings a book's chapters are taken from, of all its chapters' (in reading order):
 * markup's, if it gives two or more; numbered ones, if two or more; else titles by their
 * look, if three or more, and each but once (a line that comes again is a table's, or a
 * refrain); else none.
 */
export function pickHeadings<T extends { label: string }>(found: Headings<T>): T[] {
  if (found.markup.length >= 2) return found.markup
  if (found.numbered.length >= 2) return found.numbered
  const times = new Map<string, number>()
  for (const h of found.alone) times.set(h.label, (times.get(h.label) ?? 0) + 1)
  const once = found.alone.filter((h) => times.get(h.label) === 1)
  return once.length >= 3 ? once : []
}
