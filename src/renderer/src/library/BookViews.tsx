import { memo, useRef, useState } from 'react'
import { languageLocale } from '@shared/language'
import type { BookRecord, Language, LibrarySort } from '@shared/types'
import { BookCover, useCoverShifts } from '../components/BookCover'
import { IconEllipsis } from '../components/Icons'
import { openMenu, openMenuBelow } from '../components/Menu'
import { byline, partOf } from '../lib/albums'
import { type Translate, useT } from '../lib/app-store'
import { bookMenuItems, targetBooks } from './actions'
import { bookKeyDown, clickBook, useBookTabStop } from './book-keys'
import { neverOpened, progressLabel } from './filter'
import { useLibrary } from './library-store'
import { BOOK_DRAG_TYPE } from './Sidebar'

function dragIds(book: BookRecord): string[] {
  const { selection } = useLibrary.getState()
  return selection.includes(book.id) ? selection : [book.id]
}


/** A book's format as the list shows it: a Kindle book by its own extension (AZW3, MOBI). */
function formatLabel(book: BookRecord, audio: string, comic: string): string {
  if (book.format === 'audio') return audio
  if (book.format === 'comic') return comic
  if (book.format === 'mobi') return (/\.(\w+)$/.exec(book.fileName)?.[1] ?? 'mobi').toUpperCase()
  return book.format.toUpperCase()
}

/** What a screen reader says of a book: its title and author, and that it can't be read. */
export function spokenName(book: BookRecord, t: Translate): string {
  return [book.title, byline(book, ''), book.locked && t('lockedBadge')].filter(Boolean).join(t('listSeparator'))
}

/**
 * How far a book is read: a progress bar, or a Finished pill. A new book has a dot on its
 * cover instead (BookCover's fresh), and a page or shelf of finished books doesn't say
 * Finished under each of them. A book locked by DRM has a pill that says so.
 */
export function BookStatus({ book, onFinishedShelf }: { book: BookRecord; onFinishedShelf?: boolean }): React.JSX.Element | null {
  const t = useT()
  if (book.finished && !onFinishedShelf) return <span className="badge finished">{t('finishedBadge')}</span>
  if (book.locked) {
    return (
      <span className="badge locked" title={t('openLockedBody')}>
        {t('lockedBadge')}
      </span>
    )
  }
  if (book.finished) return null
  const label = progressLabel(book)
  if (!label) return null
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
  /** the books of Finished: they don't each say so */
  finishedShelf?: boolean
}

/**
 * What a book's tile asks of its grid. The grid gives every tile the same object each time it
 * is drawn, so that a tile is drawn again only when its own book or state changes.
 */
interface GridActions {
  focused(id: string): void
  dragOver(e: React.DragEvent, id: string): void
  dragLeave(id: string): void
  drop(e: React.DragEvent, id: string): void
  dragEnd(): void
  click(e: React.MouseEvent, book: BookRecord): void
}

interface TileProps {
  book: BookRecord
  selected: boolean
  dropBefore: boolean
  /** the grid's tab stop */
  tabStop: boolean
  shift: number
  finishedShelf?: boolean
  actions: GridActions
}

/** A book in the grid. A page turned in a reader changes one book: only its tile is drawn again. */
const BookTile = memo(function BookTile({ book, selected, dropBefore, tabStop, shift, finishedShelf, actions }: TileProps): React.JSX.Element {
  const t = useT()
  return (
    <div
      className={`book-tile${selected ? ' selected' : ''}${dropBefore ? ' drop-before' : ''}`}
      data-book-id={book.id}
      role="option"
      aria-selected={selected}
      aria-label={spokenName(book, t)}
      tabIndex={tabStop ? 0 : -1}
      onFocus={(e) => e.target === e.currentTarget && actions.focused(book.id)}
      onKeyDown={(e) => bookKeyDown(e, book, 'grid', t)}
      title={[book.title, byline(book, '')].filter(Boolean).join('\n')}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(BOOK_DRAG_TYPE, JSON.stringify(dragIds(book)))
        e.dataTransfer.effectAllowed = 'copyMove'
      }}
      onDragOver={(e) => actions.dragOver(e, book.id)}
      onDragLeave={() => actions.dragLeave(book.id)}
      onDrop={(e) => actions.drop(e, book.id)}
      onDragEnd={() => actions.dragEnd()}
      onClick={(e) => actions.click(e, book)}
      onContextMenu={(e) => {
        e.preventDefault()
        openMenu(e.clientX, e.clientY, bookMenuItems(targetBooks(book), t))
      }}
    >
      <div className="tile-cover-box">
        <BookCover book={book} fresh={neverOpened(book)} shift={shift} />
      </div>
      <div className="tile-title">{book.title}</div>
      <div className="tile-author">{byline(book, t('unknownAuthor'))}</div>
      <div className="tile-meta">
        <BookStatus book={book} onFinishedShelf={finishedShelf} />
        <button
          className="tile-more btn subtle icon"
          aria-label={t('moreFor', { title: book.title })}
          aria-haspopup="menu"
          // Tab reaches the menu button of the book that has the tab stop
          tabIndex={tabStop ? 0 : -1}
          onClick={(e) => {
            e.stopPropagation()
            openMenuBelow(e.currentTarget, bookMenuItems(targetBooks(book), t))
          }}
        >
          <IconEllipsis />
        </button>
      </div>
    </div>
  )
})

export function BookGrid({ books, reorderable, finishedShelf }: GridProps): React.JSX.Element {
  const t = useT()
  const selection = useLibrary((s) => s.selection)
  const [dropBefore, setDropBefore] = useState<string | null>(null)
  const { tabStop, focused } = useBookTabStop(books.map((b) => b.id))
  const shifts = useCoverShifts(books)
  // the grid as it is now, for the tiles' actions, which stay the same object
  const grid = useRef({ books, reorderable })
  grid.current = { books, reorderable }

  const [actions] = useState<GridActions>(() => {
    const reorder = (draggedIds: string[], beforeId: string): void => {
      const ids = grid.current.books.map((b) => b.id).filter((id) => !draggedIds.includes(id))
      const index = ids.indexOf(beforeId)
      ids.splice(index < 0 ? ids.length : index, 0, ...draggedIds)
      void window.folio.reorderBooks(ids)
    }
    return {
      focused,
      dragOver: (e, id) => {
        if (grid.current.reorderable && e.dataTransfer.types.includes(BOOK_DRAG_TYPE)) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          setDropBefore(id)
        }
      },
      dragLeave: (id) => setDropBefore((cur) => (cur === id ? null : cur)),
      drop: (e, id) => {
        setDropBefore(null)
        const raw = e.dataTransfer.getData(BOOK_DRAG_TYPE)
        if (grid.current.reorderable && raw) {
          e.preventDefault()
          e.stopPropagation()
          reorder(JSON.parse(raw) as string[], id)
        }
      },
      dragEnd: () => setDropBefore(null),
      click: (e, book) => clickBook(e, book, grid.current.books)
    }
  })

  return (
    <div
      className="book-grid"
      role="listbox"
      aria-multiselectable="true"
      aria-label={t('books')}
      onClick={(e) => e.target === e.currentTarget && useLibrary.getState().setSelection([])}
    >
      {books.map((book, i) => (
        <BookTile
          key={book.id}
          book={book}
          selected={selection.includes(book.id)}
          dropBefore={dropBefore === book.id}
          tabStop={book.id === tabStop}
          shift={shifts[i]}
          finishedShelf={finishedShelf}
          actions={actions}
        />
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
  const { tabStop, focused } = useBookTabStop(books.map((b) => b.id))
  const shifts = useCoverShifts(books)
  return (
    <div className="book-list" role="grid" aria-multiselectable="true" aria-label={t('books')}>
      <div className="bl-row bl-head" role="row">
        <div className="bl-title" role="columnheader">
          {t('colTitle')}
        </div>
        <div className="bl-author" role="columnheader">
          {t('colAuthor')}
        </div>
        <div className="bl-kind" role="columnheader">
          {t('colKind')}
        </div>
        <div className="bl-progress" role="columnheader">
          {t('colProgress')}
        </div>
        <div className="bl-added" role="columnheader">
          {t('colAdded')}
        </div>
      </div>
      {books.map((book, i) => (
        <div
          key={book.id}
          role="row"
          aria-selected={selection.includes(book.id)}
          tabIndex={book.id === tabStop ? 0 : -1}
          data-book-id={book.id}
          className={`bl-row${selection.includes(book.id) ? ' selected' : ''}`}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(BOOK_DRAG_TYPE, JSON.stringify(dragIds(book)))
          }}
          onFocus={(e) => e.target === e.currentTarget && focused(book.id)}
          onKeyDown={(e) => bookKeyDown(e, book, 'list', t)}
          onClick={(e) => clickBook(e, book, books)}
          onContextMenu={(e) => {
            e.preventDefault()
            if (!useLibrary.getState().selection.includes(book.id)) useLibrary.getState().setSelection([book.id])
            openMenu(e.clientX, e.clientY, bookMenuItems(targetBooks(book), t))
          }}
        >
          <div className="bl-title" role="gridcell">
            <BookCover book={book} className="bl-thumb" shift={shifts[i]} />
            <span className="bl-title-text">{book.title}</span>
            {partOf(book) && <span className="bl-part">{partOf(book)}</span>}
          </div>
          <div className="bl-author" role="gridcell">
            {book.author || t('unknownAuthor')}
          </div>
          <div className="bl-kind" role="gridcell">
            {formatLabel(book, t('formatAudio'), t('formatComic'))}
          </div>
          <div className="bl-progress" role="gridcell">
            <BookStatus book={book} />
          </div>
          <div className="bl-added" role="gridcell">
            {formatDate(book.addedAt, lang)}
          </div>
        </div>
      ))}
    </div>
  )
}
