import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LibraryStore } from '../src/main/library-store'
import { movedBefore } from '../src/shared/collection-order'
import type { Collection } from '../src/shared/types'

// Collections stood in the order they were made, for good.

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-order-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const names = (store: LibraryStore): string => store.getState().collections.map((c) => c.name).join('')
const idOf = (store: LibraryStore, name: string): string => store.getState().collections.find((c) => c.name === name)!.id
/** Moves a collection before another, by their names. */
const move = (store: LibraryStore, name: string, before: string | null): void => store.moveCollection(idOf(store, name), before && idOf(store, before))
function library(folder: string, shelves = 'ABCD'): LibraryStore {
  const store = new LibraryStore(join(dir, folder), 'en')
  for (const name of shelves) store.createCollection(name)
  store.flushLibrary()
  return store
}
const reopened = (folder: string): LibraryStore => new LibraryStore(join(dir, folder), 'en')
const fileOf = (folder: string): string => join(dir, folder, 'library.json')

describe('a collection that is moved', () => {
  it('stands before another, or last; where it is already, nothing changes', () => {
    const list = ['A', 'B', 'C'].map((id) => ({ id })) as Collection[]
    const moved = (id: string, before: string | null): string => movedBefore(list, id, before).map((c) => c.id).join('')
    expect([moved('C', 'A'), moved('A', 'C'), moved('A', null), moved('B', 'A')]).toEqual(['CAB', 'BAC', 'BCA', 'BAC'])
    for (const [id, before] of [['A', 'B'], ['C', null], ['A', 'A'], ['X', 'A'], ['A', 'X']] as const) expect(movedBefore(list, id, before)).toBe(list)
  })

  it('stays there when the library is opened again, and a new one comes last', () => {
    const store = library('pc')
    move(store, 'D', 'B')
    store.createCollection('E')
    store.flushLibrary()
    expect(names(reopened('pc'))).toBe('ADBCE')
  })
})

describe('the order in a library other PCs share', () => {
  it('is kept by 1.10 and 1.11, which save the list as it is, and comes back over one they had from before', () => {
    const store = library('pc')
    const before = readFileSync(fileOf('pc'), 'utf8')
    move(store, 'D', 'A')
    store.flushLibrary()
    // (they keep what they don't know of a collection, and add their own last)
    const saved = JSON.parse(readFileSync(fileOf('pc'), 'utf8'))
    saved.collections.push({ id: 'new', name: 'N', bookIds: [], createdAt: 5 })
    writeFileSync(fileOf('pc'), JSON.stringify(saved))
    expect(store.reloadLibrary()).toBe(true)
    expect(names(store)).toBe('DABCN')
    // one that had a change of its own waiting has written the list over as it stood before
    writeFileSync(fileOf('pc'), before)
    expect(store.reloadLibrary()).toBe(true)
    expect(names(store)).toBe('DABC')
  })

  it('is what another PC moved later, also when it is taken over what was moved here', () => {
    const store = library('pc')
    move(store, 'D', 'A')
    store.flushLibrary()
    const other = reopened('pc')
    move(other, 'D', 'C')
    other.flushLibrary()
    store.reloadLibrary()
    expect(names(store)).toBe('ABDC')
  })

  it('of several moved there is theirs, whatever was not moved between them', () => {
    const there = library('there', 'ABCDEF')
    mkdirSync(join(dir, 'here'))
    writeFileSync(fileOf('here'), readFileSync(fileOf('there')))
    for (const [name, before] of [['F', 'A'], ['E', 'F'], ['B', null], ['C', 'B']] as const) move(there, name, before)
    there.flushLibrary()
    expect(names(there)).toBe('EFADCB')
    const here = reopened('here')
    here.createCollection('N')
    here.mergeFrom(join(dir, 'there'), { takeSettings: false })
    expect(names(here).replace('N', '')).toBe('EFADCB')
  })

  it('of a library that joins it goes with its own collections: they stay together, in their order', () => {
    const folder = library('folder', 'XY')
    const local = library('local', 'ABC')
    move(local, 'C', 'A')
    local.flushLibrary()
    folder.mergeFrom(join(dir, 'local'), { takeSettings: false })
    expect(names(folder)).toBe('XYCAB')
  })

  it('is the one of a backup that is restored, over what was moved since', () => {
    const store = library('pc')
    move(store, 'D', 'A')
    store.flushLibrary()
    mkdirSync(join(dir, 'backup'))
    writeFileSync(fileOf('backup'), readFileSync(fileOf('pc')))
    move(store, 'D', null)
    move(store, 'A', null)
    store.flushLibrary()
    const restored = reopened('backup')
    restored.restoredOver(store)
    restored.mergeFrom(join(dir, 'pc'), { takeSettings: false })
    expect(names(restored)).toBe('DABC')
  })
})
