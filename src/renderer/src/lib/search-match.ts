// How words typed in a search are matched with a text: a book's, or a title in the library. Pure
// functions, so that they can be tested without a page.

/** What a reader neither sees nor types: soft hyphens, joiners. */
const UNSEEN = /[\u00ad\u200b-\u200d\u2060\ufeff]/g

/**
 * A text as it is compared: in lower case, its quotation marks and apostrophes as a keyboard has
 * them (don’t is typed don't, and 「好」 is shown as “好” in Simplified), any white space, a line's
 * end in the file too, one space.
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
  const from: number[] = []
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
  const places: [number, number][] = []
  for (let at = all.indexOf(wanted); at >= 0; at = all.indexOf(wanted, at + 1)) {
    const last = from[at + wanted.length - 1]
    places.push([from[at], last + String.fromCodePoint(text.codePointAt(last)!).length])
  }
  return places
}

/** How much of a long paragraph is quoted around what was found in it. */
const EXCERPT = 150

/** The words found, with some of the text around them, and where in that they are. */
export function excerptOf(text: string, start: number, end: number): { excerpt: string; matchIndex: number; matchLength: number } {
  const tidy = (part: string): string => part.replace(UNSEEN, '').replace(/\s+/g, ' ')
  const whole = text.length < EXCERPT
  // (not in the middle of a character of two halves)
  const edge = (i: number): number => (/[\udc00-\udfff]/.test(text[i] ?? '') ? i - 1 : i)
  const from = whole ? 0 : edge(Math.max(0, start - EXCERPT / 2))
  const to = whole ? text.length : edge(Math.min(text.length, end + EXCERPT / 2))
  const before = (from > 0 ? '…' : '') + tidy(text.slice(from, start)).trimStart()
  const words = tidy(text.slice(start, end))
  const after = tidy(text.slice(end, to)).trimEnd() + (to < text.length ? '…' : '')
  return { excerpt: before + words + after, matchIndex: before.length, matchLength: words.length }
}
