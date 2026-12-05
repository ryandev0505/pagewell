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
  return (text) => fn(text, { hyphenChar: SHY, minWordLength: 6 })
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'PRE', 'CODE', 'KBD', 'SAMP', 'TT', 'TEXTAREA', 'SVG', 'MATH', 'TITLE'])
const HYPHENATABLE = /[A-Za-zÀ-ÖØ-öø-ÿĀ-ž]{6}/

/** Inserts soft hyphens into the text of a content document (once). */
export function hyphenateDocument(doc: Document, hyphenate: Hyphenator): void {
  const body = doc.body
  if (!body || body.hasAttribute('data-folio-hyphenated')) return
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      for (let el = node.parentElement; el && el !== body; el = el.parentElement) {
        if (SKIP_TAGS.has(el.tagName.toUpperCase())) return NodeFilter.FILTER_REJECT
      }
      return HYPHENATABLE.test((node as Text).data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP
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
