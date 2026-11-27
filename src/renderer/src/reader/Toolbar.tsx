import type { RefObject } from 'react'
import { showToast } from '../components/Dialogs'
import {
  IconBookmark,
  IconBookmarksList,
  IconGoBack,
  IconHighlightsPanel,
  IconSearch,
  IconShare,
  IconTextSizeAA,
  IconToc
} from '../components/Icons'
import { openMenuBelow } from '../components/Menu'
import { useT } from '../lib/app-store'
import { toggleBookmark, togglePanel, useReader } from './reader-store'

export interface ToolbarRefs {
  toc: RefObject<HTMLButtonElement | null>
  appearance: RefObject<HTMLButtonElement | null>
  search: RefObject<HTMLButtonElement | null>
  bookmarks: RefObject<HTMLButtonElement | null>
}

interface ToolbarProps {
  refs: ToolbarRefs
  title: string
  bookmarked: boolean
  onHoverChange(hover: boolean): void
}

/**
 * The reader's toolbar: a round button back to the library, a capsule with
 * Contents, Bookmarks and Notes; the book title in the middle; a capsule with
 * Share, Themes & Layout and Search, and a round Bookmark button. The Windows
 * caption buttons follow. It fades while reading.
 */
export function Toolbar({ refs, title, bookmarked, onHoverChange }: ToolbarProps): React.JSX.Element {
  const t = useT()
  const panel = useReader((s) => s.panel)
  const notesOpen = useReader((s) => s.notesOpen)
  const chromeVisible = useReader((s) => s.chromeVisible)
  const ready = useReader((s) => s.status === 'ready')
  const book = useReader((s) => s.book)

  const share = (el: HTMLElement): void => {
    if (!book) return
    const text = book.author ? `${book.title} — ${book.author}` : book.title
    openMenuBelow(el, [
      {
        label: t('copy'),
        onSelect: () => {
          void navigator.clipboard.writeText(text)
          showToast(t('copied'), 1200)
        }
      },
      {
        label: t('shareMail'),
        onSelect: () => void window.folio.openExternal(`mailto:?subject=${encodeURIComponent(book.title)}&body=${encodeURIComponent(text)}`)
      },
      { label: t('showInExplorer'), onSelect: () => void window.folio.showInFolder(book.id) },
      { separator: true },
      { label: t('fullScreen'), onSelect: () => window.folio.toggleFullScreen() }
    ])
  }

  return (
    <header
      className={`reader-toolbar drag${chromeVisible ? '' : ' idle'}`}
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
    >
      <button
        className="tb-btn tb-circle back-btn"
        title={t('backToLibrary')}
        aria-label={t('backToLibrary')}
        onClick={() => void window.folio.showLibrary()}
      >
        <IconGoBack />
      </button>
      <div className="tb-group tb-capsule">
        <button
          ref={refs.toc}
          className={`tb-btn${panel === 'toc' ? ' active' : ''}`}
          title={t('tableOfContents')}
          aria-label={t('tableOfContents')}
          disabled={!ready}
          onClick={() => togglePanel('toc')}
        >
          <IconToc />
        </button>
        <button
          ref={refs.bookmarks}
          className={`tb-btn${panel === 'bookmarks' ? ' active' : ''}`}
          title={t('showBookmarks')}
          aria-label={t('showBookmarks')}
          disabled={!ready}
          onClick={() => togglePanel('bookmarks')}
        >
          <IconBookmarksList />
        </button>
        <button
          className={`tb-btn${notesOpen ? ' active' : ''}`}
          title={t('highlights')}
          aria-label={t('highlights')}
          disabled={!ready}
          onClick={() => useReader.setState((s) => ({ notesOpen: !s.notesOpen, panel: null }))}
        >
          <IconHighlightsPanel />
        </button>
      </div>
      <div className="tb-title" title={title}>
        {title}
      </div>
      <div className="tb-group tb-right">
        <div className="tb-capsule">
          <button className="tb-btn" title={t('share')} aria-label={t('share')} disabled={!ready} onClick={(e) => share(e.currentTarget)}>
            <IconShare />
          </button>
          <button
            ref={refs.appearance}
            className={`tb-btn${panel === 'appearance' ? ' active' : ''}`}
            title={t('displaySettings')}
            aria-label={t('displaySettings')}
            disabled={!ready}
            onClick={() => togglePanel('appearance')}
          >
            <IconTextSizeAA />
          </button>
          <button
            ref={refs.search}
            className={`tb-btn${panel === 'search' ? ' active' : ''}`}
            title={t('search')}
            aria-label={t('search')}
            disabled={!ready}
            onClick={() => togglePanel('search')}
          >
            <IconSearch />
          </button>
        </div>
        <button
          className={`tb-btn tb-circle bookmark-btn${bookmarked ? ' on' : ''}`}
          title={bookmarked ? t('removeBookmark') : t('addBookmark')}
          aria-label={bookmarked ? t('removeBookmark') : t('addBookmark')}
          aria-pressed={bookmarked}
          disabled={!ready}
          onClick={() => void toggleBookmark()}
        >
          <IconBookmark filled={bookmarked} />
        </button>
      </div>
    </header>
  )
}
