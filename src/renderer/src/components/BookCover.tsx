import { useState } from 'react'
import type { BookRecord } from '@shared/types'

const PALETTE = [
  ['#3d5a80', '#293f5c'],
  ['#7a4e3b', '#57362a'],
  ['#2f6f62', '#1f4f45'],
  ['#6b4c7a', '#4b3357'],
  ['#8a3b3b', '#642828'],
  ['#4a5d3a', '#344228'],
  ['#3b4a6b', '#28334c'],
  ['#80603a', '#5c4427']
]

function hashString(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

export function coverUrl(book: BookRecord): string {
  return `folio://cover/${book.id}?v=${book.coverVersion}`
}

/** Generic cover used while metadata is pending or when a book has no cover image. */
export function GeneratedCover({ book }: { book: BookRecord }): React.JSX.Element {
  const [a, b] = PALETTE[hashString(book.id) % PALETTE.length]
  return (
    <div className="generated-cover" style={{ background: `linear-gradient(160deg, ${a}, ${b})` }}>
      <div className="gc-title">{book.title}</div>
      {book.author && <div className="gc-author">{book.author}</div>}
      <div className="gc-format">{book.format.toUpperCase()}</div>
    </div>
  )
}

interface BookCoverProps {
  book: BookRecord
  className?: string
  onLoad?(): void
}

export function BookCover({ book, className }: BookCoverProps): React.JSX.Element {
  const [failedVersion, setFailedVersion] = useState<number | null>(null)
  const showImage = book.hasCover && failedVersion !== book.coverVersion
  return (
    <div className={`book-cover ${book.format === 'pdf' ? 'is-pdf' : book.format === 'audio' ? 'is-audio' : 'is-book'} ${className ?? ''}`}>
      {showImage ? (
        <img
          src={coverUrl(book)}
          alt={book.title}
          draggable={false}
          onError={() => setFailedVersion(book.coverVersion)}
        />
      ) : (
        <GeneratedCover book={book} />
      )}
    </div>
  )
}
