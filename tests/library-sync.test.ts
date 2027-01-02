import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LibraryStore } from '../src/main/library-store'
import type { Annotation, BookData } from '../src/shared/types'

let pcA: string
let pcB: string
let src: string

beforeEach(() => {
  pcA = mkdtempSync(join(tmpdir(), 'pagewell-a-'))
  pcB = mkdtempSync(join(tmpdir(), 'pagewell-b-'))
  src = mkdtempSync(join(tmpdir(), 'pagewell-src-'))
})
afterEach(() => {
  for (const d of [pcA, pcB, src]) rmSync(d, { recursive: true, force: true })
})

function file(name: string, content: string): string {
  const p = join(src, name)
  writeFileSync(p, content)
  return p
}

const waitFor = async (check: () => boolean, ms = 4000): Promise<void> => {
  const end = Date.now() + ms
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 50))
  }
}

describe('library folder sync', () => {
  it('merging into an empty folder copies books, data, collections, stats and settings', async () => {
    const local = new LibraryStore(pcA)
    const { added } = await local.importFiles([file('One.epub', 'one'), file('Two.epub', 'two')])
    const c = local.createCollection('Favourites', [added[0].id])
    local.saveBookData(added[0].id, { location: 'epubcfi(/6/4!/4/2)', progress: 0.3 })
    local.addReadingTime(120, new Date(2026, 10, 1))
    local.updateSettings({ language: 'en' })
    local.flushAll()

    const cloud = new LibraryStore(pcB)
    expect(cloud.isEmpty).toBe(true)
    expect(cloud.mergeFrom(pcA, { takeSettings: cloud.isEmpty })).toBe(2)
    cloud.flushAll()

    const reopened = new LibraryStore(pcB)
    const state = reopened.getState()
    expect(state.books.map((b) => b.title).sort()).toEqual(['One', 'Two'])
    expect(existsSync(join(pcB, 'books', added[0].fileName))).toBe(true)
    expect(reopened.getBookData(added[0].id).location).toBe('epubcfi(/6/4!/4/2)')
    expect(state.collections.find((x) => x.id === c.id)?.bookIds).toEqual([added[0].id])
    expect(state.stats.days['2026-11-01']).toBe(120)
    expect(state.settings.language).toBe('en')
  })

  for (const finishedHere of [true, false]) {
    it(`a book finished ${finishedHere ? 'in the folder' : 'on this PC'}, and opened since on the other, is finished still`, async () => {
      const [first, second] = [new LibraryStore(pcA), new LibraryStore(pcB)]
      const ids: string[] = []
      for (const store of [first, second]) ids.push((await store.importFiles([file('Shared.epub', 'same-bytes')])).added[0].id)
      const [pc, folder] = [{ store: first, id: ids[0] }, { store: second, id: ids[1] }]
      const [reader, other] = finishedHere ? [folder, pc] : [pc, folder]
      reader.store.updateBook(reader.id, { finished: true, finishedAt: 5, lastOpenedAt: 5 })
      other.store.updateBook(other.id, { lastOpenedAt: 10, progress: 0.1 })
      first.flushAll()
      second.mergeFrom(pcA, { takeSettings: false })
      expect(second.getBook(ids[1])).toMatchObject({ finished: true, finishedAt: 5, lastOpenedAt: 10, progress: 0.1 })
    })
  }

  it('joining an existing synced library dedupes the same file and keeps the other side settings', async () => {
    const a = new LibraryStore(pcA)
    await a.importFiles([file('Shared.epub', 'same-bytes'), file('OnlyA.epub', 'a-bytes')])
    a.updateSettings({ language: 'en' })
    a.flushAll()
    const b = new LibraryStore(pcB)
    const { added } = await b.importFiles([file('Shared copy.epub', 'same-bytes')])
    b.updateBook(added[0].id, { lastOpenedAt: 10, progress: 0.1 })
    b.flushAll()

    // PC A joins B's library: the shared book is not duplicated
    expect(b.mergeFrom(pcA, { takeSettings: b.isEmpty })).toBe(1)
    const titles = b.getState().books.map((x) => x.title).sort()
    expect(titles).toEqual(['OnlyA', 'Shared copy'])
    expect(b.getState().settings.language).not.toBe('en')
  })

  it('a book opened later on the other side brings its reading state; newer data file wins', async () => {
    const a = new LibraryStore(pcA)
    const { added } = await a.importFiles([file('Book.epub', 'bytes')])
    a.flushAll()
    const b = new LibraryStore(pcB)
    b.mergeFrom(pcA, { takeSettings: true })
    b.flushAll()
    const id = added[0].id

    // later, on A: further along and more recently opened
    a.updateBook(id, { progress: 0.8, lastOpenedAt: Date.now() + 1000 })
    a.saveBookData(id, { location: 'later' })
    a.flushAll()
    // make A's data file definitely newer
    await new Promise((r) => setTimeout(r, 30))
    writeFileSync(join(pcA, 'data', `${id}.json`), readFileSync(join(pcA, 'data', `${id}.json`)))

    b.mergeFrom(pcA, { takeSettings: false })
    expect(b.getBook(id)?.progress).toBe(0.8)
    expect(b.getBookData(id).location).toBe('later')
  })

  it('reloads library.json and book data written by another PC, but not its own writes', async () => {
    const pc1 = new LibraryStore(pcA)
    const { added } = await pc1.importFiles([file('Book.epub', 'bytes')])
    pc1.flushAll()
    const id = added[0].id
    const changes: { library: boolean; bookId?: string }[] = []
    pc1.watchExternalChanges((c) => changes.push(c))
    try {
      // own write: ignored
      pc1.updateBook(id, { title: 'Renamed here' })
      pc1.flushLibrary()
      await new Promise((r) => setTimeout(r, 700))
      expect(changes).toEqual([])

      // "another PC" (a second process on the same synced folder)
      const pc2 = new LibraryStore(pcA)
      pc2.updateBook(id, { title: 'Renamed elsewhere' })
      pc2.addReadingTime(30, new Date(2026, 10, 2))
      pc2.flushLibrary()
      await waitFor(() => changes.some((c) => c.library))
      expect(pc1.getBook(id)?.title).toBe('Renamed elsewhere')

      pc2.saveBookData(id, { bookmarks: [{ id: 'b1', cfi: 'x', excerpt: 'p. 3', createdAt: 1 }] })
      pc2.flushAll()
      await waitFor(() => changes.some((c) => c.bookId === id))
      expect(pc1.getBookData(id).bookmarks).toHaveLength(1)
    } finally {
      pc1.stopWatching()
    }
  })

  it('reading time from both PCs is kept on reload (max per day)', async () => {
    const pc1 = new LibraryStore(pcA)
    pc1.addReadingTime(500, new Date(2026, 10, 3))
    pc1.flushLibrary()
    // another PC wrote the file with fewer seconds for that day and a new day
    const file = join(pcA, 'library.json')
    const json = JSON.parse(readFileSync(file, 'utf8'))
    json.stats.days['2026-11-03'] = 200
    json.stats.days['2026-11-04'] = 60
    writeFileSync(file, JSON.stringify(json))
    expect(pc1.reloadLibrary()).toBe(true)
    expect(pc1.getState().stats.days['2026-11-03']).toBe(500)
    expect(pc1.getState().stats.days['2026-11-04']).toBe(60)
  })
})

it('the reader is told once that a name can be pressed, though another PC saves the settings it had before', () => {
  const pc1 = new LibraryStore(pcA)
  pc1.updateSettings({ language: 'en' })
  pc1.flushLibrary()
  const before = readFileSync(join(pcA, 'library.json'), 'utf8')
  expect(pc1.updateSettings({ peopleHinted: true }).peopleHinted).toBe(true)
  expect(pc1.updateSettings({ peopleHinted: 'no' as never }).peopleHinted).toBe(true)
  pc1.flushLibrary()
  expect(new LibraryStore(pcA).getState().settings.peopleHinted).toBe(true)
  writeFileSync(join(pcA, 'library.json'), before)
  expect(pc1.reloadLibrary()).toBe(true)
  expect(pc1.getState().settings.peopleHinted).toBe(true)
})

it('what the reader was told or asked once is so for a library that is restored, and one that is merged, either way round', () => {
  const told = (store: LibraryStore): unknown[] => [store.getState().settings.peopleHinted, store.getState().settings.ratingAsked]
  const pc = new LibraryStore(pcA)
  pc.updateSettings({ peopleHinted: true, ratingAsked: true })
  pc.flushLibrary()
  // (a backup from before)
  const restored = new LibraryStore(pcB)
  restored.restoredOver(pc)
  expect(told(restored)).toEqual([true, true])
  for (const takeSettings of [true, false]) {
    for (const [into, from] of [[src, pcA], [pcA, src]]) {
      rmSync(src, { recursive: true, force: true })
      mkdirSync(src)
      new LibraryStore(src).updateSettings({ language: 'en' })
      const merged = new LibraryStore(into)
      merged.updateSettings({ librarySort: 'title' })
      const other = new LibraryStore(from)
      other.createCollection('One')
      other.flushLibrary()
      merged.mergeFrom(from, { takeSettings })
      expect(told(merged)).toEqual([true, true])
    }
  }
  // (or another PC was, as a change made here waits to be written)
  const [here, there] = [new LibraryStore(pcB), new LibraryStore(pcB)]
  for (const store of [here, there]) store.watchExternalChanges(() => undefined)
  here.updateSettings({ peopleHinted: false, ratingAsked: false })
  here.flushLibrary()
  there.reloadLibrary()
  here.createCollection('Here')
  there.updateSettings({ peopleHinted: true, ratingAsked: true })
  there.flushLibrary()
  here.flushLibrary()
  for (const store of [here, there]) store.stopWatching()
  expect(told(new LibraryStore(pcB))).toEqual([true, true])
})

describe('what another PC saves in the moment an edit made here waits to be written', () => {
  const note = (id: string): Annotation => ({ id, color: 'yellow', cfi: `epubcfi(/6/8!/4/${id.length}${id.charCodeAt(0)}/1:0)`, text: `words of ${id}`, createdAt: 1, updatedAt: 1 })
  /** The library both have open, with two books, two shelves and a highlight. */
  async function open(): Promise<{ here: LibraryStore; there: () => LibraryStore; told: string[]; one: string; two: string }> {
    const here = new LibraryStore(pcA)
    const { added } = await here.importFiles([file('One.epub', 'one'), file('Two.epub', 'two')])
    const [one, two] = added.map((b) => b.id)
    here.createCollection('Kept', [one])
    here.createCollection('Deleted here', [one])
    here.saveBookData(one, { annotations: [note('old'), note('deleted here')] })
    here.flushAll()
    const told: string[] = []
    here.watchExternalChanges((change) => told.push(change.bookId ?? 'library'))
    return { here, there: () => new LibraryStore(pcA), told, one, two }
  }

  it('is not written over: a book, a shelf, a book put on a shelf, a finished mark', async () => {
    const { here, there, told, one, two } = await open()
    // the edit here, which waits a quarter of a second
    here.updateBook(one, { title: 'Renamed here' })
    here.deleteCollection(here.getState().collections[1].id)
    const other = there()
    const { added } = await other.importFiles([file('Three.epub', 'three')])
    other.createCollection('Made there', [two])
    other.addToCollection(other.getState().collections[0].id, [two])
    other.updateBook(two, { finished: true, finishedAt: 7 })
    other.flushAll()
    here.flushLibrary()
    here.stopWatching()
    for (const { books, collections } of [here.getState(), new LibraryStore(pcA).getState()]) {
      expect(books.map((b) => b.title).sort()).toEqual(['Renamed here', 'Three', 'Two'])
      expect(books.find((b) => b.id === two)).toMatchObject({ finished: true, finishedAt: 7 })
      expect(collections.map((c) => [c.name, c.bookIds])).toEqual([
        ['Kept', [one, two]],
        ['Made there', [two]]
      ])
    }
    expect(added).toHaveLength(1)
    expect(told).toContain('library')
  })

  it('is not written over: a title, a shelf’s name, a place changed there; what is changed here after that is the later', async () => {
    const { here, there, told, one, two } = await open()
    here.saveBookData(one, { location: 'where it opened', progress: 0 })
    here.flushAll()
    const other = there()
    const [kept] = other.getState().collections
    // (what waits here: other things, but for one title)
    here.updateBook(one, { title: 'Renamed here first', wantToRead: true })
    here.saveBookData(one, { annotations: [note('here')] })
    await new Promise((resolve) => setTimeout(resolve, 5))
    other.updateBook(one, { title: 'Renamed there last' })
    other.updateBook(two, { title: 'Renamed there' })
    other.renameCollection(kept.id, 'Named there')
    other.saveBookData(one, { location: 'read on there', progress: 0.5 })
    other.addReadingTime(60, new Date(2026, 11, 24, 9), two)
    other.flushAll()
    here.flushAll()
    for (const store of [here, new LibraryStore(pcA)]) {
      expect(store.getBook(one)).toMatchObject({ title: 'Renamed there last', wantToRead: true, progress: 0.5 })
      expect(store.getBook(two)!.title).toBe('Renamed there')
      expect(store.getState().collections.find((c) => c.id === kept.id)!.name).toBe('Named there')
      expect(store.getBookData(one)).toMatchObject({ location: 'read on there', progress: 0.5 })
      expect(store.getBookData(one).annotations.map((a) => a.id)).toContain('here')
      expect(store.getState().stats.books?.[two]).toEqual({ '2026-12-24': 60 })
    }
    expect(told).toEqual(expect.arrayContaining(['library', one]))
    // the other way round
    const again = there()
    again.updateBook(one, { title: 'Renamed there, before' })
    again.saveBookData(one, { location: 'before', progress: 0.6 })
    again.flushAll()
    await new Promise((resolve) => setTimeout(resolve, 5))
    here.updateBook(one, { title: 'Renamed here last' })
    here.saveBookData(one, { location: 'read on here', progress: 0.7 })
    here.updateProgress(one, 0.7)
    here.flushAll()
    here.stopWatching()
    for (const store of [here, new LibraryStore(pcA)]) {
      expect(store.getBook(one)).toMatchObject({ title: 'Renamed here last', progress: 0.7 })
      expect(store.getBookData(one)).toMatchObject({ location: 'read on here', progress: 0.7 })
    }
  })

  it('is not written over: a note changed there, or a highlight deleted, as a page is turned here', async () => {
    const { here, there, one } = await open()
    here.saveBookData(one, { annotations: [note('old'), note('gone there'), note('both'), note('put back there')], location: 'where it opened', progress: 0 })
    here.flushAll()
    const other = there()
    other.watchExternalChanges(() => undefined)
    const changed = (id: string, more: Partial<Annotation>): Annotation => ({ ...note(id), updatedAt: Date.now(), ...more })
    here.saveBookData(one, { location: 'turned to here', progress: 0.2 })
    here.saveBookData(one, { annotations: [note('old'), note('gone there'), changed('both', { color: 'blue' }), note('put back there')] })
    other.saveBookData(one, { annotations: [changed('old', { note: 'written there' }), changed('both', { note: 'written there too' }), note('put back there')], removedNotes: { 'gone there': Date.now(), 'put back there': Date.now() } })
    other.flushAll()
    other.stopWatching()
    here.flushAll()
    here.stopWatching()
    for (const store of [here, new LibraryStore(pcA)]) {
      const { annotations, location } = store.getBookData(one)
      expect(location).toBe('turned to here')
      expect(annotations.map((a) => [a.id, a.note]).sort()).toEqual([['both', 'written there too'], ['old', 'written there'], ['put back there', undefined]])
    }
  })

  it('is not written over by a book that is only opened: its place is the one it had', async () => {
    const { here, there, one } = await open()
    here.saveBookData(one, { location: 'left at', progress: 0.3 })
    here.flushAll()
    const other = there()
    here.saveBookData(one, { location: 'left at', progress: 0.3 })
    other.saveBookData(one, { annotations: [note('there')] })
    other.flushAll()
    // (nothing waits to be written: what comes is taken whole)
    expect(here.reloadBookData(one)).toBe(true)
    here.stopWatching()
    expect(here.getBookData(one).annotations.map((a) => a.id)).toEqual(['there'])
  })

  it('leaves the library showing how far the place here is, though the other PC opened the book later', async () => {
    const { here, there, one, two } = await open()
    const other = there()
    here.saveBookData(one, { location: 'read on here', progress: 0.8 })
    here.updateProgress(one, 0.8)
    here.flushBookData(one)
    other.updateBook(one, { lastOpenedAt: Date.now() + 1000, progress: 0.2 })
    other.flushLibrary()
    here.updateBook(two, { wantToRead: true })
    here.flushLibrary()
    here.stopWatching()
    for (const store of [here, new LibraryStore(pcA)]) expect(store.getBook(one)!.progress).toBe(0.8)
  })

  it('is not written over: a highlight; one deleted here stays deleted', async () => {
    const { here, there, told, one } = await open()
    here.saveBookData(one, { annotations: [note('old'), note('here')] })
    const other = there()
    other.saveBookData(one, { annotations: [...other.getBookData(one).annotations, note('there')], bookmarks: [{ id: 'b', cfi: 'epubcfi(/6/2)', createdAt: 1 }] as BookData['bookmarks'] })
    other.flushAll()
    here.flushBookData(one)
    here.stopWatching()
    for (const store of [here, new LibraryStore(pcA)]) {
      expect(store.getBookData(one).annotations.map((a) => a.id).sort()).toEqual(['here', 'old', 'there'])
      expect(store.getBookData(one).bookmarks).toHaveLength(1)
    }
    expect(told).toContain(one)
  })

  it('an edit that could not be saved is not lost to it either, and is saved with it later', async () => {
    const { here, there, one, two } = await open()
    // (nothing can be written: the drive is full, say)
    mkdirSync(join(pcA, 'library.json.tmp'))
    here.updateBook(one, { title: 'Renamed here' })
    here.flushLibrary()
    expect(here.getHealth().saveFailure).toBeDefined()
    rmSync(join(pcA, 'library.json.tmp'), { recursive: true })
    const other = there()
    await other.importFiles([file('Three.epub', 'three')])
    other.updateBook(two, { title: 'Renamed there' })
    other.flushAll()
    here.reloadLibrary()
    expect(here.getBook(one)!.title).toBe('Renamed here')
    expect(here.retrySave()).toBe(true)
    here.stopWatching()
    const titles = new LibraryStore(pcA).getState().books.map((b) => b.title)
    expect(titles).toContain('Renamed here')
    expect(titles).toContain('Renamed there')
    expect(titles).toContain('Three')
  })

  it('the first highlights of a book, made on both PCs, are all kept', async () => {
    const { here, there, two } = await open()
    here.saveBookData(two, { annotations: [note('here')] })
    const other = there()
    other.saveBookData(two, { annotations: [note('there')] })
    other.flushAll()
    here.flushBookData(two)
    here.stopWatching()
    expect(new LibraryStore(pcA).getBookData(two).annotations.map((a) => a.id).sort()).toEqual(['here', 'there'])
  })

  it('is not written over by the last save, once the folder is no longer watched', async () => {
    const { here, there, one } = await open()
    here.stopWatching()
    const other = there()
    await other.importFiles([file('Three.epub', 'three')])
    other.saveBookData(one, { annotations: [note('there')] })
    other.flushAll()
    // (the app quits: all is saved once more)
    here.flushAll()
    expect(new LibraryStore(pcA).getState().books.map((b) => b.title)).toContain('Three')
    expect(new LibraryStore(pcA).getBookData(one).annotations.map((a) => a.id)).toEqual(['there'])
  })

  it('a book removed here meanwhile stays removed', async () => {
    const { here, there, one, two } = await open()
    await here.removeBooks([one])
    const other = there()
    other.updateBook(two, { title: 'Renamed there' })
    other.flushAll()
    here.flushLibrary()
    here.stopWatching()
    expect(new LibraryStore(pcA).getState().books.map((b) => b.id)).toEqual([two])
  })
})

describe('turning sync on where both libraries have the book', () => {
  const mark = (id: string, more: Partial<Annotation> = {}): Annotation => ({ id, color: 'yellow', cfi: `epubcfi(/6/4!/4/${id})`, text: `words of ${id}`, createdAt: 1, updatedAt: 1, ...more })
  const dataFile = (root: string, id: string): string => join(root, 'data', `${id}.json`)
  const onDisk = (root: string, id: string): BookData => JSON.parse(readFileSync(dataFile(root, id), 'utf8'))
  /** When a data file was last changed, which decides whose zoom, say, is kept; and the place, where no time of its own does. */
  const changed = (root: string, id: string, minute: number): void => utimesSync(dataFile(root, id), 1_700_000_000 + minute * 60, 1_700_000_000 + minute * 60)
  /** When the reader went to the place in it; undefined: an older version saved it, with no time. */
  const placed = (root: string, id: string, minute?: number): void => writeFileSync(dataFile(root, id), JSON.stringify({ ...onDisk(root, id), placeAt: minute && (1_700_000_000 + minute * 60) * 1000 }))

  /** A library with the one file (each library has its own id for it) and this data of it, last changed at `minute`. */
  async function library(root: string, data: Partial<BookData> | null, minute: number, bytes = 'the same file'): Promise<string> {
    const store = new LibraryStore(root)
    const { added } = await store.importFiles([file('Book.epub', bytes)])
    if (data) store.saveBookData(added[0].id, data)
    store.flushAll()
    if (data?.location) placed(root, added[0].id, minute)
    if (data) changed(root, added[0].id, minute)
    return added[0].id
  }
  /** index.ts syncEnable: the folder (B) takes in this PC's library (A), and is opened again. */
  function turnOn(): LibraryStore {
    const folder = new LibraryStore(pcB)
    folder.mergeFrom(pcA, { takeSettings: folder.isEmpty })
    folder.flushAll()
    return new LibraryStore(pcB)
  }
  const ids = (list: { id: string }[]): string[] => list.map((n) => n.id).sort()

  it('a PC that only opened the book, later, doesn’t take the folder’s highlights away', async () => {
    const id = await library(pcB, { location: 'far on', progress: 0.6, annotations: [mark('1', { note: 'mine' }), mark('2')], bookmarks: [{ id: 'b1', cfi: 'x', createdAt: 1 }] }, 1)
    await library(pcA, { location: 'page 1', progress: 0.01 }, 2)
    const data = turnOn().getBookData(id)
    expect(ids(data.annotations)).toEqual(['1', '2'])
    expect(data.annotations[0].note).toBe('mine')
    expect(ids(data.bookmarks)).toEqual(['b1'])
    // (the place is the newer file's)
    expect(data).toMatchObject({ location: 'page 1', progress: 0.01 })
  })

  for (const [newer, timed] of [['PC', true], ['folder', true], ['PC', false], ['folder', false]] as const) {
    it(`both have highlights and bookmarks: all are kept, and the place of the newer file, the ${newer}’s${timed ? '' : ' (saved by an older version)'}`, async () => {
      const id = await library(pcB, { location: 'folder', progress: 0.6, annotations: [mark('1')], bookmarks: [{ id: 'b1', cfi: 'x', createdAt: 1 }] }, 2)
      const here = await library(pcA, { location: 'PC', progress: 0.1, annotations: [mark('2')], bookmarks: [{ id: 'b2', cfi: 'y', createdAt: 1 }] }, newer === 'PC' ? 3 : 1)
      expect(here).not.toBe(id)
      if (!timed) {
        for (const [root, book] of [[pcA, here], [pcB, id]]) placed(root, book)
        changed(pcA, here, newer === 'PC' ? 3 : 1)
        changed(pcB, id, 2)
      }
      const data = turnOn().getBookData(id)
      expect(ids(data.annotations)).toEqual(['1', '2'])
      expect(ids(data.bookmarks)).toEqual(['b1', 'b2'])
      expect(data).toMatchObject(newer === 'PC' ? { location: 'PC', progress: 0.1 } : { location: 'folder', progress: 0.6 })
      // the PC's own library is as it was
      expect(ids(onDisk(pcA, here).annotations)).toEqual(['2'])
    })
  }

  for (const later of ['PC', 'folder'] as const) {
    it(`what the reader changed is as it was changed last, on the ${later}: not as in the library that was open last`, async () => {
      const id = await library(pcB, { location: 'folder', progress: 0.6 }, later === 'folder' ? 3 : 1)
      cpSync(pcB, pcA, { recursive: true })
      const [pc, folder] = [new LibraryStore(pcA), new LibraryStore(pcB)]
      const shelf = pc.createCollection('Shelf').id
      pc.updateBook(id, { finished: true })
      pc.flushAll()
      folder.mergeFrom(pcA, { takeSettings: false })
      const [last, first] = later === 'PC' ? [pc, folder] : [folder, pc]
      for (const store of [first, last]) {
        const who = store === last ? 'last' : 'first'
        await new Promise((resolve) => setTimeout(resolve, 5))
        store.updateBook(id, { title: `Changed ${who}`, finished: false })
        store.renameCollection(shelf, `Named ${who}`)
      }
      // (what only one changed is kept as well)
      first.updateBook(id, { author: 'Only here' })
      // the other was open since, and its data file changed: a highlight, not the place
      first.updateBook(id, { lastOpenedAt: Date.now() + 1000 })
      pc.saveBookData(id, { location: 'PC', progress: 0.1, annotations: [mark('1')] })
      for (const store of [pc, folder]) store.flushAll()
      placed(pcA, id, 2)
      for (const root of [pcA, pcB]) changed(root, id, (root === pcA) === (later === 'PC') ? 4 : 5)
      const merged = turnOn()
      expect(merged.getBook(id)).toMatchObject({ title: 'Changed last', author: 'Only here', finished: false, progress: later === 'PC' ? 0.1 : 0.6 })
      expect(merged.getState().collections.map((c) => c.name)).toEqual(['Named last'])
      expect(merged.getBookData(id)).toMatchObject({ location: later, annotations: [{ id: '1' }] })
    })
  }

  for (const older of ['PC', 'folder'] as const) {
    it(`what an older version saved later, on the ${older}, with no time, is later still: the place, a mark as finished`, async () => {
      const id = await library(pcB, { location: 'folder', progress: older === 'folder' ? 0.8 : 0.1 }, older === 'folder' ? 9 : 1)
      cpSync(pcB, pcA, { recursive: true })
      const [root, newer] = older === 'PC' ? [pcA, pcB] : [pcB, pcA]
      const store = new LibraryStore(newer)
      store.updateBook(id, { finished: true })
      store.updateBook(id, { finished: false, lastOpenedAt: 1 })
      store.flushAll()
      const saved = JSON.parse(readFileSync(join(root, 'library.json'), 'utf8'))
      Object.assign(saved.books[0], { finished: true, finishedAt: Date.now() + 60_000, lastOpenedAt: 5, progress: 0.8 })
      writeFileSync(join(root, 'library.json'), JSON.stringify(saved))
      writeFileSync(dataFile(pcA, id), JSON.stringify({ location: 'PC', progress: older === 'PC' ? 0.8 : 0.1, annotations: [], bookmarks: [] }))
      placed(newer, id, 1)
      placed(root, id)
      changed(newer, id, 1)
      changed(root, id, 9)
      const merged = turnOn()
      expect(merged.getBookData(id)).toMatchObject({ location: older, progress: 0.8 })
      expect(merged.getBook(id)).toMatchObject({ finished: true, progress: 0.8 })
    })
  }

  it('a place an older version saved long ago is no later for a highlight made since, or found on its words again', async () => {
    for (const touched of ['highlight', 'anchor'] as const) {
      for (const root of [pcA, pcB]) rmSync(root, { recursive: true, force: true })
      const id = await library(pcB, { location: 'folder', progress: 0.8 }, 5)
      await library(pcA, { location: 'PC', progress: 0.1, annotations: [mark('1')] }, 1)
      const pc = new LibraryStore(pcA)
      const [{ id: here }] = pc.getState().books
      placed(pcA, here)
      changed(pcA, here, 1)
      if (touched === 'highlight') pc.saveBookData(here, { annotations: [mark('1'), mark('2')] })
      else pc.saveAnchors(here, { annotations: [{ id: '1', was: mark('1').cfi!, set: { anchoredIn: 'this file' } }], bookmarks: [] })
      pc.flushAll()
      expect(statSync(dataFile(pcA, here)).mtimeMs, touched).toBeGreaterThan(statSync(dataFile(pcB, id)).mtimeMs)
      expect(turnOn().getBookData(id), touched).toMatchObject({ location: 'folder', progress: 0.8 })
    }
  })

  it('nor is one whose file went missing, known from its last good copy', async () => {
    const id = await library(pcA, { location: 'PC', progress: 0.1 }, 1)
    placed(pcA, id)
    changed(pcA, id, 1)
    const { mtimeMs } = statSync(dataFile(pcA, id))
    renameSync(dataFile(pcA, id), `${dataFile(pcA, id)}.bak`)
    const pc = new LibraryStore(pcA)
    for (const zoom of ['1', '2']) {
      pc.saveBookData(id, { pdfScale: zoom })
      pc.flushAll()
      expect(onDisk(pcA, id)).toMatchObject({ location: 'PC', placeAt: mtimeMs })
    }
  })

  it('a mark as finished taken back later leaves no day behind, and the library shows how far the place kept is', async () => {
    const id = await library(pcB, { location: 'folder', progress: 0.4 }, 1)
    cpSync(pcB, pcA, { recursive: true })
    rmSync(dataFile(pcA, id))
    const [folder, pc] = [new LibraryStore(pcB), new LibraryStore(pcA)]
    folder.updateBook(id, { finished: true, finishedAt: 946_684_800_000 })
    await new Promise((resolve) => setTimeout(resolve, 5))
    pc.updateBook(id, { finished: true })
    pc.updateBook(id, { finished: false, lastOpenedAt: 9, progress: 0 })
    for (const store of [folder, pc]) store.flushAll()
    const book = turnOn().getBook(id)!
    expect(book).toMatchObject({ finished: false, progress: 0.4 })
    expect(book.finishedAt).toBeUndefined()
  })

  for (const folder of ['an empty folder', 'a folder with the book']) {
    for (const order of ['123', '132', '213', '231', '312', '321']) {
      it(`three PCs turn sync on, one after another (${order}), in ${folder}: the place and choices of the last read, all highlights`, async () => {
        // (each library's own times; between the merges, the merges alone set them)
        const all: Partial<BookData>[] = ['folder', 'PC 1', 'PC 2', 'PC 3'].map((who, i) => ({
          location: who, progress: i / 10, readAloud: who, pdfScale: who, rightToLeft: i % 2 === 0, chinese: { vertical: i % 2 === 0, traditional: i > 2 }, annotations: [mark(String(i))]
        }))
        const has = folder === 'a folder with the book'
        let id = has ? await library(pcB, all[0], 1) : ''
        for (const pc of order) {
          rmSync(pcA, { recursive: true, force: true })
          const here = await library(pcA, all[Number(pc)], 10 * Number(pc))
          turnOn()
          id ||= here
        }
        const { annotations, bookmarks: _b, ...rest } = new LibraryStore(pcB).getBookData(id)
        const { annotations: _a, ...last } = all[3]
        expect(rest).toEqual({ ...last, placeAt: expect.any(Number) })
        expect(ids(annotations)).toEqual(has ? ['0', '1', '2', '3'] : ['1', '2', '3'])
      })
    }
  }

  it('a book only copied over has the time of its own file, not of the merge', async () => {
    const id = await library(pcA, { location: 'PC' }, 5)
    turnOn()
    expect(statSync(dataFile(pcB, id)).mtimeMs).toBe(statSync(dataFile(pcA, id)).mtimeMs)
  })

  it('today’s copy of a book has what a merge brought, whose file is older than the copy', async () => {
    const id = await library(pcB, { annotations: [mark('1')] }, 1)
    await library(pcA, { annotations: [mark('2')] }, 2)
    const store = new LibraryStore(pcB, 'en', { backupDir: src })
    store.snapshot()
    // (Windows' clock moves on every 16 ms: within one step nothing tells which file came first)
    await new Promise((resolve) => setTimeout(resolve, 50))
    turnOn()
    store.snapshot()
    const [day] = readdirSync(src).filter((n) => /^\d{4}-/.test(n))
    expect(ids(JSON.parse(readFileSync(join(src, day, 'data', `${id}.json`), 'utf8')).annotations)).toEqual(['1', '2'])
  })

  it('a note edited each time sync was off is what was written last, four times over', async () => {
    const id = await library(pcB, { annotations: [mark('1', { note: 'first thought' })] }, 1)
    const texts = ['first thought, better', 'first thought, better still', 'x', 'another']
    for (const [i, note] of texts.entries()) {
      // index.ts syncDisable: the folder is copied to this PC
      rmSync(pcA, { recursive: true, force: true })
      cpSync(pcB, pcA, { recursive: true })
      const store = new LibraryStore(pcA)
      store.saveBookData(id, { annotations: store.getBookData(id).annotations.map((n) => ({ ...n, note, updatedAt: 10 + i })) })
      store.flushAll()
      expect(turnOn().getBookData(id).annotations.map((n) => n.note)).toEqual([note])
    }
  })

  it('what was chosen for the book on one side only is kept, and the newer file’s where both chose', async () => {
    const id = await library(pcB, { location: 'folder', progress: 0.6, readAloud: 'sentence', chinese: { vertical: true, traditional: false, asked: true }, rightToLeft: true, pdfScale: '1.5' }, 1)
    await library(pcA, { location: 'PC', progress: 0.1, chinese: { traditional: true, asked: true }, pdfScale: 'auto' }, 2)
    const { annotations: _a, bookmarks: _b, ...rest } = turnOn().getBookData(id)
    expect(rest).toEqual({ location: 'PC', progress: 0.1, placeAt: expect.any(Number), readAloud: 'sentence', chinese: { vertical: true, traditional: true, asked: true }, rightToLeft: true, pdfScale: 'auto' })
  })

  it('the page counts and locations stay those of the file kept here, never the other’s with this one’s version', async () => {
    const id = await library(pcB, { location: 'folder', progress: 0.6, locations: '["here"]', locationsVersion: 3 }, 1)
    await library(pcA, { location: 'PC', progress: 0.1, locations: '["there"]', pageCounts: [{ key: 'there', pages: [1] }] }, 2)
    expect(turnOn().getBookData(id)).toMatchObject({ location: 'PC', locations: '["here"]', locationsVersion: 3 })
  })

  it('one side has no data file: the other’s is kept, whichever side it is', async () => {
    const id = await library(pcB, null, 0)
    await library(pcA, { location: 'PC', annotations: [mark('1')] }, 1)
    expect(ids(turnOn().getBookData(id).annotations)).toEqual(['1'])
    for (const d of [pcA, pcB]) rmSync(d, { recursive: true, force: true })
    const other = await library(pcB, { location: 'folder', annotations: [mark('2')] }, 1)
    await library(pcA, null, 0)
    expect(turnOn().getBookData(other)).toMatchObject({ location: 'folder', annotations: [{ id: '2' }] })
  })

  it('two editions of one free book: a place in one is not the same words in the other', async () => {
    const id = await library(pcB, { annotations: [mark('1', { cfi: 'one place' })] }, 1, 'an edition')
    const here = await library(pcA, { annotations: [mark('2', { cfi: 'one place' })] }, 2, 'another edition')
    for (const [root, book] of [[pcB, id], [pcA, here]]) {
      const store = new LibraryStore(root)
      store.setStoreInfo(book, { source: 'gutenberg:11' })
      store.flushAll()
    }
    expect(ids(turnOn().getBookData(id).annotations)).toEqual(['1', '2'])
  })

  it('a book only one side has keeps its data as it is', async () => {
    const mine = await library(pcA, { location: 'PC', annotations: [mark('1')] }, 1, 'only on the PC')
    const theirs = await library(pcB, { location: 'folder', annotations: [mark('2')] }, 1, 'only in the folder')
    const before = readFileSync(dataFile(pcB, theirs), 'utf8')
    const store = turnOn()
    expect(readFileSync(dataFile(pcB, mine), 'utf8')).toBe(readFileSync(dataFile(pcA, mine), 'utf8'))
    expect(readFileSync(dataFile(pcB, theirs), 'utf8')).toBe(before)
    expect(store.getState().books).toHaveLength(2)
  })

  it('two books of the PC with the file the folder has once: the highlights of both, the place of the newest file', async () => {
    const id = await library(pcB, { location: 'folder', annotations: [mark('1')] }, 1)
    const first = await library(pcA, { location: 'first', annotations: [mark('2')] }, 2)
    // (a second record of the same file, as finding a missing book's file again can leave)
    const path = join(pcA, 'library.json')
    const json = JSON.parse(readFileSync(path, 'utf8'))
    json.books.push({ ...json.books[0], id: 'second' })
    writeFileSync(path, JSON.stringify(json))
    writeFileSync(dataFile(pcA, 'second'), JSON.stringify({ location: 'second', annotations: [mark('3')], bookmarks: [] }))
    changed(pcA, 'second', 3)
    const data = turnOn().getBookData(id)
    expect(ids(data.annotations)).toEqual(['1', '2', '3'])
    expect(data.location).toBe('second')
    expect(first).not.toBe(id)
  })

  it('two books of the folder with one file: the PC’s highlights go to the book with its id', async () => {
    const id = await library(pcA, { location: 'PC', annotations: [mark('1')] }, 2)
    const other = await library(pcB, { location: 'folder', annotations: [mark('2')] }, 1)
    const path = join(pcB, 'library.json')
    const json = JSON.parse(readFileSync(path, 'utf8'))
    json.books.push({ ...json.books[0], id })
    writeFileSync(path, JSON.stringify(json))
    const store = turnOn()
    expect(ids(store.getBookData(id).annotations)).toEqual(['1'])
    expect(ids(store.getBookData(other).annotations)).toEqual(['2'])
  })

  it('turned on a second time with nothing changed, it changes nothing', async () => {
    const id = await library(pcB, { location: 'folder', annotations: [mark('1', { note: 'a' }), mark('2'), mark('9', { cfi: 'one place' })] }, 1)
    await library(pcA, { location: 'PC', annotations: [mark('1', { note: 'b', color: 'blue', updatedAt: 5 }), mark('3'), mark('2', { cfi: 'elsewhere' }), mark('8', { cfi: 'one place', color: 'pink' })] }, 2)
    turnOn()
    const once = readFileSync(dataFile(pcB, id), 'utf8')
    const at = statSync(dataFile(pcB, id)).mtimeMs
    turnOn()
    expect(readFileSync(dataFile(pcB, id), 'utf8')).toBe(once)
    expect(statSync(dataFile(pcB, id)).mtimeMs).toBe(at)
  })

  it('a damaged data file here is set aside, and what the PC has is taken', async () => {
    const id = await library(pcB, { annotations: [mark('1')] }, 1)
    await library(pcA, { annotations: [mark('2')] }, 2)
    writeFileSync(dataFile(pcB, id), '{"annotations":[{"id":"1"')
    expect(ids(turnOn().getBookData(id).annotations)).toEqual(['2'])
    expect(readdirSync(join(pcB, 'data')).filter((n) => n.includes('.corrupt-'))).toHaveLength(1)
  })

  it('a damaged data file on the PC takes nothing away here, though it is the newer', async () => {
    const id = await library(pcB, { location: 'folder', annotations: [mark('1')] }, 1)
    const here = await library(pcA, { annotations: [mark('2')] }, 2)
    writeFileSync(dataFile(pcA, here), '{"annotations":[{"id":"2"')
    changed(pcA, here, 2)
    expect(turnOn().getBookData(id)).toMatchObject({ location: 'folder', annotations: [{ id: '1' }] })
    expect(readFileSync(dataFile(pcA, here), 'utf8')).toBe('{"annotations":[{"id":"2"')
  })

  it('a data file missing or damaged on the PC: its last good copy is taken, as its library shows it', async () => {
    const id = await library(pcB, { location: 'folder', annotations: [mark('1')] }, 1)
    const here = await library(pcA, { annotations: [mark('2')] }, 1)
    const damage = [(path: string) => rmSync(path), (path: string) => writeFileSync(path, '{"annotations":[{"id":"2"')]
    for (const harm of damage) {
      writeFileSync(`${dataFile(pcA, here)}.bak`, JSON.stringify({ annotations: [mark('2'), mark('3')], bookmarks: [] }))
      harm(dataFile(pcA, here))
      expect(ids(turnOn().getBookData(id).annotations)).toEqual(['1', '2', '3'])
      writeFileSync(dataFile(pcA, here), '{}')
      writeFileSync(dataFile(pcB, id), JSON.stringify({ annotations: [mark('1')], bookmarks: [] }))
    }
  })

  for (const side of ['PC', 'folder'] as const) {
    it(`a data file that can’t be read, the ${side}’s: sync isn’t turned on, and both sides are as they were`, async () => {
      const id = await library(pcB, { annotations: [mark('1')] }, 2)
      const here = await library(pcA, { annotations: [mark('2')] }, 1)
      const [bad, good] = side === 'PC' ? [dataFile(pcA, here), dataFile(pcB, id)] : [dataFile(pcB, id), dataFile(pcA, here)]
      const kept = readFileSync(good, 'utf8')
      // (a folder in the file's place: any error but "not there")
      rmSync(bad)
      mkdirSync(bad)
      expect(() => turnOn()).toThrow()
      expect(readFileSync(good, 'utf8')).toBe(kept)
      expect(statSync(bad).isDirectory()).toBe(true)
    })
  }

  it('a library.json that can’t be read or saved: sync isn’t turned on without the books of either side', async () => {
    const id = await library(pcB, { annotations: [mark('1')] }, 1)
    const here = await library(pcA, { annotations: [mark('2')] }, 2, 'another file')
    const whole = readFileSync(join(pcA, 'library.json'), 'utf8')
    writeFileSync(join(pcA, 'library.json'), whole.slice(0, 40))
    expect(() => turnOn()).toThrow()
    writeFileSync(join(pcA, 'library.json'), whole)
    // the folder's: neither read nor written
    rmSync(join(pcB, 'library.json'))
    mkdirSync(join(pcB, 'library.json'))
    expect(() => new LibraryStore(pcB, 'en', { readRetryMs: 0 }).mergeFrom(pcA, { takeSettings: false })).toThrow()
    expect([ids(onDisk(pcB, id).annotations), ids(onDisk(pcA, here).annotations)]).toEqual([['1'], ['2']])
    // a PC without a library yet has nothing to merge
    expect(new LibraryStore(pcA).mergeFrom(src, { takeSettings: false })).toBe(0)
  })

  it('a data file that can’t be written: sync isn’t turned on, and both sides are as they were', async () => {
    const id = await library(pcB, { annotations: [mark('1')] }, 1)
    const here = await library(pcA, { annotations: [mark('2')] }, 2)
    const kept = [readFileSync(dataFile(pcB, id), 'utf8'), readFileSync(dataFile(pcA, here), 'utf8')]
    mkdirSync(`${dataFile(pcB, id)}.tmp`)
    expect(() => turnOn()).toThrow()
    expect([readFileSync(dataFile(pcB, id), 'utf8'), readFileSync(dataFile(pcA, here), 'utf8')]).toEqual(kept)
  })
})
