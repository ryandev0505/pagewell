import type { BookRecord, ReadingStats } from '@shared/types'

/** Local calendar day, YYYY-MM-DD (same format the main process stores). */
export function dayKey(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${m}-${d}`
}

export function minutesRead(stats: ReadingStats, date: Date): number {
  return Math.floor((stats.days[dayKey(date)] ?? 0) / 60)
}

/**
 * Reading streaks: consecutive days on which the daily goal was met.
 * The current streak still counts if today's goal isn't met yet but
 * yesterday's was (the day isn't over).
 */
export function streaks(stats: ReadingStats, dailyMinutes: number, today: Date): { current: number; longest: number } {
  const goal = Math.max(1, dailyMinutes) * 60
  const met = new Set(Object.entries(stats.days).filter(([, s]) => s >= goal).map(([k]) => k))
  const shift = (d: Date, days: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)

  let current = 0
  let cursor = met.has(dayKey(today)) ? today : shift(today, -1)
  while (met.has(dayKey(cursor))) {
    current++
    cursor = shift(cursor, -1)
  }

  let longest = 0
  for (const key of met) {
    const [y, m, d] = key.split('-').map(Number)
    const day = new Date(y, m - 1, d)
    if (met.has(dayKey(shift(day, -1)))) continue // not the start of a run
    let run = 0
    let c = day
    while (met.has(dayKey(c))) {
      run++
      c = shift(c, 1)
    }
    longest = Math.max(longest, run)
  }
  return { current, longest: Math.max(longest, current) }
}

export function booksFinishedInYear(books: BookRecord[], year: number): BookRecord[] {
  return books
    .filter((b) => b.finished && b.finishedAt && new Date(b.finishedAt).getFullYear() === year)
    .sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0))
}
