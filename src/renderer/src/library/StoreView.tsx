import { useEffect, useRef, useState } from 'react'
import { GUTENBERG_WAIT_MS, gutenbergMirror } from '@shared/gutenberg-mirror'
import { bookLanguageName } from '@shared/language'
import { GeneratedCover } from '../components/BookCover'
import { CardRow } from '../components/CardRow'
import { showToast } from '../components/Dialogs'
import { IconHeadphones, IconX } from '../components/Icons'
import { useAppStore, useT } from '../lib/app-store'
import { classicStoreItems } from '../lib/classics'
import { gutenbergBooks, librivoxBooks, StoreItem } from '../lib/catalog'
import type { I18nKey } from '../lib/i18n'
import { openBook } from './actions'
import { useLibrary } from './library-store'

interface ShelfDef {
  /** cache key and DOM id */
  key: string
  title: I18nKey
  sub: I18nKey
  /** listed in the app, not fetched: never cached, so it follows the interface language */
  local?: boolean
  load(): Promise<StoreItem[]>
}

const BOOK_SHELVES: ShelfDef[] = [
  { key: 'gutenberg-popular', title: 'shelfPopular', sub: 'shelfPopularSub', load: () => gutenbergBooks('sort=popular') },
  // listed in the app: shows at once, in the interface's characters, with drawn covers
  {
    key: 'gutenberg-zh',
    title: 'shelfChinese',
    sub: 'shelfChineseSub',
    local: true,
    load: async () => classicStoreItems(useAppStore.getState().settings.language === 'zh-CN' ? 'hans' : 'hant')
  },
  { key: 'gutenberg-adventure', title: 'shelfAdventure', sub: 'shelfAdventureSub', load: () => gutenbergBooks('topic=adventure&sort=popular') },
  { key: 'gutenberg-children', title: 'shelfChildren', sub: 'shelfChildrenSub', load: () => gutenbergBooks('topic=children&sort=popular') },
  { key: 'gutenberg-poetry', title: 'shelfPoetry', sub: 'shelfPoetrySub', load: () => gutenbergBooks('topic=poetry&sort=popular') }
]

const AUDIO_SHELVES: ShelfDef[] = [
  { key: 'librivox-classics', title: 'shelfAudioClassics', sub: 'shelfAudioClassicsSub', load: () => librivoxBooks('limit=18') },
  {
    key: 'librivox-new',
    title: 'shelfAudioNew',
    sub: 'shelfAudioNewSub',
    load: () => librivoxBooks(`limit=18&since=${Math.floor(Date.now() / 1000) - 120 * 86400}`)
  },
  { key: 'librivox-more', title: 'shelfAudioMore', sub: 'shelfAudioMoreSub', load: () => librivoxBooks('limit=18&offset=60') }
]

// Results are cached for the session so switching pages is instant.
const cache = new Map<string, Promise<StoreItem[]>>()
function cachedLoad(def: ShelfDef): Promise<StoreItem[]> {
  if (def.local) return def.load()
  let p = cache.get(def.key)
  if (!p) {
    p = def.load().catch((err) => {
      cache.delete(def.key)
      throw err
    })
    cache.set(def.key, p)
  }
  return p
}

export function StoreCover({ item }: { item: StoreItem }): React.JSX.Element {
  // www.gutenberg.org first, then Project Gutenberg's mirror, then a generated cover
  const [src, setSrc] = useState(item.coverUrl)
  const img = useRef<HTMLImageElement>(null)
  useEffect(() => setSrc(item.coverUrl), [item.coverUrl])
  const onError = (): void => {
    const mirror = src && src === item.coverUrl ? gutenbergMirror(src) : null
    setSrc(mirror ?? undefined)
  }
  // a www.gutenberg.org that is down can leave the request unanswered: no error ever comes
  const mirror = src ? gutenbergMirror(src) : null
  useEffect(() => {
    if (!mirror) return
    const timer = window.setTimeout(() => {
      const shown = img.current?.complete && img.current.naturalWidth > 0
      if (!shown) setSrc(mirror)
    }, GUTENBERG_WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [mirror])
  return (
    <div className={`book-cover store-cover ${item.kind === 'audiobook' ? 'is-audio' : 'is-book'}`}>
      {src ? (
        <img ref={img} src={src} alt={item.title} draggable={false} onError={onError} />
      ) : (
        <GeneratedCover title={item.title} author={item.author} format={item.kind === 'audiobook' ? 'audio' : 'epub'} />
      )}
    </div>
  )
}

/** A catalogue card: cover, title and author. */
export function StoreTile({ item, onOpen }: { item: StoreItem; onOpen(item: StoreItem): void }): React.JSX.Element {
  return (
    <button className={`store-tile ${item.kind === 'audiobook' ? 'is-audio' : 'is-book'}`} onClick={() => onOpen(item)} title={item.title}>
      <div className="store-tile-cover">
        <StoreCover item={item} />
      </div>
      <div className="store-tile-title">{item.title}</div>
      <div className="store-tile-author">{item.author}</div>
    </button>
  )
}

function StoreShelf({ def, onOpen }: { def: ShelfDef; onOpen(item: StoreItem): void }): React.JSX.Element | null {
  const t = useT()
  const [items, setItems] = useState<StoreItem[] | null>(null)
  const [error, setError] = useState(false)
  const load = (): void => {
    setError(false)
    cachedLoad(def)
      .then(setItems)
      .catch(() => setError(true))
  }
  useEffect(load, [def])
  if (items && !items.length) return null
  return (
    <section className="section store-shelf" data-shelf={def.key}>
      <div className="section-header">
        <h2>{t(def.title)}</h2>
        <p>{t(def.sub)}</p>
      </div>
      {error ? (
        <div className="store-message">
          {t('storeError')}
          <button className="btn" onClick={load}>
            {t('retry')}
          </button>
        </div>
      ) : !items ? (
        <div className="store-message">
          <div className="spinner small" />
          {t('loadingStore')}
        </div>
      ) : (
        <CardRow>
          {items.map((item) => (
            <StoreTile key={item.source} item={item} onOpen={onOpen} />
          ))}
        </CardRow>
      )}
    </section>
  )
}

/** Details of a catalogue book: Get / Sample / Open. */
export function StoreDetail({ item, onClose }: { item: StoreItem; onClose(): void }): React.JSX.Element {
  const t = useT()
  const language = useAppStore((s) => s.settings.language)
  const owned = useLibrary((s) => s.books.find((b) => b.source === item.source))
  const [busy, setBusy] = useState<null | number>(null)

  useEffect(() => {
    const off = window.folio.onStoreProgress((source, fraction) => {
      if (source === item.source) setBusy(fraction)
    })
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      off()
      window.removeEventListener('keydown', onKey)
    }
  }, [item.source, onClose])

  const get = async (sample: boolean): Promise<void> => {
    setBusy(-1)
    try {
      const res = await window.folio.storeGet({
        kind: item.kind,
        source: item.source,
        title: item.title,
        author: item.author,
        coverUrl: item.coverUrl,
        url: item.epubUrl,
        sample,
        tracks: item.tracks
      })
      showToast(sample ? t('addedSample') : t('addedToLibrary'))
      if (item.kind === 'audiobook') openBook(res.book.id)
    } catch (err) {
      console.error(err)
      showToast(t('storeError'))
    } finally {
      setBusy(null)
    }
  }

  const progress = busy !== null ? (busy >= 0 ? `${Math.round(busy * 100)}%` : t('loadingStore')) : null
  const meta = [bookLanguageName(item.language, language), item.durationText, item.downloads ? t('downloadsN', { n: item.downloads.toLocaleString() }) : '', t('publicDomain')]

  return (
    <div className="dialog-backdrop store-sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="store-sheet" role="dialog" aria-label={item.title}>
        <button className="store-sheet-close btn subtle icon" aria-label={t('close')} onClick={onClose}>
          <IconX />
        </button>
        <div className="store-sheet-main">
          <div className="store-sheet-cover">
            <StoreCover item={item} />
          </div>
          <div className="store-sheet-info">
            <h2 className="store-sheet-title">{item.title}</h2>
            <div className="store-sheet-author">{item.author || t('unknownAuthor')}</div>
            <div className="store-sheet-meta">
              {item.kind === 'audiobook' && <IconHeadphones />}
              {meta.filter(Boolean).join(t('listSeparator'))}
            </div>
            <div className="store-actions">
              {owned ? (
                <>
                  <button className="btn accent store-get" onClick={() => openBook(owned.id)}>
                    {t('open')}
                  </button>
                  {owned.sample && (
                    <button className="btn store-get secondary" disabled={busy !== null} onClick={() => void get(false)}>
                      {t('getFullBook')}
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button className="btn accent store-get" data-testid="store-get" disabled={busy !== null} onClick={() => void get(false)}>
                    {progress ?? t('getFree')}
                  </button>
                  {item.kind === 'ebook' && (
                    <button className="btn store-get secondary" disabled={busy !== null} onClick={() => void get(true)}>
                      {t('getSample')}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
        {item.description && <p className="store-sheet-desc">{item.description}</p>}
        {item.subjects.length > 0 && (
          <div className="store-chips">
            {item.subjects.map((s) => (
              <span key={s} className="store-chip">
                {s}
              </span>
            ))}
          </div>
        )}
        {item.tracks && (
          <div className="store-tracks">
            <div className="store-tracks-head">{t('chaptersN', { n: item.tracks.length })}</div>
            {item.tracks.slice(0, 8).map((tr, i) => (
              <div key={i} className="store-track">
                {tr.title}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/** Free books (Project Gutenberg) / free audiobooks (LibriVox). */
export function StoreView({ kind }: { kind: 'books' | 'audio' }): React.JSX.Element {
  const t = useT()
  const [selected, setSelected] = useState<StoreItem | null>(null)
  const shelves = kind === 'books' ? BOOK_SHELVES : AUDIO_SHELVES
  return (
    <div className="store-view">
      <p className="page-description">{t(kind === 'books' ? 'storeSubBooks' : 'storeSubAudio')}</p>
      {shelves.map((def) => (
        <StoreShelf key={def.key} def={def} onOpen={setSelected} />
      ))}
      {selected && <StoreDetail item={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}
