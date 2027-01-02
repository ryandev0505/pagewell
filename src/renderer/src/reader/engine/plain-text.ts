// The text of a chapter as people/ reads it, and where its letters are on a page: the same for the
// file and for the page made of it, though the page has other spaces, soft hyphens and joiners put
// in, its glosses beside the words, and its text in other pieces.

import { HEADING_ATTR, SOFT_BREAK_ATTR } from '../chinese-paragraphs'
import { isNoteMark, NOTE_MARK_ATTR } from './notes'

/** What is no letter of the text: white space, and what is never seen (soft hyphens, joiners, marks of direction). */
const SPACE = /[\s\u00ad\u200b-\u200f\u2060-\u2064\ufeff]/
const SPACES = new RegExp(SPACE, 'g')

/** The elements that hold lines of their own. */
const BLOCKS = new Set(
  ('address article aside blockquote body caption center dd details div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre ' +
    'section summary table tbody td tfoot th thead tr ul').split(' ')
)
/** Whose text is not the page's, or stands beside it (the glosses of ruby). */
const LEFT_OUT = new Set(['head', 'title', 'script', 'style', 'template', 'rt', 'rp', 'rtc'])
const PICTURES = new Set(['img', 'image', 'svg'])
const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
/** A line of prose, which Project Gutenberg's texts have marked as a small heading here and there: it goes on after a sentence, or has two commas. */
const PROSE = /.[。；][^」』”]|[，、].*[，、]/
/** ...or it ends as a sentence does, and not as a title (第三章「狼來了」), or with what is to be said next. */
const ENDS = /(?:[。；][」』”]?|[，：︰])$/
/** ...or somebody says it. (林若蘭死了！ can be a title, and one that tells the end: better a line of the story lost.) */
const SAID = /(?:^|[，：︰])[「『“][^「『“」』”]*[！？][」』”]$/
/** ...unless it is numbered: 第三章 他走了。 */
const NUMBERED = /^第[^。！？，]{1,7}[章回節节卷集部篇幕話话]/
/** ...or it is as long as a line of a text wrapped at a fixed width, in Chinese characters and marks: no title is. */
const LINE = 32
/** On what is in a file and isn't its story, marked before its text is taken (story.ts). */
export const APART_ATTR = 'data-folio-apart'

/** One Chinese character: what the picture of one that fonts lack says it is. */
const ONE_HAN = /^\p{Script=Han}$/u
/** ...but these say that it is the mark of a note, or a picture. */
const NO_LETTER = /^[注註釋释圖图]$/
/** Stands for a character drawn as a picture that doesn't say which: 林〓玉 is nobody's name, 林玉 might be. */
export const UNKNOWN = '〓'

/** A text of a chapter, or the picture of one of its characters, and where in the text it starts. */
interface Piece {
  node: Text | Element
  start: number
}

export interface PlainText {
  /** without spaces, a line for each paragraph */
  text: string
  /** the parts of it that are no story: headings, and what is marked APART_ATTR */
  headings: [from: number, to: number][]
  /** its headings again, with how high each is: 1 for an <h1> */
  titles: [from: number, to: number, rank: number][]
  /** where there is a blank stretch between two lines: a rule, a paragraph with nothing in it */
  gaps: number[]
  nodes: Piece[]
  /** where each of those starts, once it has been asked */
  starts?: Map<Node, number>
}

/** What a picture in a line of text stands for: a character, one not known, or nothing (a note's mark, a drawing). */
function lettersOf(picture: Element): string {
  const alt = picture.getAttribute('alt')?.trim() ?? ''
  if (ONE_HAN.test(alt)) return NO_LETTER.test(alt) ? '' : alt
  // (some books have a note whole in what its mark's picture says)
  if (/\p{Script=Han}/u.test(alt) || /note/i.test(picture.getAttribute('class') ?? '')) return ''
  return UNKNOWN
}

/** How many pieces of a link's markup, or of raised text, are looked through for what it says. */
const MOST_PIECES = 64

/** The first few letters of an element. (Not its textContent: a book can have thousands of them one in another.) */
function firstLetters(el: Element, many: number): string {
  let said = ''
  let node: Node | null = el.firstChild
  for (let n = 0; node && n < MOST_PIECES && said.length < many; n++) {
    if (node.nodeType === 3) said += (node as Text).data.slice(0, 1000).replace(SPACES, '').slice(0, many)
    if (node.firstChild) {
      node = node.firstChild
      continue
    }
    while (node && node !== el && !node.nextSibling) node = node.parentNode
    node = node && node !== el ? node.nextSibling : null
  }
  return said.slice(0, many)
}

/** Whether an element's text stands beside the words: a note's mark, which may be a picture. */
function isAside(el: Element, name: string): boolean {
  if (name === 'a') return el.hasAttribute(NOTE_MARK_ATTR) || !firstLetters(el, 1)
  return name === 'sup' && isNoteMark(firstLetters(el, 9))
}

/** Whether the words of a small heading are a line of the story. */
const isProse = (words: string): boolean => PROSE.test(words) || ((ENDS.test(words) || SAID.test(words)) && !NUMBERED.test(words)) || words.replace(/[ -~]/g, '').length >= LINE

/** The text under a node of a chapter, without that of some elements (unseen.ts). (Its markup is walked through by hand: a book can nest it as deep as it likes.) */
export function plainText(root: Node, unseen?: ReadonlySet<Element>): PlainText {
  const parts: string[] = []
  const headings: PlainText['headings'] = []
  const titles: PlainText['titles'] = []
  const gaps: number[] = []
  const nodes: Piece[] = []
  let length = 0
  /** whether the line has a letter yet */
  let begun = false
  /** a picture since the last letter of the line, that stands for one not known */
  let gap = false
  /** the heading that is being read, and where it starts */
  let apart: { el: Node; from: number; part: number } | undefined
  const add = (text: string): void => {
    parts.push(text)
    length += text.length
  }
  const endLine = (): void => {
    if (begun) add('\n')
    begun = gap = false
  }
  const blank = (): void => {
    if (length && gaps[gaps.length - 1] !== length) gaps.push(length)
  }
  /** the paragraph that is being read, and where it starts */
  let paragraph: { el: Node; from: number } | undefined
  const letters = (node: Piece['node'], text: string): void => {
    // (an initial, or a drawing, at the start of a line is no gap in it)
    if (gap && begun) add(UNKNOWN)
    gap = false
    nodes.push({ node, start: length })
    add(text)
    begun = true
  }
  /** Takes what is at a node; whether what is in it is to be read as well. */
  const enter = (node: Node): boolean => {
    if (node.nodeType === 3) {
      const text = (node as Text).data.replace(SPACES, '')
      if (text) letters(node as Text, text)
      return false
    }
    if (node.nodeType !== 1) return false
    const el = node as Element
    const name = el.localName.toLowerCase()
    if (LEFT_OUT.has(name) || el.hasAttribute('hidden') || unseen?.has(el)) return false
    if (PICTURES.has(name)) {
      const letter = lettersOf(el)
      if (letter === UNKNOWN) gap = true
      else if (letter) letters(el, letter)
      return false
    }
    if (name === 'hr' || (name === 'br' && !begun)) blank()
    if (name === 'br' ? !el.hasAttribute(SOFT_BREAK_ATTR) : BLOCKS.has(name)) endLine()
    if (name === 'p') paragraph = { el, from: length }
    if ((name === 'a' || name === 'sup') && isAside(el, name)) return false
    if (!apart && (HEADINGS.has(name) || el.hasAttribute(HEADING_ATTR) || el.hasAttribute(APART_ATTR))) apart = { el, from: length, part: parts.length }
    return true
  }
  const leave = (node: Node): void => {
    if (node.nodeType !== 1) return
    const name = (node as Element).localName.toLowerCase()
    if (BLOCKS.has(name)) endLine()
    if (paragraph?.el === node && paragraph.from === length) blank()
    if (apart?.el !== node) return
    const rank = HEADINGS.has(name) ? Number(name[1]) : (node as Element).hasAttribute(HEADING_ATTR) ? 2 : 0
    if (length > apart.from && !(rank > 3 && isProse(parts.slice(apart.part).join('').trimEnd()))) {
      headings.push([apart.from, length])
      if (rank) titles.push([apart.from, length, rank])
    }
    apart = undefined
  }
  for (let node: Node | null = root; node; ) {
    if (enter(node) && node.firstChild) {
      node = node.firstChild
      continue
    }
    while (node) {
      leave(node)
      if (node === root) node = null
      else if (node.nextSibling) {
        node = node.nextSibling
        break
      } else node = node.parentNode
    }
  }
  return { text: parts.join(''), headings, titles, gaps, nodes }
}

/** Whether there is a letter at a place of a text, and no space. */
export const isLetter = (node: Text, at: number): boolean => at < node.length && !SPACE.test(node.data[at])

/** Where a letter of a text of the chapter is in its plain text; undefined for one that isn't in it (a gloss, a note's mark). */
export function placeOfLetter(plain: PlainText, node: Node, offset: number): number | undefined {
  plain.starts ??= new Map(plain.nodes.map((piece) => [piece.node, piece.start]))
  const start = plain.starts.get(node)
  return start === undefined ? undefined : start + (node as Text).data.slice(0, offset).replace(SPACES, '').length
}

/** The same for any point of the chapter: where the first letter after it is. */
export function placeOfPoint(plain: PlainText, node: Node, offset: number): number {
  const own = node.nodeType === 3 ? placeOfLetter(plain, node, offset) : undefined
  if (own !== undefined) return own
  const point = node.ownerDocument!.createRange()
  point.setStart(node, offset)
  const { nodes, text } = plain
  let low = 0
  let high = nodes.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (point.comparePoint(nodes[middle].node, 0) >= 0) high = middle
    else low = middle + 1
  }
  return nodes[low]?.start ?? text.length
}

/** The first of the chapter's texts that starts after a place of its plain text. */
function firstAfter({ nodes }: PlainText, at: number): number {
  let low = 0
  let high = nodes.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (nodes[middle].start > at) high = middle
    else low = middle + 1
  }
  return low
}

/** Where the letter at a place of the plain text is: a text and the letter in it, or the picture it is. */
function letterOf(plain: PlainText, at: number): [Piece['node'], number] | undefined {
  const piece = plain.nodes[firstAfter(plain, at) - 1]
  if (!piece) return undefined
  if (piece.node.nodeType === 1) return at < piece.start + (piece.node as Element).getAttribute('alt')!.trim().length ? [piece.node, 0] : undefined
  const { data } = piece.node as Text
  for (let i = 0, n = piece.start; i < data.length; i++) if (!SPACE.test(data[i]) && n++ === at) return [piece.node, i]
  return undefined
}

/** The words at a place of a chapter's plain text, in the chapter. */
export function rangeOfWords(plain: PlainText, start: number, length: number): Range | undefined {
  const from = letterOf(plain, start)
  const to = letterOf(plain, start + length - 1)
  if (!from || !to) return undefined
  const range = from[0].ownerDocument!.createRange()
  if (from[0].nodeType === 1) range.setStartBefore(from[0])
  else range.setStart(...from)
  if (to[0].nodeType === 1) range.setEndAfter(to[0])
  else range.setEnd(to[0], to[1] + 1)
  return range
}
