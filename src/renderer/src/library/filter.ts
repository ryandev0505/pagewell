import type { BookRecord, Collection, LibrarySort, ReadBook } from '@shared/types'
import { partsInDigits } from '@shared/natural-order'
import { albumsTogether } from '../lib/albums'
import { FOUND, Findable, findable, lookFor } from '../lib/search-match'

export type SectionId = 'search' | 'settings' | 'store' | 'home' | 'all' | 'want' | 'finished' | `collection:${string}`

/** What the library holds, for the filters at the top of All: books to read, comics, audiobooks, PDFs. */
export type BookKind = 'books' | 'comics' | 'audiobooks' | 'pdfs'
export const BOOK_KINDS: BookKind[] = ['books', 'comics', 'audiobooks', 'pdfs']

export function bookKind(book: BookRecord): BookKind {
  return book.format === 'audio' ? 'audiobooks' : book.format === 'pdf' ? 'pdfs' : book.format === 'comic' ? 'comics' : 'books'
}

/** The kinds a set of books has, in the filters' order. */
export function kindsIn(books: BookRecord[]): BookKind[] {
  const present = new Set(books.map(bookKind))
  return BOOK_KINDS.filter((k) => present.has(k))
}

export function collectionIdOf(section: SectionId): string | null {
  return section.startsWith('collection:') ? section.slice('collection:'.length) : null
}

type Convert = (text: string) => string

/** What a book is found by, kept while its record is the same: a library is searched with every letter typed. */
const texts = new WeakMap<BookRecord, { oneForm?: Convert; of: Findable[] }>()

/** A book's title, author and part, as they are searched. */
function textsOf(book: BookRecord, oneForm?: Convert): Findable[] {
  const kept = texts.get(book)
  if (kept && kept.oneForm === oneForm) return kept.of
  const of = [book.title, book.author, book.part].filter((text) => !!text).map((text) => findable(text!, oneForm))
  texts.set(book, { oneForm, of })
  return of
}

/**
 * Of some books in their order, those that have every word typed (search-match.ts), and first
 * those that have it all as it stands. `oneForm` (chinese.ts) for a query in Chinese.
 */
function found(books: BookRecord[], query: string, inOrder: (books: BookRecord[]) => BookRecord[], oneForm?: Convert): BookRecord[] {
  if (!query.trim()) return inOrder(books)
  const look = lookFor(query, oneForm)
  const how = new Map(books.map((book) => [book, look(textsOf(book, oneForm))]))
  const list = inOrder(books.filter((book) => how.get(book)))
  return FOUND.flatMap((well) => list.filter((book) => how.get(book) === well))
}

export function recency(book: BookRecord): number {
  return Math.max(book.lastOpenedAt ?? 0, book.addedAt)
}

export function sortBooks(books: BookRecord[], sort: LibrarySort, locale = 'zh-Hant'): BookRecord[] {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
  // the parts of a book in two or three as they are read (上中下, 前後), not by their characters' order
  const byTitle = (a: BookRecord, b: BookRecord): number => collator.compare(partsInDigits(a.title), partsInDigits(b.title)) || collator.compare(a.title, b.title)
  const list = [...books]
  switch (sort) {
    case 'title':
      return albumsTogether(list.sort(byTitle))
    case 'author':
      return albumsTogether(list.sort((a, b) => collator.compare(a.author || '￿', b.author || '￿') || byTitle(a, b)))
    case 'manual':
      return list.sort((a, b) => a.order - b.order)
    case 'recent':
    default:
      return albumsTogether(list.sort((a, b) => recency(b) - recency(a)))
  }
}

/** The books shown for a sidebar section, filtered by the search query (and in All by kind) and sorted. */
export function booksForSection(
  books: BookRecord[],
  collections: Collection[],
  section: SectionId,
  query: string,
  sort: LibrarySort,
  locale?: string,
  kind?: BookKind,
  oneForm?: Convert
): BookRecord[] {
  let list: BookRecord[]
  const collectionId = collectionIdOf(section)
  if (collectionId) {
    const collection = collections.find((c) => c.id === collectionId)
    const byId = new Map(books.map((b) => [b.id, b]))
    list = (collection?.bookIds ?? []).map((id) => byId.get(id)).filter((b): b is BookRecord => !!b)
    if (sort === 'manual') return found(list, query, (same) => same, oneForm)
  } else {
    switch (section) {
      case 'want':
        list = books.filter((b) => b.wantToRead && !b.finished)
        break
      case 'finished':
        list = books.filter((b) => b.finished)
        break
      case 'all':
        list = kind ? books.filter((b) => bookKind(b) === kind) : books
        break
      default:
        list = books
    }
  }
  return found(list, query, (books) => sortBooks(books, sort, locale), oneForm)
}

export interface HomeShelves {
  continueReading: BookRecord[]
  wantToRead: BookRecord[]
  recentlyAdded: BookRecord[]
  finished: BookRecord[]
}

/**
 * Home's shelves. A book stands on one of them only, the first that takes it: being read,
 * wanted, finished, else recently added. (Shown twice, it showed two progresses.)
 */
export function homeShelves(books: BookRecord[]): HomeShelves {
  // a book opened and closed again at its first page isn't being read yet
  const reading = books.filter((b) => b.lastOpenedAt && !b.finished && b.progress > 0)
  const continueReading = [...reading].sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0)).slice(0, 12)
  const taken = new Set(reading)
  const wanted = books.filter((b) => b.wantToRead && !b.finished && !taken.has(b))
  for (const b of wanted) taken.add(b)
  const wantToRead = albumsTogether([...wanted].sort((a, b) => b.addedAt - a.addedAt)).slice(0, 20)
  const finished = books
    .filter((b) => b.finished)
    .sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))
    .slice(0, 20)
  const recentlyAdded = albumsTogether(books.filter((b) => !b.finished && !taken.has(b)).sort((a, b) => b.addedAt - a.addedAt)).slice(0, 20)
  return { continueReading, wantToRead, recentlyAdded, finished }
}

export interface FinishedYear {
  year: number | null
  books: BookRecord[]
  /** finished that year, and removed since */
  removed: ReadBook[]
}

export const latestFinishedFirst = (a: ReadBook, b: ReadBook): number => (b.finishedAt ?? 0) - (a.finishedAt ?? 0)

/**
 * Finished books grouped by the year they were finished (newest first), with those removed since,
 * and at the foot those read before they were added, which have no year.
 */
export function finishedTimeline(books: BookRecord[], removed: ReadBook[] = []): FinishedYear[] {
  const yearOf = ({ finishedAt }: ReadBook): number | null => (finishedAt ? new Date(finishedAt).getFullYear() : null)
  return [...new Set([...books, ...removed].map(yearOf))]
    .sort((a, b) => (b ?? 0) - (a ?? 0))
    .map((year) => ({
      year,
      books: books.filter((b) => yearOf(b) === year).sort(latestFinishedFirst),
      removed: removed.filter((b) => yearOf(b) === year).sort(latestFinishedFirst)
    }))
}

export type LastReadDay = { key: 'today' } | { key: 'yesterday' } | { key: 'daysAgo'; n: number } | { key: 'date'; date: number }

/** When a book was last read, by calendar day: today, yesterday, n days ago within a week, else the date. */
export function lastReadDay(at: number, now = Date.now()): LastReadDay {
  const day = (t: number): number => {
    const d = new Date(t)
    return Math.round(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86_400_000)
  }
  const days = day(now) - day(at)
  if (days <= 0) return { key: 'today' }
  if (days === 1) return { key: 'yesterday' }
  if (days < 7) return { key: 'daysAgo', n: days }
  return { key: 'date', date: at }
}

/** A book never opened: marked new by a dot on its cover until it is, or is said to have been read. */
export function neverOpened(book: BookRecord): boolean {
  return !book.lastOpenedAt && book.progress === 0 && !book.finished
}

/**
 * "12%" style progress label, the one everywhere a book's progress shows; null when the book
 * was never opened. A book begun is at least 1%: "0%" under a book being read reads as nothing.
 */
export function progressLabel(book: BookRecord): string | null {
  if (neverOpened(book)) return null
  const pct = Math.floor(book.progress * 100)
  return `${Math.min(100, Math.max(book.progress > 0 ? 1 : 0, pct))}%`
}
