import { IconX } from '../components/Icons'
import { useT } from '../lib/app-store'
import { goReadOn, stayHere } from './read-on'

/**
 * "You’re at 50% on another PC. Go there": in the footer where the chapter's name goes, as word of
 * highlights not found is (LostNotice), for a window left open while the book was read on
 * elsewhere. The page itself isn't turned: the reader may be in the middle of it.
 */
export function ReadOnNotice({ progress, same }: { progress: number; same: boolean }): React.JSX.Element {
  const t = useT()
  return (
    <div className="zh-prompt footer-notice" role="status" data-testid="read-on">
      <span className="zh-prompt-text">{same ? t('readOnNearby') : t('readOnElsewhere', { p: Math.round(progress * 100) })}</span>
      <div className="zh-prompt-actions">
        <button className="zh-prompt-btn accent" onClick={() => void goReadOn()}>
          {t('goThere')}
        </button>
        <button className="zh-prompt-btn footer-notice-close" aria-label={t('close')} title={t('close')} onClick={stayHere}>
          <IconX />
        </button>
      </div>
    </div>
  )
}
