/**
 * The text of an entry, taken apart to be set on the page. The Ministry's text is only ever
 * divided, never changed or put in another order (its licence): the pieces, joined again, are
 * the entry to the letter.
 */

/** A piece of a sense: its own words, or a passage it quotes from a book. */
export interface Run {
  text: string
  quote: boolean
}

export interface Sense {
  /** "1." where the senses are numbered */
  number: string
  runs: Run[]
}

/** The senses under one word class ("動"), or all of them when the entry names none. */
export interface SenseGroup {
  label: string
  senses: Sense[]
}

const OPEN = '「『（〈《'
const CLOSE = '」』）〉》'
const ENDS = '。！？…'
/** A passage with its source before it: 唐．韋莊〈應天長〉詞：「…」, 《論語．學而》：「…」, 漢．毛亨．傳：「…」 */
const SOURCE = /^(?:[^「」]*[《〈][^「」]*[》〉][^「」]*|[^「」。，、]{1,4}．[^「」。，、]{1,24})：[「『]/

/** The sentences of a text: each ends at its full stop, or with the quotation it closes on. */
function sentences(text: string): string[] {
  const out: string[] = []
  let depth = 0
  let from = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (OPEN.includes(c)) depth++
    else if (CLOSE.includes(c)) depth = Math.max(0, depth - 1)
    if (depth) continue
    const next = text[i + 1] ?? ''
    // 「…。」 or 「…『…。』」 ends its sentence, unless more of it follows: 「…。」、「…。」
    let inner = i - 1
    while ('」』'.includes(text[inner] ?? ' ')) inner--
    const closed = '」』'.includes(c) && ENDS.includes(text[inner] ?? ' ') && !'、，；：。」』）'.includes(next || '。')
    if ((ENDS.includes(c) && !ENDS.includes(next)) || closed) {
      out.push(text.slice(from, i + 1))
      from = i + 1
    }
  }
  if (from < text.length) out.push(text.slice(from))
  return out
}

/** A sense's own words and the passages it quotes, in order. */
export function quotedRuns(text: string): Run[] {
  const runs: Run[] = []
  for (const sentence of sentences(text)) {
    const quote = SOURCE.test(sentence)
    const last = runs[runs.length - 1]
    // each passage by itself; the sense's own sentences together
    if (last && !quote && !last.quote) last.text += sentence
    else runs.push({ text: sentence, quote })
  }
  return runs
}

/** An entry's text by word class and sense: a line "[動]" names the class of the lines after it. */
export function chineseSenses(text: string): SenseGroup[] {
  const groups: SenseGroup[] = []
  for (const line of text.split('\n')) {
    const label = /^\[([^\]]{1,6})\]$/.exec(line.trim())?.[1]
    if (label || !groups.length) groups.push({ label: label ?? '', senses: [] })
    if (label) continue
    const [, number = '', rest = ''] = /^(\d+\.)?([^]*)$/.exec(line) ?? []
    groups[groups.length - 1].senses.push({ number, runs: quotedRuns(rest) })
  }
  return groups
}

const HAN_ONLY = /[^\p{Script=Han}]/gu
/** A passage is the line being read when it shares this many characters round the word with it. */
const SHARED = 4

/** Where in an entry the line being read is quoted: a reading, and a run of a sense in it. */
export interface QuotedLine {
  reading: number
  group: number
  sense: number
  run: number
}

/**
 * The passage of an entry that is the very line being read, when the entry quotes it (說 in
 * 論語: the reading yuè): it has the word with at least SHARED more characters of the line
 * round it. Null when it quotes other lines, which is nearly always.
 */
export function lineQuoted(readings: SenseGroup[][], word: string, before: string, after: string): QuotedLine | null {
  const [w, b, a] = [word, before, after].map((s) => s.replace(HAN_ONLY, ''))
  if (!w) return null
  let most = SHARED - 1
  let found: QuotedLine | null = null
  readings.forEach((groups, reading) =>
    groups.forEach(({ senses }, group) =>
      senses.forEach(({ runs }, sense) =>
        runs.forEach(({ text, quote }, run) => {
          if (!quote) return
          const passage = text.replace(HAN_ONLY, '')
          for (let at = passage.indexOf(w); at >= 0; at = passage.indexOf(w, at + 1)) {
            const end = at + w.length
            let left = 0
            while (left < at && left < b.length && passage[at - 1 - left] === b[b.length - 1 - left]) left++
            let right = 0
            while (end + right < passage.length && right < a.length && passage[end + right] === a[right]) right++
            if (left + right > most) {
              most = left + right
              found = { reading, group, sense, run }
            }
          }
        })
      )
    )
  )
  return found
}

/** A text in pieces where characters are drawn as pictures: &f2d9e_.gif; */
export function withPictures(text: string): { text?: string; picture?: string }[] {
  return text
    .split(/&([^;&\s]+\.(?:gif|png));/)
    .map((piece, i) => (i % 2 ? { picture: piece } : { text: piece }))
    .filter((piece) => piece.picture || piece.text)
}

// ---------------------------------------------------------------------------------- ECDICT

/** A gloss or a definition: "n.", and what follows. */
export interface Gloss {
  label: string
  text: string
}

/** The word classes as ECDICT and the dictionaries it was made from write them. */
const CLASSES: Record<string, string> = {
  a: 'adj.',
  ad: 'adv.',
  s: 'adj.',
  r: 'adv.',
  'v. t': 'vt.',
  'v. i': 'vi.'
}
const className = (label: string): string => {
  const name = label.trim().replace(/\.$/, '')
  return CLASSES[name] ?? `${name}.`
}

/** ECDICT's Chinese glosses, a word class to a line, in Chinese punctuation. */
export function chineseGlosses(translation: string): Gloss[] {
  return translation.split('\n').map((line) => {
    const [, label = '', rest] = /^((?:[a-z]+\.(?:\s*[&,]\s*)?)+|\[[^\]]{1,8}\](?=.))?\s*([^]*)$/.exec(line)!
    const text = /\p{Script=Han}/u.test(rest)
      ? rest.replace(/\s*,\s*/g, '，').replace(/\s*;\s*/g, '；').replace(/\s*\(\s*/g, '（').replace(/\s*\)/g, '）')
      : rest
    const name = label.startsWith('[') ? label.slice(1, -1) : (label.match(/[a-z]+\./g) ?? []).map(className).join(' & ')
    return { label: name, text }
  })
}

/** ECDICT's English definitions, those of one word class together. */
export function englishDefinitions(definition: string): { label: string; texts: string[] }[] {
  const groups: { label: string; texts: string[] }[] = []
  if (!definition) return groups
  for (const line of definition.split('\n')) {
    const [, label = '', rest] = /^(v\. [ti]\.|(?:n|v|a|s|r|adj|adv|vt|vi|pl|prep|pron|conj|interj|num|aux)(?:\.|(?=\s)))?\s*([^]*)$/.exec(line)!
    const name = label && className(label)
    // `let' and ``let'' are how these lists write ‘let’
    const text = rest.replace(/`+([^`']*)'+/g, '‘$1’').replace(/(\p{L})'(\p{L})/gu, '$1’$2')
    const last = groups[groups.length - 1]
    if (last && last.label === name) last.texts.push(text)
    else groups.push({ label: name, texts: [text] })
  }
  return groups
}
