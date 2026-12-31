// The places kept in a plain-text book (CFIs: where it was left, its highlights and bookmarks),
// when the chapters it is made into change. A heading found anew starts a chapter, and those after
// it have other numbers: a place would then be at other words. Where it was is told by the letters
// before it, which are the same however the text is cut into chapters.

import { CHAPTERS_ID, decodeText, isRule, NOT_IN_XML, plainText, splitChapters, type TxtChapter } from './txt'

/** Whether a CFI was made in a plain-text book's chapters as they are made now: each says so (txtToEpub). */
export function isPlaceNow(cfi: string): boolean {
  return cfi.includes(`[${CHAPTERS_ID}`)
}

/** An element of a chapter: its heading, or a paragraph. */
interface Block {
  chapter: number
  /** its step in the chapter's body, as a CFI has it */
  step: number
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
    // (第 1 部分 is no part of the text)
    for (const [i, text] of [titleAdded ? '' : title, ...paragraphs].entries()) {
      blocks.push({ chapter, step: 2 * i + 2, text, start })
      letters.push(lettersOf(text))
      start += letters[letters.length - 1].length
    }
  })
  return { letters: letters.join(''), blocks, chapters: starts }
}

/** How many letters of the book come before a place in a chapter (/4/6/1:12), or undefined when it has none such. */
function lettersBefore({ blocks, chapters }: Laid, chapter: number, path: string): number | undefined {
  const steps = /^(?:\/4(?:\/(\d+)(?:\/1)?(?::(\d+))?)?)?$/.exec(path)
  if (!steps || !(chapter in chapters)) return undefined
  // (an odd step is the line break before an element)
  const step = Number(steps[1] ?? 2)
  const block = blocks[chapters[chapter] + Math.ceil(step / 2) - 1]
  if (block?.chapter !== chapter) return undefined
  let end = 0
  for (let left = step % 2 ? 0 : Number(steps[2] ?? 0); left > 0 && end < block.text.length; end++) {
    if (block.text[end].replace(NOT_IN_XML, '')) left--
  }
  return block.start + lettersOf(block.text.slice(0, end)).length
}

/** The element a letter of the book is in, and where in the element's text, as the page has it. */
function placeOfLetter({ blocks }: Laid, letter: number): { block: Block; offset: number } {
  let low = 0
  let high = blocks.length - 1
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (blocks[middle].start <= letter) low = middle
    else high = middle - 1
  }
  const block = blocks[low]
  const text = block.text.replace(NOT_IN_XML, '')
  let offset = 0
  for (let left = letter - block.start; offset < text.length; offset++) {
    if (!/\s/.test(text[offset]) && left-- === 0) break
  }
  return { block, offset }
}

/**
 * Where places kept in a plain-text book's chapters as they were made before are in its chapters
 * as they are made `now`, by the CFI each had. A highlight's is found where its letters are the
 * same, and still in one chapter; the others are left out.
 */
export function placesNow(cfis: string[], bytes: Uint8Array, now: TxtChapter[]): Map<string, string> {
  const before = lay(splitChapters(decodeText(bytes).text, { bookTitle: '', partLabel: () => '', asBefore: true }))
  const after = lay(now)
  // (what is left out now was at the start: the book's title and author)
  const shift = after.letters.length - before.letters.length
  const body = ({ chapter }: Block): string => `/6/${2 * chapter + 2}[${CHAPTERS_ID}${chapter + 1}]!/4`
  const out = new Map<string, string>()
  for (const cfi of cfis) {
    const parts = /^epubcfi\(\/6\/(\d+)!?([^,!]*)(?:,([^,]+),([^,]+))?\)$/.exec(cfi.replace(/\[[^\]]*\]/g, ''))
    if (!parts) continue
    const [, section, path, from, to] = parts
    const start = lettersBefore(before, Number(section) / 2 - 1, path + (from ?? ''))
    if (start === undefined) continue
    if (!to) {
      const { block, offset } = placeOfLetter(after, Math.max(0, Math.min(start + shift, after.letters.length - 1)))
      out.set(cfi, `epubcfi(${body(block)}/${block.step}${isRule(block.text) ? '' : `/1:${offset}`})`)
      continue
    }
    const end = lettersBefore(before, Number(section) / 2 - 1, path + to) ?? 0
    if (end <= start || before.letters.slice(start, end) !== after.letters.slice(start + shift, end + shift)) continue
    const [a, z] = [placeOfLetter(after, start + shift), placeOfLetter(after, end + shift - 1)]
    if (a.block.chapter !== z.block.chapter) continue
    const range = a.block === z.block ? `/${a.block.step},/1:${a.offset},/1:${z.offset + 1}` : `,/${a.block.step}/1:${a.offset},/${z.block.step}/1:${z.offset + 1}`
    out.set(cfi, `epubcfi(${body(a.block)}${range})`)
  }
  return out
}
