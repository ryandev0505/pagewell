import type { BookRecord } from '@shared/types'
import { BookCover } from '../components/BookCover'
import { CardRow } from '../components/CardRow'
import { IconChevronRight, IconEllipsis } from '../components/Icons'
import { openMenu, openMenuBelow } from '../components/Menu'
import { useAppStore, useT } from '../lib/app-store'
import type { Translate } from '../lib/app-store'
import { bookMenuItems, openBook } from './actions'
import { BookStatus } from './BookViews'
import { homeShelves, lastReadDay, SectionId } from './filter'
import { useLibrary } from './library-store'
import { ReadingGoals } from './ReadingGoals'
import { BOOK_DRAG_TYPE } from './Sidebar'

function Progress({ book }: { book: BookRecord }): React.JSX.Element {
  return (
    <div className="tile-progress">
      <div className="progress">
        <div style={{ width: `${Math.round(book.progress * 100)}%` }} />
      </div>
      <span className="progress-text">{Math.max(1, Math.floor(book.progress * 100))}%</span>
    </div>
  )
}

/** The props a book card needs to be opened, dragged and given its menu. */
function cardHandlers(book: BookRecord, t: Translate): React.HTMLAttributes<HTMLDivElement> & { draggable: boolean } {
  return {
    draggable: true,
    onDragStart: (e) => e.dataTransfer.setData(BOOK_DRAG_TYPE, JSON.stringify([book.id])),
    onDoubleClick: () => openBook(book.id),
    onContextMenu: (e) => {
      e.preventDefault()
      openMenu(e.clientX, e.clientY, bookMenuItems([book], t))
    }
  }
}

function MoreButton({ book }: { book: BookRecord }): React.JSX.Element {
  const t = useT()
  return (
    <button
      className="tile-more btn subtle icon"
      aria-label={t('more')}
      onClick={(e) => {
        e.stopPropagation()
        openMenuBelow(e.currentTarget, bookMenuItems([book], t))
      }}
    >
      <IconEllipsis />
    </button>
  )
}

function ShelfItem({ book, inProgress }: { book: BookRecord; inProgress?: boolean }): React.JSX.Element {
  const t = useT()
  return (
    <div className="shelf-item" data-book-id={book.id} {...cardHandlers(book, t)}>
      <div className="shelf-cover-box">
        <BookCover book={book} />
      </div>
      <div className="shelf-info">
        <div className="shelf-text">
          <div className="shelf-title">{book.title}</div>
          <div className="shelf-author">{book.author || t('unknownAuthor')}</div>
          {inProgress ? <Progress book={book} /> : <BookStatus book={book} />}
        </div>
        <MoreButton book={book} />
      </div>
    </div>
  )
}

/** The book being read: its cover large, how far in, when, and a button to go on. */
function CurrentBook({ book }: { book: BookRecord }): React.JSX.Element {
  const t = useT()
  const language = useAppStore((s) => s.settings.language)
  const when = lastReadDay(book.lastOpenedAt ?? Date.now())
  const day =
    when.key === 'date'
      ? new Date(when.date).toLocaleDateString(language, { month: 'long', day: 'numeric' })
      : when.key === 'daysAgo'
        ? t('daysAgo', { n: when.n })
        : t(when.key)
  return (
    <div className="current-book" data-book-id={book.id} {...cardHandlers(book, t)}>
      <div className="current-book-cover">
        <BookCover book={book} />
      </div>
      <div className="current-book-info">
        <div className="current-book-title">{book.title}</div>
        <div className="current-book-author">{book.author || t('unknownAuthor')}</div>
        <div className="current-book-progress">
          <Progress book={book} />
          <span className="current-book-when">{t('lastRead', { when: day })}</span>
        </div>
        <div className="current-book-actions">
          <button className="btn accent" onClick={() => openBook(book.id)}>
            {t('resumeReading')}
          </button>
          <MoreButton book={book} />
        </div>
      </div>
    </div>
  )
}

function Shelf({ title, books, seeAll }: { title: string; books: BookRecord[]; seeAll?: SectionId }): React.JSX.Element | null {
  const t = useT()
  if (!books.length) return null
  return (
    <section className="section home-shelf">
      <div className="section-header">
        <h2>{title}</h2>
        {seeAll && (
          <button className="btn hyperlink see-all" onClick={() => useLibrary.getState().setSection(seeAll)}>
            {t('seeAll')}
            <IconChevronRight />
          </button>
        )}
      </div>
      <CardRow>
        {books.map((book) => (
          <ShelfItem key={book.id} book={book} />
        ))}
      </CardRow>
    </section>
  )
}

/** Continue reading: the book read last, large; the others being read beside it. */
function ContinueShelf({ books }: { books: BookRecord[] }): React.JSX.Element | null {
  const t = useT()
  if (!books.length) return null
  const [current, ...others] = books
  return (
    <section className="section home-shelf continue-shelf">
      <div className="section-header">
        <h2>{t('continueReading')}</h2>
      </div>
      <CardRow>
        <CurrentBook book={current} />
        {others.map((book) => (
          <ShelfItem key={book.id} book={book} inProgress />
        ))}
      </CardRow>
    </section>
  )
}

export function HomeView({ books }: { books: BookRecord[] }): React.JSX.Element {
  const t = useT()
  const shelves = homeShelves(books)
  return (
    <div className="home-view">
      <ContinueShelf books={shelves.continueReading} />
      <Shelf title={t('wantToRead')} books={shelves.wantToRead} seeAll="want" />
      <Shelf title={t('recentlyAdded')} books={shelves.recentlyAdded} seeAll="all" />
      <Shelf title={t('finished')} books={shelves.finished} seeAll="finished" />
      <ReadingGoals books={books} />
    </div>
  )
}
