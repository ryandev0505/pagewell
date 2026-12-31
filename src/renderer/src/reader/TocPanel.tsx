import { RefObject, useEffect, useRef, useState } from 'react'
import type { Bookmark } from '@shared/types'
import { Popover } from '../components/Popover'
import { IconBookmark, IconX } from '../components/Icons'
import { useT } from '../lib/app-store'
import { inBookOrder } from '../lib/book-order'
import type { TocItem } from './engine/types'
import { getEngine, isNotFound, isPdf, recordJump, removeBookmark, setPanel, useReader } from './reader-store'

type Tab = 'toc' | 'thumbs'

/** The deepest level of the contents that is set in further than the one above it: the rest keep their width. */
const DEEPEST_INDENT = 5

function TocRows({ items, currentId }: { items: TocItem[]; currentId?: string }): React.JSX.Element {
  return (
    <>
      {items.map((item) => (
        <div key={item.id}>
          <button
            className={`toc-row${item.id === currentId ? ' current' : ''}`}
            style={{ paddingLeft: 14 + Math.min(item.level, DEEPEST_INDENT) * 16 }}
            data-current={item.id === currentId || undefined}
            onClick={() => {
              recordJump()
              void getEngine()?.goToToc(item)
              setPanel(null)
            }}
          >
            <span className={`toc-label${item.level === 0 ? ' top' : ''}`}>{item.label}</span>
            {item.page ? <span className="toc-page">{item.page}</span> : null}
          </button>
          {item.children.length > 0 && <TocRows items={item.children} currentId={currentId} />}
        </div>
      ))}
    </>
  )
}

function Thumbnail({ page, current }: { page: number; current: boolean }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const boxRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const box = boxRef.current
    if (!box) return
    let done = false
    const io = new IntersectionObserver((entries) => {
      if (done || !entries.some((e) => e.isIntersecting)) return
      done = true
      const engine = getEngine()
      if (isPdf(engine) && ref.current) void engine.renderThumbnail(page, ref.current, 118)
      io.disconnect()
    })
    io.observe(box)
    return () => io.disconnect()
  }, [page])
  return (
    <button
      ref={boxRef}
      className={`thumb${current ? ' current' : ''}`}
      data-current={current || undefined}
      onClick={() => {
        recordJump()
        void getEngine()?.goTo(String(page))
        setPanel(null)
      }}
    >
      <canvas ref={ref} width={118} height={152} />
      <span>{page}</span>
    </button>
  )
}

function ThumbnailGrid(): React.JSX.Element {
  const relocation = useReader((s) => s.relocation)
  const total = relocation?.totalPages ?? 0
  const current = relocation?.pageLeft ?? 1
  return (
    <div className="thumb-grid">
      {Array.from({ length: total }, (_, i) => (
        <Thumbnail key={i + 1} page={i + 1} current={i + 1 === current || i + 1 === relocation?.pageRight} />
      ))}
    </div>
  )
}

export function BookmarkList(): React.JSX.Element {
  const t = useT()
  const bookmarks = useReader((s) => s.data.bookmarks)
  useReader((s) => s.unread) // drawn again when more of them can't be told of (isNotFound)
  const kind = useReader((s) => s.engineKind)
  if (!bookmarks.length) {
    return (
      <div className="panel-empty">
        <IconBookmark />
        <strong>{t('noBookmarks')}</strong>
        <span>{t('noBookmarksHint')}</span>
      </div>
    )
  }
  const sorted = inBookOrder(bookmarks)
  // a book without chapters has its pages to name a place by; a comic's chapter is many pages,
  // with no words to tell them apart
  const pageOf = (b: Bookmark): string | undefined => (b.page ? t('pageN', { n: b.page }) : undefined)
  const under = (b: Bookmark): string | undefined => b.excerpt || (b.chapter && kind !== 'pdf' ? pageOf(b) : undefined)
  return (
    <div className="bm-list">
      {sorted.map((b) => (
        <div key={b.id} className="bm-row">
          <button
            className="bm-main"
            onClick={() => {
              recordJump()
              void getEngine()?.goTo(b.cfi ?? String(b.page))
            }}
          >
            <IconBookmark filled className="bm-icon" />
            <span className="bm-text">
              <span className="bm-chapter">{b.chapter || pageOf(b) || t('untitled')}</span>
              {under(b) && <span className="bm-excerpt">{under(b)}</span>}
              {isNotFound(b) && <span className="bm-lost">{t('wordsNotFound')}</span>}
            </span>
            <span className="bm-page">
              {kind === 'pdf' && b.chapter ? b.page : `${Math.round((b.progress ?? 0) * 100)}%`}
            </span>
          </button>
          <button className="bm-delete" title={t('removeBookmark')} onClick={() => removeBookmark(b.id)}>
            <IconX />
          </button>
        </div>
      ))}
    </div>
  )
}

export function TocPanel({ anchorRef }: { anchorRef: RefObject<HTMLElement | null> }): React.JSX.Element {
  const t = useT()
  const toc = useReader((s) => s.toc)
  const kind = useReader((s) => s.engineKind)
  const currentId = useReader((s) => s.relocation?.chapterId)
  const title = useReader((s) => s.shownTitle)
  const author = useReader((s) => s.shownAuthor)
  useReader((s) => s.relocation) // re-render when page numbers update
  const initialTab = useReader((s) => s.tocTab)
  const [tab, setTab] = useState<Tab>(kind === 'pdf' && (!toc.length || initialTab === 'thumbs') ? 'thumbs' : 'toc')
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = listRef.current?.querySelector('[data-current]')
    el?.scrollIntoView({ block: 'center' })
  }, [tab])

  const tabs: { key: Tab; label: string }[] = [
    { key: 'toc', label: t('contents') },
    ...(kind === 'pdf' ? [{ key: 'thumbs' as Tab, label: t('thumbnails') }] : [])
  ]

  return (
    <Popover
      anchorRef={anchorRef}
      onClose={() => setPanel(null)}
      width={360}
      className="toc-panel"
      id="toc-panel"
      takeFocus
      label={t('tableOfContents')}
      initialFocus="[data-current]"
    >
      <div className="panel-head">
        <div className="panel-book">
          <div className="panel-book-title">{title}</div>
          {author && <div className="panel-book-author">{author}</div>}
        </div>
        {tabs.length > 1 && (
          <div className="segmented panel-tabs">
            {tabs.map((tb) => (
              <button key={tb.key} className={tab === tb.key ? 'on' : ''} onClick={() => setTab(tb.key)}>
                {tb.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="panel-scroll" ref={listRef}>
        {tab === 'toc' &&
          (toc.length ? (
            <TocRows items={toc} currentId={currentId} />
          ) : (
            <div className="panel-empty">
              <span>{t('noToc')}</span>
            </div>
          ))}
        {tab === 'thumbs' && <ThumbnailGrid />}
      </div>
    </Popover>
  )
}
