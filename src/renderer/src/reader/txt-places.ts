// The places kept in a plain-text book (CFIs: where it was left, its highlights and bookmarks),
// when the chapters it is made into change. A heading found anew starts a chapter, and those after
// it have other numbers: a place would then be at other words. Where it was is told by the letters
// before it, which are the same however the text is cut into chapters.

import type { BookData, TextQuote } from '@shared/types'
import { CHAPTERS_ID, decodeText, isRule, NOT_IN_XML, outOfCode, plainText, splitChapters, type TxtChapter } from '../lib/txt'
import type { Convert } from './chinese'
import { fold, PAGE_QUOTE, pageQuoteAt, quoteAt } from './engine/quotes'

/** Whether a CFI was made in a plain-text book's chapters as they are made now: each says so (txtToEpub). */
export function isPlaceNow(cfi: string): boolean {
  return cfi.includes(`[${CHAPTERS_ID}`)
}

/** Whether a book's data has a place kept in its chapters as they were made before. */
export function hasOldPlaces({ location, annotations, bookmarks }: BookData): boolean {
  return [location, ...[...annotations, ...bookmarks].map(({ cfi }) => cfi)].some((cfi) => typeof cfi === 'string' && !isPlaceNow(cfi))
}

/** A place kept in the chapters as they were made before. */
export interface KeptPlace {
  cfi: string
  /** the words it was kept with, as the page showed them: a highlight's, or those a bookmark's page starts with */
  words?: string
}

/** Where that is in the chapters as they are made now. */
export interface PlaceNow {
  cfi: string
  /** its words, when they are surely those it was kept with */
  quote?: TextQuote
}

/** An element of a chapter: its heading, or a paragraph. */
interface Block {
  chapter: number
  /** its step in the chapter's body, as a CFI has it */
  step: number
  /** empty for a title that isn't in the text (第 1 部分) */
  text: string
  /** how many letters of the book come before it */
  start: number
}

/** The letters of a book, and the elements they are in. */
interface Laid {
  letters: string
  blocks: Block[]
  /** where in `blocks` each chapter starts */
  chapters: number[]
  /** the text of a chapter's page, and where each of its elements starts in it, once it is asked for */
  pages: Map<number, { text: string; starts: number[] }>
}

/** A point of a book: an element, and how much of its text (as the file has it) comes before. */
interface Point {
  index: number
  end: number
}

/** (without the codes that are left out now, and were shown before) */
const lettersOf = (text: string): string => plainText(text).replace(NOT_IN_XML, '').replace(/\s+/g, '')

function lay(chapters: TxtChapter[]): Laid {
  const blocks: Block[] = []
  const starts: number[] = []
  const letters: string[] = []
  let start = 0
  chapters.forEach(({ title, titleAdded, paragraphs }, chapter) => {
    starts.push(blocks.length)
    for (const [i, text] of [titleAdded ? '' : title, ...paragraphs].entries()) {
      blocks.push({ chapter, step: 2 * i + 2, text, start })
      letters.push(lettersOf(text))
      start += letters[letters.length - 1].length
    }
  })
  return { letters: letters.join(''), blocks, chapters: starts, pages: new Map() }
}

/** The point a CFI's steps in a chapter lead to (/4/6/1:12), or undefined when it has none such. */
function pointOf({ blocks, chapters }: Laid, chapter: number, path: string): Point | undefined {
  const steps = /^(?:\/4(?:\/(\d+)(?:\/1)?(?::(\d+))?)?)?$/.exec(path)
  if (!steps || !(chapter in chapters)) return undefined
  // (an odd step is the line break before an element)
  const step = Number(steps[1] ?? 2)
  const index = chapters[chapter] + Math.ceil(step / 2) - 1
  if (blocks[index]?.chapter !== chapter) return undefined
  const { text } = blocks[index]
  let end = 0
  for (let left = step % 2 ? 0 : Number(steps[2] ?? 0); left > 0 && end < text.length; end++) {
    if (text[end].replace(NOT_IN_XML, '')) left--
  }
  return { index, end }
}

function lettersBefore({ blocks }: Laid, { index, end }: Point): number {
  const { text, start } = blocks[index]
  return start + lettersOf(text.slice(0, outOfCode(text, end))).length
}

/** The text a page showed from a point on, up to `to` or for about as long as `words`. */
function shownFrom({ blocks }: Laid, from: Point, to: Point | undefined, words: string): string {
  let shown = ''
  for (let i = from.index; i < blocks.length && (to ? i <= to.index : shown.length < 2 * words.length); i++) {
    shown += blocks[i].text.slice(i === from.index ? from.end : 0, i === to?.index ? to.end : undefined).replace(NOT_IN_XML, '') + '\n'
  }
  return shown
}

/** Letters of a page's start that say which page it is. */
const PAGE_START = 12

/**
 * Whether the words a place was kept with are those the page showed there: a place of an older
 * version still, or of another edition, can be at others, and nothing looks for its words again
 * once they are taken for right. Every letter is the same, or (`oneForm`) the same in the other
 * Chinese characters, which the page may have shown the book in.
 */
function areThose(words: string, shown: string, page: boolean, oneForm?: Convert): boolean {
  // (a page that began with a title of ours: 第 2 部分)
  const kept = page ? fold(words.replace(/^\s*(?:第 \d+ 部分|Part \d+)\s*(?=\S)/, '')).slice(0, PAGE_QUOTE) : fold(words)
  const there = page ? fold(shown).slice(0, kept.length) : fold(shown)
  if (kept.length < (page ? PAGE_START : 1) || kept.length !== there.length) return false
  return kept === there || (!!oneForm && oneForm(kept) === oneForm(there))
}

/** The text of a chapter's page. */
function pageOf({ blocks, chapters, pages }: Laid, chapter: number): { text: string; starts: number[] } {
  let page = pages.get(chapter)
  if (!page) {
    const texts = blocks.slice(chapters[chapter], chapters[chapter + 1]).map(({ text }) => text.replace(NOT_IN_XML, ''))
    let length = 0
    pages.set(chapter, (page = { text: texts.join('\n'), starts: texts.map((text) => (length += text.length + 1) - text.length - 1) }))
  }
  return page
}

/** The element a letter of the book is in, and where in the element's text, as the page has it. */
function placeOfLetter({ blocks }: Laid, letter: number): { index: number; offset: number } {
  let low = 0
  let high = blocks.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (blocks[middle].start <= letter) low = middle
    else high = middle - 1
  }
  const text = blocks[low].text.replace(NOT_IN_XML, '')
  let offset = 0
  for (let left = letter - blocks[low].start; offset < text.length; offset++) {
    if (!/\s/.test(text[offset]) && left-- === 0) break
  }
  return { index: low, offset }
}

/** Finds the places kept in a plain-text book's chapters as they were made before. */
export type PlaceFinder = (kept: KeptPlace[]) => (PlaceNow | undefined)[]

/**
 * The finder for a book, from its file and the `chapters` made of it now. A highlight's place is
 * found where its letters are the same, and still in one chapter. (What it reads both ways for
 * that is held only as long as there is memory to spare: a long novel's is much, and most books
 * are looked in once, as they open.) `oneForm`: loadOneForm's, where the page may have shown the
 * book in the other Chinese characters.
 */
export function placeFinder(bytes: Uint8Array, chapters: () => TxtChapter[], oneForm?: Convert): PlaceFinder {
  let held: WeakRef<{ before: Laid; after: Laid }> | undefined
  return (kept) => {
    if (!kept.length) return []
    let laid = held?.deref()
    if (!laid) {
      laid = { before: lay(splitChapters(decodeText(bytes).text, { bookTitle: '', partLabel: () => '', asBefore: true })), after: lay(chapters()) }
      held = new WeakRef(laid)
    }
    const { before, after } = laid
    return kept.map((place) => placeNow(place, before, after, oneForm))
  }
}

function placeNow({ cfi, words }: KeptPlace, before: Laid, after: Laid, oneForm?: Convert): PlaceNow | undefined {
  const parts = /^epubcfi\(\/6\/(\d+)!?([^,!]*)(?:,([^,]+),([^,]+))?\)$/.exec(cfi.replace(/\[[^\]]*\]/g, ''))
  if (!parts) return undefined
  const [, section, path, first, last] = parts
  const from = pointOf(before, Number(section) / 2 - 1, path + (first ?? ''))
  const to = last ? pointOf(before, Number(section) / 2 - 1, path + last) : undefined
  if (!from || (last && !to)) return undefined
  // (what is left out now was at the start: the book's title and author)
  const shift = after.letters.length - before.letters.length
  const start = lettersBefore(before, from)
  const end = to ? lettersBefore(before, to) : start
  if (to && (end <= start || before.letters.slice(start, end) !== after.letters.slice(start + shift, end + shift))) return undefined

  const a = placeOfLetter(after, Math.max(0, Math.min(start + shift, after.letters.length - 1)))
  const z = to ? placeOfLetter(after, end + shift - 1) : a
  const [block, ending] = [after.blocks[a.index], after.blocks[z.index]]
  const { chapter } = block
  if (chapter !== ending.chapter) return undefined
  const body = `/6/${2 * chapter + 2}[${CHAPTERS_ID}${chapter + 1}]!/4`
  const at = (step: number, offset: number): string => `/${step}/1:${offset}`
  const steps = !to
    ? isRule(block.text) ? `/${block.step}` : at(block.step, a.offset)
    : block === ending ? `/${block.step},/1:${a.offset},/1:${z.offset + 1}` : `,${at(block.step, a.offset)},${at(ending.step, z.offset + 1)}`
  const now: PlaceNow = { cfi: `epubcfi(${body}${steps})` }
  if (!words || !areThose(words, shownFrom(before, from, to, words), !to, oneForm)) return now

  // its words anew, from the chapter's text: those it was kept with may have codes in them that
  // are left out now
  const page = pageOf(after, chapter)
  const inPage = ({ index, offset }: { index: number; offset: number }): number => page.starts[index - after.chapters[chapter]] + offset
  const quote = to ? quoteAt(page, inPage(a), inPage(z) + 1) : pageQuoteAt(page, inPage(a))
  return quote.exact ? { ...now, quote } : now
}
