import type { EventBus } from 'pdfjs-dist/legacy/web/pdf_viewer.mjs'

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
