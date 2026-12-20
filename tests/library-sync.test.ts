import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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

describe("highlights and bookmarks from two PCs' stores on one folder", () => {
  const hl = (id: string, at: number, more: Partial<Annotation> = {}): Annotation => ({ id, color: 'yellow', text: id, createdAt: at, updatedAt: at, ...more })
  const shown = (store: LibraryStore, id: string): string[] => store.getBookData(id).annotations.map((a) => a.id).sort()

  async function twoPCs(): Promise<{ a: LibraryStore; b: LibraryStore; id: string; file: string }> {
    const a = new LibraryStore(pcA)
    const { added } = await a.importFiles([file('Book.epub', 'bytes')])
    const id = added[0].id
    a.changeNotes(id, [{ list: 'annotations', op: 'put', item: hl('seed', 1) }])
    a.flushAll()
    const b = new LibraryStore(pcA)
    expect(shown(b, id)).toEqual(['seed'])
    return { a, b, id, file: join(pcA, 'data', `${id}.json`) }
  }

  it("takes in another PC's highlight with this one's, and writes this one's back", async () => {
    const { a, b, id } = await twoPCs()
    a.changeNotes(id, [{ list: 'annotations', op: 'put', item: hl('A1', 10) }])
    a.flushBookData(id)
    expect(b.reloadBookData(id)).toBe(true)
    expect(shown(b, id)).toEqual(['A1', 'seed'])
    b.changeNotes(id, [{ list: 'annotations', op: 'put', item: hl('B1', 20) }])
    b.flushBookData(id)
    expect(a.reloadBookData(id)).toBe(true)
    expect(shown(a, id)).toEqual(['A1', 'B1', 'seed'])
  })

  it('a file written from an older list deletes nothing: what it lacks is kept and written again', async () => {
    const { a, id, file } = await twoPCs()
    const stale = readFileSync(file, 'utf8')
    a.changeNotes(id, [{ list: 'annotations', op: 'put', item: hl('A1', 10) }])
    a.flushBookData(id)
    // another PC, which hadn't A1 yet, writes the book's data
    writeFileSync(file, stale.replace('"annotations"', '"location":"elsewhere","annotations"'))
    expect(a.reloadBookData(id)).toBe(true)
    expect(shown(a, id)).toEqual(['A1', 'seed'])
    expect(a.getBookData(id).location).toBe('elsewhere')
    a.flushBookData(id)
    expect(JSON.parse(readFileSync(file, 'utf8')).annotations.map((n: Annotation) => n.id).sort()).toEqual(['A1', 'seed'])
  })

  it('a delete reaches the other PC and stays a delete', async () => {
    const { a, b, id } = await twoPCs()
    a.changeNotes(id, [{ list: 'annotations', op: 'delete', id: 'seed', at: Date.now() }])
    a.flushBookData(id)
    expect(b.reloadBookData(id)).toBe(true)
    expect(shown(b, id)).toEqual([])
    // B's own copy of it, put again as it was, doesn't bring it back
    b.changeNotes(id, [{ list: 'annotations', op: 'put', item: hl('seed', 1) }])
    expect(shown(b, id)).toEqual([])
  })

  it("a restore from a backup on another PC is taken as it is, and a copy from before it doesn't undo it", async () => {
    const { a, b, id, file } = await twoPCs()
    const before = readFileSync(file, 'utf8')
    a.changeNotes(id, [{ list: 'annotations', op: 'put', item: hl('after the backup', 10) }])
    a.flushBookData(id)
    expect(b.reloadBookData(id)).toBe(true)
    expect(shown(b, id)).toEqual(['after the backup', 'seed'])
    // the library is restored (on A, say) from a backup made before that highlight
    writeFileSync(file, JSON.stringify({ ...JSON.parse(before), restoredAt: 500 }))
    expect(b.reloadBookData(id)).toBe(true)
    expect(shown(b, id)).toEqual(['seed'])
    // a PC that hadn't taken the restore writes its copy from before: the restore stands
    writeFileSync(file, readFileSync(file, 'utf8').replace(',"restoredAt":500', '').replace('"annotations":[', `"annotations":[${JSON.stringify(hl('stale', 20))},`))
    expect(b.reloadBookData(id)).toBe(true)
    expect(shown(b, id)).toEqual(['seed'])
    b.flushBookData(id)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ restoredAt: 500, annotations: [{ id: 'seed' }] })
  })

  it('forgets what notes deleted over 30 days ago were, in every book, and keeps the deletes', async () => {
    const { id, file } = await twoPCs()
    const day = 24 * 60 * 60 * 1000
    const now = Date.now()
    // as an earlier session left it: a delete 40 days old and one 5 days old, each with its note
    const old = { list: 'annotations', id: 'old', at: now - 40 * day, item: hl('old', 1, { note: 'long gone' }) }
    const recent = { list: 'annotations', id: 'recent', at: now - 5 * day, item: hl('recent', 2, { note: 'kept a while' }) }
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), deleted: [old, recent] }))
    // (the next start)
    const a = new LibraryStore(pcA)
    expect(await a.forgetOldDeletes(now - 20 * day)).toBe(0)
    expect(await a.forgetOldDeletes(now)).toBe(1)
    expect(JSON.parse(readFileSync(file, 'utf8')).deleted).toEqual([{ list: 'annotations', id: 'old', at: now - 40 * day }, recent])
    expect(shown(a, id)).toEqual(['seed'])
  })

  it('turning sync on after a restore keeps the restore, and the notes of both libraries', async () => {
    const a = new LibraryStore(pcA)
    const { added } = await a.importFiles([file('Book.epub', 'bytes')])
    const id = added[0].id
    a.changeNotes(id, [{ list: 'annotations', op: 'put', item: hl('on A', 10) }])
    a.flushAll()
    const b = new LibraryStore(pcB)
    b.mergeFrom(pcA, { takeSettings: true })
    // B's library is restored from a backup; A's data file for the book is written after that
    b.saveBookData(id, { location: 'restored place', restoredAt: 500 })
    b.flushAll()
    a.changeNotes(id, [{ list: 'annotations', op: 'put', item: hl('on A later', 30) }])
    a.saveBookData(id, { location: 'A, newer file' })
    a.flushAll()
    await new Promise((r) => setTimeout(r, 30))
    writeFileSync(join(pcA, 'data', `${id}.json`), readFileSync(join(pcA, 'data', `${id}.json`)))
    b.mergeFrom(pcA, { takeSettings: false })
    const merged = b.getBookData(id)
    expect(merged.annotations.map((n) => n.id).sort()).toEqual(['on A', 'on A later'])
    // the restore stands: still marked, and its place is kept over the other file's, newer as it is
    expect(merged.restoredAt).toBe(500)
    expect(merged.location).toBe('restored place')
  })

  it('turning sync on or off keeps the highlights of both libraries, whichever file is newer', async () => {
    const a = new LibraryStore(pcA)
    const { added } = await a.importFiles([file('Book.epub', 'bytes')])
    const id = added[0].id
    a.changeNotes(id, [{ list: 'annotations', op: 'put', item: hl('on A', 10) }])
    a.flushAll()
    const b = new LibraryStore(pcB)
    b.mergeFrom(pcA, { takeSettings: true })
    b.changeNotes(id, [{ list: 'annotations', op: 'put', item: hl('on B', 20) }])
    b.flushAll()
    a.changeNotes(id, [{ list: 'annotations', op: 'put', item: hl('on A later', 30) }])
    a.saveBookData(id, { location: 'A is newer' })
    a.flushAll()
    await new Promise((r) => setTimeout(r, 30))
    writeFileSync(join(pcA, 'data', `${id}.json`), readFileSync(join(pcA, 'data', `${id}.json`)))
    b.mergeFrom(pcA, { takeSettings: false })
    expect(shown(b, id)).toEqual(['on A', 'on A later', 'on B'])
    expect(b.getBookData(id).location).toBe('A is newer')
    expect(JSON.parse(readFileSync(join(pcB, 'data', `${id}.json`), 'utf8')).annotations).toHaveLength(3)
  })
})

describe("a book's data written by two PCs on one synced folder", () => {
  const hl = (id: string, at: number, more: Partial<Annotation> = {}): Annotation => ({ id, color: 'yellow', text: id, createdAt: at, updatedAt: at, ...more })
  const shown = (store: LibraryStore, id: string): string[] => store.getBookData(id).annotations.map((a) => a.id).sort()

  /** Two PCs' stores on one folder, as synced libraries (their watching stopped: the tests reload by hand). */
  async function syncedPCs(root = pcA): Promise<{ a: LibraryStore; b: LibraryStore; id: string; file: string; saved(): BookData }> {
    const a = new LibraryStore(root)
    const { added } = await a.importFiles([file('Book.epub', 'bytes')])
    const id = added[0].id
    a.changeNotes(id, [{ list: 'annotations', op: 'put', item: hl('seed', 1) }])
    a.saveBookData(id, { bookmarks: [{ id: 'b1', cfi: 'epubcfi(/6/4!/4/2/1:0)', createdAt: 1 }] })
    a.flushAll()
    const b = new LibraryStore(root)
    for (const store of [a, b]) {
      store.watchExternalChanges(() => undefined)
      store.stopWatching()
    }
    expect(shown(b, id)).toEqual(['seed'])
    const path = join(root, 'data', `${id}.json`)
    return { a, b, id, file: path, saved: () => JSON.parse(readFileSync(path, 'utf8')) }
  }

  afterEach(() => {
    vi.useRealTimers()
  })

  it("keeps another PC's notes and deletes that came while a change here waited to be written", async () => {
    const { a, b, id, saved } = await syncedPCs()
    vi.useFakeTimers()
    b.changeNotes(id, [
      { list: 'annotations', op: 'put', item: hl('B1', 10) },
      { list: 'annotations', op: 'delete', id: 'seed', at: 20 }
    ])
    b.flushBookData(id)
    // within 0.7 s on A: a highlight; B's file comes while it waits, and its reload is put off
    a.changeNotes(id, [{ list: 'annotations', op: 'put', item: hl('A1', 30) }])
    expect(a.reloadBookData(id)).toBe(false)
    vi.advanceTimersByTime(400)
    await a.savesDone()
    expect(saved().annotations.map((n) => n.id).sort()).toEqual(['A1', 'B1'])
    expect(saved().deleted?.map((d) => d.id)).toEqual(['seed'])
    expect(shown(a, id)).toEqual(['A1', 'B1'])
  })

  it('a file 1.10 wrote from its list deletes nothing, and brings back nothing deleted', async () => {
    const { a, id, file, saved } = await syncedPCs()
    a.changeNotes(id, [{ list: 'annotations', op: 'delete', id: 'seed', at: Date.now() }])
    a.flushBookData(id)
    // 1.10 read the file before the delete, adds a highlight, and writes its whole list
    const old = { annotations: [hl('seed', 1), hl('L1', 5)], bookmarks: [] }
    writeFileSync(file, JSON.stringify(old))
    expect(a.reloadBookData(id)).toBe(true)
    expect(shown(a, id)).toEqual(['L1'])
    // ...and again, with a list that leaves the deleted one out
    a.flushBookData(id)
    writeFileSync(file, JSON.stringify({ annotations: [hl('L2', 6)], bookmarks: [] }))
    expect(a.reloadBookData(id)).toBe(true)
    a.flushBookData(id)
    expect(saved().annotations.map((n) => n.id).sort()).toEqual(['L1', 'L2'])
    expect(saved().deleted?.map((d) => d.id)).toEqual(['seed'])
  })

  it('an edit and a delete of one highlight on PCs whose clocks differ: the later by stamp, the same on both, the note kept', async () => {
    const hour = 60 * 60 * 1000
    for (const deleteLater of [false, true]) {
      const { a, b, id } = await syncedPCs(deleteLater ? pcB : pcA)
      const now = Date.now()
      // B's clock is an hour ahead of A's; the delete on A comes after B's edit, by the clock on the wall
      b.changeNotes(id, [{ list: 'annotations', op: 'put', item: hl('seed', now + hour, { note: 'from B' }) }])
      b.flushBookData(id)
      a.changeNotes(id, [{ list: 'annotations', op: 'delete', id: 'seed', at: deleteLater ? now + 2 * hour : now }])
      a.flushBookData(id)
      expect(b.reloadBookData(id)).toBe(true)
      for (const store of [a, b]) {
        const data = store.getBookData(id)
        if (deleteLater) {
          expect(data.annotations).toEqual([])
          expect((data.deleted?.[0].item as Annotation).note).toBe('from B')
        } else {
          expect(data.annotations).toEqual([hl('seed', now + hour, { note: 'from B' })])
        }
      }
    }
  })

  it('a bookmark deleted stays deleted, and one added again at its page is a new one', async () => {
    const { a, b, id, saved } = await syncedPCs()
    a.changeNotes(id, [
      { list: 'bookmarks', op: 'delete', id: 'b1', at: Date.now() },
      { list: 'bookmarks', op: 'put', item: { id: 'b2', cfi: 'epubcfi(/6/4!/4/2/1:0)', createdAt: Date.now() + 1 } }
    ])
    a.flushBookData(id)
    // B still holds b1, and writes a change of its own over the file
    b.changeNotes(id, [{ list: 'annotations', op: 'put', item: hl('B1', 10) }])
    b.flushBookData(id)
    expect(saved().bookmarks.map((m) => m.id)).toEqual(['b2'])
    expect(a.reloadBookData(id)).toBe(true)
    expect(a.getBookData(id).bookmarks.map((m) => m.id)).toEqual(['b2'])
  })

  it('keeps the later place, even from a PC whose clock is behind, and leaves the caches out', async () => {
    const { a, b, id, saved } = await syncedPCs()
    vi.useFakeTimers({ now: new Date(2026, 11, 20, 10) })
    a.saveBookData(id, { location: 'read on A', progress: 0.5, locations: 'A cache' })
    a.flushBookData(id)
    expect(b.reloadBookData(id)).toBe(true)
    // later, on B, whose clock says 9:00
    vi.setSystemTime(new Date(2026, 11, 20, 9))
    b.saveBookData(id, { location: 'read on B', progress: 0.6, locations: 'B cache' })
    b.flushBookData(id)
    expect(saved()).toMatchObject({ location: 'read on B', progress: 0.6 })
    expect(a.reloadBookData(id)).toBe(true)
    expect(a.getBookData(id)).toMatchObject({ location: 'read on B', progress: 0.6, locations: 'A cache' })
    // a file that differs only in its caches is not written again
    a.flushBookData(id)
    const before = readFileSync(join(pcA, 'data', `${id}.json`), 'utf8')
    writeFileSync(join(pcA, 'data', `${id}.json`), before.replace('A cache', 'another cache'))
    expect(a.reloadBookData(id)).toBe(true)
    vi.advanceTimersByTime(1000)
    expect(readFileSync(join(pcA, 'data', `${id}.json`), 'utf8')).toContain('another cache')
  })
})
