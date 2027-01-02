// What a card quotes: the passages round the places somebody is named at, how much each tells of
// them, and which of them together say who it is. Nothing past the place the card is asked at is read.

import { isInVerse } from './names'
import { plain } from './plain'
import { CLOSES, count, endsSentence, firstFrom, headingLength, headingsWithin, isSaid, lastOpening, lineStart, LONGEST, OPENS, splits } from './story'
import { hasAnother, tellingOf, toldOfPronoun } from './telling'
import type { Mention, Place, Quote, SectionText } from './types'

/** What is quoted of a place somebody is named at. */
export interface Passage {
  of: Mention
  from: number
  to: number
  /** how much it tells of somebody */
  score: number
  /** ...and how much of that is who they are, not what they do */
  who: number
  /** the story tells of them as being there */
  there: boolean
  listed: boolean
}

export class Passages {
  /** `dotted`: the names are written 哈利．波特, and the sentences end otherwise; `find`: the name that begins at a letter */
  constructor(
    private readonly sections: readonly SectionText[],
    private readonly dotted: boolean,
    private readonly find: (text: string, i: number) => string | undefined
  ) {}

  /**
   * The passages that together say who somebody is: first the one that tells most of it, and then
   * what adds most to that: another scene, what they did where the first says what they are, and
   * rather a scene that is about them. What is told later tells less: the reader met them before.
   */
  telling(named: Mention[], until: Place, own: ReadonlySet<string>): Passage[] {
    if (named.length <= A_FEW + 1) {
      const all = this.all(named, until, own)
      // (four, where they take no more room than three may)
      return all.length > 3 && all.reduce((sum, { from, to }) => sum + to - from, 0) > 6 * A_SCENE ? all.slice(0, 3) : all
    }
    // (not every one of thousands: the first of them, and some of all the others)
    const looked = named.length <= MOST_LOOKED_AT ? named : [...named.slice(0, MOST_LOOKED_AT / 2), ...Array.from({ length: MOST_LOOKED_AT / 2 }, (_, i) => named[Math.floor(MOST_LOOKED_AT / 2 + (i * (named.length - MOST_LOOKED_AT / 2)) / (MOST_LOOKED_AT / 2))])]
    const passages = looked.map((m) => this.passage(m, until, own))
    let first = passages[0]
    let most = first.score + 0.75
    for (let i = 1; i < passages.length; i++) {
      const score = passages[i].score - 0.3 * Math.log2(i)
      if (score > most) [first, most] = [passages[i], score]
    }
    const told = [this.joined(first, passages, [])]
    while (told.length < 3) {
      let next: Passage | undefined
      // (of somebody met a few times, anything that is no call and no list)
      const few = named.length <= FEW_TIMES
      let most = few ? 0 : ENOUGH[told.length - 1]
      passages.forEach((passage, i) => {
        if (!passage.there && passage.who < 3 && !(few && !passage.listed && passage.score > 0)) return
        const value = passage.score - 0.05 * Math.log2(i + 1) + 0.3 * Math.min(4, Math.log2(around(named, passage.of))) - Math.max(...told.map((other) => this.alike(passage, other)))
        if (value > most) [next, most] = [passage, value]
      })
      if (!next) break
      told.push(this.joined(next, passages, told))
    }
    return told
  }

  /** A passage and the one right after it or before it, where that tells who they are as well: …只有一個女兒，就是大鳳。大鳳三十七八了還沒有出嫁。 */
  private joined(passage: Passage, all: readonly Passage[], but: readonly Passage[]): Passage {
    const { text } = this.sections[passage.of.chapter]
    const meet = (a: number, b: number): boolean => a >= b || !/[^\s」”』’]/.test(text.slice(a, b))
    let { from, to } = passage
    for (const other of all) {
      if (other.of.chapter !== passage.of.chapter || other.who < 1.5 || (other.from >= from && other.to <= to)) continue
      if (but.some(({ of, from, to }) => of.chapter === other.of.chapter && other.from < to && other.to > from)) continue
      const [start, end] = [Math.min(from, other.from), Math.max(to, other.to)]
      if (end - start <= LONGEST && (other.from < from ? meet(other.to, from) : meet(to, other.from))) [from, to] = [start, end]
    }
    return { ...passage, from, to }
  }

  /** How much of what a passage tells another has told already. */
  private alike(one: Passage, other: Passage): number {
    const overlap = one.of.chapter === other.of.chapter && one.to > other.from && one.from < other.to
    const [words, known] = [one, other].map(({ of: { chapter }, from, to }) => pairsOf(this.sections[chapter].text.slice(from, to)))
    const same = [...words].filter((pair) => known.has(pair)).length / Math.max(1, words.size)
    if (overlap || same > 0.5) return Infinity
    return 0.5 * Math.min(one.who, other.who) + 3 * same + (one.of.chapter === other.of.chapter && Math.abs(one.of.at - other.of.at) < SCENE ? 1 : 0)
  }

  private wordsOf({ of: { chapter }, from, to }: Passage): string {
    return this.sections[chapter].text.slice(from, to)
  }

  /** Of somebody named a few times only, all that is told, with enough around each to bring the scene back. */
  private all(named: Mention[], until: Place, own: ReadonlySet<string>): Passage[] {
    const all: Passage[] = []
    for (const m of named) {
      const before = all.at(-1)?.of.chapter === m.chapter ? all.at(-1) : undefined
      const passage = this.passage(m, until, own)
      // (twice in one long sentence: the second passage begins where the first one ends)
      passage.from = Math.max(passage.from, before?.to ?? 0)
      if (before && m.at < before.to) {
        before.score = Math.max(before.score, passage.score)
        continue
      }
      const wide = this.widened(passage, until, before?.to ?? 0)
      // (a book with a chapter in it twice has the same words again)
      if (all.every((other) => this.wordsOf(other) !== this.wordsOf(wide))) all.push(wide)
    }
    return all.sort((a, b) => b.score - a.score)
  }

  /**
   * The last time somebody was met before the page the reader is on, and not only talked of or in a
   * list of names: of what was told of them there, the sentence that tells most. None, where the
   * card has told of that scene already.
   */
  last(named: Mention[], until: Place, own: ReadonlySet<string>, told: readonly Passage[]): Passage | undefined {
    const MANY = 60
    let latest = named.length - 1
    while (latest >= 0 && !(named[latest].chapter < until.chapter || until.at - named[latest].at > ON_THE_PAGE)) latest--
    const isNew = (passage: Passage): boolean => told.every((other) => this.wordsOf(other) !== this.wordsOf(passage) && !(other.of.chapter === passage.of.chapter && passage.of.at >= other.from && passage.of.at < other.to))
    // (…and not once more as the sentence after one of those, or before it)
    const apart = (passage: Passage): Passage => {
      for (const { of, from, to } of told) {
        if (of.chapter !== passage.of.chapter) continue
        if (passage.of.at < from) passage.to = Math.min(passage.to, from)
        if (passage.of.at >= to) passage.from = Math.max(passage.from, to)
      }
      return passage
    }
    let best: Passage | undefined
    let most = -Infinity
    let met: Mention | undefined
    for (let i = latest; i >= 0 && latest - i < MANY; i--) {
      const m = named[i]
      if (met && (m.chapter !== met.chapter || met.at - m.at > SCENE)) break
      const passage = this.passage(m, until, own)
      if (!met && !passage.there) continue
      if (!met && told.some(({ of }) => of.chapter === m.chapter && Math.abs(of.at - m.at) < SCENE)) return undefined
      met ??= m
      const score = passage.score - (1.5 * (met.at - m.at)) / SCENE
      if (score > most && isNew(passage)) [most, best] = [score, apart(passage)]
    }
    if (met || latest < 0) return best
    const passage = this.passage(named[latest], until, own)
    return isNew(passage) ? apart(passage) : undefined
  }

  private ends(text: string, i: number, end: number): boolean {
    return !(this.dotted && text[i] === '．') && endsSentence(text, i, end)
  }

  /** Where the sentence ends that a letter is in. */
  private sentenceTo(text: string, i: number, end: number): number {
    const start = i
    while (i < end && i - start < LONGEST && !this.ends(text, i, end)) i++
    if (i < end && text[i] !== '\n') i++
    while (i < end && CLOSES.test(text[i])) i++
    return i
  }

  /** ...and where the one begins that a letter is in. */
  private sentenceFrom(text: string, at: number, least: number, end: number): number {
    let from = at
    while (from > least && at - from < LONGEST && !this.ends(text, from - 1, end)) from--
    while (from < at && (CLOSES.test(text[from]) || /[，、；：。！？．…\s]/.test(text[from]))) from++
    return from
  }

  /** What may be quoted round a place: from the heading before it to the one after it, and not past `until`. */
  private around({ chapter, at }: Place, until: Place): [least: number, end: number] {
    const { text, headings } = this.sections[chapter]
    const after = firstFrom(headings, at)
    const end = Math.min(chapter === until.chapter ? until.at : text.length, headings[after]?.[0] ?? text.length)
    const line = lineStart(text, at, LONGEST)
    const heading = line < 0 ? 0 : headingLength(text.slice(line, Math.min(line + 80, end)).split('\n', 1)[0], false)
    const back = Math.max(0, at - LONGEST)
    const within = headingsWithin(text.slice(back, at)).at(-1)
    return [Math.max(heading && line + heading <= at ? line + heading : 0, headings[after - 1]?.[1] ?? 0, within ? back + within[1] : 0), end]
  }

  /** The sentence somebody is named in, and how much it tells of them. */
  passage(of: Mention, until: Place, own: ReadonlySet<string>): Passage {
    const { chapter, at, name, length } = of
    const { text } = this.sections[chapter]
    const [least, end] = this.around(of, until)
    let from = this.sentenceFrom(text, at, least, end)
    let to = this.sentenceTo(text, at + length, end)
    const words = (a: number, b: number): string => plain(text.slice(a, b).replace(/\n/g, ''), this.dotted)
    const nextTo = to < end && text[to] !== '\n' && !/^第.{1,5}[回章]/.test(text.slice(to, Math.min(to + 8, end))) ? this.sentenceTo(text, to, end) : to
    const [lead, tail, next] = [words(from, at), words(at + length, to), words(to, nextTo)]
    // (a name the place is in the middle of is none yet)
    const read = text.slice(from, nextTo)
    const others = new Set<string>()
    // (…賈薔，賈菖，賈菱，賈芸，賈芹: with a name on one side of it and a mark between, or both)
    let listed = /[、]$/.test(lead) || /^、/.test(tail)
    for (let i = from; i < to - 1; i++) {
      const other = i < at || i >= at + length ? this.find(read, i - from) : undefined
      if (!other) continue
      if (!own.has(other)) others.add(other)
      if ((i + other.length + 1 === at && /[，,]/.test(text[at - 1])) || (i === at + length + 1 && /[，,]/.test(text[i - 1]))) listed = true
      i += other.length - 1
    }
    const other = nextTo > to ? this.find(read, to - from) : undefined
    const telling = tellingOf({ lead, tail, next, another: !!other && !own.has(other), whole: length !== name.length, others: others.size, listed, said: isSaid(text, at) })
    let { score } = telling
    const verse = isInVerse(plain(text.slice(Math.max(0, at - FEW), Math.min(end, at + length + FEW)), this.dotted), Math.min(at, FEW), Math.min(at, FEW) + length)
    if (verse) score -= 2
    if (to - from < 14) score -= 0.8

    // (別洛夫從小閣樓裡走出來。…他從前在大學裡學過法律)
    const on = telling.who < 2 && !others.size && !telling.next && !verse && !hasAnother(tail) ? this.toldOn(text, to, from, end, own) : undefined
    if (on) score += on.who
    const room = score < LITTLE && !(other && !own.has(other)) ? 2 * SHORT : SHORT
    if (on) to = on.to
    else if (telling.next || (to - from < room && nextTo - from < (room > SHORT ? LONG_TAIL : LONGEST) && count(next, '「') === count(next, '」'))) to = nextTo
    // (「警察怎麼說？」華生問道。)
    if (to - from < SHORT && from > least && CLOSES.test(text[from - 1])) {
      const open = lastOpening(text, from - 1)
      if (open >= least && from - open < LONG_LEAD) from = open
    }
    // one of a long list: what stands by them, and not the others
    if (telling.listed) {
      const [back, on] = [at - LISTED, at + length + LISTED]
      if (from < back) from = Math.max(back, text.slice(back, at).search(/[，、；：。]/) + back + 1)
      const stop = text.slice(at + length, on).search(/[、；。]/)
      if (to > on) to = stop < 0 ? on : at + length + stop
    }
    // a long sentence from one of its commas to another, or wherever that is where it has none
    const named = at + length
    if (at - from > LONG_LEAD) {
      const most = at - LONG_LEAD
      from = most
      while (from < at - 12 && !/[，；：、]/.test(text[from - 1])) from++
      if (from === at - 12) from = most
    }
    if (to - at > Math.max(on ? LONGEST : LONG_TAIL, length)) {
      const most = at + Math.max(LONG_TAIL, length)
      const least = Math.max(at + 30, named)
      to = most
      while (to > least && !/[，；：。！？]/.test(text[to - 1])) to--
      if (to === least) to = most
    }
    if (splits(text, from) && from < at) from++
    if (splits(text, to) && to > named) to--
    // (what somebody says, without the end of a quotation that began before)
    const said = plain(text.slice(from, to))
    if (to > named && CLOSES.test(text[to - 1]) && count(said, '」') > count(said, '「')) to--
    return { of, from, to, score, who: telling.who + (on?.who ?? 0), there: telling.there && !verse, listed }
  }

  /** Whether one of the next sentences says who they are, with nobody else named till then, and where it ends: 他是鄉下來的. */
  private toldOn(text: string, at: number, from: number, end: number, own: ReadonlySet<string>): { to: number; who: number } | undefined {
    for (let n = 0; n < 4; n++) {
      while (at < end && /\s/.test(text[at])) at++
      const to = this.sentenceTo(text, at, end)
      if (at >= end || to - from > LONGEST) return undefined
      const words = text.slice(at, to)
      for (let i = 0; i < words.length - 1; i++) {
        const other = this.find(words, i)
        if (other && !own.has(other)) return undefined
      }
      const read = plain(words, this.dotted)
      const who = CLOSES.test(words) || OPENS.test(words) ? 0 : toldOfPronoun(read)
      if (who) return { to, who }
      if (hasAnother(read)) return undefined
      at = to
    }
    return undefined
  }

  /** A passage with the sentences after it and before it, by turns, till the scene comes back; `least`: no further back than this. No heading is crossed. */
  private widened(passage: Passage, until: Place, least: number): Passage {
    const { text } = this.sections[passage.of.chapter]
    const [first, end] = this.around(passage.of, until)
    let { from, to } = passage
    /** how much of the line that begins at a letter is a heading */
    const heading = (start: number): number => {
      const line = text.slice(start, Math.min(start + 80, end))
      return headingLength(line.split('\n', 1)[0], line.length < 80 || line.includes('\n'))
    }
    const after = (): number => {
      let start = to
      while (start < end && /\s/.test(text[start])) start++
      if (start === end || /^第.{1,5}[回章]/.test(text.slice(start, Math.min(start + 8, end))) || (start > to && heading(start))) return to
      return this.sentenceTo(text, start, end)
    }
    const before = (): number => {
      let least = first
      let start = from
      while (start > least && /[，、；：\s]/.test(text[start - 1])) start--
      if (start < from) {
        const line = lineStart(text, start, LONGEST)
        if (line >= 0) least = Math.max(least, line + heading(line))
      }
      if (start <= least) return from
      // (沈舟道：「…。…。」 and not the last words of it)
      const open = CLOSES.test(text[start - 1]) ? lastOpening(text, start - 1) : start - 1
      if (open < least) return from
      start = this.sentenceFrom(text, open, least, end)
      // (「…」沈舟說。)
      const said = start > least && CLOSES.test(text[start - 1]) ? lastOpening(text, start - 1) : -1
      return said >= least ? said : start
    }
    for (let turn = 0, stuck = 0; stuck < 2 && to - from < A_SCENE; turn++) {
      const most = 2 * A_SCENE - (to - from)
      const [start, stop] = turn % 2 ? [Math.max(before(), least), to] : [from, after()]
      const more = from - start + stop - to
      stuck = more > 0 && more <= most ? 0 : stuck + 1
      if (!stuck) [from, to] = [start, stop]
    }
    return { ...passage, from, to }
  }

  quote({ of: { chapter, at, length }, from, to }: Passage): Quote {
    const { text } = this.sections[chapter]
    const cut = (part: string): string => part.replace(/\n/g, '')
    const lead = cut(text.slice(from, at))
    return { place: { chapter, at }, text: lead + cut(text.slice(at, to)), name: [lead.length, cut(text.slice(at, at + length)).length] }
  }
}

/** somebody named as often as this, or less: the card has all of it, and once more if that is short */
const A_FEW = 3
/** ...and as often as this: there is little to choose from */
const FEW_TIMES = 10
/** ...with so many letters around each at least, where there are any, and twice as many at most */
const A_SCENE = 60
/** what a passage must add to those a card has, to be one more of them: the second less than the third */
const ENOUGH = [1, 1.5]
/** how many of the places somebody is named at are looked through for what tells of them */
const MOST_LOOKED_AT = 400
/** letters back from the place asked about, which the reader has before them still */
const ON_THE_PAGE = 400
/** ...and those that one scene goes on for */
const SCENE = 1500
/** letters to each side of a name in which a verse is seen to be one */
const FEW = 36
/** ...and of a list */
const LISTED = 28
const SHORT = 24
/** what a sentence scores that doesn't say who somebody is: the next one may help */
const LITTLE = 2.5
const LONG_LEAD = 64
const LONG_TAIL = 84

/** How often somebody is named in the scene round one of the places. */
function around(named: readonly Mention[], { chapter, at }: Mention): number {
  const near = ({ chapter: c, at: a }: Mention): boolean => c === chapter && Math.abs(a - at) < SCENE / 2
  let [low, high] = [0, named.length]
  while (low < high) {
    const middle = (low + high) >> 1
    if (named[middle].chapter < chapter || (named[middle].chapter === chapter && named[middle].at < at)) low = middle + 1
    else high = middle
  }
  let n = 1
  for (let i = low - 1; i >= 0 && near(named[i]) && n < 16; i--) n++
  for (let i = low + 1; i < named.length && near(named[i]) && n < 16; i++) n++
  return n
}
const pairsOf = (words: string): Set<string> => new Set(Array.from({ length: Math.max(0, words.length - 1) }, (_, i) => words.slice(i, i + 2)))
