import { execFileSync } from 'child_process'
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { basename, join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { atOnce } from '../src/main/in-turns'
import { LibraryStore } from '../src/main/library-store'
import { bringHome, clearUnfinished, finishBringingHome, moveToFolder, type Switching } from '../src/main/sync-switch'
import type { Annotation } from '../src/shared/types'

let dir: string
let src: string
/** the library on this PC, the one in the sync folder, and where unfinished copies are written down */
let local: string
let cloud: string
let note: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-switch-'))
  src = join(dir, 'src')
  mkdirSync(src)
  local = join(dir, 'library')
  cloud = join(dir, 'cloud')
  note = join(dir, 'unfinished-copies.json')
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

function file(name: string, content: string | Buffer): string {
  const path = join(src, name)
  writeFileSync(path, content)
  return path
}
const highlight = (id: string): Annotation => ({ id, color: 'yellow', cfi: 'epubcfi(/6/8!/4/2,/1:0,/1:9)', text: id, createdAt: 1, updatedAt: 1 })
const books = (root: string): string[] => (existsSync(join(root, 'books')) ? readdirSync(join(root, 'books')) : [])
const titles = (root: string): string[] => new LibraryStore(root).getState().books.map((b) => b.title).sort()
const marks = (root: string, id: string): string[] => new LibraryStore(root).getBookData(id).annotations.map((a) => a.id).sort()

/** A library with three books, the first of them large, each with a highlight. */
async function library(root: string, prefix = 'Book'): Promise<LibraryStore> {
  const store = new LibraryStore(root)
  const { added } = await store.importFiles([0, 1, 2].map((i) => file(`${prefix} ${i}.epub`, Buffer.alloc(i ? 1000 + i : 5_000_000, `${prefix} ${i} `))))
  for (const book of added) store.saveBookData(book.id, { location: book.title, annotations: [highlight(`of ${book.title}`)] })
  store.flushAll()
  return store
}
const book = (store: LibraryStore, title: string): { id: string; fileName: string } => store.getState().books.find((b) => b.title === title)!

interface During {
  /** as the first file is about to be copied */
  copying?: () => void
  /** stopped by the reader with some of it copied */
  stopped?: boolean
  settling?: () => void | Promise<void>
}

/** A switch as the app runs it, with something done meanwhile. */
function switching({ copying, stopped, settling }: During = {}): Switching {
  const stop = new AbortController()
  return {
    signal: stop.signal,
    onProgress: (done) => {
      if (!done) copying?.()
      else if (stopped) stop.abort()
    },
    settle: async () => settling?.()
  }
}
const on = (store: LibraryStore, during?: During): Promise<void> =>
  moveToFolder(store, cloud, { note, language: 'en', heldMs: 300 }, switching(during))
const off = (store: LibraryStore, during?: During): Promise<void> => bringHome(store, local, { heldMs: 300 }, switching(during))
const asides = (): string[] => readdirSync(dir).filter((name) => name.startsWith('library.before-sync-'))

describe('turning sync on', () => {
  it('merges the library into the folder, and leaves nothing else there', async () => {
    const store = await library(local)
    await on(store)
    expect(titles(cloud)).toEqual(['Book 0', 'Book 1', 'Book 2'])
    for (const { fileName, id, title } of store.getState().books) {
      expect(readFileSync(join(cloud, 'books', fileName)).equals(readFileSync(join(local, 'books', fileName)))).toBe(true)
      expect(marks(cloud, id)).toEqual([`of ${title}`])
    }
    expect(books(cloud)).toHaveLength(3)
    expect(existsSync(note)).toBe(false)
    expect(titles(local)).toHaveLength(3)
  })

  it('has the books added, changed and removed while they were copied', async () => {
    const store = await library(local)
    const gone = book(store, 'Book 1')
    const changed = book(store, 'Book 2')
    await on(store, {
      settling: async () => {
        await store.importFiles([file('Late.epub', 'added late')])
        await store.removeBooks([gone.id])
        writeFileSync(join(local, 'books', changed.fileName), 'another file under its name')
        store.saveAll()
      }
    })
    expect(titles(cloud)).toEqual(['Book 0', 'Book 2', 'Late'])
    expect(books(cloud)).toHaveLength(3)
    expect(readFileSync(join(cloud, 'books', changed.fileName), 'utf8')).toBe('another file under its name')
  })

  it('a book whose file goes away as the books are copied stops nothing', async () => {
    const store = await library(local)
    const { id, fileName } = book(store, 'Book 2')
    await on(store, { copying: () => rmSync(join(local, 'books', fileName)) })
    // (its record and its highlights stay, as they do on this PC)
    expect(titles(cloud)).toHaveLength(3)
    expect(marks(cloud, id)).toEqual(['of Book 2'])
    expect(books(cloud)).toHaveLength(2)
  })

  it('a book this PC has without its file keeps its highlights, and gets the file another PC has', async () => {
    const store = await library(local)
    const { id, fileName } = book(store, 'Book 1')
    rmSync(join(local, 'books', fileName))
    await on(store)
    expect(marks(cloud, id)).toEqual(['of Book 1'])
    const other = new LibraryStore(join(dir, 'other'))
    await other.importFiles([file('Same.epub', readFileSync(join(src, 'Book 1.epub')))])
    other.flushAll()
    await moveToFolder(other, cloud, { note, language: 'en' }, switching())
    expect(titles(cloud)).toHaveLength(3)
    expect(readFileSync(join(cloud, 'books', fileName)).equals(readFileSync(join(src, 'Book 1.epub')))).toBe(true)
  })

  it('stopped, it leaves nothing in the folder, at once', async () => {
    const store = await library(local)
    await expect(on(store, { stopped: true })).rejects.toMatchObject({ name: 'AbortError' })
    expect(books(cloud)).toEqual([])
    expect(existsSync(note)).toBe(false)
  })

  it('stopped while books are being added, it waits for none of them', async () => {
    const store = await library(local)
    let added = false
    const adding = store.importFiles(Array.from({ length: 40 }, (_, i) => file(`More ${i}.epub`, Buffer.alloc(2_000_000, `more ${i} `)))).then(() => (added = true))
    const stop = new AbortController()
    const run = moveToFolder(store, cloud, { note, language: 'en' }, { signal: stop.signal, settle: async () => undefined })
    setTimeout(() => stop.abort(), 5)
    await expect(run).rejects.toMatchObject({ name: 'AbortError' })
    expect(added).toBe(false)
    await adding
    expect(titles(local)).toHaveLength(43)
  })

  it('failing at a book that can not be read, it leaves nothing in the folder either', async () => {
    const store = await library(local)
    const { fileName } = book(store, 'Book 2')
    rmSync(join(local, 'books', fileName))
    mkdirSync(join(local, 'books', fileName))
    await expect(on(store)).rejects.toThrow()
    expect(books(cloud)).toEqual([])
  })

  it('what another PC saves in the folder while the library is merged is merged too', async () => {
    const store = await library(local)
    await library(cloud, 'Theirs')
    let saved = false
    const { mergeSteps } = LibraryStore.prototype
    LibraryStore.prototype.mergeSteps = function* (...args) {
      const added = yield* mergeSteps.apply(this, args)
      const json = join(cloud, 'library.json')
      if (!saved) writeFileSync(json, readFileSync(json, 'utf8').replace('Theirs 1', 'Renamed there'))
      saved = true
      return added
    }
    try {
      await on(store)
    } finally {
      LibraryStore.prototype.mergeSteps = mergeSteps
    }
    expect(titles(cloud)).toContain('Renamed there')
    expect(titles(cloud)).toHaveLength(6)
  })

  it('a library in the folder that can not be read is told of before anything is copied', async () => {
    const store = await library(local)
    mkdirSync(join(cloud, 'library.json'), { recursive: true })
    let copied = false
    await expect(on(store, { copying: () => void (copied = true) })).rejects.toThrow(/Cannot read/)
    expect(copied).toBe(false)
    expect(books(cloud)).toEqual([])
  })

  it('stops at an edit that could not be saved: it would be left behind', async () => {
    const store = await library(local)
    const { id } = book(store, 'Book 1')
    const data = join(local, 'data', `${id}.json`)
    const settling = (): void => {
      rmSync(data)
      mkdirSync(data)
      store.saveBookData(id, { annotations: [highlight('unsaved')] })
      store.saveAll()
    }
    await expect(on(store, { settling })).rejects.toThrow(/could not be saved/)
    expect(books(cloud)).toEqual([])
  })

  it('copies left by an app ended meanwhile go at the next start, one held by a program at a later one', async () => {
    const store = await library(local)
    const copies = atOnce(new LibraryStore(cloud).filesToTake(local)).map(({ to }) => `${to}.part`)
    for (const path of copies) writeFileSync(path, 'half')
    writeFileSync(join(cloud, 'books', 'of another PC.epub.part'), 'half')
    writeFileSync(note, JSON.stringify([...copies, join(local, 'library.json')]))
    // (a folder in its place can no more be deleted than a file that is held)
    rmSync(copies[0])
    mkdirSync(copies[0])
    await clearUnfinished(note, 0)
    expect(books(cloud).sort()).toEqual([basename(copies[0]), 'of another PC.epub.part'].sort())
    expect(JSON.parse(readFileSync(note, 'utf8'))).toEqual([copies[0]])
    rmSync(copies[0], { recursive: true })
    await clearUnfinished(note, 0)
    expect(existsSync(note)).toBe(false)
    expect(store.getState().books).toHaveLength(3)
    expect(existsSync(join(local, 'library.json'))).toBe(true)
  })

  it('copies that a folder lets no one delete are given up together, not one after another', async () => {
    const folder = join(dir, 'held')
    mkdirSync(folder)
    const held = Array.from({ length: 12 }, (_, i) => join(folder, `${i}.epub.part`))
    for (const path of held) writeFileSync(path, 'half')
    // (no one may delete a file of the folder)
    execFileSync('icacls', [folder, '/deny', '*S-1-1-0:(OI)(CI)(DE,DC)'])
    try {
      writeFileSync(note, JSON.stringify(held))
      const from = Date.now()
      await clearUnfinished(note, 500)
      expect(Date.now() - from).toBeLessThan(2000)
      expect(JSON.parse(readFileSync(note, 'utf8'))).toHaveLength(12)
    } finally {
      execFileSync('icacls', [folder, '/remove:d', '*S-1-1-0'])
    }
    await clearUnfinished(note, 500)
    expect(readdirSync(folder)).toEqual([])
  })

  it('a note of copies on a drive that is not there is kept until it is', async () => {
    writeFileSync(note, JSON.stringify([join(dir, 'unplugged', 'books', 'a.epub.part')]))
    await clearUnfinished(note, 0)
    expect(existsSync(note)).toBe(true)
    // (also when sync is turned on meanwhile, with another folder)
    await on(await library(local))
    expect(JSON.parse(readFileSync(note, 'utf8'))).toHaveLength(1)
    mkdirSync(join(dir, 'unplugged', 'books'), { recursive: true })
    writeFileSync(join(dir, 'unplugged', 'books', 'a.epub.part'), 'half')
    await clearUnfinished(note, 0)
    expect(books(join(dir, 'unplugged'))).toEqual([])
    expect(existsSync(note)).toBe(false)
  })
})

describe('turning sync off', () => {
  it('brings the library back whole, with the times of its files, and keeps the one from before', async () => {
    const store = await library(cloud)
    await library(local, 'Before')
    const { id } = book(store, 'Book 1')
    const data = join('data', `${id}.json`)
    utimesSync(join(cloud, data), 1000, 1000)
    mkdirSync(join(cloud, 'books', 'a folder of mine'))
    writeFileSync(join(cloud, 'books', 'a folder of mine', 'notes.txt'), 'mine')
    writeFileSync(join(cloud, 'books', 'half.epub.part'), 'half')
    await off(store)
    expect(titles(local)).toEqual(['Book 0', 'Book 1', 'Book 2'])
    expect(marks(local, id)).toEqual(['of Book 1'])
    expect(statSync(join(local, data)).mtimeMs).toBe(1000_000)
    expect(readFileSync(join(local, 'books', 'a folder of mine', 'notes.txt'), 'utf8')).toBe('mine')
    expect(books(local)).toHaveLength(4)
    expect(asides()).toHaveLength(1)
    expect(titles(join(dir, asides()[0]))).toEqual(['Before 0', 'Before 1', 'Before 2'])
    expect(existsSync(`${local}.incoming`)).toBe(false)
  })

  it('has the books added, changed and removed while they were copied', async () => {
    const store = await library(cloud)
    const gone = book(store, 'Book 1')
    const read = book(store, 'Book 2')
    await off(store, {
      settling: async () => {
        await store.importFiles([file('Late.epub', 'added late')])
        await store.removeBooks([gone.id])
        store.saveBookData(read.id, { annotations: [highlight('late')] })
        store.saveAll()
      }
    })
    expect(titles(local)).toEqual(['Book 0', 'Book 2', 'Late'])
    // (the file of the one removed would be found again as a book)
    expect(books(local)).toHaveLength(3)
    expect(marks(local, read.id)).toEqual(['late'])
  })

  it('a book removed by another PC as it is copied stops nothing', async () => {
    const store = await library(cloud)
    await off(store, { copying: () => rmSync(join(cloud, 'books', book(store, 'Book 2').fileName)) })
    expect(titles(local)).toHaveLength(3)
    expect(books(local)).toHaveLength(2)
  })

  it('files that vanish from the folder after they were copied are kept', async () => {
    const store = await library(cloud)
    await off(store, { settling: () => rmSync(join(cloud, 'books', book(store, 'Book 2').fileName)) })
    expect(books(local)).toHaveLength(3)
  })

  it('a book whose cover is saved as the files are copied is read again: it would never have had one', async () => {
    const store = await library(cloud)
    const { id } = book(store, 'Book 1')
    const libraryText = store.libraryText.bind(store)
    store.libraryText = () => {
      const text = libraryText()
      // (the library window goes on reading the books just added)
      store.updateBook(id, { metadataReady: true, hasCover: true })
      return text
    }
    await off(store)
    expect(new LibraryStore(local).getBook(id)).toMatchObject({ metadataReady: false, hasCover: false })
  })

  it('takes along what could not be saved in the folder: one that is full is a reason to stop', async () => {
    const store = await library(cloud)
    const { id } = book(store, 'Book 1')
    rmSync(join(cloud, 'data', `${id}.json`))
    mkdirSync(join(cloud, 'data', `${id}.json`))
    store.saveBookData(id, { annotations: [highlight('unsaved')] })
    store.saveAll()
    expect(store.getHealth().saveFailure).toBeDefined()
    rmSync(join(cloud, 'data', `${id}.json`), { recursive: true })
    await off(store)
    expect(marks(local, id)).toEqual(['unsaved'])
  })

  it('stopped, or failing, it changes nothing', async () => {
    const store = await library(cloud)
    await library(local, 'Before')
    await expect(off(store, { stopped: true })).rejects.toMatchObject({ name: 'AbortError' })
    const settling = (): void => {
      throw new Error('a window would not close')
    }
    await expect(off(store, { settling })).rejects.toThrow('a window')
    expect(titles(local)).toEqual(['Before 0', 'Before 1', 'Before 2'])
    expect(readdirSync(dir).filter((name) => name.startsWith('library.'))).toEqual([])
  })

  it('the library of this PC goes back to its place when the new one can not take it', async () => {
    const store = await library(cloud)
    await library(local, 'Before')
    // (another program has a file of it open: Windows moves no folder with one)
    let held = 0
    const saveInto = store.saveInto.bind(store)
    store.saveInto = (...args) => {
      saveInto(...args)
      const [root] = args
      held = openSync(join(root, 'library.json'), 'r')
    }
    try {
      await expect(off(store)).rejects.toThrow()
    } finally {
      closeSync(held)
    }
    expect(titles(local)).toEqual(['Before 0', 'Before 1', 'Before 2'])
    expect(asides()).toEqual([])
  })

  it('ended before it was whole, what was copied goes at the next start', async () => {
    await library(local, 'Before')
    mkdirSync(join(`${local}.incoming`, 'books'), { recursive: true })
    writeFileSync(join(`${local}.incoming`, 'books', 'a.epub'), 'a')
    await finishBringingHome(local)
    expect(existsSync(`${local}.incoming`)).toBe(false)
    expect(titles(local)).toHaveLength(3)
  })

  it('ended as the libraries change places, the whole one takes the place left empty', async () => {
    const store = await library(cloud)
    await off(store)
    renameSync(local, `${local}.incoming`)
    await finishBringingHome(local)
    expect(titles(local)).toEqual(['Book 0', 'Book 1', 'Book 2'])
    expect(existsSync(`${local}.incoming`)).toBe(false)
  })
})
