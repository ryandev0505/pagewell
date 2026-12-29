import { useEffect, useState } from 'react'
import { IconX } from '../components/Icons'
import { useT } from '../lib/app-store'
import { fileKey, isLost, toggleNotes, useReader } from './reader-store'

/** The copy of a book whose notice stands in this window: until it is answered, or the book is closed. */
let standing: string | null = null

interface Notice {
  highlights: number
  bookmarks: number
  /** where it is kept that this copy has had its notice */
  said: string
  answered: () => void
}

/** How many of the book's highlights and bookmarks aren't in this copy of it, if that is still to be said. */
export function useLostNotice(): Notice | null {
  const highlights = useReader((s) => s.data.annotations.filter(isLost).length)
  const bookmarks = useReader((s) => s.data.bookmarks.filter(isLost).length)
  const bookId = useReader((s) => s.bookId)
  const [, setAnswered] = useState(false)
  const said = `folio:lost-notice:${bookId}:${fileKey() ?? ''}`
  if (!(highlights + bookmarks) || (standing !== said && localStorage.getItem(said))) return null
  return {
    highlights,
    bookmarks,
    said,
    answered: () => {
      standing = null
      setAnswered(true)
    }
  }
}

/**
 * "1 highlight couldn't be found in this copy. It's kept in your notes.": said once for each
 * copy of a book, seen or not, in the footer where the chapter's name goes, as the question
 * about its characters is (its look is that one's: .zh-prompt). Nothing is lost and nothing is broken,
 * so it hides no line of the page and is no warning.
 */
export function LostNotice({ highlights, bookmarks, said, answered }: Notice): React.JSX.Element {
  const t = useT()
  useEffect(() => {
    standing = said
    localStorage.setItem(said, '1')
  }, [said])
  const n = highlights + bookmarks
  const text = !bookmarks
    ? t(n === 1 ? 'lostHighlightsOne' : 'lostHighlights', { n })
    : !highlights
      ? t(n === 1 ? 'lostBookmarksOne' : 'lostBookmarks', { n })
      : t('lostBoth', { n })
  return (
    <div className="zh-prompt footer-notice lost-notice" role="status">
      <span className="zh-prompt-text">{text}</span>
      <div className="zh-prompt-actions">
        <button
          className="zh-prompt-btn accent"
          onClick={() => {
            answered()
            const tab = highlights ? 'notes' : 'bookmarks'
            const { notesOpen, notesTab } = useReader.getState()
            if (!notesOpen || notesTab !== tab) toggleNotes(tab)
          }}
        >
          {t('showThem')}
        </button>
        <button className="zh-prompt-btn footer-notice-close" aria-label={t('close')} title={t('close')} onClick={answered}>
          <IconX />
        </button>
      </div>
    </div>
  )
}
