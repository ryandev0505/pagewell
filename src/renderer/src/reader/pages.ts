import type { PageCounts } from '@shared/types'
import type { Relocation } from './engine/types'
import type { EngineSettings } from './themes'

/**
 * Page-number estimation for reflowable books.
 *
 * Real pagination of a whole EPUB requires laying out every chapter, which is
 * slow. Instead we combine:
 *   - epub.js "locations" (a CFI every N characters) to know how much text
 *     each spine section contains, and
 *   - the current layout geometry to estimate characters per page,
 *   - the real page count of every section the reader has actually displayed
 *     in the current layout (measured, overrides the estimate).
 * Page numbers are therefore exact inside a chapter and stable across turns.
 * Every section is then laid out once in the background to count its pages,
 * and the counts are saved with the book for that layout (paginationKey).
 */

/**
 * The version of the chapter markup that saved locations were taken on. Raise it when a
 * spine hook changes the structure of chapters (1.7: Chinese paragraphs split), or plain
 * text is made into other chapters (1.8: wrapped lines joined into paragraphs, Project
 * Gutenberg's notice and licence chapters of their own), or chapters are parsed in another
 * way (1.8.1: the empty elements of XHTML in a .html file; 1.11: more of the headings plain
 * text can have), so the locations are generated again, and highlights and bookmarks are
 * looked for by their words.
 */
export const LOCATIONS_VERSION = 5

/**
 * The version of the way a chapter's pages are counted. Raise it when counts saved before
 * are wrong (2: the hidden chapter is prepared as the page shows it; 3: note marks are set
 * smaller and raised, and the starts of chapters inside a section are counted too; 4: the
 * apostrophes of English words in Chinese text are narrow), so they are counted again.
 */
export const PAGE_COUNTS_VERSION = 4

export interface LayoutGeometry {
  textWidth: number
  textHeight: number
  fontPx: number
  /** line-height multiplier, 0 = publisher default */
  lineHeight: number
  cjk: boolean
}

export function estimateCharsPerPage(g: LayoutGeometry): number {
  const charWidth = g.cjk ? g.fontPx * 1.02 : g.fontPx * 0.47
  const lineHeight = g.fontPx * (g.lineHeight || (g.cjk ? 1.75 : 1.45))
  const perLine = Math.max(6, Math.floor(g.textWidth / charWidth))
  const lines = Math.max(3, Math.floor(g.textHeight / lineHeight))
  // paragraph ends, headings and spacing leave part of every page empty
  return Math.max(120, Math.round(perLine * lines * 0.8))
}

/** Count locations per spine section from their spine positions. */
export function locationCountsBySection(spinePositions: number[], sectionCount: number): number[] {
  const counts = new Array<number>(sectionCount).fill(0)
  for (const pos of spinePositions) {
    if (pos >= 0 && pos < sectionCount) counts[pos]++
  }
  return counts
}

/**
 * The longest book whose pages are counted in the background, in locations (about 1,000
 * characters each). The count lays out every page, 11 to 13 ms a page on a fast PC: 紅樓夢
 * (920 locations, 2,002 pages) in 25 seconds, a web novel of 12 MB (6,308 locations, 13,974
 * pages) in two and a half minutes, and again at every new size of window or type. A longer
 * book shows how far it is read instead, and each chapter's pages as it is shown.
 */
export const LONGEST_COUNTED = 2000

/** How many layouts' page counts a book keeps: the window sizes and type it is read in. */
export const PAGE_COUNT_LAYOUTS = 4

/** The reader's settings that don't move a page break: pages are counted only when they turn. */
const NOT_LAYOUT = new Set<keyof EngineSettings>(['scrollMode', 'scrolled'])

/** What a book's pages are laid out in. */
export interface PaginationLayout {
  /** the app's, the chapter markup's (LOCATIONS_VERSION) and the counting's (PAGE_COUNTS_VERSION) */
  version: string
  /** the room the pages are laid out in, in CSS px */
  width: number
  height: number
  /** device pixels to a CSS px: type is set on whole device pixels */
  pixelRatio: number
  /** what is known of the book that picks its type and paragraphs (its language, its source) */
  book: Record<string, string | number | boolean | undefined>
  settings: EngineSettings
}

/**
 * Everything a book's page breaks depend on, as a key for its saved page counts. Each of
 * the reader's settings counts unless it is known not to (NOT_LAYOUT): a setting added
 * later then has its pages counted again, rather than show page numbers that are wrong.
 */
export function paginationKey(layout: PaginationLayout): string {
  const sorted = (record: object): [string, unknown][] =>
    Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const settings = sorted(layout.settings).filter(([name]) => !NOT_LAYOUT.has(name as keyof EngineSettings))
  return JSON.stringify([layout.version, layout.width, layout.height, layout.pixelRatio, sorted(layout.book), settings])
}

/**
 * A book's saved page counts, as far as they are well formed: they come from its data file,
 * which another PC may have written.
 */
export function rememberedPageCounts(list: unknown): PageCounts[] {
  if (!Array.isArray(list)) return []
  return list.filter((c): c is PageCounts => typeof c?.key === 'string' && Array.isArray(c.pages)).slice(0, PAGE_COUNT_LAYOUTS)
}

/** A book's saved page counts with one layout's new ones, newest first, the last few layouts only. */
export function rememberPageCounts(list: readonly PageCounts[], counts: PageCounts, keep = PAGE_COUNT_LAYOUTS): PageCounts[] {
  return [counts, ...list.filter((c) => c.key !== counts.key)].slice(0, keep)
}

/** The pages of each section saved for a layout, if they fit the book: a whole count for each of its sections. */
export function savedPageCounts(list: readonly PageCounts[], key: string, sections: number): number[] | null {
  const pages = list.find((c) => c.key === key)?.pages
  if (!pages || pages.length !== sections) return null
  return pages.every((n) => Number.isInteger(n) && n >= 0) ? pages : null
}

/**
 * The page of its section each chapter starting inside a section begins on, saved for a
 * layout, as far as they are well formed (a CFI, and a whole page from 1).
 */
export function savedChapterStarts(list: readonly PageCounts[], key: string): Map<string, number> {
  const starts = list.find((c) => c.key === key)?.starts
  const out = new Map<string, number>()
  if (!starts || typeof starts !== 'object') return out
  for (const [cfi, page] of Object.entries(starts)) {
    if (cfi.startsWith('epubcfi(') && Number.isInteger(page) && page >= 1) out.set(cfi, page)
  }
  return out
}

export class PageEstimator {
  private readonly counts: number[]
  private readonly charsPerLocation: number
  private charsPerPage = 1000
  private layoutKey = ''
  private measured = new Map<number, number>()
  private prefix: number[] | null = null
  private changes = 0

  constructor(counts: number[], charsPerLocation: number) {
    this.counts = counts
    this.charsPerLocation = charsPerLocation
  }

  get sectionCount(): number {
    return this.counts.length
  }

  /** How many locations a section has. */
  locationCount(section: number): number {
    return this.counts[section] ?? 0
  }

  /** How many locations come before a section: the index of its first one. */
  locationsBefore(section: number): number {
    let sum = 0
    for (let i = 0; i < Math.min(section, this.counts.length); i++) sum += this.counts[i]
    return sum
  }

  /** Update the layout; measurements from a different layout are discarded. True when the layout changed. */
  setLayout(charsPerPage: number, key: string): boolean {
    const changed = key !== this.layoutKey
    if (changed) {
      this.layoutKey = key
      this.measured.clear()
      this.prefix = null
      this.changes++
    }
    if (Math.abs(charsPerPage - this.charsPerPage) > 0.5) {
      this.charsPerPage = Math.max(1, charsPerPage)
      this.prefix = null
      this.changes++
    }
    return changed
  }

  /** Record the real number of pages of a displayed section. */
  measure(section: number, pages: number): void {
    if (section < 0 || section >= this.counts.length || !(pages > 0)) return
    if (this.measured.get(section) !== pages) {
      this.measured.set(section, pages)
      this.prefix = null
      this.changes++
    }
  }

  /** A number that changes whenever the pages do: what was worked out from them may be out of date. */
  get version(): number {
    return this.changes
  }

  isMeasured(section: number): boolean {
    return this.measured.has(section)
  }

  /**
   * Whether every section before this one has its real page count: the page numbers in it
   * are counted, not estimated. (Reading on from the start, each section is measured as it
   * is shown; a jump, or a new layout, passes sections by until the count reaches them.)
   */
  countedBefore(section: number): boolean {
    for (let i = 0; i < Math.min(section, this.counts.length); i++) if (!this.measured.has(i)) return false
    return true
  }

  /** Forgets the pages measured: they are to be counted again. */
  forget(): void {
    this.measured.clear()
    this.prefix = null
    this.changes++
  }

  /** The real number of pages of each section, 0 for one not measured, to save them. */
  measuredCounts(): number[] {
    return this.counts.map((_, section) => this.measured.get(section) ?? 0)
  }

  /** true once every section has a real page count for the current layout */
  get complete(): boolean {
    return this.measured.size >= this.counts.length
  }

  sectionPages(section: number): number {
    const measured = this.measured.get(section)
    if (measured) return measured
    const chars = (this.counts[section] ?? 0) * this.charsPerLocation
    return Math.max(1, Math.ceil(chars / this.charsPerPage))
  }

  private prefixSums(): number[] {
    if (!this.prefix) {
      const sums = new Array<number>(this.counts.length + 1)
      sums[0] = 0
      for (let i = 0; i < this.counts.length; i++) sums[i + 1] = sums[i] + this.sectionPages(i)
      this.prefix = sums
    }
    return this.prefix
  }

  /** Number of pages before the given section. */
  pagesBefore(section: number): number {
    const sums = this.prefixSums()
    return sums[Math.max(0, Math.min(section, this.counts.length))]
  }

  total(): number {
    const sums = this.prefixSums()
    return sums[sums.length - 1]
  }
}

/**
 * The pages the reader is told of: the page in view, once it is counted, and the book's
 * pages, once they all are. An estimate isn't named as a page: it can be far off (Pride
 * and Prejudice was estimated at 495 pages for 826, its pages of pictures left out) and
 * would change under the reader's eyes. Until then the footer shows how far the book is
 * read, as it always does for a book too long to count.
 */
export function namedPages(r: Pick<Relocation, 'pageLeft' | 'pageRight' | 'totalPages' | 'pagesCounted' | 'pageGuessed' | 'tooLongToCount'>): {
  /** the page in view (the right one of a spread) */
  page?: number
  total?: number
} {
  if (r.tooLongToCount || r.pageGuessed || !r.pageLeft) return {}
  return { page: r.pageRight ?? r.pageLeft, total: r.pagesCounted === false ? undefined : r.totalPages }
}

/**
 * How fast the reader turns pages in this sitting: the median time a page takes, from
 * turns of one or two pages forward that took 3 seconds to 3 minutes (a longer pause is a
 * break, a quicker turn a skim, a longer move a jump). Known after five such turns.
 */
export class ReadingPace {
  private last: { page: number; at: number } | null = null
  private samples: number[] = []

  /** Note the page now shown (the right page of a spread), at a time in ms. */
  record(page: number | undefined, at: number): void {
    if (!page) {
      this.last = null
      return
    }
    if (this.last) {
      const pages = page - this.last.page
      const perPage = (at - this.last.at) / 1000 / pages
      if (pages >= 1 && pages <= 2 && perPage >= 3 && perPage <= 180) {
        this.samples.push(perPage)
        if (this.samples.length > 30) this.samples.shift()
      }
    }
    this.last = { page, at }
  }

  secondsPerPage(): number | undefined {
    if (this.samples.length < 5) return undefined
    const sorted = [...this.samples].sort((a, b) => a - b)
    const mid = sorted.length >> 1
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  }

  /** About how many minutes some pages take at this pace, at least one; unknown until the pace is. */
  minutesFor(pages: number): number | undefined {
    const seconds = this.secondsPerPage()
    return seconds === undefined ? undefined : Math.max(1, Math.round((pages * seconds) / 60))
  }
}

/** Left with less of its text read than this, a book tells too little of how far the rest goes. */
const TELLS_ENOUGH = 0.02

/**
 * How far a book is read where `now` of its text is through, from how far it `was` where it was left,
 * with `then` of it through. A book that goes on past its story is read at the story's end: so its
 * progress runs ahead of its text, never behind. (At the place itself it is what it was: that is
 * told of the page's first letter, and the place can be further down the page.)
 */
export function progressReckoned(was: number, then: number, now: number): number | undefined {
  if (now === then) return was
  return then < TELLS_ENOUGH ? undefined : Math.min(1, now * Math.max(1, was / then))
}
