import { IconChevronRight, IconLibrary } from '../components/Icons'
import { useAppStore, useT } from '../lib/app-store'
import { starterBooks } from '../lib/classics'
import { addBooksViaDialog } from './actions'
import { useLibrary } from './library-store'
import { useCoverShifts } from '../components/BookCover'
import { storeCovers, StoreTile, useDownloads } from './StoreView'

/**
 * The library before its first book. A reader who has files adds them; one who has none
 * (most who find the app in the Store) clicks a classic, which downloads and opens at its
 * text: one click, as the line under the classics promises.
 */
export function EmptyLibrary(): React.JSX.Element {
  const t = useT()
  const language = useAppStore((s) => s.settings.language)
  const { downloads, read } = useDownloads()
  const starters = starterBooks(language)
  const shifts = useCoverShifts(storeCovers(starters))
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
          {starters.map((item, i) => (
            <StoreTile key={item.source} item={item} onOpen={(it) => void read(it)} progress={downloads[item.source]} shift={shifts[i]} />
          ))}
        </div>
      </section>
    </div>
  )
}
