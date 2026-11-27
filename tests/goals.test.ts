import { describe, expect, it } from 'vitest'
import type { BookRecord } from '../src/shared/types'
import { booksFinishedInYear, dayKey, minutesRead, streaks } from '../src/renderer/src/lib/goals'
import { migrateReaderSettings } from '../src/main/library-store'
import { finishedTimeline } from '../src/renderer/src/library/filter'

const day = (y: number, m: number, d: number): Date => new Date(y, m - 1, d, 15)

describe('reading goals', () => {
  it('formats local day keys and minutes', () => {
    expect(dayKey(day(2026, 3, 7))).toBe('2026-03-07')
    expect(minutesRead({ days: { '2026-03-07': 299 } }, day(2026, 3, 7))).toBe(4)
  })

  it('computes current and longest streaks', () => {
    const stats = {
      days: {
        '2026-11-01': 600,
        '2026-11-02': 600,
        '2026-11-03': 600,
        '2026-11-10': 400,
        '2026-11-12': 300,
        '2026-11-13': 300,
        '2026-11-14': 300
      }
    }
    // goal 5 min: today (15th) not met yet, but the 12th-14th run still counts
    expect(streaks(stats, 5, day(2026, 11, 15))).toEqual({ current: 3, longest: 3 })
    // goal 6 min: only Nov 1-3 and Nov 10 qualify
    expect(streaks(stats, 6, day(2026, 11, 15))).toEqual({ current: 0, longest: 3 })
    expect(streaks({ days: {} }, 5, day(2026, 11, 15))).toEqual({ current: 0, longest: 0 })
  })

  it('lists books finished in a year', () => {
    const mk = (id: string, finishedAt?: number): BookRecord =>
      ({ id, title: id, finished: !!finishedAt, finishedAt, addedAt: 0 }) as BookRecord
    const books = [mk('a', day(2026, 2, 1).getTime()), mk('b', day(2025, 12, 31).getTime()), mk('c')]
    expect(booksFinishedInYear(books, 2026).map((b) => b.id)).toEqual(['a'])
    expect(finishedTimeline(books.filter((b) => b.finished)).map((g) => g.year)).toEqual([2026, 2025])
  })
})

describe('settings migration', () => {
  it('maps the v1 white/sepia/gray/night themes', () => {
    expect(migrateReaderSettings({ theme: 'sepia', scrolled: true } as never)).toMatchObject({ theme: 'warm', background: 'light', scrollMode: 'vertical' })
    expect(migrateReaderSettings({ theme: 'night' } as never)).toMatchObject({ theme: 'standard', background: 'dark' })
    expect(migrateReaderSettings({ theme: 'white', autoNight: true } as never)).toMatchObject({ theme: 'standard', background: 'auto', scrollMode: 'paged' })
    const migrated = migrateReaderSettings({ theme: 'gray', pageLayout: 'single', lineHeight: 1.4 } as never) as unknown as Record<string, unknown>
    expect(migrated).toMatchObject({ theme: 'soft', background: 'dark' })
    expect(migrated.pageLayout).toBeUndefined()
    expect(migrateReaderSettings(undefined)).toMatchObject({ theme: 'standard', background: 'light', fontSize: 100, customizations: {} })
  })

  it('renames the six themes of the earlier version and keeps their options', () => {
    const migrated = migrateReaderSettings({
      theme: 'calm',
      background: 'auto',
      customizations: { calm: { fontFamily: 'charter', lineSpacing: 1.6 }, quiet: { bold: true } }
    } as never)
    expect(migrated).toMatchObject({
      theme: 'warm',
      background: 'auto',
      customizations: { warm: { fontFamily: 'charter', lineSpacing: 1.6 }, soft: { bold: true } }
    })
    expect(migrateReaderSettings({ theme: 'original', background: 'dark' } as never)).toMatchObject({ theme: 'standard', background: 'dark' })
    expect(migrateReaderSettings({ theme: 'focus' } as never)).toMatchObject({ theme: 'airy', background: 'light' })
    expect(migrateReaderSettings({ theme: 'bold' } as never)).toMatchObject({ theme: 'strong' })
  })

  it('maps the colour-only themes with one text layout', () => {
    const migrated = migrateReaderSettings({ theme: 'sepia', followSystemDark: true, typography: { justify: true }, fontSize: 120 } as never) as unknown as Record<string, unknown>
    expect(migrated).toMatchObject({ theme: 'warm', background: 'auto', customizations: { warm: { justify: true } }, fontSize: 120 })
    expect(migrated.typography).toBeUndefined()
    expect(migrated.followSystemDark).toBeUndefined()
    expect(migrateReaderSettings({ theme: 'light', followSystemDark: false, typography: {} } as never)).toMatchObject({
      theme: 'standard',
      background: 'light',
      customizations: {}
    })
    expect(migrateReaderSettings({ theme: 'black', followSystemDark: false, typography: {} } as never)).toMatchObject({ theme: 'standard', background: 'dark' })
  })

  it('keeps settings that are already current', () => {
    const current = { theme: 'paper', background: 'auto', customizations: { paper: { justify: false } }, fontSize: 120, scrollMode: 'vertical' }
    expect(migrateReaderSettings(current as never)).toMatchObject(current)
  })
})
