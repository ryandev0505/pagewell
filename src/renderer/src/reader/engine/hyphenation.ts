/**
 * Auto-hyphenation (Settings > Reading > Auto-hyphenation).
 *
 * Chromium's `hyphens: auto` needs dictionaries that Chrome downloads through
 * its component updater; Electron has none, so CSS hyphenation silently does
 * nothing on Windows. Instead, soft hyphens (U+00AD) are inserted with the TeX
 * hyphenation patterns of the book's language. CFIs ignore them (see
 * epub-patches.ts), so positions, highlights and bookmarks are the same with
 * hyphenation on or off.
 */
export const SHY = '­'

export type Hyphenator = (text: string) => string

type PatternModule = { hyphenateSync?: (text: string, options?: object) => string; default?: PatternModule }

const LOADERS: Record<string, () => Promise<PatternModule>> = {
  en: () => import('hyphen/en-us') as Promise<PatternModule>,
  de: () => import('hyphen/de') as Promise<PatternModule>,
  fr: () => import('hyphen/fr') as Promise<PatternModule>,
  es: () => import('hyphen/es') as Promise<PatternModule>,
  it: () => import('hyphen/it') as Promise<PatternModule>,
  pt: () => import('hyphen/pt') as Promise<PatternModule>,
  nl: () => import('hyphen/nl') as Promise<PatternModule>
}

/** A hyphenator for the book's language, or null (e.g. Chinese, which is not hyphenated). */
export async function loadHyphenator(language: string | undefined): Promise<Hyphenator | null> {
  const base = (language || 'en').toLowerCase().split(/[-_]/)[0]
  const load = LOADERS[base]
  if (!load) return null
  const mod = await load()
  const fn = mod.hyphenateSync ?? mod.default?.hyphenateSync
  if (!fn) return null
  return (text) => tameHyphens(fn(text, { hyphenChar: SHY, minWordLength: 6 }))
}

/** A word as the hyphenator leaves it: letters, its soft hyphens, and what joins its parts (well-known, www.gutenberg.org). */
const WORD = /[\p{L}\p{M}\u00ad'’]+(?:[-‐./@_][\p{L}\p{M}\u00ad'’]+)*/gu
const LETTER = /[\p{L}\p{M}]/u

/**
 * The soft hyphens a book's page keeps, of those the patterns put in: a word breaks with at
 * least two letters before the hyphen and three after it (peri-od, a two-letter end, reads
 * as a slip), and not at all where its first letter is a capital (Eliz-abeth: a name), it
 * is joined to another by a hyphen (draw-ing-room), or it is part of an address
 * (www.guten-berg.org).
 */
export function tameHyphens(text: string): string {
  return text.replace(WORD, (word) => {
    if (!word.includes(SHY)) return word
    if (/[-‐./@_]/.test(word) || /^\p{Lu}/u.test(word)) return word.replaceAll(SHY, '')
    const chars = [...word]
    let before = 0
    return chars
      .map((c, i) => {
        if (c !== SHY) {
          if (LETTER.test(c)) before++
          return c
        }
        const after = chars.slice(i + 1).filter((x) => LETTER.test(x)).length
        return before >= 2 && after >= 3 ? c : ''
      })
      .join('')
  })
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'PRE', 'CODE', 'KBD', 'SAMP', 'TT', 'TEXTAREA', 'SVG', 'MATH', 'TITLE'])
const HYPHENATABLE = /[A-Za-zÀ-ÖØ-öø-ÿĀ-ž]{6}/
/** Headings, and blocks set as a title is (centred, or a third larger than the text): their words stay whole. */
const HEADINGS = 'h1, h2, h3, h4, h5, h6, [data-folio-heading]'
const BLOCK = 'p, div, li, dd, dt, td, th, blockquote, figcaption, caption, section, body'

/** Inserts soft hyphens into the text of a content document (once). */
export function hyphenateDocument(doc: Document, hyphenate: Hyphenator): void {
  const body = doc.body
  if (!body || body.hasAttribute('data-folio-hyphenated')) return
  const view = doc.defaultView
  const textSize = parseFloat(view?.getComputedStyle(body).fontSize ?? '') || 16
  const titles = new Map<Element, boolean>()
  /** Whether a block is set as a title: centred, or large. */
  const isTitle = (block: Element): boolean => {
    let title = titles.get(block)
    if (title === undefined) {
      const style = view?.getComputedStyle(block)
      title = !!style && block !== body && (style.textAlign === 'center' || parseFloat(style.fontSize) >= textSize * 1.3)
      titles.set(block, title)
    }
    return title
  }
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      for (let el = node.parentElement; el && el !== body; el = el.parentElement) {
        if (SKIP_TAGS.has(el.tagName.toUpperCase())) return NodeFilter.FILTER_REJECT
      }
      if (!HYPHENATABLE.test((node as Text).data)) return NodeFilter.FILTER_SKIP
      const parent = node.parentElement
      if (parent?.closest(HEADINGS)) return NodeFilter.FILTER_REJECT
      const block = parent?.closest(BLOCK)
      return block && isTitle(block) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    }
  })
  const nodes: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text)
  for (const node of nodes) {
    const out = hyphenate(node.data)
    if (out !== node.data) node.data = out
  }
  body.setAttribute('data-folio-hyphenated', '')
}

/**
 * Text as the reader means it: without the soft hyphens hyphenation adds, or the
 * zero-width spaces and word joiners that stand in for stray spaces between Chinese
 * characters.
 */
export function stripSoftHyphens(text: string): string {
  return text.replace(/[\u00ad\u200b\u2060]/g, '')
}

/** Offset in `data` counted without soft hyphens. */
export function visibleOffset(data: string, raw: number): number {
  let n = 0
  for (let i = 0; i < raw && i < data.length; i++) if (data.charCodeAt(i) !== 0xad) n++
  return n
}

/**
 * The raw offset in `data` of a soft-hyphen-free offset. It lands after any soft
 * hyphens there, so a highlight never starts on a hyphen shown at a line break.
 */
export function rawOffset(data: string, visible: number): number {
  let count = 0
  for (let i = 0; i < data.length; i++) {
    if (data.charCodeAt(i) === 0xad) continue
    if (count === visible) return i
    count++
  }
  return data.length
}
