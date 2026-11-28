import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LibraryStore } from '../src/main/library-store'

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
