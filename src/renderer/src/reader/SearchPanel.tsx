import { RefObject, useEffect, useMemo, useRef, useState } from 'react'
import { Popover } from '../components/Popover'
import { IconSearch, IconX } from '../components/Icons'
import { useT } from '../lib/app-store'
import type { SearchResult } from './engine/types'
import { namedPages } from './pages'
import { getEngine, isPdf, recordJump, setPanel, useReader } from './reader-store'

let controller: AbortController | null = null
let clearTimer: ReturnType<typeof setTimeout> | null = null

export function runSearch(query: string): void {
  controller?.abort()
  const q = query.trim()
  useReader.setState({ searchQuery: query, searchResults: [], activeResultId: null, searchDone: false, searchUnread: 0 })
  const engine = getEngine()
  if (!engine || !q) {
    useReader.setState({ searching: false })
    return
  }
  const ctrl = new AbortController()
  controller = ctrl
  useReader.setState({ searching: true })
  void engine
    .search(q, (results) => {
      if (!ctrl.signal.aborted) useReader.setState({ searchResults: results })
    }, ctrl.signal)
    .catch((err) => {
      console.error('The search failed', err)
      return 1
    })
    .then((searchUnread) => {
      if (!ctrl.signal.aborted) useReader.setState({ searchUnread })
    })
    .finally(() => {
      if (!ctrl.signal.aborted) useReader.setState({ searching: false, searchDone: true })
    })
}

export function stopSearch(): void {
  controller?.abort()
  controller = null
  getEngine()?.clearSearchHighlight()
  useReader.setState({ searching: false, activeResultId: null })
}

function Excerpt({ r }: { r: SearchResult }): React.JSX.Element {
  if (!r.matchLength) return <>{r.excerpt}</>
  return (
    <>
      {r.excerpt.slice(0, r.matchIndex)}
      <mark>{r.excerpt.slice(r.matchIndex, r.matchIndex + r.matchLength)}</mark>
      {r.excerpt.slice(r.matchIndex + r.matchLength)}
    </>
  )
}

/** A PDF whose pages are pictures of pages: that a word isn't found there says nothing of the book. */
function isScan(): boolean {
  const engine = getEngine()
  return isPdf(engine) && engine.textless
}

/** How far the panel stands from the side of the window it has moved to. */
const ASIDE = 24

/** Where the panel goes so as not to lie over words found: the side of the window they aren't at, if it fits there. */
function sideClearOf(words: DOMRect, panel: DOMRect): 'left' | 'right' | null {
  const over = (left: number): boolean => words.left < left + panel.width && words.right > left && words.top < panel.bottom && words.bottom > panel.top
  if (!over(panel.left)) return null
  if (!over(ASIDE)) return 'left'
  return over(window.innerWidth - ASIDE - panel.width) ? null : 'right'
}

export function SearchPanel({ anchorRef }: { anchorRef: RefObject<HTMLElement | null> }): React.JSX.Element {
  const t = useT()
  const query = useReader((s) => s.searchQuery)
  const results = useReader((s) => s.searchResults)
  const searching = useReader((s) => s.searching)
  const done = useReader((s) => s.searchDone)
  const unread = useReader((s) => s.searchUnread)
  const activeId = useReader((s) => s.activeResultId)
  const kind = useReader((s) => s.engineKind)
  // a comic's pages are pictures: there are only page numbers to go to
  const comic = useReader((s) => s.book?.format === 'comic')
  const inputRef = useRef<HTMLInputElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
    return () => {
      if (timer.current) clearTimeout(timer.current)
    }
  }, [])

  const onChange = (value: string): void => {
    useReader.setState({ searchQuery: value })
    if (timer.current) clearTimeout(timer.current)
    if (comic) return
    const q = value.trim()
    // CJK queries are meaningful from one character, Latin from two.
    const minLen = /[぀-ヿ㐀-鿿가-힣]/.test(q) ? 1 : 2
    if (q.length >= minLen) timer.current = setTimeout(() => runSearch(value), 350)
    else {
      stopSearch()
      // (what was found is for other words)
      useReader.setState({ searchResults: [], searchDone: false, searchUnread: 0 })
    }
  }

  // What is gone to can be under the panel, which stands over half of a spread: it moves over
  // to the other side then, and stays there
  const [side, setSide] = useState<'left' | 'right' | null>(null)
  const place = useMemo(
    () =>
      side
        ? (el: HTMLElement) => ({
            left: side === 'left' ? ASIDE : window.innerWidth - ASIDE - el.offsetWidth,
            top: Math.round((anchorRef.current?.getBoundingClientRect().bottom ?? 40) + 14)
          })
        : undefined,
    [side, anchorRef]
  )
  const open = async (r: SearchResult): Promise<void> => {
    recordJump()
    useReader.setState({ activeResultId: r.id })
    const engine = getEngine()
    await engine?.showSearchResult(r)
    // (a PDF's page marks its words as it is drawn)
    for (let tries = 0; tries < 20 && getEngine() === engine && useReader.getState().activeResultId === r.id; tries++) {
      const words = engine?.foundWords()
      const panel = document.getElementById('search-panel')?.getBoundingClientRect()
      if (!panel) return
      if (words) {
        const to = sideClearOf(words, panel)
        if (to) setSide(to)
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
  }

  // The search field also accepts a page number, up to the book's pages once they are counted
  // (as the footer names them): an estimate is no page to go to, in a book too long to count,
  // or one whose pages are being counted, in a new layout or the scrolling view
  const totalPages = useReader((s) => (s.relocation ? namedPages(s.relocation).total : undefined)) ?? 0
  const pageNum = /^\d{1,5}$/.test(query.trim()) ? parseInt(query.trim(), 10) : NaN
  const pageQuery = totalPages > 0 && pageNum >= 1 && pageNum <= totalPages ? pageNum : null
  const goToPage = (page: number): void => {
    recordJump()
    void getEngine()?.goToPage(page)
    setPanel(null)
  }

  let status = ''
  if (comic) status = query.trim() && pageQuery === null ? t('comicNoText', { n: totalPages }) : ''
  else if (searching && !results.length) status = t('searching')
  else if (done && !results.length && query.trim()) status = isScan() ? t('pdfNoText') : t('noMatches', { q: query.trim() })
  else if (results.length) status = results.length >= 1000 ? t('resultsCountMore', { n: 1000 }) : results.length === 1 ? t('resultsCountOne') : t('resultsCount', { n: results.length })

  return (
    <Popover
      anchorRef={anchorRef}
      onClose={() => {
        setPanel(null)
        // Let the found word stay visible briefly, then fade it.
        if (clearTimer) clearTimeout(clearTimer)
        clearTimer = setTimeout(() => {
          if (useReader.getState().panel !== 'search') getEngine()?.clearSearchHighlight()
        }, 2500)
      }}
      width={360}
      className={`search-panel${side ? ' aside' : ''}`}
      place={place}
      id="search-panel"
      takeFocus
      label={t('search')}
    >
      <div className="panel-head">
        <div className="search-field">
          <IconSearch />
          <input
            ref={inputRef}
            type="search"
            placeholder={t(comic ? 'goToPagePlaceholder' : 'searchBookPlaceholder')}
            value={query}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              if (timer.current) clearTimeout(timer.current)
              // (what it finds as text is listed by itself, a moment after the number is typed)
              if (pageQuery !== null) goToPage(pageQuery)
              else if (!comic) runSearch(query)
            }}
          />
          {query && (
            <button
              className="clear"
              aria-label={t('clearAction')}
              title={t('clearAction')}
              onClick={() => {
                onChange('')
                inputRef.current?.focus()
              }}
            >
              <IconX />
            </button>
          )}
        </div>
        {done && unread > 0 && !comic && <div className="search-status search-unread">{unread === 1 ? t('searchUnreadOne') : t('searchUnread', { n: unread })}</div>}
        {status && (
          <div className="search-status">
            {searching && results.length > 0 && <div className="spinner tiny" />}
            {status}
          </div>
        )}
      </div>
      {pageQuery !== null && (
        <div className="search-goto">
          <button
            className="result-row goto-row"
            onClick={() => goToPage(pageQuery)}
          >
            <div className="result-excerpt">{t('goToPage', { n: pageQuery })}</div>
          </button>
        </div>
      )}
      {results.length > 0 && (
        <div className="panel-scroll search-results">
          {results.map((r) => (
            <button key={r.id} className={`result-row${activeId === r.id ? ' active' : ''}`} onClick={() => void open(r)}>
              <div className="result-meta">
                <span className="result-chapter">{r.chapter ?? ''}</span>
                {r.page ? <span className="result-page">{kind === 'pdf' ? t('pageN', { n: r.page }) : r.page}</span> : null}
              </div>
              <div className="result-excerpt">
                <Excerpt r={r} />
              </div>
            </button>
          ))}
        </div>
      )}
    </Popover>
  )
}
