import type { BookRecord } from '@shared/types'
import { IconCollection, IconFinished, IconWantToRead } from '../components/Icons'
import { useT } from '../lib/app-store'
import { openBook } from './actions'
import type { SectionId } from './filter'
import { useLibrary } from './library-store'

/** A line of help, with the names it quotes (「想讀」, “想读”) never broken across lines. */
function unbroken(text: string): React.ReactNode[] {
  return text.split(/(「[^」]*」|“[^”]*”)/).map((part, i) =>
    i % 2 ? (
      <span key={i} className="term">
        {part}
      </span>
    ) : (
      part
    )
  )
}

/**
 * A page of the library with no books on it: what comes here, how to put a book here, and
 * one button for the next step.
 */
export function EmptyPage({ section, books }: { section: SectionId; books: BookRecord[] }): React.JSX.Element {
  const t = useT()
  const go = (to: SectionId) => (): void => useLibrary.getState().setSection(to)
  let icon: React.ReactNode
  let title: string
  let help: string
  let action: { label: string; run(): void }
  if (section === 'want') {
    icon = <IconWantToRead />
    title = t('emptyWantTitle')
    help = t('emptyWantHelp')
    action = { label: t('browseFreeBooks'), run: go('store') }
  } else if (section === 'finished') {
    icon = <IconFinished />
    title = t('emptyFinishedTitle')
    help = t('emptyFinishedHelp')
    // the next step to a finished book: the one being read
    const reading = books
      .filter((b) => b.lastOpenedAt && !b.finished)
      .sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))[0]
    action = reading
      ? { label: t('resumeTitle', { title: reading.title }), run: () => openBook(reading.id) }
      : { label: t('browseFreeBooks'), run: go('store') }
  } else {
    icon = <IconCollection />
    title = t('emptyCollectionTitle')
    help = t('emptyCollectionHelp')
    action = { label: t('goToAll'), run: go('all') }
  }
  return (
    <div className="empty-state page-empty fill">
      {icon}
      <h2>{title}</h2>
      <p>{unbroken(help)}</p>
      <button className="btn" onClick={action.run}>
        <span className="page-empty-action">{action.label}</span>
      </button>
    </div>
  )
}
