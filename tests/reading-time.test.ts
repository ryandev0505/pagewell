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
