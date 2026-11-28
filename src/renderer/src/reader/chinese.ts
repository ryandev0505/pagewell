/**
 * Simplified Chinese books shown in Traditional characters. Only the page is
 * converted, never the book file, and every converted string keeps its length: CFIs,
 * highlights and search offsets taken on the converted page point at the same text
 * in the book.
 *
 * The converters (opencc-js, about 1 MB of dictionaries) load only when a book needs
 * them.
 */

import { type ChineseScript, languageScript } from '@shared/language'
import type { ChineseDisplay, Language } from '@shared/types'

export type Convert = (text: string) => string

/** Han ideographs: CJK Unified (with Extension A) and Compatibility Ideographs. */
const HAN = /[㐀-䶿一-鿿豈-﫿]/

/** A share of changed Han characters above which a sample reads as Simplified. */
const SIMPLIFIED_SHARE = 0.03

let traditional: Promise<Convert> | null = null
let traditionalTaiwan: Promise<Convert> | null = null
let simplified: Promise<Convert> | null = null

/** Where a sentence ends, or a clause: a text that can't be converted whole is converted in these pieces. */
const PIECE_END = /(?<=[。！？；，、：\n])/

/**
 * Keeps a converter's output only where it is as long as its input. A text the converter
 * lengthens or shortens is converted a sentence at a time, so one term that changes length
 * (a character outside the Basic Multilingual Plane, say) leaves only its own sentence as
 * it was.
 */
export function lengthKeeping(convert: Convert): Convert {
  const piece = (text: string): string => {
    const out = convert(text)
    return out.length === text.length ? out : text
  }
  return (text) => {
    const out = convert(text)
    if (out.length === text.length) return out
    return text.split(PIECE_END).map(piece).join('')
  }
}

/**
 * Taiwan terms (資訊 for 信息, 軟體 for 軟件) whose replacement is as long as the
 * term, from OpenCC's "source replacement|..." dictionary text. Terms that change
 * length (隨身碟 for U盤) are left out so the text keeps its offsets.
 */
export function equalLengthTerms(dict: string): [string, string][] {
  const terms: [string, string][] = []
  for (const entry of dict.split('|')) {
    const [term, replacement] = entry.split(' ')
    if (term && replacement && term.length === replacement.length && term !== replacement) terms.push([term, replacement])
  }
  return terms
}

/** Simplified to Traditional, optionally with Taiwan terms. */
export function loadTraditional(taiwanTerms: boolean): Promise<Convert> {
  traditional ??= import('opencc-js/cn2t').then(({ Converter }) => lengthKeeping(Converter({ from: 'cn', to: 'tw' })))
  if (!taiwanTerms) return traditional
  traditionalTaiwan ??= Promise.all([traditional, import('opencc-js/cn2t'), import('opencc-js/dict/TWPhrases')]).then(
    ([toTraditional, { CustomConverter }, { default: dict }]) => {
      const terms = CustomConverter(equalLengthTerms(dict))
      return lengthKeeping((text) => terms(toTraditional(text)))
    }
  )
  return traditionalTaiwan
}

/** Traditional to Simplified: a query typed in Traditional, to search a Simplified book. */
export function loadSimplified(): Promise<Convert> {
  simplified ??= import('opencc-js/t2cn').then(({ Converter }) => Converter({ from: 'tw', to: 'cn' }))
  return simplified
}

/** What a book's opening sections showed of its Chinese. */
export interface BookChinese {
  /** the text is Chinese */
  chinese: boolean
  /** ...in Simplified characters */
  simplified: boolean
}

/**
 * The characters a book's page shows, which pick the faces of its Chinese fonts: a
 * Chinese book's own, or the ones it is shown in. Any other book (with a Chinese name in
 * it, say) follows the interface.
 */
export function shownScript(book: BookChinese, display: ChineseDisplay | undefined, language: Language): ChineseScript {
  if (book.simplified) return display?.traditional ? 'hant' : 'hans'
  if (book.chinese) return 'hant'
  return languageScript(language)
}

const ZERO_WIDTH_SPACE = '\u200b'

/** Han characters and the CJK punctuation around them. */
const CJK_CHAR = String.raw`[\u3001-\u303f\u3400-\u9fff\uf900-\ufaff\uff01-\uff60]`

/**
 * Spaces and line breaks left between Chinese characters (from scans, and from plain
 * text wrapped at a fixed width, which a browser shows as a space: 明明 朗朗) as
 * zero-width spaces: the gap goes, the length stays, so highlights keep their place.
 * Ideographic spaces (indents, verse) are not touched.
 */
export function tidyCjkSpaces(text: string): string {
  return text.replace(new RegExp(`(?<=${CJK_CHAR})[ \t\r\n]+(?=${CJK_CHAR})`, 'g'), (spaces) => ZERO_WIDTH_SPACE.repeat(spaces.length))
}

/** Tidies the stray spaces between Chinese characters in a content document. */
export function tidyDocumentSpaces(doc: Document): void {
  const root = doc.body ?? doc.documentElement
  if (!root) return
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!/[ \t\r\n]/.test(node.data)) continue
    const out = tidyCjkSpaces(node.data)
    if (out !== node.data) node.data = out
  }
}

/** Whether text has Han characters. */
export function hasHan(text: string): boolean {
  return HAN.test(text)
}

/** Whether a sample of a book is Chinese: Han characters, and hardly any kana (Japanese). */
export function isChineseText(sample: string): boolean {
  let han = 0
  let kana = 0
  for (const c of sample) {
    if (HAN.test(c)) han++
    else if (/[぀-ヿ]/.test(c)) kana++
  }
  return han >= 20 && kana < han * 0.05
}

/** Whether a sample of a book reads as Simplified: enough of its Han characters change in Traditional. */
export function looksSimplified(sample: string, toTraditional: Convert): boolean {
  const han = [...sample].filter((c) => HAN.test(c)).slice(0, 4000)
  if (han.length < 40) return false
  // in short runs, so one run the converter leaves alone doesn't hide the rest
  let changed = 0
  for (let i = 0; i < han.length; i += 100) {
    const run = han.slice(i, i + 100).join('')
    const out = toTraditional(run)
    for (let j = 0; j < run.length; j++) if (run[j] !== out[j]) changed++
  }
  return changed / han.length > SIMPLIFIED_SHARE
}

/** Converts the text of a content document in place, one text node at a time. */
export function convertDocument(doc: Document, convert: Convert): void {
  const root = doc.body ?? doc.documentElement
  if (!root) return
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement?.closest('script, style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
  })
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!HAN.test(node.data)) continue
    const out = convert(node.data)
    if (out !== node.data) node.data = out
  }
}

// ------------------------------------------------------------------ vertical text

const VERTICAL_CSS = 'html { writing-mode: vertical-rl !important; -epub-writing-mode: vertical-rl !important; }'
const CORNER_QUOTES: Record<string, string> = { '“': '「', '”': '」', '‘': '『', '’': '』' }
const LATIN = /[A-Za-z]/

/**
 * Curly quotes as the corner brackets of vertical Chinese (“” as 「」, ‘’ as 『』), one
 * character for one so offsets keep. An apostrophe inside a Latin word stays.
 */
export function cornerQuotes(text: string): string {
  return text.replace(/[“”‘’]/g, (quote, i: number, s: string) =>
    quote === '’' && LATIN.test(s[i - 1] ?? '') && LATIN.test(s[i + 1] ?? '') ? quote : CORNER_QUOTES[quote]
  )
}

/**
 * A chapter's markup set in vertical lines, with corner-bracket quotes in its text.
 * epub.js reads a chapter's writing mode once, as it loads it, so this works on the
 * markup it is about to load rather than on the page.
 */
export function verticalMarkup(xhtml: string): string {
  const style = `<style>${VERTICAL_CSS}</style>`
  const withStyle = xhtml.includes('</head>') ? xhtml.replace('</head>', `${style}</head>`) : xhtml.replace(/<body\b/, `${style}<body`)
  return withStyle.replace(/>([^<]+)</g, (_, text: string) => `>${cornerQuotes(text)}<`)
}
