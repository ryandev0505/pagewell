// Who is who in a Chinese novel, in its own words and from its own text, up to a place and no
// further. Pure: no page, no Worker.

import { familyOf, findNames, isInVerse, isObjectAt, isSomebodyAt, isWord, nameFinder } from './names'
import { linksIn, samePeople, type Link } from './one-person'
import { plain } from './plain'
import { hasAnother, isNamedAfter, tellingOf, toldOfPronoun } from './telling'
import type { Card, Mention, Met, Place, Quote, SectionText } from './types'

/** What a file's text has of people. */
interface Told {
  /** every name that stands in it */
  mentions: Mention[]
  /** those of the story: not the ones in headings */
  story: Mention[]
  links: (Link & { at: number })[]
}

/** The people as they are known at a place. */
interface Known {
  story: Mention[]
  /** how often each name has been used */
  times: Map<string, number>
  /** a name → the names of the same person, itself among them, the most used first */
  forms(name: string): string[]
}

export class People {
  readonly names: ReadonlyMap<string, number>
  private out = new Set<string>()
  private find: (text: string, i: number) => string | undefined = () => undefined
  /** the names without a family name, which could be things as well (彩雲); `true`: a word of the dictionary (鴛鴦) */
  private ambiguous = new Map<string, boolean>()
  /** where one of those stands for somebody, and not for the thing */
  private meant = new WeakSet<Mention>()
  /** the names are written 哈利．波特: the sentences end otherwise */
  private readonly dotted: boolean
  private told: (Told | undefined)[] = []
  /** what was last asked of: one place is asked about many times, by a card and the list */
  private lately: { until: Place; known: Known } | undefined

  private readonly sections: SectionText[]

  constructor(sections: SectionText[], options: { names?: ReadonlyMap<string, number>; exclude?: readonly string[] } = {}) {
    this.sections = sections.map(({ text, kind, headings }) => ({ text, kind, headings: inOrder(headings) }))
    this.names = options.names ?? findNames(this.sections.map(storyOf))
    this.dotted = [...this.names.keys()].some((name) => name.includes('．'))
    this.exclude(options.exclude ?? [])
    // a book just opened is read through now, so that the first card waits for nothing
    if (!options.names) this.sections.forEach((_, chapter) => this.toldIn(chapter))
  }

  /** The names the reader has said are none. */
  exclude(names: readonly string[]): void {
    this.out = new Set(names)
    this.find = nameFinder([...this.names.keys()].filter((name) => !this.out.has(name)))
    this.ambiguous = new Map([...this.names.keys()].filter((name) => name.length < 4 && !familyOf(plain(name))).map((name) => [name, isWord(plain(name))]))
    this.told = []
    this.lately = undefined
  }

  mentions(chapter: number): Mention[] {
    return this.sections[chapter] ? this.toldIn(chapter).mentions : []
  }

  card(name: string, until: Place): Card {
    const { known, forms, own, named } = this.about(name, until)
    const card: Card = { name, also: forms.filter((form) => form !== name && known.times.has(form) && !onlyEr(form, name)), times: named.length, told: [], with: this.isName(name) ? this.company(own, named, known, until) : [] }
    if (!named.length) return card
    card.first = { chapter: named[0].chapter, at: named[0].at }
    const told = named.length > A_FEW ? this.telling(named, until, own) : this.all(named, until, own)
    card.told = told.map((passage) => this.quote(passage))
    const last = named.length > A_FEW ? this.last(named, until, own, told) : undefined
    if (last) card.last = this.quote(last)
    return card
  }

  /** Every place somebody is named at before `until`, or any words stand at, the latest first: a passage each, and not two that overlap. */
  places(name: string, until: Place, skip: number, count: number): Quote[] {
    const { own, named } = this.about(name, until)
    const found: Quote[] = []
    let later: Passage | undefined
    for (let i = named.length - 1; i >= 0 && found.length < count; i--) {
      const m = named[i]
      const next = later?.of.chapter === m.chapter ? later : undefined
      if (next && m.at >= next.from) continue
      later = this.passage(m, until, own)
      if (next) later.to = Math.max(m.at + m.length, Math.min(later.to, next.from))
      if (skip-- <= 0) found.push(this.quote(later))
    }
    return found
  }

  /** All that is known of a name at a place: the names of that person, and every place one of them stands at. */
  private about(name: string, until: Place): { known: Known; forms: string[]; own: ReadonlySet<string>; named: Mention[] } {
    const known = this.known(until, name)
    const forms = this.isName(name) ? known.forms(name) : [name]
    const own = new Set(forms)
    return { known, forms, own, named: this.isName(name) ? known.story.filter((m) => own.has(m.name)) : this.standing(name, until) }
  }

  /**
   * The passages that together say who somebody is: first the one that tells most of it, and then
   * what adds most to that: another scene, what they did where the first says what they are, and
   * rather a scene that is about them. What is told later tells less: the reader met them before.
   */
  private telling(named: Mention[], until: Place, own: ReadonlySet<string>): Passage[] {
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
    const near = one.of.chapter === other.of.chapter && one.to > other.from - SHORT && one.from < other.to + SHORT
    const [words, known] = [one, other].map(({ of: { chapter }, from, to }) => pairsOf(this.sections[chapter].text.slice(from, to)))
    const same = [...words].filter((pair) => known.has(pair)).length / Math.max(1, words.size)
    if (near || same > 0.5) return Infinity
    return 0.5 * Math.min(one.who, other.who) + 3 * same + (one.of.chapter === other.of.chapter && Math.abs(one.of.at - other.of.at) < SCENE ? 1 : 0)
  }

  /** Of somebody named a few times only, all that is told, with enough around each to bring the scene back. */
  private all(named: Mention[], until: Place, own: ReadonlySet<string>): Passage[] {
    const all: Passage[] = []
    for (const m of named) {
      const before = all.at(-1)?.of.chapter === m.chapter ? all.at(-1) : undefined
      const passage = this.passage(m, until, own)
      if (!before || m.at >= before.to) all.push(this.widened(passage, until, before?.to ?? 0))
      else before.score = Math.max(before.score, passage.score)
    }
    return all.sort((a, b) => b.score - a.score)
  }

  /**
   * The last time somebody was met before the page the reader is on, and not only talked of or in a
   * list of names: of what was told of them there, the sentence that tells most. None, where the
   * card has told of that scene already.
   */
  private last(named: Mention[], until: Place, own: ReadonlySet<string>, told: readonly Passage[]): Passage | undefined {
    const MANY = 60
    let latest = named.length - 1
    while (latest >= 0 && !(named[latest].chapter < until.chapter || until.at - named[latest].at > ON_THE_PAGE)) latest--
    const words = ({ of: { chapter }, from, to }: Passage): string => this.sections[chapter].text.slice(from, to)
    // (a book with a chapter in it twice has the same words again)
    const isNew = (passage: Passage): boolean => told.every((other) => words(other) !== words(passage) && !(other.of.chapter === passage.of.chapter && passage.of.at >= other.from && passage.of.at < other.to))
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

  met(until: Place): Met[] {
    const known = this.known(until)
    const met = new Map<string, Met>()
    const mains = new Map<string, string>()
    for (const { name, chapter, at } of known.story) {
      let main = mains.get(name)
      if (!main) mains.set(name, (main = known.forms(name)[0]))
      const one = met.get(main)
      if (one) one.times++
      else met.set(main, { name: main, times: 1, first: { chapter, at } })
    }
    return [...met.values()].filter(({ times }) => times > 1).sort((a, b) => b.times - a.times)
  }

  private isName(name: string): boolean {
    return this.names.has(name) && !this.out.has(name)
  }

  // ---------------------------------------------------------- reading

  private toldIn(chapter: number): Told {
    return (this.told[chapter] ??= this.read(chapter, 0, this.sections[chapter].text.length))
  }

  /** What is told between two letters of a file, the first of which begins a line. Each line is read by itself: what comes after it changes nothing. */
  private read(chapter: number, from: number, to: number): Told {
    const { text, kind, headings } = this.sections[chapter]
    const told: Told = { mentions: [], story: [], links: [] }
    const met = new Set<string>()
    for (let start = from; start < to; ) {
      const newline = text.indexOf('\n', start)
      const whole = newline >= 0 && newline < to
      const end = whole ? newline : to
      const line = text.slice(start, end)
      const found = this.namesIn(line)
      if (found.length) {
        const story = kind === 'story' ? storyIn(line, start, headings, whole) : []
        const named = story.map((): typeof found => [])
        let part = 0
        for (const { name, at, length } of found) {
          const mention = { chapter, at: start + at, name, length }
          told.mentions.push(mention)
          while (part < story.length && story[part][1] <= at) part++
          if (part === story.length || at < story[part][0]) continue
          named[part].push({ name, at: at - story[part][0], length })
          told.story.push(mention)
          // (the first of them is enough: before())
          if (this.ambiguous.has(name) && !met.has(name)) {
            const AROUND = 36
            const read = plain(line.slice(Math.max(0, at - AROUND), at + length + AROUND))
            const from = Math.min(AROUND, at)
            if (isSomebodyAt(read, from, from + length) || isNamedAfter(read.slice(0, from)) || !(isInVerse(read, from, from + length) || (this.ambiguous.get(name) && isObjectAt(read, from)))) {
              this.meant.add(mention)
              met.add(name)
            }
          }
        }
        story.forEach(([a, b], i) => {
          if (named[i].length) for (const link of linksIn(line.slice(a, b), named[i], (name) => this.isName(name))) told.links.push({ ...link, at: start + a + link.at })
        })
      }
      start = end + 1
    }
    return told
  }

  private namesIn(line: string): { name: string; at: number; length: number }[] {
    const found: { name: string; at: number; length: number }[] = []
    for (let i = 0; i < line.length - 1; i++) {
      const name = this.find(line, i)
      if (!name) continue
      found.push({ name, at: i, length: name.length })
      i += name.length - 1
    }
    if (!line.includes('姓')) return found
    // 姓楊名志
    const all: typeof found = []
    let i = 0
    for (const m of line.matchAll(/姓([\u3400-\u9fff]{1,2})，?(?:雙|双|單|单)?[名諱讳]([\u3400-\u9fff]{1,2})/g)) {
      const given = [m[2], m[2].slice(0, 1)].find((given) => this.isName(m[1] + given))
      if (!given) continue
      const length = m[0].length - (m[2].length - given.length)
      while (i < found.length && found[i].at < m.index) all.push(found[i++])
      while (i < found.length && found[i].at < m.index + length) i++
      all.push({ name: m[1] + given, at: m.index, length })
    }
    while (i < found.length) all.push(found[i++])
    return all
  }

  /** All that the story has told before a place. */
  private before(until: Place): { story: Mention[]; links: Link[] } {
    const parts: Told[] = []
    for (let chapter = 0; chapter < Math.min(until.chapter, this.sections.length); chapter++) parts.push(this.toldIn(chapter))
    const last = this.sections[until.chapter]
    if (last) {
      // the line that is broken off at the place is read as it is up to there
      const at = Math.min(until.at, last.text.length)
      const line = at ? last.text.lastIndexOf('\n', at - 1) + 1 : 0
      const { story, links } = this.toldIn(until.chapter)
      parts.push({ mentions: [], story: story.slice(0, firstFrom(story, line)), links: links.filter((link) => link.at < line) }, this.read(until.chapter, line, at))
    }
    // (珍珠 and 清風 are nobody until the words are somebody's)
    const met = new Set<string>()
    const story: Mention[] = []
    for (const part of parts) {
      for (const mention of part.story) {
        if (this.ambiguous.has(mention.name) && !met.has(mention.name)) {
          if (!this.meant.has(mention)) continue
          met.add(mention.name)
        }
        story.push(mention)
      }
    }
    return { story, links: parts.flatMap(({ links }) => links) }
  }

  /** Who is one person, by what the story has told before a place; `asked` may be named there for the first time. */
  private known({ chapter, at }: Place, asked?: string): Known {
    const isNew = (known: Known): boolean => asked !== undefined && this.isName(asked) && !known.times.has(asked)
    if (this.lately?.until.chapter !== chapter || this.lately.until.at !== at) this.lately = { until: { chapter, at }, known: this.knownFrom({ chapter, at }) }
    return isNew(this.lately.known) ? this.knownFrom({ chapter, at }, asked) : this.lately.known
  }

  private knownFrom(until: Place, asked?: string): Known {
    const { story, links } = this.before(until)
    const around = (m: Mention, letters: number): { text: string; at: number } => {
      const { text } = this.sections[m.chapter]
      const end = m.chapter === until.chapter ? Math.min(until.at, text.length) : text.length
      const before = text.slice(Math.max(0, m.at - letters), m.at)
      const lead = before.slice(before.lastIndexOf('\n') + 1)
      return { text: plain(lead + text.slice(m.at, Math.min(end, m.at + m.length + letters)).split('\n', 1)[0]), at: lead.length }
    }
    return { story, ...samePeople({ mentions: story, links, around }, (name) => this.isName(name), asked) }
  }

  /** Where any words stand in the story before a place. */
  private standing(words: string, until: Place): Mention[] {
    const found: Mention[] = []
    // (nothing, line ends, half of a letter)
    if (!words.replaceAll('\n', '') || splits(words, 0) || splits(words, words.length)) return found
    for (let chapter = 0; chapter <= until.chapter && chapter < this.sections.length; chapter++) {
      const { text, kind, headings } = this.sections[chapter]
      if (kind !== 'story') continue
      const end = chapter < until.chapter ? text.length : until.at
      for (let at = text.indexOf(words); at >= 0 && at + words.length <= end; at = text.indexOf(words, at + words.length)) {
        if (!(headings[firstFrom(headings, at + 1) - 1]?.[1] > at)) found.push({ chapter, at, name: words, length: words.length })
      }
    }
    return found
  }

  /** Those who are named close by, in the same paragraphs, the closest first. */
  private company(own: ReadonlySet<string>, named: Mention[], known: Known, until: Place): string[] {
    const NEAR = 120
    const { story, times } = known
    const main = new Map<string, string>()
    const mainOf = (name: string): string => main.get(name) ?? main.set(name, known.forms(name)[0]).get(name)!
    const together = new Map<string, number>()
    let from = 0
    for (const m of named) {
      const { text } = this.sections[m.chapter]
      const around = text.slice(Math.max(0, m.at - NEAR), m.chapter === until.chapter ? Math.min(until.at, m.at + NEAR) : m.at + NEAR)
      const here = Math.min(NEAR, m.at)
      const start = m.at - here + around.lastIndexOf('\n', here) + 1
      const newline = around.indexOf('\n', here)
      const end = m.at - here + (newline < 0 ? around.length : newline)
      while (story[from] && (story[from].chapter < m.chapter || (story[from].chapter === m.chapter && story[from].at < start))) from++
      const near = new Set<string>()
      for (let i = from; story[i]?.chapter === m.chapter && story[i].at < end; i++) if (!own.has(story[i].name)) near.add(mainOf(story[i].name))
      for (const other of near) together.set(other, (together.get(other) ?? 0) + 1)
    }
    const total = (name: string): number => known.forms(name).reduce((sum, form) => sum + (times.get(form) ?? 0), 0)
    return [...together]
      .filter(([, n]) => n >= 2 || named.length < 4)
      .map(([name, n]) => [name, n / Math.sqrt(total(name))] as const)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name]) => name)
  }

  // ---------------------------------------------------------- quoting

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
  private passage(of: Mention, until: Place, own: ReadonlySet<string>): Passage {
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
        const line = text.lastIndexOf('\n', start - 1) + 1
        least = Math.max(least, line + heading(line))
      }
      if (start <= least) return from
      // (沈舟道：「…。…。」 and not the last words of it)
      const open = CLOSES.test(text[start - 1]) ? lastOpening(text, start - 1) : start - 1
      if (open < least) return from
      start = this.sentenceFrom(text, open, least, end)
      // (「…」沈舟說。)
      return start > least && CLOSES.test(text[start - 1]) ? Math.max(least, lastOpening(text, start - 1)) : start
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

  private quote({ of: { chapter, at, length }, from, to }: Passage): Quote {
    const { text } = this.sections[chapter]
    const cut = (part: string): string => part.replace(/\n/g, '')
    const lead = cut(text.slice(from, at))
    return { place: { chapter, at }, text: lead + cut(text.slice(at, to)), name: [lead.length, cut(text.slice(at, at + length)).length] }
  }
}

/** What is quoted of a place somebody is named at. */
interface Passage {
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
/** somebody named as often as this, or less: the card has all of it */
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
const LONGEST = 160
/** ...and to each side of a name in which a verse is seen to be one */
const FEW = 36
/** ...and of a list */
const LISTED = 28
const SHORT = 24
/** what a sentence scores that doesn't say who somebody is: the next one may help */
const LITTLE = 2.5
const LONG_LEAD = 64
const LONG_TAIL = 84

const CLOSES = /[」”』’"]/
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
/** Where the quotation begins that ends at a letter, or -1. */
const lastOpening = (text: string, at: number): number => Math.max(...['「', '“', '『'].map((quote) => text.lastIndexOf(quote, at)))
const pairsOf = (words: string): Set<string> => new Set(Array.from({ length: Math.max(0, words.length - 1) }, (_, i) => words.slice(i, i + 2)))
const count = (text: string, letter: string): number => text.split(letter).length - 1

/** Whether a sentence ends with a letter. A line that stops in the middle of one goes on in the next, in a file with its lines cut short. */
function endsSentence(text: string, i: number, end: number): boolean {
  if ('。！？．!?'.includes(text[i])) return true
  if (text[i] !== '\n') return false
  const line = lineStart(text, i, LONGEST)
  return !(i - line >= 28 && i + 1 < end && /[\u3400-\u9fff，、；]/.test(text[i - 1]) && !(line >= 0 && CHAPTER.test(plain(text.slice(line, line + 12)))))
}

/** Where the line with a letter begins, or -1 when that is further back than it matters. */
function lineStart(text: string, at: number, most: number): number {
  const from = Math.max(0, at - most)
  const line = text.slice(from, at).lastIndexOf('\n')
  return line >= 0 ? from + line + 1 : from ? -1 : 0
}

/**
 * Whether a place is in what somebody says: a quotation has begun before it in its line, and not
 * ended. Some books have a mark the wrong way round now and then (道：”…, 。“說著，).
 */
function isSaid(text: string, at: number): boolean {
  const FAR = 600
  const least = Math.max(0, at - FAR)
  let closed = 0
  let same = 0
  for (let i = at - 1; i >= least && text[i] !== '\n'; i--) {
    if (text[i] === '"') same++
    const closes = /[」”』’]/.test(text[i])
    if (!closes && !OPENS.test(text[i])) continue
    if (closes ? /[：:]/.test(text[i - 1] ?? '') : !(ENDED.test(text[i - 1] ?? '') && lastMark(text, i - 1, least) === 1)) {
      if (!closed) return true
      closed--
    } else closed++
  }
  return same % 2 === 1
}
const OPENS = /[「“『‘]/
const ENDED = /[。！？!?]/
/** The mark of a quotation before a place: 1 for one that opens, -1 for one that closes, 0 for none in its line. */
function lastMark(text: string, i: number, least: number): number {
  for (; i >= least && text[i] !== '\n'; i--) {
    if (OPENS.test(text[i])) return 1
    if (/[」”』’]/.test(text[i])) return -1
  }
  return 0
}

/** Whether a place is in the middle of a letter that is written with two. */
const splits = (text: string, at: number): boolean => /[\udc00-\udfff]/.test(text[at] ?? '') || /[\ud800-\udbff]/.test(text[at - 1] ?? '')

/** 鳳姐 and 鳳姐兒 */
const onlyEr = (a: string, b: string): boolean => a.length !== b.length && a.replace(/[兒儿]$/, '') === b.replace(/[兒儿]$/, '')

/** The index of the first of some places in order, mentions or headings, that is at a letter or after it. */
function firstFrom(places: readonly (Mention | [number, number])[], at: number): number {
  let [low, high] = [0, places.length]
  while (low < high) {
    const middle = (low + high) >> 1
    const place = places[middle]
    if ((Array.isArray(place) ? place[0] : place.at) < at) low = middle + 1
    else high = middle
  }
  return low
}

/** Headings in order, none of them in another. */
function inOrder(headings: readonly [number, number][]): [number, number][] {
  const all: [number, number][] = []
  for (const [from, to] of [...headings].sort((a, b) => a[0] - b[0])) {
    const last = all.at(-1)
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else if (to > from) all.push([from, to])
  }
  return all
}

const CHAPTER = /^(?:第[〇○零一二三四五六七八九十百千两0-9０-９]{1,7}[回章节卷部篇集话幕折]|[卷部][一二三四五六七八九十]{1,3}(?![一-鿿]{24})|楔子|序幕|尾声|引子|番外)/
/** ...with the book's title before it, and nothing that a sentence has */
const TITLED = /^[^，。！？；：「」]{1,12}第[一二三四五六七八九十百零〇]{1,7}[回章节卷][^，。！？；：「」]*$/
/** What a chapter of an old novel begins with after its heading, when both are in one line. */
const BEGINS = /话说|且说|却说|再说|话表|话分两头|诗曰|词曰|诗云/

/** How much of the start of a line is a heading; `whole`: the line doesn't go on. */
function headingLength(line: string, whole: boolean): number {
  const MOST = 48
  const read = plain(line.slice(0, MOST + 16))
  const story = read.search(BEGINS)
  // (官場現形記第一回望成名學究訓頑兒…話說陝西同州府…)
  if (story > 0 && TITLED.test(read.slice(0, story))) return story
  if (CHAPTER.test(read)) {
    if (story > 0) return story
    if (line.length <= MOST && !/[。；」]|[！？…]./.test(read)) return line.length
    const end = read.search(/[，。！？；：「]/)
    return end < 0 ? Math.min(line.length, MOST) : end
  }
  return whole && line.length <= 24 && !/[。，！？；：、」…]/.test(read) ? line.length : 0
}



/** The parts of a line that are of the story, the headings in it left out. */
function storyIn(line: string, start: number, headings: [number, number][], whole: boolean): [number, number][] {
  let from = headingLength(line, whole)
  let to = line.length
  // (…且聽下回分解。第三回姬昌解圍進妲己)
  const late = /[。！？」』”]第[一二三四五六七八九十百]{1,5}[回章][^，。！？；：「」『』“”]{2,40}$/.exec(line.slice(-52))
  if (late) to -= late[0].length - 1
  const own: [number, number][] = []
  for (let i = Math.max(0, firstFrom(headings, start) - 1); headings[i]?.[0] < start + to; i++) own.push([headings[i][0] - start, headings[i][1] - start])
  const parts: [number, number][] = []
  for (const [a, b] of inOrder([...own, ...headingsWithin(line)])) {
    if (a >= to) break
    if (a > from) parts.push([from, a])
    from = Math.max(from, b)
  }
  if (from < to) parts.push([from, to])
  return parts
}

/** …且聽下回分解。第三回姬昌解圍進妲己話說…: the headings of a book that has them and its chapters in one line */
function headingsWithin(line: string): [number, number][] {
  return [...line.matchAll(WITHIN)].map(({ index, 0: heading }) => [index, index + heading.length])
}
const WITHIN = /(?<=[。．！？」』”])第[〇○零一二三四五六七八九十百]{1,5}[回章][^。．！？「『“]{2,50}?(?=話說|话说|且說|且说|卻說|却说|再說|再说|話表|话表|詩曰|诗曰|詞曰|词曰)/g

/** A file's story, as names are looked for in it. */
function storyOf(section: SectionText): string {
  if (section.kind !== 'story') return ''
  const { headings } = section
  let start = 0
  const lines: string[] = []
  for (const line of section.text.split('\n')) {
    for (const [from, to] of storyIn(line, start, headings, true)) lines.push(line.slice(from, to))
    start += line.length + 1
  }
  return lines.join('\n')
}
