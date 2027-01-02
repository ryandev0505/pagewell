import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mergeBookData } from '../src/main/book-data-merge'
import { LibraryStore } from '../src/main/library-store'
import { laterNotNames, notNamesFrom, withNotNames, wordsNotNames } from '../src/shared/not-names'
import type { BookData } from '../src/shared/types'
import { workSince } from './work'

// What the reader says of the names found in a book (長老 is none) is saved with the book, and
// shared by the PCs that share the library.

describe('the names a book’s data says are none', () => {
  it('are those of the right shape, whatever else the file holds', () => {
    expect(notNamesFrom({ 長老: { at: 5 }, 大家: { at: 6, out: true } })).toEqual({ 長老: { at: 5 }, 大家: { at: 6, out: true } })
    for (const odd of [undefined, null, 7, '長老', [], ['長老'], {}, { 長老: null }, { 長老: 5 }, { 長老: {} }, { 長老: { at: '5' } }, { 長老: { at: 0 } }, { 長老: { at: -1 } }, { 長老: { at: 1e300 } }, { '': { at: 5 } }, { ' ': { at: 5 } }, { ['長'.repeat(41)]: { at: 5 } }]) {
      expect(notNamesFrom(odd), JSON.stringify(odd)).toBeUndefined()
    }
    expect(notNamesFrom({ 長老: { at: 5, out: 'yes', more: 1 }, 大家: false })).toEqual({ 長老: { at: 5 } })
  })

  it('never change what an object is', () => {
    const crafted = JSON.parse('{"__proto__":{"at":5},"constructor":{"at":5},"toString":{"at":5},"長老":{"at":5}}')
    const names = notNamesFrom(crafted)!
    expect(Object.keys(names)).toEqual(['長老'])
    expect(Object.getPrototypeOf(names)).toBe(Object.prototype)
    expect(Object.keys(laterNotNames({ 大家: { at: 1 } }, crafted)!)).toEqual(['大家', '長老'])
    expect(({} as Record<string, unknown>).at).toBeUndefined()
  })

  it('are 500 at most, the last ones said, the same whichever PC has them', () => {
    const many = (from: number): Record<string, { at: number }> => Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`名${from + i}`, { at: 1 + Math.floor((from + i) / 7) }]))
    const [one, two] = [laterNotNames(many(0), many(400))!, laterNotNames(many(400), many(0))!]
    expect(Object.keys(one)).toHaveLength(500)
    expect(Object.keys(one).sort()).toEqual(Object.keys(two).sort())
    expect(one['名799']).toBeDefined()
    expect(one['名0']).toBeUndefined()
    // (a file made to hold very many is read as fast as it is parsed)
    const started = process.cpuUsage()
    notNamesFrom(Object.fromEntries(Array.from({ length: 200_000 }, (_, i) => [`名${i}`, { at: i + 1 }])))
    expect(workSince(started)).toBeLessThan(1500)
  })

  it('of two PCs are, for each, what was said last', () => {
    const here = { 長老: { at: 5 }, 大家: { at: 9, out: true as const }, 三人: { at: 1 } }
    const there = { 長老: { at: 7, out: true as const }, 大家: { at: 8 }, 起身: { at: 2 } }
    const both = { 長老: { at: 7, out: true }, 大家: { at: 9, out: true }, 三人: { at: 1 }, 起身: { at: 2 } }
    expect(laterNotNames(here, there)).toEqual(both)
    expect(laterNotNames(there, here)).toEqual(both)
    // said at one moment on each, it is said
    for (const [a, b] of [[{ 長老: { at: 5 } }, { 長老: { at: 5, out: true } }], [{ 長老: { at: 5, out: true } }, { 長老: { at: 5 } }]]) expect(laterNotNames(a, b)).toEqual({ 長老: { at: 5 } })
    expect(laterNotNames(undefined, undefined)).toBeUndefined()
  })

  it('said now are later than what a PC whose clock is ahead said', () => {
    const ahead = Date.now() + 3_600_000
    const now = withNotNames({ 長老: { at: ahead }, 大家: { at: 3 } }, { 長老: { at: 1, out: true } })!
    expect(now).toEqual({ 長老: { at: ahead + 1, out: true }, 大家: { at: 3 } })
    expect(wordsNotNames(now)).toEqual(['大家'])
    expect(wordsNotNames({ a: { at: 1 }, b: { at: 3 }, c: { at: 2, out: true } })).toEqual(['b', 'a'])
    expect(wordsNotNames(undefined)).toEqual([])
  })

  it('are merged with the rest of a book’s data, and a book without any gains nothing', () => {
    const data = (notNames?: BookData['notNames']): BookData => ({ annotations: [], bookmarks: [], ...(notNames && { notNames }) })
    for (const newer of [true, false]) {
      expect(mergeBookData(data({ 長老: { at: 5 } }), data({ 大家: { at: 6 } }), newer, newer).notNames).toEqual({ 長老: { at: 5 }, 大家: { at: 6 } })
      expect(mergeBookData(data({ 長老: { at: 5 } }), data({ 長老: { at: 6, out: true } }), newer, true).notNames).toEqual({ 長老: { at: 6, out: true } })
      expect(mergeBookData(data(), data({ 大家: { at: 6 } }), newer, true).notNames).toEqual({ 大家: { at: 6 } })
      expect('notNames' in mergeBookData(data(), data(), newer, true)).toBe(false)
    }
  })
})

describe('in a library two PCs share', () => {
  let folder: string
  let here: LibraryStore
  let id: string
  const names = (store: LibraryStore): string[] => wordsNotNames(store.getBookData(id).notNames).sort()
  const say = (store: LibraryStore, name: string, out?: true): void => void store.saveBookData(id, { notNames: { [name]: { at: Date.now(), ...(out && { out }) } } })
  const dataFile = (): string => join(folder, 'data', `${id}.json`)

  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'pagewell-names-'))
    writeFileSync(join(folder, 'Book.epub'), 'bytes')
    here = new LibraryStore(folder, 'en')
    id = (await here.importFiles([join(folder, 'Book.epub')])).added[0].id
    here.saveBookData(id, { location: 'here', progress: 0.1 })
    here.flushAll()
    here.watchExternalChanges(() => undefined)
  })
  afterEach(() => {
    vi.useRealTimers()
    here.stopWatching()
    rmSync(folder, { recursive: true, force: true })
  })

  it('what is said is saved, with what was said before, and is taken back', () => {
    say(here, '長老')
    say(here, '大家')
    here.saveBookData(id, { location: 'further', progress: 0.2 })
    say(here, '長老', true)
    here.flushAll()
    for (const store of [here, new LibraryStore(folder, 'en')]) expect(names(store)).toEqual(['大家'])
    // (a window sends what it may: it can't take the others away)
    here.saveBookData(id, { notNames: 'nothing' as never })
    here.saveBookData(id, { notNames: undefined })
    expect(names(here)).toEqual(['大家'])
  })

  it('a file with anything else in their place gives a window those of the right shape, and none where there are none', () => {
    const was = JSON.parse(readFileSync(dataFile(), 'utf8'))
    const read = (notNames: unknown): unknown => {
      writeFileSync(dataFile(), JSON.stringify({ ...was, notNames }))
      return new LibraryStore(folder, 'en').getBookData(id).notNames
    }
    expect(read({ 長老: { at: 5, out: 'yes' }, 大家: 7, [' ']: { at: 5 } })).toEqual({ 長老: { at: 5 } })
    for (const odd of ['長老', 7, null, ['長老'], { 長老: 1 }]) expect(read(odd)).toBeUndefined()
  })

  it('what each says as the other’s save waits is kept of both', () => {
    const there = new LibraryStore(folder, 'en')
    there.getBookData(id)
    say(here, '長老')
    say(there, '大家')
    there.flushAll()
    here.flushAll()
    for (const store of [here, new LibraryStore(folder, 'en')]) expect(names(store)).toEqual(['大家', '長老'])
  })

  it('what was said here is not lost to an older version that saves the book without it', () => {
    say(here, '長老')
    here.flushAll()
    // (1.11.0 had read the book before that, and a page was turned there)
    const { notNames: _, ...older } = JSON.parse(readFileSync(dataFile(), 'utf8'))
    writeFileSync(dataFile(), JSON.stringify({ ...older, location: 'there', progress: 0.4, placeAt: Date.now() + 5 }))
    expect(here.reloadBookData(id)).toBe(true)
    expect(here.getBookData(id).location).toBe('there')
    expect(names(here)).toEqual(['長老'])
    here.flushAll()
    const saved = JSON.parse(readFileSync(dataFile(), 'utf8'))
    expect(Object.keys(saved.notNames)).toEqual(['長老'])
    expect(saved.location).toBe('there')
    // and a file that has them already is not written again for it
    const text = JSON.stringify({ ...saved, location: 'further' })
    writeFileSync(dataFile(), text)
    expect(here.reloadBookData(id)).toBe(true)
    here.flushAll()
    expect(readFileSync(dataFile(), 'utf8')).toBe(text)
  })
})
