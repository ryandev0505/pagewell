import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LibraryStore } from '../src/main/library-store'
import { type MarkAnchor, markAnchors } from '../src/shared/anchors'
import { IPC } from '../src/shared/types'
import type { Annotation, Bookmark, FolioApi } from '../src/shared/types'

// Where the words of highlights are, told by the window that looked for them (C1): a mark at a
// time, onto the marks the library has by then. Two PCs at it at once: marks-sync.test.ts.

const bridge = vi.hoisted(() => ({ api: null as unknown, invoke: vi.fn() }))
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: (_name: string, api: unknown) => (bridge.api = api) },
  ipcRenderer: { invoke: bridge.invoke, on: vi.fn(), removeListener: vi.fn(), send: vi.fn(), sendSync: vi.fn() },
  webUtils: { getPathForFile: () => '' }
}))

const quote = { exact: 'Alice', prefix: '', suffix: ' was' }
const anchor = (id: string, set: MarkAnchor['set'], was = 'here'): MarkAnchor => ({ id, was, set })

it('is sent to the main process by itself', async () => {
  await import('../src/preload/index')
  const anchors = { annotations: [anchor('h', { quote, anchoredIn: 'f/4' })], bookmarks: [] }
  void (bridge.api as FolioApi).saveAnchors('book', anchors)
  expect(bridge.invoke).toHaveBeenLastCalledWith(IPC.saveAnchors, 'book', anchors)
})

it('is taken only as what it is: nothing else of a mark, nor anything of a wrong kind', () => {
  const whole = anchor('h', { cfi: 'there', quote, anchoredIn: 'f/4', lostIn: null, earlierCfi: 'here', chapter: 'I', progress: 0.5 })
  const lost = anchor('l', { lostIn: 'f/4' })
  expect(markAnchors({ annotations: [whole, lost], bookmarks: [lost] })).toEqual({ annotations: [whole, lost], bookmarks: [lost] })
  const wrong: unknown[] = [
    null,
    'h',
    { ...whole, id: 5 },
    { ...whole, was: undefined },
    { ...whole, set: null },
    ...[{ color: 'blue' }, { note: 'mine' }, { updatedAt: 9 }, { id: 'other' }, { toString: 'x' }].map((set) => anchor('h', { anchoredIn: 'f/4', ...set } as never)),
    ...[{ cfi: 5 }, { cfi: undefined }, { quote: 'Alice' }, { quote: { exact: 'Alice' } }, { anchoredIn: null }, { lostIn: 1 }, { progress: '0.5' }, { progress: NaN }].map((set) => anchor('h', set as never))
  ]
  expect(markAnchors({ annotations: [...wrong, lost], bookmarks: wrong })).toEqual({ annotations: [lost], bookmarks: [] })
  for (const none of [undefined, null, 'x', [], { annotations: { 0: whole } }]) expect(markAnchors(none)).toEqual({ annotations: [], bookmarks: [] })
})

describe('in the library', () => {
  let dir: string
  let store: LibraryStore
  let id: string
  const mark = (name: string, more: Partial<Annotation> = {}): Annotation => ({ id: name, color: 'yellow', cfi: 'here', text: 'Alice', createdAt: 1, updatedAt: 1, ...more })
  const page = (name: string, more: Partial<Bookmark> = {}): Bookmark => ({ id: name, cfi: 'here', createdAt: 1, ...more })
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'pagewell-anchors-'))
    writeFileSync(join(dir, 'Alice.epub'), 'alice')
    store = new LibraryStore(join(dir, 'library'), 'en')
    id = (await store.importFiles([join(dir, 'Alice.epub')])).added[0].id
  })
  afterEach(async () => {
    await store.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('is put onto its mark, where that still is; every other mark, and all the reader made, stays', () => {
    const annotations = [mark('same', { note: 'mine', updatedAt: 7 }), mark('moved'), mark('found', { lostIn: 'f/4' }), mark('elsewhere', { cfi: 'there' }), mark('unknown to the window')]
    store.saveBookData(id, { annotations, bookmarks: [page('page'), page('same')], location: 'x' })
    const moved = { cfi: 'there', quote, anchoredIn: 'f/4', earlierCfi: 'here', chapter: 'II', progress: 0.5 }
    const set = { quote, anchoredIn: 'f/4', lostIn: null }
    const data = store.saveAnchors(id, {
      annotations: [anchor('same', set), anchor('moved', { ...moved, lostIn: null }), anchor('found', set), anchor('elsewhere', moved), anchor('removed meanwhile', set)],
      bookmarks: [anchor('page', { lostIn: 'f/4' })]
    })
    expect(data).toEqual({
      location: 'x',
      placeAt: expect.any(Number),
      annotations: [mark('same', { note: 'mine', updatedAt: 7, quote, anchoredIn: 'f/4' }), mark('moved', moved), mark('found', { quote, anchoredIn: 'f/4' }), annotations[3], annotations[4]],
      bookmarks: [page('page', { lostIn: 'f/4' }), page('same')]
    })
    store.flushBookData(id)
    expect(new LibraryStore(join(dir, 'library'), 'en').getBookData(id)).toEqual(data)
  })

  it('is put to the place the book was left at too, and where reading aloud was; it was gone to when it was', () => {
    store.saveBookData(id, { location: 'first page', progress: 0 })
    store.saveBookData(id, { location: 'left here', readAloud: 'read here', progress: 0.4 })
    const { placeAt } = store.getBookData(id)
    expect(placeAt).toBeGreaterThan(0)
    const none = { annotations: [], bookmarks: [] }
    const places = [{ was: 'left here', cfi: 'left there' }, { was: 'read here', cfi: 'read there' }]
    expect(store.saveAnchors(id, markAnchors({ ...none, places }))).toMatchObject({ location: 'left there', readAloud: 'read there', progress: 0.4, placeAt })
    // the reader has gone on meanwhile, or there is nothing to put: as it was
    expect(store.saveAnchors(id, { ...none, places })).toBeUndefined()
    expect(markAnchors({ ...none, places: [{ was: 1, cfi: 'x' }, { was: 'left there' }, null] })).toEqual(none)
  })

  it('changes nothing, and writes nothing, when it is nothing new', () => {
    store.saveBookData(id, { annotations: [mark('h', { quote, anchoredIn: 'f/4' })] })
    store.flushBookData(id)
    const was = store.getBookData(id)
    expect(store.saveAnchors(id, { annotations: [anchor('h', { quote, anchoredIn: 'f/4', lostIn: null }), anchor('gone', { lostIn: 'f/4' })], bookmarks: [] })).toBeUndefined()
    expect(store.saveAnchors('no such book', { annotations: [anchor('h', { lostIn: 'f/4' })], bookmarks: [] })).toBeUndefined()
    expect(store.getBookData(id)).toBe(was)
  })
})
