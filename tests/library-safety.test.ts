import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { basename, join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { booksInFolder } from '../src/main/import-files'
import { dayKey, LibraryStore, MAX_BOOK_HEAD } from '../src/main/library-store'
import { writeZip } from '../src/main/zip'
import type { Annotation } from '../src/shared/types'

let dir: string
let src: string
let backups: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-safe-'))
  src = mkdtempSync(join(tmpdir(), 'pagewell-src-'))
  backups = mkdtempSync(join(tmpdir(), 'pagewell-backups-'))
})
afterEach(() => {
  for (const d of [dir, src, backups]) rmSync(d, { recursive: true, force: true })
})

function file(name: string, content: string): string {
  const p = join(src, name)
  mkdirSync(join(p, '..'), { recursive: true })
  writeFileSync(p, content)
  return p
}

const open = (): LibraryStore => new LibraryStore(dir, 'en', { backupDir: backups, readRetryMs: 300 })

function highlight(n: number): Annotation {
  return { id: `hl${n}`, color: 'yellow', cfi: `epubcfi(/6/8!/4/${n * 2},/1:0,/1:9)`, text: `quote ${n}`, createdAt: n, updatedAt: n }
}

/** A library with one book holding three highlights, saved and read once (so its copy exists). */
async function libraryWithNotes(): Promise<{ id: string; data: string }> {
  const store = open()
  const { added } = await store.importFiles([file('Alice.epub', 'alice')])
  const id = added[0].id
  store.saveBookData(id, { location: 'epubcfi(/6/8)', annotations: [1, 2, 3].map(highlight) })
  store.flushAll()
  // the next session reads the file and keeps its last good copy
  open().getBookData(id)
  return { id, data: join(dir, 'data', `${id}.json`) }
}

describe("a book's highlights that can't be read are never written over", () => {
  it('a damaged file is moved aside, its last good copy is shown, and nothing is saved this session', async () => {
    const { id, data } = await libraryWithNotes()
    const good = readFileSync(data, 'utf8')
    writeFileSync(data, good.slice(0, good.length >> 1)) // a torn write

    const store = open()
    const shown = store.getBookData(id)
    expect(shown.annotations.map((a) => a.id)).toEqual(['hl1', 'hl2', 'hl3'])
    const issue = store.bookDataIssue(id)!
    expect(issue.kind).toBe('damaged')
    expect(issue.keptAs).toMatch(new RegExp(`^${id}\\.json\\.corrupt-\\d+$`))
    expect(issue.recoveredAt).toBeTypeOf('number')
    // the damaged bytes are kept as they were
    expect(readFileSync(join(dir, 'data', issue.keptAs!), 'utf8')).toBe(good.slice(0, good.length >> 1))

    // the reader turns a page: nothing is written for this book this session
    store.saveBookData(id, { location: 'epubcfi(/6/10)', progress: 0.3 })
    store.flushAll()
    expect(existsSync(data)).toBe(false)

    // the next session starts from the good copy, and saves again
    const next = open()
    expect(next.getBookData(id).annotations).toHaveLength(3)
    expect(next.bookDataIssue(id)).toBeNull()
    next.saveBookData(id, { progress: 0.4 })
    next.flushAll()
    expect(JSON.parse(readFileSync(data, 'utf8')).annotations).toHaveLength(3)
  })

  it('a file that cannot be read at all (in use, a cloud file offline) is left alone', async () => {
    const { id, data } = await libraryWithNotes()
    rmSync(data)
    mkdirSync(data) // reading it fails, as a locked or offline file does
    const store = open()
    expect(store.getBookData(id).annotations).toHaveLength(3)
    expect(store.bookDataIssue(id)).toMatchObject({ kind: 'unreadable' })
    expect(store.bookDataIssue(id)!.keptAs).toBeUndefined()
    store.saveBookData(id, { annotations: [] })
    store.flushAll()
    expect(statSync(data).isDirectory()).toBe(true)
  })

  it('a damaged file with no copy shows nothing, keeps the file, and still saves nothing', async () => {
    const store = open()
    const { added } = await store.importFiles([file('Bob.epub', 'bob')])
    store.flushAll()
    const id = added[0].id
    const data = join(dir, 'data', `${id}.json`)
    writeFileSync(data, '{"annotations":[{"id":"x"')
    const reopened = open()
    expect(reopened.getBookData(id).annotations).toEqual([])
    expect(reopened.bookDataIssue(id)!.kind).toBe('damaged')
    expect(reopened.bookDataIssue(id)!.recoveredAt).toBeUndefined()
    reopened.saveBookData(id, { progress: 0.1 })
    reopened.flushAll()
    expect(existsSync(data)).toBe(false)
    expect(readdirSync(join(dir, 'data')).some((f) => f.startsWith(`${id}.json.corrupt-`))).toBe(true)
  })

  it('a copy that holds nothing never replaces one that holds highlights', async () => {
    const { id, data } = await libraryWithNotes()
    writeFileSync(data, JSON.stringify({ annotations: [], bookmarks: [] }))
    open().getBookData(id)
    expect(JSON.parse(readFileSync(`${data}.bak`, 'utf8')).annotations).toHaveLength(3)
  })
})

describe('library.json that cannot be read', () => {
  async function twoBooks(): Promise<void> {
    const store = open()
    await store.importFiles([file('a.epub', 'a'), file('b.epub', 'b')])
    store.createCollection('Shelf')
    store.flushAll()
    open() // a second start keeps the last good copy
  }

  it('a damaged file is moved aside and the newest good copy is used, with a message', async () => {
    await twoBooks()
    writeFileSync(join(dir, 'library.json'), '{"books":[{"id"')
    const store = open()
    expect(store.getState().books).toHaveLength(2)
    expect(store.getState().collections.map((c) => c.name)).toEqual(['Shelf'])
    const health = store.getHealth()
    expect(health).toMatchObject({ problem: 'damaged', recovered: { books: 2 } })
    expect(health.readOnly).toBeUndefined()
    expect(readdirSync(dir).some((f) => f === health.keptAs)).toBe(true)
  })

  it('valid JSON of the wrong shape is damaged too, and never copied over the backup', async () => {
    await twoBooks()
    writeFileSync(join(dir, 'library.json'), '[]')
    const store = open()
    expect(store.getState().books).toHaveLength(2)
    expect(store.getHealth().problem).toBe('damaged')
    expect(JSON.parse(readFileSync(join(dir, 'library.json.bak'), 'utf8')).books).toHaveLength(2)
  })

  it('an empty library never replaces a backup that has books', async () => {
    await twoBooks()
    writeFileSync(join(dir, 'library.json'), JSON.stringify({ books: [], collections: [] }))
    open()
    expect(JSON.parse(readFileSync(join(dir, 'library.json.bak'), 'utf8')).books).toHaveLength(2)
  })

  it('a file that cannot be read opens the library read-only from its copy, and is never written', async () => {
    await twoBooks()
    const main = join(dir, 'library.json')
    const before = readFileSync(main, 'utf8')
    rmSync(main)
    mkdirSync(main) // reading fails, as a locked file's read does
    const started = Date.now()
    const store = open()
    expect(Date.now() - started).toBeGreaterThanOrEqual(250) // it was tried again first
    expect(store.getHealth()).toMatchObject({ readOnly: true, problem: 'unreadable', recovered: { books: 2 } })
    expect(store.getState().books).toHaveLength(2)
    const id = store.getState().books[0].id
    store.updateBook(id, { finished: true })
    store.flushAll()
    expect(statSync(main).isDirectory()).toBe(true)
    rmSync(main, { recursive: true })
    writeFileSync(main, before)
    expect(JSON.parse(readFileSync(main, 'utf8')).books[0].finished).toBe(false)
  })

  it('a first session keeps a copy too, and a missing file comes back from it', async () => {
    const store = open()
    await store.importFiles([file('first.epub', 'first')])
    store.flushAll()
    const today = join(backups, dayKey(), 'library.json')
    expect(JSON.parse(readFileSync(today, 'utf8')).books).toHaveLength(1)
    rmSync(join(dir, 'library.json'))
    const next = open()
    expect(next.getState().books).toHaveLength(1)
    expect(next.getHealth()).toMatchObject({ problem: 'missing', recovered: { books: 1 } })
  })

  it('a new library says nothing', () => {
    expect(open().getHealth()).toEqual({})
  })
})

describe('daily copies', () => {
  it('copy library.json and the data files, and keep seven days', async () => {
    for (let d = 1; d <= 9; d++) mkdirSync(join(backups, `2026-11-0${d}`), { recursive: true })
    const store = open()
    const { added } = await store.importFiles([file('c.epub', 'c')])
    store.saveBookData(added[0].id, { annotations: [highlight(1)] })
    store.flushAll()
    const today = join(backups, dayKey())
    expect(existsSync(join(today, 'library.json'))).toBe(true)
    expect(JSON.parse(readFileSync(join(today, 'data', `${added[0].id}.json`), 'utf8')).annotations).toHaveLength(1)
    const days = readdirSync(backups).sort()
    expect(days).toHaveLength(7)
    expect(days[days.length - 1]).toBe(dayKey())
  })

  /** A library of many books with highlights, and how many of them have a copy of today. */
  function manyBooks(count = 400): { copied: () => number; count: number } {
    const id = (i: number): string => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
    for (const d of ['books', 'covers', 'data']) mkdirSync(join(dir, d), { recursive: true })
    const books = Array.from({ length: count }, (_, i) => {
      writeFileSync(join(dir, 'data', `${id(i)}.json`), JSON.stringify({ annotations: [highlight(i)], bookmarks: [] }))
      return { id: id(i), title: `Book ${i}`, author: '', format: 'epub', fileName: `${id(i)}.epub`, originalPath: '', fileSize: 1, hash: `h${i}`, addedAt: 1, progress: 0, finished: false, wantToRead: false, hasCover: false, coverVersion: 0, metadataReady: true, order: i }
    })
    writeFileSync(join(dir, 'library.json'), JSON.stringify({ version: 1, books, collections: [], settings: {}, stats: { days: {} } }))
    const data = join(backups, dayKey(), 'data')
    return { count, copied: () => (existsSync(data) ? readdirSync(data).filter((name) => name.endsWith('.json')).length : 0) }
  }

  it('are made after the first save of a day while the app goes on', async () => {
    const { copied, count } = manyBooks()
    // (a day that goes, with copies of its own)
    for (let d = 1; d <= 7; d++) mkdirSync(join(backups, `2026-11-0${d}`, 'data'), { recursive: true })
    writeFileSync(join(backups, '2026-11-01', 'data', 'old.json'), '{}')
    const store = open()
    store.addReadingTime(30)
    store.flushReading()
    // the save itself waited for none of them, or for a few
    expect(copied()).toBeLessThan(count / 2)
    await expect.poll(copied, { timeout: 20_000 }).toBe(count)
    await expect.poll(() => readdirSync(backups).length).toBe(7)
    expect(existsSync(join(backups, '2026-11-01'))).toBe(false)
  }, 30_000)

  it('are all made when the app quits before they are', () => {
    const { copied, count } = manyBooks()
    const store = open()
    store.addReadingTime(30)
    store.flushReading()
    store.flushAll()
    expect(copied()).toBe(count)
  }, 30_000)

  it('stop when the library is closed: another is about to take its place', async () => {
    const { copied, count } = manyBooks()
    const store = open()
    store.addReadingTime(30)
    store.flushReading()
    const closing = vi.spyOn(store, 'snapshot').mockImplementation(() => undefined)
    await store.close()
    const then = copied()
    await new Promise((done) => setTimeout(done, 100))
    expect(copied()).toBe(then)
    expect(then).toBeLessThan(count)
    closing.mockRestore()
  })

  it('a damaged data file with no copy of its own comes back from a daily copy', async () => {
    const store = open()
    const { added } = await store.importFiles([file('d.epub', 'd')])
    const id = added[0].id
    store.saveBookData(id, { annotations: [highlight(1), highlight(2)] })
    store.flushAll()
    const data = join(dir, 'data', `${id}.json`)
    writeFileSync(data, 'garbage')
    // the daily copy is older than now
    const copy = join(backups, dayKey(), 'data', `${id}.json`)
    utimesSync(copy, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000))
    const next = open()
    expect(next.getBookData(id).annotations).toHaveLength(2)
    expect(next.bookDataIssue(id)).toMatchObject({ kind: 'damaged' })
  })
})

describe('a save that fails', () => {
  it('is reported, and cleared when a save works again', async () => {
    const store = open()
    await store.importFiles([file('e.epub', 'e')])
    store.flushAll()
    const changes: unknown[] = []
    store.onHealthChange = () => changes.push(store.getHealth().saveFailure)
    const main = join(dir, 'library.json')
    rmSync(main)
    mkdirSync(main) // nothing can be written in its place
    store.updateBook(store.getState().books[0].id, { finished: true })
    store.flushLibrary()
    expect(store.getHealth().saveFailure).toBeDefined()
    expect(store.retrySave()).toBe(false)
    rmSync(main, { recursive: true })
    expect(store.retrySave()).toBe(true)
    expect(store.getHealth().saveFailure).toBeUndefined()
    expect(changes).toHaveLength(2)
    expect(JSON.parse(readFileSync(main, 'utf8')).books[0].finished).toBe(true)
  })

  it('stays reported until its own file is saved, whatever else saves meanwhile', async () => {
    const store = open()
    const { added } = await store.importFiles([file('f.epub', 'f'), file('g.epub', 'g')])
    store.flushAll()
    const [f, g] = added.map((b) => b.id)
    const main = join(dir, 'library.json')
    rmSync(main)
    mkdirSync(main) // library.json can't be written
    store.updateBook(f, { finished: true })
    store.flushLibrary()
    expect(store.getHealth().saveFailure).toBeDefined()
    // a book's data saves fine: library.json still hasn't been
    store.saveBookData(f, { location: 'x' })
    store.flushBookData(f)
    expect(store.getHealth().saveFailure).toBeDefined()

    // and the other way round: a data file that can't be written, while library.json can
    rmSync(main, { recursive: true })
    const data = join(dir, 'data', `${g}.json`)
    store.getBookData(g) // read while it could be
    mkdirSync(data)
    store.saveBookData(g, { location: 'y' })
    store.flushBookData(g)
    store.flushLibrary() // library.json works again; g's data still doesn't
    expect(store.getHealth().saveFailure).toBeDefined()
    // freed: Try again writes g's data, which hasn't changed since it failed
    rmSync(data, { recursive: true })
    expect(store.retrySave()).toBe(true)
    expect(JSON.parse(readFileSync(data, 'utf8')).location).toBe('y')
    expect(store.getHealth().saveFailure).toBeUndefined()
  })
})

describe('imports', () => {
  it('save as they go: a crash loses at most the last few books', async () => {
    const store = open()
    const paths = Array.from({ length: 45 }, (_, i) => file(`n${i}.txt`, `novel ${i}`))
    let savedDuring = 0
    const main = join(dir, 'library.json')
    const watch = setInterval(() => {
      if (existsSync(main)) savedDuring = Math.max(savedDuring, JSON.parse(readFileSync(main, 'utf8')).books.length)
    }, 1)
    await store.importFiles(paths)
    clearInterval(watch)
    // saved after 20 and 40 books, and at the end, without waiting for a timer
    expect(JSON.parse(readFileSync(main, 'utf8')).books).toHaveLength(45)
    expect(readdirSync(join(dir, 'books')).filter((f) => f.endsWith('.part'))).toEqual([])
    expect(savedDuring).toBeGreaterThanOrEqual(20)
  })

  it('take the books in a folder and its subfolders, and say why the rest failed', async () => {
    file('金庸 全集（修訂版）/射鵰英雄傳.txt', '射鵰')
    file('金庸 全集（修訂版）/第二部/神鵰俠侶.epub', '神鵰')
    file('金庸 全集（修訂版）/第二部/cover.jpg', 'jpg')
    file('金庸 全集（修訂版）/.hidden/ignored.txt', 'x')
    mkdirSync(join(src, 'empty folder'))
    const store = open()
    const res = await store.importFiles([
      join(src, '金庸 全集（修訂版）'),
      join(src, 'empty folder'),
      file('notes.docx', 'docx'),
      join(src, 'gone.epub')
    ])
    expect(res.added.map((b) => b.title).sort()).toEqual(['射鵰英雄傳', '神鵰俠侶'])
    expect(res.reasons).toEqual({
      [join(src, 'empty folder')]: 'noBooks',
      [join(src, 'notes.docx')]: 'unsupported',
      [join(src, 'gone.epub')]: 'unreadable'
    })
    expect(res.rejected).toHaveLength(3)
  })

  // a folder this account may not list, as a locked-down folder of another user is
  it.runIf(process.platform === 'win32')("add the rest of a folder when one subfolder can't be read", async () => {
    file('series/one.txt', 'one')
    file('series/locked/two.txt', 'two')
    file('series/three/three.txt', 'three')
    const locked = join(src, 'series', 'locked')
    const user = execFileSync('whoami').toString().trim()
    execFileSync('icacls', [locked, '/deny', `${user}:(RD)`])
    try {
      const res = await open().importFiles([join(src, 'series')])
      expect(res.added.map((b) => b.title).sort()).toEqual(['one', 'three'])
      expect(res.reasons).toEqual({ [locked]: 'noPermission' })
      expect(res.limited).toBeUndefined()
    } finally {
      execFileSync('icacls', [locked, '/remove:d', user])
    }
  })

  it('stop at the most books one import takes, and say so', async () => {
    for (const n of [1, 2, 3, 4, 5]) file(`many/${n}.txt`, `${n}`)
    file('three/a.txt', 'a')
    file('three/b.txt', 'b')
    file('three/c.txt', 'c')
    const many = await booksInFolder(join(src, 'many'), 3)
    expect(many.files.map((p) => basename(p))).toEqual(['1.txt', '2.txt', '3.txt'])
    expect(many.capped).toBe(true)
    // exactly as many as it takes is not cut short
    expect((await booksInFolder(join(src, 'three'), 3)).capped).toBe(false)
  })
})

describe('book files without a record', () => {
  it('get their record back at start-up, with their highlights; leftover copies are deleted', async () => {
    const store = open()
    const { added } = await store.importFiles([file('Kept.epub', 'kept'), file('Lost.txt', '失落的書\n正文')])
    const lost = added[1]
    store.saveBookData(lost.id, { annotations: [highlight(1)] })
    store.flushAll()
    // library.json as it was before the second book (a crash before the save, an older copy)
    const main = join(dir, 'library.json')
    const json = JSON.parse(readFileSync(main, 'utf8'))
    json.books = json.books.filter((b: { id: string }) => b.id !== lost.id)
    writeFileSync(main, JSON.stringify(json))
    // and a leftover copy of the first book, and a copy cut short
    writeFileSync(join(dir, 'books', 'leftover.epub'), 'kept')
    writeFileSync(join(dir, 'books', 'cut-short.epub.part'), 'ke')

    const next = open()
    expect(await next.adoptOrphans('Found book')).toBe(1)
    const back = next.getBook(lost.id)!
    expect(back).toMatchObject({ title: '失落的書', format: 'txt', metadataReady: false, fileName: lost.fileName })
    expect(next.getBookData(lost.id).annotations).toHaveLength(1)
    expect(next.getHealth().adopted).toBe(1)
    expect(readdirSync(join(dir, 'books')).sort()).toEqual([added[0].fileName, lost.fileName].sort())
    expect(JSON.parse(readFileSync(main, 'utf8')).books).toHaveLength(2)
    expect(await open().adoptOrphans()).toBe(0)
  })
})

describe('the start of a book’s file', () => {
  it('is read without the rest, and never more than the most that tags take', async () => {
    const store = open()
    const path = join(dir, 'long.mp3')
    writeFileSync(path, Buffer.alloc(MAX_BOOK_HEAD + 1000, 'abc'))
    const { added } = await store.importFiles([path])
    expect(Buffer.from(await store.readBookHead(added[0].id, 4)).toString()).toBe('abca')
    expect(await store.readBookHead(added[0].id, 1e12)).toHaveLength(MAX_BOOK_HEAD)
    for (const odd of [-5, NaN, Infinity]) expect((await store.readBookHead(added[0].id, odd)).length).toBeLessThanOrEqual(MAX_BOOK_HEAD)
    await expect(store.readBookHead('nobody', 4)).rejects.toThrow('Unknown book')
  })
})

describe('a book whose file is missing', () => {
  it('fails to open with a reason of its own, and takes the file the reader finds', async () => {
    const store = open()
    const { added } = await store.importFiles([file('m.epub', 'mmm')])
    rmSync(join(dir, 'books', added[0].fileName))
    await expect(store.readBookFile(added[0].id)).rejects.toThrow('BOOK_FILE_MISSING')
    await store.relinkBookFile(added[0].id, file('found.epub', 'found'))
    expect((await store.readBookFile(added[0].id)).toString()).toBe('found')
    expect(store.getBook(added[0].id)!.fileSize).toBe(5)
  })

  it('takes no file of another format, and keeps the one it takes under its own extension', async () => {
    const store = open()
    const { added } = await store.importFiles([file('n.epub', 'nnn'), file('tale.fb2', '<FictionBook/>')])
    const [epub, fb2] = added
    for (const book of added) rmSync(join(dir, 'books', book.fileName))
    expect(await store.relinkBookFile(epub.id, file('scan.pdf', 'pdf'))).toBe('otherFormat')
    expect(await store.relinkBookFile(epub.id, file('comic.zip', 'not a zip'))).toBe('otherFormat')
    expect(existsSync(join(dir, 'books', epub.fileName))).toBe(false)
    await expect(store.readBookFile(epub.id)).rejects.toThrow('BOOK_FILE_MISSING')
    // an FB2 found as it was downloaded, in its zip
    const zipped = join(dir, '12345.zip')
    await writeZip(zipped, [{ name: 'tale.fb2', data: Buffer.from('<FictionBook>2</FictionBook>') }])
    expect(await store.relinkBookFile(fb2.id, zipped)).toMatchObject({ id: fb2.id, fileName: `${fb2.id}.fb2.zip` })
    expect((await store.readBookFile(fb2.id)).toString()).toBe('<FictionBook>2</FictionBook>')
  })

  it.runIf(process.platform === 'win32')('says that a zip picked for a missing book could not be read, and leaves the book as it was', async () => {
    const store = open()
    const { added } = await store.importFiles([join(__dirname, '..', 'e2e', 'fixtures', 'manga.cbz')])
    rmSync(join(dir, 'books', added[0].fileName))
    const locked = file('found.zip', 'locked')
    const user = execFileSync('whoami').toString().trim()
    execFileSync('icacls', [locked, '/deny', `${user}:(RD)`])
    try {
      expect(await store.relinkBookFile(added[0].id, locked)).toBe('unreadable')
    } finally {
      execFileSync('icacls', [locked, '/remove:d', user])
    }
    // (gone again since it was picked)
    expect(await store.relinkBookFile(added[0].id, join(dir, 'gone.zip'))).toBe('unreadable')
    expect(store.getBook(added[0].id)).toMatchObject({ fileName: added[0].fileName, hash: added[0].hash })
    // with permission again it is another kind of file
    expect(await store.relinkBookFile(added[0].id, locked)).toBe('otherFormat')
  })

  it('takes the locations and page counts of the file found afresh, and keeps the place and notes', async () => {
    const store = open()
    const { added } = await store.importFiles([file('e.epub', 'first edition')])
    const id = added[0].id
    const note = { id: 'n1', color: 'yellow', cfi: 'epubcfi(/6/4!/4/2,/1:0,/1:5)', text: 'Alice', createdAt: 1, updatedAt: 1 }
    store.saveBookData(id, {
      location: 'epubcfi(/6/4!/4/2/1:0)',
      annotations: [note as never],
      locations: '["epubcfi(/6/4!/4/2/1:0)"]',
      locationsVersion: 4,
      pageCounts: [{ key: 'k', pages: [3, 174] }]
    })
    store.flushAll()
    await store.relinkBookFile(id, file('second.epub', 'second edition'))
    store.flushAll()
    const data = JSON.parse(readFileSync(join(dir, 'data', `${id}.json`), 'utf8'))
    expect(data.locations).toBeUndefined()
    expect(data.locationsVersion).toBeUndefined()
    expect(data.pageCounts).toBeUndefined()
    expect(data.location).toBe('epubcfi(/6/4!/4/2/1:0)')
    expect(data.annotations).toHaveLength(1)
  })
})

describe('a comic removed while it is read', () => {
  it('is let go of before its file is deleted, whatever was being read of it', async () => {
    const store = open()
    for (let round = 0; round < 5; round++) {
      const { added } = await store.importFiles([join(__dirname, '..', 'e2e', 'fixtures', 'manga.cbz')])
      const { id, fileName } = added[0]
      // the second page is on its way as the book is removed
      if (round % 2) await store.comicPage(id, 0)
      let ended = false
      const late = store.comicPage(id, 1).then(() => (ended = true))
      await store.removeBooks([id])
      expect(ended).toBe(true)
      expect(existsSync(join(dir, 'books', fileName))).toBe(false)
      // nothing in the folder is held open: Windows would not let it be renamed
      renameSync(join(dir, 'books'), join(dir, 'moved'))
      renameSync(join(dir, 'moved'), join(dir, 'books'))
      await late
      await expect(store.comicPage(id, 1)).rejects.toThrow('Not a comic')
    }
  })
})

describe('a library closed for a restore', () => {
  it('writes nothing more to its folder: no saves, imports, covers, removals or books taken back', async () => {
    const store = open()
    const { added } = await store.importFiles([file('a.epub', 'a')])
    const id = added[0].id
    store.saveBookData(id, { location: 'before' })
    await store.close()
    const main = join(dir, 'library.json')
    const before = readFileSync(main, 'utf8')
    // what was pending when it closed was saved
    expect(JSON.parse(readFileSync(join(dir, 'data', `${id}.json`), 'utf8')).location).toBe('before')

    store.updateBook(id, { title: 'changed after closing' })
    store.saveBookData(id, { location: 'after' })
    store.createCollection('after')
    store.flushAll()
    await store.saveCover(id, new Uint8Array([1]))
    await store.removeBooks([id])
    expect((await store.importFiles([file('b.epub', 'b')])).added).toEqual([])
    writeFileSync(join(dir, 'books', 'stray.epub'), 'stray')
    expect(await store.adoptOrphans()).toBe(0)
    await new Promise((r) => setTimeout(r, 500)) // no timer writes later either

    expect(readFileSync(main, 'utf8')).toBe(before)
    expect(JSON.parse(readFileSync(join(dir, 'data', `${id}.json`), 'utf8')).location).toBe('before')
    expect(existsSync(store.coverPath(id))).toBe(false)
    expect(readdirSync(join(dir, 'books')).sort()).toEqual([added[0].fileName, 'stray.epub'].sort())
  })

  it('waits for an import under way, and keeps all of it', async () => {
    const store = open()
    const paths = Array.from({ length: 30 }, (_, i) => file(`n${i}.txt`, `novel ${i}`))
    const importing = store.importFiles(paths)
    await store.close()
    expect((await importing).added).toHaveLength(30)
    expect(JSON.parse(readFileSync(join(dir, 'library.json'), 'utf8')).books).toHaveLength(30)
  })
})

describe('a reader window closes (saveBookDataSync, then the window is gone)', () => {
  const P = (page: number): { location: string; progress: number } => ({ location: `page ${page}`, progress: page / 100 })
  const onDisk = (path: string): { location: string; annotations: Annotation[] } => JSON.parse(readFileSync(path, 'utf8'))
  /** index.ts: a page turned in the window */
  const turn = (store: LibraryStore, id: string, page: number): void => {
    store.saveBookData(id, P(page))
    store.updateProgress(id, P(page).progress)
  }
  /** index.ts: the window sends nothing with it, its place being the one it sent last */
  const close = (store: LibraryStore, id: string): void => {
    store.saveBookData(id, {})
    store.flushBookData(id)
    store.flushBookData(id)
    store.flushReading()
  }
  const reading = async (): Promise<{ store: LibraryStore; id: string; data: string }> => {
    const { id, data } = await libraryWithNotes()
    const store = open()
    turn(store, id, 50)
    store.flushAll()
    return { store, id, data }
  }

  it('with nothing unsaved it writes nothing: another PC’s file that just came stays', async () => {
    const { store, id, data } = await reading()
    const theirs = JSON.stringify({ ...onDisk(data), ...P(90), annotations: [highlight(1), highlight(9)] })
    const library = readFileSync(join(dir, 'library.json'), 'utf8').replace('"Alice"', '"Renamed on another PC"')
    writeFileSync(data, theirs)
    writeFileSync(join(dir, 'library.json'), library)
    close(store, id)
    expect(readFileSync(data, 'utf8')).toBe(theirs)
    expect(readFileSync(join(dir, 'library.json'), 'utf8')).toBe(library)
    // (and the watcher finds it, a moment later)
    expect(store.reloadBookData(id)).toBe(true)
    expect(store.getBookData(id).location).toBe('page 90')
  })

  it('a highlight sent right before it is written', async () => {
    const { store, id, data } = await reading()
    store.saveBookData(id, { annotations: [highlight(7)] })
    close(store, id)
    expect(onDisk(data)).toMatchObject({ location: 'page 50', annotations: [{ id: 'hl7' }] })
  })

  for (const watched of [false, true]) {
    it(`a save that failed is tried again${watched ? ', though the watcher looked at the file since' : ''}`, async () => {
      const { store, id, data } = await reading()
      mkdirSync(`${data}.tmp`)
      turn(store, id, 60)
      store.saveBookData(id, { annotations: [highlight(7)] })
      store.flushAll()
      expect(store.getHealth().saveFailure).toBeTruthy()
      rmSync(`${data}.tmp`, { recursive: true })
      if (watched) expect(store.reloadBookData(id)).toBe(false)
      close(store, id)
      expect(onDisk(data)).toMatchObject({ location: 'page 60', annotations: [{ id: 'hl7' }] })
      expect(store.getHealth().saveFailure).toBeUndefined()
    })
  }

  describe('while a save waits to be tried again, and another PC writes the file', () => {
    /** The book at page 50 with three highlights; a fourth made here, and the save of it failed. */
    const unsaved = async (): Promise<{ store: LibraryStore; id: string; data: string; theirs: (page: number, notes: number[], later?: boolean) => void }> => {
      const { store, id, data } = await reading()
      mkdirSync(`${data}.tmp`)
      store.saveBookData(id, { annotations: [1, 2, 3, 4].map(highlight) })
      store.flushAll()
      expect(store.getHealth().saveFailure).toBeTruthy()
      rmSync(`${data}.tmp`, { recursive: true })
      const theirs = (page: number, notes: number[], later = true): void => {
        writeFileSync(data, JSON.stringify({ ...onDisk(data), ...P(page), annotations: notes.map(highlight) }))
        const at = Date.now() / 1000 + (later ? 5 : -3600)
        utimesSync(data, at, at)
      }
      return { store, id, data, theirs }
    }
    const ids = (d: { annotations: Annotation[] }): string[] => d.annotations.map((a) => a.id).sort()
    const all = ['hl1', 'hl2', 'hl3', 'hl4', 'hl5', 'hl6']

    it('the highlights of both are kept, and shown, as the watcher tells of it', async () => {
      const { store, id, data, theirs } = await unsaved()
      theirs(90, [1, 2, 3, 5, 6])
      expect(store.reloadBookData(id)).toBe(true)
      expect(ids(store.getBookData(id))).toEqual(all)
      expect(store.getBookData(id).location).toBe('page 90')
      store.flushAll()
      expect(ids(onDisk(data))).toEqual(all)
      expect(store.getHealth().saveFailure).toBeUndefined()
    })

    for (const [how, save] of [
      ['a window closes', close],
      ['Retry is pressed', (store: LibraryStore): boolean => store.retrySave()],
      ['the app quits', (store: LibraryStore): void => store.flushAll()]
    ] as const) {
      it(`so they are when ${how} before the watcher has told of it`, async () => {
        const { store, id, data, theirs } = await unsaved()
        theirs(90, [1, 2, 3, 5, 6])
        save(store, id)
        expect(ids(onDisk(data))).toEqual(all)
        expect(onDisk(data).location).toBe('page 90')
        expect(ids(store.getBookData(id))).toEqual(all)
      })
    }

    it('the place read to last wins: an older file brings its highlights only', async () => {
      const { store, id, theirs } = await unsaved()
      theirs(20, [1, 5], false)
      expect(store.reloadBookData(id)).toBe(true)
      expect(store.getBookData(id).location).toBe('page 50')
      expect(ids(store.getBookData(id))).toEqual(['hl1', 'hl2', 'hl3', 'hl4', 'hl5'])
    })

    it('half of a file on its way is not taken, nor written over by the watcher', async () => {
      const { store, id, data } = await unsaved()
      const half = readFileSync(data, 'utf8').slice(0, 40)
      writeFileSync(data, half)
      expect(store.reloadBookData(id)).toBe(false)
      expect(readFileSync(data, 'utf8')).toBe(half)
      expect(ids(store.getBookData(id))).toEqual(['hl1', 'hl2', 'hl3', 'hl4'])
    })

    it('one PC alone: a highlight deleted stays deleted when the save is tried again', async () => {
      const { id } = await libraryWithNotes()
      const store = open()
      const path = join(dir, 'data', `${id}.json`)
      expect(store.getBookData(id).annotations).toHaveLength(3)
      mkdirSync(`${path}.tmp`)
      store.saveBookData(id, { annotations: [1, 2].map(highlight) })
      store.flushAll()
      rmSync(`${path}.tmp`, { recursive: true })
      expect(store.reloadBookData(id)).toBe(false)
      store.flushAll()
      expect(ids(onDisk(path))).toEqual(['hl1', 'hl2'])
    })
  })

  it('a library.json that could not be written is written as a window closes', async () => {
    const { store, id } = await reading()
    const path = join(dir, 'library.json')
    mkdirSync(`${path}.tmp`)
    store.createCollection('Made', [id])
    store.flushLibrary()
    rmSync(`${path}.tmp`, { recursive: true })
    close(store, id)
    expect(readFileSync(path, 'utf8')).toContain('"Made"')
  })

  it('the shelf says how far the book itself is read, whatever an older library.json says', async () => {
    const { store, id, data } = await reading()
    const path = join(dir, 'library.json')
    const theirs = (progress: number): void => {
      const json = JSON.parse(readFileSync(path, 'utf8'))
      json.books[0].progress = progress
      json.version = progress // (another text each time)
      writeFileSync(path, JSON.stringify(json))
      expect(store.reloadLibrary()).toBe(true)
    }
    theirs(0.01)
    expect(store.getBook(id)?.progress).toBe(0.5)
    // read on elsewhere: whichever of the two files comes first
    theirs(0.9)
    writeFileSync(data, JSON.stringify({ ...onDisk(data), ...P(90) }))
    expect(store.reloadBookData(id)).toBe(true)
    expect(store.getBook(id)?.progress).toBe(0.9)
    theirs(0.01)
    expect(store.getBook(id)?.progress).toBe(0.9)
  })
})
