import { useEffect, useMemo, useState } from 'react'
import { sortLocale } from '@shared/language'
import { CardRow } from '../components/CardRow'
import { useAppStore, useT } from '../lib/app-store'
import { gutenbergBooks, librivoxBooks, StoreItem } from '../lib/catalog'
import { BookGrid } from './BookViews'
import { booksForSection } from './filter'
import { useLibrary } from './library-store'
import { StoreDetail, StoreTile } from './StoreView'

/** Search results for the title-bar search box: the library, free books and free audiobooks. */
export function SearchView(): React.JSX.Element {
  const t = useT()
  const query = useLibrary((s) => s.query)
  const books = useLibrary((s) => s.books)
  const collections = useLibrary((s) => s.collections)
  const lang = useAppStore((s) => s.settings.language)
  const [store, setStore] = useState<StoreItem[]>([])
  const [audio, setAudio] = useState<StoreItem[]>([])
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<StoreItem | null>(null)

  const q = query.trim()
  const local = useMemo(
    () => (q ? booksForSection(books, collections, 'all', q, 'title', sortLocale(lang)) : []),
    [books, collections, q, lang]
  )

  useEffect(() => {
    setStore([])
    setAudio([])
    if (q.length < 2 && !/[㐀-鿿]/.test(q)) return
    let cancelled = false
    const timer = setTimeout(() => {
      setLoading(true)
      const term = encodeURIComponent(q)
      Promise.allSettled([gutenbergBooks(`search=${term}`), librivoxBooks(`limit=12&title=%5E${term}`)]).then(([g, l]) => {
        if (cancelled) return
        setStore(g.status === 'fulfilled' ? g.value.slice(0, 18) : [])
        setAudio(l.status === 'fulfilled' ? l.value : [])
        setLoading(false)
      })
    }, 400)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [q])

  if (!q) return <p className="page-description">{t('searchHint')}</p>

  return (
    <div className="search-view">
      <section className="section search-section">
        <div className="section-header">
          <h2>{t('library')}</h2>
        </div>
        {local.length ? <BookGrid books={local} sort="title" reorderable={false} /> : <p className="store-message">{t('noResults')}</p>}
      </section>
      <section className="section">
        <div className="section-header">
          <h2>{t('freeBooks')}</h2>
        </div>
        {loading && !store.length ? (
          <div className="store-message">
            <div className="spinner small" />
            {t('loadingStore')}
          </div>
        ) : store.length ? (
          <CardRow>
            {store.map((item) => (
              <StoreTile key={item.source} item={item} onOpen={setSelected} />
            ))}
          </CardRow>
        ) : (
          <p className="store-message">{t('noResults')}</p>
        )}
      </section>
      {audio.length > 0 && (
        <section className="section">
          <div className="section-header">
            <h2>{t('freeAudiobooks')}</h2>
          </div>
          <CardRow>
            {audio.map((item) => (
              <StoreTile key={item.source} item={item} onOpen={setSelected} />
            ))}
          </CardRow>
        </section>
      )}
      {selected && <StoreDetail item={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}
