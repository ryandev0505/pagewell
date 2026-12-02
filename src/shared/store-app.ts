import type { BookRecord, ReadingStats } from './types'

/** Pagewell in the Microsoft Store (頁頁 Pagewell). */
export const STORE_PRODUCT_ID = '9NGJ6910SZ7H'

/** Opens the Microsoft Store app on Pagewell's page, at its ratings and reviews. */
export const STORE_REVIEW_URI = `ms-windows-store://review/?ProductId=${STORE_PRODUCT_ID}`

/** Days with reading in them, before the Microsoft Store version asks once for a rating. */
export const RATING_AFTER_DAYS = 5

/**
 * Whether the Microsoft Store version should ask, once, for a rating: after the reader has
 * finished a book or read on five days, never before, and never again once asked.
 */
export function shouldAskForRating(books: Pick<BookRecord, 'finished'>[], stats: Pick<ReadingStats, 'days'>, asked: boolean | undefined): boolean {
  if (asked) return false
  if (books.some((b) => b.finished)) return true
  return Object.values(stats.days).filter((seconds) => seconds > 0).length >= RATING_AFTER_DAYS
}
