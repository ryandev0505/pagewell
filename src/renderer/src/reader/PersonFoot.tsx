import { useEffect, useState } from 'react'
import { goneOnSince, pressedWithKey } from '../components/dialog-focus'
import { showToast } from '../components/Dialogs'
import { IconChevronRight, IconEllipsis } from '../components/Icons'
import { openMenuBelow } from '../components/Menu'
import { useT } from '../lib/app-store'
import type { AskedPerson } from './engine/types'
import { isName } from './people/shown'
import type { Card } from './people/types'
import { closePerson, sayNotName, showAmongPeople, useReader } from './reader-store'

/** How long the message with the way back stays, in ms. */
const UNDO_FOR = 8000

/** Whether a word is taken for a name as it is, once that is known: of any other there is nothing to say that it is none. */
function useIsName(name: string, { place }: AskedPerson): boolean {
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
  return known === name
}

/**
 * The foot of somebody's card: where it is told from, the way to all who have been met (but on a
 * card that was opened from there), and behind 「…」 that the word is no name. From then on it is
 * none in this book: on its pages, in the list of its people and on their cards.
 */
export function PersonFoot({ card: { name, also }, asked }: { card: Card; asked: AskedPerson }): React.JSX.Element {
  const t = useT()
  const known = useIsName(name, asked)
  const takeOut = (): void => {
    closePerson()
    sayNotName(name)
    const undo = (): void => {
      sayNotName(name, true)
      // (the message goes with the focus: with the keys, and the list open, that is on their row again,
      // once it is there: until then, another of their names may have one of its own)
      const { notesOpen, notesTab, peopleChanges } = useReader.getState()
      if (pressedWithKey() && notesOpen && notesTab === 'people') showAmongPeople([name, ...also], goneOnSince, peopleChanges + 1)
    }
    showToast(t('notANameDone', { name }), UNDO_FOR, { label: t('undo'), run: undo })
  }
  return (
    <footer className="person-foot">
      <span>{t('personNoSpoilers')}</span>
      <div>
        {!asked.fromList && (
          <button className="person-all" onClick={(e) => showAmongPeople([name, ...also], e.detail === 0 ? goneOnSince : undefined)}>
            {t('peopleSoFar')}
            <IconChevronRight />
          </button>
        )}
        {/* (it has its room before that is known: the way to the list doesn't move under the mouse) */}
        <button
          className={`person-more${known ? '' : ' unknown'}`}
          aria-label={t('moreActions')}
          title={t('moreActions')}
          aria-haspopup="menu"
          onClick={(e) => openMenuBelow(e.currentTarget, [{ label: t('notAName'), onSelect: takeOut }], true)}
        >
          <IconEllipsis />
        </button>
      </div>
    </footer>
  )
}
