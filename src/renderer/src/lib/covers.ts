/**
 * Covers Pagewell draws for books that have none: a Chinese title gets a thread-bound
 * book (線裝書) with the title on a paper slip (題簽), the binding on the right and a
 * small seal; any other title gets a cloth binding with the title between two rules.
 * Colours come from the title, so a book keeps its cover however often it is imported.
 */

const HAN = /[㐀-䶿一-鿿豈-﫿]/

export type CoverKind = 'thread' | 'cloth'

export interface CoverDesign {
  kind: CoverKind
  /** the paper or cloth */
  ground: string
  /** the title's colour: ink on the slip, or foil on cloth */
  ink: string
  /** title size, in hundredths of the cover's height (cqh) */
  titleSize: number
  /** the title's lines (thread: columns of the slip) */
  lines: number
}

/**
 * Covers of thread-bound books, in ten traditional colours: 靛 indigo, 赭 ochre, 蒼 green,
 * 絳 crimson, 黛 blue-black, 秋香 olive, 藕 lotus, 石青 azurite, 墨 ink and 茶 tea. No two
 * next to each other in the list look alike (see coverShifts).
 */
const PAPERS = ['#2e4a62', '#8a5a3b', '#4c6b5a', '#7a2e2e', '#3d3f52', '#8c7a3a', '#8e6e72', '#2f6e7e', '#2b2b2b', '#6b4f3a']
/** Book cloth: forest, navy, oxblood, mustard, slate and plum, with a foil of the same family. */
const CLOTHS: [string, string][] = [
  ['#2f4a3a', '#e6d9b4'],
  ['#263856', '#e2d6b6'],
  ['#5e2626', '#ead6b0'],
  ['#8a6a2a', '#f6ead0'],
  ['#3a444e', '#e4dccb'],
  ['#4b3450', '#eadcc4']
]

/** FNV-1a: a stable number for a string. */
export function hashString(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/**
 * How a book without a cover is drawn: from its title (and author), the same every time.
 * `shift` moves its colour along the palette, for a row where its neighbour has the same.
 */
export function coverDesign(title: string, author = '', shift = 0): CoverDesign {
  const seed = hashString(`${title}\u0000${author}`) + shift
  const clean = title.replace(/\s+/g, ' ').trim()
  if (HAN.test(clean)) {
    const chars = [...clean.replace(/\s/g, '')].length || 1
    // one column on the slip, up to about 9 characters; two for a longer title
    const lines = chars > 9 ? 2 : 1
    const perLine = Math.ceil(chars / lines)
    return { kind: 'thread', ground: PAPERS[seed % PAPERS.length], ink: '#2b2622', titleSize: Math.min(8.6, 50 / perLine), lines }
  }
  const [ground, ink] = CLOTHS[seed % CLOTHS.length]
  // the longest word must fit the width (never broken), and a long title gets smaller
  const longest = Math.max(1, ...clean.split(' ').map((w) => w.length))
  const total = clean.length
  const fit = 52 / (longest * 0.6)
  const size = Math.min(total > 48 ? 4.6 : total > 26 ? 5.6 : 6.8, fit)
  return { kind: 'cloth', ground, ink, titleSize: Math.max(3, size), lines: 0 }
}

/** Two colours a reader would call the same at a glance (RGB distance; the palettes' own differ by more). */
function alike(a: string, b: string): boolean {
  const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const [x, y] = [rgb(a), rgb(b)]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 56
}

/**
 * For a row of covers, in the order they are drawn (null for a book with a picture of its
 * own): how far each drawn cover's colour moves along its palette, so that no drawn cover
 * looks like the two drawn just before it. Many move by 0.
 */
export function coverShifts(covers: ({ title: string; author?: string } | null)[]): number[] {
  let before: string[] = []
  return covers.map((cover) => {
    if (!cover) {
      before = []
      return 0
    }
    let shift = 0
    let ground = coverDesign(cover.title, cover.author, 0).ground
    while (before.some((b) => alike(ground, b)) && shift < PAPERS.length) {
      shift++
      ground = coverDesign(cover.title, cover.author, shift).ground
    }
    before = [ground, ...before].slice(0, 2)
    return shift
  })
}

/**
 * Project Gutenberg draws a placeholder cover (the title over coloured shapes) for a book
 * without one and names it like `2631482042015714055_23962-cover.png`; a real cover keeps
 * its own image, like `7981341119032183217_cover.jpg`. A placeholder is no cover at all.
 */
export function isGeneratedGutenbergCover(identifier: string | undefined, coverPath: string | undefined): boolean {
  if (!coverPath || !/gutenberg\.org/i.test(identifier ?? '')) return false
  return /\d+_\d+-cover\.png$/i.test(coverPath)
}
