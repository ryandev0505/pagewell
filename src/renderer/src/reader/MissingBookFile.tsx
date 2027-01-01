import { useState } from 'react'
import { confirmDialog, showToast } from '../components/Dialogs'
import { useT } from '../lib/app-store'
import { staysOnRecord } from '../lib/read-records'
import { useReader } from './reader-store'

/**
 * A book whose file has gone missing (deleted, moved, or not downloaded yet by the sync
 * app) says so, instead of calling the book damaged, and offers to find the file or to
 * remove the book.
 */
export function MissingBookFile(): React.JSX.Element {
  const t = useT()
  const book = useReader((s) => s.book)
  const [busy, setBusy] = useState(false)

  const locate = async (): Promise<void> => {
    if (!book) return
    setBusy(true)
    try {
      // the book opens again with the file found
      const found = await window.folio.locateBookFile(book.id)
      if (found === 'otherFormat') showToast(t('locateOtherFormat'))
      else if (found === 'unreadable') showToast(t('locateUnreadable'))
      else if (found) window.location.reload()
    } catch (err) {
      console.error('Could not use the file', err)
      showToast(t('locateFailed'))
    } finally {
      setBusy(false)
    }
  }

  const remove = async (): Promise<void> => {
    if (!book) return
    const ok = await confirmDialog({
      title: t('removeConfirmTitle', { title: book.title }),
      body: t('removeConfirmBody'),
      note: staysOnRecord([book], t),
      okLabel: t('removeShort'),
      danger: true
    })
    // the library closes this window when the book is gone
    if (ok) await window.folio.removeBooks([book.id])
  }

  return (
    <div className="reader-overlay error missing-file" data-testid="missing-file">
      <strong>{t('bookMissingTitle')}</strong>
      <span>{t('bookMissingBody')}</span>
      <div className="reader-overlay-actions">
        <button className="btn accent" disabled={busy || !book} onClick={() => void locate()}>
          {t('locateFile')}
        </button>
        <button className="btn" disabled={!book} onClick={() => void remove()}>
          {t('removeFromLibrary')}
        </button>
        <button className="btn subtle" onClick={() => void window.folio.showLibrary()}>
          {t('backToLibrary')}
        </button>
      </div>
    </div>
  )
}
