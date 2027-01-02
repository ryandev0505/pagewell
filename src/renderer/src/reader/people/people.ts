// Who is who in a Chinese novel, in its own words and from its own text, up to a place and no
// further. Pure: no page, no Worker.

import { familyOf, findNames, isInVerse, isObjectAt, isSomebodyAt, isWord, nameFinder } from './names'
import { linksIn, samePeople, type Link } from './one-person'
import { A_FEW, Passages, type Passage } from './passages'
import { plain } from './plain'
import { firstFrom, inOrder, splits, storyIn, storyOf } from './story'
import { isNamedAfter } from './telling'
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
  private told: (Told | undefined)[] = []
  /** what was last asked of: one place is asked about many times, by a card and the list */
  private lately: { until: Place; known: Known } | undefined
  /** the places last asked for, a few at a time: those found, and the mentions still to be looked at */
  private listed: { name: string; until: Place; own: ReadonlySet<string>; named: Mention[]; found: Passage[] } | undefined

  private readonly sections: SectionText[]
  private readonly passages: Passages

  constructor(sections: SectionText[], options: { names?: ReadonlyMap<string, number>; exclude?: readonly string[] } = {}) {
    this.sections = sections.map(({ text, kind, headings }) => ({ text, kind, headings: inOrder(headings) }))
    this.names = options.names ?? findNames(this.sections.map(storyOf))
    this.passages = new Passages(this.sections, [...this.names.keys()].some((name) => name.includes('．')), (text, i) => this.find(text, i))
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
    this.listed = undefined
  }

  mentions(chapter: number): Mention[] {
    return this.sections[chapter] ? this.toldIn(chapter).mentions : []
  }

  card(name: string, until: Place): Card {
    const { known, forms, own, named } = this.about(name, until)
    const card: Card = { name, also: forms.filter((form) => form !== name && known.times.has(form) && !onlyEr(form, name)), times: named.length, told: [], with: this.isName(name) ? this.company(own, named, known, until) : [] }
    if (!named.length) return card
    card.first = { chapter: named[0].chapter, at: named[0].at }
    const told = named.length > A_FEW ? this.passages.telling(named, until, own) : this.passages.all(named, until, own)
    card.told = told.map((passage) => this.passages.quote(passage))
    const last = named.length > A_FEW ? this.passages.last(named, until, own, told) : undefined
    if (last) card.last = this.passages.quote(last)
    return card
  }

  /** Every place somebody is named at before `until`, or any words stand at, the latest first: a passage each, and not two that overlap. */
  places(name: string, until: Place, skip: number, count: number): Quote[] {
    const { chapter, at } = until
    if (this.listed?.name !== name || this.listed.until.chapter !== chapter || this.listed.until.at !== at) {
      const { own, named } = this.about(name, until)
      this.listed = { name, until: { chapter, at }, own, named, found: [] }
    }
    const { own, named, found } = this.listed
    const first = Math.max(0, skip)
    const last = first + Math.max(0, count)
    while (named.length && found.length < last) {
      const m = named.pop()!
      const next = found.at(-1)?.of.chapter === m.chapter ? found.at(-1) : undefined
      if (next && m.at >= next.from) continue
      const passage = this.passages.passage(m, until, own)
      if (next) passage.to = Math.max(m.at + m.length, Math.min(passage.to, next.from))
      found.push(passage)
    }
    return found.slice(first, last).map((passage) => this.passages.quote(passage))
  }

  /** All that is known of a name at a place: the names of that person, and every place one of them stands at. */
  private about(name: string, until: Place): { known: Known; forms: string[]; own: ReadonlySet<string>; named: Mention[] } {
    const known = this.known(until, name)
    const forms = this.isName(name) ? known.forms(name) : [name]
    const own = new Set(forms)
    return { known, forms, own, named: this.isName(name) ? known.story.filter((m) => own.has(m.name)) : this.standing(name, until) }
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
}

/** 鳳姐 and 鳳姐兒 */
const onlyEr = (a: string, b: string): boolean => a.length !== b.length && a.replace(/[兒儿]$/, '') === b.replace(/[兒儿]$/, '')
