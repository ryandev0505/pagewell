import type { BookRecord } from '@shared/types'
import { BookCover } from '../components/BookCover'
import { IconChevronRight, IconEllipsis } from '../components/Icons'
import { openMenu, openMenuBelow } from '../components/Menu'
import { useT } from '../lib/app-store'
import { bookMenuItems, openBook } from './actions'
import { BookStatus } from './BookViews'
import { homeShelves, SectionId } from './filter'
import { useLibrary } from './library-store'
import { ReadingGoals } from './ReadingGoals'
import { BOOK_DRAG_TYPE } from './Sidebar'

function Shelf({
  title,
  books,
  large,
  seeAll
}: {
  title: string
  books: BookRecord[]
  large?: boolean
  seeAll?: SectionId
}): React.JSX.Element | null {
  const t = useT()
  if (!books.length) return null
  return (
    <section className={`section home-shelf${large ? ' large' : ''}`}>
      <div className="section-header">
        <h2>{title}</h2>
        {seeAll && (
          <button className="btn hyperlink see-all" onClick={() => useLibrary.getState().setSection(seeAll)}>
            {t('seeAll')}
            <IconChevronRight />
          </button>
        )}
      </div>
      <div className="card-row">
        {books.map((book) => (
          <div
            key={book.id}
            className="shelf-item"
            data-book-id={book.id}
            draggable
            onDragStart={(e) => e.dataTransfer.setData(BOOK_DRAG_TYPE, JSON.stringify([book.id]))}
            onDoubleClick={() => openBook(book.id)}
            onContextMenu={(e) => {
              e.preventDefault()
              openMenu(e.clientX, e.clientY, bookMenuItems([book], t))
            }}
          >
            <div className="shelf-cover-box">
              <BookCover book={book} />
            </div>
            <div className="shelf-info">
              <div className="shelf-text">
                <div className="shelf-title">{book.title}</div>
                <div className="shelf-author">{book.author || t('unknownAuthor')}</div>
                {large && !book.finished && book.lastOpenedAt ? (
                  <div className="tile-progress">
                    <div className="progress">
                      <div style={{ width: `${Math.round(book.progress * 100)}%` }} />
                    </div>
                    <span className="progress-text">{Math.floor(book.progress * 100)}%</span>
                  </div>
                ) : (
                  <BookStatus book={book} />
                )}
              </div>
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
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

export function HomeView({ books }: { books: BookRecord[] }): React.JSX.Element {
  const t = useT()
  const shelves = homeShelves(books)
  return (
    <div className="home-view">
      <Shelf title={t('continueReading')} books={shelves.continueReading} large />
      <Shelf title={t('wantToRead')} books={shelves.wantToRead} seeAll="want" />
      <Shelf title={t('recentlyAdded')} books={shelves.recentlyAdded} seeAll="all" />
      <Shelf title={t('finished')} books={shelves.finished} seeAll="finished" />
      <ReadingGoals books={books} />
    </div>
  )
}
