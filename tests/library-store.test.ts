import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LibraryStore, READING_SAVE_MS } from '../src/main/library-store'
import { DEFAULT_READER_SETTINGS } from '../src/shared/types'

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
  it('has an author for every book, if only as nothing: one named by no file, or saved without by an earlier version', async () => {
    const store = new LibraryStore(dir)
    const { added } = await store.importFiles([file('夜行.txt', '他推開門')])
    store.updateBook(added[0].id, { author: undefined, title: undefined, language: 'zh', metadataReady: true })
    expect(store.getBook(added[0].id)).toMatchObject({ title: '夜行', author: '', language: 'zh' })
    store.flushLibrary()
    const saved = JSON.parse(readFileSync(join(dir, 'library.json'), 'utf8'))
    delete saved.books[0].author
    writeFileSync(join(dir, 'library.json'), JSON.stringify(saved))
    expect(new LibraryStore(dir).getBook(added[0].id)).toMatchObject({ title: '夜行', author: '' })
  })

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

  it('puts books added together in the order they came, before those added earlier', async () => {
    const store = new LibraryStore(dir)
    await store.importFiles([file('old.epub', 'old')])
    await store.importFiles(['1', '2', '3'].map((n) => file(`part ${n}.mp3`, `sound ${n}`)))
    const manual = [...store.getState().books].sort((a, b) => a.order - b.order)
    expect(manual.map((b) => b.title)).toEqual(['part 1', 'part 2', 'part 3', 'old'])
    // and by when they were added, which is how the shelf shows them at first
    const latestFirst = [...store.getState().books].sort((a, b) => b.addedAt - a.addedAt)
    expect(latestFirst.map((b) => b.title)).toEqual(['part 1', 'part 2', 'part 3', 'old'])
  })

  it('keeps no more of what a file says of itself than a title or an author could be', async () => {
    const store = new LibraryStore(dir)
    const { added } = await store.importFiles([file('a.mp3', 'sound')])
    store.updateBook(added[0].id, { title: 'x'.repeat(5_000_000), author: `${'y'.repeat(299)}\u{1f4d6}`, description: 'z'.repeat(5000) })
    const book = store.getBook(added[0].id)!
    expect(book.title).toBe('x'.repeat(300))
    expect(book.author).toBe('y'.repeat(299)) // not half of the last character
    expect(book.description).toHaveLength(2000)
    // what isn't text, or is taken away, is kept as it was
    store.updateBook(added[0].id, { description: undefined, duration: 12 })
    expect(store.getBook(added[0].id)).toMatchObject({ title: 'x'.repeat(300), description: undefined, duration: 12 })
  })

  it('keeps an installed font chosen here or on another PC, as it was chosen', () => {
    const customizations = { ming: { fontFamily: 'local:DFLiSong' }, book: { fontFamily: 'local:Courier New', bold: true } }
    const store = new LibraryStore(dir)
    store.updateSettings({ reader: { ...DEFAULT_READER_SETTINGS, customizations } })
    store.flushAll()
    expect(new LibraryStore(dir).getState().settings.reader.customizations).toEqual(customizations)
  })

  it('cleans the font key of a library another PC, or a hand, has written', () => {
    const fonts = {
      book: 'local:Geo\u0000rgia\u202e\u2028',
      classic: 'local:' + 'x'.repeat(32_000),
      elegant: { family: 'x' },
      clear: 'local:\u200b',
      ming: 'a later version’s',
      hei: 'notosans\u202e\ud83d'
    }
    const reader = { ...DEFAULT_READER_SETTINGS, customizations: Object.fromEntries(Object.entries(fonts).map(([style, fontFamily]) => [style, { fontFamily, bold: true }])) }
    const expected = {
      book: { fontFamily: 'local:Georgia', bold: true },
      classic: { fontFamily: 'local:' + 'x'.repeat(100), bold: true },
      elegant: { bold: true },
      clear: { bold: true },
      ming: { fontFamily: 'a later version’s', bold: true },
      hei: { fontFamily: 'notosans', bold: true }
    }
    // as it is read, and as a window sends it
    writeFileSync(join(dir, 'library.json'), JSON.stringify({ version: 1, books: [], collections: [], settings: { reader } }))
    expect(new LibraryStore(dir).getState().settings.reader.customizations).toEqual(expected)
    expect(new LibraryStore(dir).updateSettings({ reader: reader as never }).reader.customizations).toEqual(expected)
    // what is clean stays as it is, however often it is read
    expect(new LibraryStore(dir).updateSettings({ reader: { ...DEFAULT_READER_SETTINGS, customizations: expected } }).reader.customizations).toEqual(expected)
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

describe('LibraryStore reading saves', () => {
  /** A library with one book, written to disk, and the progress library.json holds for it. */
  async function oneBook(): Promise<{ store: LibraryStore; id: string; saved(): number }> {
    const store = new LibraryStore(dir)
    const { added } = await store.importFiles([file('Book.epub', 'bytes')])
    store.flushAll()
    const saved = (): number => JSON.parse(readFileSync(join(dir, 'library.json'), 'utf8')).books[0].progress
    return { store, id: added[0].id, saved }
  }

  afterEach(() => {
    vi.useRealTimers()
  })

  it('writes how far a book is read within a while of the first turn, not at every turn', async () => {
    const { store, id, saved } = await oneBook()
    vi.useFakeTimers()
    for (let i = 1; i <= 20; i++) {
      store.updateProgress(id, i / 100)
      vi.advanceTimersByTime(400)
    }
    // 8 s of turning: the window shows it, the file doesn't yet
    expect(store.getBook(id)?.progress).toBe(0.2)
    expect(saved()).toBe(0)
    vi.advanceTimersByTime(READING_SAVE_MS - 8000)
    expect(saved()).toBe(0.2)
    store.updateProgress(id, 5)
    expect(store.getBook(id)?.progress).toBe(1)
  })

  it('writes it at once with any other change, when a reader closes, and when the library closes', async () => {
    const { store, id, saved } = await oneBook()
    vi.useFakeTimers()
    store.updateProgress(id, 0.3)
    store.updateBook(id, { title: 'Renamed' })
    vi.advanceTimersByTime(250)
    expect(saved()).toBe(0.3)

    store.updateProgress(id, 0.4)
    store.flushReading()
    expect(saved()).toBe(0.4)

    store.updateProgress(id, 0.5)
    await store.close()
    expect(saved()).toBe(0.5)
  })

  it('writes any change that waits when a reader closes, not only the progress', async () => {
    const { store, id } = await oneBook()
    vi.useFakeTimers()
    // a reader window closing saves its size (a prompt save, 250 ms), and its place
    store.updateSettings({ readerBounds: { x: 0, y: 0, width: 900, height: 700 } } as never)
    store.updateProgress(id, 0.7)
    store.flushReading()
    const saved = JSON.parse(readFileSync(join(dir, 'library.json'), 'utf8'))
    expect(saved.settings.readerBounds.width).toBe(900)
    expect(saved.books[0].progress).toBe(0.7)
  })

  it("keeps the progress a failed save didn't write when another PC's library.json is taken", async () => {
    const { store, id } = await oneBook()
    store.updateProgress(id, 0.4)
    // the write fails (the disk is full, the file is held)
    const write = vi.spyOn(store as unknown as { writeJson(path: string, data: unknown): boolean }, 'writeJson').mockReturnValueOnce(false)
    store.flushLibrary()
    expect(write).toHaveBeenCalledTimes(1)
    const path = join(dir, 'library.json')
    const json = JSON.parse(readFileSync(path, 'utf8'))
    json.books[0].title = 'Renamed on the other PC'
    writeFileSync(path, JSON.stringify(json))
    expect(store.reloadLibrary()).toBe(true)
    expect(store.getBook(id)).toMatchObject({ title: 'Renamed on the other PC', progress: 0.4 })
    write.mockRestore()
  })

  it("keeps the progress waiting to be written when another PC's library.json is taken", async () => {
    const { store, id, saved } = await oneBook()
    vi.useFakeTimers()
    store.updateProgress(id, 0.6)
    const path = join(dir, 'library.json')
    const json = JSON.parse(readFileSync(path, 'utf8'))
    json.books[0].title = 'Renamed on the other PC'
    writeFileSync(path, JSON.stringify(json))
    expect(store.reloadLibrary()).toBe(true)
    expect(store.getBook(id)).toMatchObject({ title: 'Renamed on the other PC', progress: 0.6 })
    vi.advanceTimersByTime(READING_SAVE_MS)
    expect(saved()).toBe(0.6)
    expect(JSON.parse(readFileSync(path, 'utf8')).books[0].title).toBe('Renamed on the other PC')
  })

  describe("when another PC's library.json has just come, and isn't told of yet", () => {
    const path = (): string => join(dir, 'library.json')
    const read = (): any => JSON.parse(readFileSync(path(), 'utf8')) // eslint-disable-line @typescript-eslint/no-explicit-any
    /** The other PC renames the first book, and its file comes. */
    function renamedElsewhere(): void {
      const json = read()
      json.books[0].title = 'Renamed on the other PC'
      writeFileSync(path(), JSON.stringify(json))
    }

    for (const how of ['its time comes', 'a reader closes', 'the app quits']) {
      it(`reading saved as ${how} is added to it, not written over it`, async () => {
        const { store, id } = await oneBook()
        const told = vi.fn()
        store.watchExternalChanges(told)
        vi.useFakeTimers()
        store.updateProgress(id, 0.6)
        store.addReadingTime(15, new Date(2026, 11, 13), id)
        renamedElsewhere()
        if (how === 'its time comes') vi.advanceTimersByTime(READING_SAVE_MS)
        else if (how === 'a reader closes') store.flushReading()
        else store.flushAll()
        expect(read().books[0]).toMatchObject({ title: 'Renamed on the other PC', progress: 0.6 })
        expect(read().stats.days['2026-12-13']).toBe(15)
        expect(store.getBook(id)?.title).toBe('Renamed on the other PC')
        // (the windows are told: the watcher would find nothing new in the file)
        expect(told).toHaveBeenCalledWith({ library: true })
        store.stopWatching()
      })
    }

    it("the size of a window that closes doesn't write over it either", async () => {
      const { store, id } = await oneBook()
      store.watchExternalChanges(() => undefined)
      renamedElsewhere()
      store.takeWhatCame()
      store.updateSettings({ readerBounds: { x: 0, y: 0, width: 900, height: 700 } } as never)
      store.flushReading()
      expect(read().books[0].title).toBe('Renamed on the other PC')
      expect(read().settings.readerBounds.width).toBe(900)
      expect(store.getBook(id)?.title).toBe('Renamed on the other PC')
      store.stopWatching()
    })

    it('books being added meanwhile are kept', async () => {
      const { store, id } = await oneBook()
      store.watchExternalChanges(() => undefined)
      const more = ['a', 'b', 'c', 'd'].map((name) => file(`${name}.epub`, name))
      const adding = store.importFiles(more)
      await vi.waitUntil(() => store.getState().books.length === 2, { interval: 0 })
      renamedElsewhere()
      store.updateProgress(id, 0.6)
      store.flushReading()
      expect((await adding).added).toHaveLength(4)
      expect(read().books).toHaveLength(5)
      expect(store.getState().books).toHaveLength(5)
      // ...and so is what came
      expect(store.getBook(id)?.title).toBe('Renamed on the other PC')
      expect(read().books.find((b: { id: string }) => b.id === id).title).toBe('Renamed on the other PC')
      store.stopWatching()
    })
  })

  describe('a folder of books is added', () => {
    const path = (): string => join(dir, 'library.json')
    const names = Array.from({ length: 45 }, (_, i) => `Book ${String(i).padStart(2, '0')}`)
    /** The folder's import, and what the other PC does once so many of its books are in. */
    async function add(store: LibraryStore, after: number, elsewhere: () => void): Promise<void> {
      const adding = store.importFiles(names.map((name) => file(`${name}.epub`, name)))
      const have = store.getState().books.length
      await vi.waitUntil(() => store.getState().books.length >= have + after, { interval: 0 })
      elsewhere()
      store.takeWhatCame()
      expect((await adding).added).toHaveLength(names.length)
    }
    const added = (store: LibraryStore): string[] =>
      store
        .getState()
        .books.filter((b) => names.includes(b.title))
        .sort((a, b) => a.order - b.order)
        .map((b) => b.title)

    it('an older library.json that comes meanwhile takes none away, and they stand in their order', async () => {
      const { store } = await oneBook()
      store.watchExternalChanges(() => undefined)
      const older = JSON.parse(readFileSync(path(), 'utf8'))
      older.collections = [{ id: 'theirs', name: 'Theirs', bookIds: [], createdAt: 1 }]
      await add(store, 30, () => writeFileSync(path(), JSON.stringify(older)))
      expect(added(store)).toEqual(names)
      expect(new Set(store.getState().books.map((b) => b.order)).size).toBe(names.length + 1)
      const saved = JSON.parse(readFileSync(path(), 'utf8'))
      expect(saved.books).toHaveLength(names.length + 1)
      expect(saved.collections).toHaveLength(1)
      // ...and once they are in, one the other PC removes stays removed
      saved.books = saved.books.filter((b: { title: string }) => b.title !== 'Book 44')
      writeFileSync(path(), JSON.stringify(saved))
      store.takeWhatCame()
      expect(added(store)).toHaveLength(names.length - 1)
      store.stopWatching()
    })

    it('one the other PC has added too is there once', async () => {
      const { store } = await oneBook()
      store.watchExternalChanges(() => undefined)
      await add(store, 10, () => {
        const json = JSON.parse(readFileSync(path(), 'utf8'))
        const mine = store.getState().books.find((b) => b.title === 'Book 03')!
        json.books.push({ ...mine, id: '11111111-1111-4111-8111-111111111111', fileName: '11111111-1111-4111-8111-111111111111.epub' })
        writeFileSync(path(), JSON.stringify(json))
      })
      expect(store.getState().books.filter((b) => b.title === 'Book 03')).toHaveLength(1)
      store.stopWatching()
    })

    it("a library.json that can't be written is tried now and then, not at every book", async () => {
      const { store } = await oneBook()
      const write = vi.spyOn(store as unknown as { writeJson(path: string, data: unknown): boolean }, 'writeJson').mockReturnValue(false)
      await store.importFiles(names.map((name) => file(`${name}.epub`, name)))
      expect(write.mock.calls.length).toBeLessThanOrEqual(3)
      write.mockRestore()
      // (kept until they are written)
      const other = JSON.parse(readFileSync(path(), 'utf8'))
      writeFileSync(path(), JSON.stringify({ ...other, version: 1, collections: [] }, null, 1))
      expect(store.reloadLibrary()).toBe(true)
      expect(added(store)).toEqual(names)
    })
  })

  it('a library that opened read-only is written again once its file can be read, with the books added meanwhile', async () => {
    const { store, id } = await oneBook()
    const path = join(dir, 'library.json')
    const good = readFileSync(path, 'utf8')
    await store.close()
    // (a folder in its place can't be read as a file, however long it is tried)
    rmSync(path)
    mkdirSync(path)
    const again = new LibraryStore(dir, undefined, { readRetryMs: 0 })
    await again.importFiles([file('Added.epub', 'added')])
    rmSync(path, { recursive: true })
    writeFileSync(path, good.replace('"Book"', '"Renamed on the other PC"'))
    expect(again.reloadLibrary()).toBe(true)
    expect(again.getState().books.map((b) => b.title).sort()).toEqual(['Added', 'Renamed on the other PC'])
    again.createCollection('Shelf', [id])
    again.flushAll()
    const saved = JSON.parse(readFileSync(path, 'utf8'))
    expect(saved.collections).toHaveLength(1)
    expect(saved.books).toHaveLength(2)
  })

  it('writes reading time within a while too', async () => {
    const { store } = await oneBook()
    vi.useFakeTimers()
    store.addReadingTime(15, new Date(2026, 11, 13))
    vi.advanceTimersByTime(1000)
    expect(JSON.parse(readFileSync(join(dir, 'library.json'), 'utf8')).stats.days['2026-12-13']).toBeUndefined()
    vi.advanceTimersByTime(READING_SAVE_MS)
    expect(JSON.parse(readFileSync(join(dir, 'library.json'), 'utf8')).stats.days['2026-12-13']).toBe(15)
  })
})
