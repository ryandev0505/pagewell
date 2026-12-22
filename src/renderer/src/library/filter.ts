import type { BookRecord, Collection, LibrarySort } from '@shared/types'
import { partsInDigits } from '@shared/natural-order'
import { albumsTogether } from '../lib/albums'
import { folded } from '../lib/search-match'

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

function normalize(text: string): string {
  return folded(text.normalize('NFKC'))
}

/**
 * Whether a book's title, author or part has what is typed. `oneForm` (chinese.ts), for a query
 * in Chinese: 三體 finds 三体, and 红楼梦 紅樓夢.
 */
export function matchesQuery(book: BookRecord, query: string, oneForm?: (text: string) => string): boolean {
  if (!query.trim()) return true
  const q = normalize(query.trim())
  // (nothing that shows was typed: a soft hyphen)
  if (!q) return false
  const texts = [book.title, book.author, book.part].map((text) => normalize(text ?? ''))
  if (texts.some((text) => text.includes(q))) return true
  return !!oneForm && texts.some((text) => oneForm(text).includes(oneForm(q)))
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
  oneForm?: (text: string) => string
): BookRecord[] {
  let list: BookRecord[]
  const collectionId = collectionIdOf(section)
  if (collectionId) {
    const collection = collections.find((c) => c.id === collectionId)
    const byId = new Map(books.map((b) => [b.id, b]))
    list = (collection?.bookIds ?? []).map((id) => byId.get(id)).filter((b): b is BookRecord => !!b)
    if (sort === 'manual') return list.filter((b) => matchesQuery(b, query, oneForm))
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
  return sortBooks(
    list.filter((b) => matchesQuery(b, query, oneForm)),
    sort,
    locale
  )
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

/** Finished books grouped by the year they were finished (newest first). */
export function finishedTimeline(books: BookRecord[]): { year: number; books: BookRecord[] }[] {
  const groups = new Map<number, BookRecord[]>()
  for (const b of books) {
    const year = new Date(b.finishedAt ?? b.lastOpenedAt ?? b.addedAt).getFullYear()
    const list = groups.get(year) ?? []
    list.push(b)
    groups.set(year, list)
  }
  return [...groups.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, list]) => ({ year, books: list.sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0)) }))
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

/** A book never opened: marked new by a dot on its cover until it is. */
export function neverOpened(book: BookRecord): boolean {
  return !book.lastOpenedAt && book.progress === 0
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
