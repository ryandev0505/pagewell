import { useState } from 'react'
import { languageLocale } from '@shared/language'
import type { BookRecord, Language, LibrarySort } from '@shared/types'
import { BookCover } from '../components/BookCover'
import { IconEllipsis } from '../components/Icons'
import { openMenu, openMenuBelow } from '../components/Menu'
import { useT } from '../lib/app-store'
import { bookMenuItems, openBook, targetBooks } from './actions'
import { progressLabel } from './filter'
import { useLibrary } from './library-store'
import { BOOK_DRAG_TYPE } from './Sidebar'

function dragIds(book: BookRecord): string[] {
  const { selection } = useLibrary.getState()
  return selection.includes(book.id) ? selection : [book.id]
}


/** A book's format as the list shows it: a Kindle book by its own extension (AZW3, MOBI). */
function formatLabel(book: BookRecord, audio: string): string {
  if (book.format === 'audio') return audio
  if (book.format === 'mobi') return (/\.(\w+)$/.exec(book.fileName)?.[1] ?? 'mobi').toUpperCase()
  return book.format.toUpperCase()
}

export function BookStatus({ book }: { book: BookRecord }): React.JSX.Element {
  const t = useT()
  if (book.sample) return <span className="badge sample">{t('sampleBadge')}</span>
  if (book.finished) return <span className="badge finished">{t('finishedBadge')}</span>
  const label = progressLabel(book)
  if (!label) return <span className="badge new">{t('newBadge')}</span>
  return (
    <span className="tile-progress">
      <span className="progress" aria-hidden="true">
        <div style={{ width: `${Math.round(Math.min(1, Math.max(0, book.progress)) * 100)}%` }} />
      </span>
      <span className="progress-text">{label}</span>
    </span>
  )
}

interface GridProps {
  books: BookRecord[]
  sort: LibrarySort
  reorderable: boolean
}

export function BookGrid({ books, reorderable }: GridProps): React.JSX.Element {
  const t = useT()
  const selection = useLibrary((s) => s.selection)
  const [dropBefore, setDropBefore] = useState<string | null>(null)

  const onTileClick = (e: React.MouseEvent, book: BookRecord): void => {
    const { toggleSelection, setSelection } = useLibrary.getState()
    if (e.ctrlKey || e.metaKey) {
      toggleSelection(book.id)
      return
    }
    if (e.shiftKey && selection.length) {
      const last = books.findIndex((b) => b.id === selection[selection.length - 1])
      const cur = books.findIndex((b) => b.id === book.id)
      const [a, b] = last < cur ? [last, cur] : [cur, last]
      setSelection(books.slice(a, b + 1).map((x) => x.id))
      return
    }
    setSelection([book.id])
  }

  const reorder = (draggedIds: string[], beforeId: string): void => {
    const ids = books.map((b) => b.id).filter((id) => !draggedIds.includes(id))
    const index = ids.indexOf(beforeId)
    ids.splice(index < 0 ? ids.length : index, 0, ...draggedIds)
    void window.folio.reorderBooks(ids)
  }

  return (
    <div className="book-grid" onClick={(e) => e.target === e.currentTarget && useLibrary.getState().setSelection([])}>
      {books.map((book) => (
        <div
          key={book.id}
          className={`book-tile${selection.includes(book.id) ? ' selected' : ''}${dropBefore === book.id ? ' drop-before' : ''}`}
          data-book-id={book.id}
          title={book.author ? `${book.title}\n${book.author}` : book.title}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(BOOK_DRAG_TYPE, JSON.stringify(dragIds(book)))
            e.dataTransfer.effectAllowed = 'copyMove'
          }}
          onDragOver={(e) => {
            if (reorderable && e.dataTransfer.types.includes(BOOK_DRAG_TYPE)) {
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              setDropBefore(book.id)
            }
          }}
          onDragLeave={() => setDropBefore((cur) => (cur === book.id ? null : cur))}
          onDrop={(e) => {
            setDropBefore(null)
            const raw = e.dataTransfer.getData(BOOK_DRAG_TYPE)
            if (reorderable && raw) {
              e.preventDefault()
              e.stopPropagation()
              reorder(JSON.parse(raw) as string[], book.id)
            }
          }}
          onDragEnd={() => setDropBefore(null)}
          onClick={(e) => onTileClick(e, book)}
          onDoubleClick={() => openBook(book.id)}
          onContextMenu={(e) => {
            e.preventDefault()
            openMenu(e.clientX, e.clientY, bookMenuItems(targetBooks(book), t))
          }}
        >
          <div className="tile-cover-box">
            <BookCover book={book} />
          </div>
          <div className="tile-title">{book.title}</div>
          <div className="tile-author">{book.author || t('unknownAuthor')}</div>
          <div className="tile-meta">
            <BookStatus book={book} />
            <button
              className="tile-more btn subtle icon"
              aria-label={t('more')}
              onClick={(e) => {
                e.stopPropagation()
                openMenuBelow(e.currentTarget, bookMenuItems(targetBooks(book), t))
              }}
            >
              <IconEllipsis />
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}

function formatDate(ts: number, lang: Language): string {
  return new Date(ts).toLocaleDateString(languageLocale(lang), {
    year: 'numeric',
    month: 'short',
    day: 'numeric'
  })
}

export function BookList({ books, lang }: { books: BookRecord[]; lang: Language }): React.JSX.Element {
  const t = useT()
  const selection = useLibrary((s) => s.selection)
  return (
    <div className="book-list" role="table">
      <div className="bl-row bl-head" role="row">
        <div className="bl-title">{t('colTitle')}</div>
        <div className="bl-author">{t('colAuthor')}</div>
        <div className="bl-kind">{t('colKind')}</div>
        <div className="bl-progress">{t('colProgress')}</div>
        <div className="bl-added">{t('colAdded')}</div>
      </div>
      {books.map((book) => (
        <div
          key={book.id}
          role="row"
          data-book-id={book.id}
          className={`bl-row${selection.includes(book.id) ? ' selected' : ''}`}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(BOOK_DRAG_TYPE, JSON.stringify(dragIds(book)))
          }}
          onClick={(e) => {
            const { toggleSelection, setSelection } = useLibrary.getState()
            if (e.ctrlKey || e.metaKey) toggleSelection(book.id)
            else setSelection([book.id])
          }}
          onDoubleClick={() => openBook(book.id)}
          onContextMenu={(e) => {
            e.preventDefault()
            if (!useLibrary.getState().selection.includes(book.id)) useLibrary.getState().setSelection([book.id])
            openMenu(e.clientX, e.clientY, bookMenuItems(targetBooks(book), t))
          }}
        >
          <div className="bl-title">
            <BookCover book={book} className="bl-thumb" />
            <span className="bl-title-text">{book.title}</span>
          </div>
          <div className="bl-author">{book.author || t('unknownAuthor')}</div>
          <div className="bl-kind">{formatLabel(book, t('formatAudio'))}</div>
          <div className="bl-progress">
            <BookStatus book={book} />
          </div>
          <div className="bl-added">{formatDate(book.addedAt, lang)}</div>
        </div>
      ))}
    </div>
  )
}
