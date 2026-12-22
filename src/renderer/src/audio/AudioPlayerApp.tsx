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
import { useMediaSession } from './media-session'

const SKIP_SECONDS = 15
const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2]
const SLEEP_MINUTES = [5, 10, 15, 30, 45, 60]

export function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** Saved position: "seconds" for a single file, "track:seconds" for chaptered audiobooks. */
export function parseAudioLocation(location: string | undefined): { track: number; time: number } {
  if (!location) return { track: 0, time: 0 }
  const [a, b] = location.split(':')
  return b === undefined ? { track: 0, time: Number(a) || 0 } : { track: Number(a) || 0, time: Number(b) || 0 }
}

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
  const resumeAt = useRef(0)
  const autoplay = useRef(false)
  // the audio source is attached only after the saved position is known
  const [dataReady, setDataReady] = useState(false)
  const finishedRef = useRef(false)
  /** the place the main process has from this window: the one it opened at, or sent since */
  const sentPlace = useRef<string | undefined>(undefined)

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
      finishedRef.current = !!record?.finished
      if (record) document.title = record.title
      const data = await window.folio.getBookData(bookId)
      sentPlace.current = data.location
      const loc = parseAudioLocation(data.location)
      const count = record?.tracks?.length ?? 0
      setTrack(count ? Math.min(Math.max(0, loc.track), count - 1) : 0)
      resumeAt.current = loc.time
      setDataReady(true)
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
      offSettings()
    }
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
  const send = (pos: { location: string; progress: number }): void => {
    sentPlace.current = pos.location
    void window.folio.saveBookData(bookId, pos)
  }
  const save = (): void => {
    const pos = position()
    if (pos) send(pos)
  }

  // position saving, listening time (counts toward Reading Goals) and the sleep timer
  useEffect(() => {
    const saveTimer = setInterval(() => playing && save(), 5000)
    const listenTimer = setInterval(() => playing && window.folio.addReadingTime(15, bookId), 15000)
    const sleepTimer = setInterval(() => {
      if (sleepAt && Date.now() >= sleepAt) {
        audioRef.current?.pause()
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
      const pos = position()
      // (as the reader's window does: a paused player left open doesn't take back the place
      // listened to since on another PC)
      if (pos && (audioRef.current?.currentTime ?? 0) > 0) window.folio.saveBookDataSync(bookId, pos.location === sentPlace.current ? {} : pos)
    }
    window.addEventListener('beforeunload', flush)
    return () => window.removeEventListener('beforeunload', flush)
  })

  const toggle = (): void => {
    const audio = audioRef.current
    if (!audio) return
    if (audio.paused) void audio.play()
    else audio.pause()
  }
  const skip = (seconds: number): void => {
    const audio = audioRef.current
    if (audio) audio.currentTime = Math.max(0, Math.min(audio.duration || 0, audio.currentTime + seconds))
  }
  const goToTrack = (i: number, play: boolean): void => {
    if (i < 0 || i >= tracks.length || i === track) return
    save()
    resumeAt.current = 0
    autoplay.current = play
    setTime(0)
    setDuration(0)
    setTrack(i)
    send({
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
        goToTrack(track + (e.key === 'ArrowRight' ? 1 : -1), !audio.paused)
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
        audio.pause()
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
          if (resumeAt.current > 0 && resumeAt.current < audio.duration - 2) audio.currentTime = resumeAt.current
          resumeAt.current = 0
          if (!multi && !book?.duration && Number.isFinite(audio.duration)) void window.folio.updateBook(bookId, { duration: audio.duration })
          if (autoplay.current) {
            autoplay.current = false
            void audio.play()
          }
        }}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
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
          <button className="btn subtle audio-chapter" data-testid="audio-chapter" title={t('chapters')} onClick={(e) => chapterMenu(e.currentTarget)}>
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
          <button className="btn subtle" title={t('playbackSpeed')} aria-label={t('playbackSpeed')} onClick={(e) => speedMenu(e.currentTarget)}>
            <IconSpeed />
            <span className="audio-rate">{rate}×</span>
          </button>
          <button
            className={`btn subtle${sleepAt ? ' on' : ''}`}
            title={t('sleepTimer')}
            aria-label={t('sleepTimer')}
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
      </div>
      <MenuHost />
      <DialogHost />
    </div>
  )
}
