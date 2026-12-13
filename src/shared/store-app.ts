import type { ReadingStats } from './types'

/** Pagewell in the Microsoft Store (頁頁 Pagewell). */
export const STORE_PRODUCT_ID = '9NGJ6910SZ7H'

/** Opens the Microsoft Store app on Pagewell's page, at its ratings and reviews. */
export const STORE_REVIEW_URI = `ms-windows-store://review/?ProductId=${STORE_PRODUCT_ID}`

/** The day of reading on which the Microsoft Store version may ask for a rating. */
export const RATING_ON_DAY = 3

/**
 * A good moment in the reader to ask: a chapter just ended, a quote card was just made, or
 * the book's last page was just reached. Never in the middle of a page.
 */
export type RatingMoment = 'chapter' | 'card' | 'end'

/**
 * Whether the Microsoft Store version asks for a rating at this moment: right after a quote
 * card or at the end of a book; at the end of a chapter from the third day of reading on
 * (today, with reading on two days before it). Never again once answered either way.
 * `today` is the local day, YYYY-MM-DD.
 */
export function shouldAskForRating(moment: RatingMoment, stats: Pick<ReadingStats, 'days'>, asked: boolean | undefined, today: string): boolean {
  if (asked) return false
  if (moment !== 'chapter') return true
  const daysBefore = Object.entries(stats.days).filter(([day, seconds]) => day !== today && seconds > 0).length
  return daysBefore >= RATING_ON_DAY - 1
}
