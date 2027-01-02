import { EpubCFI } from 'epubjs'
import { describe, expect, it } from 'vitest'
import type { Annotation, Bookmark } from '../src/shared/types'
import { inBookOrder } from '../src/renderer/src/lib/book-order'
import { workSince } from './work'

type Mark = Partial<Annotation & Bookmark> & { id: string; createdAt: number }

let made = 0
/** A mark made after those before it: the order they were made in is never the book's here. */
const mark = (id: string, more: Partial<Mark> = {}): Mark => ({ id, createdAt: ++made, ...more })
/** A highlight in a chapter, of letters of the text a paragraph begins with. */
const inText = (id: string, chapter: number, paragraph: number, at: number, more: Partial<Mark> = {}): Mark =>
  mark(id, { cfi: `epubcfi(/6/${2 * chapter}!/4/${2 * paragraph},/1:${at},/1:${at + 4})`, progress: chapter / 10, ...more })
const order = (...marks: Mark[]): string => inBookOrder(marks).map((m) => m.id).join(' ')

describe('marks in the order of the book', () => {
  it('on one page of an EPUB, however close together, are in the order of its text', () => {
    // (made from the bottom of the page up; the progress of all of them is the same)
    expect(order(inText('d', 2, 9, 0), inText('c', 2, 3, 120), inText('b', 2, 3, 20), inText('a', 2, 3, 8))).toBe('a b c d')
    // (as numbers: the tenth paragraph is after the second, and letter 100 after letter 20)
    expect(order(inText('tenth', 2, 10, 0), inText('second', 2, 2, 100), inText('second, before', 2, 2, 20))).toBe('second, before second tenth')
    expect(order(inText('chapter 12', 12, 1, 0), inText('chapter 3', 3, 4, 0))).toBe('chapter 3 chapter 12')
  })

  it('an emphasised word is after the text before it, and before the text after it', () => {
    const at = (id: string, path: string): Mark => mark(id, { cfi: `epubcfi(/6/4[ch-1,2]!/4/2[p!9:3/7]${path})`, progress: 0.2 })
    expect(order(at('after', ',/3:0,/3:5'), at('the word', '/2,/1:0,/1:4'), at('before', ',/1:90,/1:99'), at('the paragraph', ''))).toBe('the paragraph before the word after')
  })

  it('a word that begins its paragraph is before the text after it, though their CFIs say otherwise', () => {
    // <p><ruby>花<rt>ㄏㄨㄚ</rt></ruby>瓣落下。他抬頭看天。</p>: the element is /2, and the text after it /1
    const quoted = (id: string, path: string, prefix: string, exact: string): Mark => mark(id, { cfi: `epubcfi(/6/4!/4/2${path})`, quote: { exact, prefix, suffix: '' }, progress: 0.2 })
    const [first, second] = [quoted('first', ',/2/1:0,/1:4', '', '花瓣落下。'), quoted('second', ',/1:4,/1:10', '花瓣落下。', '他抬頭看天。')]
    expect(order(first, second)).toBe('first second')
    expect(order(second, first)).toBe('first second')
    // (an emphasised word after the text that begins its paragraph is where its CFI says)
    expect(order(quoted('word', ',/2/1:0,/2/1:4', 'It was a ', 'Mole'), quoted('text', ',/1:0,/1:8', '', 'It was a'))).toBe('text word')
  })

  it('is the order epub.js gives their CFIs', () => {
    let seed = 7
    const upTo = (n: number): number => (seed = (seed * 16807) % 2147483647) % n
    const steps = (): string => Array.from({ length: upTo(4) }, () => `/${2 * upTo(12) + 2}${upTo(3) ? '' : `[id${upTo(99)}]`}`).join('')
    const marks = Array.from({ length: 400 }, (_, i) => {
      const [chapter, shared, letter] = [2 * upTo(5) + 2, `/4${steps()}`, (): string => `${steps()}/${2 * upTo(4) + 1}:${upTo(300)}`]
      return mark(String(i), { cfi: upTo(4) ? `epubcfi(/6/${chapter}!${shared},${letter()},${letter()})` : `epubcfi(/6/${chapter}!${shared}${letter()})` })
    })
    const sorted = inBookOrder(marks)
    const epubjs = new EpubCFI() as unknown as { compare(a: string, b: string): number }
    for (const [i, m] of sorted.slice(1).entries()) expect(epubjs.compare(sorted[i].cfi!, m.cfi!), `${sorted[i].cfi} ${m.cfi}`).toBeLessThanOrEqual(0)
  })

  it('at one place are in the order they were made', () => {
    expect(order(inText('first', 2, 3, 8), inText('second', 2, 3, 8), mark('third', { page: 3 }), mark('fourth', { page: 3 }))).toBe('first second third fourth')
  })

  it('in a PDF: by page, down the page, and along a line', () => {
    const box = (id: string, page: number, left: number, top: number, more: number[][] = []): Mark => mark(id, { page, rects: [[left, top, 0.2, 0.02, page], ...more], progress: page / 9 })
    expect(order(box('p10', 10, 0, 0), box('p2 foot', 2, 0, 0.9), box('p2 head', 2, 0.5, 0.1), box('p1', 1, 0, 0.95))).toBe('p1 p2 head p2 foot p10')
    // (a bold word stands a hair higher than the words before it on its line)
    expect(order(box('bold', 2, 0.6, 0.298), box('line start', 2, 0.1, 0.3), box('next line', 2, 0.05, 0.33))).toBe('line start bold next line')
  })

  it('one not found in this copy of the book is about where it was in the copy it was made in', () => {
    // (its CFI is of that copy: chapter 40 of it, of a book this copy has in ten)
    const lost = inText('lost', 40, 1, 0, { progress: 0.45, lostIn: 'file/1' })
    expect(order(inText('ch 9', 9, 1, 0), lost, inText('ch 5', 5, 1, 0), inText('ch 4', 4, 1, 0))).toBe('ch 4 lost ch 5 ch 9')
    // where that isn't known, its CFI is the best there is
    expect(order(inText('ch 9', 9, 1, 0), inText('lost', 5, 1, 0, { progress: undefined, lostIn: 'file/1' }), inText('ch 4', 4, 1, 0))).toBe('ch 4 lost ch 9')
  })

  it('those of older versions, and mixtures, have their place too', () => {
    // a highlight made before the book was measured has no progress: its CFI says where it is
    expect(order(inText('later', 4, 1, 0), inText('unmeasured', 3, 1, 0, { progress: undefined }), inText('earlier', 2, 1, 0))).toBe('earlier unmeasured later')
    // a comic's bookmarks had no page once
    const page = (n: number, more: Partial<Mark> = {}): Mark => mark(`page ${n}`, { cfi: `epubcfi(/6/${2 * n}!/4/2)`, page: n, progress: n / 20, ...more })
    expect(order(page(12), page(3, { page: undefined }), page(2), page(10, { page: undefined }))).toBe('page 2 page 3 page 10 page 12')
    // with nothing but how far into the book it is, among those with a CFI or a page
    expect(order(inText('ch 6', 6, 1, 0), mark('half', { progress: 0.5 }), inText('ch 2', 2, 1, 0))).toBe('ch 2 half ch 6')
    expect(order(mark('page 8', { page: 8, progress: 0.8 }), mark('half', { progress: 0.5 }), mark('page 2', { page: 2, progress: 0.2 }))).toBe('page 2 half page 8')
  })

  it('a mark a damaged file holds breaks nothing, and none is lost', () => {
    const odd = [mark('a', { cfi: 7 as never }), mark('b', { cfi: 'epubcfi()' }), mark('c', { cfi: '/6/4' }), mark('d', { page: 2, rects: 'x' as never }), mark('e'), inText('f', 1, 1, 0)]
    expect(inBookOrder(odd)).toHaveLength(6)
    expect(inBookOrder([])).toEqual([])
  })

  it('is the same however the list came, and quick with thousands', () => {
    const marks = Array.from({ length: 5000 }, (_, i) =>
      i % 7 ? inText(String(i), 1 + (i % 9), 1 + (i % 50), (i * 37) % 400) : inText(String(i), 50, 1, 0, { progress: (i % 100) / 100, lostIn: 'file/1' })
    )
    const start = process.cpuUsage()
    const sorted = inBookOrder(marks)
    expect(workSince(start)).toBeLessThan(500)
    expect(inBookOrder([...marks].reverse())).toEqual(sorted)
    expect(inBookOrder(sorted)).toEqual(sorted)
  })
})
