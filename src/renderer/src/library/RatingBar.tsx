import { shouldAskForRating } from '@shared/store-app'
import { IconHeart } from '../components/Icons'
import { updateSettings, useAppStore, useT } from '../lib/app-store'
import { useStoreApp } from '../lib/store-app'
import { useLibrary } from './library-store'

/**
 * The Microsoft Store version asks once, after a book is finished or reading has gone on
 * for five days, for a rating in the Store: ratings are how readers there find an app.
 * Either answer puts it away for good.
 */
export function RatingBar(): React.JSX.Element | null {
  const t = useT()
  const storeApp = useStoreApp()
  const asked = useAppStore((s) => s.settings.ratingAsked)
  const books = useLibrary((s) => s.books)
  const stats = useLibrary((s) => s.stats)
  if (!storeApp || !shouldAskForRating(books, stats, asked)) return null
  return (
    <div className="info-bar" role="status" data-testid="rating-bar">
      <IconHeart className="info-bar-icon" />
      <p className="info-bar-text">
        <strong>{t('rateTitle')}</strong>
        <span>{t('rateBody')}</span>
      </p>
      <button
        className="btn accent"
        onClick={() => {
          void window.folio.openStoreReview()
          void updateSettings({ ratingAsked: true })
        }}
      >
        {t('rateAction')}
      </button>
      <button className="btn" onClick={() => void updateSettings({ ratingAsked: true })}>
        {t('rateNoThanks')}
      </button>
    </div>
  )
}
