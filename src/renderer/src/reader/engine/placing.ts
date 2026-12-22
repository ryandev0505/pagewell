// Where the words of highlights and bookmarks are in this copy of the book (C1), a mark at a time:
// the chapter on the screen first, and each told as it is known, so that a book of a thousand
// highlights shows those of the page being read at once.

import { type Convert, hasHan, loadSimplified, loadSimplifiedDisplay, loadTraditional } from '../chinese'
import {
  type ChapterText,
  chapterText,
  chapterTextWithGlosses,
  FIND,
  findQuote,
  fold,
  type FoldedText,
  foldWithPlaces,
  type Held,
  isAt,
  pageHeld,
  pageQuoteAt,
  pointAt,
  quoteAt,
  slidTo,
  textOffset,
  wordsHeld
} from './quotes'
import type { Placed, PlaceRequest } from './types'
import type { TextQuote } from '@shared/types'

/** Two points of a chapter, as a Range has them. */
export interface Points {
  startContainer: Node
  startOffset: number
  endContainer: Node
  endOffset: number
}

/** A book to find words in (EpubEngine.placeMarks). */
export interface PlacingBook {
  /** how many chapters it has */
  count: number
  /** the chapters on the screen now, the one being read first */
  inView(): number[]
  /** a chapter's body as the book file has it; it fails, or is null, when it can't be read */
  read(index: number): Promise<Node | null>
  /** the chapter a CFI is in, or -1 */
  sectionOf(cfi: string): number
  /** the chapter a share of the book (0 to 1) falls in */
  sectionAt(progress: number): number
  /** what a CFI holds in its chapter's body, or null */
  pointsOf(cfi: string, body: Node): Points | null
  /** what a bookmark made at a CFI keeps of its page (Bookmark.excerpt) */
  excerptAt(cfi: string): Promise<string>
  /** the CFI of a chapter's text from `start` to `end` (a point when no end) */
  cfiAt(index: number, chapter: ChapterText, start: number, end?: number): string | null
  /** what the notes say of a place: its chapter's name, and how far into the book it is */
  describe(index: number, cfi: string): { chapter?: string; progress?: number }
  /** how the page shows the book's Chinese now, or null: as it is */
  display: Convert | null
  /** the book was closed */
  closed(): boolean
}

/** Chapters kept read at once: those near a mark, by its CFI and by how far into the book it was. */
const CHAPTERS_KEPT = 12
/** The page has its turn at least so often... */
const TURN_MS = 8
/** ...and what is known of the marks is told (and saved) so often: of those on the screen, and of the others. */
const TELL_IN_VIEW_MS = 40
const TELL_MS = 1000

interface Read {
  body: Node
  chapter: ChapterText
  folded: FoldedText
  /** its text with its glosses, once it is asked for */
  glossed?: ChapterText
  /** ...folded, by the way it is shown (null: as it is) */
  shown: Map<Convert | null, FoldedText>
}

interface Mark {
  request: PlaceRequest
  /** the chapter its CFI is in */
  at: number
  /** where its CFI is in that chapter's text */
  expected?: number
  /** looked at: its words aren't at its CFI, for certain or as far as can be told */
  held?: Held
  /** its words, as they are looked for */
  quote: TextQuote
  /** ...folded */
  exact: string
}

/** How sure it is, the surest first. */
const SUREST: Held[] = ['same', 'nearly', 'alike', 'other']

/**
 * The words of a highlight made before quotes were kept are looked for this many letters beside
 * its CFI: more than what is put in a line (a note's mark, a page's number), less than a line.
 */
const SLID = 40

/** The other ways the page can have shown a Chinese book when the words of a highlight were taken from it. */
const DISPLAYS: (() => Promise<Convert>)[] = [
  () => loadTraditional(false),
  () => loadTraditional(true),
  () => loadSimplifiedDisplay(false),
  () => loadSimplifiedDisplay(true)
]

/** Letters of a bookmark's excerpt looked for, when it has no quote (the excerpt runs into the next paragraph). */
const EXCERPT_LOOKED_FOR = 40

/**
 * What a quote's words are looked for by in the whole book, and where in that they start: by
 * themselves; or, being few, with some of the text before them, and after them.
 */
function soughtBy(quote: TextQuote): [text: string, start: number][] {
  const exact = fold(quote.exact)
  if (exact.length >= FIND.alone) return [[exact, 0]]
  const prefix = fold(quote.prefix).slice(-FIND.contextLetters)
  const suffix = fold(quote.suffix).slice(0, FIND.contextLetters)
  const by: [string, number][] = [[prefix + exact, prefix.length], [exact + suffix, 0]]
  return by.filter(([text]) => text.length >= exact.length + FIND.contextLetters)
}

/** A place words are at in the whole book: in which chapter, where in it (folded), and how far into the book (0 to 1). */
interface SoughtPlace {
  index: number
  at: number
  share: number
}

/** Words in more places in the book than this are nowhere in particular. */
const MOST_PLACES = 20

/**
 * Words are about where they were in the book when they are no further from it than this (a share
 * of the book), and elsewhere from three times that on. (How far in a mark is counts a page or
 * so for the shortest chapter: twelve of a line each put what follows them 0.06 further on.)
 */
const NEAR = 0.05

/** Whether there is nothing to tell a quote's words by but themselves: no text beside them, or hardly any. */
const tellsAlone = (quote: TextQuote): boolean => fold(quote.prefix).length + fold(quote.suffix).length < FIND.contextLetters

/**
 * The place, of those of the same words in the book, that a mark's are at: the only one; or, of
 * words with no text beside them to tell by, the one about where they were in the book, when
 * no other is anywhere near (a chapter's title, in the contents and over the chapter).
 */
function theOne(places: SoughtPlace[], { request, quote }: Mark): SoughtPlace | undefined {
  if (places.length === 1) return places[0]
  const was = request.progress
  if (was === undefined || !tellsAlone(quote)) return undefined
  const [first, second] = places.map((place) => ({ place, by: Math.abs(place.share - was) })).sort((a, b) => a.by - b.by)
  return first.by <= NEAR && second.by >= 3 * NEAR ? first.place : undefined
}

/** Lets the page have its turn. (Not a timer: one is held back 4 ms, and a second in a window that is covered.) */
function turn(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      resolve()
    }
    port2.postMessage(0)
  })
}

/**
 * Finds each mark's words, and tells of it through `onPlaced`, once each: at its CFI still, or
 * elsewhere (looked for in the chapters near the CFI, and near where the book was that far in;
 * then in the whole book, only as they were), or nowhere it can be sure of. A chapter that
 * can't be read says nothing of the marks it may hold: they are `unread`, not lost.
 */
export async function placeMarks(book: PlacingBook, requests: PlaceRequest[], onPlaced: (placed: Map<string, Placed>) => void): Promise<void> {
  // (a chapter that couldn't be read may hold what isn't found in the others)
  let unread = false
  const chapters = new Map<number, Promise<Read | null>>()
  const read = (index: number): Promise<Read | null> => {
    let kept = chapters.get(index)
    if (kept) chapters.delete(index)
    else {
      kept = (async () => {
        try {
          const body = await book.read(index)
          if (body) {
            const chapter = chapterText(body)
            return { body, chapter, folded: foldWithPlaces(chapter.text), shown: new Map() }
          }
        } catch (err) {
          console.warn('highlights: could not read chapter', index, err)
        }
        unread = true
        return null
      })()
    }
    // (the chapters of a long book aren't all kept at once: those looked in longest ago go)
    chapters.set(index, kept)
    if (chapters.size > CHAPTERS_KEPT) chapters.delete(chapters.keys().next().value!)
    return kept
  }

  const waiting = new Map<string, Mark>()
  for (const request of requests) {
    // (a mark made before quotes were kept has only its words as they were shown)
    const quote = request.quote ?? { exact: request.page ? request.text.slice(0, EXCERPT_LOOKED_FOR) : request.text, prefix: '', suffix: '' }
    waiting.set(request.id, { request, at: book.sectionOf(request.cfi), quote, exact: fold(quote.exact) })
  }
  let known = new Map<string, Placed>()
  let told = performance.now()
  let rested = told
  const tell = (): void => {
    told = performance.now()
    if (!known.size || book.closed()) return
    const placed = known
    known = new Map()
    onPlaced(placed)
  }
  const decide = (mark: Mark, placed: Placed): void => {
    waiting.delete(mark.request.id)
    known.set(mark.request.id, placed)
  }
  /** One step for one mark: what goes wrong with it says nothing of it, nor of the others. */
  const step = async (mark: Mark, look: (mark: Mark) => Promise<void>): Promise<void> => {
    try {
      await look(mark)
    } catch (err) {
      console.warn('highlights: could not look for', mark.request.id, err)
      decide(mark, { state: 'unread' })
    }
  }

  /** The words are in a chapter, from `start` to `end`. */
  const found = (mark: Mark, index: number, { chapter }: Read, start: number, end: number): void => {
    const { request } = mark
    const cfi = book.cfiAt(index, chapter, start, request.page ? undefined : end)
    const quote = request.quote ? undefined : request.page ? pageQuoteAt(chapter, start) : quoteAt(chapter, start, end)
    if (!cfi) decide(mark, { state: 'unread' })
    // (found where it was: a few letters are changed there, or its words are here only once)
    else if (cfi === request.cfi) decide(mark, { state: 'same', quote })
    else decide(mark, { state: 'moved', cfi, quote, ...book.describe(index, cfi) })
  }

  /** Whether the words of a mark without a quote are at its CFI, in any way the page can have shown them. */
  const held = async (mark: Mark, own: Read, points: Points, start: number): Promise<Held> => {
    const { text, page, cfi } = mark.request
    if (page) return pageHeld(text, own.chapter, start, await book.excerptAt(cfi))
    const glossed = (own.glossed ??= chapterTextWithGlosses(own.body))
    const from = textOffset(glossed, points.startContainer, points.startOffset)
    const to = textOffset(glossed, points.endContainer, points.endOffset)
    let best: Held = 'other'
    const look = (words: string, display?: Convert | null): boolean => {
      const now = wordsHeld(words, glossed, from, to, display ?? undefined)
      if (SUREST.indexOf(now) < SUREST.indexOf(best)) best = now
      return best === 'same'
    }
    if (look(text, book.display) || !hasHan(text) || (book.display && look(text))) return best
    for (const load of DISPLAYS) if (look(text, await load())) return best
    // (as another version of the converters had them: both in Simplified)
    const simplified = await loadSimplified()
    look(simplified(text), simplified)
    return best
  }

  /** Where in its chapter the words of a highlight without a quote are, letter for letter, if they are just beside its CFI. */
  const slid = async ({ request, held }: Mark, own: Read, points: Points): Promise<ReturnType<typeof slidTo>> => {
    const glossed = (own.glossed ??= chapterTextWithGlosses(own.body))
    const from = textOffset(glossed, points.startContainer, points.startOffset)
    const to = textOffset(glossed, points.endContainer, points.endOffset)
    const look = (words: string, display: Convert | null): ReturnType<typeof slidTo> => {
      let folded = own.shown.get(display)
      if (!folded) {
        const text = display ? display(glossed.text) : glossed.text
        own.shown.set(display, (folded = foldWithPlaces(text.length === glossed.text.length ? text : glossed.text)))
      }
      // (nearly the same words are those, moved by less than they are long, or not at all)
      const place = slidTo(words, folded, from, to, held === 'nearly' ? 0 : SLID)
      if (!place || place === 'several') return place
      return [textOffset(own.chapter, ...pointAt(glossed, place[0])!), textOffset(own.chapter, ...pointAt(glossed, place[1], true)!)]
    }
    const { text } = request
    const as = look(text, null) ?? (book.display && look(text, book.display))
    if (as || !hasHan(text)) return as
    const simplified = await loadSimplifiedDisplay(false)
    return look(simplified(text), simplified)
  }

  /** Whether a mark's words are at its CFI. */
  const atCfi = async (mark: Mark): Promise<void> => {
    const { request, at } = mark
    mark.held = 'other'
    if (at < 0 || at >= book.count) return
    const own = await read(at)
    if (!own) return decide(mark, { state: 'unread' })
    const points = book.pointsOf(request.cfi, own.body)
    if (!points) {
      if (request.made) decide(mark, { state: 'kept' })
      return
    }
    const start = textOffset(own.chapter, points.startContainer, points.startOffset)
    const end = textOffset(own.chapter, points.endContainer, points.endOffset)
    mark.expected = start
    if (request.quote) {
      if (isAt(request.quote, own.chapter, start, end, { page: request.page, here: request.here })) decide(mark, { state: 'same' })
      return
    }
    mark.held = await held(mark, own, points, start)
    if (mark.held !== 'same' && request.changed && !request.made && !request.page) {
      const place = await slid(mark, own, points)
      if (Array.isArray(place) && place[0] < place[1]) return found(mark, at, own, ...place)
      if (place === 'several' && mark.held === 'nearly') mark.held = 'other'
    }
    const quote = request.page ? pageQuoteAt(own.chapter, start) : quoteAt(own.chapter, start, end)
    // (a few letters the same, in another file, may be anything there)
    const same = (mark.held === 'same' || mark.held === 'nearly') && (request.changed !== 'file' || fold(quote.exact).length >= FIND.alone)
    if ((same || (request.made && mark.held === 'alike')) && quote.exact) decide(mark, { state: 'same', quote })
    else if (same || request.made || (mark.held === 'alike' && !request.changed)) decide(mark, { state: 'kept' })
  }

  /** The chapters near a mark: by its CFI, and by how far into the book it was. */
  const near = async (mark: Mark): Promise<void> => {
    const { request, at, quote, expected } = mark
    if (!request.quote) return
    const looked = new Set<number>()
    const around = (index: number): void => {
      for (let i = index - 2; i <= index + 2; i++) if (i >= 0 && i < book.count) looked.add(i)
    }
    if (at >= 0 && at < book.count) around(at)
    if (request.progress !== undefined) around(book.sectionAt(request.progress))
    const indexes: number[] = []
    const texts: Read[] = []
    for (const index of looked) {
      const text = await read(index)
      if (!text) continue
      indexes.push(index)
      texts.push(text)
    }
    const place = findQuote(quote, texts.map((x) => x.folded), indexes.map((index) => (index === at ? expected : undefined)), { fuzzy: !request.exact })
    if (place) found(mark, indexes[place.chapter], texts[place.chapter], place.start, place.end)
  }

  const look = async (mark: Mark): Promise<void> => {
    if (!mark.held) await step(mark, atCfi)
  }

  const rest = async (): Promise<void> => {
    if (performance.now() - rested <= TURN_MS) return
    await turn()
    rested = performance.now()
  }

  // The chapters on the screen: the marks in them, and those whose words are in them now.
  const seen = new Set<number>()
  const inView = async (): Promise<void> => {
    for (const index of book.inView()) {
      if (seen.has(index)) continue
      seen.add(index)
      for (const mark of [...waiting.values()].filter(({ at }) => at === index)) {
        await rest()
        if (book.closed()) return
        await look(mark)
      }
      tell()
      // (the nearest first: a passage that is in the book twice brings others)
      const here = [...waiting.values()].filter((mark) => mark.request.quote).sort((a, b) => Math.abs(a.at - index) - Math.abs(b.at - index))
      const text = here.length ? await read(index) : null
      if (!text) continue
      for (const mark of here) {
        await rest()
        if (book.closed()) return
        if (!text.folded.text.includes(mark.exact) || !findQuote(mark.quote, [text.folded], [undefined], { fuzzy: false })) continue
        await look(mark)
        if (waiting.has(mark.request.id)) await step(mark, near)
        if (performance.now() - told > TELL_IN_VIEW_MS) tell()
      }
      tell()
      // (with a few letters changed, perhaps)
      for (const mark of here.filter(({ at, request }) => at === index && waiting.has(request.id))) {
        await rest()
        if (book.closed()) return
        await step(mark, near)
      }
      tell()
    }
  }
  /** Between two steps: the page's turn, and what it shows by then. */
  const between = async (): Promise<boolean> => {
    await rest()
    if (book.closed()) return false
    await inView()
    if (performance.now() - told > TELL_MS) tell()
    return !book.closed()
  }

  // The others, in the order of the book from the chapter being read on: the chapters looked in
  // for one are near those for the next.
  const from = book.inView()[0] ?? 0
  const order = ({ at }: Mark): number => (at < from ? at + book.count : at)
  const inOrder = (): Mark[] => [...waiting.values()].sort((a, b) => order(a) - order(b))
  for (const each of [look, (mark: Mark) => step(mark, near)]) {
    for (const mark of inOrder()) {
      if (!(await between())) return
      if (waiting.has(mark.request.id)) await each(mark)
    }
  }
  if (!(await between())) return

  // The rest in the whole book, a chapter at a time, only as they were. Once in the chapters
  // that could be read says neither that they are there once, nor that they are nowhere.
  const sought = inOrder()
    .map((mark) => ({ mark, by: soughtBy(mark.quote), places: [] as SoughtPlace[] }))
    .filter((x) => x.by.length)
  let letters = 0
  for (let index = 0; index < book.count && sought.length; index++) {
    if (!(await between())) return
    let text = ''
    try {
      const body = await book.read(index)
      if (body) text = fold(chapterText(body).text)
      else unread = true
    } catch {
      unread = true
    }
    for (const { by, places } of sought) {
      const here = new Set<number>()
      for (const [words, start] of by) {
        for (let k = text.indexOf(words); k >= 0 && places.length + here.size < MOST_PLACES; k = text.indexOf(words, k + 1)) here.add(k + start)
      }
      for (const at of here) places.push({ index, at, share: letters + at })
    }
    letters += text.length
  }
  for (const { mark, places } of sought) {
    if (unread || !places.length || places.length === MOST_PLACES) continue
    if (!(await between())) return
    await step(mark, async () => {
      const place = theOne(places.map((x) => ({ ...x, share: x.share / letters })), mark)
      const text = place && (await read(place.index))
      if (!text) return
      const { from, to } = text.folded
      const there = tellsAlone(mark.quote)
        ? { start: from[place.at], end: to[place.at + mark.exact.length - 1] }
        : findQuote(mark.quote, [text.folded], [undefined], { fuzzy: false })
      if (there) found(mark, place.index, text, there.start, there.end)
    })
  }
  for (const mark of [...waiting.values()]) {
    // (words partly alike are still there, for all that can be told, unless the file is another)
    if (!mark.request.quote && mark.held === 'alike' && mark.request.changed !== 'file') decide(mark, { state: 'kept' })
    else decide(mark, { state: unread ? 'unread' : 'lost' })
  }
  tell()
}
