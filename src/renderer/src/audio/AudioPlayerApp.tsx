import { useEffect, useRef, useState } from 'react'
import type { BookRecord } from '@shared/types'
import { BookCover, coverUrl } from '../components/BookCover'
import { DialogHost, showToast } from '../components/Dialogs'
import appIcon from '../../../../build/icon-small.svg'
import {
  IconList,
  IconMoon,
  IconNext,
  IconPause,
  IconPlay,
  IconPrevious,
  IconSkipBack,
  IconSkipForward,
  IconSpeed,
  IconVolume
} from '../components/Icons'
import { MenuHost, openMenuBelow } from '../components/Menu'
import { partOf } from '../lib/albums'
import { useAppStore, useLibraryDark, useT } from '../lib/app-store'
import '../styles/library.css'
import '../styles/audio.css'
import { useListenOn } from './listen-on'
import { ListenOnNotice } from './ListenOnNotice'
import { formatTime, locationIn, parseAudioLocation } from './location'
import { useMediaSession } from './media-session'

const SKIP_SECONDS = 15
const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2]
const SLEEP_MINUTES = [5, 10, 15, 30, 45, 60]

/** A moment to go to, not so near the end that the sound is over at once. */
const beforeEnd = (seconds: number, duration: number): number => Math.max(0, Math.min(seconds, duration - 1))

/** Audiobook player window. */
export default function AudioPlayerApp({ bookId }: { bookId: string }): React.JSX.Element {
  const t = useT()
  const dark = useLibraryDark()
  const audioRef = useRef<HTMLAudioElement>(null)
  const [book, setBook] = useState<BookRecord | null>(null)
  const [track, setTrack] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [scrub, setScrub] = useState<number | null>(null)
  const [rate, setRate] = useState(1)
  const [volume, setVolume] = useState(1)
  const [sleepAt, setSleepAt] = useState<number | null>(null)
  const [, forceTick] = useState(0)
  /** where the sound is to start once it is loaded; `gone`: the reader asked to go there */
  const resumeAt = useRef({ time: 0, gone: false })
  const autoplay = useRef(false)
  /** of the book's own, as soon as it is known */
  const trackCount = useRef(0)
  // the audio source is attached only after the saved position is known
  const [dataReady, setDataReady] = useState(false)
  const finishedRef = useRef(false)

  // streaming audiobooks (LibriVox) are a list of chapter tracks
  const tracks = book?.tracks ?? []
  const multi = tracks.length > 0
  // a file that is one part of its book, when it has the book's title
  const part = book ? partOf(book) : undefined
  const before = tracks.slice(0, track).reduce((n, tr) => n + (tr.duration ?? 0), 0)
  const bookTotal = tracks.reduce((n, tr) => n + (tr.duration ?? 0), 0)

  // book + settings + saved position
  useEffect(() => {
    void window.folio.getLibrary().then(async (state) => {
      useAppStore.getState().setSettings(state.settings)
      const record = state.books.find((b) => b.id === bookId) ?? null
      setBook(record)
      // (one listened to before, on no day known, is finished today like any other)
      finishedRef.current = !!record?.finished && !!record.finishedAt
      if (record) document.title = record.title
      const data = await window.folio.getBookData(bookId)
      const count = record?.tracks?.length ?? 0
      trackCount.current = count
      place.opened(data)
      const loc = parseAudioLocation(locationIn(count, data.location ?? ''))
      setTrack(loc.track)
      resumeAt.current = { time: loc.time, gone: false }
      setDataReady(true)
    })
    const offData = window.folio.onBookDataChanged((id, data) => {
      if (id === bookId) place.came(data)
    })
    const off = window.folio.onLibraryChanged((state) => {
      useAppStore.getState().setSettings(state.settings)
      const record = state.books.find((b) => b.id === bookId)
      if (record) setBook(record)
      else window.folio.closeWindow()
    })
    // app theme and language changes made in the library window
    const offSettings = window.folio.onSettingsChanged((settings) => useAppStore.getState().setSettings(settings))
    return () => {
      off()
      offData()
      offSettings()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId])

  useEffect(() => {
    document.documentElement.dataset.appearance = dark ? 'dark' : 'light'
    window.folio.setTitleBarColors(dark ? { color: '#23211f', symbolColor: '#ece6dc' } : { color: '#eeeae4', symbolColor: '#2f2b28' })
  }, [dark])

  /** Current position and whole-book progress, or null before anything is loaded. */
  const position = (): { location: string; progress: number } | null => {
    const audio = audioRef.current
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return null
    const seconds = Math.floor(audio.currentTime)
    if (!multi) return { location: String(seconds), progress: Math.min(1, audio.currentTime / audio.duration) }
    const total = bookTotal || audio.duration
    return { location: `${track}:${seconds}`, progress: Math.min(1, (before + audio.currentTime) / total) }
  }
  /** Whether it plays, or will once the sound is loaded. */
  const goesOn = (): boolean => playing || autoplay.current
  /** Opens a track at a moment, or has the one that is being loaded start there. */
  const openTrack = (i: number, at: { time: number; gone: boolean }, play: boolean): void => {
    resumeAt.current = at
    autoplay.current = play
    // (also after the end of the one before, which has paused by itself: what it says is what a press does)
    if (play) setPlaying(true)
    setTime(at.time)
    setDuration(0)
    setTrack(i)
  }
  const place = useListenOn({
    position,
    isPlaying: goesOn,
    own: (location) => locationIn(trackCount.current, location),
    goTo: (location) => {
      const to = parseAudioLocation(location)
      const audio = audioRef.current
      const loaded = to.track === track && !!audio && audio.readyState >= HTMLMediaElement.HAVE_METADATA
      // (one that isn't loaded is held to its end once it is: the length it is listed with may be wrong)
      const time = loaded ? beforeEnd(to.time, audio.duration) : to.time
      if (loaded) audio.currentTime = time
      else openTrack(to.track, { time, gone: true }, goesOn())
      return locationIn(tracks.length, `${to.track}:${time}`)
    },
    save: (at) => void window.folio.saveBookData(bookId, at)
  })
  const { save } = place

  /** The sound that was to go on doesn't: no pause tells of it. */
  const stops = (): void => {
    autoplay.current = false
    setPlaying(false)
  }
  /** Pauses, also a chapter that is to play once it is loaded. */
  const pause = (): void => {
    if (autoplay.current) stops()
    audioRef.current?.pause()
  }

  // position saving, listening time (counts toward Reading Goals) and the sleep timer
  useEffect(() => {
    const saveTimer = setInterval(() => playing && save(), 5000)
    const listenTimer = setInterval(() => playing && window.folio.addReadingTime(15, bookId), 15000)
    const sleepTimer = setInterval(() => {
      if (sleepAt && Date.now() >= sleepAt) {
        pause()
        setSleepAt(null)
      }
      forceTick((n) => n + 1)
    }, 1000)
    window.folio.setKeepAwake(false)
    return () => {
      clearInterval(saveTimer)
      clearInterval(listenTimer)
      clearInterval(sleepTimer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, sleepAt, track])

  useEffect(() => {
    const flush = (): void => {
      // (as the reader's window does: a paused player left open doesn't take back the place
      // listened to since on another PC)
      if ((audioRef.current?.currentTime ?? 0) > 0) window.folio.saveBookDataSync(bookId, place.atClosing())
    }
    window.addEventListener('beforeunload', flush)
    return () => window.removeEventListener('beforeunload', flush)
  })

  const toggle = (): void => {
    const audio = audioRef.current
    if (audio?.error) {
      // (the element gives up on a source that failed: it is loaded anew, from where it stopped, or
      // as it was to be the first time)
      const gone = audio.readyState > HTMLMediaElement.HAVE_NOTHING || resumeAt.current.gone
      openTrack(track, { time: parseAudioLocation(place.here().location).time, gone }, true)
      audio.load()
    } else if (audio?.paused && !autoplay.current) void audio.play()
    else pause()
  }
  const skip = (seconds: number): void => {
    const audio = audioRef.current
    if (audio) audio.currentTime = Math.max(0, Math.min(audio.duration || 0, audio.currentTime + seconds))
  }
  const goToTrack = (i: number, play: boolean): void => {
    if (i < 0 || i >= tracks.length || i === track) return
    save()
    openTrack(i, { time: 0, gone: false }, play)
    place.sends({
      location: `${i}:0`,
      progress: bookTotal ? Math.min(1, tracks.slice(0, i).reduce((n, tr) => n + (tr.duration ?? 0), 0) / bookTotal) : 0
    })
  }

  useMediaSession({
    book,
    chapter: multi ? tracks[track]?.title : part,
    playing,
    audio: audioRef.current,
    skip,
    play: () => audioRef.current?.paused && !autoplay.current && toggle(),
    pause,
    previousChapter: multi && track > 0 ? () => goToTrack(track - 1, playing) : undefined,
    nextChapter: multi && track < tracks.length - 1 ? () => goToTrack(track + 1, playing) : undefined
  })

  // keyboard: Space, Ctrl+←/→ (15 s), Ctrl+↑/↓ (volume), Ctrl+. (pause), Ctrl+Shift+←/→ (chapters)
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const audio = audioRef.current
      if (!audio) return
      const ctrl = e.ctrlKey || e.metaKey
      if (e.key === ' ' && !ctrl) {
        e.preventDefault()
        toggle()
      } else if (ctrl && e.shiftKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
        e.preventDefault()
        goToTrack(track + (e.key === 'ArrowRight' ? 1 : -1), goesOn())
      } else if (ctrl && e.key === 'ArrowRight') {
        e.preventDefault()
        skip(SKIP_SECONDS)
      } else if (ctrl && e.key === 'ArrowLeft') {
        e.preventDefault()
        skip(-SKIP_SECONDS)
      } else if (ctrl && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault()
        const v = Math.max(0, Math.min(1, audio.volume + (e.key === 'ArrowUp' ? 0.1 : -0.1)))
        audio.volume = v
        setVolume(v)
      } else if (ctrl && e.key === '.') {
        e.preventDefault()
        pause()
      } else if (ctrl && e.key.toLowerCase() === 'w') {
        e.preventDefault()
        window.folio.closeWindow()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const speedMenu = (el: HTMLElement): void =>
    openMenuBelow(el, [
      { header: t('playbackSpeed') },
      ...SPEEDS.map((s) => ({
        label: `${s}×`,
        checked: rate === s,
        onSelect: () => {
          if (audioRef.current) audioRef.current.playbackRate = s
          setRate(s)
        }
      }))
    ])

  const sleepMenu = (el: HTMLElement): void =>
    openMenuBelow(el, [
      { header: t('sleepTimer') },
      { label: t('off'), checked: !sleepAt, onSelect: () => setSleepAt(null) },
      ...SLEEP_MINUTES.map((m) => ({
        label: t('minutesN', { n: m }),
        onSelect: () => {
          setSleepAt(Date.now() + m * 60_000)
          showToast(t('sleepIn', { t: formatTime(m * 60) }))
        }
      }))
    ])

  const chapterMenu = (el: HTMLElement): void =>
    openMenuBelow(el, [
      { header: t('chapters') },
      ...tracks.map((tr, i) => ({
        label: `${i + 1}. ${tr.title || ''}`.trim(),
        checked: i === track,
        onSelect: () => goToTrack(i, true)
      }))
    ])

  const src = !dataReady ? undefined : multi ? tracks[track]?.url : window.folio.bookFileUrl(bookId)
  const shown = scrub ?? time
  const total = duration || (multi ? (tracks[track]?.duration ?? 0) : book?.duration || 0)
  const remaining = multi ? Math.max(0, (bookTotal || total) - before - shown) : Math.max(0, total - shown)
  return (
    <div className="audio-root">
      {book?.hasCover && <div className="audio-backdrop" style={{ backgroundImage: `url("${coverUrl(book)}")` }} />}
      <header className="audio-titlebar drag">
        <img src={appIcon} alt="" width={16} height={16} />
        <span>{t('audiobooks')}</span>
      </header>
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const audio = e.currentTarget
          setDuration(audio.duration)
          audio.playbackRate = rate
          audio.volume = volume
          // (a book, or a chapter, that was heard to its end starts anew; but the reader goes where they said)
          const { time: at, gone } = resumeAt.current
          if (gone) audio.currentTime = beforeEnd(at, audio.duration)
          else if (at > 0 && at < audio.duration - 2) audio.currentTime = at
          resumeAt.current = { time: 0, gone: false }
          if (!multi && !book?.duration && Number.isFinite(audio.duration)) void window.folio.updateBook(bookId, { duration: audio.duration })
          if (autoplay.current) {
            autoplay.current = false
            void audio.play()
          }
        }}
        onTimeUpdate={(e) => {
          setTime(e.currentTarget.currentTime)
          place.shown()
        }}
        // (moved while paused: a place of its own, from now and not from when the window is closed)
        onSeeked={(e) => e.currentTarget.paused && !autoplay.current && save()}
        onError={() => {
          stops()
          showToast(t(multi ? 'streamFailed' : 'audioFailed'), 6000)
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false)
          save()
        }}
        onEnded={() => {
          if (multi && track < tracks.length - 1) {
            goToTrack(track + 1, true)
            return
          }
          setPlaying(false)
          save()
          if (book && !finishedRef.current) {
            finishedRef.current = true
            void window.folio.updateBook(book.id, { finished: true })
            showToast(t('addedToFinished'))
          }
        }}
      />
      <div className="audio-body">
        <div className="audio-cover">{book && <BookCover book={book} />}</div>
        <div className="audio-title" title={book?.title}>
          {book?.title}
        </div>
        {part && (
          <div className="audio-part" title={part}>
            {part}
          </div>
        )}
        <div className="audio-author">{book?.author || t('unknownAuthor')}</div>
        {multi && (
          <button
            className="btn subtle audio-chapter"
            data-testid="audio-chapter"
            title={t('chapters')}
            aria-haspopup="menu"
            onClick={(e) => chapterMenu(e.currentTarget)}
          >
            <IconList />
            <span className="audio-chapter-count">
              {track + 1}/{tracks.length}
            </span>
            <span>{tracks[track]?.title}</span>
          </button>
        )}
        <div className="audio-scrubber">
          <input
            className="slider"
            type="range"
            min={0}
            max={total}
            step={1}
            value={shown}
            aria-label={t('playbackPosition')}
            aria-valuetext={`${formatTime(shown)} / ${formatTime(total)}`}
            onChange={(e) => setScrub(Number(e.target.value))}
            onPointerUp={() => {
              if (scrub !== null && audioRef.current) audioRef.current.currentTime = scrub
              setScrub(null)
            }}
            onKeyUp={() => {
              if (scrub !== null && audioRef.current) audioRef.current.currentTime = scrub
              setScrub(null)
            }}
            style={{ '--fill': `${total ? (shown / total) * 100 : 0}%` } as React.CSSProperties}
          />
          <div className="audio-times">
            <span>{formatTime(shown)}</span>
            <span>{t('timeRemaining', { t: formatTime(remaining) })}</span>
          </div>
        </div>
        <div className="audio-controls">
          {multi && (
            <button
              className="btn subtle audio-btn"
              aria-label={t('previousChapter')}
              title={t('previousChapter')}
              disabled={track === 0}
              onClick={() => goToTrack(track - 1, playing)}
            >
              <IconPrevious />
            </button>
          )}
          <button className="btn subtle audio-btn" aria-label={t('skipBack')} title={t('skipBack')} onClick={() => skip(-SKIP_SECONDS)}>
            <IconSkipBack />
          </button>
          <button
            className="btn accent audio-btn play"
            aria-label={playing ? t('pause') : t('play')}
            title={playing ? t('pause') : t('play')}
            onClick={toggle}
          >
            {playing ? <IconPause /> : <IconPlay />}
          </button>
          <button className="btn subtle audio-btn" aria-label={t('skipForward')} title={t('skipForward')} onClick={() => skip(SKIP_SECONDS)}>
            <IconSkipForward />
          </button>
          {multi && (
            <button
              className="btn subtle audio-btn"
              aria-label={t('nextChapter')}
              title={t('nextChapter')}
              disabled={track >= tracks.length - 1}
              onClick={() => goToTrack(track + 1, playing)}
            >
              <IconNext />
            </button>
          )}
        </div>
        <div className="audio-extras">
          <button
            className="btn subtle"
            title={t('playbackSpeed')}
            aria-label={t('playbackSpeed')}
            aria-haspopup="menu"
            onClick={(e) => speedMenu(e.currentTarget)}
          >
            <IconSpeed />
            <span className="audio-rate">{rate}×</span>
          </button>
          <button
            className={`btn subtle${sleepAt ? ' on' : ''}`}
            title={t('sleepTimer')}
            aria-label={t('sleepTimer')}
            aria-haspopup="menu"
            onClick={(e) => sleepMenu(e.currentTarget)}
          >
            <IconMoon />
            {sleepAt ? <span className="audio-rate">{formatTime((sleepAt - Date.now()) / 1000)}</span> : null}
          </button>
          <label className="audio-volume" title={t('volume')}>
            <IconVolume />
            <input
              className="slider"
              style={{ '--fill': `${volume * 100}%` } as React.CSSProperties}
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              aria-label={t('volume')}
              onChange={(e) => {
                const v = Number(e.target.value)
                setVolume(v)
                if (audioRef.current) audioRef.current.volume = v
              }}
            />
          </label>
        </div>
        <ListenOnNotice place={place} chapters={multi} />
      </div>
      <MenuHost />
      <DialogHost />
    </div>
  )
}
