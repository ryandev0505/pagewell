import { useCallback, useEffect, useState } from 'react'
import { IconX } from '../components/Icons'
import { updateSettings, useAppStore, useT } from '../lib/app-store'
import { peopleHere } from './people/shown'
import { useReadAloud } from './read-aloud/controller'
import { getEngine, isEpub, useReader } from './reader-store'

/** A book with fewer names than this is no novel to lose anybody in. */
const MANY = 10
/** How long a page is read before the hint comes, in ms: not as pages are turned. */
const REST = 1500
/** What the reader may be busy with: whatever lies over the page or has the footer's place. */
const BUSY = '.popover, .menu, .dialog-backdrop, .toast, .reader-notice, .rating-ask, .read-aloud-bar, .jump-history, .reading-pane'

/** Whether somebody was named in a chapter before the one in view: there is something to look back on. */
async function metBefore(): Promise<boolean> {
  const here = peopleHere()
  const engine = getEngine()
  if (!here || !isEpub(engine)) return false
  const met = await here.people.met(here.until)
  const [first] = met.map((m) => m.first).sort((a, b) => a.chapter - b.chapter || a.at - b.at)
  if (!first) return false
  const label = (await engine.whereIs(first))?.label
  const now = useReader.getState().relocation?.chapterLabel
  // (chapters the contents don't name are told apart by their files)
  return label && now ? label !== now : first.chapter < here.until.chapter
}

/**
 * Whether to tell the reader that a name can be pressed, and the way to put that away. Once in the
 * life of a library: in the first novel whose second chapter is reached, as its page is being read
 * and nothing else asks for the reader (`free`: nor has anything else the footer's place). Shown is
 * told. It goes with the chapter, or as somebody's card is opened.
 */
export function usePeopleHint(free: boolean): (() => void) | null {
  const told = useAppStore((s) => !!s.settings.peopleHinted)
  const many = useReader((s) => s.people >= MANY)
  const page = useReader((s) => s.relocation)
  const busy = useReader((s) => !!(s.selection || s.person || s.activeAnnotation || s.noteEditor || s.bookNote || s.lookup || s.panel || s.cardDraft))
  const reading = useReadAloud((s) => s.phase !== 'off')
  const quiet = free && !busy && !reading
  /** the chapter it is shown in */
  const [shown, setShown] = useState<string | null>(null)
  const close = useCallback(() => setShown(null), [])

  useEffect(() => {
    if (told || !many || !quiet || !page) return
    let live = true
    const timer = setTimeout(() => {
      metBefore()
        .then((before) => {
          if (!before || !live || useAppStore.getState().settings.peopleHinted || document.querySelector(BUSY)) return
          setShown(page.chapterId ?? '')
          void updateSettings({ peopleHinted: true })
        })
        .catch((err: unknown) => console.warn('people: no answer', err))
    }, REST)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [told, many, quiet, page])

  const person = useReader((s) => !!s.person)
  const over = person || (!!page && shown !== null && shown !== (page.chapterId ?? ''))
  useEffect(() => {
    if (over) close()
  }, [over, close])
  return shown !== null && quiet && !over ? close : null
}

/** 「點人名，可以看這個人是誰」, in the footer where the chapter's name goes, as the reader's other notices are. */
export function PeopleHint({ onClose }: { onClose: () => void }): React.JSX.Element {
  const t = useT()
  return (
    <div className="zh-prompt footer-notice" role="status" data-testid="people-hint">
      <span className="zh-prompt-text">{t('peopleHint')}</span>
      <div className="zh-prompt-actions">
        <button className="zh-prompt-btn footer-notice-close" aria-label={t('close')} title={t('close')} onClick={onClose}>
          <IconX />
        </button>
      </div>
    </div>
  )
}
