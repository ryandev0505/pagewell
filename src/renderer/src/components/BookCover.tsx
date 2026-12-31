import { useMemo, useState, type CSSProperties } from 'react'
import type { BookFormat, BookRecord } from '@shared/types'
import { useAppStore } from '../lib/app-store'
import { coverDesign, coverShifts } from '../lib/covers'
import { chineseName } from '../lib/short-title'

export function coverUrl(book: BookRecord): string {
  return `folio://cover/${book.id}?v=${book.coverVersion}`
}

/**
 * A cover for a book that has none (see lib/covers.ts): a thread-bound book with a title
 * slip for a Chinese title, a cloth binding for any other. It scales with its box; in a
 * box too small for words only the binding shows.
 */
export function GeneratedCover({
  title,
  author,
  format,
  shift
}: {
  title: string
  author?: string
  format: BookFormat
  /** its colour moved along the palette, away from a neighbour's (coverShifts) */
  shift?: number
}): React.JSX.Element {
  const design = coverDesign(title, author, shift)
  // a Chinese title in the interface's characters' face: the Simplified one under the
  // Simplified Chinese interface (whose classics have Simplified titles)
  const simplified = useAppStore((s) => s.settings.language === 'zh-CN')
  const style = { '--gc-ground': design.ground, '--gc-ink': design.ink, '--gc-title': `${design.titleSize}cqh` } as CSSProperties
  if (design.kind === 'thread') {
    return (
      <div className={`generated-cover gc-thread${format === 'audio' ? ' gc-square' : ''}`} style={style} lang={simplified ? 'zh-Hans' : 'zh-Hant'}>
        <div className="gc-binding" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
        <div className="gc-label">
          <div className={`gc-slip${design.lines > 1 ? ' two' : ''}`}>
            <span className="gc-slip-title">{title}</span>
          </div>
          {/* a romanised name doesn't run down the cover, nor one after the Chinese in brackets */}
          {author && /[㐀-鿿]/.test(author) && <span className="gc-thread-author">{chineseName(author)}</span>}
        </div>
        <span className="gc-seal" aria-hidden="true">
          頁
        </span>
      </div>
    )
  }
  return (
    <div className={`generated-cover gc-cloth${format === 'audio' ? ' gc-square' : ''}`} style={style} lang="en">
      {/* container units size the cover's contents, not the container itself: the layout is on this face */}
      <div className="gc-face">
        <span className="gc-rule" aria-hidden="true" />
        <span className="gc-title">{title}</span>
        <span className="gc-rule" aria-hidden="true" />
        {author && <span className="gc-author">{author}</span>}
      </div>
    </div>
  )
}

/**
 * How far each of a row of books' drawn covers moves its colour, so that two side by side
 * never look alike (lib/covers.ts coverShifts). By index; books with a cover picture don't.
 */
export function useCoverShifts(books: { title: string; author?: string; hasCover?: boolean }[]): number[] {
  const key = books.map((b) => (b.hasCover ? '' : `${b.title}\u0000${b.author ?? ''}`)).join('\u0001')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => coverShifts(books.map((b) => (b.hasCover ? null : b))), [key])
}

interface BookCoverProps {
  book: BookRecord
  className?: string
  /** marks a book never opened: a small vermilion dot at the cover's corner */
  fresh?: boolean
  /** a drawn cover's colour moved away from its neighbour's (useCoverShifts) */
  shift?: number
}

/** How far a picture's shape may stray from its box before it is shown whole instead of filling it. */
function fitsBox(width: number, height: number, square: boolean): boolean {
  const ratio = width / height
  return square ? ratio > 0.85 && ratio < 1.18 : ratio > 0.56 && ratio < 0.8
}

/**
 * A book's cover in a box of one size: 2:3 for books and PDFs, square for audiobooks, so a
 * row of covers lines up. A picture near that shape fills the box; one far from it, and a
 * PDF's first page, is shown whole on paper.
 */
export function BookCover({ book, className, fresh, shift }: BookCoverProps): React.JSX.Element {
  const [failedVersion, setFailedVersion] = useState<number | null>(null)
  const [whole, setWhole] = useState(false)
  const showImage = book.hasCover && failedVersion !== book.coverVersion
  const kind = book.format === 'pdf' ? 'is-pdf' : book.format === 'audio' ? 'is-audio' : 'is-book'
  return (
    <div className={`book-cover ${kind} ${className ?? ''}`}>
      {showImage ? (
        <img
          src={coverUrl(book)}
          alt={book.title}
          draggable={false}
          className={whole || book.format === 'pdf' ? 'whole' : undefined}
          onLoad={(e) => setWhole(!fitsBox(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight, book.format === 'audio'))}
          onError={() => setFailedVersion(book.coverVersion)}
        />
      ) : (
        <GeneratedCover title={book.title} author={book.author} format={book.format} shift={shift} />
      )}
      {fresh && <span className="cover-new" aria-hidden="true" />}
    </div>
  )
}
