import { withAppName } from '../components/AppName'
import { IconInfoFilled, IconX } from '../components/Icons'
import { updateSettings, useAppStore, useT } from '../lib/app-store'
import { useUpdateStatus } from '../lib/updates'

/**
 * An informational InfoBar at the top of the library when a new version is out.
 * Closing it hides that version for good; a later one shows it again.
 */
export function UpdateBar(): React.JSX.Element | null {
  const t = useT()
  const status = useUpdateStatus()
  const dismissed = useAppStore((s) => s.settings.dismissedUpdate)
  const latest = status?.state === 'available' ? status.latest : undefined
  if (!latest || latest.version === dismissed) return null
  return (
    <div className="info-bar" role="status">
      <IconInfoFilled className="info-bar-icon" />
      <p className="info-bar-text">
        <strong>{t('updateBarTitle')}</strong>
        <span>{withAppName(t('updatesAvailable', { v: latest.version }))}</span>
      </p>
      <button className="btn" onClick={() => void window.folio.openExternal(latest.url)}>
        {t('downloadUpdate')}
      </button>
      <button
        className="btn subtle icon"
        aria-label={t('close')}
        title={t('close')}
        onClick={() => void updateSettings({ dismissedUpdate: latest.version })}
      >
        <IconX />
      </button>
    </div>
  )
}
