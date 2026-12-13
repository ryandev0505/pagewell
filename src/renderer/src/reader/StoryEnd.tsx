import { useEffect, useState } from 'react'
import { useT } from '../lib/app-store'
import { useReader } from './reader-store'

/**
 * At the end of a book's story, in the footer, where the chapter's name was: the book is
 * read, and how long the reader spent with it. Quietly, as the last line of a book is.
 */
export function StoryEnd(): React.JSX.Element {
  const t = useT()
  const bookId = useReader((s) => s.bookId)
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    let live = true
    void window.folio.getLibrary().then((library) => {
      const days = library.stats.books?.[bookId] ?? {}
      if (live) setSeconds(Object.values(days).reduce((sum, n) => sum + n, 0))
    })
    return () => {
      live = false
    }
  }, [bookId])
  const minutes = Math.round(seconds / 60)
  const time = minutes >= 60 ? t('hoursMinutes', { h: Math.floor(minutes / 60), m: minutes % 60 }) : minutes === 1 ? t('minutesNOne') : t('minutesN', { n: minutes })
  return (
    <span className="footer-chapter footer-end" data-testid="story-end">
      {minutes ? t('storyEndedAfter', { time }) : t('storyEnded')}
    </span>
  )
}
