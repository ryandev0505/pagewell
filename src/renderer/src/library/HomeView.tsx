import type { BookRecord } from '@shared/types'
import { BookCover, useCoverShifts } from '../components/BookCover'
import { CardRow } from '../components/CardRow'
import { IconChevronRight, IconEllipsis } from '../components/Icons'
import { openMenu, openMenuBelow } from '../components/Menu'
import { byline } from '../lib/albums'
import { useAppStore, useT } from '../lib/app-store'
import type { Translate } from '../lib/app-store'
import { bookMenuItems, openBook } from './actions'
import { bookKeyDown, useBookTabStop } from './book-keys'
import { BookStatus } from './BookViews'
import { homeShelves, lastReadDay, neverOpened, progressLabel, SectionId } from './filter'
import { useLibrary } from './library-store'
import { ReadingGoals } from './ReadingGoals'
import { BOOK_DRAG_TYPE } from './Sidebar'

function Progress({ book }: { book: BookRecord }): React.JSX.Element {
  return (
    <div className="tile-progress">
      <div className="progress">
        <div style={{ width: `${Math.round(book.progress * 100)}%` }} />
      </div>
      <span className="progress-text">{progressLabel(book)}</span>
    </div>
  )
}

/** A shelf's books: one stop for Tab, the arrows along the shelf. */
type ShelfFocus = ReturnType<typeof useBookTabStop>

/**
 * The props a book card needs to be opened (a click, Enter or Space: Home is where books are
 * opened, not sorted), dragged, reached by keyboard and given its menu.
 */
function cardHandlers(book: BookRecord, t: Translate, focus: ShelfFocus): React.HTMLAttributes<HTMLDivElement> & { draggable: boolean } {
  return {
    draggable: true,
    role: 'option',
    'aria-label': [book.title, byline(book, '')].filter(Boolean).join(t('listSeparator')),
    tabIndex: focus.tabStop === book.id ? 0 : -1,
    onFocus: (e) => e.target === e.currentTarget && focus.focused(book.id),
    onKeyDown: (e) => bookKeyDown(e, book, 'shelf', t),
    onClick: () => openBook(book.id),
    onDragStart: (e) => e.dataTransfer.setData(BOOK_DRAG_TYPE, JSON.stringify([book.id])),
    onContextMenu: (e) => {
      e.preventDefault()
      openMenu(e.clientX, e.clientY, bookMenuItems([book], t))
    }
  }
}

function MoreButton({ book, tabbable }: { book: BookRecord; tabbable: boolean }): React.JSX.Element {
  const t = useT()
  return (
    <button
      className="tile-more btn subtle icon"
      aria-label={t('moreFor', { title: book.title })}
      aria-haspopup="menu"
      tabIndex={tabbable ? 0 : -1}
      onClick={(e) => {
        e.stopPropagation()
        openMenuBelow(e.currentTarget, bookMenuItems([book], t))
      }}
    >
      <IconEllipsis />
    </button>
  )
}

/** Which shelf a book stands on: it needn't say what the shelf already does. */
type ShelfKind = 'reading' | 'want' | 'recent' | 'finished'

function ShelfItem({ book, shelf, focus, shift }: { book: BookRecord; shelf: ShelfKind; focus: ShelfFocus; shift: number }): React.JSX.Element {
  const t = useT()
  return (
    <div className="shelf-item" data-book-id={book.id} {...cardHandlers(book, t, focus)}>
      <div className="shelf-cover-box">
        {/* everything recently added is new: no dot there */}
        <BookCover book={book} fresh={shelf !== 'recent' && neverOpened(book)} shift={shift} />
      </div>
      <div className="shelf-info">
        <div className="shelf-text">
          <div className="shelf-title">{book.title}</div>
          <div className="shelf-author">{byline(book, t('unknownAuthor'))}</div>
          {shelf === 'reading' ? <Progress book={book} /> : <BookStatus book={book} onFinishedShelf={shelf === 'finished'} />}
        </div>
        <MoreButton book={book} tabbable={focus.tabStop === book.id} />
      </div>
    </div>
  )
}

/** The book being read: its cover large, how far in, when, and a button to go on. */
function CurrentBook({ book, focus, shift }: { book: BookRecord; focus: ShelfFocus; shift: number }): React.JSX.Element {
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
    <div className="current-book" data-book-id={book.id} {...cardHandlers(book, t, focus)}>
      <div className="current-book-cover">
        <BookCover book={book} shift={shift} />
      </div>
      <div className="current-book-info">
        <div className="current-book-title">{book.title}</div>
        <div className="current-book-author">{byline(book, t('unknownAuthor'))}</div>
        <div className="current-book-progress">
          <Progress book={book} />
          <span className="current-book-when">{t('lastRead', { when: day })}</span>
        </div>
        <div className="current-book-actions">
          {/* the card opens the book too: this is the button the eye looks for */}
          <button
            className="btn accent"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation()
              openBook(book.id)
            }}
          >
            {t('resumeReading')}
          </button>
          <MoreButton book={book} tabbable={focus.tabStop === book.id} />
        </div>
      </div>
    </div>
  )
}

function Shelf({ title, books, seeAll, shelf }: { title: string; books: BookRecord[]; seeAll?: SectionId; shelf: ShelfKind }): React.JSX.Element | null {
  const t = useT()
  const focus = useBookTabStop(books.map((b) => b.id))
  const shifts = useCoverShifts(books)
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
      <CardRow label={title}>
        {books.map((book, i) => (
          <ShelfItem key={book.id} book={book} shelf={shelf} focus={focus} shift={shifts[i]} />
        ))}
      </CardRow>
    </section>
  )
}

/** Continue reading: the book read last, large; the others being read beside it. */
function ContinueShelf({ books }: { books: BookRecord[] }): React.JSX.Element | null {
  const t = useT()
  const focus = useBookTabStop(books.map((b) => b.id))
  const shifts = useCoverShifts(books)
  if (!books.length) return null
  const [current, ...others] = books
  return (
    <section className="section home-shelf continue-shelf">
      <div className="section-header">
        <h2>{t('continueReading')}</h2>
      </div>
      <CardRow label={t('continueReading')}>
        <CurrentBook book={current} focus={focus} shift={shifts[0]} />
        {others.map((book, i) => (
          <ShelfItem key={book.id} book={book} shelf="reading" focus={focus} shift={shifts[i + 1]} />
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
      <Shelf title={t('wantToRead')} books={shelves.wantToRead} seeAll="want" shelf="want" />
      <Shelf title={t('recentlyAdded')} books={shelves.recentlyAdded} seeAll="all" shelf="recent" />
      <Shelf title={t('finished')} books={shelves.finished} seeAll="finished" shelf="finished" />
      <ReadingGoals books={books} />
    </div>
  )
}
