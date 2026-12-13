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
 */

/**
 * The version of the chapter markup that saved locations were taken on. Raise it when a
 * spine hook changes the structure of chapters (1.7: Chinese paragraphs split), or plain
 * text is made into other chapters (1.8: wrapped lines joined into paragraphs, Project
 * Gutenberg's notice and licence chapters of their own), or chapters are parsed in another
 * way (1.8.1: the empty elements of XHTML in a .html file), so the locations are generated
 * again.
 */
export const LOCATIONS_VERSION = 4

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

export class PageEstimator {
  private readonly counts: number[]
  private readonly charsPerLocation: number
  private charsPerPage = 1000
  private layoutKey = ''
  private measured = new Map<number, number>()
  private prefix: number[] | null = null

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

  /** Update the layout; measurements from a different layout are discarded. */
  setLayout(charsPerPage: number, key: string): void {
    if (key !== this.layoutKey) {
      this.layoutKey = key
      this.measured.clear()
      this.prefix = null
    }
    if (Math.abs(charsPerPage - this.charsPerPage) > 0.5) {
      this.charsPerPage = Math.max(1, charsPerPage)
      this.prefix = null
    }
  }

  /** Record the real number of pages of a displayed section. */
  measure(section: number, pages: number): void {
    if (section < 0 || section >= this.counts.length || !(pages > 0)) return
    if (this.measured.get(section) !== pages) {
      this.measured.set(section, pages)
      this.prefix = null
    }
  }

  isMeasured(section: number): boolean {
    return this.measured.has(section)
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
