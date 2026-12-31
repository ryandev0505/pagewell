// How words typed in a search are matched with a text: a book's, or a title in the library. Pure
// functions, so that they can be tested without a page.

/** What a reader neither sees nor types: soft hyphens, joiners. */
const UNSEEN = '\\u00ad\\u200b-\\u200d\\u2060\\ufeff'
const UNSEEN_ANY = new RegExp(`[${UNSEEN}]`, 'g')
/** ...but these make a letter (می‌خواهد) or a picture (a family) what it is, where it is read. */
const UNSEEN_IN_QUOTE = /[\u00ad\u200b\u2060\ufeff]/g
/** Characters that look like another: ligatures, a PDF's radicals for characters (⽼ for 老), Arabic letters as they join, µ and μ. */
const LOOKALIKE = /[\u00b5\u037e\u2f00-\u2fd5\uf900-\ufdcf\ufdf0-\ufdfb\ufe70-\ufefc]/g

/** Chinese and Japanese, and their punctuation: no space goes between two of them (Korean has spaces). */
const CJK = '[\\u2e80-\\u2fff\\u3001-\\u312f\\u3190-\\ua4cf\\uf900-\\ufaff\\uff00-\\uff9f\\u{20000}-\\u{3ffff}]'
/** What stands in for where the words found begin and end, while the text around them is tidied: in no text. */
const BEGIN = '\ufdd0'
const END = '\ufdd1'
const BESIDE = `[‘’“”"'${BEGIN}${END}]{0,4}`
/**
 * The end of a line of the file between two Chinese characters (士⏎隱), quotation marks aside:
 * the page shows none (tidyCjkSpaces in chinese.ts).
 */
const gap = (space: string): RegExp => new RegExp(`(?<=${CJK}${BESIDE})[${space}]+(?=${BESIDE}${CJK})`, 'gu')
const GAP = gap(`\\s${UNSEEN}`)
const LINE_GAP = gap(' \\t\\r\\n')
/** The same in what is typed, where a quotation mark is the first of it or the last. */
const GAP_AT_AN_END = new RegExp(`(?<=^[‘’“”"']{1,4})\\s+(?=${CJK})|(?<=${CJK})\\s+(?=[‘’“”"']{1,4}$)`, 'gu')

/**
 * A text as it is compared: in lower case, its quotation marks and apostrophes as a keyboard has
 * them (don’t is typed don't, and 「好」 is shown as “好” in Simplified), any white space, a line's
 * end in the file too, one space, and none between Chinese characters.
 */
export function folded(text: string): string {
  return text
    .replace(GAP, '')
    .replace(UNSEEN_ANY, '')
    .replace(LOOKALIKE, (char) => char.normalize('NFKC'))
    .replace(/[‘’‚‛ʼ′『』]/g, "'")
    .replace(/[“”„‟″「」]/g, '"')
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/\s+/g, ' ')
    // (Turkish i with and without its dot)
    .replace(/[İı]/g, 'i')
    .toLowerCase()
    .replace(/ς/g, 'σ')
}

/**
 * Where a text holds the words looked for: the first letter of each place, and the one after its
 * last. `oneForm` (chinese.ts), to find Chinese in either set of characters.
 */
export function placesOf(text: string, query: string, oneForm: (text: string) => string = (same) => same): [start: number, end: number][] {
  const wanted = oneForm(folded(query.trim().replace(GAP_AT_AN_END, '')).trim())
  if (!wanted || !oneForm(folded(text)).includes(wanted)) return []
  // (which letter of the text each folded one comes from: only worked out for a text that has the words)
  let all = ''
  const from: number[] = []
  let space = false
  const gaps = new Map([...text.matchAll(GAP)].map((m) => [m.index, m[0].length]))
  for (let i = 0; i < text.length; ) {
    if (gaps.has(i)) {
      i += gaps.get(i)!
      continue
    }
    const char = String.fromCodePoint(text.codePointAt(i)!)
    const letters = oneForm(folded(char))
    // (of a run of white space, one)
    if (letters && !(space && letters === ' ')) {
      all += letters
      for (let k = 0; k < letters.length; k++) from.push(i)
    }
    if (letters) space = letters === ' '
    i += char.length
  }
  const places: [number, number][] = []
  for (let at = all.indexOf(wanted); at >= 0; at = all.indexOf(wanted, at + 1)) {
    const last = from[at + wanted.length - 1]
    places.push([from[at], last + String.fromCodePoint(text.codePointAt(last)!).length])
  }
  return places
}

/*
 * A title or an author looked for in the library, as a reader remembers it: some of its words,
 * in any order, without the accents, and Marquez, letranger and JK Rowling for what is written
 * Márquez, L’Étranger and J. K. Rowling.
 */

/** What stands between words. (Not & and what else a title can have in a word: C++, C#.) */
const BETWEEN = /[\s"“”„‟″「」『』«»‹›()[\]{}<>《》〈〉【】〔〕,、。;:!?/|]+/u
const BETWEEN_ALL = new RegExp(BETWEEN, 'gu')
/** What joins two words, or stands in one, and is typed or left out: Catch-22, L’Étranger, J.K., 賈西亞‧馬奎斯. (Not the point of 1.5.) */
const JOINTS = /['\u2010-\u2015\u00b7\u2022\u2027\u30fb-]|(?<!\d)\.|\.(?!\d)/gu
/** Apostrophes that NFKC would make a space and an accent. */
const APOSTROPHES = /[`´ʻ]/g
/** The accents of Latin, Greek and Cyrillic letters: not the marks that make another kana (か, が). */
const ACCENTS = /[\u0300-\u036f]/g
/** Letters with an accent that isn't a mark of its own. */
const LETTERS: Record<string, string> = { ø: 'o', ł: 'l', đ: 'd', ð: 'd', ħ: 'h', ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th' }
/** The space between two initials (j k rowling), and initials typed with spaces between them. */
const INITIALS_GAP = /(?<=(?<![\p{L}\p{N}])\p{Ll}) (?=\p{Ll}(?![\p{L}\p{N}]))/gu
const TYPED_WORD = /(?<!\S)\p{Ll}\.?(?: \p{Ll}\.?)+(?!\S)|\S+/gu

/** A text with its full-width characters and its apostrophes as a keyboard has them. */
const keyed = (text: string): string => text.replace(APOSTROPHES, "'").normalize('NFKC')
const plain = (text: string): string =>
  folded(text.normalize('NFKD').replace(ACCENTS, '').normalize('NFC')).replace(/[øłđðħßæœþ]/g, (letter) => LETTERS[letter])

/** A text as words are looked for in it. */
export interface Findable {
  /** as it stands, but for its case and width */
  whole: string
  /** without accents, and what joins its words left out: catch22, letranger, jk rowling */
  joined: string
  /** the same with a space in its place, and one before the first word: catch 22, l etranger, j k rowling */
  apart: string
}

type Convert = (text: string) => string

/** How well what is typed was found, the best first. */
export const FOUND = ['typed', 'phrase', 'words'] as const
type Found = (typeof FOUND)[number]

const joinedOf = (words: string): string => words.replace(JOINTS, '').replace(INITIALS_GAP, '')
const apartOf = (words: string): string => ` ${words.replace(JOINTS, ' ').trim().replace(/ +/g, ' ')}`

/** `oneForm` (chinese.ts), for words in Chinese: 三體 finds 三体, and 红楼梦 紅樓夢. */
export function findable(text: string, oneForm: Convert = (same) => same): Findable {
  const words = oneForm(plain(keyed(text).replace(BETWEEN_ALL, ' ')))
  return { whole: oneForm(folded(text.normalize('NFKC'))), joined: joinedOf(words), apart: apartOf(words) }
}

/**
 * What is typed, to be looked for in the texts of one thing (a book's title and author): whether
 * they have all of it as it stands ('typed'), all of it but for accents and what joins its words
 * ('phrase': E.T. is in L'été so), or each of its words somewhere ('words').
 */
export function lookFor(typed: string, oneForm: Convert = (same) => same): (texts: Findable[]) => Found | null {
  const phrase = findable(typed.trim(), oneForm)
  // (a word at a time: between two Chinese words, too, the space is one the reader typed)
  const parts = keyed(typed).split(BETWEEN).map((word) => oneForm(plain(word)))
  const words = (parts.join(' ').match(TYPED_WORD) ?? [])
    .map((word) => ({ joined: joinedOf(word), apart: apartOf(word) }))
    .filter((word) => word.joined)
  return (texts) => {
    // (nothing that shows was typed: a soft hyphen)
    if (!phrase.whole) return null
    if (texts.some((text) => text.whole.includes(phrase.whole))) return 'typed'
    if (!words.length) return null
    if (texts.some((text) => text.joined.includes(phrase.joined) || text.apart.includes(phrase.apart))) return 'phrase'
    return words.every((word) => texts.some((text) => text.joined.includes(word.joined) || text.apart.includes(word.apart))) ? 'words' : null
  }
}

/**
 * How much of a long paragraph is quoted before the words found in it, and after, in Latin
 * letters; a Chinese character is as wide as two. The panel shows three lines of about 46: with
 * more before them, the words would not be in it.
 */
const BEFORE = 60
const AFTER = 90
/** Enough of the text in the file to have that much in it, whatever white space it is laid out with. */
const NEAR = 400
const WIDE = /[\u1100-\u11ff\u2e80-\ud7ff\uf900-\ufaff\uff00-\uff60\u{20000}-\u{3ffff}]/u

/** As many whole words of a text as a width has room for, from its start or (`back`) from its end. */
function fitting(text: string, width: number, back: boolean): string {
  const chars = back ? [...text].reverse() : [...text]
  let count = 0
  for (let left = width; count < chars.length; count++) {
    left -= WIDE.test(chars[count]) ? 2 : 1
    if (left < 0) break
  }
  if (count === chars.length) return text
  const ofWord = (char: string | undefined): boolean => !!char && char !== ' ' && !WIDE.test(char)
  if (ofWord(chars[count]) && ofWord(chars[count - 1])) count = chars.lastIndexOf(' ', count) > 0 ? chars.lastIndexOf(' ', count) : count
  const kept = chars.slice(0, count)
  return (back ? kept.reverse() : kept).join('')
}

/** The words found, with some of the text around them, and where in that they are. */
export function excerptOf(text: string, start: number, end: number): { excerpt: string; matchIndex: number; matchLength: number } {
  const near = text.slice(Math.max(0, start - NEAR), start) + BEGIN + text.slice(start, end) + END + text.slice(end, end + NEAR)
  const [ahead, words, behind] = near.replace(UNSEEN_IN_QUOTE, '').replace(LINE_GAP, '').replace(/\s+/g, ' ').split(/[\ufdd0\ufdd1]/)
  const before = fitting(ahead, BEFORE, true)
  const after = fitting(behind, AFTER, false)
  const quoted = (start > NEAR || before.length < ahead.length ? '…' : '') + before.trimStart()
  return {
    excerpt: quoted + words + after.trimEnd() + (end + NEAR < text.length || after.length < behind.length ? '…' : ''),
    matchIndex: quoted.length,
    matchLength: words.length
  }
}
