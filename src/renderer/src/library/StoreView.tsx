import { useEffect, useRef, useState } from 'react'
import { GUTENBERG_WAIT_MS, gutenbergMirror } from '@shared/gutenberg-mirror'
import { bookLanguageName } from '@shared/language'
import { GeneratedCover, useCoverShifts } from '../components/BookCover'
import { CardRow } from '../components/CardRow'
import { ChipGroup } from '../components/ChipGroup'
import { useDialogFocus } from '../components/dialog-focus'
import { showToast } from '../components/Dialogs'
import { IconHeadphones, IconX } from '../components/Icons'
import { useAppStore, useT } from '../lib/app-store'
import type { Translate } from '../lib/app-store'
import { classicStoreItems } from '../lib/classics'
import { gutenbergBooks, librivoxBooks, ownedCopy, StoreItem } from '../lib/catalog'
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
  { key: 'gutenberg-popular', title: 'shelfPopular', sub: 'shelfPopularSub', load: () => gutenbergBooks() },
  // listed in the app: shows at once, in the interface's characters, with drawn covers
  {
    key: 'gutenberg-zh',
    title: 'shelfChinese',
    sub: 'shelfChineseSub',
    local: true,
    load: async () => classicStoreItems(useAppStore.getState().settings.language === 'zh-CN' ? 'hans' : 'hant')
  },
  { key: 'gutenberg-adventure', title: 'shelfAdventure', sub: 'shelfAdventureSub', load: () => gutenbergBooks('topic=adventure') },
  { key: 'gutenberg-children', title: 'shelfChildren', sub: 'shelfChildrenSub', load: () => gutenbergBooks('topic=children') },
  { key: 'gutenberg-poetry', title: 'shelfPoetry', sub: 'shelfPoetrySub', load: () => gutenbergBooks('topic=poetry') }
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

export function StoreCover({ item, shift }: { item: StoreItem; shift?: number }): React.JSX.Element {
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
        <GeneratedCover title={item.title} author={item.author} format={item.kind === 'audiobook' ? 'audio' : 'epub'} shift={shift} />
      )}
    </div>
  )
}

/** Catalogue books as covers to draw: one with a picture (a URL) has a cover of its own. */
export function storeCovers(items: StoreItem[]): { title: string; author?: string; hasCover: boolean }[] {
  return items.map((item) => ({ title: item.title, author: item.author, hasCover: !!item.coverUrl }))
}

/** A ring over a cover while its book downloads: how much has come, or turning while unknown. */
function DownloadRing({ fraction }: { fraction: number }): React.JSX.Element {
  const r = 17
  const c = 2 * Math.PI * r
  const known = fraction >= 0
  return (
    <span className={`download-ring${known ? '' : ' unknown'}`} aria-hidden="true">
      <svg viewBox="0 0 40 40">
        <circle cx="20" cy="20" r={r} className="download-ring-track" />
        <circle
          cx="20"
          cy="20"
          r={r}
          className="download-ring-value"
          strokeDasharray={known ? `${c * Math.max(0.04, fraction)} ${c}` : `${c * 0.28} ${c}`}
          transform="rotate(-90 20 20)"
        />
      </svg>
    </span>
  )
}

/** A catalogue card: cover, title and author; while its book downloads, a ring over the cover. */
export function StoreTile({
  item,
  onOpen,
  progress,
  shift
}: {
  item: StoreItem
  onOpen(item: StoreItem): void
  /** the download under way: 0..1, or -1 while its size is unknown */
  progress?: number
  /** a drawn cover's colour moved away from its neighbour's */
  shift?: number
}): React.JSX.Element {
  const busy = progress !== undefined
  return (
    <button
      className={`store-tile ${item.kind === 'audiobook' ? 'is-audio' : 'is-book'}${busy ? ' busy' : ''}`}
      onClick={() => !busy && onOpen(item)}
      aria-busy={busy || undefined}
      title={item.description ? `${item.title}\n${item.description}` : item.title}
    >
      <div className="store-tile-cover">
        <StoreCover item={item} shift={shift} />
        {busy && <DownloadRing fraction={progress} />}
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
  const shifts = useCoverShifts(storeCovers(items ?? []))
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
          {items.map((item, i) => (
            <StoreTile key={item.source} item={item} onOpen={onOpen} shift={shifts[i]} />
          ))}
        </CardRow>
      )}
    </section>
  )
}

/**
 * Takes a free book into the library and opens it at its text (an audiobook in the player):
 * one action from a cover to reading. A book already taken just opens. False when it failed
 * (the reader has been told).
 */
export async function readFree(item: StoreItem, t: Translate): Promise<boolean> {
  // (a copy taken under a source the book had before: the library has it already)
  const taken = item.formerSources?.length ? ownedCopy(item, useLibrary.getState().books) : undefined
  if (taken) {
    openBook(taken.id)
    return true
  }
  try {
    const res = await window.folio.storeGet({
      kind: item.kind,
      source: item.source,
      title: item.title,
      author: item.author,
      coverUrl: item.coverUrl,
      url: item.epubUrl,
      tracks: item.tracks
    })
    openBook(res.book.id)
    return true
  } catch (err) {
    console.error(err)
    showToast(t('storeError'))
    return false
  }
}

/** Downloads under way, by the catalogue's source: 0..1, or -1 while the size is unknown. */
export function useDownloads(): { downloads: Record<string, number>; read(item: StoreItem): Promise<boolean> } {
  const t = useT()
  const [downloads, setDownloads] = useState<Record<string, number>>({})
  useEffect(
    () =>
      window.folio.onStoreProgress((source, fraction) =>
        setDownloads((d) => (source in d ? { ...d, [source]: fraction } : d))
      ),
    []
  )
  const read = async (item: StoreItem): Promise<boolean> => {
    setDownloads((d) => ({ ...d, [item.source]: -1 }))
    try {
      return await readFree(item, t)
    } finally {
      setDownloads(({ [item.source]: _done, ...rest }) => rest)
    }
  }
  return { downloads, read }
}

/** Details of a catalogue book: Read free, or Open once it is in the library. */
export function StoreDetail({ item, onClose }: { item: StoreItem; onClose(): void }): React.JSX.Element {
  const t = useT()
  const language = useAppStore((s) => s.settings.language)
  const owned = useLibrary((s) => ownedCopy(item, s.books))
  const { downloads, read } = useDownloads()
  const busy = downloads[item.source]
  const sheetRef = useRef<HTMLDivElement>(null)
  useDialogFocus(sheetRef)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // the book opens in its own window and the sheet has done its work; a failed download
  // leaves it open, to try again
  const get = (): void => void read(item).then((ok) => ok && onClose())

  const progress = busy !== undefined ? (busy >= 0 ? `${Math.round(busy * 100)}%` : t('loadingStore')) : null
  const meta = [bookLanguageName(item.language, language), item.durationText, item.downloads ? (item.downloads === 1 ? t('downloadsNOne') : t('downloadsN', { n: item.downloads.toLocaleString() })) : '', t('publicDomain')]

  return (
    <div className="dialog-backdrop store-sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={sheetRef} className="store-sheet" role="dialog" aria-modal="true" aria-label={item.title}>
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
                <button className="btn accent store-get" onClick={() => openBook(owned.id)}>
                  {t('open')}
                </button>
              ) : (
                <button className="btn accent store-get" data-testid="store-get" disabled={busy !== undefined} onClick={get}>
                  {progress ?? t('readFree')}
                </button>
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
            <div className="store-tracks-head">{item.tracks.length === 1 ? t('chaptersNOne') : t('chaptersN', { n: item.tracks.length })}</div>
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

/** Free books: books from Project Gutenberg, and in a tab of their own audiobooks from LibriVox. */
export function StoreView(): React.JSX.Element {
  const t = useT()
  const [selected, setSelected] = useState<StoreItem | null>(null)
  const tab = useLibrary((s) => s.storeTab)
  const shelves = tab === 'books' ? BOOK_SHELVES : AUDIO_SHELVES
  return (
    <div className="store-view">
      <ChipGroup
        label={t('freeBooks')}
        value={tab}
        options={[
          { key: 'books', label: t('books') },
          { key: 'audio', label: t('audiobooks') }
        ]}
        onChange={(k) => useLibrary.getState().setStoreTab(k)}
      />
      <p className="page-description">{t(tab === 'books' ? 'storeSubBooks' : 'storeSubAudio')}</p>
      {shelves.map((def) => (
        <StoreShelf key={def.key} def={def} onOpen={setSelected} />
      ))}
      {selected && <StoreDetail item={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}
