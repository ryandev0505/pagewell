import type { BookRecord } from '@shared/types'
import type { Translate } from './app-store'

/** What is left of books that are removed: those finished on some day count in that year still. */
export function staysOnRecord(books: BookRecord[], t: Translate): string | undefined {
  const read = books.filter((b) => b.finished && b.finishedAt)
  if (!read.length) return undefined
  return books.length === 1 ? t('removeKeepsRecord', { year: new Date(read[0].finishedAt!).getFullYear() }) : t('removeKeepsRecords')
}
