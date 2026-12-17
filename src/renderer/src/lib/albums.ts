// Audiobooks that come as a file for each part (LibriVox's MP3s): the tag's title is the
// part's ("Book 01"), and the book's own title is the album's.
import { naturalOrder } from '@shared/natural-order'
import type { BookRecord } from '@shared/types'

const NUMERALS = '[〇零一二兩两三四五六七八九十百千]+'
const NUMBERED = new RegExp(`\\d|第${NUMERALS}`)
const PART_WORDS = 'book|chapter|chap|ch|part|section|volume|vol|disc|disk|cd|track|audiotrack|side|episode|act|scene|canto|letter|lecture|lesson|stave'
const PARTS = [
  // Book 01, Chapter 3: The Storm, Part Two, Chapter IV. (not "Book I Read Last Summer")
  new RegExp(`^(?:${PART_WORDS})\\.?\\s*(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\\b`, 'i'),
  new RegExp(`^(?:${PART_WORDS})\\.?\\s+[ivxlc]+\\s*(?:$|[-–—:.,(])`, 'i'),
  new RegExp(`^第\\s*(?:\\d+|${NUMERALS})\\s*[章回節节卷部集篇話话頁页冊册講讲課课輯辑期]`),
  /^(?:音軌|音轨|曲目)\s*\d+/,
  // 01, 3 - The Storm, 12. Kapitel, 1 of 9 (not "39 Steps", "20,000 Leagues" or "1984")
  /^\d{1,3}\s*(?:$|[-–—_:、|)/]|\.(?!\d)|of\b)/i
]

/** Whether a title is a part's of a book, and not a book's: Book 01, 第三回, 07 - The Storm. */
export const looksLikePart = (title: string): boolean => PARTS.some((part) => part.test(title))

/** The same for the tracks of one album, and for no other books. */
const albumKey = (book: Pick<BookRecord, 'album' | 'author'>): string | undefined => (book.album ? `${book.album}\n${book.author}` : undefined)

/**
 * What an audiobook's tag makes of its record, and of the records of the album's other
 * tracks: the album is the title of them all when any of them has a part's ("Preface" and
 * "Epilogue" too, with "Chapter 1"). Where none has, the album is a series or a collection,
 * and each has its own title: Dune and Dune Messiah, of the Dune Chronicles. A title the
 * reader gave a book is left alone.
 */
export function albumTitles(
  tag: { title: string; author: string; album: string },
  id: string,
  books: BookRecord[]
): { own: Partial<BookRecord>; others: { id: string; title: string }[] } {
  const { title, author } = tag
  // (what Windows calls an album that has no name)
  const album = /^(?:unknown(?: album)?|untitled|未知(?:的)?(?:專輯|专辑)?)$/i.test(tag.album) ? '' : tag.album
  if (!album || !title) return { own: title || album ? { title: title || album } : {}, others: [] }
  const tracks = books.filter((b) => b.id !== id && albumKey(b) === albumKey({ album, author }))
  if (![title, ...tracks.map((b) => b.part ?? '')].some(looksLikePart)) return { own: { title, album, part: title }, others: [] }
  return {
    own: { title: album, album, part: title },
    others: tracks.filter((b) => b.title === b.part && b.title !== album).map((b) => ({ id: b.id, title: album }))
  }
}

/** The part of a book that an audiobook is, when its title doesn't say so. */
export const partOf = (book: BookRecord): string | undefined => (book.part && book.part !== book.title ? book.part : undefined)

/** What stands under a book's title: its author, after the part of the book it is. */
export function byline(book: BookRecord, unknownAuthor: string): string {
  return [partOf(book), book.author || (partOf(book) ? '' : unknownAuthor)].filter(Boolean).join(' · ')
}

const fileName = (book: BookRecord): string => book.originalPath?.split(/[\\/]/).pop() ?? ''

/**
 * The tracks of an album in the order they are heard: by their titles when each has its
 * number, else by the names of their files ("Preface" and "Epilogue" have none).
 */
function inOrder(tracks: BookRecord[]): BookRecord[] {
  const numbered = tracks.every((b) => NUMBERED.test(b.part ?? ''))
  const name = (b: BookRecord): string => (numbered ? (b.part ?? '') : fileName(b))
  return [...tracks].sort((a, b) => naturalOrder(name(a), name(b)) || naturalOrder(a.part ?? '', b.part ?? ''))
}

/** Books in an order, with the tracks of an album run together where the first of them stands. */
export function albumsTogether(books: BookRecord[]): BookRecord[] {
  const albums = new Map<string, BookRecord[]>()
  // each album where its first track is, and each other book, in the order they came
  const stands: BookRecord[][] = []
  for (const book of books) {
    const key = albumKey(book)
    const tracks = key === undefined ? undefined : albums.get(key)
    if (tracks) tracks.push(book)
    else {
      const stand = [book]
      stands.push(stand)
      if (key !== undefined) albums.set(key, stand)
    }
  }
  return stands.flatMap((stand) => (stand.length > 1 ? inOrder(stand) : stand))
}
