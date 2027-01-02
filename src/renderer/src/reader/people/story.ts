// What of a file's text is its story, and where the sentences and the quotations in it begin and
// end, in books of every kind: with their headings marked or not, a line for each chapter or lines
// cut short, and now and then a mark the wrong way round.

import { plain } from './plain'
import type { Mention, SectionText } from './types'

/** letters back from a place, further than which no sentence is looked for */
export const LONGEST = 160

/** What ends a quotation */
export const CLOSES = /[」”』’"]/
export const count = (text: string, letter: string): number => text.split(letter).length - 1
/** Where the quotation begins that ends at a letter, or -1 when that is further back than it matters. */
export const lastOpening = (text: string, at: number): number => {
  const from = Math.max(0, at - LONGEST)
  const near = text.slice(from, at + 1)
  const open = Math.max(...['「', '“', '『'].map((quote) => near.lastIndexOf(quote)))
  return open < 0 ? -1 : from + open
}

/** Whether a sentence ends with a letter. A line that stops in the middle of one goes on in the next, in a file with its lines cut short. */
export function endsSentence(text: string, i: number, end: number): boolean {
  if ('。！？．!?'.includes(text[i])) return true
  if (text[i] !== '\n') return false
  const line = lineStart(text, i, LONGEST)
  return !(i - line >= 28 && i + 1 < end && /[\u3400-\u9fff，、；]/.test(text[i - 1]) && !(line >= 0 && CHAPTER.test(plain(text.slice(line, line + 12)))))
}

/** Where the line with a letter begins, or -1 when that is further back than it matters. */
export function lineStart(text: string, at: number, most: number): number {
  const from = Math.max(0, at - most)
  const line = text.slice(from, at).lastIndexOf('\n')
  return line >= 0 ? from + line + 1 : from ? -1 : 0
}

/**
 * Whether a place is in what somebody says: a quotation has begun before it in its line, and not
 * ended. Some books have a mark the wrong way round now and then (道：”…, 。“說著，).
 */
export function isSaid(text: string, at: number): boolean {
  const FAR = 600
  const least = Math.max(0, at - FAR)
  let closed = 0
  let same = 0
  for (let i = at - 1; i >= least && text[i] !== '\n'; i--) {
    if (text[i] === '"') same++
    const closes = /[」”』’]/.test(text[i])
    if (!closes && !OPENS.test(text[i])) continue
    if (closes ? /[：:]/.test(text[i - 1] ?? '') : !(ENDED.test(text[i - 1] ?? '') && lastMark(text, i - 1, least) === 1)) {
      if (!closed) return true
      closed--
    } else closed++
  }
  return same % 2 === 1
}
export const OPENS = /[「“『‘]/
const ENDED = /[。！？!?]/
/** The mark of a quotation before a place: 1 for one that opens, -1 for one that closes, 0 for none in its line. */
function lastMark(text: string, i: number, least: number): number {
  for (; i >= least && text[i] !== '\n'; i--) {
    if (OPENS.test(text[i])) return 1
    if (/[」”』’]/.test(text[i])) return -1
  }
  return 0
}

/** Whether a place is in the middle of a letter that is written with two. */
export const splits = (text: string, at: number): boolean => /[\udc00-\udfff]/.test(text[at] ?? '') || /[\ud800-\udbff]/.test(text[at - 1] ?? '')

/** The index of the first of some places in order, mentions or headings, that is at a letter or after it. */
export function firstFrom(places: readonly (Mention | [number, number])[], at: number): number {
  let [low, high] = [0, places.length]
  while (low < high) {
    const middle = (low + high) >> 1
    const place = places[middle]
    if ((Array.isArray(place) ? place[0] : place.at) < at) low = middle + 1
    else high = middle
  }
  return low
}

/** Headings in order, none of them in another. */
export function inOrder(headings: readonly [number, number][]): [number, number][] {
  const all: [number, number][] = []
  for (const [from, to] of [...headings].sort((a, b) => a[0] - b[0])) {
    const last = all.at(-1)
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else if (to > from) all.push([from, to])
  }
  return all
}

const CHAPTER = /^(?:第[〇○零一二三四五六七八九十百千两0-9０-９]{1,7}[回章节卷部篇集话幕折]|[卷部][一二三四五六七八九十]{1,3}(?![一-鿿]{24})|楔子|序幕|尾声|引子|番外)/
/** ...with the book's title before it, and nothing that a sentence has */
const TITLED = /^[^，。！？；：「」]{1,12}第[一二三四五六七八九十百零〇]{1,7}[回章节卷][^，。！？；：「」]*$/
/** What a chapter of an old novel begins with after its heading, when both are in one line. */
const BEGINS = /话说|且说|却说|再说|话表|话分两头|诗曰|词曰|诗云/

/** How much of the start of a line is a heading; `whole`: the line doesn't go on. */
export function headingLength(line: string, whole: boolean): number {
  const MOST = 48
  const read = plain(line.slice(0, MOST + 16))
  const story = read.search(BEGINS)
  // (官場現形記第一回望成名學究訓頑兒…話說陝西同州府…)
  if (story > 0 && TITLED.test(read.slice(0, story))) return story
  if (CHAPTER.test(read)) {
    if (story > 0) return story
    if (line.length <= MOST && !/[。；」]|[！？…]./.test(read)) return line.length
    const end = read.search(/[，。！？；：「]/)
    return end < 0 ? Math.min(line.length, MOST) : end
  }
  return whole && line.length <= 24 && !/[。，！？；：、」…]/.test(read) ? line.length : 0
}

/** The parts of a line that are of the story, the headings in it left out. */
export function storyIn(line: string, start: number, headings: [number, number][], whole: boolean): [number, number][] {
  let from = headingLength(line, whole)
  let to = line.length
  // (…且聽下回分解。第三回姬昌解圍進妲己)
  const late = /[。！？」』”]第[一二三四五六七八九十百]{1,5}[回章][^，。！？；：「」『』“”]{2,40}$/.exec(line.slice(-52))
  if (late) to -= late[0].length - 1
  const own: [number, number][] = []
  for (let i = Math.max(0, firstFrom(headings, start) - 1); headings[i]?.[0] < start + to; i++) own.push([headings[i][0] - start, headings[i][1] - start])
  const parts: [number, number][] = []
  for (const [a, b] of inOrder([...own, ...headingsWithin(line)])) {
    if (a >= to) break
    if (a > from) parts.push([from, a])
    from = Math.max(from, b)
  }
  if (from < to) parts.push([from, to])
  return parts
}

/** …且聽下回分解。第三回姬昌解圍進妲己話說…: the headings of a book that has them and its chapters in one line */
export function headingsWithin(line: string): [number, number][] {
  return [...line.matchAll(WITHIN)].map(({ index, 0: heading }) => [index, index + heading.length])
}
const WITHIN = /(?<=[。．！？」』”])第[〇○零一二三四五六七八九十百]{1,5}[回章][^。．！？「『“]{2,50}?(?=話說|话说|且說|且说|卻說|却说|再說|再说|話表|话表|詩曰|诗曰|詞曰|词曰)/g

/** A file's story, as names are looked for in it. */
export function storyOf(section: SectionText): string {
  if (section.kind !== 'story') return ''
  const { headings } = section
  let start = 0
  const lines: string[] = []
  for (const line of section.text.split('\n')) {
    for (const [from, to] of storyIn(line, start, headings, true)) lines.push(line.slice(from, to))
    start += line.length + 1
  }
  return lines.join('\n')
}
