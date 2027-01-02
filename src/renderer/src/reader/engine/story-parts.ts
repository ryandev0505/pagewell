// Which parts of a book are its story. What stands before a novel often tells how it ends, and what
// a card tells of somebody never comes from there. So the question is another before the story has
// begun than after: there a part is of the story only if something says so, its place in the book's
// own numbering or a text that reads as the rest of the book does, and in doubt it is not; that
// costs a few places, and the other way round it would cost the end. Between chapters a part is of
// the story unless its title and its text both say that it isn't.

import { numberOf } from '../../lib/chapter-headings'
import type { SectionText } from '../people/types'
import type { PlainText } from './plain-text'
import { type Kind, kindOfTitle } from './story'

/** An entry of the contents, and the file it is in. */
export interface Listed {
  label: string
  target: string
  level: number
  spineIndex: number
}

/** An entry of the contents in its file: the letter it leads to, and the one its chapter starts at. */
export interface Entry {
  entry: Listed
  at: number
  starts: number
}

/** A line of a text that is no story itself: 人物表; 簡介：…; PS：…; 正文 */
interface Line {
  from: number
  to: number
  says: 'round' | 'note' | 'begins'
}

/** A file as it was read. */
export interface ReadFile {
  text: string
  /** headings, and what stands beside the story in the file (markApart) */
  apart: [from: number, to: number][]
  titles: PlainText['titles']
  lines: Line[]
  entries: Entry[]
  /** what it says itself that it is (epub:type): that it is story is no sign, as some books say it of all their files */
  said?: Kind
  /** whether it is in the book's reading order */
  linear: boolean
}

/** What stands under a title, or under several, one right after another. */
interface Part {
  file: number
  /** where its titles are, and where its text is */
  from: number
  text: number
  to: number
  titles: string[]
  /** how high a heading it has, or none (7); an entry of the contents is above them all */
  rank: number
  level: number
  /** the contents have it */
  listed: boolean
  /** its place in the book's numbering says that it is a chapter */
  numbered: boolean
  /** it counts something else: 第二卷, in a book whose chapters have numbers of their own */
  counts: boolean
  /** the numbers begin again with it: the first chapter of a part, or of another book in the same file */
  again: boolean
  said?: Kind
}

/** How a text reads: how long it is, how much of it is said by somebody, and how often, in a thousand other letters, there is an 我, and a word of who writes about books. */
interface Reading {
  letters: number
  speech: number
  me: number
  books: number
}

/** A longer line is no title. */
const TITLE = 40
/** What is read of a part, and of how many of them, to know how the book reads. */
const READ = 6000
const SAMPLE = 40
/** What has fewer letters says nothing of how it reads. */
const SHORT = 300
/** So far into its first chapter a blurb can begin. It ends where somebody speaks, if not further on than this; in a book where nobody does, after so many letters. */
const NEAR = 300
const FAR = 10_000
const LONGEST = 3000
/** A word to the readers at the end of a chapter is no longer. */
const NOTE = 1500

const SPEECH = /[「“『][^」”』]*[」”』]?|"[^"]*"?/g
/** What is said about a book, and seldom in one. */
const OF_BOOKS = /[本這这部][書书]|[書书][中裡里末名]|作者|[讀读]者|小[說说]|出版|[筆笔]下|主角|情[節节]|[結结]局|[創创寫写]作|作品|人物|[譯译][者本文]|[評评][審审論论選选]|《/g
/** A beginning that has no number. Its text may be short; that it is called so isn't enough. */
const PROLOGUE = /^(?:楔子|引子|序[章幕曲]|尾[聲声]|番外|prologue|epilogue)/i
/** 第三章, 零: a chapter, though no other has a number */
const CHAPTER = /第[\d〇○零一二三四五六七八九十百千兩两]+[章回]|^chapter\b|^(?:[〇○零]|0+)$/i
/** What a text without chapters was cut into as it was taken in (txt.ts). */
const PIECE = /^(?:第\d+部分|part\d+)$/

/** 簡介：…, 【主角】：…: what it is, and that on the same line */
const LABEL = /^[【[［〔(（]?([^「『“：:，。]{1,10})[】\]］〕)）]?[:：]./
/** PS：…, 作者有話說, 下章預告：…, 求月票 */
const TO_READERS = /^[【[［〔(（＊*]{0,3}(?:p\.?s[.．:：、，,]|作者有[話话]|作者的?[話话][:：]|[題题]外[話话]|[下本].{0,3}[預预]告|求(?:月票|推[薦荐]|[訂订][閱阅]|收藏|票))/i
/** 正文: the story begins */
const BEGINS = /^[【[［〔(（—\-=]{0,3}(?:正文|以下(?:是|為|为)?正文|正文[開开]始)[】\]］〕)）—\-=:：]{0,3}$/

/** What the headings and the lines of a file say of what comes after them. */
export function signsOf({ text, titles }: Pick<PlainText, 'text' | 'titles'>): Pick<ReadFile, 'titles' | 'lines'> {
  const lines: Line[] = []
  let next = 0
  for (let from = 0, to; from < text.length; from = to) {
    to = text.indexOf('\n', from) + 1 || text.length
    while (next < titles.length && titles[next][1] <= from) next++
    if (next < titles.length && titles[next][0] <= from) continue
    const words = text.slice(from, Math.min(to, from + TITLE + 1)).trimEnd()
    const label = LABEL.exec(words)?.[1]
    const isTitle = words.length <= TITLE && !/[。！？；，,「『“]/.test(words)
    if (BEGINS.test(words)) lines.push({ from, to, says: 'begins' })
    else if (TO_READERS.test(words)) lines.push({ from, to, says: 'note' })
    else if (label ? kindOfTitle(label) === 'other' : isTitle && kindOfTitle(words) === 'other') lines.push({ from, to, says: 'round' })
  }
  return { titles, lines }
}

/** A title's letters, without what sets its parts apart. */
const letters = (title: string): string => title.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()

/**
 * Where a chapter starts in its file when the contents only name the file: at the heading that has
 * its title, or its number, or at a line that is its title. (What stands before it is another thing:
 * a blurb, the end of the chapter before.)
 */
export function startsAt({ text, titles }: Pick<PlainText, 'text' | 'titles'>, label: string): number {
  const title = letters(label)
  if (!title) return 0
  const number = CHAPTER.exec(title)?.[0]
  for (const [from, to] of titles) {
    const words = letters(text.slice(from, to))
    if (words === title || (title.length > 1 && words.length > 1 && (words.startsWith(title) || title.startsWith(words))) || (number && CHAPTER.exec(words)?.[0] === number)) return from
  }
  if (title.length < 2) return 0
  for (let at = -1; (at = text.indexOf(label.replace(/\s+/g, ''), at + 1)) >= 0; ) if ((!at || text[at - 1] === '\n') && letters(text.slice(at, (text.indexOf('\n', at) + 1 || text.length + 1) - 1)) === title) return at
  return 0
}

/** The parts of a book in order. */
function partsOf(files: ReadFile[]): Part[] {
  return files.flatMap(({ text, titles, entries, said }, file) => {
    const marks = [
      ...entries.map(({ entry, starts }) => ({ from: starts, to: starts, words: entry.label, rank: 0, level: entry.level })),
      ...titles.map(([from, to, rank]) => ({ from, to, words: text.slice(from, Math.min(to, from + 200)).replace(/\n/g, ' '), rank, level: 0 }))
    ].sort((a, b) => a.from - b.from || a.to - b.to)
    const parts: Part[] = []
    const part = (from: number): Part => ({ file, from, text: from, to: text.length, titles: [], rank: 7, level: 0, listed: false, numbered: false, counts: false, again: false, said })
    if (!marks.length || marks[0].from > 0) parts.push(part(0))
    for (const { from, to, words, rank, level } of marks) {
      let last = parts[parts.length - 1]
      if (!last || last.text < from) {
        if (last) last.to = from
        parts.push((last = part(from)))
      }
      last.text = Math.max(last.text, to)
      if (!PIECE.test(letters(words))) last.titles.push(words.trim())
      last.rank = Math.min(last.rank, rank)
      if (rank) continue
      last.listed = true
      last.level = level
    }
    return parts
  })
}

/** The numbers in a title, each with what it counts: 卷二·第三章 → 卷 2, 卷二第…章 3. However they are written: 01風, （一）, Ⅲ. */
function numbersIn(title: string): { of: string; n: number }[] {
  const words = title.slice(0, 80).normalize('NFKC')
  return [...words.matchAll(/\d{1,5}|[〇○零一二三四五六七八九十百千兩两]{1,7}|^[IVXLC]{1,7}(?![a-z])|^[甲乙丙丁戊己庚辛壬癸]$/gi)].slice(0, 3).flatMap(({ 0: number, index }) => {
    const before = letters(words.slice(0, index))
    const after = words.slice(index + number.length, index + number.length + 1)
    const isDigits = /^\d/.test(number)
    // (一個雨夜 counts nothing)
    if (!isDigits && !/第$/.test(before) && /[\p{L}\p{N}]/u.test(after)) return []
    const roman = /^[ivxlc]/i.test(number)
    const stem = '甲乙丙丁戊己庚辛壬癸'.indexOf(number) + 1
    const n = isDigits ? Number(number) : roman ? romanOf(number.toUpperCase()) : stem || numberOf(number)
    return [{ of: before + (before.endsWith('第') ? after : '') + (roman ? 'I' : ''), n }]
  })
}

function romanOf(number: string): number {
  const worth = [...number].map((c) => ({ I: 1, V: 5, X: 10, L: 50, C: 100 })[c] ?? 0)
  return worth.reduce((sum, n, i) => sum + (n < (worth[i + 1] ?? 0) ? -n : n), 0)
}

/** Finds the book's own numbering, and the parts that are chapters by it: what the most titles in a row count with, and 第…章 in any case. */
function number(parts: Part[]): void {
  const runs = new Map<string, { last: number; parts: Set<Part> }>()
  for (const part of parts) {
    const counted = new Map<string, number>()
    let isList = false
    for (const title of part.titles) {
      for (const { of, n } of numbersIn(title)) {
        isList ||= (counted.get(of) ?? n) !== n
        counted.set(of, n)
      }
    }
    // (第一章 風, 第二章 雨, one under another: a list of them)
    if (isList) continue
    part.counts = counted.size > 0
    for (const [of, n] of counted) {
      const run = runs.get(of)
      if (!run) runs.set(of, { last: n, parts: new Set([part]) })
      else {
        if (n === run.last + 1 || n === run.last || n <= 1) run.parts.add(part)
        part.again ||= n <= 1 && run.last > n
        run.last = n
      }
    }
    part.numbered = part.titles.some((title) => CHAPTER.test(title.normalize('NFKC')))
  }
  const most = Math.max(...[...runs.values()].map(({ parts }) => parts.size))
  for (const run of runs.values()) if (run.parts.size === most && most > 1) for (const part of run.parts) part.numbered = true
}

const middle = (of: number[]): number => [...of].sort((a, b) => a - b)[of.length >> 1]

function read(text: string, letters = text.length): Reading {
  let speech = 0
  const rest = text.replace(SPEECH, (said) => {
    speech += said.length
    return ''
  })
  const often = (words: RegExp): number => (1000 * (rest.match(words)?.length ?? 0)) / Math.max(SHORT, rest.length)
  return { letters, speech: speech / Math.max(1, text.length), me: often(/我/g), books: often(OF_BOOKS) }
}

/** How a book reads: as the longer ones of its chapters do. */
function typical(chapters: Reading[]): Reading {
  const letters = middle(chapters.map((chapter) => chapter.letters))
  const long = chapters.filter((chapter) => chapter.letters >= letters)
  return { letters, speech: middle(long.map(({ speech }) => speech)), me: middle(long.map(({ me }) => me)), books: middle(long.map(({ books }) => books)) }
}

/** What of each file isn't of the story; `listed`: the contents, and `title`: the book's own, as it is shown. */
export function sortedOut(files: ReadFile[], listed: Listed[], title: string): SectionText[] {
  const parts = partsOf(files)
  number(parts)
  const name = letters(title.slice(0, 200))
  /** whether a title is only the book's: 風雪夜歸人（精校版）, and not 風雪夜歸人第一章 */
  const isName = (title: string): boolean => {
    const words = letters(title.slice(0, 200))
    return words === name || (words.length > 1 && name.length > 1 && (words.includes(name) || name.includes(words)) && !numbersIn(title).length)
  }
  const isNamed = (part: Part): boolean => part.titles.some((title) => !isName(title))
  const isRound = (part: Part): boolean => part.titles.some((title) => kindOfTitle(title) === 'other')
  const hasContents = listed.filter(({ label }) => !isName(label) && kindOfTitle(label) === 'story').length > 1
  const hasNames = parts.some((part) => isNamed(part) && !isRound(part))
  /** whether it stands where the chapters of the book do: in the contents, or under a heading, or in a file of its own */
  const hasPlace = (part: Part): boolean => (hasContents ? part.listed : !hasNames || isNamed(part))

  /** where a part ends with all that stands under lower headings in it */
  const endOf = (i: number): number => {
    const { file, rank } = parts[i]
    let to = parts[i].to
    for (let k = i + 1; parts[k]?.file === file && !parts[k].numbered && parts[k].rank > rank; k++) to = parts[k].to
    return to
  }
  const readingOf = (i: number): Reading => {
    const { file, text: from } = parts[i]
    const to = endOf(i)
    return read(files[file].text.slice(from, Math.min(to, from + READ)), to - from)
  }

  // (the pieces of a text that has no chapters are none)
  const isPiece = (part: Part): boolean => part.listed && !part.titles.length
  const long = [...parts.keys()].filter((i) => hasPlace(parts[i]) && !isRound(parts[i]) && (hasNames || !isPiece(parts[i])) && endOf(i) - parts[i].text >= SHORT)
  const counted = long.filter((i) => parts[i].numbered)
  const isNumbered = counted.length > 0 && counted.length * 2 >= long.length
  const chapters = isNumbered ? counted : long
  const many = Math.min(SAMPLE, chapters.length)
  const book = typical(Array.from({ length: many }, (_, k) => readingOf(chapters[Math.floor((k * chapters.length) / many)])))

  /** whether a line at its top says that a part is no story: 文案：… */
  const saysRound = ({ file, text, to }: Part): boolean => files[file].lines.some(({ from, says }) => says === 'round' && from >= text && from < Math.min(to, text + NEAR))
  /** whether a part reads as the book does */
  const reads = (i: number): boolean => {
    // (the blurb of a novel from the web is often a little scene, and has no title, or the book's)
    if (!isNamed(parts[i]) && (isNumbered || saysRound(parts[i]))) return false
    const { letters, speech, me, books } = readingOf(i)
    if (books > 3 + 2 * book.books || me > 8 + 3 * book.me) return false
    return parts[i].titles.some((title) => PROLOGUE.test(title)) ? speech > 0.1 * book.speech : letters >= Math.max(SHORT, book.letters / 4) && speech >= 0.4 * book.speech
  }
  /** whether a part is the page of a title, 第二卷 雲湧, with its chapters after it: that is before its story, as the book's own is */
  const isPage = (i: number): boolean => {
    const [part, next] = [parts[i], parts[i + 1]]
    return part.listed && !part.numbered && !!next?.listed && (next.level > part.level || next.again || (isNumbered && part.counts && next.numbered))
  }

  const out: [number, number][][] = files.map(() => [])
  let state: 'before' | 'story' | 'after' = 'before'
  let first: number | undefined
  for (const [i, part] of parts.entries()) {
    const round = isRound(part)
    let isStory: boolean
    if (!files[part.file].linear || (part.said === 'other' && !part.numbered)) isStory = false
    else if (isPage(i)) isStory = !round && reads(i)
    else if (state === 'before') {
      isStory = round ? part.numbered && reads(i) : part.numbered || (chapters.length > 1 ? reads(i) : chapters.length ? i === chapters[0] : hasPlace(part))
      if (isStory && (part.numbered || !isNumbered)) state = 'story'
    } else {
      isStory = round ? part.titles.some((title) => CHAPTER.test(title)) || reads(i) : state === 'story' || part.listed || part.numbered || reads(i)
      state = isStory ? 'story' : round ? 'after' : state
    }
    if (isStory) first ??= i
    else out[part.file].push([part.from, part.to])
  }

  const ends: number[][] = files.map(() => [])
  for (const { file, to } of parts) ends[file].push(to)
  const letterCount = files.reduce((sum, { text }) => sum + text.length, 0)
  return files.map(({ text, apart, lines, entries }, file) => {
    const start = first !== undefined && parts[first].file === file ? parts[first] : undefined
    const cuts = out[file]
    /** where the last of these ends: what is in it is looked at no more */
    let done = 0
    let here = 0
    // (a text without chapters may begin with its blurb, and nothing says so; and as somebody may speak in it, a tenth of the book goes in any case)
    if (start && (chapters.length < 2 || !start.titles.length) && !start.numbered) cuts.push([start.text, untilSpeech(text, start.text, start.to, lines, chapters.length < 2 ? Math.min(LONGEST, letterCount / 10) : 0)])
    for (const { from, to, says } of lines) {
      if (from < done) continue
      done = to
      // (at the start of the story it may be the blurb; further on it is a line in somebody's chapter)
      if (says !== 'begins' && start && from >= start.text && from - start.text < NEAR) done = untilSpeech(text, to, start.to, lines)
      else if (says !== 'begins') {
        while (ends[file][here] <= from) here++
        const end = ends[file][here]
        // (the last words of a chapter, and nobody speaks in them: what is said to the readers, or the blurb of the next part)
        if (end - to <= NOTE && !/[「“『"]/.test(text.slice(to, end))) done = end
        else if (says === 'round') done = endOfList(text, to)
      }
      cuts.push([from, done])
    }
    const left = joined(cuts)
    const isOut = !text || (left.length === 1 && left[0][0] === 0 && left[0][1] >= text.length)
    const titles = entries.flatMap(({ entry, starts }): [number, number][] => {
      const title = entry.label.replace(/\s+/g, '')
      return title && text.startsWith(title, starts) ? [[starts, starts + title.length]] : []
    })
    return { text, kind: isOut ? 'other' : 'story', headings: joined(isOut ? apart : [...apart, ...titles, ...left]) }
  })
}

/** Where a blurb at the start of the story ends: somebody speaks, after the `least` it may have, or 正文 is said. */
function untilSpeech(text: string, from: number, end: number, lines: Line[], least = 0): number {
  const begins = lines.find((line) => line.says === 'begins' && line.from >= from)?.from ?? Infinity
  const said = text.slice(from, from + FAR).search(/[「“『"]/)
  const line = said < 0 ? from + LONGEST : text.lastIndexOf('\n', from + Math.max(said, least)) + 1
  return Math.max(from, Math.min(end, begins, line))
}

/** Where a list under a line ends: who or what, and what of it, a line each. */
function endOfList(text: string, from: number): number {
  for (let to = from; ; from = to) {
    to = text.indexOf('\n', from) + 1
    if (!to || !/^[^，。「『“”]{1,12}(?:[：:—]|$)(?!.{0,2}[「『“])/.test(text.slice(from, to - 1))) return from
  }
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
