import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { sortLocale } from '@shared/language'
import type { LibrarySort, LibraryViewMode } from '@shared/types'
import appIcon from '../../../../build/icon-small.svg'
import { ChipGroup } from '../components/ChipGroup'
import { DialogHost } from '../components/Dialogs'
import { BookInfoDialogHost } from './BookInfoDialog'
import { SyncCopyDialog } from './SyncCopyDialog'
import { IconChevronDown, IconDownload, IconGrid, IconList, IconPlus, IconSearch, IconSort, IconX } from '../components/Icons'
import { isMenuOpen, MenuHost, MenuItem, openMenuBelow } from '../components/Menu'
import { updateSettings, useAppStore, useLibraryDark, useT } from '../lib/app-store'
import '../styles/library.css'
import { addBooksViaDialog, importPaths, newCollection, removeBooksWithConfirm, reportOpened } from './actions'
import { BookGrid, BookList } from './BookViews'
import { EmptyLibrary } from './EmptyLibrary'
import { EmptyPage } from './EmptyPage'
import { booksForSection, collectionIdOf, finishedTimeline, kindsIn, latestFinishedFirst } from './filter'
import { useOneForm } from './one-form'
import type { SectionId } from './filter'
import { HomeView } from './HomeView'
import { queueMetadataExtraction } from './importer'
import { LibraryNotices, useLibraryUnavailable } from './LibraryNotices'
import { RemovedRead } from './RemovedRead'
import { keepUnchanged, useLibrary } from './library-store'
import { SearchView } from './SearchView'
import { SettingsPage } from './SettingsPage'
import { StoreView } from './StoreView'
import { BOOK_DRAG_TYPE, Sidebar } from './Sidebar'
import { UpdateBar } from './UpdateBar'

/** The pages of books that show a selection: All, Want to read, Finished and the collections. */
function selectsBooks(section: SectionId): boolean {
  return !['home', 'search', 'store', 'settings'].includes(section)
}

function useLibrarySync(): void {
  useEffect(() => {
    let disposed = false
    void window.folio.getLibrary().then((state) => {
      if (disposed) return
      useAppStore.getState().setSettings(state.settings)
      useLibrary.setState({
        books: state.books,
        removedRead: state.removedRead,
        collections: state.collections,
        stats: state.stats,
        userName: state.userName,
        loaded: true
      })
    })
    const offLib = window.folio.onLibraryChanged((state) => {
      useLibrary.setState((s) => ({
        books: keepUnchanged(s.books, state.books),
        removedRead: state.removedRead,
        collections: state.collections,
        stats: state.stats,
        userName: state.userName,
        selection: s.selection.filter((id) => state.books.some((b) => b.id === id))
      }))
      useAppStore.getState().setSettings(state.settings)
    })
    // a page turned in a reader: only that book changes
    const offProgress = window.folio.onBookProgress((id, progress) => {
      useLibrary.setState((s) => {
        const i = s.books.findIndex((b) => b.id === id)
        if (i < 0 || s.books[i].progress === progress) return s
        const books = [...s.books]
        books[i] = { ...books[i], progress }
        return { books }
      })
    })
    // reading time added (every 15 s of reading): the goals and statistics change, not the books
    const offStats = window.folio.onStatsChanged((stats) => useLibrary.setState({ stats }))
    const offSettings = window.folio.onSettingsChanged((settings) => useAppStore.getState().setSettings(settings))
    const offOpenSettings = window.folio.onOpenSettings(() => useLibrary.getState().setSection('settings'))
    return () => {
      disposed = true
      offLib()
      offProgress()
      offStats()
      offSettings()
      offOpenSettings()
    }
  }, [])
}

/** The search box in the title bar; typing shows the Search page. */
function TitleBarSearch(): React.JSX.Element {
  const t = useT()
  const query = useLibrary((s) => s.query)
  const setQuery = (value: string): void => {
    const { section, setSection } = useLibrary.getState()
    if (section !== 'search') setSection('search')
    useLibrary.getState().setQuery(value)
  }
  return (
    <div className="search-field titlebar-search">
      <input
        id="library-search"
        type="search"
        value={query}
        placeholder={t('searchLibraryPlaceholder')}
        aria-label={t('searchNav')}
        spellCheck={false}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && query) {
            e.stopPropagation()
            setQuery('')
          } else if ((e.key === 'ArrowDown' || e.key === 'Enter') && !e.nativeEvent.isComposing) {
            // on to the first result, whose keys are those of any shelf
            const first = document.querySelector<HTMLElement>('.search-view .book-tile, .search-view .store-tile')
            if (!first) return
            e.preventDefault()
            first.focus()
          }
        }}
      />
      {query && (
        <button className="clear" aria-label={t('close')} onClick={() => setQuery('')}>
          <IconX />
        </button>
      )}
      <span className="search-icon">
        <IconSearch />
      </span>
    </div>
  )
}

export default function LibraryApp(): React.JSX.Element {
  useLibrarySync()
  const t = useT()
  const dark = useLibraryDark()
  const settings = useAppStore((s) => s.settings)
  const { books, removedRead, collections, section, query, loaded, importing, kind } = useLibrary()
  const [fileDrag, setFileDrag] = useState(false)
  const page = useRef<HTMLDivElement>(null)

  // (the pages of the library share what scrolls them: each opens at its top, not as far down as the last was)
  useLayoutEffect(() => {
    page.current?.scrollTo(0, 0)
  }, [section, query])

  useEffect(() => {
    document.documentElement.dataset.appearance = dark ? 'dark' : 'light'
    // the caption buttons follow the app theme (the window colour shows only without Mica)
    window.folio.setTitleBarColors(dark ? { color: '#23211f', symbolColor: '#ece6dc' } : { color: '#eeeae4', symbolColor: '#2f2b28' })
  }, [dark])

  useEffect(() => {
    // the taskbar shows the window title: 頁頁 in Chinese, Pagewell in English
    document.title = t('appName')
  }, [t])

  useEffect(() => {
    queueMetadataExtraction(books)
  }, [books])

  // Files opened with Pagewell that it could not add: says why, as an import here does. Asked
  // for once the library is in (and its language known), and whenever there is more to say.
  useEffect(() => {
    if (!loaded) return
    const tell = (): void => void window.folio.takeOpenReports().then((reports) => reportOpened(reports, t))
    tell()
    return window.folio.onOpenReport(tell)
  }, [loaded, t])

  // Keep the selected section valid when a collection disappears.
  useEffect(() => {
    const cid = collectionIdOf(section)
    if (cid && loaded && !collections.some((c) => c.id === cid)) useLibrary.getState().setSection('all')
  }, [collections, section, loaded])

  const sort: LibrarySort = settings.librarySort
  // All can show one kind of book, when the library has more than one
  const kinds = useMemo(() => kindsIn(books), [books])
  const shownKind = section === 'all' && kind && kinds.includes(kind) ? kind : undefined
  const oneForm = useOneForm(query)
  const visible = useMemo(
    () => booksForSection(books, collections, section, query, sort, sortLocale(settings.language), shownKind, oneForm),
    [books, collections, section, query, sort, settings.language, shownKind, oneForm]
  )

  const title = useMemo(() => {
    const cid = collectionIdOf(section)
    if (cid) return collections.find((c) => c.id === cid)?.name ?? ''
    const map: Record<string, Parameters<typeof t>[0]> = {
      home: 'home',
      all: 'all',
      want: 'wantToRead',
      finished: 'finished',
      search: 'searchNav',
      store: 'freeBooks',
      settings: 'settingsTitle'
    }
    return t(map[section] ?? 'all')
  }, [section, collections, t])

  // Keyboard shortcuts for the library window. A layout effect: they work from the
  // first frame the page shows, not after it (a passive effect left a gap after
  // paint, and a shortcut pressed as the window appeared was lost).
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement
      // dialogs own the keyboard
      if (document.querySelector('.dialog-backdrop')) return
      const typing = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT'
      // Enter and Delete act on the selected books only from the page itself: on a button
      // or a menu they are that control's (a book's own keys are handled on the book)
      const onPage = !e.defaultPrevented && !isMenuOpen() && (target === document.body || target === document.documentElement)
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl && e.key.toLowerCase() === 'q') {
        e.preventDefault()
        window.folio.quit()
      } else if (ctrl && e.key === ',') {
        e.preventDefault()
        useLibrary.getState().setSection('settings')
      } else if (ctrl && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        void newCollection(t).then((id) => id && useLibrary.getState().setSection(`collection:${id}`))
      } else if (ctrl && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        void addBooksViaDialog(t)
      } else if (ctrl && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        const input = document.getElementById('library-search') as HTMLInputElement | null
        input?.focus()
        input?.select()
      } else if (!typing && ctrl && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        // only a page that shows its selection selects all (Home shows none)
        if (selectsBooks(useLibrary.getState().section)) useLibrary.getState().setSelection(visible.map((b) => b.id))
      } else if (onPage && (e.key === 'Delete' || e.key === 'Backspace')) {
        const { selection } = useLibrary.getState()
        if (selection.length) void removeBooksWithConfirm(books.filter((b) => selection.includes(b.id)), t)
      } else if (onPage && e.key === 'Enter') {
        const { selection } = useLibrary.getState()
        for (const id of selection.slice(0, 5)) void window.folio.openBook(id)
      } else if (!typing && !e.defaultPrevented && e.key === 'Escape') {
        const { selection, setSelection } = useLibrary.getState()
        if (!selection.length && target.closest('.search-view')) document.getElementById('library-search')?.focus()
        else setSelection([])
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [t, visible, books])

  // Drag & drop files from Explorer.
  useEffect(() => {
    let depth = 0
    const hasFiles = (e: DragEvent): boolean =>
      !!e.dataTransfer && [...e.dataTransfer.types].includes('Files') && ![...e.dataTransfer.types].includes(BOOK_DRAG_TYPE)
    const onEnter = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      depth++
      setFileDrag(true)
    }
    const onLeave = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (!depth) setFileDrag(false)
    }
    const onOver = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      e.preventDefault()
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'
    }
    const onDrop = (e: DragEvent): void => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setFileDrag(false)
      const paths = [...(e.dataTransfer?.files ?? [])].map((f) => window.folio.pathForFile(f)).filter(Boolean)
      void importPaths(paths, t)
    }
    window.addEventListener('dragenter', onEnter)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('dragover', onOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragenter', onEnter)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('dragover', onOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [t])

  const viewMenu = (el: HTMLElement): void => {
    const item = (key: LibraryViewMode, label: string): MenuItem => ({
      label,
      checked: settings.libraryView === key,
      onSelect: () => void updateSettings({ libraryView: key })
    })
    openMenuBelow(el, [item('grid', t('viewGrid')), item('list', t('viewList'))])
  }

  const sortMenu = (el: HTMLElement): void => {
    const item = (key: LibrarySort, label: string): MenuItem => ({
      label,
      checked: sort === key,
      onSelect: () => void updateSettings({ librarySort: key })
    })
    openMenuBelow(el, [
      item('recent', t('sortRecent')),
      item('title', t('sortTitle')),
      item('author', t('sortAuthor')),
      item('manual', t('sortManual'))
    ])
  }

  const isHome = section === 'home'
  const isLibraryPage = !isHome && !['search', 'store', 'settings'].includes(section)
  const reorderable = sort === 'manual' && section === 'all' && !query && !shownKind
  const emptyLibrary = loaded && books.length === 0
  // the sync folder is away, or library.json couldn't be read: no "your library is empty"
  const unavailable = useLibraryUnavailable()

  let content: React.ReactNode
  if (section === 'settings') {
    content = <SettingsPage />
  } else if (section === 'search') {
    content = <SearchView />
  } else if (section === 'store') {
    content = <StoreView />
  } else if (emptyLibrary && unavailable) {
    content = <div className="empty-state fill">{unavailable === 'sync' && <p>{t('syncEmptyHint')}</p>}</div>
  } else if (section === 'finished' && (visible.length || removedRead.length)) {
    content =
      settings.libraryView === 'list' ? (
        <>
          {visible.length > 0 && <BookList books={visible} lang={settings.language} />}
          <RemovedRead books={[...removedRead].sort(latestFinishedFirst)} />
        </>
      ) : (
        <div className="timeline">
          {finishedTimeline(visible, removedRead).map((group) => (
            <section key={group.year} className="section timeline-year">
              <div className="section-header">
                <h2>{group.year ?? t('readBefore')}</h2>
              </div>
              {group.books.length > 0 && <BookGrid books={group.books} sort={sort} reorderable={false} finishedShelf />}
              <RemovedRead books={group.removed} year={group.year} />
            </section>
          ))}
        </div>
      )
  } else if (emptyLibrary) {
    content = <EmptyLibrary />
  } else if (isHome) {
    content = <HomeView books={books} />
  } else if (!visible.length) {
    content = query ? (
      <div className="empty-state fill">
        <p>{t('noResults')}</p>
      </div>
    ) : (
      <EmptyPage section={section} books={books} />
    )
  } else if (settings.libraryView === 'list') {
    content = <BookList books={visible} lang={settings.language} />
  } else {
    content = <BookGrid books={visible} sort={sort} reorderable={reorderable} />
  }

  return (
    <div className="library-root">
      <header className="app-titlebar drag">
        <div className="app-titlebar-brand">
          <img src={appIcon} alt="" width={16} height={16} />
          <span className="app-name">{t('appName')}</span>
        </div>
        <TitleBarSearch />
      </header>
      <div className="lib-body">
        <Sidebar />
        <main className="lib-layer">
          <div className="lib-content" ref={page} onClick={(e) => e.target === e.currentTarget && useLibrary.getState().setSelection([])}>
            <LibraryNotices />
            {/* Settings shows the new version in its own card */}
            {section !== 'settings' && <UpdateBar />}
            <div className="page-header">
              <h1 className="page-title">{title}</h1>
              {(isHome || isLibraryPage) && !emptyLibrary && (
                <div className="command-bar" role="toolbar">
                  {/* the page's main action, in the accent colour */}
                  <button className="btn accent" onClick={() => void addBooksViaDialog(t)}>
                    <IconPlus />
                    <span>{t('addBooksShort')}</span>
                  </button>
                  {isLibraryPage && (
                    <>
                      <button
                        className="btn subtle"
                        aria-haspopup="menu"
                        aria-label={t('viewAs')}
                        onClick={(e) => viewMenu(e.currentTarget)}
                      >
                        {settings.libraryView === 'list' ? <IconList /> : <IconGrid />}
                        <span>{t('viewAs')}</span>
                        <IconChevronDown className="chevron" />
                      </button>
                      <button
                        className="btn subtle"
                        aria-haspopup="menu"
                        aria-label={t('sortBy')}
                        onClick={(e) => sortMenu(e.currentTarget)}
                      >
                        <IconSort />
                        <span>{t('sortBy')}</span>
                        <IconChevronDown className="chevron" />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
            {section === 'all' && !emptyLibrary && kinds.length > 1 && (
              <ChipGroup
                label={t('showKind')}
                value={shownKind ?? 'all'}
                options={[{ key: 'all', label: t('kindAll') }, ...kinds.map((k) => ({ key: k, label: t(k) }))]}
                onChange={(k) => useLibrary.getState().setKind(k === 'all' ? null : k)}
              />
            )}
            {content}
          </div>
        </main>
      </div>
      {fileDrag && (
        <div className="file-drop-overlay">
          <div className="file-drop-card">
            <IconDownload />
            <span>{t('dropHere')}</span>
          </div>
        </div>
      )}
      {importing && (
        <div className="importing-pill" role="status">
          <div className="spinner small" />
          {t('importing')}
        </div>
      )}
      <MenuHost />
      <DialogHost />
      <SyncCopyDialog />
      <BookInfoDialogHost />
    </div>
  )
}
