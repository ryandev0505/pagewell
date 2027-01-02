// Who is who in a Chinese novel, in its own words and from its own text, up to a place and no
// further. Pure: no page, no Worker.

import { familyOf, findNames, isInVerse, japaneseOf, isObjectAt, isSomebodyAt, isWord, nameFinder, titleOf } from './names'
import { plain } from './plain'
import { isNamedAfter, tellingOf } from './telling'
import type { Card, Mention, Met, Place, Quote, SectionText } from './types'

/** Two names the text says are one person's (劉備，字玄德), known from the end of those words on. */
interface Link {
  one: string
  other: string
}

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
  /** the names that are a family name and a title, and where somebody says them */
  private readonly called: ReadonlySet<string>
  private spoken = new WeakSet<Mention>()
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
    this.called = new Set([...this.names.keys()].filter(isCall))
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
    const known = this.known(until, name)
    const isName = this.isName(name)
    const forms = isName ? known.forms(name) : [name]
    const own = new Set(forms)
    const named = isName ? known.story.filter((m) => own.has(m.name)) : this.places(name, until)
    const first = named[0]
    const card: Card = { name, also: forms.filter((form) => form !== name && known.times.has(form) && !onlyEr(form, name)), times: named.length, with: isName ? this.company(own, named, known, until) : [] }
    if (!first) return card

    const told = this.passage(first, until, own)
    card.first = this.quote(first, told)
    let best = told
    let at = first
    for (let i = 1; i < named.length && i < MOST_LOOKED_AT; i++) {
      const passage = this.passage(named[i], until, own)
      // (what is said of somebody later tells less: the reader met them before)
      passage.score -= 0.3 * Math.log2(i)
      if (passage.score > best.score + (best === told ? 0.75 : 0)) [best, at] = [passage, named[i]]
    }
    if (at !== first) card.intro = this.quote(at, best)
    const last = this.last(named, until, own, at, best)
    if (last) card.last = this.quote(...last)
    return card
  }

  /**
   * The last time somebody was met before the page the reader is on, and not only talked of or in a
   * list of names: of what was told of them there, the sentence that tells most. `but` is the one
   * that the card has already.
   */
  private last(named: Mention[], until: Place, own: ReadonlySet<string>, at: Mention, but: Passage): [Mention, Passage] | undefined {
    const MANY = 60
    let latest = named.length - 1
    while (latest >= 0 && !(named[latest].chapter < until.chapter || until.at - named[latest].at > ON_THE_PAGE)) latest--
    // (a book with a chapter in it twice has the same words again)
    const words = ({ chapter }: Mention, { from, to }: Passage): string => this.sections[chapter].text.slice(from, to)
    const isNew = (m: Mention, passage: Passage): boolean => !(m.chapter === at.chapter && m.at >= but.from && m.at < but.to) && words(m, passage) !== words(at, but)
    // (…and not once more as the sentence after this one, or before it)
    const apart = (m: Mention, passage: Passage): Passage => {
      if (m.chapter === at.chapter && m.at < but.from) passage.to = Math.min(passage.to, but.from)
      if (m.chapter === at.chapter && m.at >= but.to) passage.from = Math.max(passage.from, but.to)
      return passage
    }
    let best: [Mention, Passage] | undefined
    let most = -Infinity
    let met: Mention | undefined
    for (let i = latest; i >= 0 && latest - i < MANY; i--) {
      const m = named[i]
      if (met && (m.chapter !== met.chapter || met.at - m.at > SCENE)) break
      const passage = apart(m, this.passage(m, until, own))
      if (!met && !passage.there) continue
      met ??= m
      const score = passage.score - (1.5 * (met.at - m.at)) / SCENE
      if (score > most && isNew(m, passage)) [most, best] = [score, [m, passage]]
    }
    if (met) return best
    const m = named[latest]
    const passage = m && apart(m, this.passage(m, until, own))
    return m && isNew(m, passage) ? [m, passage] : undefined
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
          if (this.called.has(name) && isSaid(line, at)) this.spoken.add(mention)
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
    if (this.lately?.until.chapter !== chapter || this.lately.until.at !== at) this.lately = { until: { chapter, at }, known: this.knownFrom(this.before({ chapter, at })) }
    return isNew(this.lately.known) ? this.knownFrom(this.before({ chapter, at }), asked) : this.lately.known
  }

  private knownFrom({ story, links }: { story: Mention[]; links: Link[] }, asked?: string): Known {
    const times = new Map<string, number>()
    for (const { name } of story) times.set(name, (times.get(name) ?? 0) + 1)
    const seen = [...times.keys()]
    if (asked) seen.push(asked)
    const used = (name: string): number => times.get(name) ?? 0

    const to = new Map<string, string>()
    const root = (name: string): string => {
      while (to.has(name)) name = to.get(name)!
      return name
    }
    const join = (one: string, other: string): void => {
      const [a, b] = [root(one), root(other)]
      if (a !== b) to.set(b, a)
    }
    // 史湘云 is 湘云, 福爾摩斯先生 is 福爾摩斯; 寶玉 is the one of the two with that name of whom there has been more
    const isSeen = new Set(seen)
    const fulls = new Map<string, string[]>()
    for (const name of seen) {
      if (/[兒儿]$/.test(name) && isSeen.has(name.slice(0, -1))) join(name.slice(0, -1), name)
      for (const short of shorterOf(name)) {
        if (!isSeen.has(short)) continue
        const whole = fulls.get(short)
        if (whole) whole.push(name)
        else fulls.set(short, [name])
      }
    }
    const meant = mostlyMeant(fulls, story)
    for (const [short, whole] of fulls) join(meant.get(short) ?? whole[0], short)
    for (const { one, other } of links) if (this.isName(one) && this.isName(other)) join(one, other)
    for (const [called, name] of this.calledSo(seen, story, links, root)) join(name, called)

    const groups = new Map<string, string[]>()
    for (const name of seen) groups.set(root(name), [...(groups.get(root(name)) ?? []), name])
    for (const group of groups.values()) group.sort((a, b) => used(b) - used(a))
    return { story, times, forms: (name) => groups.get(root(name)) ?? [name] }
  }

  /**
   * Who is meant by what somebody is called to their face: 匡先生 is 匡超人, and 補翁 is 老殘, whose
   * other name is 補殘. The story itself doesn't call them so; and they are there nearly always when
   * it is said, and nobody else is whom it could mean.
   */
  private calledSo(seen: string[], story: Mention[], aliases: Link[], root: (name: string) => string): [string, string][] {
    const NEAR = 150
    const titled = new Map<string, { n: number; said: number; near: Map<string, number> }>()
    // by the letter that is said: a family's, or one of somebody's own names
    const families = new Map<string, Set<string>>()
    const givens = new Map<string, Set<string>>()
    const add = (to: Map<string, Set<string>>, key: string, name: string): unknown => to.get(key)?.add(name) ?? to.set(key, new Set([name]))
    for (const name of seen) {
      if (this.called.has(name)) {
        titled.set(name, { n: 0, said: 0, near: new Map() })
        continue
      }
      const read = plain(name)
      const family = familyOf(read)
      if (titleOf(read) || read.length === family.length) continue
      if (family) add(families, family, root(name))
      for (const letter of read.slice(family.length)) add(givens, letter, root(name))
    }
    if (!titled.size) return []
    for (const { one, other } of aliases) for (const letter of plain(other)) add(givens, letter, root(one))
    const meant = (name: string): Set<string> | undefined => {
      const read = plain(name)
      return familyOf(read) ? families.get(familyOf(read)) : givens.get(read[0])
    }
    story.forEach((m, i) => {
      const one = titled.get(m.name)
      if (!one) return
      one.n++
      if (this.spoken.has(m)) one.said++
      const some = meant(m.name)
      if (!some) return
      const near = new Set<string>()
      for (const step of [-1, 1]) {
        for (let k = i + step; story[k]?.chapter === m.chapter && Math.abs(story[k].at - m.at) < NEAR; k += step) {
          const other = root(story[k].name)
          if (story[k].name !== m.name && some.has(other)) near.add(other)
        }
      }
      for (const name of near) one.near.set(name, (one.near.get(name) ?? 0) + 1)
    })
    const found: [string, string][] = []
    for (const [name, { n, said, near }] of titled) {
      const [most, next] = [...near].sort((a, b) => b[1] - a[1])
      if (n > 1 && said / n >= 0.7 && most && most[1] > 1 && most[1] / n >= 0.6 && (next?.[1] ?? 0) <= most[1] / 3) found.push([name, most[0]])
    }
    return found
  }

  /** Where any words stand in the story before a place. */
  private places(words: string, until: Place): Mention[] {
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
  private company(own: Set<string>, named: Mention[], known: Known, until: Place): string[] {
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

  /** The sentence somebody is named in, and how much it tells of them. */
  private passage({ chapter, at, name, length }: Mention, until: Place, own: ReadonlySet<string>): Passage {
    const { text, headings } = this.sections[chapter]
    // from the heading before it to the one after it, and to the place
    const after = firstFrom(headings, at)
    const end = Math.min(chapter === until.chapter ? until.at : text.length, headings[after]?.[0] ?? text.length)
    const line = lineStart(text, at, LONGEST)
    const heading = line < 0 ? 0 : headingLength(text.slice(line, Math.min(line + 60, end)).split('\n', 1)[0], false)
    const back = Math.max(0, at - LONGEST)
    const within = headingsWithin(text.slice(back, at)).at(-1)
    const least = Math.max(heading && line + heading <= at ? line + heading : 0, headings[after - 1]?.[1] ?? 0, within ? back + within[1] : 0)
    let from = at
    while (from > least && at - from < LONGEST && !this.ends(text, from - 1, end)) from--
    const on = (i: number): number => {
      const start = i
      while (i < end && i - start < LONGEST && !this.ends(text, i, end)) i++
      if (i < end && text[i] !== '\n') i++
      while (i < end && CLOSES.test(text[i])) i++
      return i
    }
    let to = on(at + length)
    while (from < at && (CLOSES.test(text[from]) || /[，、；：。！？．…\s]/.test(text[from]))) from++
    const words = (a: number, b: number): string => plain(text.slice(a, b).replace(/\n/g, ''), this.dotted)
    const nextTo = to < end && text[to] !== '\n' && !/^第.{1,5}[回章]/.test(text.slice(to, Math.min(to + 8, end))) ? on(to) : to
    const [lead, tail, next] = [words(from, at), words(at + length, to), words(to, nextTo)]
    const others = new Set<string>()
    // (…賈薔，賈菖，賈菱，賈芸，賈芹: with a name on one side of it and a mark between, or both)
    let listed = /[、]$/.test(lead) || /^、/.test(tail)
    for (let i = from; i < to - 1; i++) {
      const other = i < at || i >= at + length ? this.find(text, i) : undefined
      if (!other) continue
      if (!own.has(other)) others.add(other)
      if ((i + other.length + 1 === at && /[，,]/.test(text[at - 1])) || (i === at + length + 1 && /[，,]/.test(text[i - 1]))) listed = true
      i += other.length - 1
    }
    const other = nextTo > to ? this.find(text, to) : undefined
    const telling = tellingOf({ lead, tail, next, another: !!other && !own.has(other), whole: length !== name.length, others: others.size, listed, said: isSaid(text, at) })
    let { score } = telling
    const verse = isInVerse(plain(text.slice(Math.max(0, at - FEW), Math.min(end, at + length + FEW)), this.dotted), Math.min(at, FEW), Math.min(at, FEW) + length)
    if (verse) score -= 2
    if (to - from < 14) score -= 0.8

    const room = score < LITTLE && !(other && !own.has(other)) ? 2 * SHORT : SHORT
    if (telling.next || (to - from < room && nextTo - from < (room > SHORT ? LONG_TAIL : LONGEST) && count(next, '「') === count(next, '」'))) to = nextTo
    // (「警察怎麼說？」華生問道。)
    if (to - from < SHORT && from > least && CLOSES.test(text[from - 1])) {
      const open = Math.max(...['「', '“', '『'].map((quote) => text.lastIndexOf(quote, from - 1)))
      if (open >= least && from - open < LONG_LEAD) from = open
    }
    // one of a long list: what stands by them, and not the others
    if (telling.listed) {
      const [back, on] = [at - LISTED, at + length + LISTED]
      if (from < back) from = Math.max(back, text.slice(back, at).search(/[，、；：。]/) + back + 1)
      const stop = text.slice(at + length, on).search(/[、；。]/)
      if (to > on) to = stop < 0 ? on : at + length + stop
    }
    return { from, to, score, there: telling.there && !verse }
  }

  private quote({ chapter, at, length }: Mention, { from, to }: Passage): Quote {
    const { text } = this.sections[chapter]
    // a long sentence from one of its commas to another, or wherever that is where it has none
    if (at - from > LONG_LEAD) {
      const most = at - LONG_LEAD
      from = most
      while (from < at - 12 && !/[，；：、]/.test(text[from - 1])) from++
      if (from === at - 12) from = most
    }
    const named = at + length
    if (to - at > Math.max(LONG_TAIL, length)) {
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
    const cut = (part: string): string => part.replace(/\n/g, '')
    const lead = cut(text.slice(from, at))
    return { place: { chapter, at }, text: lead + cut(text.slice(at, to)), name: [lead.length, cut(text.slice(at, named)).length] }
  }
}

interface Passage {
  from: number
  to: number
  /** how much it tells of who somebody is */
  score: number
  /** the story tells of them as being there */
  there: boolean
}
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

/** What men are called after their family name; a woman's may be her husband's, and an old man's his son's too. */
const CALLED_SO = /^(?:先生|相公|师父|师傅|公子|少爷|老爷|大人|大?官人|兄弟?|[大二三四五]?哥|贤弟|贤侄|老?[弟兄]|[大二三四五]爷|公|翁|君|将军|教头|都头|押司|提辖|队长|局长|老师|教授|医生|老板|经理|总|姑娘|丫头|[哥姐妹]{2}|[哥姐]儿)$/
/** ...and anybody after a letter of their own name: 補翁, 龍叔 */
const OWN_LETTER = /^[^阿老小大二三四五六七八九](?:[翁兄哥弟姐妹叔伯公老]|丫头|[哥姐妹]{2}|[哥姐]儿)$/
const isCall = (name: string): boolean => {
  const read = plain(name)
  const family = familyOf(read)
  return family ? CALLED_SO.test(read.slice(family.length)) : OWN_LETTER.test(read)
}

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

/**
 * Of those with one given name, the one it stands for when it stands alone: who has been told of
 * most, by either. (甄寶玉 is always called so, to tell him from 寶玉: his full name is used more.)
 */
function mostlyMeant(fulls: ReadonlyMap<string, string[]>, story: Mention[]): Map<string, string> {
  const shared = new Map<string, { told: Map<string, number>; alone: number }>()
  const shorts = new Map<string, string[]>()
  for (const [short, whole] of fulls) {
    if (whole.length < 2) continue
    shared.set(short, { told: new Map(whole.map((name) => [name, 0])), alone: 0 })
    for (const name of whole) shorts.set(name, [...(shorts.get(name) ?? []), short])
  }
  const meant = new Map<string, string>()
  if (!shared.size) return meant
  for (const { name } of story) {
    const own = shared.get(name)
    if (own) {
      const most = meant.get(name)
      if (most) own.told.set(most, own.told.get(most)! + 1)
      else own.alone++
    }
    for (const short of shorts.get(name) ?? NONE) {
      const { told, alone } = shared.get(short)!
      told.set(name, told.get(name)! + 1 + alone)
      shared.get(short)!.alone = 0
      const most = meant.get(short)
      if (!most || told.get(name)! > told.get(most)!) meant.set(short, name)
    }
  }
  return meant
}
const NONE: readonly string[] = []

/** The shorter names a name says by itself are the same person's: 湘云 of 史湘云, 哈利 and 波特 of 哈利・波特, 福爾摩斯 of 福爾摩斯先生. */
function shorterOf(name: string): string[] {
  const read = plain(name, true)
  if (read.includes('・')) return read.split('・').flatMap((part, i, parts) => (i && i < parts.length - 1 ? [] : [name.slice(i ? -part.length : 0, i ? undefined : part.length)]))
  const title = titleOf(read)
  const own = name.slice(0, name.length - title.length)
  // 田中 and 美咲 of 田中美咲
  const japanese = japaneseOf(read).length
  if (japanese && !title) return [name.slice(0, japanese), ...(name.length - japanese > 1 ? [name.slice(japanese)] : [])]
  // (林沖娘子 and 達西小姐 are others; 文章伯 is 章伯, and no uncle)
  if (title && !(title.length === 1 && familyOf(read).length === 1 && name.length === 3)) return title.length > 1 && own.length > 1 && !/太太|夫人|奶奶|娘子|小姐|妈妈|姑娘/.test(title) ? [own] : []
  // (掌浦珠: three letters are a family name and a given one, whatever the family)
  const given = name.slice(familyOf(read).length || (/^[^阿老小大二三四五六七八九十][\u3400-\u9fff]{2}$/.test(read) ? 1 : 0))
  return given.length > 1 && given !== name ? [given] : []
}

const CHAPTER = /^(?:第[〇○零一二三四五六七八九十百千两0-9０-９]{1,7}[回章节卷部篇集话幕折]|[卷部][一二三四五六七八九十]{1,3}(?![一-鿿]{24})|楔子|序幕|尾声|引子|番外)/
/** What a chapter of an old novel begins with after its heading, when both are in one line. */
const BEGINS = /话说|且说|却说|再说|话表|话分两头|诗曰|词曰|诗云/

/** How much of the start of a line is a heading; `whole`: the line doesn't go on. */
function headingLength(line: string, whole: boolean): number {
  const MOST = 48
  const read = plain(line.slice(0, MOST + 4))
  if (CHAPTER.test(read)) {
    const story = read.search(BEGINS)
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

const ALSO_CALLED =
  /^(?:，|者，)?(?:表字|[字号]|名[叫唤曰为]|(?:又|亦|也)(?:[名号称]|[叫唤][做作])(?:字|为)?|(?:别|自|本|原|真|小|乳|法|诨|混|绰|外|道|后改|改)[名号叫唤称](?:字|为)?|后改|人称|(?:，?(?:此间|江湖上?|人[家们]?|众人|大家|村里人|都|皆)){1,2}(?:称为|称他|称她|叫他|叫她|叫做|唤做|唤作|呼为|称)|绰号|外号)(?:是|叫|叫做|唤|唤做|唤作|作|为|曰)?「?$/
/** 匡迥，號超人； 關羽，河東解良人也，字雲長， */
const NAMED_ALSO = /^(?:，|者，)?(?:[^，。；！？：「」其姓]{2,14}(?:人也?|人氏|之[后孙子弟]也?)，)?(?:表字|[字号]|[贱草别道雅][字号])(?:是|叫|作)?([\u3400-\u9fff]{2})[，。；」]/
/** ...名叫老殘。此人原姓鐵，單名一個英字，號補殘， */
const NAMED_AFTER = /^[，。](?:此人|这人|他)?[原本]?姓[\u3400-\u9fff]{1,2}，[^，。；！？：「」]{0,2}名[^，。；！？：「」]{1,6}，(?:表字|[字号]|[贱草别道雅][字号])(?:是|叫|作)?([\u3400-\u9fff]{2})[，。；」]/
/** The names a line says are one person's, and where it has said so: 劉備，字玄德， `other` may be nobody's name as it is: 補殘 */
function linksIn(line: string, names: { name: string; at: number; length: number }[], isName: (name: string) => boolean): (Link & { at: number })[] {
  const links: (Link & { at: number })[] = []
  const read = plain(line)
  names.forEach(({ name, at, length }, i) => {
    const end = at + length
    const next = names[i + 1]
    if (next && next.name !== name && next.at - end <= 16) {
      // (其弟字…: somebody else's)
      const after = next.at + next.length
      const between = read.slice(end, next.at)
      // (教頭林武師，名喚林沖; but 我有個女兒在張家，名喚春桃)
      const isOne = ALSO_CALLED.test(between) && (!/名[叫唤曰为]/.test(between) || familyOf(plain(name)) === familyOf(plain(next.name)))
      if (isOne && /^[，。；、也者」]/.test(read.slice(after, after + 1))) return links.push({ one: name, other: next.name, at: after + 1 })
    }
    const on = read.slice(end, end + 30)
    const also = NAMED_ALSO.exec(on) ?? (/(?:[名人]叫做?|[名人]唤做?|叫他)「?$/.test(read.slice(Math.max(0, at - 5), at)) ? NAMED_AFTER.exec(on) : undefined)
    // (nobody else is named before it)
    if (!also || (next && next.at < end + also[0].length - 3)) return
    const from = end + also[0].length - 3
    const given = line.slice(from, from + 2)
    // (遲均，字衡山: two letters are a family name and a given one, whatever the family)
    const full = name.slice(0, familyOf(plain(name)).length || (name.length === 2 ? 1 : 0)) + given
    links.push({ one: name, other: isName(full) ? full : given, at: from + 3 })
  })
  return links
}
