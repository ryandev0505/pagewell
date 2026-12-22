// How words typed in a search are matched with a text: a book's, or a title in the library. Pure
// functions, so that they can be tested without a page.

/** What a reader neither sees nor types: soft hyphens, joiners. */
const UNSEEN = /[\u00ad\u200b-\u200d\u2060\ufeff]/g

/** Chinese and Japanese, and their punctuation: no space goes between two of them (Korean has spaces). */
const CJK = '[\\u2e80-\\u312f\\u3190-\\ua4cf\\uf900-\\ufaff\\uff00-\\uff9f\\u{20000}-\\u{3ffff}]'
/** What stands in for where the words found begin and end, while the text around them is tidied: in no text. */
const BEGIN = '\ufdd0'
const END = '\ufdd1'
const BESIDE = `[‘’“”"'${BEGIN}${END}]{0,4}`
/**
 * The end of a line of the file between two Chinese characters (士⏎隱), quotation marks aside:
 * the page shows none (tidyCjkSpaces in chinese.ts).
 */
const gap = (space: string): RegExp => new RegExp(`(?<=${CJK}${BESIDE})${space}(?=${BESIDE}${CJK})`, 'gu')
const GAP = gap(' ')
const LINE_GAP = gap('[ \\t\\r\\n]+')

/**
 * A text as it is compared: in lower case, its quotation marks and apostrophes as a keyboard has
 * them (don’t is typed don't, and 「好」 is shown as “好” in Simplified), any white space, a line's
 * end in the file too, one space, and none between Chinese characters.
 */
export function folded(text: string): string {
  return text
    .replace(UNSEEN, '')
    .replace(/[‘’‚‛ʼ′『』]/g, "'")
    .replace(/[“”„‟″「」]/g, '"')
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/ς/g, 'σ')
    .replace(GAP, '')
}

/**
 * Where a text holds the words looked for: the first letter of each place, and the one after its
 * last. `oneForm` (chinese.ts), to find Chinese in either set of characters.
 */
export function placesOf(text: string, query: string, oneForm: (text: string) => string = (same) => same): [start: number, end: number][] {
  const wanted = oneForm(folded(query).trim())
  if (!wanted || !oneForm(folded(text)).includes(wanted)) return []
  // (which letter of the text each folded one comes from: only worked out for a text that has the words)
  let all = ''
  let from: number[] = []
  let space = false
  for (let i = 0; i < text.length; ) {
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
  const gaps = new Set([...all.matchAll(GAP)].map((m) => m.index))
  if (gaps.size) {
    all = all.replace(GAP, '')
    from = from.filter((_, i) => !gaps.has(i))
  }
  const places: [number, number][] = []
  for (let at = all.indexOf(wanted); at >= 0; at = all.indexOf(wanted, at + 1)) {
    const last = from[at + wanted.length - 1]
    places.push([from[at], last + String.fromCodePoint(text.codePointAt(last)!).length])
  }
  return places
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
  const [ahead, words, behind] = near.replace(UNSEEN, '').replace(LINE_GAP, '').replace(/\s+/g, ' ').split(/[\ufdd0\ufdd1]/)
  const before = fitting(ahead, BEFORE, true)
  const after = fitting(behind, AFTER, false)
  const quoted = (start > NEAR || before.length < ahead.length ? '…' : '') + before.trimStart()
  return {
    excerpt: quoted + words + after.trimEnd() + (end + NEAR < text.length || after.length < behind.length ? '…' : ''),
    matchIndex: quoted.length,
    matchLength: words.length
  }
}
