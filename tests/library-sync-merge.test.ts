import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LibraryStore } from '../src/main/library-store'

// library.json written by two PCs on one synced folder (C2): merged right before every write
// and on every reload, from the latest version both PCs' copies come from.

let root: string
let src: string
let versions: string[]

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pagewell-sync-'))
  src = mkdtempSync(join(tmpdir(), 'pagewell-src-'))
  versions = [mkdtempSync(join(tmpdir(), 'pagewell-va-')), mkdtempSync(join(tmpdir(), 'pagewell-vb-'))]
})
afterEach(() => {
  vi.useRealTimers()
  for (const d of [root, src, ...versions]) rmSync(d, { recursive: true, force: true })
})

const libraryFile = (): string => join(root, 'library.json')
const onDisk = (): { books: { id: string; title: string; author: string; wantToRead: boolean }[]; collections: { name: string }[] } =>
  JSON.parse(readFileSync(libraryFile(), 'utf8'))
const names = (collections: { name: string }[]): string[] => collections.map((c) => c.name).sort()

/** A synced store on the folder (its watching stopped: the tests reload by hand), with its own versions on its PC. */
function pc(versionsDir: string): LibraryStore {
  const store = new LibraryStore(root, 'en', { versionsDir })
  store.watchExternalChanges(() => undefined)
  store.stopWatching()
  return store
}

/** PC A with two books, saved; then PC B opening the folder. */
async function twoPCs(): Promise<{ a: LibraryStore; b: LibraryStore; ids: string[] }> {
  const a = pc(versions[0])
  writeFileSync(join(src, 'One.epub'), 'one')
  writeFileSync(join(src, 'Two.epub'), 'two')
  const { added } = await a.importFiles([join(src, 'One.epub'), join(src, 'Two.epub')])
  a.flushAll()
  const b = pc(versions[1])
  return { a, b, ids: added.map((book) => book.id) }
}

describe('library.json from two PCs', () => {
  it("keeps another PC's change that came while a change here waited to be written", async () => {
    const { a, b } = await twoPCs()
    vi.useFakeTimers()
    a.createCollection('Made on A')
    vi.advanceTimersByTime(250)
    await a.savesDone()
    b.createCollection('Made on B')
    // A's library.json comes while B's save waits: its reload is put off to that save
    expect(b.reloadLibrary()).toBe(false)
    vi.advanceTimersByTime(250)
    await b.savesDone()
    expect(names(onDisk().collections)).toEqual(['Made on A', 'Made on B'])
    expect(a.reloadLibrary()).toBe(true)
    expect(names(a.getState().collections)).toEqual(['Made on A', 'Made on B'])
  })

  it("two PCs saving at once: neither loses its changes, field by field, from their common version", async () => {
    const { a, b, ids } = await twoPCs()
    const common = readFileSync(libraryFile(), 'utf8')
    a.updateBook(ids[0], { title: 'Renamed on A' })
    a.flushLibrary()
    // B read the file before A's save reached it, and saves its own over A's
    writeFileSync(libraryFile(), common)
    b.updateBook(ids[0], { author: 'Written on B' })
    b.updateBook(ids[1], { wantToRead: true })
    b.flushLibrary()
    // A takes in B's file, and writes the two together; B takes that in
    expect(a.reloadLibrary()).toBe(true)
    a.flushLibrary()
    expect(b.reloadLibrary()).toBe(true)
    for (const store of [a, b]) {
      expect(store.getBook(ids[0])).toMatchObject({ title: 'Renamed on A', author: 'Written on B' })
      expect(store.getBook(ids[1])?.wantToRead).toBe(true)
    }
    expect(onDisk().books.find((x) => x.id === ids[0])).toMatchObject({ title: 'Renamed on A', author: 'Written on B' })
    expect(a.syncCounts.noAncestor + b.syncCounts.noAncestor).toBe(0)
  })

  it('the cloud brings the other PC’s version after this one wrote: both keep their changes', async () => {
    const { a, b, ids } = await twoPCs()
    const common = readFileSync(libraryFile(), 'utf8')
    a.updateBook(ids[0], { title: 'Renamed on A' })
    a.flushLibrary()
    const fromA = readFileSync(libraryFile(), 'utf8')
    writeFileSync(libraryFile(), common)
    b.updateBook(ids[1], { author: 'Written on B' })
    b.flushLibrary()
    // the cloud keeps A's version under the name (B's goes to a conflict copy)
    writeFileSync(libraryFile(), fromA)
    expect(b.reloadLibrary()).toBe(true)
    expect(b.getBook(ids[0])?.title).toBe('Renamed on A')
    expect(b.getBook(ids[1])?.author).toBe('Written on B')
    b.flushLibrary()
    expect(a.reloadLibrary()).toBe(true)
    expect(a.getBook(ids[1])?.author).toBe('Written on B')
  })

  it('a library.json 1.10 wrote (no lineage) is merged from the file as this PC last had it', async () => {
    const { a, ids } = await twoPCs()
    a.updateBook(ids[0], { title: 'Renamed on A' })
    a.flushLibrary()
    // 1.10 read that file, renamed the other book, and wrote it without the lineage it doesn't know
    const file = JSON.parse(readFileSync(libraryFile(), 'utf8'))
    delete file.sync
    file.books.find((x: { id: string }) => x.id === ids[1]).title = 'Renamed on 1.10'
    writeFileSync(libraryFile(), JSON.stringify(file))
    a.updateBook(ids[0], { author: 'Waiting on A' })
    // (the change waiting here is saved with the file merged in)
    expect(a.reloadLibrary()).toBe(false)
    a.flushLibrary()
    expect(a.getBook(ids[0])).toMatchObject({ title: 'Renamed on A', author: 'Waiting on A' })
    expect(a.getBook(ids[1])?.title).toBe('Renamed on 1.10')
    expect(a.syncCounts.noAncestor).toBe(0)
  })

  it('with no common version left (a new PC, versions forgotten), merges from the last file and counts it', async () => {
    const { a, b, ids } = await twoPCs()
    // B saves a change of its own that A doesn't take in (their saves cross), and then has no
    // version left of the one they both come from: as a PC whose versions were forgotten
    const common = readFileSync(libraryFile(), 'utf8')
    b.updateBook(ids[1], { author: 'On B' })
    b.flushLibrary()
    writeFileSync(libraryFile(), common)
    await b.versionsKept()
    rmSync(versions[1], { recursive: true, force: true })
    ;(b as unknown as { versions: Map<string, unknown> }).versions.clear()
    a.updateBook(ids[0], { title: 'Renamed on A' })
    a.flushLibrary()
    a.updateBook(ids[0], { author: 'Again on A' })
    a.flushLibrary()
    expect(b.reloadLibrary()).toBe(true)
    expect(b.getBook(ids[0])).toMatchObject({ title: 'Renamed on A', author: 'Again on A' })
    expect(b.syncCounts.noAncestor).toBe(1)
  })

  it('keeps at most 12 versions on the PC, apart from the synced folder', async () => {
    const { a } = await twoPCs()
    for (let i = 0; i < 20; i++) {
      a.updateSettings({ librarySort: i % 2 ? 'title' : 'author' })
      a.flushLibrary()
    }
    await a.versionsKept()
    expect(readdirSync(versions[0]).filter((name) => name.endsWith('.json.gz')).length).toBe(12)
    expect(readdirSync(root).filter((name) => /^[\w-]{36}\.json$/.test(name))).toEqual([])
  })
})

describe('books and collections removed on one PC', () => {
  it("stay removed when a copy from before the removal is written, and a book added again is a new one", async () => {
    const { a, b, ids } = await twoPCs()
    const before = readFileSync(libraryFile(), 'utf8')
    await a.removeBooks([ids[1]])
    a.createCollection('Kept')
    a.deleteCollection(a.getState().collections[0].id)
    a.flushLibrary()
    expect(JSON.parse(readFileSync(join(root, 'tombstones.json'), 'utf8')).books[ids[1]]).toBeGreaterThan(0)
    // B, which still has it, saves; a 1.10 PC writes the file from before the removal
    b.updateBook(ids[0], { author: 'B' })
    b.flushLibrary()
    expect(onDisk().books.map((x) => x.id)).toEqual([ids[0]])
    const old = JSON.parse(before)
    delete old.sync
    writeFileSync(libraryFile(), JSON.stringify(old))
    expect(a.reloadLibrary()).toBe(true)
    expect(a.getState().books.map((x) => x.id)).toEqual([ids[0]])
    expect(a.getState().collections).toEqual([])
    // the same file added again: a new book, on both PCs
    const { added } = await a.importFiles([join(src, 'Two.epub')])
    a.flushLibrary()
    expect(b.reloadLibrary()).toBe(true)
    expect(b.getBook(added[0].id)).toBeTruthy()
  })

  it('a restore on one PC is not undone by another that saves what it had from before', async () => {
    const { a, b, ids } = await twoPCs()
    await b.removeBooks([ids[1]])
    b.flushLibrary()
    // A's library is restored from a backup that has both books
    const restored = JSON.parse(readFileSync(libraryFile(), 'utf8'))
    restored.books = [...restored.books, { ...restored.books[0], id: ids[1], title: 'Two', fileName: 'two.epub' }]
    delete restored.sync
    writeFileSync(libraryFile(), JSON.stringify({ ...restored, restoredAt: Date.now() + 1000 }))
    writeFileSync(join(root, 'tombstones.json'), JSON.stringify({ restoredAt: Date.now() + 1000, books: {}, collections: {} }))
    // B, from before the restore, saves a change: it takes the restore first
    b.updateBook(ids[0], { author: 'B' })
    b.flushLibrary()
    expect(onDisk().books.map((x) => x.id).sort()).toEqual([...ids].sort())
    expect(b.getState().books.map((x) => x.id).sort()).toEqual([...ids].sort())
  })
})

describe('copies a cloud client kept of files two PCs changed at once', () => {
  const backups = (): string => join(versions[0], '..', `${versions[0].split(/[\\/]/).pop()}-backups`)

  /** PC A with two books and a highlight; PC B's versions of the files, as OneDrive keeps them beside A's. */
  async function withCopies(): Promise<{ a: LibraryStore; ids: string[] }> {
    const { a, b, ids } = await twoPCs()
    a.changeNotes(ids[0], [{ list: 'annotations', op: 'put', item: { id: 'on A', color: 'yellow', text: 'A', createdAt: 1, updatedAt: 1 } }])
    a.flushAll()
    const fromA = { library: readFileSync(libraryFile(), 'utf8'), data: readFileSync(join(root, 'data', `${ids[0]}.json`), 'utf8') }
    // B, offline, saved changes of its own from before A's
    b.updateBook(ids[1], { author: 'Written on B' })
    b.createCollection('Made on B')
    b.changeNotes(ids[0], [{ list: 'annotations', op: 'put', item: { id: 'on B', color: 'blue', text: 'B', createdAt: 2, updatedAt: 2 } }])
    b.flushAll()
    // the cloud client keeps A's under the names, B's beside them
    writeFileSync(join(root, 'library-DESKTOP-PCB.json'), readFileSync(libraryFile()))
    writeFileSync(join(root, 'data', `${ids[0]}-DESKTOP-PCB.json`), readFileSync(join(root, 'data', `${ids[0]}.json`)))
    writeFileSync(libraryFile(), fromA.library)
    writeFileSync(join(root, 'data', `${ids[0]}.json`), fromA.data)
    // A starts again, in a synced folder, with its backups
    const again = new LibraryStore(root, 'en', { versionsDir: versions[0], backupDir: backups() })
    again.watchExternalChanges(() => undefined)
    again.stopWatching()
    return { a: again, ids }
  }

  it('are merged in, written, and moved to the backups, never deleted', async () => {
    const { a, ids } = await withCopies()
    expect(a.mergeConflictCopies()).toBe(2)
    expect(a.getBook(ids[1])?.author).toBe('Written on B')
    expect(a.getState().collections.map((c) => c.name)).toEqual(['Made on B'])
    expect(a.getBookData(ids[0]).annotations.map((n) => n.id).sort()).toEqual(['on A', 'on B'])
    expect(onDisk().collections.map((c) => c.name)).toEqual(['Made on B'])
    expect(readdirSync(root).filter((name) => name.includes('DESKTOP'))).toEqual([])
    expect(readdirSync(join(root, 'data')).filter((name) => name.includes('DESKTOP'))).toEqual([])
    expect(readdirSync(join(backups(), 'conflicts')).map((name) => name.replace(/^\d+-/, '')).sort()).toEqual([`${ids[0]}-DESKTOP-PCB.json`, 'library-DESKTOP-PCB.json'])
    expect(a.syncCounts.conflictCopies).toBe(2)
  })

  it("leave a copy that isn't one where it is, and a copy for a book not there yet", async () => {
    const { a } = await withCopies()
    writeFileSync(join(root, 'library (1).json'), 'not a library')
    writeFileSync(join(root, 'data', '0b6a6d1e-3c2f-4a5b-9e8d-7c6b5a4f3e2d (1).json'), JSON.stringify({ annotations: [], bookmarks: [] }))
    expect(a.mergeConflictCopies()).toBe(2)
    expect(readdirSync(root)).toContain('library (1).json')
    expect(readdirSync(join(root, 'data'))).toContain('0b6a6d1e-3c2f-4a5b-9e8d-7c6b5a4f3e2d (1).json')
  })

  it("aren't moved while what they hold can't be written", async () => {
    const { a } = await withCopies()
    const write = vi.spyOn(a as unknown as { writeJson(path: string, data: unknown): boolean }, 'writeJson').mockReturnValue(false)
    ;(a as unknown as { health: { saveFailure?: string } }).health.saveFailure = 'diskFull'
    a.mergeConflictCopies()
    expect(readdirSync(root)).toContain('library-DESKTOP-PCB.json')
    write.mockRestore()
  })
})

describe('two PCs taking in each other’s library.json', () => {
  it('settle on one file after books added on both at once, and write no more', async () => {
    const { a, b } = await twoPCs()
    vi.useFakeTimers()
    const common = readFileSync(libraryFile(), 'utf8')
    writeFileSync(join(src, 'A1.epub'), 'a1')
    writeFileSync(join(src, 'A2.epub'), 'a2')
    writeFileSync(join(src, 'B1.epub'), 'b1')
    await a.importFiles([join(src, 'A1.epub'), join(src, 'A2.epub')])
    a.createCollection('A shelf')
    a.flushLibrary()
    // B adds its own before A's save reaches it
    writeFileSync(libraryFile(), common)
    await b.importFiles([join(src, 'B1.epub')])
    b.createCollection('B shelf')
    b.flushLibrary()
    const writes: string[] = []
    let last = readFileSync(libraryFile(), 'utf8')
    for (let round = 0; round < 5; round++) {
      for (const store of [a, b]) {
        store.reloadLibrary()
        vi.advanceTimersByTime(1000)
        await store.savesDone()
        const now = readFileSync(libraryFile(), 'utf8')
        if (now !== last) writes.push(`round ${round}`)
        last = now
      }
    }
    // they settle within the first round or two, and then the file stays as it is
    expect(writes.filter((w) => w >= 'round 2')).toEqual([])
    for (const store of [a, b]) {
      expect(store.getState().books).toHaveLength(5)
      expect(store.getState().collections.map((c) => c.name).sort()).toEqual(['A shelf', 'B shelf'])
    }
  })
})

describe('copies cloud clients kept, listing books in other orders', () => {
  it('are merged to one library that both PCs then leave as it is', async () => {
    const { a, b } = await twoPCs()
    vi.useFakeTimers()
    const file = JSON.parse(readFileSync(libraryFile(), 'utf8'))
    const extra = (id: string, order: number): object => ({ ...file.books[0], id, fileName: `${id}.epub`, hash: id, order, title: id })
    // two copies, each with a book of its own, listing the books in another order
    writeFileSync(join(root, 'library-PC-X.json'), JSON.stringify({ ...file, books: [extra('x0000000-0000-4000-8000-000000000001', -5), ...file.books].reverse() }))
    writeFileSync(join(root, 'library (1).json'), JSON.stringify({ ...file, books: [...file.books, extra('y0000000-0000-4000-8000-000000000002', -6)] }))
    const withBackups = new LibraryStore(root, 'en', { versionsDir: versions[0], backupDir: join(versions[0], 'backups') })
    withBackups.watchExternalChanges(() => undefined)
    withBackups.stopWatching()
    expect(withBackups.mergeConflictCopies()).toBe(2)
    let last = readFileSync(libraryFile(), 'utf8')
    const writes: number[] = []
    for (let round = 0; round < 4; round++) {
      for (const store of [b, withBackups, a]) {
        store.reloadLibrary()
        vi.advanceTimersByTime(1000)
        await store.savesDone()
        const now = readFileSync(libraryFile(), 'utf8')
        if (now !== last) writes.push(round)
        last = now
      }
    }
    expect(writes.filter((round) => round > 0)).toEqual([])
    for (const store of [a, b, withBackups]) expect(store.getState().books).toHaveLength(4)
  })
})

describe('tombstones.json that cannot be read', () => {
  it('is never written over: half synced (damaged) or held (unreadable)', async () => {
    const { a, ids } = await twoPCs()
    const path = join(root, 'tombstones.json')
    writeFileSync(path, '{"books":{"abc":12')
    await a.removeBooks([ids[1]])
    a.flushLibrary()
    expect(readFileSync(path, 'utf8')).toBe('{"books":{"abc":12')
    // ...and the removal is kept here, written once the file can be read
    expect(a.getState().books.map((x) => x.id)).toEqual([ids[0]])
    rmSync(path)
    mkdirSync(path)
    a.updateSettings({ librarySort: 'title' })
    a.flushLibrary()
    expect(a.getHealth().saveFailure).toBeUndefined()
    rmSync(path, { recursive: true })
    a.updateSettings({ librarySort: 'author' })
    a.flushLibrary()
    expect(JSON.parse(readFileSync(path, 'utf8')).books[ids[1]]).toBeGreaterThan(0)
  })
})

describe('a book removed whose file is still there', () => {
  it('is not taken back as a found book, nor by turning sync on or off', async () => {
    const { a, ids } = await twoPCs()
    const book = a.getBook(ids[1])!
    const file = join(root, 'books', book.fileName)
    const bytes = readFileSync(file)
    await a.removeBooks([ids[1]])
    a.flushLibrary()
    // its file's deletion hasn't come yet (or failed: the file was held)
    writeFileSync(file, bytes)
    expect(await a.adoptOrphans()).toBe(0)
    expect(a.getBook(ids[1])).toBeUndefined()
    // a 1.10 PC writes library.json with it; this PC's library is merged in, as when sync is turned off
    const listed = JSON.parse(readFileSync(libraryFile(), 'utf8'))
    listed.books.push({ ...book })
    writeFileSync(libraryFile(), JSON.stringify(listed))
    const local = new LibraryStore(mkdtempSync(join(tmpdir(), 'pagewell-local-')), 'en')
    local.mergeFrom(root, { takeSettings: true })
    expect(local.getState().books.map((x) => x.id)).toEqual([ids[0]])
  })
})

describe("a book's data file written whole by 1.10", () => {
  it("doesn't lose a highlight this PC added, though the book's data isn't loaded here", async () => {
    const { a, ids } = await twoPCs()
    const id = ids[0]
    const path = join(root, 'data', `${id}.json`)
    a.changeNotes(id, [{ list: 'annotations', op: 'put', item: { id: 'mine', color: 'yellow', text: 'm', createdAt: 5, updatedAt: 5 } }])
    a.flushBookData(id)
    await a.versionsKept()
    // a 1.10 PC, which read the file before that highlight, writes it whole with one of its own
    writeFileSync(path, JSON.stringify({ annotations: [{ id: 'old', color: 'blue', text: 'o', createdAt: 1, updatedAt: 1 }], bookmarks: [] }))
    // the next start here: nothing of the book loaded yet
    const later = pc(versions[0])
    expect(later.getBookData(id).annotations.map((n) => n.id).sort()).toEqual(['mine', 'old'])
    later.flushBookData(id)
    expect(JSON.parse(readFileSync(path, 'utf8')).annotations.map((n: { id: string }) => n.id).sort()).toEqual(['mine', 'old'])
  })
})

describe('three PCs on one folder', () => {
  it('a field changed twice on one PC is not undone by the merge on another, whatever came in between', async () => {
    const { a, b, ids } = await twoPCs()
    versions.push(mkdtempSync(join(tmpdir(), 'pagewell-vc-')))
    const c = pc(versions[2])
    // (a clock that goes on from the time the library was made above)
    vi.useFakeTimers({ now: Date.now() + 60_000 })
    const tick = (): void => {
      vi.setSystemTime(Date.now() + 60_000)
    }
    const common = readFileSync(libraryFile(), 'utf8')
    // C renames the second book; A takes that in
    c.updateBook(ids[1], { title: 'Named on C' })
    c.flushLibrary()
    const fromC = readFileSync(libraryFile(), 'utf8')
    expect(a.reloadLibrary()).toBe(true)
    tick()
    // a minute later B, without C's, sets the first book's author to x; A takes that in and saves the two together
    writeFileSync(libraryFile(), common)
    b.updateBook(ids[0], { author: 'x' })
    b.flushLibrary()
    expect(a.reloadLibrary()).toBe(true)
    a.flushLibrary()
    tick()
    // then B gets C's file (not A's), takes it in and saves; then sets the author again, to y
    writeFileSync(libraryFile(), fromC)
    expect(b.reloadLibrary()).toBe(true)
    b.flushLibrary()
    tick()
    b.updateBook(ids[0], { author: 'y' })
    b.flushLibrary()
    // A takes in B's: its latest common version with B is B's first, not C's from before it
    expect(a.reloadLibrary()).toBe(true)
    expect(a.getBook(ids[0])?.author).toBe('y')
    expect(a.getBook(ids[1])?.title).toBe('Named on C')
  })
})

describe('reading time from two PCs', () => {
  it('stays cleared when cleared on one, and a removed book’s comes back on neither', async () => {
    const { a, b, ids } = await twoPCs()
    const day = new Date(2026, 10, 3)
    a.addReadingTime(600, day, ids[0])
    a.addReadingTime(300, day, ids[1])
    a.flushLibrary()
    expect(b.reloadLibrary()).toBe(true)
    // A removes the second book; B, which hadn't taken that in, saves its reading time
    const before = readFileSync(libraryFile(), 'utf8')
    await a.removeBooks([ids[1]])
    a.flushLibrary()
    writeFileSync(libraryFile(), before)
    b.addReadingTime(60, day, ids[0])
    b.flushLibrary()
    expect(a.reloadLibrary()).toBe(true)
    expect(a.getState().stats.books?.[ids[1]]).toBeUndefined()
    // A clears its reading time; B, from before the clear, saves its own; A takes that in: still cleared, on both
    a.flushLibrary()
    a.clearStats()
    a.flushLibrary()
    const cleared = readFileSync(libraryFile(), 'utf8')
    writeFileSync(libraryFile(), before)
    b.addReadingTime(30, day, ids[0])
    b.flushLibrary()
    expect(a.reloadLibrary()).toBe(true)
    expect(a.getState().stats.days['2026-11-03']).toBeUndefined()
    writeFileSync(libraryFile(), cleared)
    expect(b.reloadLibrary()).toBe(true)
    expect(b.getState().stats.days['2026-11-03']).toBeUndefined()
  })
})

describe("each PC's reading time in a file of its own", () => {
  const day = new Date(2026, 11, 20, 9)
  const today = '2026-12-20'
  /** A synced store with this PC's id. */
  function device(name: string, versionsDir: string): LibraryStore {
    const store = new LibraryStore(root, 'en', { versionsDir, deviceId: `pc-${name}` })
    store.watchExternalChanges(() => undefined)
    store.stopWatching()
    return store
  }
  async function twoDevices(): Promise<{ a: LibraryStore; b: LibraryStore; ids: string[] }> {
    const { ids } = await twoPCs()
    return { a: device('a', versions[0]), b: device('b', versions[1]), ids }
  }
  const takeIn = (...stores: LibraryStore[]): void => {
    for (const store of stores) {
      const internal = store as unknown as { readStatsFiles(): void }
      internal.readStatsFiles()
      store.reloadLibrary()
    }
  }

  it('adds up what each PC read, offline or not, and counts nothing twice', async () => {
    const { a, b, ids } = await twoDevices()
    a.addReadingTime(600, day, ids[0])
    b.addReadingTime(900, day, ids[0])
    // the two save at once, offline: each its own file
    a.flushLibrary()
    b.flushLibrary()
    for (let round = 0; round < 3; round++) {
      takeIn(a, b)
      a.flushLibrary()
      b.flushLibrary()
    }
    for (const store of [a, b]) {
      expect(store.getState().stats.days[today]).toBe(1500)
      expect(store.getState().stats.books?.[ids[0]]?.[today]).toBe(1500)
    }
    expect(JSON.parse(readFileSync(join(root, 'stats', 'pc-a.json'), 'utf8')).days[today]).toBe(600)
    expect(JSON.parse(readFileSync(join(root, 'stats', 'pc-b.json'), 'utf8')).days[today]).toBe(900)
    expect(JSON.parse(readFileSync(libraryFile(), 'utf8')).stats.days[today]).toBeUndefined()
  })

  it("adds the library's reading time from before, once", async () => {
    const { a, ids } = await twoPCs()
    // read before each PC kept a file of its own (1.10, or this version before)
    a.addReadingTime(300, day, ids[0])
    a.flushLibrary()
    const [pa, pb] = [device('a', versions[0]), device('b', versions[1])]
    pa.addReadingTime(600, day, ids[0])
    pa.flushLibrary()
    takeIn(pb)
    pb.flushLibrary()
    takeIn(pa)
    for (const store of [pa, pb]) expect(store.getState().stats.days[today]).toBe(900)
  })

  it("a clear on one PC clears all, and what is read after it counts", async () => {
    const { a, b, ids } = await twoDevices()
    a.addReadingTime(600, day, ids[0])
    b.addReadingTime(900, day, ids[0])
    a.flushLibrary()
    b.flushLibrary()
    takeIn(a, b)
    a.clearStats()
    a.flushLibrary()
    takeIn(b)
    b.flushLibrary()
    for (const store of [a, b]) expect(store.getState().stats.days[today]).toBeUndefined()
    expect(JSON.parse(readFileSync(join(root, 'stats', 'pc-b.json'), 'utf8')).days[today]).toBeUndefined()
    const tomorrow = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000)
    b.addReadingTime(120, tomorrow, ids[0])
    b.flushLibrary()
    takeIn(a)
    expect(Object.values(a.getState().stats.days)).toEqual([120])
  })

  it('turning sync off keeps every PC’s reading time', async () => {
    const { a, b, ids } = await twoDevices()
    a.addReadingTime(600, day, ids[0])
    b.addReadingTime(900, day, ids[0])
    a.flushLibrary()
    b.flushLibrary()
    const local = new LibraryStore(mkdtempSync(join(tmpdir(), 'pagewell-local-')), 'en')
    local.mergeFrom(root, { takeSettings: true })
    expect(local.getState().stats.days[today]).toBe(1500)
  })
})

describe('what merging met, counted on this PC', () => {
  it('counts merges and fields both PCs changed, and keeps the counts for the next start', async () => {
    const { a, b, ids } = await twoPCs()
    const common = readFileSync(libraryFile(), 'utf8')
    a.updateBook(ids[0], { title: 'A' })
    a.flushLibrary()
    writeFileSync(libraryFile(), common)
    b.updateBook(ids[0], { title: 'B' })
    b.flushLibrary()
    expect(a.reloadLibrary()).toBe(true)
    expect(a.syncCounts).toMatchObject({ merges: 1, conflicts: 1, noAncestor: 0 })
    const later = pc(versions[0])
    expect(later.syncCounts).toMatchObject({ merges: 1, conflicts: 1 })
  })

  it('tells once that a PC with Pagewell 1.10 writes the library, and not for a first start or a restore', async () => {
    const { a, ids } = await twoPCs()
    // a library 1.10 wrote, opened by this version for the first time: nothing to tell
    expect(a.getHealth().olderPagewell).toBeUndefined()
    a.updateBook(ids[0], { author: 'A' })
    a.flushLibrary()
    const by110 = (title: string): void => {
      const file = JSON.parse(readFileSync(libraryFile(), 'utf8'))
      delete file.sync
      file.books[0].title = title
      writeFileSync(libraryFile(), JSON.stringify(file))
    }
    by110('Renamed on 1.10')
    expect(a.reloadLibrary()).toBe(true)
    expect(a.getHealth().olderPagewell).toBe(true)
    expect(a.syncCounts.olderPagewell).toBe(1)
    // the next start: counted (at the start, and again), not told again
    await a.versionsKept()
    const later = pc(versions[0])
    by110('Again on 1.10')
    expect(later.reloadLibrary()).toBe(true)
    expect(later.getHealth().olderPagewell).toBeUndefined()
    expect(later.syncCounts.olderPagewell).toBeGreaterThanOrEqual(2)
    const counted = later.syncCounts.olderPagewell
    // a library restored from a backup has a lineage of its own: not 1.10's
    const restored = JSON.parse(readFileSync(libraryFile(), 'utf8'))
    writeFileSync(libraryFile(), JSON.stringify({ ...restored, restoredAt: Date.now() + 1000, sync: { id: 'restored-1', at: Date.now() + 1000, from: [] } }))
    expect(later.reloadLibrary()).toBe(true)
    expect(later.syncCounts.olderPagewell).toBe(counted)
  })
})
