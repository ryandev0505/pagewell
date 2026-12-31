import type { EventBus } from 'pdfjs-dist/legacy/web/pdf_viewer.mjs'
import { excerptOf, placesOf } from '../../lib/search-match'

/** A page's text: the pieces pdf.js draws it in, one after another, with an end of line where one is. */
export interface PageText {
  text: string
  /** where in the text the ends of lines put in are: the pieces themselves have none */
  ends: number[]
}

/** The text of a page from its pieces (`getTextContent`, with nothing in them changed). */
export function pageTextOf(items: { str?: string; hasEOL?: boolean }[]): PageText {
  let text = ''
  const ends: number[] = []
  for (const { str, hasEOL } of items) {
    if (str === undefined) continue
    text += str
    if (!hasEOL) continue
    ends.push(text.length)
    text += '\n'
  }
  return { text, ends }
}

/** Chinese and Japanese, and their punctuation: a line of it goes on in the next without a space (Korean has spaces). */
const CJK = '[\\u2e80-\\u312f\\u3190-\\ua4cf\\uf900-\\ufaff\\uff00-\\uff9f\\u{20000}-\\u{3ffff}]'
/** (with marks that Latin text has as well between them) */
const CJK_LINE_END = new RegExp(`(?<=${CJK}[“”‘’…—]{0,2})[ \\t]*\\r?\\n\\s*(?=[“”‘’…—]{0,2}${CJK})`, 'gu')
/** The hyphen of a word parted at the end of a line; not of one that has another, as state-of-the-art does. */
const PARTED = /(?<![\p{L}\p{N}][-\u2010][\p{L}\p{N}]*)(?<=\p{Ll}{2})[-\u2010\u00ad][ \t]*\r?\n\s*(?!(?:and|or|to|und|oder|bis)\b)(?=\p{Ll})/gu
/** The end of a line after any other hyphen in a word (but not in two- and three-day). */
const AFTER_A_HYPHEN = /(?<=[\p{L}\p{N}][-\u2010])[ \t]*\r?\n\s*(?!(?:and|or|to|und|oder|bis)\b)(?=[\p{L}\p{N}])/gu

/** Text that runs over several lines, as it is read: in one, its parted words whole, and Chinese with no space put in. */
export function inOneLine(text: string): string {
  return text.replace(CJK_LINE_END, '').replace(PARTED, '').replace(AFTER_A_HYPHEN, '').replace(/\s+/g, ' ')
}

/** Where a page has the words looked for, and what is shown of it there. */
export interface FoundPlace {
  place: [start: number, end: number]
  shown: ReturnType<typeof excerptOf>
}

/**
 * Where a page has the words looked for, in the order they are in. A word parted by a hyphen at
 * the end of a line is found whole, and so is one whose own hyphen happens to be there: which of
 * the two it is can't be told, so both are looked for.
 */
export function placesInPage(text: string, query: string, oneForm?: (text: string) => string): FoundPlace[] {
  const found: FoundPlace[] = placesOf(text, query, oneForm).map((place) => ({ place, shown: excerptOf(text, ...place) }))
  if (/[-\u2010\u00ad][ \t]*\r?\n/.test(text) && /\p{Ll}/iu.test(query)) {
    for (const parting of [/(?<=\p{L})[-\u2010\u00ad][ \t]*\r?\n\s*(?=\p{L})/gu, AFTER_A_HYPHEN]) {
      // the text without what parts its words, and where each letter of that is on the page
      const cuts = Array.from(text.matchAll(parting), (cut) => [cut.index, cut.index + cut[0].length])
      let whole = ''
      let from = 0
      const at: number[] = []
      for (const [start, end] of [...cuts, [text.length, text.length]]) {
        for (let i = from; i < start; i++) at.push(i)
        whole += text.slice(from, start)
        from = end
      }
      for (const [start, end] of placesOf(whole, query, oneForm)) {
        const place: [number, number] = [at[start], at[end - 1] + 1]
        // (only what the page doesn't have as it is)
        if (place[1] - place[0] > end - start && !found.some(({ place: [a] }) => a === place[0])) found.push({ place, shown: excerptOf(whole, start, end) })
      }
    }
  }
  return found.sort((a, b) => a.place[0] - b.place[0])
}

/** Places in a page's text, as they are in its pieces: where each starts, and how long it is. */
export function placesInPieces({ ends }: PageText, places: [start: number, end: number][]): { starts: number[]; lengths: number[] } {
  const starts: number[] = []
  const lengths: number[] = []
  let passed = 0
  for (const [start, end] of places) {
    while (ends[passed] < start) passed++
    let within = 0
    while (ends[passed + within] < end) within++
    starts.push(start - passed)
    lengths.push(end - start - within)
  }
  return { starts, lengths }
}

/**
 * What a search found in a PDF, for pdf.js to mark on its pages. It stands where pdf.js's own
 * PDFFindController does, and has what the text of a page asks of it: that one looks for the
 * words again by itself, compares them otherwise than our search does, and starts at the page
 * on the left of two; so the third place it found need not be the third result.
 */
export class FoundInPdf {
  highlightMatches = false
  readonly state = { highlightAll: true }
  selected = { pageIdx: -1, matchIdx: -1 }
  /** where each page's places start in its pieces, and how long they are */
  pageMatches: number[][] = []
  pageMatchesLength: number[][] = []
  /** (set and asked by pdf.js's viewer) */
  onIsPageVisible: ((page: number) => boolean) | null = null
  /** the place gone to is still to be brought into view, once its page is drawn */
  private going = false

  constructor(private readonly events: EventBus) {}

  setDocument(): void {
    this.begin()
  }

  /** Before a search: nothing is found yet, and nothing marked. */
  begin(): void {
    this.pageMatches = []
    this.pageMatchesLength = []
    this.clear()
  }

  add(page: number, { starts, lengths }: { starts: number[]; lengths: number[] }): void {
    this.pageMatches[page - 1] = starts
    this.pageMatchesLength[page - 1] = lengths
    if (this.highlightMatches) this.redraw(page - 1)
  }

  /** Marks every place found, the nth of a page as the one gone to. */
  show(page: number, nth: number): void {
    this.selected = { pageIdx: page - 1, matchIdx: nth }
    this.highlightMatches = true
    this.going = true
    this.redraw(-1)
  }

  clear(): void {
    this.selected = { pageIdx: -1, matchIdx: -1 }
    this.going = false
    if (!this.highlightMatches) return
    this.highlightMatches = false
    this.redraw(-1)
  }

  /** Called by the text of a page as it draws the place gone to. */
  scrollMatchIntoView({ element }: { element?: HTMLElement | null }): void {
    if (!this.going || !element) return
    this.going = false
    element.scrollIntoView({ block: 'start', inline: 'center' })
  }

  /** (-1: all pages) */
  private redraw(pageIndex: number): void {
    this.events.dispatch('updatetextlayermatches', { source: this, pageIndex })
  }
}
