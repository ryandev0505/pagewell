import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LibraryStore } from '../src/main/library-store'
import { bothRecords, noteRemoved, parseReadRecords, type ReadRecords, removedRead } from '../src/main/read-records'
import { booksFinishedInYear } from '../src/renderer/src/lib/goals'
import { translate } from '../src/renderer/src/lib/i18n'
import { staysOnRecord } from '../src/renderer/src/lib/read-records'
import { finishedTimeline, homeShelves } from '../src/renderer/src/library/filter'
import { importSummary } from '../src/renderer/src/library/import-summary'
import { readingReview } from '../src/shared/review'
import type { BookRecord, LibraryState } from '../src/shared/types'
import { workSince } from './work'

// A book read to its end and then removed was gone from the year's count, the goal and the review.

let dir: string
let root: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-records-'))
  root = join(dir, 'library')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const file = (title: string, text = title): string => {
  const path = join(dir, `${title}.epub`)
  writeFileSync(path, text)
  return path
}
const DAY = new Date(2026, 4, 9, 12).getTime()
const YEAR = { year: 2026 }

/** A library with a book read for an hour and finished in 2026, and one that is being read. */
async function library(): Promise<{ store: LibraryStore; emma: string; walden: string }> {
  const store = new LibraryStore(root, 'en')
  const { added } = await store.importFiles([file('Emma'), file('Walden')])
  const [emma, walden] = added.map((b) => b.id)
  store.updateBook(emma, { author: 'Jane Austen', finished: true, finishedAt: DAY })
  store.addReadingTime(3600, new Date(DAY), emma)
  store.addReadingTime(600, new Date(DAY), walden)
  return { store, emma, walden }
}
const reopened = (): LibraryStore => new LibraryStore(root, 'en')
const counts = ({ books, removedRead, stats }: LibraryState): [string[], string | undefined] => {
  const review = readingReview(stats, [...books, ...removedRead], YEAR)
  const finished = review.finished.map((b) => b.title)
  expect(booksFinishedInYear([...books, ...removedRead], 2026).map((b) => b.title)).toEqual(finished)
  return [finished, review.topBook?.title]
}
const without = <T,>(of: Record<string, T>, id: string): Record<string, T> => Object.fromEntries(Object.entries(of).filter(([key]) => key !== id))
const saved = (): { settings: { readRecords?: Record<string, object> } } => JSON.parse(readFileSync(join(root, 'library.json'), 'utf8'))

describe('a finished book that is removed', () => {
  it('stays in the count of its year, the review and the Finished shelf, with nothing else of it', async () => {
    const { store, emma, walden } = await library()
    expect(counts(store.getState())).toEqual([['Emma'], 'Emma'])
    await store.removeBooks([emma, walden])
    store.flushLibrary()
    const state = reopened().getState()
    expect(state.books).toEqual([])
    expect(counts(state)).toEqual([['Emma'], 'Emma'])
    expect(finishedTimeline(state.books, state.removedRead)).toEqual([{ year: 2026, books: [], removed: [expect.objectContaining({ id: emma, title: 'Emma', author: 'Jane Austen', finishedAt: DAY })] }])
    expect(existsSync(join(root, 'data', `${emma}.json`))).toBe(false)
    // (its reading time is kept for the review; of a book that wasn't finished it goes, as before)
    expect(Object.keys(state.stats.books!)).toEqual([emma])
    // neither the settings as the windows have them, nor a library without such books, know of it
    expect(reopened().getSettings()).not.toHaveProperty('readRecords')
    expect(saved().settings.readRecords).toEqual({ [emma]: expect.objectContaining({ title: 'Emma' }) })
  })

  it('leaves no record when it was read before it was added: it counted in no year', async () => {
    const { store, emma } = await library()
    store.markFinished([emma], 'before')
    await store.removeBooks([emma])
    store.flushLibrary()
    expect(store.getState().removedRead).toEqual([])
    // (an empty note, with the time of that, and no title: another PC may have the day still)
    expect(saved().settings.readRecords).toEqual({ [emma]: { at: expect.any(Number), out: true } })
  })

  it('leaves no note at all when its mark was never touched', async () => {
    const { store, walden } = await library()
    await store.removeBooks([walden])
    store.flushLibrary()
    expect(saved().settings).not.toHaveProperty('readRecords')
  })

  it('is a new book when it is added again, and its record stays; finished again that year it counts once', async () => {
    const { store, emma } = await library()
    await store.removeBooks([emma])
    const result = await store.importFiles([file('Emma, again', 'Emma')])
    const again = result.added[0].id
    expect(store.getBook(again)).toMatchObject({ finished: false, progress: 0 })
    expect(store.getBook(again)!.finishedAt).toBeUndefined()
    expect(importSummary(result, (key, vars) => translate('en', key, vars))).toBeNull()
    expect(counts(store.getState())).toEqual([['Emma'], 'Emma'])
    expect(homeShelves(store.getState().books).recentlyAdded.map((b) => b.id)).toContain(again)

    store.addReadingTime(1200, new Date(DAY), again)
    store.updateBook(again, { finished: true, finishedAt: DAY + 1 })
    expect(store.getState().removedRead).toEqual([])
    expect(counts(store.getState())[0]).toEqual(['Emma, again'])
    // removed again, it takes the place of the one before, with the larger time of each day
    store.addReadingTime(300, new Date(2026, 9, 5), again)
    await store.removeBooks([again])
    store.flushLibrary()
    const { removedRead, stats } = reopened().getState()
    expect(removedRead.map((b) => [b.id, b.finishedAt])).toEqual([[again, DAY + 1]])
    expect(stats.books).toEqual({ [again]: { '2026-05-09': 3600, '2026-10-05': 300 }, ...without(stats.books!, again) })
    expect(stats.books).not.toHaveProperty(emma)
  })

  it('read again in another year counts in each, in the library or removed', async () => {
    const { store, emma } = await library()
    await store.removeBooks([emma])
    const [again] = (await store.importFiles([file('Emma')])).added
    const next = new Date(2027, 1, 1).getTime()
    store.updateBook(again.id, { finished: true, finishedAt: next })
    const years = (): number[] => finishedTimeline(store.getState().books.filter((b) => b.finished), store.getState().removedRead).flatMap((g) => [...g.books, ...g.removed].map(() => g.year!))
    expect(years()).toEqual([2027, 2026])
    await store.removeBooks([again.id])
    store.flushLibrary()
    expect(years()).toEqual([2027, 2026])
    expect(reopened().getState().removedRead.map((b) => b.finishedAt).sort()).toEqual([DAY, next])
  })

  it('back under its own id, unfinished or read in another year, leaves the record and its time be', async () => {
    const { store, emma } = await library()
    store.flushLibrary()
    const other = join(dir, 'other')
    cpSync(root, other, { recursive: true })
    await store.removeBooks([emma])
    // (the library of a PC that had sync off: the book is there still, marked as unread)
    const theirs = new LibraryStore(other, 'en')
    theirs.updateBook(emma, { finished: false })
    theirs.flushLibrary()
    store.mergeFrom(other, { takeSettings: false })
    expect(store.getBook(emma)).toMatchObject({ finished: false })
    await store.removeBooks([emma])
    expect(counts(store.getState())).toEqual([['Emma'], 'Emma'])
    expect(store.getState().stats.books![emma]).toEqual({ '2026-05-09': 3600 })

    store.mergeFrom(other, { takeSettings: false })
    store.updateBook(emma, { finished: true, finishedAt: new Date(2027, 1, 1).getTime() })
    await store.removeBooks([emma])
    store.flushLibrary()
    const { removedRead } = reopened().getState()
    expect(removedRead.map((b) => new Date(b.finishedAt!).getFullYear()).sort()).toEqual([2026, 2027])
    expect(counts(reopened().getState())).toEqual([['Emma'], 'Emma'])
  })

  it('so is a free book, known by where it came from', async () => {
    const store = new LibraryStore(root, 'en')
    const audio = { source: 'librivox:47', title: 'Count', author: 'Dumas', tracks: [{ title: '1', url: 'https://archive.org/1.mp3' }] }
    const first = store.addStreamingAudiobook(audio)
    store.updateBook(first.id, { finished: true, finishedAt: DAY })
    await store.removeBooks([first.id])
    const again = store.addStreamingAudiobook(audio)
    expect(again.finished).toBe(false)
    expect(store.getState().removedRead.map((b) => b.id)).toEqual([first.id])
    store.updateBook(again.id, { finished: true, finishedAt: DAY })
    expect(store.getState().removedRead).toEqual([])
  })

  it('goes with the reading history when that is cleared; books in the library keep their day', async () => {
    const { store, emma, walden } = await library()
    await store.removeBooks([emma])
    store.updateBook(walden, { finished: true, finishedAt: DAY })
    store.clearStats()
    store.flushLibrary()
    expect(JSON.stringify(saved())).not.toContain('Emma')
    expect(counts(reopened().getState())).toEqual([['Walden'], undefined])
  })

  it('goes from the count and the review once the reader takes the record out', async () => {
    const { store, emma } = await library()
    await store.removeBooks([emma])
    store.forgetRead(emma)
    store.forgetRead('no-such-book')
    store.flushLibrary()
    expect(counts(reopened().getState())).toEqual([[], 'Walden'])
    expect(JSON.stringify(saved())).not.toContain('Emma')
  })

  it('is told of in the question before it is removed', () => {
    const en = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>): string => translate('en', key, vars)
    const [read, before, unread] = [{ finished: true, finishedAt: DAY }, { finished: true }, { finished: false }] as BookRecord[]
    expect(staysOnRecord([read], en)).toContain('2026')
    expect(staysOnRecord([read, before, unread], en)).toContain('those you finished')
    expect(staysOnRecord([before, unread], en)).toBeUndefined()
  })
})

describe('the records of books read, in a library other PCs share', () => {
  it('come back from 1.10 and 1.11, which write a library with what they know of it, and its settings whole', async () => {
    const { store, emma } = await library()
    await store.removeBooks([emma])
    store.flushLibrary()
    const { version, books, collections, settings, stats } = JSON.parse(readFileSync(join(root, 'library.json'), 'utf8'))
    writeFileSync(join(root, 'library.json'), JSON.stringify({ version, books, collections, settings: { ...settings, language: 'en' }, stats }))
    expect(counts(reopened().getState())).toEqual([['Emma'], 'Emma'])
  })

  it('are united when sync is turned on, and a book that is in the other library counts once', async () => {
    const { store, emma } = await library()
    await store.removeBooks([emma])
    store.flushLibrary()
    const there = new LibraryStore(join(dir, 'folder'), 'en')
    const [emmaThere, persuasion] = (await there.importFiles([file('Emma'), file('Persuasion')])).added
    for (const { id } of [emmaThere, persuasion]) there.updateBook(id, { finished: true, finishedAt: DAY })
    await there.removeBooks([persuasion.id])
    there.mergeFrom(root, { takeSettings: false })
    expect(there.getState().removedRead.map((b) => b.title)).toEqual(['Persuasion'])
    expect(counts(new LibraryStore(join(dir, 'folder'), 'en').getState())[0].sort()).toEqual(['Emma', 'Persuasion'])
    // there it isn't finished (added again by a PC on 1.11, say): what was read stays read
    there.updateBook(emmaThere.id, { finished: false })
    expect(there.getState().removedRead.map((b) => b.title).sort()).toEqual(['Emma', 'Persuasion'])
  })

  it('keep their reading time, and the same book added again has its own, when a library comes that has the old one', async () => {
    const { store, emma } = await library()
    store.flushLibrary()
    const old = join(dir, 'old')
    cpSync(root, old, { recursive: true })
    await store.removeBooks([emma])
    const again = (await store.importFiles([file('Emma')])).added[0].id
    store.addReadingTime(60, new Date(DAY), again)
    store.mergeFrom(old, { takeSettings: false })
    expect(store.getState().stats.books).toMatchObject({ [emma]: { '2026-05-09': 3600 }, [again]: { '2026-05-09': 60 } })
  })

  it('are kept over a library.json from before the book was removed, and taken with a later one', async () => {
    const { store, emma } = await library()
    store.flushLibrary()
    cpSync(root, join(dir, 'before'), { recursive: true })
    store.watchExternalChanges(() => undefined)
    await store.removeBooks([emma])
    store.flushLibrary()
    store.stopWatching()
    const withRecord = readFileSync(join(root, 'library.json'), 'utf8')
    // another PC's, which has the book still: it is no record then, and is one again after
    writeFileSync(join(root, 'library.json'), readFileSync(join(dir, 'before', 'library.json')))
    expect(store.reloadLibrary()).toBe(true)
    expect(counts(store.getState())).toEqual([['Emma'], 'Emma'])
    expect(store.getState().removedRead).toEqual([])
    writeFileSync(join(root, 'library.json'), withRecord)
    store.reloadLibrary()
    expect(counts(store.getState())).toEqual([['Emma'], 'Emma'])
    // nor does one of 1.11, which took the removal from a conflicted copy, and not the record
    const { settings, ...rest } = JSON.parse(withRecord)
    writeFileSync(join(root, 'library.json'), JSON.stringify({ ...rest, settings: { ...settings, readRecords: undefined } }))
    expect(store.reloadLibrary()).toBe(true)
    expect(counts(store.getState())).toEqual([['Emma'], 'Emma'])
  })

  it('a restored backup has them as it had them, whatever was taken out or read since', async () => {
    const { store, emma, walden } = await library()
    await store.removeBooks([emma])
    store.flushLibrary()
    const backup = join(dir, 'backup')
    mkdirSync(backup)
    for (const { name, data, file: from } of store.backupSources(true)) cpOrWrite(join(backup, name), data, from)
    store.forgetRead(emma)
    store.updateBook(walden, { finished: true, finishedAt: DAY })
    await store.removeBooks([walden])
    store.flushLibrary()
    const restored = new LibraryStore(backup, 'en')
    restored.restoredOver(store)
    expect(restored.getState().removedRead.map((b) => b.title)).toEqual(['Emma'])
    // (and another PC, which has the library as it was before the restore, doesn't undo it)
    restored.mergeFrom(root, { takeSettings: false })
    expect(restored.getState().removedRead.map((b) => b.title)).toEqual(['Emma'])
    expect(restored.getBook(walden)).toMatchObject({ finished: false })
  })

  function cpOrWrite(to: string, data?: Buffer, from?: string): void {
    mkdirSync(join(to, '..'), { recursive: true })
    if (data) writeFileSync(to, data)
    else cpSync(from!, to)
  }
})

describe('records from a library.json', () => {
  const isId = (id: unknown): boolean => /^[a-z]+$/.test(String(id))
  const record = { title: 'Emma', author: '', format: 'epub', hash: 'h', finishedAt: 5, at: 7 } as const

  it('hold only what is a record', () => {
    const since = Date.now() - 1000
    const value = {
      emma: { ...record, title: 'E'.repeat(900), secret: 1, format: 'exe', source: 3 },
      'no id': record,
      untitled: { ...record, title: '' },
      undated: { ...record, finishedAt: '5' },
      never: { ...record, finishedAt: 9e15 },
      nothing: null,
      out: { at: since + 500, out: true, title: 'Gone' },
      longout: { at: since - 500, out: true }
    }
    expect(parseReadRecords(value, isId, since)).toEqual({
      emma: { title: 'E'.repeat(300), author: '', format: 'epub', hash: 'h', finishedAt: 5, at: 7 },
      out: { at: since + 500, out: true }
    })
    for (const none of [undefined, null, 'x', 3]) expect(parseReadRecords(none, isId, 0)).toEqual({})
  })

  it('are gone through once, however many books are removed: thousands at a time keep nobody waiting', () => {
    const books = (from: number): BookRecord[] => Array.from({ length: 3000 }, (_, i) => ({ id: `b${from + i}`, title: 'T', author: '', format: 'epub', hash: `h${i}`, finished: true, finishedAt: 5 + from, edited: { finished: 9 } }) as unknown as BookRecord)
    const records: ReadRecords = {}
    const start = process.cpuUsage()
    expect(noteRemoved(records, books(0))).toEqual([])
    // (the same ones, read again that year)
    expect(noteRemoved(records, books(3000))).toHaveLength(3000)
    expect(workSince(start)).toBeLessThan(500)
    expect(removedRead(records, [])).toHaveLength(3000)
  })

  it('of two PCs: what was written down later; a book removed on both counts once', () => {
    const out = { at: 9, out: true } as const
    expect(bothRecords({ a: { ...record } }, { a: out })).toEqual({ a: out })
    expect(bothRecords({ a: out }, { a: { ...record } })).toEqual({ a: out })
    const both: ReadRecords = { a: { ...record }, b: { ...record }, c: { ...record, hash: 'other' } }
    expect(removedRead(both, []).map((b) => b.id)).toEqual(['a', 'c'])
    const [day, next] = [new Date(2026, 11, 31).getTime(), new Date(2027, 0, 1).getTime()]
    expect(removedRead({ a: { ...record, finishedAt: day }, b: { ...record, finishedAt: next } }, []).map((b) => b.id)).toEqual(['a', 'b'])
  })
})
