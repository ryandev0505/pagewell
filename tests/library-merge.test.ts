import { describe, expect, it } from 'vitest'
import {
  conflictCopyOf,
  LibraryFile,
  mergeLibraries,
  mergeTombstones,
  nextLineage,
  parseLineage,
  parseTombstones,
  Tombstones,
  versionsToForget,
  withoutRemoved
} from '../src/main/library-merge'
import { BookRecord, Collection, DEFAULT_SETTINGS } from '../src/shared/types'

const book = (id: string, more: Partial<BookRecord> = {}): BookRecord =>
  ({ id, title: id, author: '', format: 'epub', fileName: `${id}.epub`, addedAt: 1, progress: 0, finished: false, wantToRead: false, order: 0, ...more }) as BookRecord
const shelf = (id: string, bookIds: string[], more: Partial<Collection> = {}): Collection => ({ id, name: id, bookIds, createdAt: 1, ...more })
const lib = (books: BookRecord[], collections: Collection[] = [], more: Partial<LibraryFile> = {}): LibraryFile => ({
  version: 1,
  books,
  collections,
  settings: { ...DEFAULT_SETTINGS },
  stats: { days: {} },
  ...more
})
const none = (): Tombstones => ({ books: {}, collections: {} })
const ids = (file: LibraryFile): string[] => file.books.map((b) => b.id).sort()
const merge = (base: LibraryFile, ours: LibraryFile, theirs: LibraryFile, tombs = none()): LibraryFile =>
  mergeLibraries(structuredClone(base), structuredClone(ours), structuredClone(theirs), tombs)

describe('mergeLibraries', () => {
  const base = lib([book('a'), book('b')], [shelf('s', ['a'])])

  it("keeps both PCs' new books and collections: none is removed for being missing from a copy", () => {
    const ours = lib([book('a'), book('b'), book('mine')], [shelf('s', ['a']), shelf('made here', [])])
    const theirs = lib([book('a'), book('theirs')], [shelf('made there', [])])
    const merged = merge(base, ours, theirs)
    expect(ids(merged)).toEqual(['a', 'b', 'mine', 'theirs'])
    expect(merged.collections.map((c) => c.id).sort()).toEqual(['made here', 'made there', 's'])
  })

  it('removes a book or a collection only by its tombstone, from either copy, and from collections', () => {
    const tombs: Tombstones = { books: { b: 5 }, collections: { s: 6 } }
    const merged = merge(base, lib([book('a'), book('b')], [shelf('s', ['a', 'b']), shelf('t', ['b', 'a'])]), lib([book('a'), book('b')]), tombs)
    expect(ids(merged)).toEqual(['a'])
    expect(merged.collections).toEqual([shelf('t', ['a'])])
  })

  it('takes each field changed on either PC since their common ancestor; this PC wins where both changed it', () => {
    const ours = lib([book('a', { title: 'Renamed here', wantToRead: true }), book('b')])
    const theirs = lib([book('a', { title: 'Renamed there', finished: true }), book('b', { author: 'Set there' })])
    const merged = merge(base, ours, theirs)
    expect(merged.books.find((b) => b.id === 'a')).toMatchObject({ title: 'Renamed here', wantToRead: true, finished: true })
    expect(merged.books.find((b) => b.id === 'b')).toMatchObject({ author: 'Set there' })
  })

  it('takes the later place read, by placeAt; with none, as 1.10 leaves it, the field merge decides', () => {
    const ours = lib([book('a', { progress: 0.2, placeAt: 100 }), book('b', { progress: 0.3 })])
    const theirs = lib([book('a', { progress: 0.6, placeAt: 200 }), book('b', { progress: 0.9 })])
    const merged = merge(lib([book('a'), book('b', { progress: 0.3 })]), ours, theirs)
    expect(merged.books.find((b) => b.id === 'a')).toMatchObject({ progress: 0.6, placeAt: 200 })
    expect(merged.books.find((b) => b.id === 'b')).toMatchObject({ progress: 0.9 })
    // (and the later of two openings)
    expect(merge(base, lib([book('a', { lastOpenedAt: 9 }), book('b')]), lib([book('a', { lastOpenedAt: 7 }), book('b')])).books[0].lastOpenedAt).toBe(9)
  })

  it("keeps a PC's reordering whole (1.10 numbers every book anew), with a book added on the other", () => {
    const ordered = lib([book('a', { order: 0 }), book('b', { order: 1 })])
    const reordered = lib([book('a', { order: 1 }), book('b', { order: 0 })])
    const added = lib([book('a', { order: 0 }), book('b', { order: 1 }), book('new', { order: -1 })])
    for (const merged of [merge(ordered, reordered, added), merge(ordered, added, reordered)]) {
      const order = Object.fromEntries(merged.books.map((b) => [b.id, b.order]))
      expect(order).toEqual({ a: 1, b: 0, new: -1 })
    }
  })

  it("merges a collection's books and the settings, each change on its own", () => {
    const start = lib([book('a'), book('b'), book('c')], [shelf('s', ['a', 'b'])])
    const ours = lib(start.books, [shelf('s', ['a', 'b', 'c'])], { settings: { ...DEFAULT_SETTINGS, librarySort: 'title' } })
    const theirs = lib(start.books, [shelf('s', ['b'], { name: 'Renamed' })], { settings: { ...DEFAULT_SETTINGS, libraryView: 'list' } })
    const merged = merge(start, ours, theirs)
    expect(merged.collections).toEqual([shelf('s', ['b', 'c'], { name: 'Renamed' })])
    expect(merged.settings).toMatchObject({ librarySort: 'title', libraryView: 'list' })
  })

  it('merges the settings field by field inside the reader settings, goals and a type style’s layout', () => {
    const settings = structuredClone(DEFAULT_SETTINGS)
    const start = lib([], [], { settings })
    const ours = lib([], [], {
      settings: { ...settings, reader: { ...settings.reader, fontSize: 120, customizations: { book: { lineHeight: 1.8 } as never } }, goals: { ...settings.goals, dailyMinutes: 45 } }
    })
    const theirs = lib([], [], {
      settings: { ...settings, reader: { ...settings.reader, paper: 'kraft', customizations: { book: { fontFamily: 'Georgia' } as never } }, goals: { ...settings.goals, enabled: !settings.goals.enabled } }
    })
    for (const merged of [merge(start, ours, theirs), merge(start, theirs, ours)]) {
      expect(merged.settings.reader).toMatchObject({ fontSize: 120, paper: 'kraft', customizations: { book: { lineHeight: 1.8, fontFamily: 'Georgia' } } })
      expect(merged.settings.goals).toMatchObject({ dailyMinutes: 45, enabled: !settings.goals.enabled })
    }
    // a window's place and size are one thing
    const moved = lib([], [], { settings: { ...settings, readerBounds: { x: 100, y: 100, width: 800, height: 600 } } })
    const sized = lib([], [], { settings: { ...settings, readerBounds: { x: 0, y: 0, width: 1200, height: 900 } } })
    const before = lib([], [], { settings: { ...settings, readerBounds: { x: 0, y: 0, width: 800, height: 600 } } })
    expect(merge(before, moved, sized).settings.readerBounds).toEqual({ x: 100, y: 100, width: 800, height: 600 })
  })

  it("changes this PC's book records in place, for code that holds one", () => {
    const ours = lib([book('a'), book('b')])
    const held = ours.books[0]
    const merged = mergeLibraries(base, ours, lib([book('a', { author: 'There' }), book('b')]), none())
    expect(merged.books[0]).toBe(held)
    expect(held.author).toBe('There')
  })

  describe('a restore from a backup', () => {
    const restored = lib([book('a'), book('old')], [], { restoredAt: 500 })

    it('is taken whole from a copy restored later, but for what was removed after it', () => {
      const merged = merge(base, lib([book('a'), book('b'), book('new')]), restored, { books: { old: 600, b: 400 }, collections: {} })
      expect(ids(merged)).toEqual(['a'])
      expect(merged.restoredAt).toBe(500)
    })

    it('is not undone by a copy Pagewell made before it, and 1.10 (no lineage) is still merged', () => {
      const stale = lib([book('a'), book('b'), book('new')], [], { sync: { id: 'w1', from: [] } })
      expect(ids(merge(restored, restored, stale))).toEqual(['a', 'old'])
      const by110 = lib([book('a'), book('old', { title: 'Renamed on 1.10' })])
      expect(merge(restored, restored, by110).books.find((b) => b.id === 'old')?.title).toBe('Renamed on 1.10')
    })

    it("keeps the library file's own mark, not tombstones.json's, which can come first", () => {
      const merged = merge(base, base, base, { restoredAt: 500, books: {}, collections: {} })
      expect(merged.restoredAt).toBeUndefined()
    })
  })
})

describe('tombstones', () => {
  it('keep the later time of each removal, and none from before the last restore', () => {
    const a: Tombstones = { books: { x: 10, y: 50 }, collections: { c: 70 } }
    const b: Tombstones = { restoredAt: 40, books: { x: 30, z: 60 }, collections: {} }
    expect(mergeTombstones(a, b)).toEqual({ restoredAt: 40, books: { y: 50, z: 60 }, collections: { c: 70 } })
    expect(mergeTombstones(b, a)).toEqual(mergeTombstones(a, b))
  })

  it('take from a file only what is a tombstone', () => {
    expect(parseTombstones({ restoredAt: 'x', books: { ok: 5, '../x': 6, bad: 'y' }, collections: [1] })).toEqual({ books: { ok: 5 }, collections: {} })
    expect(parseTombstones(null)).toEqual({ books: {}, collections: {} })
  })

  it('leave out of a library what was removed, and it from collections', () => {
    const file = lib([book('a'), book('b')], [shelf('s', ['a', 'b'])])
    expect(withoutRemoved(file, { books: { b: 1 }, collections: {} }).collections).toEqual([shelf('s', ['a'])])
  })
})

describe('lineage and the versions kept', () => {
  it('takes a sound lineage only', () => {
    expect(parseLineage({ id: 'w2', from: ['w1', 5, '../x'] })).toEqual({ id: 'w2', from: ['w1'] })
    expect(parseLineage({ id: '', from: [] })).toBeUndefined()
    expect(nextLineage('w3', 5, ['w2', 'w1'], ['x1', 'w1'])).toEqual({ id: 'w3', at: 5, from: ['w2', 'w1', 'x1'] })
    expect(parseLineage({ id: 'w2', at: 7, from: [] })).toEqual({ id: 'w2', at: 7, from: [] })
  })

  it('keeps the newest 12 versions within 25 MB, forgetting the oldest first', () => {
    const versions = Array.from({ length: 15 }, (_, i) => ({ key: `v${i}`, bytes: 1_000 }))
    expect(versionsToForget(versions)).toEqual(['v2', 'v1', 'v0'])
    const big = [{ key: 'old', bytes: 1 }, { key: 'huge', bytes: 20 * 1024 * 1024 }, { key: 'mid', bytes: 4 * 1024 * 1024 }, { key: 'new', bytes: 2 * 1024 * 1024 }]
    // (the old small one goes too: once one doesn't fit, all before it do)
    expect(versionsToForget(big)).toEqual(['huge', 'old'])
  })
})

describe('the copies cloud clients keep of a file two PCs changed at once', () => {
  const id = '0b6a6d1e-3c2f-4a5b-9e8d-7c6b5a4f3e2d'
  it('are found by the names OneDrive, Dropbox and Google Drive give them, and names like them', () => {
    for (const name of [
      // OneDrive: "-<computer name>" before the extension (its case can change)
      'library-DESKTOP-1A2B3C4.json',
      'library-KenLap10.JSON',
      'library-DESKTOP-1A2B3C4-2.json',
      // Dropbox: "(<user>'s conflicted copy <date>)"
      "library (PC-B's conflicted copy 2026-12-20).json",
      "library (PC-B's conflicted copy 2026-12-20 (1)).json",
      // Google Drive: a number
      'library (1).json',
      // others: a separator, then anything
      'library_conflict-20261220.json',
      'library.sync-conflict-20261220-101010-ABCDEFG.json'
    ]) {
      expect(conflictCopyOf(name), name).toEqual({ file: 'library' })
    }
    expect(conflictCopyOf('tombstones-DESKTOP-1A2B3C4.json')).toEqual({ file: 'tombstones' })
    expect(conflictCopyOf(`${id}-DESKTOP-1A2B3C4.json`)).toEqual({ file: 'data', id })
    expect(conflictCopyOf(`${id.toUpperCase()} (1).json`)).toEqual({ file: 'data', id })
    expect(conflictCopyOf(`${id} (PC-B's conflicted copy 2026-12-20).json`)).toEqual({ file: 'data', id })
  })

  it("never are the library's own files, nor its .bak, temp or set-aside ones", () => {
    for (const name of [
      'library.json',
      'library.json.bak',
      'library.json.1234-ab12cd34.tmp',
      'library.json.corrupt-1766000000000',
      'librarything.json',
      'tombstones.json',
      `${id}.json`,
      `${id}.json.bak`,
      `${id}.json.1234-ab12cd34.tmp`,
      'notes-DESKTOP.json'
    ]) {
      expect(conflictCopyOf(name), name).toBeNull()
    }
  })
})
