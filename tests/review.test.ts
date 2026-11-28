import { describe, expect, it } from 'vitest'
import { periodDays, readingReview } from '../src/shared/review'
import type { BookRecord, ReadingStats } from '../src/shared/types'

const book = (id: string, title: string, finishedAt?: number): BookRecord =>
  ({
    id,
    title,
    author: 'An Author',
    hasCover: false,
    coverVersion: 0,
    finished: !!finishedAt,
    finishedAt
  }) as BookRecord

const stats: ReadingStats = {
  days: {
    '2026-01-30': 600,
    '2026-01-31': 1200,
    '2026-02-01': 300,
    '2026-02-03': 60,
    '2025-12-31': 999
  },
  books: {
    a: { '2026-01-30': 600, '2026-01-31': 1000 },
    b: { '2026-01-31': 200, '2026-02-01': 300 },
    gone: { '2026-01-30': 5000 }
  },
  hours: {
    '2026-01': Object.assign(new Array(24).fill(0), { 21: 1500, 7: 300 }),
    '2026-02': Object.assign(new Array(24).fill(0), { 7: 360 }),
    '2025-12': Object.assign(new Array(24).fill(0), { 3: 999 })
  }
}
const books = [book('a', 'Alpha', new Date(2026, 0, 31).getTime()), book('b', 'Beta', new Date(2026, 1, 1).getTime()), book('c', 'Gamma')]

describe('reading reviews', () => {
  it('sum a year: time, days, the longest run, books finished, the top book and hour', () => {
    const r = readingReview(stats, books, { year: 2026 })
    expect(r.seconds).toBe(2160)
    expect(r.daysRead).toBe(4)
    expect(r.longestRun).toBe(3) // Jan 30, Jan 31, Feb 1
    expect(r.finished.map((b) => b.title)).toEqual(['Alpha', 'Beta'])
    expect(r.topBook).toMatchObject({ id: 'a', seconds: 1600 }) // a removed book doesn't count
    expect(r.peakHour).toBe(21)
    expect(r.days['2025-12-31']).toBeUndefined()
  })

  it('sum a month', () => {
    const r = readingReview(stats, books, { year: 2026, month: 2 })
    expect(r.seconds).toBe(360)
    expect(r.daysRead).toBe(2)
    expect(r.longestRun).toBe(1)
    expect(r.finished.map((b) => b.title)).toEqual(['Beta'])
    expect(r.topBook).toMatchObject({ id: 'b', seconds: 300 })
    expect(r.peakHour).toBe(7)
  })

  it('come to nothing where nothing was read', () => {
    const r = readingReview({ days: {} }, [], { year: 2024 })
    expect(r).toMatchObject({ seconds: 0, daysRead: 0, longestRun: 0, finished: [], topBook: undefined, peakHour: undefined })
  })

  it('list every day of a period', () => {
    expect(periodDays({ year: 2024 })).toHaveLength(366)
    expect(periodDays({ year: 2026, month: 2 })).toHaveLength(28)
    expect(periodDays({ year: 2026, month: 2 })[0]).toBe('2026-02-01')
  })
})
