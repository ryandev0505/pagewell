import { useEffect, useMemo, useRef, useState } from 'react'
import { isChinese } from '@shared/language'
import type { TypeStyleId } from '@shared/types'
import { isDarkPage } from '@shared/reader-themes'
import { CARD_SIZES, CardSize, ReviewCardSpec, ReviewFace } from '@shared/quote-card'
import { readingReview, ReviewPeriod } from '@shared/review'
import { periodHeading } from '../card/review-text'
import { ReviewCard } from '../card/ReviewCard'
import { useDialogFocus } from '../components/dialog-focus'
import { showToast } from '../components/Dialogs'
import { IconChevronLeft, IconChevronRight } from '../components/Icons'
import { useAppStore, useT } from '../lib/app-store'
import { useLibrary } from './library-store'

const PREVIEW_HEIGHT = 420

/** Tabs drawn as words with an accent line under the chosen one. */
function Tabs<K extends string>({
  label,
  value,
  options,
  onChange
}: {
  label: string
  value: K
  options: { key: K; label: string }[]
  onChange(key: K): void
}): React.JSX.Element {
  return (
    <div className="review-tabs" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} role="radio" aria-checked={value === o.key} className={value === o.key ? 'selected' : ''} onClick={() => onChange(o.key)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/**
 * A reading review of a year or a month, as cards to share: the period as a colophon,
 * the calendar with a circle round each day read, and the books finished as a contents
 * page. The cards use
 * the paper, light or dark page and type style of Reading settings.
 */
export function ReviewDialog({ onClose }: { onClose(): void }): React.JSX.Element {
  const t = useT()
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef)
  const stats = useLibrary((s) => s.stats)
  const books = useLibrary((s) => s.books)
  const reader = useAppStore((s) => s.settings.reader)
  const systemDark = useAppStore((s) => s.systemDark)
  const language = useAppStore((s) => s.settings.language)
  const now = new Date()
  const [byMonth, setByMonth] = useState(false)
  const [period, setPeriod] = useState<ReviewPeriod>({ year: now.getFullYear() })
  const [face, setFace] = useState<ReviewFace>('summary')
  const [size, setSize] = useState<CardSize>('portrait')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const shown: ReviewPeriod = byMonth ? { year: period.year, month: period.month ?? now.getMonth() + 1 } : { year: period.year }
  const review = useMemo(() => readingReview(stats, books, shown), [stats, books, shown.year, shown.month]) // eslint-disable-line react-hooks/exhaustive-deps
  const typeStyle: TypeStyleId = reader.typeStyle === 'book' ? (isChinese(language) ? 'ming' : 'classic') : reader.typeStyle
  const spec: ReviewCardSpec = {
    kind: 'review',
    face,
    review,
    paper: reader.paper,
    dark: isDarkPage(reader, systemDark),
    typeStyle,
    size,
    language
  }
  const { width, height } = CARD_SIZES[size]
  const scale = PREVIEW_HEIGHT / height

  // one year or one month back or on, never past this month
  const step = (dir: 1 | -1): void => {
    if (!byMonth) return setPeriod({ year: shown.year + dir })
    const index = shown.year * 12 + (shown.month! - 1) + dir
    setPeriod({ year: Math.floor(index / 12), month: (index % 12) + 1 })
  }
  const atNow = byMonth ? shown.year === now.getFullYear() && shown.month === now.getMonth() + 1 : shown.year === now.getFullYear()

  const run = async (action: 'copy' | 'save'): Promise<void> => {
    setBusy(true)
    try {
      if (await window.folio.renderCard(spec, action)) showToast(t(action === 'copy' ? 'imageCopied' : 'imageSaved'))
    } catch (err) {
      console.error('Reading review card failed', err)
      showToast(t('cardFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialogRef} className="dialog review-dialog" role="dialog" aria-modal="true" aria-label={t('readingReview')}>
        <div className="dialog-body">
          <h3>{t('readingReview')}</h3>
          <div className="review-layout">
            <div className="card-preview" style={{ width: Math.round(width * scale), height: PREVIEW_HEIGHT }}>
              <div style={{ width, height, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
                <ReviewCard spec={spec} />
              </div>
            </div>
            <div className="review-options">
              <Tabs
                label={t('reviewPeriod')}
                value={byMonth ? 'month' : 'year'}
                options={[
                  { key: 'year', label: t('reviewByYear') },
                  { key: 'month', label: t('reviewByMonth') }
                ]}
                onChange={(key) => setByMonth(key === 'month')}
              />
              <div className="review-period">
                <button className="btn subtle icon" aria-label={t('reviewEarlier')} title={t('reviewEarlier')} onClick={() => step(-1)}>
                  <IconChevronLeft />
                </button>
                <span>{periodHeading(shown, language)}</span>
                <button className="btn subtle icon" aria-label={t('reviewLater')} title={t('reviewLater')} disabled={atNow} onClick={() => step(1)}>
                  <IconChevronRight />
                </button>
              </div>
              <h4>{t('reviewCard')}</h4>
              <Tabs<ReviewFace>
                label={t('reviewCard')}
                value={face}
                options={[
                  { key: 'summary', label: t('reviewSummary') },
                  { key: 'calendar', label: t('reviewCalendar') },
                  { key: 'books', label: t('reviewBooks') }
                ]}
                onChange={setFace}
              />
              <h4>{t('cardSize')}</h4>
              <Tabs<CardSize>
                label={t('cardSize')}
                value={size}
                options={[
                  { key: 'portrait', label: t('sizePortrait') },
                  { key: 'story', label: t('sizeStory') },
                  { key: 'square', label: t('sizeSquare') }
                ]}
                onChange={setSize}
              />
              <p className="review-hint">{t('reviewHint')}</p>
            </div>
          </div>
        </div>
        <div className="dialog-buttons">
          <button className="push-btn primary" disabled={busy} onClick={() => void run('copy')}>
            {t('copyImage')}
          </button>
          <button className="push-btn" disabled={busy} onClick={() => void run('save')}>
            {t('saveImage')}
          </button>
          <button className="push-btn" onClick={onClose}>
            {t('close')}
          </button>
        </div>
      </div>
    </div>
  )
}
