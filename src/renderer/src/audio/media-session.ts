import { useEffect, useRef } from 'react'
import type { BookRecord } from '@shared/types'
import { coverUrl } from '../components/BookCover'

interface NowPlaying {
  book: BookRecord | null
  /** the chapter playing, in a book of chapters */
  chapter?: string
  playing: boolean
  audio: HTMLAudioElement | null
  skip(seconds: number): void
  play(): void
  pause(): void
  /** undefined at the first or the last chapter, or in a book of one file */
  previousChapter?: () => void
  nextChapter?: () => void
}

const SKIP_SECONDS = 15

function setAction(session: MediaSession, action: MediaSessionAction, handler: MediaSessionActionHandler | null): void {
  try {
    session.setActionHandler(action, handler)
  } catch {
    // an action this Chromium doesn't know
  }
}

/**
 * The audiobook in Windows' media flyout and on the lock screen: its title, author and
 * cover, and the buttons there and the keyboard's media keys: play and pause, skip back and
 * on, seek, and the previous and next chapter.
 */
export function useMediaSession({ book, chapter, playing, audio, skip, play, pause, previousChapter, nextChapter }: NowPlaying): void {
  const session = typeof navigator !== 'undefined' && 'mediaSession' in navigator ? navigator.mediaSession : null

  useEffect(() => {
    if (!session || !book) return
    session.metadata = new MediaMetadata({
      title: book.title,
      artist: book.author,
      album: chapter ?? '',
      artwork: book.hasCover ? [{ src: new URL(coverUrl(book), location.href).href, sizes: '512x512', type: 'image/jpeg' }] : []
    })
  }, [session, book, chapter])

  useEffect(() => {
    if (session) session.playbackState = playing ? 'playing' : 'paused'
  }, [session, playing])

  // the player makes new functions each time it draws: the session's handlers call the latest
  // ones, and are handed over again only when a chapter button comes or goes
  const latest = useRef({ skip, play, pause, previousChapter, nextChapter })
  latest.current = { skip, play, pause, previousChapter, nextChapter }
  const hasPrevious = !!previousChapter
  const hasNext = !!nextChapter

  useEffect(() => {
    if (!session || !audio) return
    const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null): void => setAction(session, action, handler)
    set('play', () => latest.current.play())
    set('pause', () => latest.current.pause())
    set('seekbackward', (d) => latest.current.skip(-(d.seekOffset ?? SKIP_SECONDS)))
    set('seekforward', (d) => latest.current.skip(d.seekOffset ?? SKIP_SECONDS))
    set('seekto', (d) => {
      if (d.seekTime !== undefined) audio.currentTime = d.seekTime
    })
  }, [session, audio])

  useEffect(() => {
    if (!session || !audio) return
    const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null): void => setAction(session, action, handler)
    // no button for a chapter that isn't there
    set('previoustrack', hasPrevious ? () => latest.current.previousChapter?.() : null)
    set('nexttrack', hasNext ? () => latest.current.nextChapter?.() : null)
  }, [session, audio, hasPrevious, hasNext])

  // where in the chapter, for the flyout's timeline
  useEffect(() => {
    if (!session || !audio) return
    const update = (): void => {
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) return
      try {
        session.setPositionState({ duration: audio.duration, playbackRate: audio.playbackRate, position: Math.min(audio.currentTime, audio.duration) })
      } catch {
        // a position the session refuses (a duration still unknown)
      }
    }
    audio.addEventListener('loadedmetadata', update)
    audio.addEventListener('seeked', update)
    audio.addEventListener('ratechange', update)
    audio.addEventListener('play', update)
    return () => {
      audio.removeEventListener('loadedmetadata', update)
      audio.removeEventListener('seeked', update)
      audio.removeEventListener('ratechange', update)
      audio.removeEventListener('play', update)
    }
  }, [session, audio])

  // nothing playing once the window goes
  useEffect(
    () => () => {
      if (session) session.metadata = null
    },
    [session]
  )
}
