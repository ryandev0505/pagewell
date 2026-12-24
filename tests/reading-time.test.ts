import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LibraryStore, parseStats } from '../src/main/library-store'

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

describe('reading time per book and per hour', () => {
  it('adds the time to the day, the hour of the day and the book', async () => {
    const store = new LibraryStore(pcA)
    const { added } = await store.importFiles([file('One.epub', 'one')])
    const id = added[0].id
    store.addReadingTime(60, new Date(2026, 10, 28, 21, 15), id)
    store.addReadingTime(30, new Date(2026, 10, 28, 21, 40), id)
    store.addReadingTime(15, new Date(2026, 10, 28, 7, 5))
    const { stats } = store.getState()
    expect(stats.days['2026-11-28']).toBe(105)
    expect(stats.books?.[id]).toEqual({ '2026-11-28': 90 })
    expect(stats.hours?.['2026-11']?.[21]).toBe(90)
    expect(stats.hours?.['2026-11']?.[7]).toBe(15)
    // a book that isn't in the library counts for the day only
    store.addReadingTime(10, new Date(2026, 10, 28, 8), 'not-a-book')
    expect(store.getState().stats.books?.['not-a-book']).toBeUndefined()
    expect(store.getState().stats.days['2026-11-28']).toBe(115)
  })

  it('drops a removed book’s time and keeps the daily totals', async () => {
    const store = new LibraryStore(pcA)
    const { added } = await store.importFiles([file('One.epub', 'one')])
    store.addReadingTime(60, new Date(2026, 10, 28, 9), added[0].id)
    await store.removeBooks([added[0].id])
    expect(store.getState().stats.books?.[added[0].id]).toBeUndefined()
    expect(store.getState().stats.days['2026-11-28']).toBe(60)
  })

  it('keeps the larger time per book and hour when another PC wrote the file', async () => {
    const pc1 = new LibraryStore(pcA)
    const { added } = await pc1.importFiles([file('One.epub', 'one')])
    const id = added[0].id
    pc1.addReadingTime(500, new Date(2026, 10, 3, 20), id)
    pc1.flushLibrary()
    const path = join(pcA, 'library.json')
    const json = JSON.parse(readFileSync(path, 'utf8'))
    json.stats.books[id]['2026-11-03'] = 200
    json.stats.books[id]['2026-11-04'] = 60
    json.stats.hours['2026-11'][20] = 100
    json.stats.hours['2026-11'][6] = 60
    writeFileSync(path, JSON.stringify(json))
    expect(pc1.reloadLibrary()).toBe(true)
    const { stats } = pc1.getState()
    expect(stats.books?.[id]).toEqual({ '2026-11-03': 500, '2026-11-04': 60 })
    expect(stats.hours?.['2026-11']?.[20]).toBe(500)
    expect(stats.hours?.['2026-11']?.[6]).toBe(60)
  })

  it('maps the other library’s book ids when merging into a sync folder', async () => {
    const local = new LibraryStore(pcA)
    const { added } = await local.importFiles([file('One.epub', 'same file')])
    local.addReadingTime(120, new Date(2026, 10, 1, 22), added[0].id)
    local.flushAll()
    // the cloud folder already has the same file under another id
    const cloud = new LibraryStore(pcB)
    const { added: there } = await cloud.importFiles([file('One copy.epub', 'same file')])
    cloud.mergeFrom(pcA, { takeSettings: false })
    const { stats } = cloud.getState()
    expect(stats.books?.[there[0].id]).toEqual({ '2026-11-01': 120 })
    expect(stats.books?.[added[0].id]).toBeUndefined()
  })

  it('reads statistics from before 1.3, and drops malformed entries', () => {
    expect(parseStats({ days: { '2026-01-01': 30 } })).toEqual({ days: { '2026-01-01': 30 }, books: {}, hours: {} })
    expect(
      parseStats({
        days: { '2026-01-01': 'x', '2026-01-02': -5, '2026-01-03': 40 },
        books: { a: { '2026-01-03': 40, bad: null }, b: 'nope' },
        hours: { '2026-01': [1, 2], '2026-02': new Array(24).fill(1) }
      })
    ).toEqual({ days: { '2026-01-03': 40 }, books: { a: { '2026-01-03': 40 } }, hours: { '2026-02': new Array(24).fill(1) } })
    expect(parseStats(null)).toEqual({ days: {}, books: {}, hours: {} })
  })
})

describe('a library.json made to do harm, in a shared folder or a backup', () => {
  it('a book named as a part of every object adds nothing to them', async () => {
    const book = (id: string): object => ({ id, title: id, fileName: '', source: 'librivox:1', format: 'audio', hash: 'h', order: 0 })
    const library = (id: string, stats: object): string => JSON.stringify({ version: 1, books: [book(id)], collections: [], settings: {}, stats })
    const names = ['__proto__', 'constructor', 'toString']
    for (const name of names) {
      writeFileSync(join(pcA, 'library.json'), library(name, { days: {} }))
      writeFileSync(join(pcB, 'library.json'), library('theirs', { days: {}, books: { theirs: { '2026-12-25': 600, polluted: 7 } } }))
      const store = new LibraryStore(pcA)
      store.mergeFrom(pcB, { takeSettings: false })
      store.addReadingTime(60, new Date(2026, 11, 25), name)
      expect(({} as Record<string, unknown>)['2026-12-25'], name).toBeUndefined()
      expect(({} as Record<string, unknown>).polluted, name).toBeUndefined()
      expect(Object.keys(Object), name).toEqual([])
      expect(Object.keys(Object.prototype.toString), name).toEqual([])
      // (the other PC's book is one of its own)
      expect(store.getState().books.map((b) => b.id)).toEqual(['theirs'])
    }
    for (const at of [Object.prototype, Object, Object.prototype.toString] as unknown as Record<string, unknown>[]) for (const key of ['2026-12-25', 'polluted']) delete at[key]
  })

  it('days and months that are none are dropped', () => {
    const stats = parseStats(JSON.parse('{"days":{"2026-12-25":60,"__proto__":5,"today":5},"books":{"a":{"2026-12-25":60,"x":1},"no id/":{"2026-12-25":1}},"hours":{"2026-12":[' + '1,'.repeat(23) + '1],"always":[' + '1,'.repeat(23) + '1]}}'))
    expect(stats.days).toEqual({ '2026-12-25': 60 })
    expect(stats.books).toEqual({ a: { '2026-12-25': 60 } })
    expect(Object.keys(stats.hours!)).toEqual(['2026-12'])
  })
})
