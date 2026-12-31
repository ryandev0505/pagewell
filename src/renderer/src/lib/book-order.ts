// Highlights and bookmarks in the order of the book, for the lists beside the page and for what is
// exported of them.
import type { Annotation } from '@shared/types'

type Mark = Pick<Annotation, 'cfi' | 'quote' | 'page' | 'rects' | 'progress' | 'lostIn' | 'createdAt'>

/**
 * The steps of a CFI down to where it starts, and the letter there, as numbers: they compare as
 * the text goes. (epub.js compares CFIs as well, but is loaded only with a book that needs it,
 * and the library exports notes with none open.) Undefined for what is no CFI.
 */
function stepsOf(cfi: unknown): number[] | undefined {
  if (typeof cfi !== 'string' || !cfi.startsWith('epubcfi(')) return undefined
  // (an id in brackets is no step, whatever is in it; a range is what its ends share, and each end)
  const [shared, start = ''] = cfi.replace(/\[[^\]]*\]/g, '').split(',')
  return (shared + start).match(/\d+/g)?.map(Number)
}

function compareSteps(a: number[], b: number[]): number {
  const at = a.findIndex((step, i) => step !== b[i])
  if (at < 0) return a.length - b.length
  return at < b.length ? a[at] - b[at] : 1
}

/** Whether what was kept of the text round two marks has the words of the one just before those of the other. */
function wordsBefore(one: Mark, other: Mark): boolean {
  const [words, before] = [one.quote?.exact, other.quote?.prefix]
  if (typeof words !== 'string' || typeof before !== 'string' || !words) return false
  // (a word or two can be anywhere in the text before)
  return words.length < 4 ? before.trimEnd().endsWith(words) : before.includes(words.slice(-12))
}

/**
 * Marks in the order of their CFIs, and right where those can't tell: epub.js counts the elements
 * and the texts of a paragraph apart, so that a first element and the text after it (a page's
 * anchor, a large first letter, a word with its reading) have the numbers of a text and the element
 * after that. Two such marks close together are in the order that the words kept with them say.
 */
function byText<T extends Mark>(marks: { mark: T; steps: number[] }[]): T[] {
  marks.sort((a, b) => compareSteps(a.steps, b.steps) || made(a.mark, b.mark))
  for (let i = 1; i < marks.length; i++) {
    const [a, b] = [marks[i - 1], marks[i]]
    const parting = a.steps.findIndex((step, at) => step !== b.steps[at])
    // (the last number is that of a letter)
    const unsure = parting >= 0 && parting < Math.min(a.steps.length, b.steps.length) - 1 && (a.steps[parting] + b.steps[parting]) % 2 === 1
    if (unsure && wordsBefore(b.mark, a.mark) && !wordsBefore(a.mark, b.mark)) [marks[i - 1], marks[i]] = [b, a]
  }
  return marks.map(({ mark }) => mark)
}

const left = (mark: Mark): number => mark.rects?.[0]?.[0] ?? 0
const top = (mark: Mark): number => mark.rects?.[0]?.[1] ?? 0
const height = (mark: Mark): number => mark.rects?.[0]?.[3] ?? 0
const made = (a: Mark, b: Mark): number => a.createdAt - b.createdAt

/** A PDF's: by page, down it, and along each line, whose words stand a hair higher or lower (bold, another zoom). */
function byPage<T extends Mark>(marks: T[]): T[] {
  const lines: T[][] = []
  for (const mark of marks.sort((a, b) => a.page! - b.page! || top(a) - top(b))) {
    const first = lines.at(-1)?.[0]
    if (first?.page === mark.page && top(mark) - top(first!) <= height(first!) / 2) lines.at(-1)!.push(mark)
    else lines.push([mark])
  }
  return lines.flatMap((line) => line.sort((a, b) => left(a) - left(b) || made(a, b)))
}

/** One list of two, each in order: those of the second go by how far into the book they are. */
function slotIn<T extends Mark>(marks: T[], others: T[]): T[] {
  const all: T[] = []
  let next = 0
  for (const mark of marks) {
    while (next < others.length && others[next].progress! < mark.progress!) all.push(others[next++])
    all.push(mark)
  }
  return [...all, ...others.slice(next)]
}

/**
 * The marks in the order of the book. How far into the book they are is too coarse for it (all of
 * a page's have the same), so they go by their CFIs, or by their page and where they are on it.
 * What has neither goes by how far in it is among them; so does one not found in this copy of the
 * book, whose CFI is of another copy.
 */
export function inBookOrder<T extends Mark>(marks: T[]): T[] {
  const inText: { mark: T; steps: number[] }[] = []
  const onPages: T[] = []
  const others: T[] = []
  for (const mark of marks) {
    const steps = mark.lostIn && mark.progress !== undefined ? undefined : stepsOf(mark.cfi)
    if (steps) inText.push({ mark, steps })
    else (mark.page ? onPages : others).push(mark)
  }
  others.sort((a, b) => (a.progress ?? 1) - (b.progress ?? 1) || made(a, b))
  return slotIn(slotIn(byText(inText), byPage(onPages)), others)
}
