import type { BookRecord } from '../shared/types'

/** Reading time that makes a book one that was read here, and not only looked into. */
const READ_SECONDS = 5 * 60

/**
 * Whether a book was read in Pagewell at all, when the reader marks it as finished: one read
 * before it was added is finished on some day long ago, not today. Its reading time tells, or
 * that its place is at its end, for a book too short to take five minutes. A place further back
 * is none of it, as a look at a chapter in the middle leaves one too. A book with no reading time
 * has only its place to tell (it was read before 1.3 kept any, or the reader has cleared it): a
 * tenth of it, more than a look at its first pages. `days`: its reading time, in seconds a day.
 */
export function readHere(book: Pick<BookRecord, 'progress'>, days: Record<string, number> = {}): boolean {
  const seconds = Object.values(days).reduce((sum, s) => sum + s, 0)
  return seconds >= READ_SECONDS || book.progress >= (seconds ? 0.9 : 0.1)
}
