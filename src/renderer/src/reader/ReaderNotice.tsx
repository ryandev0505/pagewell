import { useEffect, useState } from 'react'
import type { BookDataIssue } from '@shared/data-safety'
import { withAppName } from '../components/AppName'
import { IconErrorFilled, IconWarningFilled, IconX } from '../components/Icons'
import { useAppStore, useT } from '../lib/app-store'
import { formatDateTime, SAVE_FAILURE_LABELS, useLibraryHealth } from '../lib/data-health'
import { useReader } from './reader-store'

/**
 * A card over the top of the page when this book's highlights and notes couldn't be read
 * (nothing is saved for the book this session, so the reader must know), or when saving
 * fails. It stays until it is closed; a save failure stays until a save works again.
 */
export function ReaderNotice(): React.JSX.Element | null {
  const t = useT()
  const lang = useAppStore((s) => s.settings.language)
  const bookId = useReader((s) => s.bookId)
  const ready = useReader((s) => s.status === 'ready')
  const health = useLibraryHealth()
  const [issue, setIssue] = useState<BookDataIssue | null>(null)
  const [closed, setClosed] = useState(false)
  const [retrying, setRetrying] = useState(false)

  useEffect(() => {
    if (!bookId || !ready) return
    let live = true
    void window.folio.getBookDataIssue(bookId).then((value) => live && setIssue(value))
    return () => {
      live = false
    }
  }, [bookId, ready])

  if (health.saveFailure) {
    return (
      <div className="reader-notice error" role="alert">
        <IconErrorFilled className="reader-notice-icon" />
        <p className="reader-notice-text">
          <strong>{t('healthSaveFailedTitle')}</strong>
          <span>{t(SAVE_FAILURE_LABELS[health.saveFailure])}</span>
        </p>
        <button
          className="btn"
          disabled={retrying}
          onClick={() => {
            setRetrying(true)
            void window.folio.retrySave().finally(() => setRetrying(false))
          }}
        >
          {t('retry')}
        </button>
      </div>
    )
  }
  if (!issue || closed) return null
  const copy = issue.recoveredAt ? t('healthShowingCopy', { date: formatDateTime(issue.recoveredAt, lang) }) : ''
  const body =
    issue.kind === 'damaged'
      ? [issue.keptAs ? t('bookDataKeptAs') : '', copy || t('bookDataNoCopy'), t('bookDataNotSaved')]
      : [t('bookDataUnreadableBody'), copy, t('bookDataNotSaved')]
  return (
    <div className="reader-notice warning" role="alert" data-issue={issue.kind}>
      <IconWarningFilled className="reader-notice-icon" />
      <p className="reader-notice-text">
        <strong>{t(issue.kind === 'damaged' ? 'bookDataDamagedTitle' : 'bookDataUnreadableTitle')}</strong>
        {/* sentences: a space between them in English, none in Chinese */}
        <span>{withAppName(body.filter(Boolean).join(lang === 'en' ? ' ' : ''))}</span>
      </p>
      <button className="reader-notice-close" aria-label={t('close')} title={t('close')} onClick={() => setClosed(true)}>
        <IconX />
      </button>
    </div>
  )
}
