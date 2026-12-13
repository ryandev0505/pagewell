import { useEffect } from 'react'
import type { BookRecord } from '@shared/types'
import { coverUrl } from '../components/BookCover'

interface NowPlaying {
  book: BookRecord | null
  /** the chapter playing, in a book of chapters */
  chapter?: string
  playing: boolean
  audio: HTMLAudioElement | null
  skip(seconds: number): void
  /** undefined at the first or the last chapter, or in a book of one file */
  previousChapter?: () => void
  nextChapter?: () => void
}

const SKIP_SECONDS = 15

/**
 * The audiobook in Windows' media flyout and on the lock screen: its title, author and
 * cover, and the buttons there and the keyboard's media keys: play and pause, skip back and
 * on, seek, and the previous and next chapter.
 */
export function useMediaSession({ book, chapter, playing, audio, skip, previousChapter, nextChapter }: NowPlaying): void {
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

  useEffect(() => {
    if (!session || !audio) return
    const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null): void => {
      try {
        session.setActionHandler(action, handler)
      } catch {
        // an action this Chromium doesn't know
      }
    }
    set('play', () => void audio.play())
    set('pause', () => audio.pause())
    set('seekbackward', (d) => skip(-(d.seekOffset ?? SKIP_SECONDS)))
    set('seekforward', (d) => skip(d.seekOffset ?? SKIP_SECONDS))
    set('seekto', (d) => {
      if (d.seekTime !== undefined) audio.currentTime = d.seekTime
    })
    // no button for a chapter that isn't there
    set('previoustrack', previousChapter ? () => previousChapter() : null)
    set('nexttrack', nextChapter ? () => nextChapter() : null)
  }, [session, audio, skip, previousChapter, nextChapter])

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
