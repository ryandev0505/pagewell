// The books that were read to their end and then removed: the little that the count of a year and
// its review need of each, so that what was read stays read.
//
// A book that is removed leaves a note under its id, with the time its finished mark was last
// changed: a record if it was finished on a day, else an empty one, unless a record is there. A
// finished book that comes from another PC after it was removed is noted the same, if its mark is
// later than the note. Of two PCs' notes of a book the later counts.
import { BookRecord, EXTENSION_FORMATS, type ReadBook } from '../shared/types'
import { laterThan, timeOf } from './times'

/** A book that was read and removed. `hash` and `source` tell the same book in the library, or on record twice. */
interface ReadRecord extends Pick<BookRecord, 'title' | 'author' | 'format' | 'hash' | 'source'> {
  finishedAt: number
  /** when its mark was last changed */
  at: number
}
/** An empty note: the book was not finished when it was removed, or the reader has taken its record out, at that time. */
interface TakenOut {
  at: number
  out: true
}
/** By the ids the books had (writeDown). */
export type ReadRecords = Record<string, ReadRecord | TakenOut>

const FORMATS = new Set<unknown>(Object.values(EXTENSION_FORMATS))
const LONGEST = 300
/** The last moment a date can be. */
const LAST_DAY = 8.64e15

const isOut = (record: ReadRecord | TakenOut | undefined): record is TakenOut => !!record && 'out' in record
/** Those that count, with their ids. */
const counted = (records: ReadRecords = {}): [string, ReadRecord][] => Object.entries(records).filter((of): of is [string, ReadRecord] => !isOut(of[1]))

type Known = Pick<BookRecord, 'hash' | 'source'>

/** The records in a library.json, which may hold anything. `since`: what was taken out before is forgotten. */
export function parseReadRecords(value: unknown, isBookId: (id: unknown) => boolean, since: number): ReadRecords {
  const records: ReadRecords = {}
  if (!value || typeof value !== 'object') return records
  const text = (of: unknown): string => (typeof of === 'string' ? of.slice(0, LONGEST) : '')
  for (const [id, raw] of Object.entries(value as Record<string, Partial<ReadRecord & TakenOut> | null>)) {
    const at = timeOf(raw ?? undefined, 'at')
    if (!raw || !at || !isBookId(id)) continue
    if (raw.out) {
      if (at > since) records[id] = { at, out: true }
      continue
    }
    const finishedAt = timeOf(raw, 'finishedAt')
    if (!finishedAt || finishedAt > LAST_DAY || !text(raw.title) || !text(raw.hash)) continue
    const source = text(raw.source)
    records[id] = { title: text(raw.title), author: text(raw.author), format: FORMATS.has(raw.format) ? raw.format! : 'epub', hash: text(raw.hash), ...(source ? { source } : {}), finishedAt, at }
  }
  return records
}

/** The records of two PCs: of each book what was written down later. */
export function bothRecords(mine: ReadRecords = {}, theirs: ReadRecords = {}): ReadRecords {
  const both = { ...mine }
  for (const [id, record] of Object.entries(theirs)) if (record.at > timeOf(both[id], 'at')) both[id] = record
  return both
}

const yearOf = (at: number): number => new Date(at).getFullYear()

/** What a book is known by in the year it was finished. (Read again in another, it was read twice.) */
const namesOf = (book: Known & { finishedAt: number }): string[] => [book.hash, book.source].flatMap((name) => (name ? `${yearOf(book.finishedAt)} ${name}` : []))

/** When a book's finished mark was last changed: 1.10 noted no time, but the day it was finished. */
export const markedAt = ({ edited, finished, finishedAt }: BookRecord): number => timeOf(edited, 'finished') || (finished && finishedAt) || 0

function takeOut(records: ReadRecords, ids: string[]): string[] {
  for (const id of ids) records[id] = { at: laterThan(records[id].at), out: true }
  return ids
}

/**
 * Notes books as they are removed. One that was finished takes the place of any other record of
 * it from the same year: of which, and the id of the book that did (`by`). A record with its own
 * id from another year stays: this one's has its year.
 */
export function noteRemoved(records: ReadRecords, books: BookRecord[]): { had: string; by: string }[] {
  const notes = books.map((book) => {
    const finishedAt = book.finished ? (book.finishedAt ?? 0) : 0
    const own = records[book.id]
    const another = finishedAt && own && !isOut(own) && yearOf(own.finishedAt) !== yearOf(finishedAt)
    return { book, finishedAt, key: another ? `${book.id}-${yearOf(finishedAt)}` : book.id }
  })
  const read = notes.filter((note) => note.finishedAt)
  const keys = new Set(read.map(({ key }) => key))
  const names = new Map(read.flatMap(({ book, finishedAt }) => namesOf({ ...book, finishedAt }).map((name) => [name, book.id])))
  const replaced = counted(records).flatMap(([had, record]) => {
    const by = keys.has(had) ? undefined : namesOf(record).map((name) => names.get(name)).find(Boolean)
    return by ? { had, by } : []
  })
  takeOut(records, replaced.map(({ had }) => had))
  for (const { book, finishedAt, key } of notes) {
    // (later than what is there: it is this book, here, that the reader removes)
    const at = Math.max(markedAt(book), timeOf(records[key], 'at') + 1)
    const { title, author, format, hash, source } = book
    if (finishedAt) records[key] = { title, author, format, hash, ...(source ? { source } : {}), finishedAt, at }
    else if (markedAt(book) && !isOnRecord(records, key)) records[key] = { at, out: true }
  }
  return replaced
}

/** Takes out a record, and those it stood for (removedRead); the ids they had. */
export function forget(records: ReadRecords, id: string): string[] {
  const record = records[id]
  if (!record || isOut(record)) return []
  const names = namesOf(record)
  return takeOut(records, counted(records).flatMap(([of, other]) => (of === id || namesOf(other).some((name) => names.includes(name)) ? of : [])))
}

/** Takes them all out. */
export function forgetAll(records: ReadRecords): void {
  takeOut(records, counted(records).map(([id]) => id))
}

/** Whether a book that isn't in the library is on record as read. */
export const isOnRecord = (records: ReadRecords | undefined, id: string): boolean => !!records?.[id] && !isOut(records[id])

/**
 * The books on record as the library shows them. In one year a book counts once: not when it is
 * in the library and was finished in that year, or is on record for it already (removed on two
 * PCs, or read twice).
 */
export function removedRead(records: ReadRecords | undefined, books: BookRecord[]): ReadBook[] {
  const all = counted(records)
  if (!all.length) return []
  const seen = new Set<string>()
  const isNew = (book: Known & { finishedAt: number }, id: string): boolean => {
    const names = [`${yearOf(book.finishedAt)} ${id}`, ...namesOf(book)]
    const known = names.some((name) => seen.has(name))
    for (const name of names) seen.add(name)
    return !known
  }
  for (const { id, hash, source, finished, finishedAt } of books) if (finished && finishedAt) isNew({ hash, source, finishedAt }, id)
  return all
    .filter(([id, record]) => isNew(record, id))
    .map(([id, { title, author, format, finishedAt }]) => ({ id, title, author, format, finished: true, finishedAt, hasCover: false, coverVersion: 0 }))
}
