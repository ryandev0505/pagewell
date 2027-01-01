import type { ReadBook, ReadingStats } from './types'

/** A year, or a month of it (1–12). */
export interface ReviewPeriod {
  year: number
  month?: number
}

/** A book in a reading review: what a card needs to show it. */
export interface ReviewBook {
  id: string
  title: string
  author: string
  hasCover: boolean
  coverVersion: number
}

/** What a stretch of reading came to, from the statistics kept on this PC. */
export interface ReadingReview {
  period: ReviewPeriod
  /** seconds read in the period */
  seconds: number
  /** seconds per day read (YYYY-MM-DD), only days in the period */
  days: Record<string, number>
  /** days with any reading */
  daysRead: number
  /** the longest run of consecutive days with any reading */
  longestRun: number
  /** books finished in the period, in the order they were finished */
  finished: ReviewBook[]
  /** the book read longest in the period */
  topBook?: ReviewBook & { seconds: number }
  /** seconds per hour of the day (0 = midnight) over the period */
  hours: number[]
  /** the hour of the day read most, if any reading was timed */
  peakHour?: number
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** Whether a YYYY-MM-DD or YYYY-MM key falls in the period. */
export function inPeriod(key: string, period: ReviewPeriod): boolean {
  const prefix = period.month ? `${period.year}-${pad(period.month)}` : `${period.year}-`
  return key.startsWith(prefix)
}

/** The days of a period, YYYY-MM-DD, in order. */
export function periodDays(period: ReviewPeriod): string[] {
  const days: string[] = []
  const first = new Date(period.year, (period.month ?? 1) - 1, 1)
  const end = period.month ? new Date(period.year, period.month, 1) : new Date(period.year + 1, 0, 1)
  for (let d = first; d < end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    days.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`)
  }
  return days
}

const reviewBook = (b: ReadBook): ReviewBook => ({
  id: b.id,
  title: b.title,
  author: b.author,
  hasCover: b.hasCover,
  coverVersion: b.coverVersion
})

/** `books`: those of the library, and those read and removed since. */
export function readingReview(stats: ReadingStats, books: ReadBook[], period: ReviewPeriod): ReadingReview {
  const days: Record<string, number> = {}
  let seconds = 0
  for (const [day, s] of Object.entries(stats.days)) {
    if (!inPeriod(day, period) || !(s > 0)) continue
    days[day] = s
    seconds += s
  }

  let longestRun = 0
  let run = 0
  for (const day of periodDays(period)) {
    run = days[day] ? run + 1 : 0
    longestRun = Math.max(longestRun, run)
  }

  const finished = books
    .filter((b) => b.finished && b.finishedAt)
    .filter((b) => {
      const at = new Date(b.finishedAt!)
      return at.getFullYear() === period.year && (!period.month || at.getMonth() + 1 === period.month)
    })
    .sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0))
    .map(reviewBook)

  let topBook: ReadingReview['topBook']
  for (const [id, perDay] of Object.entries(stats.books ?? {})) {
    const book = books.find((b) => b.id === id)
    if (!book) continue
    const total = Object.entries(perDay).reduce((sum, [day, s]) => (inPeriod(day, period) ? sum + s : sum), 0)
    if (total > 0 && (!topBook || total > topBook.seconds)) topBook = { ...reviewBook(book), seconds: total }
  }

  const hours = new Array<number>(24).fill(0)
  for (const [month, perHour] of Object.entries(stats.hours ?? {})) {
    if (!inPeriod(month, period)) continue
    perHour.forEach((s, h) => (hours[h] += s))
  }
  const most = Math.max(...hours)
  const peakHour = most > 0 ? hours.indexOf(most) : undefined

  return { period, seconds, days, daysRead: Object.keys(days).length, longestRun, finished, topBook, hours, peakHour }
}
