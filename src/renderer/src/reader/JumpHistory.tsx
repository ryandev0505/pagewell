import { IconJumpBack, IconJumpForward } from '../components/Icons'
import { useT } from '../lib/app-store'
import { useReader } from './reader-store'

/**
 * After a jump of several pages (contents, search, notes, bookmarks, page
 * number), "Back to page N" takes the chapter name's place in the footer; after
 * going back, "Return to page N" next to it takes you to where you jumped to.
 */
export function JumpHistory({ go }: { go(way: 'back' | 'on'): void }): React.JSX.Element | null {
  const t = useT()
  const jump = useReader((s) => s.jump)
  if (!jump) return null
  const backLabel = jump.back?.page ? t('goBackTo', { n: jump.back.page }) : t('goBack')
  const returnLabel = jump.forward?.page ? t('returnTo', { n: jump.forward.page }) : t('returnForward')
  return (
    <div className="jump-history">
      {jump.back && (
        <button className="jump-btn left" onClick={() => go('back')}>
          <IconJumpBack />
          <span>{backLabel}</span>
        </button>
      )}
      {jump.forward && (
        <button className="jump-btn right" onClick={() => go('on')}>
          <span>{returnLabel}</span>
          <IconJumpForward />
        </button>
      )}
    </div>
  )
}
