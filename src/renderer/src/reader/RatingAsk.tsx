import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { shouldAskForRating, type RatingMoment } from '@shared/store-app'
import type { ReadingStats } from '@shared/types'
import { withAppName } from '../components/AppName'
import { IconHeart } from '../components/Icons'
import { updateSettings, useAppStore, useT } from '../lib/app-store'
import { dayKey } from '../lib/goals'
import { useStoreApp } from '../lib/store-app'
import { useReader } from './reader-store'

const useMoment = create<{ moment: RatingMoment | null; at: number }>(() => ({ moment: null, at: 0 }))

/** A good moment to ask for a rating has just come: a quote card made, a chapter or the book ended. */
export function ratingMoment(moment: RatingMoment): void {
  useMoment.setState({ moment, at: Date.now() })
}

/**
 * The Microsoft Store version asks once for a rating, in the reader where the reading is,
 * at a good moment (store-app.ts): a bar at the foot of the page, which the reading goes on
 * around. Shown is asked: answered, ignored or closed with the window, it doesn't come back;
 * nothing waits on it. The Store's page opens to
 * rate (Electron can't show Windows' own rating dialog without a native module).
 */
export function RatingAsk(): React.JSX.Element | null {
  const t = useT()
  const storeApp = useStoreApp()
  const moment = useMoment((s) => s.at)
  const [shown, setShown] = useState(false)
  const stats = useRef<Pick<ReadingStats, 'days'>>({ days: {} })

  // the days with reading, kept current as reading time is added
  useEffect(() => {
    let live = true
    void window.folio.getLibrary().then((state) => {
      if (live) stats.current = state.stats
    })
    const off = window.folio.onLibraryChanged((state) => (stats.current = state.stats))
    const offStats = window.folio.onStatsChanged((next) => (stats.current = next))
    return () => {
      live = false
      off()
      offStats()
    }
  }, [])

  // turning on into the next chapter, or onto the book's last page
  useEffect(
    () =>
      useReader.subscribe((s, prev) => {
        const r = s.relocation
        const before = prev.relocation
        if (!r || !before || r === before || r.progress <= before.progress) return
        if (r.atEnd && !before.atEnd) ratingMoment('end')
        // from a chapter's last page into the next one (a jump from the contents isn't an ending)
        else if (before.pagesLeftInChapter === 0 && r.chapterId !== before.chapterId) ratingMoment('chapter')
      }),
    []
  )

  useEffect(() => {
    const { moment: kind } = useMoment.getState()
    if (!kind || !storeApp) return
    if (!shouldAskForRating(kind, stats.current, useAppStore.getState().settings.ratingAsked, dayKey(new Date()))) return
    // asked once means once: shown is asked, answered or not
    setShown(true)
    void updateSettings({ ratingAsked: true })
  }, [moment, storeApp])

  if (!shown || !storeApp) return null
  const answer = (rate: boolean): void => {
    if (rate) void window.folio.openStoreReview()
    setShown(false)
  }
  return (
    <div className="rating-ask" role="status" data-testid="rating-ask">
      <IconHeart className="rating-ask-icon" />
      <p className="rating-ask-text">
        <strong>{withAppName(t('rateTitle'))}</strong>
        <span>{t('rateBody')}</span>
      </p>
      <div className="rating-ask-actions">
        <button className="btn accent" onClick={() => answer(true)}>
          {t('rateAction')}
        </button>
        <button className="btn" onClick={() => answer(false)}>
          {t('rateNoThanks')}
        </button>
      </div>
    </div>
  )
}
