import { DOMParser } from '@xmldom/xmldom'
import { readFileSync } from 'fs'
import JSZip from 'jszip'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { type Convert, loadDisplayConverter } from '../src/renderer/src/reader/chinese'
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
  display: Convert | null = null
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
  excerptAt = async (cfi: string): Promise<string> => {
    const points = this.pointsOf(cfi, this.bodies[this.sectionOf(cfi)] as Node)
    if (!points) return ''
    let next = points.startContainer.parentNode?.nextSibling ?? null
    while (next && next.nodeType !== 1) next = next.nextSibling
    return `${(points.startContainer.textContent ?? '').slice(points.startOffset)} ${next?.textContent ?? ''}`.replace(/\s+/g, ' ').trim().slice(0, 140)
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

describe('a highlight made before quotes were kept, in the same file', () => {
  const HANS = ['这个软件的信息安全做得很好，网络连接也很稳定，程序员每天检查服务器。', '打印机和鼠标都坏了，他只好用手机发短信，把数据存到硬盘里。', '他们在后面发现了一只干净的杯子，里面还有头发。']
  const HANT = ['這個軟體的資訊安全做得很好，網路連線也很穩定，程式設計師每天檢查伺服器。', '印表機和滑鼠都壞了，他只好用手機發簡訊，把資料存到硬碟裡。', '他們在後面發現了一只乾淨的杯子，裡面還有頭髮。']
  const p = (lines: string[]): string => lines.map((l) => `<p>${l}</p>`).join('')
  const display = { traditional: false, taiwanTerms: false, simplified: false, mainlandTerms: false }

  it.each([
    ['Simplified, shown in Traditional', HANS, { ...display, traditional: true }],
    ['Simplified, in Traditional with Taiwan terms', HANS, { ...display, traditional: true, taiwanTerms: true }],
    ['Traditional, shown in Simplified', HANT, { ...display, simplified: true }],
    ['Traditional, in Simplified with mainland terms', HANT, { ...display, simplified: true, mainlandTerms: true }]
  ])('keeps its place whatever characters and terms its words were shown in: %s', async (_name, lines, shownIn) => {
    const book = new Book([p(lines)])
    const convert = (await loadDisplayConverter(shownIn))!
    // every two letters, and longer passages: as the page showed them (each paragraph converted whole)
    const requests: PlaceRequest[] = []
    const inBook: Record<string, string> = {}
    for (const line of lines) {
      const shown = convert(line)
      for (const length of [1, 2, 4, 9]) {
        for (let from = 0; from + length <= line.length; from++) {
          const id = `${line[0]}${length}-${from}`
          requests.push({ id, cfi: book.at(0, line).replace(/(\d+):\d+\)$/, (_, start) => `${+start + from}:${+start + from + length})`), text: shown.slice(from, from + length) })
          inBook[id] = line.slice(from, from + length)
        }
      }
    }
    expect(requests.some((r) => r.text !== inBook[r.id]), 'shown otherwise than the book has them').toBe(true)
    // (the book is shown as it is by now, in other terms, or as it was)
    for (const now of [null, (await loadDisplayConverter({ ...display, traditional: true }))!, convert]) {
      book.display = now
      const placed = await place(book, requests)
      for (const { id, text } of requests) {
        expect(placed[id], `${text} on ${inBook[id]}`).toMatchObject({ state: 'same', quote: { exact: inBook[id] } })
      }
    }
  })

  it.each([
    ['with parentheses for readers without ruby', '<rp>(</rp>', '<rp>)</rp>'],
    ['without them', '', '']
  ])('keeps its place in ruby %s', async (_name, open, close) => {
    const ruby = (c: string, gloss: string): string => `<ruby>${c}${open}<rt>${gloss}</rt>${close}</ruby>`
    const book = new Book([`<p>窗外的${ruby('雨', 'ㄩˇ')}${ruby('聲', 'ㄕㄥ')}漸漸停了，孩子們還在夢裡數著${ruby('花', 'ㄏㄨㄚ')}瓣，${ruby('不', 'ㄅㄨˋ')}${ruby('知', 'ㄓ')}道昨夜。</p>`])
    const own = (words: string): string => (open ? words : words.replace(/[()]/g, ''))
    const placed = await place(book, [
      // the selection's own text has the glosses, not their parentheses
      { id: 'across', cfi: book.at(0, own('雨(ㄩˇ)聲(ㄕㄥ)漸漸停了')), text: '雨ㄩˇ聲ㄕㄥ漸漸停了' },
      { id: 'one', cfi: book.at(0, '知'), text: '知' },
      // Chrome gives a selection that starts just after a ruby from the start of its line on
      { id: 'after', cfi: book.at(0, '道昨'), text: '花ㄏㄨㄚ瓣，不ㄅㄨˋ知ㄓ道昨' },
      { id: 'base', cfi: book.at(0, own('知(ㄓ)道')), text: '花ㄏㄨㄚ瓣，不ㄅㄨˋ知ㄓ道' },
      { id: 'gloss', cfi: book.at(0, 'ㄏㄨㄚ'), text: 'ㄏㄨㄚ' },
      // ...and from 1.11 on, the words are taken without them
      { id: 'clean', cfi: book.at(0, own('雨(ㄩˇ)聲(ㄕㄥ)漸漸停了')), text: '雨聲漸漸停了' },
      { id: 'petal', cfi: book.at(0, own('花(ㄏㄨㄚ)瓣')), text: '花瓣' },
      { id: 'elsewhere', cfi: book.at(0, own('不(ㄅㄨˋ)知(ㄓ)道')), text: '雨聲漸' }
    ])
    expect(placed.across).toMatchObject({ state: 'same', quote: { exact: '雨聲漸漸停了' } })
    expect(placed.one).toMatchObject({ state: 'same', quote: { exact: '知' } })
    expect(placed.after).toMatchObject({ state: 'same', quote: { exact: '道昨' } })
    expect(placed.base).toMatchObject({ state: 'same', quote: { exact: '知道' } })
    // (nothing of the text itself: no quote to take)
    expect(placed.gloss).toEqual({ state: 'kept' })
    expect(placed.clean).toMatchObject({ state: 'same', quote: { exact: '雨聲漸漸停了' } })
    expect(placed.petal).toMatchObject({ state: 'same', quote: { exact: '花瓣' } })
    expect(placed.elsewhere.state).not.toBe('same')
  })

  it('keeps its place where the page hides words, or shows them in capitals', async () => {
    const book = new Book([
      '<p>It was a bright day <span class="pagenum">[Pg 12]</span>in the harbour, and every boat <i>(3)</i> had its sails in.</p>' +
        '<p class="caps">Die Straße war groß. Ο λόγος ήταν στους δρόμους.</p>'
    ])
    const placed = await place(book, [
      { id: 'short', cfi: book.at(0, 'day [Pg 12]in'), text: 'day in' },
      { id: 'long', cfi: book.at(0, 'bright day [Pg 12]in the harbour, and every boat (3) had'), text: 'bright day in the harbour, and every boat  had' },
      { id: 'caps', cfi: book.at(0, 'Straße war groß'), text: 'STRASSE WAR GROSS' },
      { id: 'word', cfi: book.at(0, 'groß'), text: 'GROSS' },
      { id: 'greek', cfi: book.at(0, 'στους'), text: 'ΣΤΟΥΣ' }
    ])
    for (const [id, where] of Object.entries(placed)) expect(where.state, id).toBe('same')
  })

  it('is kept, without a quote, when its words can not be told from those there', async () => {
    const book = new Book([`<p>The keeper of the lighthouse wrote a letter to his sister in the spring.</p>${prose(1)}`, prose(2)])
    // half of them are there: from another version of the app, or a sheet of styles not thought of
    const text = 'the lighthouse wrote four long letters, unanswered'
    const cfi = book.at(0, 'the lighthouse wrote a letter to his sister')
    expect(await place(book, [{ id: 'a', cfi, text }])).toEqual({ a: { state: 'kept' } })
    // the book may have changed since: looked for, and kept all the same when it is nowhere else
    expect(await place(book, [{ id: 'a', cfi, text, changed: 'maybe' }])).toEqual({ a: { state: 'kept' } })
    // in another file, nothing says that it is the one
    expect(await place(book, [{ id: 'a', cfi, text, changed: 'file' }])).toEqual({ a: { state: 'lost' } })
  })

  it('is not taken to where its words are, of those partly alike at its CFI, unless the book may have changed', async () => {
    // (a refrain with a printer's note in it, which the page didn't show; without it, it is there once more)
    const words = 'Heave away, my rolling king, heave away'
    const book = new Book([`<p>Heave aweigh, my ruling king, heave awhile, haul away.</p>${prose(1)}`, `<p>${words}, bound for South Australia.</p>${prose(2)}`])
    const mark: PlaceRequest = { id: 'a', cfi: book.at(0, 'Heave aweigh, my ruling king, heave awhile'), text: words }
    expect(await place(book, [mark])).toEqual({ a: { state: 'kept' } })
    expect(await place(book, [{ ...mark, changed: 'maybe' }])).toMatchObject({ a: { state: 'moved', cfi: book.at(1, words) } })
  })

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
    const old = (id: string, index: number, progress?: number): PlaceRequest => ({ id, cfi: a.at(index, titles[2]), text: titles[2], changed: 'maybe', progress })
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

describe('a highlight made before quotes were kept, in a file that may have changed', () => {
  /** What each of the marks is on now, or how it was not placed. */
  const wordsOf = async (book: Book, marks: PlaceRequest[]): Promise<Record<string, string>> => {
    const placed = await place(book, marks.map((mark) => ({ ...mark, changed: 'maybe' })))
    return Object.fromEntries(marks.map(({ id, cfi }) => [id, 'quote' in placed[id] ? book.words(placed[id].state === 'moved' ? placed[id].cfi : cfi) : placed[id].state]))
  }

  it.each(['x', '[12]', '“', 'the great and '])('goes with its words when %j is put in before them', async (more) => {
    const line = 'It was a bright cold day in April, and the clocks were striking thirteen; nobody on the pier looked up from the nets.'
    const [a, b] = [new Book([`<p>${line}</p>${prose(1)}`]), new Book([`<p>${more}${line}</p>${prose(1)}`])]
    // (nearly the same words are at each one's CFI, but for the shortest)
    const texts = ['cold day in', 'the clocks were striking', 'April, and the clocks were striking thirteen; nobody on the pier', line]
    expect(await wordsOf(b, texts.map((text) => ({ id: text, cfi: a.at(0, text), text })))).toEqual(Object.fromEntries(texts.map((text) => [text, text])))
  })

  it('goes with them in the characters the page showed them in, and in ruby', async () => {
    const line = '他們在後面發現了一隻乾淨的杯子，裡面還有頭髮，誰也沒有說話。'
    const [a, b] = [new Book([`<p>${line}</p>${prose(1)}`]), new Book([`<p>〔註〕${line}</p>${prose(1)}`])]
    b.display = await loadDisplayConverter({ traditional: false, taiwanTerms: false, simplified: true, mainlandTerms: false })
    const [words, shown] = ['發現了一隻乾淨的杯子，裡面還有頭髮', '发现了一只干净的杯子，里面还有头发']
    expect(await wordsOf(b, [{ id: 'a', cfi: a.at(0, words), text: shown }])).toEqual({ a: words })
    // (with the terms of there, only as it is shown now)
    const [c, d] = [new Book(['<p>这个软件的信息安全做得很好，网络连接也很稳定。</p>']), new Book(['<p>〔注〕这个软件的信息安全做得很好，网络连接也很稳定。</p>'])]
    d.display = await loadDisplayConverter({ traditional: true, taiwanTerms: true, simplified: false, mainlandTerms: false })
    expect(await wordsOf(d, [{ id: 'a', cfi: c.at(0, '软件的信息安全做得很好'), text: '軟體的資訊安全做得很好' }])).toEqual({ a: '软件的信息安全做得很好' })
    // ...or in others than the book is shown in now
    b.display = null
    expect(await wordsOf(b, [{ id: 'a', cfi: a.at(0, words), text: shown }])).toEqual({ a: words })
    const rain = (more: string): Book => new Book([`<p>${more}窗外的<ruby>雨<rt>ㄩˇ</rt></ruby><ruby>聲<rt>ㄕㄥ</rt></ruby>漸漸停了，孩子們還在夢裡數著花瓣。</p>${prose(1)}`])
    expect(await wordsOf(rain('〔註〕'), [{ id: 'a', cfi: rain('').at(0, '雨ㄩˇ聲ㄕㄥ漸漸停了，孩子們'), text: '雨ㄩˇ聲ㄕㄥ漸漸停了，孩子們' }])).toEqual({ a: '雨聲漸漸停了，孩子們' })
  })

  it('goes to the nearest of the places its words are at, if one clearly is', async () => {
    const refrain = 'Will you, won’t you, will you join the dance? '
    const [a, b] = [new Book([`<p>${refrain.repeat(4)}</p>`]), new Book([`<p>So: ${refrain.repeat(4)}</p>`])]
    const text = 'will you join the dance?'
    const placed = await place(b, [{ id: 'a', cfi: a.at(0, text, 1), text, changed: 'maybe' }])
    expect(placed.a).toMatchObject({ state: 'moved', cfi: b.at(0, text, 1) })
    // (a row of dashes is at every letter of it)
    const [c, d] = [new Book([`<p>${'—'.repeat(30)}</p>`]), new Book([`<p>One. ${'—'.repeat(30)}</p>`])]
    expect(await wordsOf(d, [{ id: 'a', cfi: c.cfi(0, 0, 12), text: '—'.repeat(12) }])).toEqual({ a: '—'.repeat(12) })
    // beside its CFI, though the book has them again elsewhere
    const [f, g] = ['', 'Of ships, and of the great and '].map((more) => new Book([`<p>${more}small boats at the quay, all day.</p>${prose(1)}<p>No small boats came.</p>`]))
    const boats = await place(g, [{ id: 'a', cfi: f.at(0, 'small boats'), text: 'small boats', changed: 'maybe' }])
    expect(boats.a).toMatchObject({ state: 'moved', cfi: g.at(0, 'small boats') })
    // neither clearly; and too few letters are anywhere
    const e = new Book([`<p>They sang it on the shore all night: ${refrain.repeat(2)}</p>${prose(1)}`])
    expect(await wordsOf(e, [{ id: 'a', cfi: e.cfi(0, 0, 130), text }, { id: 'few', cfi: e.cfi(0, 0, 5), text: 'night' }])).toEqual({ a: 'lost', few: 'lost' })
  })

  it('is not taken for the pages that came to be at its CFI, however many it is over', async () => {
    const zip = await JSZip.loadAsync(readFileSync('e2e/fixtures/alice.epub'))
    const chapter = async (n: number): Promise<string> => /<body[^>]*>([\s\S]*)<\/body>/.exec(await zip.file(`OEBPS/4040227324556390537_11-h-${n}.htm.xhtml`)!.async('string'))![1]
    const [one, two] = [await chapter(1), await chapter(2)]
    const a = new Book([one])
    const { text } = chapterText(a.bodies[0] as Node)
    const marks = [500, 1500, 3000, 6000].map((letters) => ({ id: `${letters}`, cfi: a.cfi(0, 1000, 1000 + letters), text: text.slice(1000, 1000 + letters).trim() }))
    // two pages of another chapter before it: over its CFI is prose of the same book, or of itself further back
    const moved = await wordsOf(new Book([`${two.slice(0, two.indexOf('</p>', 6000) + 4)}${one}`]), marks)
    for (const { id, text: words } of marks) expect(fold(moved[id]), id).toBe(fold(words))
    expect(await wordsOf(new Book([two]), marks)).toEqual({ 500: 'lost', 1500: 'lost', 3000: 'lost', 6000: 'lost' })
  })
})

describe('a highlight with its quote, in another copy', () => {
  it('is at its CFI only where the text around it is the same: a letter, or a refrain, is in many places', async () => {
    const verse = (n: number): string => `<p>${WORDS[n]} and ${WORDS[n + 5]} came to the ${WORDS[n + 9]} door.</p><p>Quoth the raven, nevermore.</p>`
    const a = new Book([[0, 1, 2, 3].map(verse).join('') + prose(5)])
    // the new edition leaves out the first verse: the old CFIs hold the next verse's words
    const refrain = a.quoted('refrain', 0, 'Quoth the raven, nevermore.', 1)
    const letter = a.quoted('letter', 0, 'd', 3)
    const b = new Book([[1, 2, 3].map(verse).join('') + prose(5)])
    refrain.cfi = b.at(0, 'Quoth the raven, nevermore.', 1)
    letter.cfi = b.at(0, 'd', 7)
    const placed = await place(b, [refrain, letter])
    expect(placed.refrain).toMatchObject({ state: 'moved', cfi: b.at(0, 'Quoth the raven, nevermore.', 0) })
    // (the d of "lantern and" could be that of "garden and", which its old CFI is nearer to now: not told apart)
    expect(placed.letter).toEqual({ state: 'lost' })
    // and where they are in the same text, they are the same
    expect(await place(a, [a.quoted('refrain', 0, 'Quoth the raven, nevermore.', 1), a.quoted('letter', 0, 'd', 3)])).toEqual({ refrain: { state: 'same' }, letter: { state: 'same' } })
  })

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
    const bare = { ...short, id: 'bare', cfi: a.cfi(1, 40, 44), quote: { exact: 'pear', prefix: '', suffix: '' } }
    expect(await place(broken(2), [bare])).toEqual({ bare: { state: 'unread' } })
    expect(await place(a, [bare])).toEqual({ bare: { state: 'lost' } })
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

  it('stays where it was found with a letter changed', async () => {
    const chapters = [prose(1), `<p>The keeper of the lighthouse wrote a letter to his sister.</p>${prose(2)}`]
    const a = new Book(chapters)
    const mark = a.quoted('h', 1, 'the lighthouse wrote a letter')
    const b = new Book([chapters[0], `<p>Put in.</p>${chapters[1].replace('wrote', 'writes')}`])
    const placed = (await place(b, [mark])).h as { state: string; cfi: string }
    expect(placed.state).toBe('moved')
    expect(b.words(placed.cfi)).toBe('the lighthouse writes a letter')
    // (not when it is looked for only as it was)
    expect(await place(b, [{ ...mark, exact: true }])).toEqual({ h: { state: 'lost' } })
    expect((await place(b, [{ ...b.quoted('h', 1, 'the lighthouse writes a letter'), cfi: mark.cfi, exact: true }])).h.state).toBe('moved')
    // looked at again in the same copy, as its chapter is shown: not looked for; and in one like it
    b.reads = []
    expect(await place(b, [{ ...mark, cfi: placed.cfi, here: true }])).toEqual({ h: { state: 'same' } })
    expect(b.reads).toEqual([1])
    expect(await place(b, [{ ...mark, cfi: placed.cfi }])).toEqual({ h: { state: 'same' } })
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
    expect(await a.excerptAt(cfi)).toBe(excerpt)
    expect(await place(a, [{ id: 'b', cfi, text: excerpt, page: true }])).toEqual({ b: { state: 'same', quote: pageQuoteAt(chapter, from) } })
    // a title of a few letters, then a paragraph that starts with a ruby
    const ruby = new Book(['<h1>第二課</h1><p><ruby>夜<rp>(</rp><rt>ㄧㄝˋ</rt><rp>)</rp></ruby>來風雨聲，花落知多少？</p>'])
    const shown = await ruby.excerptAt(ruby.cfi(0, 0, 0))
    expect((await place(ruby, [{ id: 'b', cfi: ruby.cfi(0, 0, 0), text: shown, page: true }])).b.state).toBe('same')
  })

  it('keeps its page though its excerpt is of another place, as it was when it was made', async () => {
    // (a chapter whose markup the page mends: the excerpt was read where the CFI leads in the book's own)
    const book = new Book(chapters)
    const other = chapterText(book.bodies[2] as Node).text.slice(0, 80)
    const mark: PlaceRequest = { id: 'b', cfi, text: other, page: true, changed: 'maybe' }
    expect((await place(book, [mark])).b.state, 'its excerpt is where it was made otherwise').toBe('moved')
    book.excerptAt = async () => other
    expect(await place(book, [mark])).toEqual({ b: { state: 'same', quote: pageQuoteAt(chapter, from) } })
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
