import { RefObject, useEffect, useRef } from 'react'
import { Popover } from '../components/Popover'
import { IconSearch, IconX } from '../components/Icons'
import { useT } from '../lib/app-store'
import type { SearchResult } from './engine/types'
import { getEngine, recordJump, setPanel, useReader } from './reader-store'

let controller: AbortController | null = null
let clearTimer: ReturnType<typeof setTimeout> | null = null

export function runSearch(query: string): void {
  controller?.abort()
  const q = query.trim()
  useReader.setState({ searchQuery: query, searchResults: [], activeResultId: null, searchDone: false })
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

export function SearchPanel({ anchorRef }: { anchorRef: RefObject<HTMLElement | null> }): React.JSX.Element {
  const t = useT()
  const query = useReader((s) => s.searchQuery)
  const results = useReader((s) => s.searchResults)
  const searching = useReader((s) => s.searching)
  const done = useReader((s) => s.searchDone)
  const activeId = useReader((s) => s.activeResultId)
  const kind = useReader((s) => s.engineKind)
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
    const q = value.trim()
    // CJK queries are meaningful from one character, Latin from two.
    const minLen = /[぀-ヿ㐀-鿿가-힣]/.test(q) ? 1 : 2
    if (q.length >= minLen) timer.current = setTimeout(() => runSearch(value), 350)
    else stopSearch()
  }

  const open = (r: SearchResult): void => {
    recordJump()
    useReader.setState({ activeResultId: r.id })
    void getEngine()?.showSearchResult(r, query.trim())
  }

  // The search field also accepts a page number (up to the page count, as it becomes known:
  // the panel follows it, as the reader doesn't redraw at every turn).
  const shownTotal = useReader((s) => s.relocation?.totalPages)
  const engineTotal = (getEngine() as unknown as { totalPages?: number } | null)?.totalPages ?? 0
  const totalPages = shownTotal || engineTotal
  const pageNum = /^\d{1,5}$/.test(query.trim()) ? parseInt(query.trim(), 10) : NaN
  // a book too long to count its pages has no page numbers to go to (they would be estimates)
  const uncounted = useReader((s) => !!s.relocation?.tooLongToCount)
  // only offer "Go to Page" once the book's page count is known
  const pageQuery = !uncounted && totalPages > 0 && pageNum >= 1 && pageNum <= totalPages ? pageNum : null

  let status = ''
  if (searching && !results.length) status = t('searching')
  else if (done && !results.length && query.trim()) status = t('noMatches', { q: query.trim() })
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
      className="search-panel"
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
            placeholder={t('searchBookPlaceholder')}
            value={query}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (timer.current) clearTimeout(timer.current)
                runSearch(query)
              }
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
            onClick={() => {
              recordJump()
              void getEngine()?.goToPage(pageQuery)
              setPanel(null)
            }}
          >
            <div className="result-excerpt">{t('goToPage', { n: pageQuery })}</div>
          </button>
        </div>
      )}
      {results.length > 0 && (
        <div className="panel-scroll search-results">
          {results.map((r) => (
            <button key={r.id} className={`result-row${activeId === r.id ? ' active' : ''}`} onClick={() => open(r)}>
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
