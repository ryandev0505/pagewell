import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LibraryStore } from '../src/main/library-store'
import type { MarkAnchors } from '../src/shared/anchors'
import { wordsNotNames } from '../src/shared/not-names'
import type { Annotation, BookData, Bookmark } from '../src/shared/types'
import type { Placed, PlaceRequest, ReaderEngine } from '../src/renderer/src/reader/engine/types'

// Two PCs share a library, and this one has a book open while the other's changes of it come in.
// What this window finds out about its highlights (where their words are: C1) is saved at every
// opening, with no act of the reader's: it must never take away what the other PC made.

vi.hoisted(() => {
  const kept = new Map<string, string>()
  Object.assign(globalThis, {
    window: globalThis,
    matchMedia: () => ({ matches: false, addEventListener: () => undefined }),
    localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }
  })
})
const reader = await import('../src/renderer/src/reader/reader-store')
const { useReader } = reader

const quote = { exact: 'the words', prefix: 'before ', suffix: ' after' }
const cfi = (n: number): string => `epubcfi(/6/${2 * n + 2}!/4/2,/1:0,/1:9)`
const mark = (id: string, more: Partial<Annotation> = {}): Annotation => ({ id, color: 'yellow', cfi: cfi(1), text: 'the words', createdAt: 1, updatedAt: 1, ...more })
const page = (id: string, more: Partial<Bookmark> = {}): Bookmark => ({ id, cfi: cfi(1), excerpt: 'the words', createdAt: 1, ...more })

let root: string
let mine: LibraryStore
let theirs: LibraryStore
let id: string
/** what the window has sent, in order, until the main process has its turn */
let sent: (() => void)[]
const mainHasItsTurn = (): void => sent.splice(0).forEach((message) => message())

/** The cloud's client brings the other PC's file of the book, and this PC's watcher tells of it. */
function theirFileComes(): BookData | null {
  theirs.flushAll()
  cpSync(join(root, 'theirs', 'data', `${id}.json`), join(root, 'mine', 'data', `${id}.json`))
  return mine.reloadBookData(id) ? structuredClone(mine.getBookData(id)) : null
}
const ids = (data: BookData): string[] => [...data.annotations, ...data.bookmarks].map((x) => x.id)
const onDisk = (): BookData => JSON.parse(readFileSync(join(root, 'mine', 'data', `${id}.json`), 'utf8'))
const inWindow = (): BookData => useReader.getState().data

let answer: (item: PlaceRequest) => Placed
function open(data: BookData): void {
  useReader.setState({ bookId: id, book: structuredClone(mine.getBook(id)!), data, status: 'ready' })
  reader.setEngine({
    setAnnotations: () => undefined,
    placeMarks: async (items: PlaceRequest[], tell: (placed: Map<string, Placed>) => void) => tell(new Map(items.map((item) => [item.id, answer(item)])))
  } as unknown as ReaderEngine)
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'pagewell-marks-'))
  writeFileSync(join(root, 'Book.epub'), 'bytes')
  mine = new LibraryStore(join(root, 'mine'), 'en')
  id = (await mine.importFiles([join(root, 'Book.epub')])).added[0].id
  mine.saveBookData(id, { annotations: [mark('first'), mark('second')], bookmarks: [page('page')] })
  mine.flushAll()
  cpSync(join(root, 'mine'), join(root, 'theirs'), { recursive: true })
  theirs = new LibraryStore(join(root, 'theirs'), 'en')
  sent = []
  answer = () => ({ state: 'same', quote })
  Object.assign(globalThis, {
    folio: {
      saveBookData: async (book: string, patch: Partial<BookData>) => void sent.push(() => mine.saveBookData(book, structuredClone(patch))),
      saveAnchors: async (book: string, anchors: MarkAnchors) => void sent.push(() => mine.saveAnchors(book, structuredClone(anchors)))
    }
  })
})
afterEach(async () => {
  reader.setEngine(null)
  await Promise.all([mine.close(), theirs.close()])
  rmSync(root, { recursive: true, force: true })
})

describe('where highlights are, saved while the other PC’s list comes in', () => {
  it('keeps what the other PC made, changed and removed, in the file and in the window', async () => {
    open(structuredClone(mine.getBookData(id)))
    await reader.anchorMarks()
    // (this PC has its list before it has what the window sent the moment before)
    const { annotations } = theirs.getBookData(id)
    theirs.saveBookData(id, { annotations: [{ ...annotations[0], color: 'blue', note: 'theirs', updatedAt: 5 }, mark('new', { cfi: cfi(4) })], bookmarks: [page('new page', { cfi: cfi(5) })] })
    const told = theirFileComes()!
    expect(ids(told)).toEqual(['first', 'new', 'new page'])
    mainHasItsTurn()
    mine.flushAll()
    expect(ids(onDisk())).toEqual(['first', 'new', 'new page'])
    expect(onDisk().annotations[0]).toMatchObject({ color: 'blue', note: 'theirs', updatedAt: 5, quote })
    reader.takeMarks(told)
    expect(ids(inWindow())).toEqual(['first', 'new', 'new page'])
  })

  it('takes nothing away when the window has an older list: theirs came as the book was being opened', async () => {
    const old = structuredClone(mine.getBookData(id))
    theirs.saveBookData(id, { annotations: [...theirs.getBookData(id).annotations, mark('new', { cfi: cfi(4) })], bookmarks: [] })
    const told = theirFileComes()!
    open(old)
    await reader.anchorMarks()
    mainHasItsTurn()
    mine.flushAll()
    expect(onDisk().annotations.map((a) => [a.id, a.quote])).toEqual([['first', quote], ['second', quote], ['new', undefined]])
    expect(onDisk().bookmarks).toEqual([])
    // (and the window is told, before or after: its list is theirs then, with what it found)
    reader.takeMarks(told)
    await reader.anchorMarks()
    mainHasItsTurn()
    expect(mine.getBookData(id).annotations).toEqual(inWindow().annotations)
    expect(inWindow().annotations.every((a) => a.quote)).toBe(true)
  })

  it('keeps a word said here to be no name, and those said there', () => {
    open(structuredClone(mine.getBookData(id)))
    reader.sayNotName('長老')
    theirs.saveBookData(id, { notNames: { 大家: { at: Date.now() }, 三人: { at: Date.now() } } })
    reader.takeMarks(theirFileComes()!)
    const said = (data: BookData): string[] => wordsNotNames(data.notNames).sort()
    expect(said(inWindow())).toEqual(['三人', '大家', '長老'])
    reader.sayNotName('大家', true)
    mainHasItsTurn()
    mine.flushAll()
    expect(said(inWindow())).toEqual(['三人', '長老'])
    expect(said(onDisk())).toEqual(['三人', '長老'])
  })

  it('leaves a highlight the other PC has found elsewhere meanwhile where that found it', async () => {
    open(structuredClone(mine.getBookData(id)))
    answer = () => ({ state: 'moved', cfi: cfi(7), quote })
    await reader.anchorMarks()
    theirs.saveBookData(id, { annotations: [mark('first', { cfi: cfi(8) }), mark('second')] })
    theirFileComes()
    mainHasItsTurn()
    mine.flushAll()
    expect(onDisk().annotations.map((a) => a.cfi)).toEqual([cfi(8), cfi(7)])
  })
})
