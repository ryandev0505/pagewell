import { describe, expect, it } from 'vitest'
import type { BookRecord } from '../src/shared/types'
import { albumsTogether, albumTitles, byline, looksLikePart, partOf } from '../src/renderer/src/lib/albums'
import { booksForSection, homeShelves } from '../src/renderer/src/library/filter'

const ANALECTS = 'Lun Yu (The Analects) - read in Chinese'
const audio = (id: string, p: Partial<BookRecord> = {}): BookRecord =>
  ({ id, title: id, author: 'Confucius', format: 'audio', fileName: `${id}.mp3`, addedAt: 0, order: 0, progress: 0, ...p }) as BookRecord
const track = (n: number, p: Partial<BookRecord> = {}): BookRecord => audio(`t${n}`, { title: ANALECTS, album: ANALECTS, part: `Book ${String(n).padStart(2, '0')}`, ...p })

describe('an audiobook whose tag names an album', () => {
  it('tells a part’s title from a book’s', () => {
    for (const part of ['Book 01', 'Chapter 3: The Storm', 'chapter iv', 'Part Two', 'CD1', 'Disc 2 of 4', '第一回 宴桃園豪傑三結義', '第12章', '第 3 集', '01', '07 - The Storm', '3. Kapitel', '1 of 9', 'Track 05', '曲目 3']) {
      expect(looksLikePart(part), part).toBe(true)
    }
    for (const title of ['The Analects', 'Book of Songs', 'Book I Read Last Summer', 'The 39 Steps', '39 Steps', '20,000 Leagues Under the Sea', '1984', '2001: A Space Odyssey', 'Partners in Crime', 'Civil War', '第二次世界大戰', '三國演義']) {
      expect(looksLikePart(title), title).toBe(false)
    }
  })

  it('has the album’s title when its own is a part’s', () => {
    const tag = { title: 'Book 01', author: 'Confucius', album: ANALECTS }
    expect(albumTitles(tag, 't1', [audio('t1')])).toEqual({ own: { title: ANALECTS, album: ANALECTS, part: 'Book 01' }, others: [] })
    // a story on its own keeps its title, as does a book without an album, or in one without a name
    expect(albumTitles({ title: 'The Raven', author: 'Poe', album: 'Poems' }, 'r', []).own).toEqual({ title: 'The Raven', album: 'Poems', part: 'The Raven' })
    for (const album of ['', 'Unknown album', '未知專輯']) expect(albumTitles({ ...tag, album }, 't1', [])).toEqual({ own: { title: 'Book 01' }, others: [] })
    expect(albumTitles({ title: '', author: '', album: 'Tales' }, 't1', []).own).toEqual({ title: 'Tales' })
    expect(albumTitles({ title: '', author: '', album: '' }, 't1', []).own).toEqual({})
  })

  it('has it too when another of the album’s tracks is a part, and gives it to the others', () => {
    const tale = (id: string, part: string, p: Partial<BookRecord> = {}): BookRecord => audio(id, { title: part, author: 'Poe', album: 'Tales', part, ...p })
    const others = [
      tale('preface', 'Preface'),
      // (a title the reader gave stays, and another author's album of the same name is another)
      tale('renamed', 'Usher', { title: 'My favourite' }),
      tale('keats', 'Selected', { author: 'Keats' })
    ]
    const tag = { author: 'Poe', album: 'Tales' }
    expect(albumTitles({ ...tag, title: 'Chapter 1' }, 'one', others)).toEqual({
      own: { title: 'Tales', album: 'Tales', part: 'Chapter 1' },
      others: [{ id: 'preface', title: 'Tales' }]
    })
    const first = tale('one', 'Chapter 1', { title: 'Tales' })
    expect(albumTitles({ ...tag, title: 'Epilogue' }, 'end', [first])).toEqual({ own: { title: 'Tales', album: 'Tales', part: 'Epilogue' }, others: [] })
  })

  it('keeps its title when the album is a series of books, which still stand together', () => {
    const herbert = (id: string, title: string, p: Partial<BookRecord> = {}): BookRecord =>
      audio(id, { title, author: 'Frank Herbert', album: 'Dune Chronicles', part: title, originalPath: `C:\\audio\\${id}.mp3`, ...p })
    const dune = herbert('1-dune', 'Dune', { addedAt: 1 })
    expect(albumTitles({ title: 'Dune Messiah', author: 'Frank Herbert', album: 'Dune Chronicles' }, '2-messiah', [dune])).toEqual({
      own: { title: 'Dune Messiah', album: 'Dune Chronicles', part: 'Dune Messiah' },
      others: []
    })
    const books = [herbert('2-messiah', 'Dune Messiah', { addedAt: 9 }), audio('emma', { title: 'Emma', author: 'Jane Austen', addedAt: 5 }), dune]
    expect(albumsTogether(books).map((b) => b.title)).toEqual(['Dune', 'Dune Messiah', 'Emma'])
    expect(byline(dune, '?')).toBe('Frank Herbert')
  })

  it('says which part it is beside its author', () => {
    expect(byline(track(1), '?')).toBe('Book 01 · Confucius')
    expect(byline(track(1, { author: '' }), '?')).toBe('Book 01')
    expect(byline(audio('x', { author: '' }), '?')).toBe('?')
    expect(partOf(audio('x', { title: 'The Raven', part: 'The Raven', album: 'Poems' }))).toBeUndefined()
  })
})

describe('the tracks of an album in the library', () => {
  it('stand together in the order they are heard, however the books are sorted', () => {
    // track 10 was opened last, and all were added after the novel and before the poem
    const books = [
      audio('novel', { title: 'A Novel', author: 'B', addedAt: 1, format: 'epub' }),
      ...[1, 2, 3, 10].map((n) => track(n, { addedAt: 10 + n, order: -n, ...(n === 10 ? { lastOpenedAt: 900 } : {}) })),
      audio('poem', { title: 'Zest', author: 'Z', addedAt: 100, format: 'epub' })
    ]
    const ids = (sort: 'recent' | 'title' | 'author'): string[] => booksForSection(books, [], 'all', '', sort, 'en').map((b) => b.id)
    expect(ids('recent')).toEqual(['t1', 't2', 't3', 't10', 'poem', 'novel'])
    expect(ids('title')).toEqual(['novel', 't1', 't2', 't3', 't10', 'poem'])
    expect(ids('author')).toEqual(['novel', 't1', 't2', 't3', 't10', 'poem'])
    expect(homeShelves(books).recentlyAdded.map((b) => b.id)).toEqual(['poem', 't1', 't2', 't3', 't10', 'novel'])
    // a track is found by its own name too
    expect(booksForSection(books, [], 'all', 'book 03', 'recent').map((b) => b.id)).toEqual(['t3'])
  })

  it('follow their files’ names when some have no number, and Chinese numerals when they do', () => {
    const named = (part: string, file: string): BookRecord => audio(part, { title: 'Tales', album: 'Tales', part, originalPath: `C:\\audio\\${file}` })
    const parts = albumsTogether([named('Epilogue', 'tales_03.mp3'), named('Chapter 1', 'tales_02.mp3'), named('Preface', 'tales_01.mp3')])
    expect(parts.map((b) => b.part)).toEqual(['Preface', 'Chapter 1', 'Epilogue'])
    const chapters = albumsTogether(['第十回', '第二回', '第一回'].map((part, i) => named(part, `${i}.mp3`)))
    expect(chapters.map((b) => b.part)).toEqual(['第一回', '第二回', '第十回'])
  })
})
