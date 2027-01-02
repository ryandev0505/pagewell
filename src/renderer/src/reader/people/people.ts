// Who is who in a Chinese novel, in its own words and from its own text, up to a place and no
// further. Pure: no page, no Worker.

import { DOUBLE, findNames, SURNAMES } from './names'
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

const key = (text: string, i: number): number => text.charCodeAt(i) * 65536 + text.charCodeAt(i + 1)

export class People {
  readonly names: ReadonlyMap<string, number>
  private out = new Set<string>()
  /** the names by their first two letters, the longest first */
  private starts = new Map<number, string[]>()
  private told: (Told | undefined)[] = []

  constructor(
    private readonly sections: SectionText[],
    options: { names?: ReadonlyMap<string, number>; exclude?: readonly string[] } = {}
  ) {
    this.names = options.names ?? findNames(sections.map((section) => (section.kind === 'story' ? section.text : '')))
    this.exclude(options.exclude ?? [])
  }

  /** The names the reader has said are none. */
  exclude(names: readonly string[]): void {
    this.out = new Set(names)
    this.starts = new Map()
    for (const name of [...this.names.keys()].sort((a, b) => b.length - a.length)) {
      if (this.out.has(name) || name.length < 2) continue
      const same = this.starts.get(key(name, 0))
      if (same) same.push(name)
      else this.starts.set(key(name, 0), [name])
    }
    this.told = []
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
    const quoted = first && this.quote(first, until)
    return {
      name,
      also: forms.filter((form) => form !== name && known.times.has(form) && form !== `${name}兒` && form !== `${name}儿` && name !== `${form}兒` && name !== `${form}儿`),
      times: named.length,
      first: quoted,
      with: isName ? this.company(own, named, known, until) : []
    }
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
    for (let start = from; start < to; ) {
      const newline = text.indexOf('\n', start)
      const end = newline < 0 || newline >= to ? to : newline
      const line = text.slice(start, end)
      const found = this.namesIn(line)
      if (found.length) {
        const headed = headingLength(line, end === newline)
        for (const { name, at, length } of found) {
          const mention = { chapter, at: start + at, name, length }
          told.mentions.push(mention)
          if (kind === 'story' && at >= headed && !headings.some(([a, b]) => mention.at >= a && mention.at < b)) told.story.push(mention)
        }
        if (kind === 'story' && !headed) for (const link of linksIn(line)) if (this.isName(link.one) && this.isName(link.other)) told.links.push({ ...link, at: start + link.at })
      }
      start = end + 1
    }
    return told
  }

  private namesIn(line: string): { name: string; at: number; length: number }[] {
    const found: { name: string; at: number; length: number }[] = []
    for (let i = 0; i < line.length - 1; i++) {
      const name = this.starts.get(key(line, i))?.find((n) => line.startsWith(n, i))
      if (!name) continue
      found.push({ name, at: i, length: name.length })
      i += name.length - 1
    }
    // 姓楊名志
    if (line.includes('姓')) {
      for (const m of line.matchAll(/姓([\u3400-\u9fff]{1,2})，?(?:雙|双|單|单)?[名諱讳]([\u3400-\u9fff]{1,2})/g)) {
        for (const given of [m[2], m[2].slice(0, 1)]) {
          if (!this.isName(m[1] + given)) continue
          const length = m[0].length - (m[2].length - given.length)
          const rest = found.filter(({ at }) => at < m.index || at >= m.index + length)
          found.splice(0, found.length, ...rest, { name: m[1] + given, at: m.index, length })
          break
        }
      }
      found.sort((a, b) => a.at - b.at)
    }
    return found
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
    return { story: parts.flatMap(({ story }) => story), links: parts.flatMap(({ links }) => links) }
  }

  /** Who is one person, by what the story has told before a place; `asked` may be named there for the first time. */
  private known(until: Place, asked?: string): Known {
    const { story, links } = this.before(until)
    const times = new Map<string, number>()
    for (const { name } of story) times.set(name, (times.get(name) ?? 0) + 1)
    const seen = [...times.keys()]
    if (asked && this.isName(asked) && !times.has(asked)) seen.push(asked)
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
    // (史湘云 is 湘云; 寶玉 is the one of the two with that name of whom there has been more)
    const isSeen = new Set(seen)
    const fulls = new Map<string, string[]>()
    for (const name of seen) {
      const given = givenName(name)
      if (given && isSeen.has(given)) fulls.set(given, [...(fulls.get(given) ?? []), name])
      if (/[兒儿]$/.test(name) && isSeen.has(name.slice(0, -1))) join(name.slice(0, -1), name)
    }
    for (const [given, whole] of fulls) {
      const [most, next] = whole.sort((a, b) => used(b) - used(a))
      if (!next || used(most) > used(next)) join(most, given)
    }
    for (const { one, other } of links) join(one, other)

    const groups = new Map<string, string[]>()
    for (const name of seen) groups.set(root(name), [...(groups.get(root(name)) ?? []), name])
    for (const group of groups.values()) group.sort((a, b) => used(b) - used(a))
    return { story, times, forms: (name) => groups.get(root(name)) ?? [name] }
  }

  /** Where any words stand in the story before a place. */
  private places(words: string, until: Place): Mention[] {
    const found: Mention[] = []
    if (!words) return found
    for (let chapter = 0; chapter <= until.chapter && chapter < this.sections.length; chapter++) {
      const { text, kind, headings } = this.sections[chapter]
      if (kind !== 'story') continue
      const end = chapter < until.chapter ? text.length : until.at
      for (let at = text.indexOf(words); at >= 0 && at + words.length <= end; at = text.indexOf(words, at + words.length)) {
        if (!headings.some(([a, b]) => at >= a && at < b)) found.push({ chapter, at, name: words, length: words.length })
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
      const start = Math.max(text.lastIndexOf('\n', m.at), m.at - NEAR)
      const newline = text.indexOf('\n', m.at)
      const end = Math.min(newline < 0 ? text.length : newline, m.at + NEAR, m.chapter === until.chapter ? until.at : Infinity)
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

  /** The sentence somebody is named in, with the one after or before it when it is short. */
  private quote({ chapter, at, length }: Mention, until: Place): Quote {
    const text = this.sections[chapter].text.slice(0, chapter === until.chapter ? until.at : undefined)
    const ends = (i: number): boolean => '。！？．'.includes(text[i]) || (text[i] === '\n' && !(i >= 18 && /[\u3400-\u9fff，、；]/.test(text[i - 1]) && text.lastIndexOf('\n', i - 1) < i - 18))
    const LONG = 72
    const back = (i: number, least: number): number => {
      while (i > 0 && !ends(i - 1) && i > least) i--
      return i
    }
    const on = (i: number, most: number): number => {
      while (i < text.length && !ends(i) && i < most) i++
      if (i < text.length && text[i] !== '\n' && ends(i)) i++
      return /[」”』]/.test(text[i] ?? '') ? i + 1 : i
    }
    let from = back(at, at - LONG)
    let to = on(at + length, at + LONG)
    if (to - from < 22 && text[to] && text[to] !== '\n') to = on(to, to + 50)
    if (to - from < 22 && from > 1 && text[from - 1] !== '\n') from = back(from - 1, from - 50)
    while (/[」”』，、；：\s]/.test(text[from]) && from < at) from++
    const cut = (part: string): string => part.replace(/\n/g, '')
    const lead = cut(text.slice(from, at))
    return { place: { chapter, at }, text: lead + cut(text.slice(at, to)), name: [lead.length, length] }
  }
}

/** The index of the first mention at a letter or after it. */
function firstFrom(mentions: Mention[], at: number): number {
  let [low, high] = [0, mentions.length]
  while (low < high) {
    const middle = (low + high) >> 1
    if (mentions[middle].at < at) low = middle + 1
    else high = middle
  }
  return low
}

/** 湘云 of 史湘云. */
function givenName(name: string): string {
  const rest = DOUBLE.some((double) => name.startsWith(double)) ? name.slice(2) : SURNAMES.includes(name[0]) ? name.slice(1) : ''
  return rest.length >= 2 ? rest : ''
}

/** How much of the start of a line is a heading; `whole`: the line doesn't go on. */
function headingLength(line: string, whole: boolean): number {
  if (whole && line.length <= 24 && !/[。，！？．；：、”」』…—]/.test(line)) return line.length
  return 0
}

/** The names a line says are one person's. */
function* linksIn(line: string): Generator<Link & { at: number }> {
  if (!line.includes('字')) return
  for (const m of line.matchAll(/姓([\u3400-\u9fff]{1,2})，?(?:單|单)?(?:名|諱|讳)([\u3400-\u9fff]{1,2})，?(?:表)?字([\u3400-\u9fff]{2})(?=[，。；、也者])/g)) yield { one: m[1] + m[2], other: m[3], at: m.index }
  for (const m of line.matchAll(/([\u3400-\u9fff]{2,3})，?(?:表)?字([\u3400-\u9fff]{2})(?=[，。；也者])/g)) yield { one: m[1], other: m[2], at: m.index }
}
