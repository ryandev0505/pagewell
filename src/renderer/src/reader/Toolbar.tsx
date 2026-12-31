import { type RefObject, useRef } from 'react'
import { showToast } from '../components/Dialogs'
import {
  IconBookmark,
  IconEllipsis,
  IconGoBack,
  IconHeadphones,
  IconHighlightsPanel,
  IconSearch,
  IconTextSizeAA,
  IconToc
} from '../components/Icons'
import { openMenuBelow } from '../components/Menu'
import { useT } from '../lib/app-store'
import { useReadAloud } from './read-aloud/controller'
import { toggleReadAloud } from './reader-actions'
import { toggleBookmark, togglePanel, useReader } from './reader-store'
import { exportMenuItems } from './export-notes'

export interface ToolbarRefs {
  toc: RefObject<HTMLButtonElement | null>
  appearance: RefObject<HTMLButtonElement | null>
  search: RefObject<HTMLButtonElement | null>
}

interface ToolbarProps {
  refs: ToolbarRefs
  title: string
  bookmarked: boolean
  onHoverChange(hover: boolean): void
}

/**
 * The reader's title bar, laid out like a Windows command bar: Back and the book
 * title on the left; Contents, Search and Notes (with the bookmark list), then
 * Bookmark this page, Reading settings and More on the right, before the caption buttons. It
 * fades while reading.
 */
export function Toolbar({ refs, title, bookmarked, onHoverChange }: ToolbarProps): React.JSX.Element {
  const t = useT()
  const panel = useReader((s) => s.panel)
  const notesOpen = useReader((s) => s.notesOpen)
  const chromeVisible = useReader((s) => s.chromeVisible)
  const pressedHidden = useRef(false)
  const ready = useReader((s) => s.status === 'ready')
  const book = useReader((s) => s.book)
  const author = useReader((s) => s.shownAuthor)
  // reading aloud: a book read on and on, or a PDF's page
  const speakingPdf = useReader((s) => s.engineKind === 'pdf' && s.speaking)
  const readingAloud = useReadAloud((s) => s.phase !== 'off')
  const reading = speakingPdf || readingAloud

  const more = (el: HTMLElement): void => {
    if (!book) return
    // the title and the author as shown (in Traditional when the book is shown so)
    const text = author ? `${title}${t('listSeparator')}${author}` : title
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
        onSelect: () => void window.folio.openExternal(`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(text)}`)
      },
      { label: t('showInExplorer'), onSelect: () => void window.folio.showInFolder(book.id) },
      {
        // its own menu in the same place: a submenu would open over this one at the window's edge
        label: `${t('exportNotes')}…`,
        onSelect: () => setTimeout(() => openMenuBelow(el, exportMenuItems(t, true)), 0)
      },
      { separator: true },
      { label: t('fullScreen'), onSelect: () => window.folio.toggleFullScreen() }
    ])
  }

  const command = (
    label: string,
    icon: React.ReactNode,
    onClick: (el: HTMLElement) => void,
    options: {
      active?: boolean
      ref?: RefObject<HTMLButtonElement | null>
      className?: string
      pressed?: boolean
      paneToggle?: boolean
      /** the panel it opens and closes: its id, for aria-controls */
      controls?: string
      /** it opens a menu */
      menu?: boolean
    } = {}
  ): React.JSX.Element => (
    <button
      ref={options.ref}
      className={`tb-btn${options.active ? ' active' : ''}${options.className ? ` ${options.className}` : ''}`}
      title={label}
      aria-label={label}
      aria-pressed={options.pressed}
      aria-expanded={options.controls !== undefined ? !!options.active : undefined}
      aria-controls={options.controls && options.active ? options.controls : undefined}
      aria-haspopup={options.menu ? 'menu' : undefined}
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
      // hidden, its buttons can't be seen: a finger put down on one only shows them
      onPointerDownCapture={(e) => (pressedHidden.current = e.pointerType === 'touch' && !chromeVisible)}
      onClickCapture={(e) => {
        if (!pressedHidden.current) return
        pressedHidden.current = false
        e.stopPropagation()
      }}
    >
      <button className="tb-btn back-btn" title={t('backToLibrary')} aria-label={t('backToLibrary')} onClick={() => void window.folio.showLibrary()}>
        <IconGoBack />
      </button>
      <div className="tb-title" title={title}>
        {title}
      </div>
      <div className="tb-commands">
        {command(t('tableOfContents'), <IconToc />, () => togglePanel('toc'), { ref: refs.toc, active: panel === 'toc', controls: 'toc-panel' })}
        {command(t('search'), <IconSearch />, () => togglePanel('search'), { ref: refs.search, active: panel === 'search', controls: 'search-panel' })}
        {command(t('notesAndBookmarks'), <IconHighlightsPanel />, () => useReader.setState((s) => ({ notesOpen: !s.notesOpen, panel: null })), {
          active: notesOpen,
          controls: 'notes-pane'
        })}
        <span className="tb-sep" aria-hidden="true" />
        {command(reading ? t('stopReadAloud') : t('readAloudTip'), <IconHeadphones />, toggleReadAloud, {
          className: 'read-aloud-btn',
          active: reading,
          pressed: reading
        })}
        {command(bookmarked ? t('removeBookmark') : t('addBookmark'), <IconBookmark filled={bookmarked} />, () => void toggleBookmark(), {
          className: `bookmark-btn${bookmarked ? ' on' : ''}`,
          pressed: bookmarked
        })}
        {command(t('readingSettings'), <IconTextSizeAA />, () => togglePanel('appearance'), {
          ref: refs.appearance,
          active: panel === 'appearance',
          paneToggle: true,
          controls: 'reading-pane'
        })}
        {command(t('moreActions'), <IconEllipsis />, more, { className: 'more-btn', menu: true })}
      </div>
    </header>
  )
}
