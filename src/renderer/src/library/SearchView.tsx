import { useEffect, useMemo, useState } from 'react'
import { sortLocale } from '@shared/language'
import { CardRow } from '../components/CardRow'
import { useAppStore, useT } from '../lib/app-store'
import { gutenbergBooks, librivoxBooks, StoreItem } from '../lib/catalog'
import { BookGrid } from './BookViews'
import { booksForSection } from './filter'
import { useLibrary } from './library-store'
import { useOneForm } from './one-form'
import { StoreDetail, StoreTile } from './StoreView'

/** What to ask the catalogues of free books for: their Chinese titles are in Traditional characters, few in Simplified. */
async function asCatalogued(query: string): Promise<string[]> {
  if (!/\p{Script=Han}/u.test(query)) return [query]
  try {
    const { loadTraditional } = await import('../reader/chinese')
    return [...new Set([(await loadTraditional(false))(query), query])]
  } catch {
    return [query]
  }
}

/** What a catalogue has for any of the terms, each book once. */
async function askedFor(terms: string[], ask: (term: string) => Promise<StoreItem[]>): Promise<StoreItem[]> {
  const answers = await Promise.allSettled(terms.map((term) => ask(encodeURIComponent(term))))
  const items = answers.flatMap((a) => (a.status === 'fulfilled' ? a.value : []))
  return [...new Map(items.map((item) => [item.source, item])).values()]
}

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
  const oneForm = useOneForm(q)
  const local = useMemo(
    () => (q ? booksForSection(books, collections, 'all', q, 'title', sortLocale(lang), undefined, oneForm) : []),
    [books, collections, q, lang, oneForm]
  )

  useEffect(() => {
    setStore([])
    setAudio([])
    if (q.length < 2 && !/[㐀-鿿]/.test(q)) return
    let cancelled = false
    const timer = setTimeout(() => {
      setLoading(true)
      void asCatalogued(q).then(async (terms) => {
        const [found, audio] = await Promise.all([
          askedFor(terms, (term) => gutenbergBooks(`search=${term}`)),
          askedFor(terms, (term) => librivoxBooks(`limit=12&title=%5E${term}`))
        ])
        if (cancelled) return
        setStore(found.slice(0, 18))
        setAudio(audio)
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
