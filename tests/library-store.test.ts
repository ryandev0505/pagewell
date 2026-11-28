import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LibraryStore } from '../src/main/library-store'

let dir: string
let src: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-test-'))
  src = mkdtempSync(join(tmpdir(), 'pagewell-src-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  rmSync(src, { recursive: true, force: true })
})

function file(name: string, content: string): string {
  const p = join(src, name)
  writeFileSync(p, content)
  return p
}

describe('LibraryStore', () => {
  it('imports supported files, rejects others and detects duplicates', async () => {
    const store = new LibraryStore(dir)
    const a = file('My Book.epub', 'epub-bytes')
    const b = file('notes.docx', 'nope')
    const dup = file('copy.epub', 'epub-bytes')
    const res = await store.importFiles([a, b, dup])
    expect(res.added).toHaveLength(1)
    expect(res.added[0].title).toBe('My Book')
    expect(res.added[0].format).toBe('epub')
    expect(res.rejected).toEqual([b])
    expect(res.duplicates.map((d) => d.id)).toEqual([res.added[0].id])
    expect(existsSync(join(dir, 'books', res.added[0].fileName))).toBe(true)
  })

  it('persists books, settings, collections and book data across instances', async () => {
    const store = new LibraryStore(dir)
    const { added } = await store.importFiles([file('a.pdf', 'pdf'), file('b.txt', 'txt')])
    store.updateBook(added[0].id, { title: 'Renamed', progress: 2, finished: true, hash: 'evil' } as never)
    store.updateSettings({ librarySort: 'title', reader: { fontSize: 120 } as never })
    const c = store.createCollection('  Fav ', [added[1].id])
    store.addToCollection(c.id, [added[0].id, 'missing'])
    store.saveBookData(added[0].id, { location: 'epubcfi(/6/2)', progress: 0.5 })
    store.flushAll()

    const reopened = new LibraryStore(dir)
    const book = reopened.getBook(added[0].id)!
    expect(book.title).toBe('Renamed')
    expect(book.progress).toBe(1) // clamped
    expect(book.finished).toBe(true)
    expect(book.finishedAt).toBeTypeOf('number')
    expect(book.hash).not.toBe('evil') // not an editable field
    expect(reopened.getSettings().librarySort).toBe('title')
    expect(reopened.getSettings().reader.fontSize).toBe(120)
    expect(reopened.getSettings().reader).toMatchObject({ paper: 'white', typeStyle: 'book' }) // defaults merged
    expect(reopened.getState().collections[0]).toMatchObject({ name: 'Fav', bookIds: [added[1].id, added[0].id] })
    expect(reopened.getBookData(added[0].id)).toMatchObject({
      location: 'epubcfi(/6/2)',
      annotations: [],
      bookmarks: []
    })
  })

  it('removes books with their files, data and collection membership', async () => {
    const store = new LibraryStore(dir)
    const { added } = await store.importFiles([file('a.epub', '1')])
    const id = added[0].id
    const c = store.createCollection('C', [id])
    await store.saveCover(id, new Uint8Array([1, 2, 3]))
    store.saveBookData(id, { progress: 0.1 })
    store.flushAll()
    await store.removeBooks([id])
    store.flushAll()
    expect(store.getBook(id)).toBeUndefined()
    expect(existsSync(join(dir, 'books', added[0].fileName))).toBe(false)
    expect(existsSync(store.coverPath(id))).toBe(false)
    expect(existsSync(join(dir, 'data', `${id}.json`))).toBe(false)
    expect(store.getState().collections.find((x) => x.id === c.id)!.bookIds).toEqual([])
    expect(JSON.parse(readFileSync(join(dir, 'library.json'), 'utf8')).books).toEqual([])
  })

  it('recovers from a corrupted library.json using the backup and keeps the bad file', async () => {
    const store = new LibraryStore(dir)
    await store.importFiles([file('keep.epub', 'k')])
    store.flushAll()
    // a second start creates library.json.bak from the good file
    new LibraryStore(dir)
    writeFileSync(join(dir, 'library.json'), '{ not json')
    const recovered = new LibraryStore(dir)
    expect(recovered.getState().books.map((b) => b.title)).toEqual(['keep'])
    const { readdirSync } = await import('fs')
    expect(readdirSync(dir).some((f) => f.startsWith('library.json.corrupt-'))).toBe(true)
  })

  it('deduplicates concurrent imports of the same file', async () => {
    const store = new LibraryStore(dir)
    const p = file('same.epub', 'same-bytes')
    const [a, b] = await Promise.all([store.importFiles([p]), store.importFiles([p])])
    expect(a.added.length + b.added.length).toBe(1)
    expect(store.getState().books).toHaveLength(1)
  })

  it('restores a missing library copy on re-import and validates book ids', async () => {
    const store = new LibraryStore(dir)
    const p = file('heal.epub', 'heal')
    const { added } = await store.importFiles([p])
    rmSync(join(dir, 'books', added[0].fileName))
    const again = await store.importFiles([p])
    expect(again.duplicates).toHaveLength(1)
    expect(existsSync(join(dir, 'books', added[0].fileName))).toBe(true)
    expect(store.getBookData('..\\library')).toEqual({ annotations: [], bookmarks: [] })
  })

  it('removing a streaming audiobook (no file) never touches the books folder', async () => {
    const store = new LibraryStore(dir)
    const { added } = await store.importFiles([file('keep.epub', 'k')])
    const audio = store.addStreamingAudiobook({
      source: 'librivox:1',
      title: 'T',
      author: 'A',
      tracks: [{ title: 'c1', url: 'https://archive.org/x.mp3', duration: 10 }]
    })
    expect(store.findBySource('librivox:1')?.duration).toBe(10)
    expect(store.bookPath(audio.id)).toBeNull()
    await store.removeBooks([audio.id])
    expect(existsSync(join(dir, 'books', added[0].fileName))).toBe(true)
    expect(store.findBySource('librivox:1')).toBeUndefined()
  })

  it('reorders books manually', async () => {
    const store = new LibraryStore(dir)
    const { added } = await store.importFiles([file('a.epub', '1'), file('b.epub', '2'), file('c.epub', '3')])
    store.reorderBooks([added[2].id, added[0].id])
    const order = [...store.getState().books].sort((x, y) => x.order - y.order).map((b) => b.id)
    expect(order).toEqual([added[2].id, added[0].id, added[1].id])
  })
})

describe('LibraryStore upgrades', () => {
  it('drops store-only entries of an earlier version (they have no file)', async () => {
    const first = new LibraryStore(dir)
    const { added } = await first.importFiles([file('Kept.epub', 'kept')])
    first.flushAll()
    const p = join(dir, 'library.json')
    const json = JSON.parse(readFileSync(p, 'utf8'))
    json.books.push({ ...json.books[0], id: 'store-only', fileName: '', hash: 'x', storeOnly: true, title: 'Not a file' })
    writeFileSync(p, JSON.stringify(json))
    const reopened = new LibraryStore(dir)
    expect(reopened.getState().books.map((b) => b.id)).toEqual([added[0].id])
  })

  it('drops records whose id or file name would point outside the library', async () => {
    const first = new LibraryStore(dir)
    const { added } = await first.importFiles([file('Kept.epub', 'kept')])
    first.flushAll()
    const p = join(dir, 'library.json')
    const json = JSON.parse(readFileSync(p, 'utf8'))
    const base = json.books[0]
    json.books.push(
      { ...base, id: '../../outside', hash: 'a' },
      { ...base, id: 'C:\\Windows\\evil', hash: 'b' },
      { ...base, id: 'ok-id', fileName: '..\\..\\secret.epub', hash: 'c' },
      { ...base, id: 'ok-id-2', fileName: '..', hash: 'd' }
    )
    writeFileSync(p, JSON.stringify(json))
    const reopened = new LibraryStore(dir)
    expect(reopened.getState().books.map((b) => b.id)).toEqual([added[0].id])
    // removing books never touches files outside the library
    await reopened.removeBooks(['../../outside', 'ok-id'])
    expect(reopened.getState().books.map((b) => b.id)).toEqual([added[0].id])
  })
})
