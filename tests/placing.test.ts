import { DOMParser } from '@xmldom/xmldom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { placeMarks, type PlacingBook } from '../src/renderer/src/reader/engine/placing'
import { type ChapterText, chapterText, chapterTextWithGlosses, fold, pageQuoteAt, quoteAt } from '../src/renderer/src/reader/engine/quotes'
import type { Placed, PlaceRequest } from '../src/renderer/src/reader/engine/types'

afterEach(() => vi.restoreAllMocks())

/** A chapter's body, parsed as a chapter is. */
function bodyOf(xhtml: string): Node {
  const doc = new DOMParser().parseFromString(`<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>${xhtml}</body></html>`, 'application/xhtml+xml')
  return doc.getElementsByTagName('body')[0] as unknown as Node
}

/** The node and the offset in it of a place in a chapter's text. */
function pointAt({ nodes, starts }: ChapterText, offset: number, ending = false): [Node, number] {
  let i = nodes.length - 1
  while (i > 0 && (starts[i] > offset || (ending && starts[i] === offset))) i--
  return [nodes[i], offset - starts[i]]
}

/** A book to look in. Its CFIs are offsets into a chapter's text with its glosses: epubcfi(/6/N!/from:to). */
class Book implements PlacingBook {
  bodies: (Node | Error)[]
  shown: number[] = []
  isClosed = false
  /** the chapters read, one after another */
  reads: number[] = []
  onRead?: (index: number) => void
  constructor(chapters: (string | Error)[]) {
    this.bodies = chapters.map((c) => (typeof c === 'string' ? bodyOf(c) : c))
  }
  get count(): number {
    return this.bodies.length
  }
  inView = (): number[] => this.shown
  read = async (index: number): Promise<Node> => {
    this.reads.push(index)
    this.onRead?.(index)
    const body = this.bodies[index]
    if (body instanceof Error) throw body
    return body
  }
  sectionOf = (cfi: string): number => Number(/^epubcfi\(\/6\/(\d+)!/.exec(cfi)![1]) / 2 - 1
  sectionAt = (progress: number): number => Math.min(this.count - 1, Math.floor(progress * this.count))
  pointsOf = (cfi: string, body: Node): ReturnType<PlacingBook['pointsOf']> => {
    const [, from, to] = /!\/(\d+):(\d+)\)$/.exec(cfi)!.map(Number)
    const text = chapterTextWithGlosses(body)
    if (from >= text.text.length) return null
    const [startContainer, startOffset] = pointAt(text, from)
    const [endContainer, endOffset] = pointAt(text, Math.min(to, text.text.length), true)
    return { startContainer, startOffset, endContainer, endOffset }
  }
  cfiAt = (index: number, chapter: ChapterText, start: number, end = start): string => {
    const text = chapterTextWithGlosses(this.bodies[index] as Node)
    const offset = ([node, at]: [Node, number]): number => text.starts[text.index.get(node)!] + at
    return this.cfi(index, offset(pointAt(chapter, start)), offset(pointAt(chapter, end, end !== start)))
  }
  describe = (index: number): { chapter?: string; progress?: number } => ({ chapter: `Chapter ${index + 1}`, progress: index / this.count })
  closed = (): boolean => this.isClosed

  cfi(index: number, from: number, to: number): string {
    return `epubcfi(/6/${2 * index + 2}!/${from}:${to})`
  }
  /** The CFI of some words of a chapter (the n-th time they are in it). */
  at(index: number, words: string, nth = 0): string {
    const { text } = chapterTextWithGlosses(this.bodies[index] as Node)
    let from = text.indexOf(words)
    for (let n = 0; n < nth; n++) from = text.indexOf(words, from + 1)
    if (from < 0) throw new Error(`no such words: ${words}`)
    return this.cfi(index, from, from + words.length)
  }
  /** The words a CFI holds, without glosses. */
  words(cfi: string): string {
    const points = this.pointsOf(cfi, this.bodies[this.sectionOf(cfi)] as Node)!
    const { text, starts, index } = chapterText(this.bodies[this.sectionOf(cfi)] as Node)
    return text.slice(starts[index.get(points.startContainer)!] + points.startOffset, starts[index.get(points.endContainer)!] + points.endOffset)
  }
  /** A highlight with its quote, made in this copy, as another copy gets it. */
  quoted(id: string, index: number, words: string, nth = 0): PlaceRequest {
    const chapter = chapterText(this.bodies[index] as Node)
    let from = chapter.text.indexOf(words)
    for (let n = 0; n < nth; n++) from = chapter.text.indexOf(words, from + 1)
    if (from < 0) throw new Error(`no such words: ${words}`)
    return { id, cfi: this.cfiAt(index, chapter, from, from + words.length), text: words, quote: quoteAt(chapter, from, from + words.length), progress: index / this.count }
  }
}

/** What is told of the marks, all in one. */
async function place(book: Book, requests: PlaceRequest[]): Promise<Record<string, Placed>> {
  const all: Record<string, Placed> = {}
  await placeMarks(book, requests, (placed) => {
    for (const [id, where] of placed) {
      expect(all[id], `${id} told once`).toBeUndefined()
      all[id] = where
    }
  })
  return all
}

const WORDS = 'river lantern silver garden window morning letter captain orchard thunder market shadow winter bridge harbour candle feather mountain journey whisper'.split(' ')
/** Prose no two sentences of which are alike: `n` sentences from the `seed`-th on. */
function prose(seed: number, n = 12): string {
  let s = seed * 7919 + 13
  const next = (): number => (s = (s * 48271) % 2147483647)
  return Array.from({ length: n }, (_, i) => `<p>${Array.from({ length: 11 }, () => WORDS[next() % WORDS.length]).join(' ')} ${seed}x${i}.</p>`).join('\n')
}

describe('a highlight made before quotes were kept', () => {
  it('is looked for when quite other words are at its CFI, and found only where they are once', async () => {
    const words = 'the pear trees behind the church'
    const book = new Book([prose(1), prose(2), `<p>Who had planted ${words}, nobody knew.</p>${prose(3)}`, `<p>Nobody. Nobody.</p>${prose(4)}`])
    const elsewhere = book.at(0, 'x3.')
    const placed = await place(book, [
      { id: 'once', cfi: book.cfi(0, 40, 70), text: words },
      { id: 'nowhere', cfi: book.cfi(0, 40, 70), text: 'words of no chapter in this book' },
      { id: 'short', cfi: elsewhere, text: 'planted' },
      { id: 'out', cfi: book.cfi(0, 99990, 99999), text: 'neither here nor anywhere' }
    ])
    expect(placed.once).toMatchObject({ state: 'moved', chapter: 'Chapter 3', quote: { exact: words, prefix: 'Who had planted ' } })
    expect(book.words((placed.once as { cfi: string }).cfi)).toBe(words)
    for (const id of ['nowhere', 'short', 'out']) expect(placed[id], id).toEqual({ state: 'lost' })
  })

  it('is found where it was in the book, of two places alike far apart: a title in the contents, and over its chapter', async () => {
    const titles = ['CHAPTER VI. Pig and Pepper', 'CHAPTER VII. A Mad Tea-Party', 'CHAPTER VIII. The Queen’s Croquet-Ground', 'CHAPTER IX. The Mock Turtle’s Story']
    // as TXT was converted once: each line of the contents a chapter
    const a = new Book([...titles.map((t) => `<h2>${t}</h2>`), ...titles.map((t, i) => `<h2>${t}</h2>${prose(i + 1, 90)}`)])
    // and as it is now: the contents one chapter
    const b = new Book([`<h1>Contents</h1>${titles.map((t) => `<p>${t}</p>`).join('')}`, ...titles.map((t, i) => `<h2>${t}</h2>${prose(i + 1, 90)}`)])
    const old = (id: string, index: number, progress?: number): PlaceRequest => ({ id, cfi: a.at(index, titles[2]), text: titles[2], progress })
    // (its old CFI is on the title of another chapter now: partly alike)
    const stale = { ...old('contents', 2, 0.034), cfi: b.cfi(2, 0, titles[1].length) }
    const placed = await place(b, [stale, old('chapter', 6, 0.5), old('between', 2, 0.2), old('unknown', 2)])
    expect(placed.contents).toMatchObject({ state: 'moved', cfi: b.at(0, titles[2]) })
    expect(placed.chapter).toMatchObject({ state: 'moved', cfi: b.at(3, titles[2]) })
    // about neither of them, or not known to be: not told apart
    expect(placed.between).toEqual({ state: 'lost' })
    expect(placed.unknown).toEqual({ state: 'lost' })
    // the same of one with its quote, whose chapter had nothing else in it
    expect(await place(b, [{ ...a.quoted('quoted', 2, titles[2]), progress: 0.002 }])).toMatchObject({ quoted: { state: 'moved', cfi: b.at(0, titles[2]) } })
  })

  it('made a moment ago, keeps its place whatever is there', async () => {
    const book = new Book([prose(1)])
    const placed = await place(book, [
      { id: 'other', cfi: book.cfi(0, 40, 70), text: 'nothing like the words there', made: true },
      { id: 'nothing', cfi: book.cfi(0, 99990, 99999), text: 'nothing there at all', made: true }
    ])
    expect(placed).toEqual({ other: { state: 'kept' }, nothing: { state: 'kept' } })
  })
})

describe('a highlight with its quote, in another copy', () => {
  it('is found in the whole book when its chapter isn’t near: a word or two, by the text beside them', async () => {
    const chapters = Array.from({ length: 30 }, (_, i) => prose(i + 1, 4))
    const own = '<p>Take them, man, I have no need for them; for I now neither shave, sup, nor pray.</p>'
    const a = new Book([`${own}${prose(99)}`, ...chapters])
    const mark = a.quoted('h', 0, 'for I now')
    const word = a.quoted('word', 0, 'sup')
    // in the other copy it is at the end, and the text after it is new
    const b = new Book([...chapters, prose(98), `<p>He said.</p>${own.replace('nor pray', 'nor sleep a whole night through')}`])
    const placed = await place(b, [mark, word])
    expect(placed.h).toMatchObject({ state: 'moved', cfi: b.at(31, 'for I now') })
    expect(placed.word).toMatchObject({ state: 'moved', cfi: b.at(31, 'sup') })
    // there twice: neither
    const twice = new Book([...chapters, prose(98), own, prose(97), own])
    expect(await place(twice, [mark, word])).toEqual({ h: { state: 'lost' }, word: { state: 'lost' } })
  })

  it('is told of first where it is in the chapter on the screen, though the book has hundreds', async () => {
    const chapters = Array.from({ length: 300 }, (_, i) => prose(i + 1, 4))
    const a = new Book(chapters)
    const requests = Array.from({ length: 900 }, (_, i) => a.quoted(`h${i}`, i % 300, chapterText(a.bodies[i % 300] as Node).text.slice(20 + (i % 7), 60)))
    // the same chapters, one later: a title page was put in before them
    const b = new Book(['<p>A title page.</p>', ...chapters])
    b.shown = [201]
    const told: { ids: string[]; reads: number }[] = []
    await placeMarks(b, requests, (placed) => {
      told.push({ ids: [...placed.keys()], reads: b.reads.length })
      for (const where of placed.values()) expect(where.state).toBe('moved')
    })
    // (chapter 201 is what was chapter 200)
    expect(told[0].ids.sort()).toEqual(['h200', 'h500', 'h800'])
    expect(told[0].reads).toBeLessThan(15)
    expect(told.flatMap((t) => t.ids)).toHaveLength(900)
  })

  it('goes first, too, when its chapter comes on the screen while the others are looked for', async () => {
    const chapters = Array.from({ length: 300 }, (_, i) => prose(i + 1, 4))
    const book = new Book(chapters)
    book.shown = [0]
    const requests = chapters.map((_, i) => ({ ...book.quoted(`h${i}`, i, chapterText(book.bodies[i] as Node).text.slice(20, 60)) }))
    // the reader goes to chapter 250 while chapter 20 is read
    book.onRead = (index) => {
      if (index === 20) book.shown = [250]
    }
    const order: string[] = []
    await placeMarks(book, requests, (placed) => order.push(...placed.keys()))
    expect(order[0]).toBe('h0')
    expect(order.indexOf('h250')).toBeLessThan(30)
    expect(order).toHaveLength(300)
  })

  it('is not lost for a chapter that can not be read, nor found for want of it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const words = 'the pear trees behind the church'
    const chapters = [prose(1), prose(2), `<p>Who planted ${words}?</p>`, prose(4), prose(5), prose(6), prose(7), prose(8), prose(9)]
    const a = new Book(chapters)
    const [inIt, beside] = [a.quoted('in it', 2, words), a.quoted('beside', 1, chapterText(a.bodies[1] as Node).text.slice(30, 60))]
    const broken = (k: number): Book => new Book(chapters.map((c, i) => (i === k ? new Error('not a chapter') : c)))
    expect(await place(broken(2), [inIt, beside])).toEqual({ 'in it': { state: 'unread' }, beside: { state: 'same' } })
    // (looked for, not found: it may be in the one that wasn't read)
    const gone = { ...inIt, cfi: 'epubcfi(/6/18!/10:20)', progress: 0.95 }
    expect(await place(broken(2), [gone])).toEqual({ 'in it': { state: 'unread' } })
    // (nor a word or two, which the whole book isn't searched for)
    const short = a.quoted('short', 2, 'pear')
    expect(await place(broken(2), [{ ...short, cfi: a.cfi(1, 40, 44) }])).toEqual({ short: { state: 'unread' } })
    // once in the chapters that could be read is not once in the book
    const old: PlaceRequest = { id: 'old', cfi: a.cfi(0, 40, 70), text: words }
    expect(await place(a, [old])).toMatchObject({ old: { state: 'moved' } })
    expect(await place(broken(7), [old])).toEqual({ old: { state: 'unread' } })
  })

  it('goes wrong alone', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const book = new Book([prose(1), prose(2)])
    const some = (i: number): string => chapterText(book.bodies[i] as Node).text.slice(30, 60)
    const pointsOf = book.pointsOf
    book.pointsOf = (cfi, body) => {
      if (cfi.includes('/bad')) throw new Error('no such place')
      return pointsOf(cfi, body)
    }
    const placed = await place(book, [{ ...book.quoted('bad', 0, some(0)), cfi: 'epubcfi(/6/2!/bad)' }, book.quoted('good', 1, some(1))])
    expect(placed).toEqual({ bad: { state: 'unread' }, good: { state: 'same' } })
  })

  it('is told of no more once the book is closed', async () => {
    const chapters = Array.from({ length: 40 }, (_, i) => prose(i + 1, 4))
    const book = new Book(chapters)
    const requests = chapters.map((_, i) => book.quoted(`h${i}`, i, chapterText(book.bodies[i] as Node).text.slice(20, 60)))
    book.onRead = (index) => {
      if (index === 10) book.isClosed = true
    }
    const onPlaced = vi.fn()
    await placeMarks(book, requests, onPlaced)
    expect(onPlaced).not.toHaveBeenCalled()
    expect(book.reads.length).toBeLessThan(15)
  })
})

describe('a bookmark', () => {
  const start = 'The harbour was still when she came down to it.'
  const chapters = [prose(1), `<p>${start}</p><p>Nobody was about, and the boats lay asleep.</p>${prose(2)}`, prose(3)]
  const a = new Book(chapters)
  const chapter = chapterText(a.bodies[1] as Node)
  const from = chapter.text.indexOf('The harbour')
  const excerpt = `${start} Nobody was about, and the boats lay asleep.`
  const cfi = a.cfi(1, from, from)

  it('made before quotes were kept has the words its page starts with taken', async () => {
    expect(await place(a, [{ id: 'b', cfi, text: excerpt, page: true }])).toEqual({ b: { state: 'same', quote: pageQuoteAt(chapter, from) } })
  })

  it('is found in another copy, or lost', async () => {
    const quote = pageQuoteAt(chapter, from)
    const request: PlaceRequest = { id: 'b', cfi, text: excerpt, page: true, quote, progress: 0.4 }
    const moved = new Book([chapters[0], `<p>A line put in.</p>${chapters[1]}`, chapters[2]])
    const placed = (await place(moved, [request])).b as { state: string; cfi: string }
    expect(placed.state).toBe('moved')
    expect(fold(chapterText(moved.bodies[1] as Node).text).indexOf(fold(start))).toBe(fold('A line put in.').length)
    expect(moved.pointsOf(placed.cfi, moved.bodies[1] as Node)!.startContainer.nodeValue).toBe(start)
    const without = new Book([chapters[0], prose(2), chapters[2]])
    expect(await place(without, [request])).toEqual({ b: { state: 'lost' } })
  })
})
