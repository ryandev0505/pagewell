import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LibraryStore } from '../src/main/library-store'
import { readHere } from '../src/main/read-here'
import { booksFinishedInYear } from '../src/renderer/src/lib/goals'
import { finishedTimeline, homeShelves } from '../src/renderer/src/library/filter'
import { readingReview } from '../src/shared/review'

// Someone adds the books they have read over the years and marks them as finished: they were all
// finished today, and the goal of the year, and its review, were theirs.

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-before-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** A library of books of these names, and the id of each. */
async function library(...names: string[]): Promise<{ store: LibraryStore; ids: Record<string, string> }> {
  const store = new LibraryStore(join(dir, 'library'), 'en')
  const paths = names.map((name) => {
    const path = join(dir, `${name}.epub`)
    writeFileSync(path, name)
    return path
  })
  const { added } = await store.importFiles(paths)
  return { store, ids: Object.fromEntries(added.map((b) => [b.title, b.id])) }
}
const YEAR = new Date().getFullYear()

describe('whether a book was read here', () => {
  const at = (progress: number, ...seconds: number[]): boolean => readHere({ progress }, Object.fromEntries(seconds.map((s, i) => [`2026-12-0${i + 1}`, s])))

  it('its reading time tells: five minutes over all its days, wherever its place is', () => {
    expect(at(0.02, 200, 100)).toBe(true)
    expect(at(0.5, 7200)).toBe(true)
    expect(at(0.02, 285)).toBe(false)
  })

  it('a look inside is no reading, in the middle of the book either; read to its end, a short one is', () => {
    expect(at(0.45, 60)).toBe(false)
    expect(at(1, 120)).toBe(true)
  })

  it('with no reading time kept, its place tells', () => {
    expect(at(0)).toBe(false)
    expect(at(0.03)).toBe(false)
    expect(at(0.6)).toBe(true)
  })
})

describe('books marked as finished', () => {
  it('count today when they were read here; the others were read before, and have no day', async () => {
    const { store, ids } = await library('Read', 'Opened', 'Old')
    store.updateBook(ids.Read, { lastOpenedAt: 5, progress: 0.7 })
    store.addReadingTime(1800, new Date(), ids.Read)
    store.updateBook(ids.Opened, { lastOpenedAt: 5, progress: 0.02 })
    store.addReadingTime(30, new Date(), ids.Opened)
    const marks = store.markFinished([ids.Read, ids.Opened, ids.Old, 'no-such-book'])
    expect(marks).toEqual({ today: [ids.Read], before: [ids.Opened, ids.Old] })
    expect(store.getBook(ids.Read)).toMatchObject({ finished: true, finishedAt: expect.any(Number) })

    store.flushLibrary()
    const { books, stats } = new LibraryStore(join(dir, 'library'), 'en').getState()
    expect(books.every((b) => b.finished)).toBe(true)
    expect(books.filter((b) => b.finishedAt).map((b) => b.title)).toEqual(['Read'])
    // in no goal and no review, and at the foot of Finished
    expect(booksFinishedInYear(books, YEAR).map((b) => b.title)).toEqual(['Read'])
    expect(readingReview(stats, books, { year: YEAR }).finished.map((b) => b.title)).toEqual(['Read'])
    expect(finishedTimeline(books).map((g) => [g.year, g.books.length])).toEqual([[YEAR, 1], [null, 2]])
    expect(homeShelves(books).finished[0].title).toBe('Read')
  })

  it('keep the day they have when they are marked again with others', async () => {
    const { store, ids } = await library('Long ago', 'Before', 'New')
    store.updateBook(ids['Long ago'], { finished: true, finishedAt: 5 })
    store.markFinished([ids.Before])
    expect(store.markFinished(Object.values(ids))).toEqual({ today: [], before: [ids.New] })
    expect(store.getBook(ids['Long ago'])!.finishedAt).toBe(5)
    expect(store.getBook(ids.Before)!.finishedAt).toBeUndefined()
  })

  it('are what the reader says they are, and take the day they are given', async () => {
    const { store, ids } = await library('Emma')
    store.markFinished([ids.Emma])
    expect(store.markFinished([ids.Emma], 'today')).toEqual({ today: [ids.Emma], before: [] })
    expect(store.getBook(ids.Emma)!.finishedAt).toBeGreaterThan(Date.now() - 60_000)
    expect(store.markFinished([ids.Emma], 'before')).toEqual({ today: [], before: [ids.Emma] })
    expect(store.getBook(ids.Emma)!.finishedAt).toBeUndefined()
    store.updateBook(ids.Emma, { finishedAt: 1_000_000_000_000 })
    expect(finishedTimeline(store.getState().books)[0].year).toBe(2001)
    // the end reached in the reader is today's, as it was
    store.updateBook(ids.Emma, { finished: false })
    expect(store.updateBook(ids.Emma, { finished: true })!.finishedAt).toBeGreaterThan(Date.now() - 60_000)
  })

  it('and then read to their end here are finished today, for other PCs too', async () => {
    const { store, ids } = await library('Emma')
    store.markFinished([ids.Emma])
    store.flushLibrary()
    const other = new LibraryStore(join(dir, 'other'), 'en')
    other.mergeFrom(join(dir, 'library'), { takeSettings: true })
    // (as the reader's window does at the end)
    const marked = store.getBook(ids.Emma)!.edited!.finished
    const day = store.updateBook(ids.Emma, { finished: true })!.finishedAt
    expect(day).toBeGreaterThan(Date.now() - 60_000)
    expect(store.getBook(ids.Emma)!.edited!.finished).toBeGreaterThan(marked)
    store.flushLibrary()
    other.mergeFrom(join(dir, 'library'), { takeSettings: false })
    expect(other.getBook(ids.Emma)!.finishedAt).toBe(day)
    // (said again, it keeps the day it has)
    const said = store.getBook(ids.Emma)!.edited!.finished
    store.updateBook(ids.Emma, { finished: true })
    expect(store.getBook(ids.Emma)).toMatchObject({ finishedAt: day, edited: { finished: said } })
  })

  it('are so on another PC, whose older day is taken back with it', async () => {
    const { store, ids } = await library('Emma')
    store.markFinished([ids.Emma], 'today')
    store.flushLibrary()
    const other = new LibraryStore(join(dir, 'other'), 'en')
    other.mergeFrom(join(dir, 'library'), { takeSettings: true })
    store.markFinished([ids.Emma], 'before')
    store.flushLibrary()
    other.mergeFrom(join(dir, 'library'), { takeSettings: false })
    expect(other.getBook(ids.Emma)).toMatchObject({ finished: true })
    expect(other.getBook(ids.Emma)!.finishedAt).toBeUndefined()
    expect('finishedAt' in JSON.parse(readFileSync(join(dir, 'other', 'library.json'), 'utf8')).books[0]).toBe(false)
  })
})
