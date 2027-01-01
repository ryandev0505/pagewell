/**
 * Chinese books shown in the other set of characters: Simplified books in Traditional,
 * Traditional books in Simplified. Only the page is converted, never the book file, and
 * every converted string keeps its length: CFIs, highlights and search offsets taken on
 * the converted page point at the same text in the book.
 *
 * The converters (opencc-js, about 1 MB of dictionaries) load only when a book needs
 * them.
 */

import { type ChineseScript, languageScript } from '@shared/language'
import type { ChineseDisplay, Language } from '@shared/types'
import { changeMarkupText } from './apostrophes'

export type Convert = (text: string) => string

/** Han ideographs: CJK Unified (with Extension A) and Compatibility Ideographs. */
const HAN = /[㐀-䶿一-鿿豈-﫿]/
const HAN_EACH = new RegExp(HAN, 'g')

/** A share of changed Han characters above which a sample reads as the other set of characters. */
const CHANGED_SHARE = 0.03
/**
 * ...and below which a sample that reads as Simplified is Traditional text with Simplified
 * characters mixed in, as some transcriptions are (Project Gutenberg's 紅樓夢: 3.5% of its
 * characters change in Traditional; a Simplified book, over 25%).
 */
const MIXED_SHARE = 0.12

let traditional: Promise<Convert> | null = null
let traditionalTaiwan: Promise<Convert> | null = null
let simplified: Promise<Convert> | null = null
let oneForm: Promise<Convert> | null = null
let simplifiedShown: Promise<Convert> | null = null
let simplifiedMainland: Promise<Convert> | null = null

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

/**
 * OpenCC's Simplified to Traditional (Taiwan), with phrases of our own put first, both where
 * it segments the text and where it converts it. OpenCC gives a Simplified character that
 * stands for several Traditional ones (干: 乾 幹 干) the one its phrases name, or else the most
 * common one; the phrases name the right one where its own name the wrong one or none
 * (舌頭乾, 千萬里, 子、丑、寅).
 */
export async function traditionalWith(phrases: string): Promise<Convert> {
  const [{ ConverterBuilder }, preset, { default: stPhrases }] = await Promise.all([
    import('opencc-js/core'),
    import('opencc-js/preset/cn2t'),
    import('opencc-js/dict/STPhrases')
  ])
  const s2tw = preset.configs.s2tw
  // (a list of dictionaries, though opencc-js types it as one)
  const segmentation = typeof s2tw.segmentation === 'string' ? [s2tw.segmentation] : (s2tw.segmentation as unknown as string[])
  const [convert, ...chain] = s2tw.conversionChain
  const ours = [phrases, taiwanForms(stPhrases)].filter(Boolean)
  const configs = {
    ...preset.configs,
    s2tw: { ...s2tw, segmentation: [...ours, ...segmentation], conversionChain: [[...ours, ...convert], ...chain] }
  }
  return ConverterBuilder({ ...preset, configs })({ from: 'cn', to: 'tw' })
}

/**
 * Characters OpenCC's phrases give where Taiwan writes another (老孃, 揹著: 老娘, 背著, as
 * the Ministry of Education's dictionary has them), as phrases of our own that give Taiwan's.
 */
const TAIWAN_FORMS: [string, string][] = [
  ['孃', '娘'],
  ['揹', '背']
]

/** OpenCC's phrases that give one of TAIWAN_FORMS's characters, giving Taiwan's instead. */
export function taiwanForms(dict: string): string {
  const out: string[] = []
  for (const entry of dict.split('|')) {
    const [source, target] = entry.split(' ')
    if (!target || !TAIWAN_FORMS.some(([from]) => target.includes(from))) continue
    out.push(`${source} ${TAIWAN_FORMS.reduce((t, [from, to]) => t.replaceAll(from, to), target)}`)
  }
  return out.join('|')
}

/** Simplified to Traditional, optionally with Taiwan terms. */
export function loadTraditional(taiwanTerms: boolean): Promise<Convert> {
  traditional ??= import('./cn2t-phrases').then(({ PHRASES }) => traditionalWith(PHRASES)).then(lengthKeeping)
  if (!taiwanTerms) return traditional
  traditionalTaiwan ??= Promise.all([traditional, import('opencc-js/core'), import('opencc-js/dict/TWPhrases')]).then(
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

/**
 * Gives every way to write a character one form (聽 and 听; 裡, 裏 and 里), to compare texts
 * whose characters are of either set, or of both. A character at a time, whatever word it is
 * in: what comes out is not a text to read (著作 is 着作).
 */
export function loadOneForm(): Promise<Convert> {
  oneForm ??= loadSimplified().then((simplify) => {
    const forms = new Map<string, string>()
    const formOf = (char: string): string => {
      let form = forms.get(char)
      // (more than once: 麼 becomes 么, and 么 becomes 幺)
      if (form === undefined) forms.set(char, (form = simplify(simplify(simplify(char)))))
      return form
    }
    return (text) => text.replace(HAN_EACH, formOf)
  })
  return oneForm
}

/**
 * loadOneForm for words looked for in a book, when they have Chinese to compare. One character
 * alone is looked for as it is: 里 would find each 裡 of the book.
 */
export async function formForSearch(query: string): Promise<Convert | undefined> {
  return (query.match(HAN_EACH)?.length ?? 0) > 1 ? loadOneForm() : undefined
}

/**
 * Traditional to Simplified, for showing a Traditional book in Simplified, optionally
 * with mainland terms (软件 for 軟體). The terms are changed while the text is still
 * Traditional, as OpenCC's Taiwan-to-mainland dictionary has them.
 */
export function loadSimplifiedDisplay(mainlandTerms: boolean): Promise<Convert> {
  simplifiedShown ??= loadSimplified().then(lengthKeeping)
  if (!mainlandTerms) return simplifiedShown
  simplifiedMainland ??= Promise.all([loadSimplified(), import('opencc-js/t2cn'), import('opencc-js/dict/TWPhrasesRev')]).then(
    ([toSimplified, { CustomConverter }, { default: dict }]) => {
      const terms = CustomConverter(equalLengthTerms(dict))
      return lengthKeeping((text) => toSimplified(terms(text)))
    }
  )
  return simplifiedMainland
}

/** The converter for how a book is shown, or null when it is shown as it is. */
export function loadDisplayConverter(display: {
  traditional: boolean
  taiwanTerms: boolean
  simplified: boolean
  mainlandTerms: boolean
}): Promise<Convert | null> {
  if (display.traditional) return loadTraditional(display.taiwanTerms)
  if (display.simplified) return loadSimplifiedDisplay(display.mainlandTerms)
  return Promise.resolve(null)
}

/**
 * A surname, before one or two characters more, that Traditional writes as Simplified does, and
 * that a converter of text takes for a word: 余华 is 余華, and not 餘華.
 */
const SURNAMES = '(?<!\\p{Script=Han})([余范于郁岳涂游朴干])'
const AFTER_A_NAME = '(?:[主选選][编編]|[编編]?[著译譯]|[编編撰绘繪注校等文图圖])?(?!\\p{Script=Han})'
const SAME_SURNAME = new RegExp(`${SURNAMES}(?=\\p{Script=Han}{1,2}${AFTER_A_NAME}|[·・‧•])`, 'u')
const NAME = new RegExp(`${SURNAMES}(\\p{Script=Han}{1,2}?)(?=${AFTER_A_NAME})`, 'gu')

/** An author's name (or several) in the characters a book is shown in. */
export function convertName(name: string, convert: Convert): string {
  return name
    .split(SAME_SURNAME)
    .map((part, i) => (i % 2 ? part : convert(part)))
    .join('')
}

/**
 * A converter that writes a book's authors as `convertName` does where its text names them, as a
 * title page and a preface do: at the start or the end of a phrase, for within one 其余华人 has
 * the letters of 余华, and 由于丹麦 those of 于丹.
 */
export function withNames(convert: Convert, authors: string): Convert {
  // (于是 is an author's name as well, and begins every other sentence)
  const names = Array.from(authors.matchAll(NAME), ([, surname, given]) => ({ name: surname + given, shown: surname + convert(given) })).filter(({ name, shown }) => convert(name) !== shown && name !== '于是')
  return names.reduce<Convert>((rest, { name, shown }) => {
    const alone = new RegExp(`(?<!\\p{Script=Han})${name}|${name}(?!\\p{Script=Han})`, 'u')
    return (text) => (text.includes(name) ? text.split(alone).map(rest).join(shown) : rest(text))
  }, convert)
}

/** What a book's opening sections showed of its Chinese. */
export interface BookChinese {
  /** the text is Chinese */
  chinese: boolean
  /** ...in Simplified characters */
  simplified: boolean
  /** ...or in Traditional ones with Simplified characters mixed in (set in the Traditional faces) */
  mixed?: boolean
}

/**
 * The characters a book's page shows, which pick the faces of its Chinese fonts: a
 * Chinese book's own, or the ones it is shown in. Any other book (with a Chinese name in
 * it, say) follows the interface.
 */
export function shownScript(book: BookChinese, display: ChineseDisplay | undefined, language: Language): ChineseScript {
  if (book.simplified && !book.mixed) return display?.traditional ? 'hant' : 'hans'
  if (book.chinese) return display?.simplified ? 'hans' : 'hant'
  return languageScript(language)
}

/**
 * Whether a reader takes a book for a Simplified one, to offer it in the other characters: a
 * Traditional book with Simplified characters mixed in (紅樓夢) is offered in Traditional
 * throughout, except to a reader of Simplified Chinese, who reads it as the Traditional book
 * it is, in Simplified.
 */
export function readsAsSimplified(book: BookChinese, language: Language): boolean {
  return book.simplified && !(book.mixed && language === 'zh-CN')
}

/**
 * The other characters a book is offered in, once, as it opens: a Simplified book in
 * Traditional (unless the interface is in Simplified Chinese), a Traditional book in
 * Simplified under the Simplified Chinese interface (readsAsSimplified).
 */
export function offeredConversion(
  book: BookChinese & { traditional: boolean },
  language: Language
): 'traditional' | 'simplified' | null {
  if (readsAsSimplified(book, language)) return language === 'zh-CN' ? null : 'traditional'
  if (book.traditional || book.simplified) return language === 'zh-CN' ? 'simplified' : null
  return null
}

const ZERO_WIDTH_SPACE = '\u200b'
const WORD_JOINER = '\u2060'

/** Han characters and the CJK punctuation around them. */
const CJK_CHAR = String.raw`[\u3001-\u303f\u3400-\u9fff\uf900-\ufaff\uff01-\uff60]`
/** Chinese punctuation a line may not start with (closing), and punctuation it may not end with (opening). */
const CLOSING = '、。，．：；？！）〕］｝〉》」』】〙〗〟｠'
const OPENING = '（〔［｛〈《「『【〘〖〝｟'
const NO_LINE_START = new RegExp(`[${CLOSING}…‥”’]`)
const NO_LINE_END = new RegExp(`[${OPENING}“‘]`)

/**
 * Spaces and line breaks left between Chinese characters (from scans, and from plain
 * text wrapped at a fixed width, which a browser shows as a space: 明明 朗朗) as
 * zero-width spaces: the gap goes, the length stays, so highlights keep their place.
 * A zero-width space lets a line break there, so a gap before a closing mark or after an
 * opening one is a word joiner instead (a line began with the comma of 海藏中⏎，那一塊).
 * Ideographic spaces (indents, verse) are not touched.
 *
 * Between two punctuation marks (道：⏎「大哥, 「十常侍」⏎。) any character at all keeps the
 * browser from setting the pair close, as it does everywhere else on the page: there the
 * marks close up and the gap goes beside them, the same length, where a line may break as it
 * could before. A closing mark keeps its place (the gap goes after the pair: 」。), and an
 * opening one too (the gap goes before: 道, a word joiner, ：「大哥), as the marks a
 * highlight most often ends after and starts at; the other mark moves by the gap.
 * `fixed`: the first characters belong to another text node, and stay where they are.
 */
export function tidyCjkSpaces(text: string, fixed = 0): string {
  return text
    .replace(PAIR_GAP, (pair: string, first: string, spaces: string, second: string, at: number, all: string) => {
      // an opening mark keeps its place, where a highlight made before 1.9 may start (「大哥):
      // the gap goes before the pair (unless the first mark is another node's, `fixed`)
      if (OPENING.includes(second) && at >= fixed) {
        const glued = NO_LINE_START.test(first) || NO_LINE_END.test(all.charAt(at - 1))
        return (glued ? WORD_JOINER : ZERO_WIDTH_SPACE).repeat(spaces.length) + first + second
      }
      const glued = NO_LINE_START.test(all.charAt(at + pair.length)) || NO_LINE_END.test(second)
      return first + second + (glued ? WORD_JOINER : ZERO_WIDTH_SPACE).repeat(spaces.length)
    })
    .replace(CJK_GAP, (spaces: string, at: number, all: string) => {
      const glued = NO_LINE_START.test(all.charAt(at + spaces.length)) || NO_LINE_END.test(all.charAt(at - 1))
      return (glued ? WORD_JOINER : ZERO_WIDTH_SPACE).repeat(spaces.length)
    })
    .replace(MARK_GAP, (spaces: string) => WORD_JOINER.repeat(spaces.length))
}

/** Two punctuation marks with a gap between them: ：⏎「, 」⏎。 (see tidyCjkSpaces). */
const PAIR_GAP = new RegExp(`([${CLOSING}${OPENING}])([ \\t\\r\\n]+)([${CLOSING}${OPENING}])`, 'g')

/**
 * Curly quotes, which a mainland edition sets between Chinese characters (“…”, ‘…’): a few
 * at most (”’), so that a broken book's long run of them is not looked back over from each
 * place in it, in time with the square of its length.
 */
const CURLY = '[‘’“”]{0,4}'
/** Whitespace with Chinese on both sides, curly quotes in between allowed (？”⏎祖, ：⏎“静). */
const CJK_GAP = new RegExp(`(?<=${CJK_CHAR}${CURLY})[ \t\r\n]+(?=${CURLY}${CJK_CHAR})`, 'g')
/**
 * Whitespace before a closing mark or after an opening one, whatever is on its other side
 * (櫥?⏎，不遂: the ? stands for a character the transcriber lacked).
 */
const MARK_GAP = new RegExp(String.raw`(?<=\S)[ \t\r\n]+(?=[${CLOSING}])|(?<=[${OPENING}])[ \t\r\n]+(?=\S)`, 'g')

/**
 * Tidies the stray spaces between Chinese characters in a content document. A line that
 * runs on from the one before (after a <br> the page hides: a line of prose wrapped at a
 * fixed width, see chinese-paragraphs.ts) is tidied as part of it: the line break that
 * starts it (⏎，卻與眾就寢) is a gap like any other.
 */
export function tidyDocumentSpaces(doc: Document): void {
  const root = doc.body ?? doc.documentElement
  if (!root) return
  const view = doc.defaultView
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!/[ \t\r\n]/.test(node.data)) continue
    const prev = node.previousSibling as Element | null
    const joined = prev?.nodeName.toLowerCase() === 'br' && view?.getComputedStyle(prev).display === 'none'
    const before = joined ? lastChar(prev.previousSibling?.textContent ?? '') : ''
    const out = tidyCjkSpaces(before + node.data, before.length).slice(before.length)
    if (out !== node.data) node.data = out
  }
}

/** The last character of a text (both halves of one outside the Basic Multilingual Plane). */
function lastChar(text: string): string {
  const code = text.charCodeAt(text.length - 1)
  return text.slice(code >= 0xdc00 && code <= 0xdfff ? -2 : -1)
}

/** Big5's small and vertical forms of punctuation, and the forms a book is set in. */
const SMALL_FORMS: Record<string, string> = {
  '﹐': '，',
  '﹑': '、',
  '﹒': '．',
  '﹔': '；',
  '﹕': '：',
  '﹖': '？',
  '﹗': '！',
  '﹙': '（',
  '﹚': '）',
  '﹛': '｛',
  '﹜': '｝',
  '﹝': '〔',
  '﹞': '〕',
  '︰': '：',
  '︓': '：'
}
const SMALL_FORM = /[﹐-﹞︰︓]/g
const ASCII_PUNCTUATION: Record<string, string> = { ',': '，', ';': '；', ':': '：', '!': '！' }
/** ASCII punctuation between two Chinese characters (not ?, which stands for one the transcriber lacked: 編作?子). */
const ASCII_BETWEEN_HAN = /(?<=[㐀-䶿一-鿿豈-﫿])[,;:!](?=[㐀-䶿一-鿿豈-﫿])/g
/** A full-width full stop after a Chinese character or a closing quote: where a sentence may end. */
const FULL_STOP = /(?<=[㐀-䶿一-鿿豈-﫿”’」』])[．﹒]/g

/**
 * Punctuation as a Chinese book is set: the small forms (﹔﹖﹐) and the vertical colon (︰)
 * of Big5-era text, which Project Gutenberg's Chinese books carry and a font draws narrow
 * and low, and off the column in vertical lines; and ASCII , ; : ! between Chinese
 * characters. With fullStops (endsWithFullStops), a full stop after a sentence is a 。.
 * One character for one, so offsets keep.
 */
export function fullWidthPunctuation(text: string, fullStops = false): string {
  const out = text.replace(SMALL_FORM, (c) => SMALL_FORMS[c] ?? c).replace(ASCII_BETWEEN_HAN, (c) => ASCII_PUNCTUATION[c])
  return fullStops ? out.replace(FULL_STOP, '。') : out
}

/** The fewest sentence ends a book's sample shows before it is taken to end them with ．. */
const MIN_FULL_STOPS = 20

/**
 * Whether a book ends its sentences with the full-width full stop (．), as many GB-era texts
 * do, more often than with 。: read once, from its opening text (a page of names in another
 * book, 安娜．卡列尼娜, is no sentence). A Traditional face draws ． as a middle dot, the
 * mark that parts a foreign name, which a book that uses it so keeps.
 */
export function endsWithFullStops(sample: string): boolean {
  const stops = sample.match(FULL_STOP)?.length ?? 0
  return stops >= MIN_FULL_STOPS && stops > (sample.match(/。/g)?.length ?? 0)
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

/** Whether enough of a sample's Han characters change under a converter. */
function changesUnder(sample: string, convert: Convert): boolean {
  return changedShare(sample, convert) > CHANGED_SHARE
}

/** The share of a sample's Han characters that change under a converter (0 for too short a sample). */
function changedShare(sample: string, convert: Convert): number {
  const han = [...sample].filter((c) => HAN.test(c)).slice(0, 4000)
  if (han.length < 40) return 0
  // in short runs, so one run the converter leaves alone doesn't hide the rest
  let changed = 0
  for (let i = 0; i < han.length; i += 100) {
    const run = han.slice(i, i + 100).join('')
    const out = convert(run)
    for (let j = 0; j < run.length; j++) if (run[j] !== out[j]) changed++
  }
  return changed / han.length
}

/** Whether a sample of a book reads as Simplified: enough of its Han characters change in Traditional. */
export function looksSimplified(sample: string, toTraditional: Convert): boolean {
  return changesUnder(sample, toTraditional)
}

/**
 * Whether a sample that reads as Simplified is Traditional text with Simplified characters
 * mixed in: too few of its Han characters change in Traditional for a Simplified book.
 */
export function looksMixed(sample: string, toTraditional: Convert): boolean {
  const share = changedShare(sample, toTraditional)
  return share > CHANGED_SHARE && share < MIXED_SHARE
}

/** Whether a sample of a book reads as Traditional: enough of its Han characters change in Simplified. */
export function looksTraditional(sample: string, toSimplified: Convert): boolean {
  return changesUnder(sample, toSimplified)
}

/** Code, a program's output, keys and variables: text set as typed, whose punctuation is part of it. */
export const CODE = 'pre, code, kbd, samp, tt, var'

/**
 * Converts the text of a content document in place, one text node at a time, but for the
 * text in `skip` (CODE as well, for its punctuation: print("你好,世界") keeps its comma).
 */
export function convertDocument(doc: Document, convert: Convert, skip = 'script, style'): void {
  const root = doc.body ?? doc.documentElement
  if (!root) return
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) => (node.parentElement?.closest(skip) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
  })
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!HAN.test(node.data)) continue
    const out = convert(node.data)
    if (out !== node.data) node.data = out
  }
}

// ------------------------------------------------------------------ vertical text

// a page runs to its last line, as in a printed book (the default keeps two lines of a
// paragraph together, leaving a blank line at the left of some pages)
const VERTICAL_CSS = 'html { writing-mode: vertical-rl !important; -epub-writing-mode: vertical-rl !important; orphans: 1; widows: 1; }'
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

const CURLY_QUOTES: Record<string, string> = { '「': '“', '」': '”', '『': '‘', '』': '’' }

/**
 * Corner brackets as the curly quotes of horizontal text in mainland China (「」 as “”,
 * 『』 as ‘’), one character for one. Vertical text keeps corner brackets everywhere.
 */
export function curlyQuotes(text: string): string {
  return text.replace(/[「」『』]/g, (quote) => CURLY_QUOTES[quote])
}

/**
 * A chapter's markup set in vertical lines, with corner-bracket quotes in its text.
 * epub.js reads a chapter's writing mode once, as it loads it, so this works on the
 * markup it is about to load rather than on the page.
 */
export function verticalMarkup(xhtml: string): string {
  return withStyle(changeMarkupText(xhtml, cornerQuotes), VERTICAL_CSS)
}

// Every element: a book made in vertical lines sets them on its body, or on blocks in it.
// Its margins at the left and right were the space before and after a block of vertical
// lines (草枕 keeps 12em clear after its text); beside horizontal lines they narrow the column.
const HORIZONTAL_CSS =
  'html, body, body * { writing-mode: horizontal-tb !important; -epub-writing-mode: horizontal-tb !important; } ' +
  'body :is(div, section, article, p, h1, h2, h3, h4, h5, h6) { margin-left: 0 !important; margin-right: 0 !important; }'

/** The markup of a chapter its publisher made in vertical lines, set in horizontal ones. */
export function horizontalMarkup(xhtml: string): string {
  return withStyle(xhtml, HORIZONTAL_CSS)
}

/**
 * The same for a chapter as it has loaded, when it turns out to be in vertical lines: its style
 * sheets say so of the page, of its body, or of the one block that all of it is in.
 */
export function setInHorizontalLines(doc: Document): void {
  const view = doc.defaultView
  for (let el: Element | null = doc.documentElement; view && el; ) {
    if (view.getComputedStyle(el).writingMode.startsWith('vertical')) {
      const style = doc.createElement('style')
      style.textContent = HORIZONTAL_CSS
      doc.head.append(style)
      return
    }
    el = el === doc.documentElement ? doc.body : el.childElementCount === 1 ? el.firstElementChild : null
  }
}

function withStyle(xhtml: string, css: string): string {
  const style = `<style>${css}</style>`
  return xhtml.includes('</head>') ? xhtml.replace('</head>', `${style}</head>`) : xhtml.replace(/<body\b/, `${style}<body`)
}
