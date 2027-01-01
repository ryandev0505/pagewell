import { execFileSync } from 'child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { basename, join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConflictCopies, conflictCopyOf } from '../src/main/conflict-copies'
import { LibraryStore } from '../src/main/library-store'
import type { Annotation, BookData } from '../src/shared/types'

// Two PCs change one file of a synced library before either has the other's: the cloud drive keeps
// one under the name, and the other beside it. What only that one holds was gone from both PCs.

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-copies-'))
  mkdirSync(join(dir, 'src'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }))

const file = (name: string, text = name): string => {
  const path = join(dir, 'src', name)
  writeFileSync(path, text)
  return path
}
const highlight = (id: string, more: Partial<Annotation> = {}): Annotation => ({ id, color: 'yellow', cfi: `epubcfi(/6/8!/4/${[...id].reduce((n, c) => n * 31 + c.charCodeAt(0), 7) % 9973}/1:0)`, text: `words of ${id}`, createdAt: 1, updatedAt: 1, ...more })

/** A PC with its own copy of the synced folder. */
class PC {
  readonly root: string
  store!: LibraryStore
  told: { library: boolean; bookId?: string }[] = []
  constructor(readonly name: string) {
    this.root = join(dir, name)
  }
  open(): LibraryStore {
    this.store = new LibraryStore(this.root, 'en', { seenCopies: join(dir, `${this.name}-copies.json`), copiesAfterMs: 200, readRetryMs: 0 })
    this.store.watchExternalChanges((change) => this.told.push(change))
    this.store.takeConflictCopies()
    return this.store
  }
  quit(): void {
    this.store.flushAll()
    this.store.stopWatching()
  }
  titles(): string[] {
    return this.store.getState().books.map((b) => b.title).sort()
  }
  marks(title: string): string[] {
    return this.store.getBookData(this.id(title)).annotations.map((a) => a.id).sort()
  }
  id(title: string): string {
    return this.store.getState().books.find((b) => b.title === title)!.id
  }
  /** Deletes highlights as the reader's window does. */
  unmark(title: string, ...ids: string[]): void {
    const { annotations } = this.store.getBookData(this.id(title))
    this.store.saveBookData(this.id(title), { annotations: annotations.filter((a) => !ids.includes(a.id)), removedNotes: Object.fromEntries(ids.map((id) => [id, Date.now()])) })
  }
  /** The copies still to be read, and those that were. */
  copies(): string[] {
    return filesOf(this.root).filter((path) => conflictCopyOf(basename(path)))
  }
  taken(): string[] {
    return filesOf(this.root).filter((path) => path.endsWith('.taken'))
  }
}

const JSON_FILES = /^(library|data[\\/][\w-]+)\.json$/
/** The files of a library, by their path in it. */
function filesOf(root: string): string[] {
  const inRoot = readdirSync(root).filter((name) => statSync(join(root, name)).isFile())
  return [...inRoot, ...['books', 'covers', 'data'].flatMap((d) => readdirSync(join(root, d)).map((name) => join(d, name)))].filter((name) => !/\.(bak|tmp|part)$/.test(name))
}

/** What each file was when the two were last the same. */
type Base = Map<string, string>
const contents = (pc: PC): Base => new Map(filesOf(pc.root).map((rel) => [rel, readFileSync(join(pc.root, rel), 'latin1')]))

/**
 * A cloud drive brings the two folders together: `first` was sooner, so where both changed a file
 * its version keeps the name and the other PC's is kept beside it (as OneDrive names it).
 */
function sync(first: PC, second: PC, base: Base): Base {
  const [a, b] = [contents(first), contents(second)]
  const write = (rel: string, text: string): void => {
    for (const pc of [first, second]) {
      if (existsSync(join(pc.root, rel)) && readFileSync(join(pc.root, rel), 'latin1') === text) continue
      writeFileSync(join(pc.root, rel), text, 'latin1')
    }
  }
  for (const rel of new Set([...a.keys(), ...b.keys(), ...base.keys()])) {
    const [was, one, two] = [base.get(rel), a.get(rel), b.get(rel)]
    if (one === two) continue
    if (one === was && two === undefined) rmSync(join(first.root, rel))
    else if (two === was && one === undefined) rmSync(join(second.root, rel))
    else if (one === was || one === undefined) write(rel, two!)
    else if (two === was || two === undefined) write(rel, one)
    else {
      let name = rel.replace(/\.json$/, `-${second.name}.json`)
      for (let n = 2; existsSync(join(first.root, name)); n++) name = rel.replace(/\.json$/, `-${second.name}-${n}.json`)
      write(name, two)
      write(rel, one)
      expect(rel).toMatch(JSON_FILES)
    }
  }
  return contents(first)
}

/** Two PCs with the same library of two books, which both have opened with it before. */
async function twoPcs(): Promise<{ laptop: PC; desktop: PC; base: Base }> {
  const [laptop, desktop] = [new PC('LAPTOP'), new PC('DESKTOP')]
  laptop.open()
  await laptop.store.importFiles([file('Alice.epub'), file('Emma.epub')])
  laptop.store.saveBookData(laptop.id('Alice'), { annotations: [highlight('old')], location: 'where it opened', progress: 0 })
  laptop.quit()
  cpSync(laptop.root, desktop.root, { recursive: true })
  desktop.open()
  desktop.quit()
  sync(laptop, desktop, contents(laptop))
  laptop.open()
  laptop.quit()
  return { laptop, desktop, base: sync(laptop, desktop, contents(laptop)) }
}
/** Both open again, and again until nothing is on its way: what they show. */
function settle(laptop: PC, desktop: PC, base: Base): void {
  for (let n = 0; n < 6; n++) {
    for (const pc of [laptop, desktop]) {
      pc.open()
      pc.quit()
    }
    base = sync(laptop, desktop, base)
  }
  laptop.open()
  desktop.open()
}
const quit = (...pcs: PC[]): void => pcs.forEach((pc) => pc.quit())

describe('the names cloud drives give a copy', () => {
  it('are known for library.json and the data files, and no other file is taken for one', () => {
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e'
    for (const name of ['library-DESKTOP-1A2B.json', 'library-DESKTOP-1A2B-2.json', "library (Ann's conflicted copy 2026-12-24).json", 'library (小明 的衝突複本 2026-12-24).json', 'library (1).json', 'library 2.json', 'library.sync-conflict-20261224-101112-ABCDEFG.json', 'library（衝突）.json', 'library[1].json', 'library~DESKTOP.json']) {
      expect(conflictCopyOf(name), name).toBe('library')
    }
    for (const name of [`${id}-DESKTOP-1A2B.json`, `${id} (1).json`, `${id} (Ann's conflicted copy 2026-12-24).json`]) expect(conflictCopyOf(name), name).toEqual({ id })
    for (const name of ['library.json', 'library.json.bak', 'library.json.tmp', 'library.json.corrupt-1798132252286', `${id}.json`, `${id}.json.bak`, 'librarything.json', 'notes.json', `${id}x.json`]) expect(conflictCopyOf(name), name).toBeNull()
  })
})

describe('what only a conflicted copy holds', () => {
  for (const sooner of ['LAPTOP', 'DESKTOP']) {
    it(`is on both PCs in the end: a book added, highlights, a collection, a finished mark (${sooner} syncs first)`, async () => {
      const { laptop, desktop, base } = await twoPcs()
      // apart: the laptop is shut before its changes go up
      laptop.open()
      await laptop.store.importFiles([file('Persuasion.epub')])
      laptop.store.saveBookData(laptop.id('Persuasion'), { annotations: [highlight('in the new book')] })
      laptop.store.saveBookData(laptop.id('Alice'), { annotations: [highlight('old'), highlight('laptop')], bookmarks: [{ id: 'b1', cfi: 'epubcfi(/6/2)', createdAt: 3 } as BookData['bookmarks'][number]] })
      laptop.store.updateBook(laptop.id('Emma'), { finished: true, finishedAt: 5 })
      laptop.store.createCollection('Austen', [laptop.id('Emma'), laptop.id('Persuasion')])
      laptop.store.addReadingTime(600, new Date(2026, 11, 24, 9))
      desktop.open()
      desktop.store.updateBook(desktop.id('Emma'), { lastOpenedAt: 9 })
      desktop.store.saveBookData(desktop.id('Alice'), { annotations: [highlight('old'), highlight('desktop')] })
      quit(laptop, desktop)
      const [first, second] = sooner === 'LAPTOP' ? [laptop, desktop] : [desktop, laptop]
      settle(laptop, desktop, sync(first, second, base))
      for (const pc of [laptop, desktop]) {
        expect(pc.titles()).toEqual(['Alice', 'Emma', 'Persuasion'])
        expect(pc.marks('Alice')).toEqual(['desktop', 'laptop', 'old'])
        expect(pc.marks('Persuasion')).toEqual(['in the new book'])
        expect(pc.store.getBookData(pc.id('Alice')).bookmarks).toHaveLength(1)
        expect(pc.store.getBook(pc.id('Emma'))).toMatchObject({ finished: true, finishedAt: 5 })
        const [austen] = pc.store.getState().collections
        expect(austen.bookIds.sort()).toEqual([pc.id('Emma'), pc.id('Persuasion')].sort())
        expect(pc.store.getState().stats.days['2026-12-24']).toBe(600)
      }
      // one copy of library.json and one of Alice's data: taking them made no more, and none is read again
      for (const pc of [laptop, desktop]) {
        expect(pc.copies()).toEqual([])
        expect(pc.taken()).toHaveLength(2)
      }
      quit(laptop, desktop)
    })
  }

  it('is taken once: a highlight or a collection deleted afterwards stays deleted', async () => {
    const { laptop, desktop, base } = await twoPcs()
    laptop.open()
    laptop.store.saveBookData(laptop.id('Alice'), { annotations: [highlight('laptop')] })
    laptop.store.createCollection('Mine', [laptop.id('Emma')])
    desktop.open()
    desktop.store.saveBookData(desktop.id('Alice'), { annotations: [highlight('desktop')] })
    desktop.store.updateBook(desktop.id('Emma'), { wantToRead: true })
    quit(laptop, desktop)
    settle(laptop, desktop, sync(desktop, laptop, base))
    expect(desktop.marks('Alice')).toEqual(['desktop', 'laptop'])
    desktop.unmark('Alice', 'desktop', 'laptop')
    desktop.store.deleteCollection(desktop.store.getState().collections[0].id)
    const at = contents(laptop)
    quit(laptop, desktop)
    settle(laptop, desktop, sync(desktop, laptop, at))
    for (const pc of [laptop, desktop]) {
      expect(pc.marks('Alice')).toEqual([])
      expect(pc.store.getState().collections).toEqual([])
    }
    quit(laptop, desktop)
  })

  it('is not brought back by a PC that opens days later: the first to read it reads it for all', async () => {
    const { laptop, desktop, base } = await twoPcs()
    laptop.open()
    laptop.store.createCollection('Old shelf', [laptop.id('Emma')])
    laptop.store.updateBook(laptop.id('Emma'), { finished: true, finishedAt: 1 })
    quit(laptop)
    let at = sync(laptop, desktop, base)
    // apart: both change library.json and Alice's highlights
    laptop.open()
    laptop.store.saveBookData(laptop.id('Alice'), { annotations: [highlight('old'), highlight('laptop')] })
    laptop.store.updateBook(laptop.id('Emma'), { lastOpenedAt: 5 })
    desktop.open()
    desktop.store.saveBookData(desktop.id('Alice'), { annotations: [highlight('old'), highlight('desktop')] })
    desktop.store.updateBook(desktop.id('Emma'), { wantToRead: true })
    quit(laptop, desktop)
    at = sync(laptop, desktop, at)
    // the laptop reads the copies; then much is deleted on it, and it all syncs
    laptop.open()
    expect(laptop.marks('Alice')).toEqual(['desktop', 'laptop', 'old'])
    laptop.unmark('Alice', 'old', 'desktop')
    laptop.store.deleteCollection(laptop.store.getState().collections[0].id)
    laptop.store.updateBook(laptop.id('Emma'), { finished: false })
    quit(laptop)
    at = sync(laptop, desktop, at)
    // only now is the desktop opened
    settle(laptop, desktop, at)
    for (const pc of [laptop, desktop]) {
      expect(pc.marks('Alice'), pc.name).toEqual(['laptop'])
      expect(pc.store.getState().collections, pc.name).toEqual([])
      expect(pc.store.getBook(pc.id('Emma'))!.finished, pc.name).toBe(false)
    }
    quit(laptop, desktop)
  })

  it('does not undo what the other PC took away meanwhile, though it read on and saved its library', async () => {
    const { laptop, desktop, base } = await twoPcs()
    laptop.open()
    laptop.store.createCollection('Deleted', [laptop.id('Emma')])
    laptop.store.createCollection('Kept', [laptop.id('Alice'), laptop.id('Emma')])
    laptop.store.updateBook(laptop.id('Emma'), { finished: true, finishedAt: 1 })
    laptop.store.addStreamingAudiobook({ source: 'librivox:1', title: 'Streamed', author: '', tracks: [{ title: 't', url: 'https://example.invalid/t.mp3', duration: 5 }] })
    quit(laptop)
    const at = sync(laptop, desktop, base)
    // the laptop is offline: read on, and given a shelf of its own
    laptop.open()
    laptop.store.updateBook(laptop.id('Alice'), { lastOpenedAt: 5 })
    laptop.store.createCollection('Made on the laptop', [laptop.id('Alice')])
    desktop.open()
    const [deleted, kept] = desktop.store.getState().collections
    desktop.store.deleteCollection(deleted.id)
    desktop.store.removeFromCollection(kept.id, [desktop.id('Alice')])
    desktop.store.updateBook(desktop.id('Emma'), { finished: false })
    await desktop.store.removeBooks([desktop.id('Streamed')])
    quit(laptop, desktop)
    settle(laptop, desktop, sync(desktop, laptop, at))
    for (const pc of [laptop, desktop]) {
      expect(pc.titles(), pc.name).toEqual(['Alice', 'Emma'])
      expect(pc.store.getBook(pc.id('Emma'))!.finished, pc.name).toBe(false)
      expect(pc.store.getState().collections.map((c) => [c.name, c.bookIds])).toEqual([
        ['Kept', [pc.id('Emma')]],
        ['Made on the laptop', [pc.id('Alice')]]
      ])
    }
    quit(laptop, desktop)
  })

  it('is what the reader put back, though the other PC only knows that it was taken away', async () => {
    const { laptop, desktop, base } = await twoPcs()
    laptop.open()
    const shelf = laptop.store.createCollection('Shelf', [laptop.id('Alice'), laptop.id('Emma')])
    laptop.store.updateBook(laptop.id('Emma'), { finished: true, finishedAt: 1 })
    laptop.store.removeFromCollection(shelf.id, [laptop.id('Alice')])
    laptop.store.updateBook(laptop.id('Emma'), { finished: false })
    laptop.quit()
    const at = sync(laptop, desktop, base)
    laptop.open()
    laptop.store.addToCollection(shelf.id, [laptop.id('Alice')])
    laptop.store.updateBook(laptop.id('Emma'), { finished: true })
    desktop.open()
    desktop.store.updateBook(desktop.id('Alice'), { lastOpenedAt: 9 })
    quit(laptop, desktop)
    settle(laptop, desktop, sync(desktop, laptop, at))
    for (const pc of [laptop, desktop]) {
      expect(pc.store.getState().collections[0].bookIds.sort(), pc.name).toEqual([pc.id('Alice'), pc.id('Emma')].sort())
      expect(pc.store.getBook(pc.id('Emma'))!.finished, pc.name).toBe(true)
    }
    quit(laptop, desktop)
  })

  it('a highlight deleted on one PC stays deleted, though the other opens before it has heard of that', async () => {
    const { laptop, desktop, base } = await twoPcs()
    laptop.open()
    laptop.store.saveBookData(laptop.id('Alice'), { annotations: [highlight('old'), highlight('laptop')] })
    desktop.open()
    desktop.store.saveBookData(desktop.id('Alice'), { annotations: [highlight('old'), highlight('desktop')] })
    quit(laptop, desktop)
    const at = sync(laptop, desktop, base)
    // both read the copy; the laptop has deleted some by then
    laptop.open()
    laptop.unmark('Alice', 'old', 'desktop')
    desktop.open()
    quit(laptop, desktop)
    settle(laptop, desktop, sync(laptop, desktop, at))
    for (const pc of [laptop, desktop]) expect(pc.marks('Alice'), pc.name).toEqual(['laptop'])
    quit(laptop, desktop)
  })

  it('is a note written into a highlight after it was deleted on the other PC', async () => {
    const { laptop, desktop, base } = await twoPcs()
    laptop.open()
    laptop.unmark('Alice', 'old')
    laptop.quit()
    desktop.open()
    desktop.store.saveBookData(desktop.id('Alice'), { annotations: [highlight('old', { note: 'much thought', updatedAt: Date.now() + 1000 })] })
    desktop.quit()
    settle(laptop, desktop, sync(laptop, desktop, base))
    for (const pc of [laptop, desktop]) expect(pc.store.getBookData(pc.id('Alice')).annotations, pc.name).toMatchObject([{ id: 'old', note: 'much thought' }])
    quit(laptop, desktop)
  })

  it('a book restored from a backup is not dropped, though the copy says it was removed and its file is late', async () => {
    const { laptop, desktop, base } = await twoPcs()
    const backup = readFileSync(join(laptop.root, 'library.json'), 'utf8')
    laptop.open()
    const { id, fileName } = laptop.store.getState().books.find((b) => b.title === 'Emma')!
    const book = readFileSync(join(laptop.root, 'books', fileName))
    await laptop.store.removeBooks([id])
    laptop.quit()
    const at = sync(laptop, desktop, base)
    desktop.open()
    desktop.store.createCollection('Made on the desktop')
    desktop.quit()
    // the laptop is restored (index.ts restoreBackup): the library of the backup, with what was removed since known
    laptop.open()
    const before = laptop.store
    laptop.store.stopWatching()
    writeFileSync(join(laptop.root, 'library.json'), backup)
    laptop.open()
    laptop.store.restoredOver(before)
    laptop.quit()
    // the desktop's goes aside, and is read on both before the restored file has come
    let now = sync(laptop, desktop, at)
    desktop.open()
    expect(desktop.titles()).toEqual(['Alice', 'Emma'])
    desktop.quit()
    writeFileSync(join(laptop.root, 'books', fileName), book)
    now = sync(desktop, laptop, now)
    settle(laptop, desktop, now)
    for (const pc of [laptop, desktop]) {
      expect(pc.titles(), pc.name).toEqual(['Alice', 'Emma'])
      expect(pc.store.getState().collections.map((c) => c.name), pc.name).toEqual(['Made on the desktop'])
      expect(existsSync(join(pc.root, 'books', fileName)), pc.name).toBe(true)
    }
    quit(laptop, desktop)
  })

  it('a book removed where the library was put aside is gone, not left behind without its file', async () => {
    const { laptop, desktop, base } = await twoPcs()
    laptop.open()
    await laptop.store.removeBooks([laptop.id('Emma')])
    desktop.open()
    desktop.store.createCollection('Shelf', [desktop.id('Alice'), desktop.id('Emma')])
    quit(laptop, desktop)
    settle(laptop, desktop, sync(desktop, laptop, base))
    for (const pc of [laptop, desktop]) {
      expect(pc.titles(), pc.name).toEqual(['Alice'])
      expect(pc.store.getState().collections[0].bookIds, pc.name).toEqual([pc.id('Alice')])
    }
    quit(laptop, desktop)
  })

  it('is when a book was last opened, and how far it was read then: Home goes on with it', async () => {
    const { laptop, desktop, base } = await twoPcs()
    laptop.open()
    laptop.store.updateBook(laptop.id('Alice'), { lastOpenedAt: 2000 })
    laptop.store.updateProgress(laptop.id('Alice'), 0.8)
    laptop.store.updateBook(laptop.id('Emma'), { lastOpenedAt: 1000 })
    laptop.store.updateProgress(laptop.id('Emma'), 0.1)
    desktop.open()
    desktop.store.updateBook(desktop.id('Emma'), { lastOpenedAt: 3000 })
    desktop.store.updateProgress(desktop.id('Emma'), 0.5)
    quit(laptop, desktop)
    settle(laptop, desktop, sync(desktop, laptop, base))
    for (const pc of [laptop, desktop]) {
      expect(pc.store.getBook(pc.id('Alice')), pc.name).toMatchObject({ lastOpenedAt: 2000, progress: 0.8 })
      expect(pc.store.getBook(pc.id('Emma')), pc.name).toMatchObject({ lastOpenedAt: 3000, progress: 0.5 })
    }
    quit(laptop, desktop)
  })

  it('is no older title or place: those that are there, made later, stay', async () => {
    const { laptop, desktop, base } = await twoPcs()
    laptop.open()
    laptop.store.updateBook(laptop.id('Emma'), { title: 'Emma, renamed on the laptop' })
    laptop.store.saveBookData(laptop.id('Alice'), { location: 'laptop', progress: 0.9 })
    desktop.open()
    desktop.store.updateBook(desktop.id('Emma'), { title: 'Emma, renamed on the desktop' })
    desktop.store.saveBookData(desktop.id('Alice'), { location: 'desktop', progress: 0.1 })
    quit(laptop, desktop)
    settle(laptop, desktop, sync(desktop, laptop, base))
    for (const pc of [laptop, desktop]) {
      expect(pc.titles()).toEqual(['Alice', 'Emma, renamed on the desktop'])
      expect(pc.store.getBookData(pc.id('Alice'))).toMatchObject({ location: 'desktop', progress: 0.1 })
    }
    quit(laptop, desktop)
  })

  it('a book removed on the other PC does not come back', async () => {
    const { laptop, desktop, base } = await twoPcs()
    laptop.open()
    await laptop.store.removeBooks([laptop.id('Emma')])
    desktop.open()
    desktop.store.updateBook(desktop.id('Alice'), { lastOpenedAt: 9 })
    quit(laptop, desktop)
    settle(laptop, desktop, sync(laptop, desktop, base))
    for (const pc of [laptop, desktop]) expect(pc.titles()).toEqual(['Alice'])
    quit(laptop, desktop)
  })
})

describe('what both PCs changed', () => {
  /** Apart, `first` is changed before `then`; brought together with either PC the sooner to sync. */
  const HOUR = 3_600_000
  const at = <T>(now: number, act: () => T): T => {
    vi.useFakeTimers({ now, toFake: ['Date'] })
    try {
      return act()
    } finally {
      vi.useRealTimers()
    }
  }
  const NOW = Date.now()

  for (const sooner of ['LAPTOP', 'DESKTOP']) {
    it(`is as it was changed last: the place, a title, a shelf's name (${sooner} syncs first)`, async () => {
      const { laptop, desktop, base } = await twoPcs()
      laptop.open()
      const shelf = laptop.store.createCollection('Shelf', [laptop.id('Emma')])
      quit(laptop)
      const together = sync(laptop, desktop, base)
      desktop.open()
      laptop.open()
      const emma = laptop.id('Emma')
      const alice = laptop.id('Alice')
      at(NOW + HOUR, () => {
        desktop.store.saveBookData(alice, { location: 'desktop', progress: 0.2 })
        desktop.store.updateBook(emma, { title: 'Emma of the desktop', wantToRead: true })
        desktop.store.renameCollection(shelf.id, 'Shelf of the desktop')
        laptop.store.updateBook(emma, { author: 'Written on the laptop first' })
      })
      at(NOW + 2 * HOUR, () => {
        laptop.store.saveBookData(alice, { location: 'laptop', progress: 0.5 })
        laptop.store.updateBook(emma, { title: 'Emma of the laptop' })
        laptop.store.renameCollection(shelf.id, 'Shelf of the laptop')
        desktop.store.updateBook(emma, { author: 'Written on the desktop later' })
      })
      quit(laptop, desktop)
      const [first, second] = sooner === 'LAPTOP' ? [laptop, desktop] : [desktop, laptop]
      settle(laptop, desktop, sync(first, second, together))
      for (const pc of [laptop, desktop]) {
        expect(pc.store.getBookData(alice), pc.name).toMatchObject({ location: 'laptop', progress: 0.5 })
        expect(pc.store.getBook(alice), pc.name).toMatchObject({ progress: 0.5 })
        expect(pc.store.getBook(emma), pc.name).toMatchObject({ title: 'Emma of the laptop', author: 'Written on the desktop later', wantToRead: true })
        expect(pc.store.getState().collections[0].name, pc.name).toBe('Shelf of the laptop')
      }
      quit(laptop, desktop)
    })
  }

  for (const sooner of ['LAPTOP', 'DESKTOP']) {
    it(`a shelf deleted, a mark taken back: whichever is the later counts (${sooner} syncs first)`, async () => {
      const { laptop, desktop, base } = await twoPcs()
      laptop.open()
      const alice = laptop.id('Alice')
      const emma = laptop.id('Emma')
      const [gone, kept] = at(NOW, () => ['Deleted last', 'Added to last'].map((name) => laptop.store.createCollection(name, [emma]).id))
      at(NOW, () => laptop.store.updateBook(emma, { finished: true }))
      quit(laptop)
      const together = sync(laptop, desktop, base)
      desktop.open()
      laptop.open()
      at(NOW + HOUR, () => {
        desktop.store.addToCollection(gone, [alice])
        laptop.store.deleteCollection(kept)
        desktop.store.updateBook(alice, { finished: true })
      })
      at(NOW + 2 * HOUR, () => {
        laptop.store.deleteCollection(gone)
        desktop.store.addToCollection(kept, [alice])
        laptop.store.updateBook(emma, { finished: false })
      })
      quit(laptop, desktop)
      const [first, second] = sooner === 'LAPTOP' ? [laptop, desktop] : [desktop, laptop]
      settle(laptop, desktop, sync(first, second, together))
      for (const pc of [laptop, desktop]) {
        expect(pc.store.getState().collections.map((c) => [c.name, [...c.bookIds].sort()]), pc.name).toEqual([['Added to last', [alice, emma].sort()]])
        expect(pc.store.getBook(emma), pc.name).toMatchObject({ finished: false })
        expect(pc.store.getBook(emma)!.finishedAt, pc.name).toBeUndefined()
        expect(pc.store.getBook(alice), pc.name).toMatchObject({ finished: true, finishedAt: expect.any(Number) })
      }
      quit(laptop, desktop)
    })
  }

  for (const sooner of ['LAPTOP', 'DESKTOP']) {
    it(`a mark as finished and its day are one thing: taken back after the day was changed, neither is left (${sooner} syncs first)`, async () => {
      const { laptop, desktop, base } = await twoPcs()
      laptop.open()
      const emma = laptop.id('Emma')
      at(NOW, () => laptop.store.updateBook(emma, { finished: true }))
      quit(laptop)
      const together = sync(laptop, desktop, base)
      laptop.open()
      desktop.open()
      at(NOW + HOUR, () => laptop.store.updateBook(emma, { finishedAt: 946_684_800_000 }))
      at(NOW + 2 * HOUR, () => desktop.store.updateBook(emma, { finished: false }))
      quit(laptop, desktop)
      const [first, second] = sooner === 'LAPTOP' ? [laptop, desktop] : [desktop, laptop]
      settle(laptop, desktop, sync(first, second, together))
      for (const pc of [laptop, desktop]) {
        expect(pc.store.getBook(emma)!.finished, pc.name).toBe(false)
        expect(pc.store.getBook(emma)!.finishedAt, pc.name).toBeUndefined()
      }
      quit(laptop, desktop)
    })
  }

  it('a mark taken back stays so, though it is known from a copy alone and a third PC’s has it still', async () => {
    const { laptop, desktop, base } = await twoPcs()
    laptop.open()
    const emma = laptop.id('Emma')
    laptop.store.updateBook(emma, { finished: true })
    quit(laptop)
    sync(laptop, desktop, base)
    const third = readFileSync(join(laptop.root, 'library.json'), 'utf8')
    desktop.open()
    desktop.store.updateBook(emma, { finished: false })
    quit(desktop)
    laptop.open()
    writeFileSync(join(laptop.root, 'library-DESKTOP.json'), readFileSync(join(desktop.root, 'library.json')))
    laptop.store.takeConflictCopies()
    expect(laptop.store.getBook(emma)!.finished).toBe(false)
    writeFileSync(join(laptop.root, 'library-THIRD.json'), third)
    laptop.store.takeConflictCopies()
    expect(laptop.store.getBook(emma)!.finished).toBe(false)
    expect(laptop.taken()).toHaveLength(2)
    quit(laptop)
  })

  it('a shelf made by a PC whose clock is ahead can be deleted on the other', async () => {
    const { laptop, desktop, base } = await twoPcs()
    desktop.open()
    const { id } = at(NOW + HOUR, () => desktop.store.createCollection('Made an hour ahead'))
    quit(desktop)
    const together = sync(desktop, laptop, base)
    laptop.open()
    laptop.store.deleteCollection(id)
    desktop.open()
    desktop.store.updateBook(desktop.id('Emma'), { wantToRead: true })
    quit(laptop, desktop)
    settle(laptop, desktop, sync(laptop, desktop, together))
    for (const pc of [laptop, desktop]) expect(pc.store.getState().collections, pc.name).toEqual([])
    quit(laptop, desktop)
  })

  it('a shelf deleted stays so, though the other PC’s library.json came while the app was open', async () => {
    const { laptop, desktop, base } = await twoPcs()
    laptop.open()
    const { id } = laptop.store.createCollection('Shelf')
    quit(laptop)
    sync(laptop, desktop, base)
    desktop.open()
    desktop.store.updateBook(desktop.id('Emma'), { wantToRead: true })
    quit(desktop)
    laptop.open()
    laptop.store.deleteCollection(id)
    laptop.store.flushAll()
    // (it takes the name, and the laptop's is put beside it)
    renameSync(join(laptop.root, 'library.json'), join(laptop.root, 'library-LAPTOP.json'))
    writeFileSync(join(laptop.root, 'library.json'), readFileSync(join(desktop.root, 'library.json')))
    laptop.store.reloadLibrary()
    laptop.store.takeConflictCopies()
    expect(laptop.store.getState().collections).toEqual([])
    expect(laptop.store.getBook(laptop.id('Emma'))!.wantToRead).toBe(true)
    quit(laptop)
  })

  for (const sooner of ['LAPTOP', 'DESKTOP']) {
    it(`before a backup was restored is as the backup has it (${sooner} syncs first)`, async () => {
      const { laptop, desktop, base } = await twoPcs()
      laptop.open()
      const emma = laptop.id('Emma')
      const shelf = laptop.store.createCollection('Shelf').id
      quit(laptop)
      let together = sync(laptop, desktop, base)
      const backup = readFileSync(join(laptop.root, 'library.json'), 'utf8')
      laptop.open()
      laptop.store.updateBook(emma, { title: 'A mistake', wantToRead: true, finished: true })
      laptop.store.renameCollection(shelf, 'Another mistake')
      quit(laptop)
      together = sync(laptop, desktop, together)
      desktop.open()
      desktop.store.updateBook(desktop.id('Alice'), { lastOpenedAt: 9 })
      // (never seen on the laptop: kept)
      desktop.store.updateBook(emma, { author: 'Jane Austen' })
      laptop.open()
      const before = laptop.store
      quit(laptop)
      writeFileSync(join(laptop.root, 'library.json'), backup)
      laptop.open()
      laptop.store.restoredOver(before)
      quit(laptop, desktop)
      const [first, second] = sooner === 'LAPTOP' ? [laptop, desktop] : [desktop, laptop]
      settle(laptop, desktop, sync(first, second, together))
      for (const pc of [laptop, desktop]) {
        const book = pc.store.getBook(emma)!
        expect([book.title, book.author, !!book.wantToRead, !!book.finished], pc.name).toEqual(['Emma', 'Jane Austen', false, false])
        expect(pc.store.getState().collections.map((c) => c.name), pc.name).toEqual(['Shelf'])
      }
      quit(laptop, desktop)
    })
  }

  it('is not what a PC only showed: a book opened later at the place it had takes the place of none', async () => {
    const { laptop, desktop, base } = await twoPcs()
    laptop.open()
    const alice = laptop.id('Alice')
    at(NOW + HOUR, () => laptop.store.saveBookData(alice, { location: 'start', progress: 0.1 }))
    quit(laptop)
    const together = sync(laptop, desktop, base)
    laptop.open()
    at(NOW + 2 * HOUR, () => laptop.store.saveBookData(alice, { location: 'read on', progress: 0.5 }))
    desktop.open()
    at(NOW + 3 * HOUR, () => desktop.store.saveBookData(alice, { location: 'start', progress: 0.11, annotations: [highlight('desktop')] }))
    quit(laptop, desktop)
    settle(laptop, desktop, sync(desktop, laptop, together))
    for (const pc of [laptop, desktop]) {
      expect(pc.store.getBookData(alice), pc.name).toMatchObject({ location: 'read on', progress: 0.5 })
      expect(pc.marks('Alice'), pc.name).toContain('desktop')
    }
    quit(laptop, desktop)
  })

  it('is not the page a book opens at the first time, before the other PC’s place has come', async () => {
    const { laptop, desktop, base } = await twoPcs()
    laptop.open()
    const emma = laptop.id('Emma')
    at(NOW + HOUR, () => laptop.store.saveBookData(emma, { location: 'where it opened', progress: 0 }))
    at(NOW + HOUR, () => laptop.store.saveBookData(emma, { location: 'read on', progress: 0.5 }))
    desktop.open()
    at(NOW + 2 * HOUR, () => desktop.store.saveBookData(emma, { location: 'where it opened', progress: 0 }))
    quit(laptop, desktop)
    settle(laptop, desktop, sync(desktop, laptop, base))
    for (const pc of [laptop, desktop]) expect(pc.store.getBookData(emma), pc.name).toMatchObject({ location: 'read on', progress: 0.5 })
    quit(laptop, desktop)
  })

  it('made after the other PC’s was seen wins, though that PC’s clock is an hour ahead', async () => {
    const { laptop, desktop, base } = await twoPcs()
    laptop.open()
    const emma = laptop.id('Emma')
    at(NOW + HOUR, () => laptop.store.updateBook(emma, { title: 'Ahead of time' }))
    quit(laptop)
    const together = sync(laptop, desktop, base)
    // (it has seen that title, and gives it another: by its clock, before the laptop did)
    desktop.open()
    at(NOW, () => desktop.store.updateBook(emma, { title: 'Seen, and changed' }))
    laptop.open()
    laptop.store.updateBook(laptop.id('Alice'), { wantToRead: true })
    quit(laptop, desktop)
    settle(laptop, desktop, sync(laptop, desktop, together))
    for (const pc of [laptop, desktop]) expect(pc.store.getBook(emma)!.title, pc.name).toBe('Seen, and changed')
    quit(laptop, desktop)
  })

  it('with no time to tell by, as an older version saves it, or read from the book’s file, stays as it is', async () => {
    const { laptop, desktop, base } = await twoPcs()
    const emma = laptop.open().getState().books.find((b) => b.title === 'Emma')!.id
    laptop.store.updateBook(emma, { title: 'From the file', metadataReady: true })
    expect(laptop.store.getBook(emma)!.edited).toBeUndefined()
    desktop.open()
    desktop.store.updateBook(desktop.id('Alice'), { wantToRead: true })
    quit(laptop, desktop)
    const copy = JSON.parse(readFileSync(join(laptop.root, 'library.json'), 'utf8'))
    copy.books.find((b: { id: string }) => b.id === emma).edited = { title: 'a year ago', author: 1e300, __proto__: 5 }
    copy.books.find((b: { id: string }) => b.id === emma).author = { not: 'a name' }
    writeFileSync(join(laptop.root, 'library.json'), JSON.stringify(copy))
    settle(laptop, desktop, sync(desktop, laptop, base))
    for (const pc of [laptop, desktop]) expect(pc.store.getBook(emma), pc.name).toMatchObject({ title: 'Emma', author: '' })
    quit(laptop, desktop)
  })
})

describe('copies that are there already', () => {
  it('as the first version that reads them starts are left alone: old ones would bring back what was deleted', async () => {
    const { laptop } = await twoPcs()
    rmSync(join(dir, 'LAPTOP-copies.json'))
    cpSync(join(laptop.root, 'library.json'), join(laptop.root, 'library-OLD.json'))
    laptop.open()
    laptop.store.removeBooks([laptop.id('Emma')])
    laptop.store.saveBookData(laptop.id('Alice'), { annotations: [] })
    cpSync(join(laptop.root, 'data', `${laptop.id('Alice')}.json`), join(laptop.root, 'data', `${laptop.id('Alice')}-OLD.json`))
    laptop.quit()
    rmSync(join(dir, 'LAPTOP-copies.json'))
    laptop.open()
    expect(laptop.titles()).toEqual(['Alice'])
    expect(laptop.marks('Alice')).toEqual([])
    laptop.quit()
  })
})

describe('a copy that comes while the app is open', () => {
  it('is taken a moment later, told of, and saved', async () => {
    const { laptop } = await twoPcs()
    laptop.open()
    const alice = laptop.id('Alice')
    const theirs = JSON.parse(readFileSync(join(laptop.root, 'data', `${alice}.json`), 'utf8')) as BookData
    writeFileSync(join(laptop.root, 'data', `${alice}-DESKTOP.json`), JSON.stringify({ ...theirs, annotations: [highlight('theirs')] }))
    await expect.poll(() => laptop.marks('Alice'), { timeout: 4000 }).toEqual(['old', 'theirs'])
    expect(laptop.told).toContainEqual({ library: false, bookId: alice })
    expect(readFileSync(join(laptop.root, 'data', `${alice}.json`), 'utf8')).toContain('words of theirs')
    laptop.quit()
  })

  it('half of it, or something else under such a name, is no copy yet; whole, it is taken', async () => {
    const { laptop } = await twoPcs()
    laptop.open()
    const alice = laptop.id('Alice')
    const copy = join(laptop.root, 'data', `${alice}-DESKTOP.json`)
    const whole = JSON.stringify({ annotations: [highlight('theirs')], bookmarks: [] })
    writeFileSync(copy, whole.slice(0, 40))
    writeFileSync(join(laptop.root, 'library-notes.json'), JSON.stringify(['my own notes']))
    laptop.store.takeConflictCopies()
    expect(laptop.marks('Alice')).toEqual(['old'])
    expect(laptop.titles()).toEqual(['Alice', 'Emma'])
    writeFileSync(copy, whole)
    laptop.store.takeConflictCopies()
    expect(laptop.marks('Alice')).toEqual(['old', 'theirs'])
    laptop.quit()
  })

  it('a book whose file has not come yet is added once it has', async () => {
    const { laptop, desktop } = await twoPcs()
    desktop.open()
    await desktop.store.importFiles([file('Persuasion.epub')])
    desktop.quit()
    laptop.open()
    const { fileName } = desktop.store.getState().books.find((b) => b.title === 'Persuasion')!
    cpSync(join(desktop.root, 'library.json'), join(laptop.root, 'library-DESKTOP.json'))
    laptop.store.takeConflictCopies()
    expect(laptop.titles()).toEqual(['Alice', 'Emma'])
    cpSync(join(desktop.root, 'books', fileName), join(laptop.root, 'books', `${fileName}.part`))
    renameSync(join(laptop.root, 'books', `${fileName}.part`), join(laptop.root, 'books', fileName))
    await expect.poll(() => laptop.titles(), { timeout: 4000 }).toEqual(['Alice', 'Emma', 'Persuasion'])
    laptop.quit()
  })

  it('of a copy that waits for a book, nothing else is taken a second time', async () => {
    const { laptop, desktop } = await twoPcs()
    desktop.open()
    await desktop.store.importFiles([file('Persuasion.epub')])
    const { id, fileName } = desktop.store.getState().books.find((b) => b.title === 'Persuasion')!
    desktop.store.createCollection('Austen', [desktop.id('Emma'), id])
    desktop.store.createCollection('Other', [desktop.id('Alice')])
    desktop.store.addReadingTime(60, new Date(2026, 11, 25), id)
    desktop.quit()
    laptop.open()
    cpSync(join(desktop.root, 'library.json'), join(laptop.root, 'library-DESKTOP.json'))
    laptop.store.takeConflictCopies()
    const shelves = (): (string | string[])[][] => laptop.store.getState().collections.map((c) => [c.name, c.bookIds])
    expect(shelves()).toEqual([['Austen', [laptop.id('Emma')]], ['Other', [laptop.id('Alice')]]])
    // what is left to be taken is a copy of its own, for every PC
    expect(laptop.taken()).toEqual(['library-DESKTOP.json.taken'])
    expect(laptop.copies()).toEqual(['library-DESKTOP.rest.json'])
    laptop.store.deleteCollection(laptop.store.getState().collections[1].id)
    laptop.store.removeFromCollection(laptop.store.getState().collections[0].id, [laptop.id('Emma')])
    cpSync(join(desktop.root, 'books', fileName), join(laptop.root, 'books', fileName))
    laptop.store.takeConflictCopies()
    expect(laptop.titles()).toEqual(['Alice', 'Emma', 'Persuasion'])
    expect(shelves()).toEqual([['Austen', [id]]])
    expect(laptop.store.getState().stats.books?.[id]).toEqual({ '2026-12-25': 60 })
    expect(laptop.copies()).toEqual([])
    laptop.quit()
  })

  it('a book whose file never comes, removed on the other PC, is waited for a week', async () => {
    const { laptop, desktop } = await twoPcs()
    desktop.open()
    await desktop.store.importFiles([file('Persuasion.epub')])
    desktop.quit()
    laptop.open()
    cpSync(join(desktop.root, 'library.json'), join(laptop.root, 'library-DESKTOP.json'))
    laptop.store.takeConflictCopies()
    const [rest] = laptop.copies()
    laptop.store.takeConflictCopies()
    expect(laptop.copies()).toEqual([rest])
    vi.useFakeTimers({ now: Date.now() + 8 * 24 * 60 * 60_000, toFake: ['Date'] })
    laptop.store.takeConflictCopies()
    vi.useRealTimers()
    expect(laptop.copies()).toEqual([])
    expect(laptop.titles()).toEqual(['Alice', 'Emma'])
    laptop.quit()
  })

  it('the same book added on both PCs has the highlights of both, though the other PC’s come later', async () => {
    const { laptop, desktop } = await twoPcs()
    for (const pc of [laptop, desktop]) {
      pc.open()
      await pc.store.importFiles([file('Persuasion.epub')])
      pc.store.saveBookData(pc.id('Persuasion'), { annotations: [highlight(pc.name)] })
      if (pc === desktop) pc.quit()
      else pc.store.flushAll()
    }
    const theirs = desktop.store.getState().books.find((b) => b.title === 'Persuasion')!.id
    cpSync(join(desktop.root, 'library.json'), join(laptop.root, 'library-DESKTOP.json'))
    laptop.store.takeConflictCopies()
    expect(laptop.titles()).toEqual(['Alice', 'Emma', 'Persuasion'])
    cpSync(join(desktop.root, 'data', `${theirs}.json`), join(laptop.root, 'data', `${theirs}.json`))
    await expect.poll(() => laptop.marks('Persuasion'), { timeout: 4000 }).toEqual(['DESKTOP', 'LAPTOP'])
    // (removed here afterwards, it is not added for what was waited for)
    expect(laptop.copies()).toEqual([])
    laptop.quit()
  })

  it('that can not be renamed as it is read is renamed later', async () => {
    const { laptop } = await twoPcs()
    laptop.open()
    const alice = laptop.id('Alice')
    const copy = join(laptop.root, 'data', `${alice}-DESKTOP.json`)
    writeFileSync(copy, JSON.stringify({ annotations: [highlight('theirs')], bookmarks: [] }))
    // (as when another program holds it)
    execFileSync('icacls', [copy, '/deny', '*S-1-1-0:(DE)'])
    execFileSync('icacls', [join(laptop.root, 'data'), '/deny', '*S-1-1-0:(DC)'])
    try {
      laptop.store.takeConflictCopies()
      expect(existsSync(copy)).toBe(true)
    } finally {
      execFileSync('icacls', [join(laptop.root, 'data'), '/remove:d', '*S-1-1-0'])
      execFileSync('icacls', [copy, '/remove:d', '*S-1-1-0'])
    }
    laptop.unmark('Alice', 'old', 'theirs')
    laptop.quit()
    laptop.open()
    expect(laptop.copies()).toEqual([])
    expect(laptop.taken()).toHaveLength(1)
    expect(laptop.marks('Alice')).toEqual([])
    laptop.quit()
  })

  it('leaves no file behind at each look while the library can not be saved', async () => {
    const { laptop, desktop } = await twoPcs()
    desktop.open()
    await desktop.store.importFiles([file('Persuasion.epub')])
    desktop.quit()
    laptop.open()
    const before = filesOf(laptop.root).length
    cpSync(join(desktop.root, 'library.json'), join(laptop.root, 'library-DESKTOP.json'))
    // (nothing can be written over library.json, and there is something to write)
    mkdirSync(join(laptop.root, 'library.json.tmp'))
    laptop.store.updateBook(laptop.id('Emma'), { title: 'Emma, not saved' })
    laptop.store.flushLibrary()
    for (let n = 0; n < 5; n++) laptop.store.takeConflictCopies()
    expect(filesOf(laptop.root)).toHaveLength(before + 1)
    rmSync(join(laptop.root, 'library.json.tmp'), { recursive: true })
    laptop.store.retrySave()
    laptop.store.takeConflictCopies()
    expect(laptop.copies()).toEqual(['library-DESKTOP.rest.json'])
    laptop.quit()
  })

  it('many that wait keep no other from being read', async () => {
    const { laptop } = await twoPcs()
    laptop.open()
    const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
    for (let n = 0; n < 14; n++) writeFileSync(join(laptop.root, 'data', `${id(n)}-DESKTOP.json`), JSON.stringify({ annotations: [highlight('a')], bookmarks: [] }))
    for (let n = 0; n < 2; n++) laptop.store.takeConflictCopies()
    writeFileSync(join(laptop.root, 'data', `${laptop.id('Emma')}-DESKTOP.json`), JSON.stringify({ annotations: [highlight('theirs')], bookmarks: [] }))
    laptop.store.takeConflictCopies()
    expect(laptop.marks('Emma')).toEqual(['theirs'])
    // nor one another that waits: the book of the last has come
    const last = { ...laptop.store.getState().books[0], id: id(13), title: 'Come later', hash: 'later', fileName: '', source: 'librivox:9' }
    writeFileSync(join(laptop.root, 'library-DESKTOP.json'), JSON.stringify({ version: 1, books: [last], collections: [], settings: {}, stats: { days: {} } }))
    for (let n = 0; n < 3; n++) laptop.store.takeConflictCopies()
    expect(laptop.marks('Come later')).toEqual(['a'])
    laptop.quit()
  })

  it('replaced by another version as it is read, it is read again', () => {
    mkdirSync(join(dir, 'root'))
    // (read since long ago: Windows dates a new file up to a millisecond before now)
    writeFileSync(join(dir, 'notes.json'), JSON.stringify({ since: 1, seen: {} }))
    const copies = new ConflictCopies(join(dir, 'root'), join(dir, 'notes.json'))
    const copy = join(dir, 'root', 'library-X.json')
    writeFileSync(copy, '{}')
    expect(copies.fresh(['library-X.json'])).toEqual(['library-X.json'])
    writeFileSync(copy, '{"books":[]}')
    copies.putAway('library-X.json')
    expect(copies.fresh(['library-X.json'])).toEqual(['library-X.json'])
    copies.putAway('library-X.json')
    expect(readdirSync(join(dir, 'root'))).toEqual(['library-X.json.taken'])
  })

  it('without a title for a book, a name for a shelf, or how far into it a place is, changes none', async () => {
    const { laptop } = await twoPcs()
    laptop.open()
    const alice = laptop.id('Alice')
    const { id } = laptop.store.createCollection('Shelf')
    laptop.store.saveBookData(alice, { location: 'mine', progress: 0.4 })
    laptop.store.flushAll()
    const library = JSON.parse(readFileSync(join(laptop.root, 'library.json'), 'utf8'))
    const later = Date.now() + 60_000
    Object.assign(library.books.find((b: { id: string }) => b.id === alice), { title: ' ', edited: { title: later } })
    Object.assign(library.collections[0], { name: '', renamedAt: later })
    writeFileSync(join(laptop.root, 'library-X.json'), JSON.stringify(library))
    writeFileSync(join(laptop.root, 'data', `${alice}-X.json`), JSON.stringify({ location: 'theirs', placeAt: later }))
    laptop.store.takeConflictCopies()
    expect(laptop.taken()).toHaveLength(2)
    expect(laptop.store.getBook(alice)!.title).toBe('Alice')
    expect(laptop.store.getState().collections.find((c) => c.id === id)!.name).toBe('Shelf')
    expect(laptop.store.getBookData(alice)).toMatchObject({ location: 'mine', progress: 0.4 })
    quit(laptop)
  })

  it('one made to do harm is left alone, and the library is saved as before', async () => {
    const { laptop } = await twoPcs()
    laptop.open()
    const deep = `${'{"a":'.repeat(5000)}1${'}'.repeat(5000)}`
    const book = { ...laptop.store.getState().books[0], id: 'deep', hash: 'other' }
    writeFileSync(join(laptop.root, 'library-DEEP.json'), JSON.stringify({ version: 1, books: [book], collections: [] }).replace('"originalPath":', `"more":${deep},"originalPath":`))
    writeFileSync(join(laptop.root, 'library-REST.json'), JSON.stringify({ version: 1, books: [{ ...book, id: 'rest' }], collections: [], rest: 5 }))
    expect(() => laptop.store.takeConflictCopies()).not.toThrow()
    laptop.store.updateBook(laptop.id('Emma'), { title: 'Emma, saved' })
    laptop.store.flushLibrary()
    expect(laptop.store.getHealth().saveFailure).toBeUndefined()
    expect(readFileSync(join(laptop.root, 'library.json'), 'utf8')).toContain('Emma, saved')
    laptop.quit()
  })

  it('a folder that can not be looked into for a moment makes no copy new again', async () => {
    const { laptop } = await twoPcs()
    laptop.open()
    const copy = join(laptop.root, 'library-notes.json')
    writeFileSync(copy, '["not a library"]')
    laptop.store.takeConflictCopies()
    renameSync(laptop.store.dataDir, `${laptop.store.dataDir}-away`)
    laptop.store.takeConflictCopies()
    renameSync(`${laptop.store.dataDir}-away`, laptop.store.dataDir)
    const notes = readFileSync(join(dir, 'LAPTOP-copies.json'), 'utf8')
    expect(notes).toContain('library-notes.json')
    laptop.quit()
  })

  for (const sooner of ['LAPTOP', 'DESKTOP']) {
    it(`shelves moved on both PCs stand where each was moved to, a new one among them (${sooner} syncs first)`, async () => {
      const { laptop, desktop, base } = await twoPcs()
      laptop.open()
      const [a, , c, d] = ['A', 'B', 'C', 'D'].map((name) => laptop.store.createCollection(name).id)
      quit(laptop)
      const together = sync(laptop, desktop, base)
      laptop.open()
      desktop.open()
      // D to the top on one; A to the foot, and one made since before it, on the other
      laptop.store.moveCollection(d, a)
      desktop.store.moveCollection(a, null)
      const made = desktop.store.createCollection('New').id
      desktop.store.moveCollection(made, c)
      quit(laptop, desktop)
      const [first, second] = sooner === 'LAPTOP' ? [laptop, desktop] : [desktop, laptop]
      settle(laptop, desktop, sync(first, second, together))
      for (const pc of [laptop, desktop]) expect(pc.store.getState().collections.map((x) => x.name), pc.name).toEqual(['D', 'B', 'New', 'C', 'A'])
      quit(laptop, desktop)
    })
  }

  for (const sooner of ['LAPTOP', 'DESKTOP']) {
    it(`a finished book removed on one PC is on record on both, and so is one taken out (${sooner} syncs first)`, async () => {
      const { laptop, desktop, base } = await twoPcs()
      laptop.open()
      const [alice, emma] = [laptop.id('Alice'), laptop.id('Emma')]
      laptop.store.updateBook(alice, { finished: true, finishedAt: 5 })
      laptop.store.updateBook(emma, { finished: true, finishedAt: 6 })
      laptop.store.addReadingTime(600, new Date(), emma)
      await laptop.store.removeBooks([alice])
      quit(laptop)
      const together = sync(laptop, desktop, base)
      laptop.open()
      desktop.open()
      // the laptop removes a second one, as the desktop takes the record of the first out and adds a book
      await laptop.store.removeBooks([emma])
      desktop.store.forgetRead(alice)
      await desktop.store.importFiles([file('Persuasion.epub')])
      quit(laptop, desktop)
      const [first, second] = sooner === 'LAPTOP' ? [laptop, desktop] : [desktop, laptop]
      settle(laptop, desktop, sync(first, second, together))
      for (const pc of [laptop, desktop]) {
        const { removedRead, stats } = pc.store.getState()
        expect(pc.titles(), pc.name).toEqual(['Persuasion'])
        expect(removedRead, pc.name).toEqual([expect.objectContaining({ id: emma, title: 'Emma', finishedAt: 6 })])
        expect(Object.values(stats.books![emma]), pc.name).toEqual([600])
      }
      quit(laptop, desktop)
    })
  }

  for (const sooner of ['LAPTOP', 'DESKTOP']) {
    it(`a book finished on one PC as the other removed it, neither knowing, is on record on both (${sooner} syncs first)`, async () => {
      const { laptop, desktop, base } = await twoPcs()
      laptop.open()
      desktop.open()
      const emma = laptop.id('Emma')
      laptop.store.updateBook(emma, { finished: true, finishedAt: 5 })
      laptop.store.addReadingTime(600, new Date(), emma)
      await desktop.store.removeBooks([emma])
      quit(laptop, desktop)
      const [first, second] = sooner === 'LAPTOP' ? [laptop, desktop] : [desktop, laptop]
      settle(laptop, desktop, sync(first, second, base))
      for (const pc of [laptop, desktop]) {
        const { removedRead, stats } = pc.store.getState()
        expect(pc.titles(), pc.name).toEqual(['Alice'])
        expect(removedRead, pc.name).toEqual([expect.objectContaining({ id: emma, title: 'Emma', finishedAt: 5 })])
        expect(Object.values(stats.books![emma]), pc.name).toEqual([600])
      }
      quit(laptop, desktop)
    })
  }

  const takenBack: [string, (store: LibraryStore, id: string) => void][] = [
    ['marked as unfinished', (store, id) => store.updateBook(id, { finished: false })],
    ['changed to read before', (store, id) => store.markFinished([id], 'before')]
  ]
  for (const [how, takeBack] of takenBack) {
    for (const sooner of ['LAPTOP', 'DESKTOP']) {
      it(`a finished book ${how} and then removed leaves no record, whoever has its day still (${sooner} syncs first)`, async () => {
        const { laptop, desktop, base } = await twoPcs()
        laptop.open()
        const emma = laptop.id('Emma')
        laptop.store.updateBook(emma, { finished: true, finishedAt: 5 })
        quit(laptop)
        const together = sync(laptop, desktop, base)
        laptop.open()
        desktop.open()
        takeBack(desktop.store, emma)
        await desktop.store.removeBooks([emma])
        await laptop.store.importFiles([file('Persuasion.epub')])
        quit(laptop, desktop)
        const [first, second] = sooner === 'LAPTOP' ? [laptop, desktop] : [desktop, laptop]
        settle(laptop, desktop, sync(first, second, together))
        for (const pc of [laptop, desktop]) {
          expect(pc.titles(), pc.name).toEqual(['Alice', 'Persuasion'])
          expect(pc.store.getState().removedRead, pc.name).toEqual([])
        }
        quit(laptop, desktop)
      })
    }

    it(`the same when both changes come in one library.json (${how}); finished later than that, it counts`, async () => {
      const { laptop, desktop } = await twoPcs()
      laptop.open()
      const emma = laptop.id('Emma')
      laptop.store.updateBook(emma, { finished: true, finishedAt: 5 })
      laptop.store.flushLibrary()
      writeFileSync(join(desktop.root, 'library.json'), readFileSync(join(laptop.root, 'library.json')))
      desktop.open()
      takeBack(desktop.store, emma)
      await desktop.store.removeBooks([emma])
      desktop.store.flushLibrary()
      const both = readFileSync(join(desktop.root, 'library.json'), 'utf8')
      const before = readFileSync(join(laptop.root, 'library.json'), 'utf8')
      writeFileSync(join(laptop.root, 'library.json'), both)
      expect(laptop.store.reloadLibrary()).toBe(true)
      expect(laptop.store.getState().removedRead).toEqual([])
      // (and with the laptop finishing it again after that, not knowing of the removal)
      laptop.quit()
      writeFileSync(join(laptop.root, 'library.json'), before)
      laptop.open()
      await new Promise((later) => setTimeout(later, 5))
      laptop.store.updateBook(emma, { finished: true, finishedAt: 9 })
      laptop.store.flushLibrary()
      writeFileSync(join(laptop.root, 'library.json'), both)
      expect(laptop.store.reloadLibrary()).toBe(true)
      expect(laptop.store.getState().removedRead).toEqual([expect.objectContaining({ id: emma, finishedAt: 9 })])
      quit(laptop, desktop)
    })
  }

  it('a record that both PCs wrote down by themselves, and one of them has deleted, stays deleted', async () => {
    const { laptop, desktop } = await twoPcs()
    const library = (pc: PC): string => join(pc.root, 'library.json')
    laptop.open()
    desktop.open()
    const emma = laptop.id('Emma')
    laptop.store.updateBook(emma, { finished: true, finishedAt: 5 })
    laptop.store.flushLibrary()
    await desktop.store.removeBooks([emma])
    desktop.store.flushLibrary()
    const removed = readFileSync(library(desktop), 'utf8')
    // the desktop learns of the finish, and its reader deletes the record
    writeFileSync(join(desktop.root, 'library-LAPTOP.json'), readFileSync(library(laptop)))
    desktop.store.takeConflictCopies()
    expect(desktop.store.getState().removedRead.map((b) => b.id)).toEqual([emma])
    desktop.store.forgetRead(emma)
    desktop.store.flushLibrary()
    await new Promise((later) => setTimeout(later, 5))
    // only then the laptop learns of the removal, and after that of the rest
    writeFileSync(library(laptop), removed)
    laptop.store.reloadLibrary()
    expect(laptop.store.getState().removedRead.map((b) => b.id)).toEqual([emma])
    writeFileSync(library(laptop), readFileSync(library(desktop)))
    laptop.store.reloadLibrary()
    expect(laptop.store.getState().removedRead).toEqual([])
    quit(laptop, desktop)
  })

  it("a copy that has a removed book still gives its time to the record, not to the same book added again", async () => {
    const { laptop } = await twoPcs()
    laptop.open()
    const emma = laptop.id('Emma')
    laptop.store.updateBook(emma, { finished: true, finishedAt: 5 })
    laptop.store.addReadingTime(1800, new Date(), emma)
    laptop.store.flushLibrary()
    const copy = readFileSync(join(laptop.root, 'library.json'), 'utf8')
    await laptop.store.removeBooks([emma])
    const [again] = (await laptop.store.importFiles([file('Emma.epub')])).added
    laptop.store.addReadingTime(60, new Date(), again.id)
    laptop.store.flushLibrary()
    writeFileSync(join(laptop.root, 'library-DESKTOP.json'), copy)
    laptop.store.takeConflictCopies()
    expect(laptop.taken()).toEqual(['library-DESKTOP.json.taken'])
    const { books } = laptop.store.getState().stats
    expect([emma, again.id].map((id) => Object.values(books![id]))).toEqual([[1800], [60]])
    laptop.quit()
  })

  it('reading time is never counted twice, as two PCs remove the same book read again', async () => {
    const { laptop, desktop, base } = await twoPcs()
    const readAgain = async (pc: PC, seconds: number): Promise<void> => {
      const [book] = (await pc.store.importFiles([file('Persuasion.epub')])).added
      pc.store.addReadingTime(seconds, new Date(), book.id)
      pc.store.updateBook(book.id, { finished: true })
      await pc.store.removeBooks([book.id])
    }
    laptop.open()
    await readAgain(laptop, 1800)
    quit(laptop)
    const together = sync(laptop, desktop, base)
    laptop.open()
    desktop.open()
    await readAgain(laptop, 60)
    await readAgain(desktop, 60)
    quit(laptop, desktop)
    settle(laptop, desktop, sync(laptop, desktop, together))
    await readAgain(laptop, 60)
    const { removedRead, stats } = laptop.store.getState()
    expect(removedRead).toHaveLength(1)
    const [seconds] = Object.values(stats.books![removedRead[0].id])
    expect(seconds).toBeGreaterThanOrEqual(1800)
    expect(seconds).toBeLessThanOrEqual(1980)
    quit(laptop, desktop)
  })

  for (const sooner of ['LAPTOP', 'DESKTOP']) {
    it(`a record taken out is not written down again from a PC that has the book still (${sooner} syncs first)`, async () => {
      const { laptop, desktop, base } = await twoPcs()
      laptop.open()
      const emma = laptop.id('Emma')
      laptop.store.updateBook(emma, { finished: true, finishedAt: 5 })
      quit(laptop)
      const together = sync(laptop, desktop, base)
      laptop.open()
      desktop.open()
      await laptop.store.removeBooks([emma])
      laptop.store.forgetRead(emma)
      await desktop.store.importFiles([file('Persuasion.epub')])
      quit(laptop, desktop)
      const [first, second] = sooner === 'LAPTOP' ? [laptop, desktop] : [desktop, laptop]
      settle(laptop, desktop, sync(first, second, together))
      for (const pc of [laptop, desktop]) {
        expect(pc.titles(), pc.name).toEqual(['Alice', 'Persuasion'])
        expect(pc.store.getState().removedRead, pc.name).toEqual([])
        expect(readFileSync(join(pc.root, 'library.json'), 'utf8'), pc.name).not.toContain('Emma')
      }
      quit(laptop, desktop)
    })
  }

  it('the same in a folder both have open: as the other saves, and as a removal here waits to be saved', async () => {
    const { laptop } = await twoPcs()
    const root = laptop.root
    const open = (name: string): LibraryStore => {
      const store = new LibraryStore(root, 'en', { seenCopies: join(dir, `${name}.json`), readRetryMs: 0 })
      store.watchExternalChanges(() => undefined)
      return store
    }
    const [here, there] = [open('here'), open('there')]
    const [alice, emma] = ['Alice', 'Emma'].map((title) => here.getState().books.find((b) => b.title === title)!.id)
    // finished here and saved; removed there, which has not seen it, and saved
    here.updateBook(emma, { finished: true, finishedAt: 5 })
    here.flushLibrary()
    const finished = readFileSync(join(root, 'library.json'), 'utf8')
    await there.removeBooks([emma])
    there.flushLibrary()
    expect(there.getState().removedRead.map((b) => b.title)).toEqual(['Emma'])
    expect(finished).toContain('"finishedAt":5')
    // (and a library.json with the removal but no record, from 1.11.0: written down as it is taken in)
    const { settings, ...rest } = JSON.parse(readFileSync(join(root, 'library.json'), 'utf8'))
    writeFileSync(join(root, 'library.json'), JSON.stringify({ ...rest, settings: { ...settings, readRecords: undefined } }))
    expect(here.reloadLibrary()).toBe(true)
    expect(here.getState().removedRead.map((b) => b.title)).toEqual(['Emma'])
    // a record the reader has taken out is not written down again
    here.forgetRead(emma)
    here.updateBook(alice, { finished: true, finishedAt: 6 })
    await here.removeBooks([alice])
    here.forgetRead(alice)
    here.flushLibrary()
    there.reloadLibrary()
    for (const store of [here, there]) {
      expect(store.getState().removedRead).toEqual([])
      store.stopWatching()
    }
  })

  it('what could not be saved is tried again: the copy counts as taken only once it is', async () => {
    const { laptop } = await twoPcs()
    laptop.open()
    const alice = laptop.id('Alice')
    const data = join(laptop.root, 'data', `${alice}.json`)
    laptop.store.getBookData(alice)
    writeFileSync(join(laptop.root, 'data', `${alice}-DESKTOP.json`), JSON.stringify({ annotations: [highlight('theirs')], bookmarks: [] }))
    const was = readFileSync(data)
    rmSync(data)
    mkdirSync(data)
    laptop.store.takeConflictCopies()
    laptop.store.stopWatching()
    // (the app is ended before it could)
    rmSync(data, { recursive: true })
    writeFileSync(data, was)
    laptop.open()
    expect(laptop.marks('Alice')).toEqual(['old', 'theirs'])
    laptop.quit()
  })
})

it('a library that is not synced has no copies to take: its files are only its own', async () => {
  const store = new LibraryStore(join(dir, 'own'), 'en')
  await store.importFiles([file('Alice.epub')])
  store.flushAll()
  writeFileSync(join(dir, 'own', 'library-X.json'), readFileSync(join(dir, 'own', 'library.json'), 'utf8').replace('Alice', 'Not mine'))
  store.takeConflictCopies()
  expect(store.getState().books.map((b) => b.title)).toEqual(['Alice'])
  expect(statSync(join(dir, 'own', 'library-X.json')).isFile()).toBe(true)
  expect(basename(dir)).toMatch(/^pagewell-copies-/)
})
