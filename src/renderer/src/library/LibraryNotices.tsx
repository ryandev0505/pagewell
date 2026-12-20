import { useState } from 'react'
import { create } from 'zustand'
import { withAppName } from '../components/AppName'
import { IconErrorFilled, IconInfoFilled, IconSuccessFilled, IconWarningFilled, IconX } from '../components/Icons'
import { useAppStore, useT } from '../lib/app-store'
import { booksText, formatDateTime, SAVE_FAILURE_LABELS, useLibraryHealth } from '../lib/data-health'

type Severity = 'error' | 'warning' | 'success' | 'info'

interface Notice {
  key: string
  severity: Severity
  title: string
  body: string
  /** a notice that stays until the problem is gone has no close button */
  lasting?: boolean
  action?: { label: string; run(): void }
}

const ICONS: Record<Severity, (p: { className?: string }) => React.JSX.Element> = {
  error: IconErrorFilled,
  warning: IconWarningFilled,
  success: IconSuccessFilled,
  info: IconInfoFilled
}

/** Notices closed this session (they stay closed while the library window is open). */
const useClosed = create<{ closed: string[] }>(() => ({ closed: [] }))

/**
 * InfoBars at the top of the library when something happened to the reader's data: the
 * library couldn't be opened or saved, was restored from a copy, or the sync folder is away.
 * The ones about a problem still there can't be closed.
 */
export function LibraryNotices(): React.JSX.Element | null {
  const t = useT()
  const lang = useAppStore((s) => s.settings.language)
  const health = useLibraryHealth()
  const closed = useClosed((s) => s.closed)
  const [retrying, setRetrying] = useState(false)

  const notices: Notice[] = []
  // sentences: a space between them in English, none in Chinese
  const sentences = (parts: string[]): string => parts.filter(Boolean).join(lang === 'en' ? ' ' : '')
  const copy = health.recovered ? t('healthShowingCopy', { date: formatDateTime(health.recovered.savedAt, lang) }) : ''
  if (health.readOnly) {
    notices.push({ key: 'readOnly', severity: 'error', title: t('healthReadOnlyTitle'), body: sentences([t('healthReadOnlyBody'), copy]), lasting: true })
  } else if (health.problem === 'damaged' || (health.problem === 'missing' && health.recovered)) {
    const kept = health.keptAs ? t('healthKeptAs') : ''
    notices.push({
      key: 'recovered',
      severity: 'warning',
      title: health.recovered ? t(health.problem === 'missing' ? 'healthMissingTitle' : 'healthDamagedTitle') : t('healthDamagedNoCopyTitle'),
      body: sentences([
        health.recovered
          ? t('healthRecoveredBody', { date: formatDateTime(health.recovered.savedAt, lang), books: booksText(health.recovered.books, t) })
          : t('healthNoCopyBody'),
        kept
      ])
    })
  }
  if (health.saveFailure) {
    notices.push({
      key: 'save',
      severity: 'error',
      title: t('healthSaveFailedTitle'),
      body: t(SAVE_FAILURE_LABELS[health.saveFailure]),
      lasting: true,
      action: {
        label: t('retry'),
        run: () => {
          setRetrying(true)
          void window.folio.retrySave().finally(() => setRetrying(false))
        }
      }
    })
  }
  if (health.syncUnavailable) {
    notices.push({ key: 'sync', severity: 'warning', title: t('healthSyncTitle'), body: t('healthSyncBody', { p: health.syncUnavailable }), lasting: true })
  }
  if (health.olderPagewell) {
    notices.push({ key: 'olderPagewell', severity: 'info', title: t('healthOlderAppTitle'), body: t('healthOlderAppBody') })
  }
  if (health.restored) {
    notices.push({
      key: 'restored',
      severity: 'success',
      title: t('healthRestoredTitle'),
      body: t('healthRestoredBody', { books: booksText(health.restored.books, t) }),
      // the library from before, set aside whole
      action: { label: t('openFolder'), run: () => void window.folio.openLibraryFolder('restoredAside') }
    })
  }
  if (health.restoreStuck) {
    notices.push({
      key: 'restoreStuck',
      severity: 'error',
      title: t('restoreStuckTitle'),
      body: t('restoreStuckBody'),
      lasting: true,
      action: { label: t('openFolder'), run: () => void window.folio.openLibraryFolder('restoredAside') }
    })
  }
  if (health.restoreUndone) {
    notices.push({ key: 'restoreUndone', severity: 'info', title: t('restoreUndoneTitle'), body: t('restoreUndoneBody') })
  }
  if (health.adopted) {
    notices.push({ key: 'adopted', severity: 'info', title: t('healthAdoptedTitle', { books: booksText(health.adopted, t) }), body: t('healthAdoptedBody') })
  }

  const shown = notices.filter((n) => n.lasting || !closed.includes(n.key))
  if (!shown.length) return null
  return (
    <div className="library-notices">
      {shown.map((n) => {
        const Icon = ICONS[n.severity]
        return (
          <div key={n.key} className={`info-bar ${n.severity}`} role={n.severity === 'error' ? 'alert' : 'status'} data-notice={n.key}>
            <Icon className="info-bar-icon" />
            <p className="info-bar-text">
              <strong>{withAppName(n.title)}</strong>
              <span>{withAppName(n.body)}</span>
            </p>
            {n.action && (
              <button className="btn" disabled={retrying} onClick={n.action.run}>
                {n.action.label}
              </button>
            )}
            {!n.lasting && (
              <button
                className="btn subtle icon"
                aria-label={t('close')}
                title={t('close')}
                onClick={() => useClosed.setState((s) => ({ closed: [...s.closed, n.key] }))}
              >
                <IconX />
              </button>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** Why the library on show may not be the reader's real one: the sync folder is away, or it couldn't be read. */
export function useLibraryUnavailable(): 'sync' | 'unreadable' | null {
  const health = useLibraryHealth()
  return health.syncUnavailable ? 'sync' : health.readOnly ? 'unreadable' : null
}
