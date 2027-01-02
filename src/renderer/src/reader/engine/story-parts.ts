// Where in a book's files its story is. What is told of a person never comes from a blurb or a list
// of characters: these tell the end, on a page before the reader's. So what may be one is left out:
// that costs somebody's first mention, and the other way round it would cost the story.

import type { SectionText } from '../people/types'
import type { PlainText } from './plain-text'
import { isCounted, type Kind, kindOfTitle, namesChapter, namesContents, namesOpening } from './story'

/** An entry of the contents, and the file it is in. */
export interface Listed {
  label: string
  target: string
  level: number
  spineIndex: number
}

/** A line of a file that says what comes after it. */
interface Sign {
  from: number
  to: number
  /** a chapter's title; a title of what is no story; any other heading; 正文; a word to the readers; what it is, and that on the same line */
  says: 'chapter' | 'round' | 'heading' | 'begins' | 'note' | 'label'
  /** how high a heading it is; 0 for a line of text */
  rank: number
  /** a story can begin with it */
  opening?: boolean
  /** there is a chapter under it: it isn't a line of the contents */
  begins?: boolean
}

/** An entry of the contents in its file: the letter it leads to, and the one its chapter starts at. */
export interface Entry {
  entry: Listed
  at: number
  starts: number
}

/** A file as it was read. */
export interface ReadFile {
  text: string
  /** headings, and what stands beside the story in the file (markApart) */
  apart: [from: number, to: number][]
  signs: Sign[]
  /** where a blank stretch says that something ends */
  gaps: number[]
  entries: Entry[]
  /** what it says itself that it is (epub:type) */
  said?: Kind
  /** whether it is in the book's reading order */
  linear: boolean
}

/** A longer line is no title. */
const TITLE = 40
/** A chapter has more letters than this under its title: less, and it is a line of the contents. */
const LEAST = 50
/** So far into a chapter a blurb can begin. */
const NEAR = 300
/** A blurb ends at the last blank stretch in so many letters, or at the next one; without any, after so many. */
const BLANK_IN = 2000
const LONGEST = 5000
/** A word to the readers at the end of a chapter is no longer. */
const NOTE = 1500

/** What is hardly a title where it isn't set as one: a line of talk, a sign on a door. */
const HARDLY = /^(?:序|跋|人物|角色|主角|配角|.{0,2}[設设]定|.{0,6}推[薦荐]|.{0,6}(?:好|佳)[評评]|.{0,6}介[紹绍]|.{0,4}[聲声]明|封[面底]|[書书]名|索引|[題题][記记詞词]|[結结]束?[語语]|感言|[後后][記记]|[謝谢][辭辞詞词]|致[謝谢]|.{0,4}[家族宗系][譜谱])$/
/** 內容簡介：…, 主角：…, 【人物介紹】…: what it is, and that on the same line */
const LABEL = new RegExp(
  '^[【[［〔(（]?(?:.{0,4}(?:[簡简]介|提要|梗概|概要|大[綱纲])|[內内]容[標标][籤签]|文案|(?:主要|登[場场]|出[場场])?(?:人物|角色)(?:介[紹绍]|[設设]定|表|[關关][係系])?|主角|配角|(?:搜[尋索])?[關关][鍵键]字|立意|前情(?:提要|回[顧顾]))[】\\]］〕)）]?[:：].'
)
/** PS：…, 作者有話說, 求月票: a word to the readers */
const TO_READERS =
  /^[【[［〔(（＊*]{0,3}(?:[pｐ]\.?[sｓ][.．:：、，,一-鿿]|作者有[話话](?:要)?[說说]|作者的?[話话][:：].|[題题]外[話话]|(?:本章|今[日天]|最[後后])?[，,]?(?:跪|再|繼續|继续)?求(?:月票|推[薦荐]票?|[訂订][閱阅]|收藏|打[賞赏]|票))/i
/** 正文: the story begins */
const BEGINS = /^[【[［〔(（—\-=]{0,3}(?:正文|以下(?:是|為|为)?正文|正文[開开]始)[】\]］〕)）—\-=:：]{0,3}$/

const isTitle = (words: string): boolean => words.length <= TITLE && !/[。！？；，,「『“]/.test(words.replace(/[:：]$/, ''))

/** A title's letters, without what sets its parts apart. */
const letters = (title: string): string => title.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()

/** The number a title has: 第三章 of 第三章 雨夜 */
const numbered = (title: string): string | undefined => /^(?:正文)?(第[^第]{1,7}?[章回節节卷集部篇幕話话])/.exec(letters(title))?.[1]

/** What the lines of a file say of what comes after them, and its blank stretches, where they say anything. */
export function signsOf({ text, titles, gaps }: PlainText): Pick<ReadFile, 'signs' | 'gaps'> {
  const signs: Sign[] = titles.map(([from, to, rank]): Sign => {
    const words = text.slice(from, Math.min(to, from + 200)).trimEnd().replace(/\n/g, ' ')
    const says = namesChapter(words) ? 'chapter' : BEGINS.test(words) ? 'begins' : kindOfTitle(words) === 'other' ? 'round' : 'heading'
    return { from, to, says, rank, opening: says === 'begins' || namesOpening(words) }
  })
  let next = 0
  let lines = 0
  for (let from = 0, to; from < text.length; from = to) {
    to = text.indexOf('\n', from) + 1 || text.length
    lines++
    while (next < titles.length && titles[next][1] <= from) next++
    if (next < titles.length && titles[next][0] <= from) continue
    const words = text.slice(from, Math.min(to, from + TITLE + 1)).trimEnd()
    const line = (says: Sign['says'], opening?: boolean): unknown => signs.push({ from, to, says, rank: 0, opening })
    if (BEGINS.test(words)) line('begins', true)
    else if (isTitle(words) && namesChapter(words)) line('chapter', namesOpening(words))
    else if (LABEL.test(words)) line('label')
    else if (TO_READERS.test(words)) line('note')
    else if (isTitle(words) && kindOfTitle(words) === 'other' && (!HARDLY.test(words) || /[:：]$|^[【[［〔]/.test(words))) line('round')
  }
  signs.sort((a, b) => a.from - b.from)
  const chapters = signs.filter(({ says }) => says === 'chapter' || says === 'begins')
  /** the numbers of the titles one right after another, by what they count */
  let run = new Map<string, string>()
  let list = false
  for (const [i, sign] of chapters.entries()) {
    const number = numbered(text.slice(sign.from, sign.to)) ?? String(i)
    const unit = number.slice(-1)
    // (第一卷, 第一章, and 第一章 said again, are no list; 第一章, 第二章 are, to its last)
    list ||= run.has(unit) && run.get(unit) !== number
    run.set(unit, number)
    const last = !chapters[i + 1] || chapters[i + 1].from - sign.to >= LEAST
    sign.begins = last && !list
    if (!last) continue
    run = new Map()
    list = false
  }
  // (a book with a blank between all of its paragraphs says nothing with one)
  return { signs, gaps: gaps.length * 3 > lines && gaps.length > 3 ? [] : gaps }
}

/**
 * Where a chapter starts in its file when the contents only name the file: at the heading that has
 * its title, or its number, or at a line that is its title. (What stands before it is another thing:
 * a blurb, the end of the chapter before.)
 */
export function startsAt({ text, titles }: Pick<PlainText, 'text' | 'titles'>, label: string): number {
  const title = letters(label)
  if (!title) return 0
  const number = numbered(label)
  for (const [from, to] of titles) {
    const words = letters(text.slice(from, to))
    if (words === title || (title.length > 1 && words.length > 1 && (words.startsWith(title) || title.startsWith(words))) || (number && numbered(text.slice(from, to)) === number)) return from
  }
  if (title.length < 2) return 0
  for (let at = -1; (at = text.indexOf(label.replace(/\s+/g, ''), at + 1)) >= 0; ) if ((!at || text[at - 1] === '\n') && letters(text.slice(at, (text.indexOf('\n', at) + 1 || text.length + 1) - 1)) === title) return at
  return 0
}

/** Which entries of the contents aren't of the story: by their titles, and with those all that is under them. */
function othersOf(listed: Listed[]): boolean[] {
  const above: { level: number; other: boolean }[] = []
  return listed.map(({ label, level }) => {
    while (above.length && above[above.length - 1].level >= level) above.pop()
    const own = kindOfTitle(label) === 'other'
    const other = own || (!!above[above.length - 1]?.other && !namesChapter(label))
    // (some contents have themselves above all of the chapters)
    above.push({ level, other: other && !namesContents(label) })
    return other
  })
}

/** Where in the book: a file and a letter in it. */
type Spot = [file: number, at: number]
const isBefore = (a: Spot, b: Spot): boolean => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])

/**
 * Where the first chapter starts: at the first that the contents number (or call a prologue), or at
 * such a title in a file. None where that isn't in the first half of the book, or has stories before
 * it: one of a collection has chapters, and the others have none.
 */
function firstChapter(files: ReadFile[], listed: Listed[], indexOf: Map<Listed, number>, others: boolean[], bookTitle: string): Spot | undefined {
  const counted = listed.filter(({ label }, i) => !others[i] && isCounted(label)).length >= 3
  const opens = (i: number): boolean => !others[i] && (namesOpening(listed[i].label) || (counted && isCounted(listed[i].label)))
  const inOrder = files.flatMap(({ entries }, file) => entries.map(({ entry, starts }): { i: number; spot: Spot; next?: Spot } => ({ i: indexOf.get(entry)!, spot: [file, starts] })))
  for (const [k, place] of inOrder.entries()) place.next = inOrder[k + 1]?.spot
  const first = inOrder.find(({ i }) => opens(i))?.spot
  // (chapters that have names and no numbers are the contents' to tell of)
  const stories = inOrder.filter(({ i }) => !others[i] && !opens(i) && letters(listed[i].label) !== letters(bookTitle))
  const upTo: Spot = first ?? (stories.length > 1 ? stories[0].spot : [files.length, 0])
  const isOther = (entry: Entry | undefined): boolean => !!entry && others[indexOf.get(entry.entry)!]
  let found: Spot | undefined = first
  search: for (const [file, { signs, entries, linear }] of files.entries()) {
    let under = -1
    for (const { from, opening, begins } of signs) {
      if (!isBefore([file, from], upTo)) break search
      while (entries[under + 1]?.starts <= from) under++
      // (under a title that is none of the story's: what a guide to the book calls its first chapter)
      if (!opening || !begins || !linear || isOther(entries[under])) continue
      found = [file, from]
      break search
    }
  }
  if (!found) return undefined
  const starts: number[] = []
  let total = 0
  for (const { text, linear } of files) {
    starts.push(total)
    if (linear) total += text.length
  }
  const letter = ([file, at]: Spot): number => starts[file] + at
  const at = letter(found)
  // (several stories with names, and more than a preface has in them)
  const before = stories.filter(({ spot }) => letter(spot) < at)
  const named = before.reduce((sum, { spot, next }) => sum + Math.min(next ? letter(next) : at, at) - letter(spot), 0)
  return at > total / 2 || (before.length > 2 && named > total / 8) ? undefined : found
}

/** The first of some places in order that is after another. */
function after(places: number[], at: number): number {
  let low = 0
  let high = places.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (places[middle] > at) high = middle
    else low = middle + 1
  }
  return low
}

/** Where what a line calls no story ends, when no heading says so. */
function endOfBlurb(gaps: number[], from: number): number {
  const next = after(gaps, from)
  const last = after(gaps, from + BLANK_IN) - 1
  return Math.min(gaps[Math.max(next, last)] ?? Infinity, from + LONGEST)
}

/** What of each file isn't of the story, and what the contents call its parts. */
export function sortedOut(files: ReadFile[], listed: Listed[], bookTitle: string): SectionText[] {
  const others = othersOf(listed)
  const indexOf = new Map(listed.map((entry, i) => [entry, i]))
  const first = firstChapter(files, listed, indexOf, others, bookTitle)
  const length = files.reduce((sum, { text }) => sum + text.length, 0)
  const stories = listed.filter((_, i) => !others[i])

  /** what an entry's part is before anything in it is looked at; `before`: no story until a chapter begins */
  const kindOfPart = (entry: Listed, said: Kind | undefined, size: number): Kind | 'before' => {
    const i = indexOf.get(entry)!
    const { label, level } = entry
    if (others[i] || (said === 'other' && !namesChapter(label))) return 'other'
    if (namesChapter(label)) return 'story'
    // (the page of a part's title, its chapters under it)
    const next = listed[i + 1]
    if (next && next.level > level && !others[i + 1] && namesOpening(next.label)) return 'before'
    // (the title page, which some contents list by the book's name)
    if (entry === stories[0] && stories.length > 1 && letters(label) === letters(bookTitle) && size <= length / 10) return 'before'
    return 'story'
  }

  /** what a file without an entry is: what stands before the first, where they list a story, is a cover, a blurb, a page of rights */
  let on: Kind | 'before' = listed.length > 1 && stories.length ? 'before' : 'story'
  /** whether the story has been told for a while: no blurb of the book's comes any more, but a character's may (【簡介：…】) */
  let told = false
  return files.map((file, index) => {
    const { text, signs, entries, said, linear } = file
    const headings = signs.filter(({ rank }) => rank).map(({ from }) => from)
    const out: [number, number][] = []
    /** where each part starts, and what it is */
    const parts: { at: number; kind: Kind | 'before' }[] = entries.map(({ entry, starts }, i) => ({ at: starts, kind: kindOfPart(entry, said, (entries[i + 1]?.starts ?? text.length) - starts) }))
    // (notes at the end of a book, out of its reading order, are no chapter, and say nothing of what comes after them)
    if (!parts.length || parts[0].at > 0) parts.unshift({ at: 0, kind: !linear || (said === 'other' && !entries.length) ? 'other' : said === 'story' && !entries.length ? 'story' : on })
    let kind = parts[0].kind
    let k = 0
    for (const [i, { at, kind: own }] of parts.entries()) {
      const end = parts[i + 1]?.at ?? text.length
      while (signs[k]?.from < at) k++
      kind = own
      if (own === 'other') {
        out.push([at, end])
        continue
      }
      /** since where it is no story, and until where, or until a heading how high */
      let since: number | undefined
      let until = Infinity
      let rank = 0
      /** where the story, or the chapter, began */
      let began = at
      const story = (from: number): void => {
        if (since !== undefined) out.push([since, from])
        since = undefined
        until = Infinity
      }
      if (kind === 'before' || (first && isBefore([index, at], first))) {
        kind = 'before'
        since = at
      }
      for (; signs[k]?.from < end; k++) {
        const sign = signs[k]
        if (kind === 'story' && sign.from >= until) story(until)
        const { says, from, to } = sign
        told ||= kind === 'story' && since === undefined && from - began > BLANK_IN
        if (sign.begins && !(first && isBefore([index, from], first))) {
          story(from)
          kind = 'story'
          began = to
        } else if (kind === 'before') continue
        else if (since !== undefined && until === Infinity) {
          // (under a heading of its own: to the next as high)
          if (says === 'heading' && sign.rank <= rank) story(from)
          else if (says === 'round' && sign.rank) rank = Math.min(rank, sign.rank)
        } else if (says === 'round' || (says === 'label' && !told && from - began < NEAR)) {
          since ??= from
          if (sign.rank) {
            until = Infinity
            rank = sign.rank
          } else until = endOfBlurb(file.gaps, to)
        } else if (says === 'heading') story(from)
        else if ((says === 'note' || says === 'label') && since === undefined) {
          const rest = Math.min(headings[after(headings, from)] ?? end, end)
          out.push([from, says === 'note' && from - began >= NEAR && rest - to <= NOTE ? rest : to])
        }
      }
      told ||= kind === 'story' && since === undefined && end - began > BLANK_IN
      if (since !== undefined) {
        out.push([since, Math.min(until, end)])
        // (what begins a file as a list of people goes on in the next, until a chapter begins)
        if (kind === 'story' && until === Infinity && since === 0 && !entries.length) kind = 'before'
      }
    }
    if (linear) on = kind === 'story' ? 'story' : 'before'
    const left = joined(out)
    const whole = left.length === 1 && left[0][0] === 0 && left[0][1] >= text.length
    const titles = entries.flatMap(({ entry, starts }): [number, number][] => {
      const title = entry.label.replace(/\s+/g, '')
      return title && text.startsWith(title, starts) ? [[starts, starts + title.length]] : []
    })
    return { text, kind: whole || !text ? 'other' : 'story', headings: whole ? joined(file.apart) : joined([...file.apart, ...titles, ...left]) }
  })
}

/** Parts of a text in order, those that touch or overlap as one. */
function joined(parts: [number, number][]): [number, number][] {
  const out: [number, number][] = []
  for (const [from, to] of [...parts].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1]
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else if (to > from) out.push([from, to])
  }
  return out
}
