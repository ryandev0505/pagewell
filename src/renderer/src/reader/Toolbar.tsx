import type { RefObject } from 'react'
import { showToast } from '../components/Dialogs'
import {
  IconBookmark,
  IconBookmarksList,
  IconEllipsis,
  IconGoBack,
  IconHighlightsPanel,
  IconSearch,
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
 * The reader's title bar, laid out like a Windows command bar: Back and the book
 * title on the left; Contents, Search, Notes and Bookmarks, then Bookmark this
 * page, Reading settings and More on the right, before the caption buttons. It
 * fades while reading.
 */
export function Toolbar({ refs, title, bookmarked, onHoverChange }: ToolbarProps): React.JSX.Element {
  const t = useT()
  const panel = useReader((s) => s.panel)
  const notesOpen = useReader((s) => s.notesOpen)
  const chromeVisible = useReader((s) => s.chromeVisible)
  const ready = useReader((s) => s.status === 'ready')
  const book = useReader((s) => s.book)

  const more = (el: HTMLElement): void => {
    if (!book) return
    const text = book.author ? `${book.title}, ${book.author}` : book.title
    openMenuBelow(el, [
      {
        label: t('copyBookTitle'),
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

  const command = (
    label: string,
    icon: React.ReactNode,
    onClick: (el: HTMLElement) => void,
    options: { active?: boolean; ref?: RefObject<HTMLButtonElement | null>; className?: string; pressed?: boolean; paneToggle?: boolean } = {}
  ): React.JSX.Element => (
    <button
      ref={options.ref}
      className={`tb-btn${options.active ? ' active' : ''}${options.className ? ` ${options.className}` : ''}`}
      title={label}
      aria-label={label}
      aria-pressed={options.pressed}
      data-pane-toggle={options.paneToggle ? '' : undefined}
      disabled={!ready}
      onClick={(e) => onClick(e.currentTarget)}
    >
      {icon}
    </button>
  )

  return (
    <header
      className={`reader-toolbar drag${chromeVisible ? '' : ' idle'}`}
      onMouseEnter={() => onHoverChange(true)}
      onMouseLeave={() => onHoverChange(false)}
    >
      <button className="tb-btn back-btn" title={t('backToLibrary')} aria-label={t('backToLibrary')} onClick={() => void window.folio.showLibrary()}>
        <IconGoBack />
      </button>
      <div className="tb-title" title={title}>
        {title}
      </div>
      <div className="tb-commands">
        {command(t('tableOfContents'), <IconToc />, () => togglePanel('toc'), { ref: refs.toc, active: panel === 'toc' })}
        {command(t('search'), <IconSearch />, () => togglePanel('search'), { ref: refs.search, active: panel === 'search' })}
        {command(t('highlights'), <IconHighlightsPanel />, () => useReader.setState((s) => ({ notesOpen: !s.notesOpen, panel: null })), {
          active: notesOpen
        })}
        {command(t('showBookmarks'), <IconBookmarksList />, () => togglePanel('bookmarks'), { ref: refs.bookmarks, active: panel === 'bookmarks' })}
        <span className="tb-sep" aria-hidden="true" />
        {command(bookmarked ? t('removeBookmark') : t('addBookmark'), <IconBookmark filled={bookmarked} />, () => void toggleBookmark(), {
          className: `bookmark-btn${bookmarked ? ' on' : ''}`,
          pressed: bookmarked
        })}
        {command(t('readingSettings'), <IconTextSizeAA />, () => togglePanel('appearance'), {
          ref: refs.appearance,
          active: panel === 'appearance',
          paneToggle: true
        })}
        {command(t('moreActions'), <IconEllipsis />, more, { className: 'more-btn' })}
      </div>
    </header>
  )
}
