import { useState } from 'react'
import { IconChevronRight, IconLibrary } from '../components/Icons'
import { useAppStore, useT } from '../lib/app-store'
import type { StoreItem } from '../lib/catalog'
import { starterBooks } from '../lib/classics'
import { addBooksViaDialog } from './actions'
import { useLibrary } from './library-store'
import { StoreDetail, StoreTile } from './StoreView'

/**
 * The library before its first book. A reader who has files adds them; one who has none
 * (most who find the app in the Store) can start with a classic from Free books in two
 * clicks, instead of facing an empty window.
 */
export function EmptyLibrary(): React.JSX.Element {
  const t = useT()
  const language = useAppStore((s) => s.settings.language)
  const [selected, setSelected] = useState<StoreItem | null>(null)
  return (
    <div className="welcome">
      <div className="empty-state welcome-add">
        <IconLibrary />
        <h2>{t('emptyLibraryTitle')}</h2>
        <p>{t('emptyLibraryBody')}</p>
        <button className="btn accent" onClick={() => void addBooksViaDialog(t)}>
          {t('addBooksShort')}
        </button>
      </div>
      <section className="section welcome-starters">
        <div className="section-header">
          <h2>{t('starterTitle')}</h2>
          <button className="btn hyperlink see-all" onClick={() => useLibrary.getState().setSection('store')}>
            {t('browseFreeBooks')}
            <IconChevronRight />
          </button>
          <p>{t('starterSub')}</p>
        </div>
        <div className="welcome-row">
          {starterBooks(language).map((item) => (
            <StoreTile key={item.source} item={item} onOpen={setSelected} />
          ))}
        </div>
      </section>
      {selected && <StoreDetail item={selected} onClose={() => setSelected(null)} />}
    </div>
  )
}
