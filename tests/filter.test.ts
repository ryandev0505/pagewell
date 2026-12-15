import { describe, expect, it } from 'vitest'
import type { BookRecord, Collection } from '../src/shared/types'
import { booksForSection, homeShelves, kindsIn, lastReadDay, progressLabel } from '../src/renderer/src/library/filter'
import type { BookKind } from '../src/renderer/src/library/filter'

let n = 0
function book(p: Partial<BookRecord>): BookRecord {
  n++
  return {
    id: p.id ?? `b${n}`,
    title: `Book ${n}`,
    author: '',
    format: 'epub',
    fileName: 'x.epub',
    fileSize: 1,
    hash: `h${n}`,
    addedAt: n,
    progress: 0,
    finished: false,
    wantToRead: false,
    hasCover: false,
    coverVersion: 0,
    metadataReady: true,
    order: n,
    ...p
  }
}

const books = [
  book({ id: 'a', title: 'Zebra', author: 'Bob', addedAt: 1, lastOpenedAt: 50, progress: 0.3 }),
  book({ id: 'b', title: 'apricot', author: 'Alice', addedAt: 2, format: 'pdf', wantToRead: true }),
  book({ id: 'c', title: '三國演義', author: '羅貫中', addedAt: 3, finished: true, finishedAt: 9 }),
  book({ id: 'd', title: 'Mango', author: '', addedAt: 4, format: 'txt', order: -5 })
]
const collections: Collection[] = [{ id: 'col', name: 'C', bookIds: ['d', 'a'], createdAt: 0 }]

describe('booksForSection', () => {
  it('filters sections', () => {
    const ids = (s: Parameters<typeof booksForSection>[2]): string[] =>
      booksForSection(books, collections, s, '', 'title', 'en').map((b) => b.id)
    expect(ids('all')).toHaveLength(4)
    expect(ids('want')).toEqual(['b'])
    expect(ids('finished')).toEqual(['c'])
    expect(ids('collection:col').sort()).toEqual(['a', 'd'])
  })

  it('filters All by kind: books to read, audiobooks, PDFs', () => {
    const ids = (kind: BookKind): string[] => booksForSection(books, collections, 'all', '', 'title', 'en', kind).map((b) => b.id)
    expect(ids('pdfs')).toEqual(['b'])
    expect(ids('books').sort()).toEqual(['a', 'c', 'd'])
    expect(ids('audiobooks')).toEqual([])
    // the filters offered are the kinds the library has, in their order
    expect(kindsIn(books)).toEqual(['books', 'pdfs'])
    expect(kindsIn([books[1]])).toEqual(['pdfs'])
    // a comic is a kind of its own, an FB2 a book to read
    expect(kindsIn([book({ format: 'comic' }), book({ format: 'fb2' }), books[1]])).toEqual(['books', 'comics', 'pdfs'])
  })

  it('keeps collection order when sorting manually', () => {
    expect(booksForSection(books, collections, 'collection:col', '', 'manual').map((b) => b.id)).toEqual(['d', 'a'])
  })

  it('sorts by recent, title, author and manual order', () => {
    expect(booksForSection(books, [], 'all', '', 'recent').map((b) => b.id)[0]).toBe('a')
    expect(
      booksForSection(books, [], 'all', '', 'title', 'en')
        .map((b) => b.title)
        .slice(0, 3)
    ).toEqual(['apricot', 'Mango', 'Zebra'])
    const byAuthor = booksForSection(books, [], 'all', '', 'author', 'en').map((b) => b.id)
    expect(byAuthor.slice(0, 2)).toEqual(['b', 'a'])
    expect(byAuthor[byAuthor.length - 1]).toBe('d') // unknown author last
    expect(booksForSection(books, [], 'all', '', 'manual').map((b) => b.id)[0]).toBe('d')
  })

  it('searches title and author case-insensitively', () => {
    expect(booksForSection(books, [], 'all', 'APRI', 'title').map((b) => b.id)).toEqual(['b'])
    expect(booksForSection(books, [], 'all', '羅貫', 'title').map((b) => b.id)).toEqual(['c'])
    expect(booksForSection(books, [], 'all', 'zzz', 'title')).toEqual([])
  })
})

describe('home shelves & labels', () => {
  it('builds continue-reading from opened, unfinished books', () => {
    const shelves = homeShelves(books)
    expect(shelves.continueReading.map((b) => b.id)).toEqual(['a'])
    expect(shelves.wantToRead.map((b) => b.id)).toEqual(['b'])
    expect(shelves.recentlyAdded[0].id).toBe('d')
    expect(shelves.finished.map((b) => b.id)).toEqual(['c'])
  })

  it('leave a book opened but not yet read out of continue-reading', () => {
    const opened = book({ id: 'e', lastOpenedAt: 99, progress: 0 })
    expect(homeShelves([...books, opened]).continueReading.map((b) => b.id)).toEqual(['a'])
  })

  it('puts each book on one shelf only', () => {
    const reading = book({ id: 'r', lastOpenedAt: 60, progress: 0.004, addedAt: 50 })
    const wantedAndReading = book({ id: 'w', lastOpenedAt: 40, progress: 0.2, wantToRead: true, addedAt: 40 })
    const shelves = homeShelves([...books, reading, wantedAndReading])
    const all = [...shelves.continueReading, ...shelves.wantToRead, ...shelves.recentlyAdded, ...shelves.finished].map((b) => b.id)
    expect(new Set(all).size).toBe(all.length)
    expect(shelves.continueReading.map((b) => b.id)).toEqual(['r', 'a', 'w'])
    expect(shelves.recentlyAdded.map((b) => b.id)).toEqual(['d'])
  })

  it('formats progress', () => {
    expect(progressLabel(books[0])).toBe('30%')
    expect(progressLabel(books[1])).toBeNull()
    // begun is at least 1%, everywhere the progress shows
    expect(progressLabel(book({ lastOpenedAt: 5, progress: 0.004 }))).toBe('1%')
    expect(progressLabel(book({ lastOpenedAt: 5, progress: 0 }))).toBe('0%')
    expect(progressLabel(book({ lastOpenedAt: 5, progress: 1 }))).toBe('100%')
  })

  it('says when a book was last read in words for the last week', () => {
    const now = new Date(2026, 11, 2, 21, 0).getTime()
    const at = (days: number, hour = 9): number => new Date(2026, 11, 2 - days, hour).getTime()
    expect(lastReadDay(at(0), now)).toEqual({ key: 'today' })
    expect(lastReadDay(at(1, 23), now)).toEqual({ key: 'yesterday' })
    expect(lastReadDay(at(5), now)).toEqual({ key: 'daysAgo', n: 5 })
    expect(lastReadDay(at(30), now)).toEqual({ key: 'date', date: at(30) })
  })
})
