import { IconJumpBack, IconJumpForward } from '../components/Icons'
import { useT } from '../lib/app-store'
import { jumpBack, jumpForward, useReader } from './reader-store'

/**
 * After a jump of several pages (contents, search, notes, bookmarks, page
 * number), a round "Back to page N" button appears at the lower left; after
 * going back, one at the lower right returns to where you jumped to.
 */
export function JumpHistory(): React.JSX.Element | null {
  const t = useT()
  const jump = useReader((s) => s.jump)
  if (!jump) return null
  const backLabel = jump.back?.page ? t('goBackTo', { n: jump.back.page }) : t('goBack')
  const returnLabel = jump.forward?.page ? t('returnTo', { n: jump.forward.page }) : t('returnForward')
  return (
    <>
      {jump.back && (
        <button className="jump-btn left" title={backLabel} aria-label={backLabel} onClick={() => void jumpBack()}>
          <IconJumpBack />
        </button>
      )}
      {jump.forward && (
        <button className="jump-btn right" title={returnLabel} aria-label={returnLabel} onClick={() => void jumpForward()}>
          <IconJumpForward />
        </button>
      )}
    </>
  )
}
