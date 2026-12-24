import { useEffect, useId, useRef, useState } from 'react'
import type { SyncProgress } from '@shared/types'
import { withAppName } from '../components/AppName'
import { useDialogFocus } from '../components/dialog-focus'
import { useT } from '../lib/app-store'
import { formatBytes } from '../lib/data-health'

/** The books being copied as sync is turned on or off: how far it is, and a way out until the library moves. */
export function SyncCopyDialog(): React.JSX.Element | null {
  const [progress, setProgress] = useState<SyncProgress | null>(null)
  useEffect(() => window.folio.onSyncProgress(setProgress), [])
  return progress && <CopyDialog progress={progress} />
}

function CopyDialog({ progress: { done, total, moving } }: { progress: SyncProgress }): React.JSX.Element {
  const t = useT()
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  useDialogFocus(box)
  useEffect(() => {
    cancel.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      window.folio.cancelSync()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  const share = total ? done / total : 0
  return (
    <div className="dialog-backdrop">
      <div ref={box} className="dialog" role="alertdialog" aria-modal="true" aria-labelledby={`${id}-title`} aria-describedby={`${id}-body`}>
        <div className="dialog-body">
          <h3 id={`${id}-title`}>{t('syncCopying')}</h3>
          <p id={`${id}-body`}>{withAppName(t(moving ? 'syncMovingBody' : 'syncCopyingBody'))}</p>
          <div className="progress sync-progress" role="progressbar" aria-label={t('syncCopying')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
            <div style={{ width: `${share * 100}%` }} />
          </div>
          <p className="sync-progress-count">{total && !moving ? t('dictProgress', { done: formatBytes(done), size: formatBytes(total) }) : '\u00a0'}</p>
        </div>
        <div className="dialog-buttons">
          <button ref={cancel} type="button" className="push-btn" disabled={moving} onClick={() => window.folio.cancelSync()}>
            {t('cancel')}
          </button>
        </div>
      </div>
    </div>
  )
}
