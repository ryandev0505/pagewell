import { useEffect, useState } from 'react'
import { showToast } from '../components/Dialogs'
import { useT } from '../lib/app-store'
import { isName } from './people/shown'
import type { Place } from './people/types'
import { closePerson, sayNotName } from './reader-store'

/** How long the message with the way back stays, in ms. */
const UNDO_FOR = 8000

/**
 * 「這不是人名」 at the foot of somebody's card, for a word that was taken for a name by mistake.
 * From then on it is none in this book: on its pages, in the list of its people and on their
 * cards. Of words that are taken for no name as it is there is nothing to say.
 */
export function NotAName({ name, place }: { name: string; place: Place }): React.JSX.Element | null {
  const t = useT()
  const [known, setKnown] = useState<string>()
  useEffect(() => {
    let live = true
    isName(name, place).then(
      (is) => live && is && setKnown(name),
      (err: unknown) => console.warn('people: no answer', err)
    )
    return () => {
      live = false
    }
  }, [name, place])
  if (known !== name) return null
  return (
    <button
      className="not-a-name"
      onClick={() => {
        closePerson()
        sayNotName(name)
        showToast(t('notANameDone', { name }), UNDO_FOR, { label: t('undo'), run: () => sayNotName(name, true) })
      }}
    >
      {t('notAName')}
    </button>
  )
}
