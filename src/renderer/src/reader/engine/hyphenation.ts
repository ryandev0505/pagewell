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

/** Puts soft hyphens into a text, in a book's language. */
export interface Hyphenator {
  (text: string): string
  /**
   * Whether a chapter whose text begins so is hyphenated: always, unless the book names no
   * language and its patterns are a guess (English), which takes only text that reads as English
   */
  takes(sample: string): boolean
}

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

/** The three-letter names (ISO 639-2) a book's package may give the languages hyphenated. */
const THREE_LETTER: Record<string, string> = { eng: 'en', deu: 'de', ger: 'de', fra: 'fr', fre: 'fr', spa: 'es', ita: 'it', por: 'pt', nld: 'nl', dut: 'nl' }

/**
 * The language a book is hyphenated in: its package's, by its two-letter name; '' for a book
 * that names none, or says it is undetermined (a Kindle book that names none is opened as
 * "und") or in several.
 */
export function hyphenationLanguage(language: string | undefined): string {
  const base = (language ?? '').trim().toLowerCase().split(/[-_]/)[0]
  if (!base || base === 'und' || base === 'mul') return ''
  return THREE_LETTER[base] ?? base
}

/**
 * Words that make up a good part of any English text, and next to none of a text in another
 * language written in Latin letters (no a, in, is, so, was, on, he, me, no: French, German,
 * Dutch, Italian or Spanish words too).
 */
const ENGLISH_WORDS = new Set(
  'the and of to that it for with as his be at by you had not her she but which have from they this were are or my all said one would there their we been him what if when who them into your could'.split(' ')
)

/**
 * Whether a text reads as English: of its first few hundred words, at least one in eight is
 * one of the commonest English ones (a chapter of an English novel: a third; of a French or
 * German one: none). Fewer than twenty words do not tell.
 */
export function readsAsEnglish(text: string): boolean {
  const words = text.slice(0, 6000).toLowerCase().match(/\p{L}+/gu)?.slice(0, 400) ?? []
  if (words.length < 20) return false
  let common = 0
  for (const word of words) if (ENGLISH_WORDS.has(word)) common++
  return common / words.length >= 0.125
}

/**
 * A hyphenator for the book's language, or null (e.g. Chinese, which is not hyphenated). A
 * book that names no language is taken for English where its text reads as English, and is
 * not hyphenated elsewhere: English patterns break a French word where it does not break
 * (con-sid-érer), and keep a German noun whole for its capital.
 */
export async function loadHyphenator(language: string | undefined): Promise<Hyphenator | null> {
  const named = hyphenationLanguage(language)
  const base = named || 'en'
  const load = LOADERS[base]
  if (!load) return null
  const mod = await load()
  const fn = mod.hyphenateSync ?? mod.default?.hyphenateSync
  if (!fn) return null
  const options = { hyphenChar: SHY, minWordLength: 6 }
  const hyphenate = (text: string): string => {
    // a run of letters longer than any word (a broken or hostile book's) is left whole, unread:
    // the patterns take time with the square of a word's length (100,000 letters: seconds)
    let out = ''
    let from = 0
    for (const run of text.matchAll(OVERLONG)) {
      out += fn(text.slice(from, run.index), options) + run[0]
      from = run.index + run[0].length
    }
    return tameHyphens(from ? out + fn(text.slice(from), options) : fn(text, options), base === 'en')
  }
  return Object.assign(hyphenate, { takes: named ? () => true : readsAsEnglish })
}

/** A word as the hyphenator leaves it: letters, its soft hyphens, and what joins its parts (well-known, www.gutenberg.org). */
const WORD = /[\p{L}\p{M}\u00ad'’]+(?:[-‐./@_][\p{L}\p{M}\u00ad'’]+)*/gu
const LETTER = /[\p{L}\p{M}]/u
/** Longer than any word a page sets (Donaudampfschifffahrtsgesellschaftskapitän has 42 letters). */
const LONGEST_WORD = 64
/** A run of letters longer than any word. */
const OVERLONG = new RegExp(`[\\p{L}\\p{M}]{${LONGEST_WORD + 1},}`, 'gu')

/** A title before a name, or a name's initial: the word after its full stop starts no sentence (Mr. Bennet). */
const BEFORE_NAME = /(?:^|[^\p{L}])(?:Mr|Mrs|Ms|Messrs|Dr|St|Mt|Prof|Rev|Hon|Capt|Col|Gen|Lt|Sgt|Jr|Sr|\p{Lu})$/u

/**
 * Whether the word at `at` in `text` starts a sentence, a quotation or the text: what comes
 * before it is an opening quote, or past spaces, a sentence's end, and not a title's full stop.
 */
function startsSentence(text: string, at: number): boolean {
  let i = at - 1
  if (i >= 0 && /["“‘(\[]/.test(text[i])) return true
  while (i >= 0 && /[\s"“‘'(\[]/.test(text[i])) i--
  if (i < 0) return true
  if (!/[.!?]/.test(text[i])) return false
  return text[i] !== '.' || !BEFORE_NAME.test(text.slice(Math.max(0, i - 8), i))
}

/**
 * The soft hyphens a book's page keeps, of those the patterns put in: a word breaks with at
 * least two letters before the hyphen and three after it (peri-od, a two-letter end, reads
 * as a slip), and not at all where it is joined to another by a hyphen (draw-ing-room), it
 * is part of an address (www.guten-berg.org), it is set in capitals (ORANGE MARMALADE), or it
 * is longer than a word is (a broken or hostile book's). In English (`english`), not where its first letter is a capital in the
 * middle of a sentence either (Eliz-abeth: a name); a German noun breaks as any word does.
 * One pass over the text, and two over each word.
 */
export function tameHyphens(text: string, english = false): string {
  return text.replace(WORD, (word, at: number) => {
    if (!word.includes(SHY)) return word
    const whole = word.replaceAll(SHY, '')
    if (whole.length > LONGEST_WORD || /[-‐./@_]/.test(word) || !/\p{Ll}/u.test(word)) return whole
    if (english && /^\p{Lu}/u.test(word) && !startsSentence(text, at)) return whole
    const chars = [...word]
    // the letters after each place in the word, counted once from its end
    const after = new Array<number>(chars.length + 1).fill(0)
    for (let i = chars.length - 1; i >= 0; i--) after[i] = after[i + 1] + (LETTER.test(chars[i]) ? 1 : 0)
    let before = 0
    let out = ''
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i]
      if (c !== SHY) {
        if (LETTER.test(c)) before++
        out += c
      } else if (before >= 2 && after[i + 1] >= 3) {
        out += c
      }
    }
    return out
  })
}

/** Elements whose text is left as the book has it: code, and what is not text. */
export const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'PRE', 'CODE', 'KBD', 'SAMP', 'TT', 'TEXTAREA', 'SVG', 'MATH', 'TITLE'])
const HYPHENATABLE = /[A-Za-zÀ-ÖØ-öø-ÿĀ-ž]{6}/
/** Headings, and blocks set as a title is (centred, or a third larger than the text): their words stay whole. */
const HEADINGS = 'h1, h2, h3, h4, h5, h6, [data-folio-heading]'
const BLOCK = 'p, div, li, dd, dt, td, th, blockquote, figcaption, caption, section, body'

/** Inserts soft hyphens into the text of a content document (once). */
export function hyphenateDocument(doc: Document, hyphenate: Hyphenator): void {
  const body = doc.body
  if (!body || body.hasAttribute('data-folio-hyphenated')) return
  if (!hyphenate.takes(body.textContent?.slice(0, 6000) ?? '')) {
    body.setAttribute('data-folio-hyphenated', '')
    return
  }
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
 * Text as the reader means it: without the soft hyphens hyphenation adds, the
 * zero-width spaces and word joiners that stand in for stray spaces between Chinese
 * characters, or the word joiners and zero-width spaces that hold a dash to the word
 * before it (dashes.ts); and with an ordinary space before a spaced dash, which the page
 * sets as a no-break one.
 */
export function stripSoftHyphens(text: string): string {
  return text.replace(/[\u00ad\u200b\u2060]/g, '').replace(/\u00a0(?=[\u2013\u2014\u2e3a\u2e3b])/g, ' ')
}

/**
 * Offset in `data` counted without soft hyphens, nor the characters at the offsets
 * `added` (in order: the characters dashes.ts puts in).
 */
export function visibleOffset(data: string, raw: number, added: readonly number[] = []): number {
  let n = 0
  let next = 0
  for (let i = 0; i < raw && i < data.length; i++) {
    if (next < added.length && added[next] === i) {
      next++
      continue
    }
    if (data.charCodeAt(i) !== 0xad) n++
  }
  return n
}

/**
 * The raw offset in `data` of an offset counted without soft hyphens, nor the characters
 * at the offsets `added`. It lands after any such characters there, so a highlight never
 * starts on a hyphen shown at a line break.
 */
export function rawOffset(data: string, visible: number, added: readonly number[] = []): number {
  let count = 0
  let next = 0
  for (let i = 0; i < data.length; i++) {
    if (next < added.length && added[next] === i) {
      next++
      continue
    }
    if (data.charCodeAt(i) === 0xad) continue
    if (count === visible) return i
    count++
  }
  return data.length
}
