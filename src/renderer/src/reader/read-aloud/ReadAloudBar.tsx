import { useEffect, useState } from 'react'
import { bookLanguageName } from '@shared/language'
import type { Language } from '@shared/types'
import { showToast } from '../../components/Dialogs'
import { IconInfo, IconMoon, IconNext, IconPause, IconPlay, IconPrevious, IconSpeed, IconStop, IconVoice, IconX } from '../../components/Icons'
import { openMenuAbove, type MenuItem } from '../../components/Menu'
import { useAppStore, useT } from '../../lib/app-store'
import { READ_ALOUD_RATES, readAloud, SLEEP_MINUTES, useReadAloud } from './controller'
import { shortVoiceName, voicesFor, type VoiceInfo } from './voices'

/** 14:05 (minutes and seconds), 1:02:05 past an hour. */
function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/**
 * A button of the bar pressed with the mouse leaves the focus where it was, so that Space
 * goes on pausing and playing instead of pressing that button again. (Tabbed to, a button
 * takes Space as buttons do.)
 */
function keepFocus(e: React.MouseEvent): void {
  e.preventDefault()
}

/** "Yating — 中文（台灣）": a voice by its own name and its language. */
function voiceLabel(voice: VoiceInfo, language: Language): string {
  return `${shortVoiceName(voice)} — ${bookLanguageName(voice.lang, language)}`
}

/**
 * The read-aloud bar, at the foot of the page while a voice reads: the sentence before,
 * play and pause, the next sentence; the speed, the voice and the sleep timer; and stop.
 * When no voice reads the book's language, it says so and opens Windows' speech settings.
 */
export function ReadAloudBar(): React.JSX.Element | null {
  const t = useT()
  const phase = useReadAloud((s) => s.phase)
  const rate = useReadAloud((s) => s.rate)
  const voice = useReadAloud((s) => s.voice)
  const voices = useReadAloud((s) => s.voices)
  const lang = useReadAloud((s) => s.lang)
  const sleep = useReadAloud((s) => s.sleep)
  const language = useAppStore((s) => s.settings.language)
  const [, setTick] = useState(0)

  // the time left on the sleep timer, by the second
  useEffect(() => {
    if (sleep?.kind !== 'minutes') return
    const timer = setInterval(() => setTick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [sleep])

  // a voice added in Windows' settings while the bar said there was none: read with it
  useEffect(() => {
    if (phase !== 'novoice') return
    const retry = (): void => void readAloud.retryVoices()
    window.addEventListener('focus', retry)
    window.speechSynthesis?.addEventListener('voiceschanged', retry)
    return () => {
      window.removeEventListener('focus', retry)
      window.speechSynthesis?.removeEventListener('voiceschanged', retry)
    }
  }, [phase])

  if (phase === 'off') return null

  const voiceMenu = (el: HTMLElement): void => {
    const fitting = voicesFor(lang, voices)
    const others = voices.filter((v) => !fitting.includes(v))
    const item = (v: VoiceInfo): MenuItem => ({ label: voiceLabel(v, language), checked: voice?.id === v.id, onSelect: () => readAloud.setVoice(v) })
    openMenuAbove(el, [
      { header: t('readAloudVoice') },
      ...fitting.map(item),
      ...(others.length ? [{ label: t('otherLanguageVoices'), submenu: others.map(item) }] : []),
      { separator: true },
      { label: t('addVoices'), onSelect: () => readAloud.openSpeechSettings() }
    ])
  }

  if (phase === 'novoice') {
    return (
      <div className="read-aloud-bar novoice" role="group" aria-label={t('readAloudControls')} data-testid="read-aloud-bar" onMouseDown={keepFocus}>
        <IconInfo className="ra-info" aria-hidden="true" />
        <span className="ra-message" role="status">
          {t('noVoiceFor', { lang: bookLanguageName(lang.split('-')[0], language) })}
        </span>
        <button className="ra-text-btn primary" title={t('openSpeechSettings')} onClick={() => readAloud.openSpeechSettings()}>
          {t('addVoices')}
        </button>
        <button className="ra-text-btn" aria-haspopup="menu" onClick={(e) => voiceMenu(e.currentTarget)}>
          {t('useAnotherVoice')}
        </button>
        <button className="ra-btn" aria-label={t('close')} title={t('close')} onClick={() => readAloud.stop()}>
          <IconX />
        </button>
      </div>
    )
  }

  const playing = phase === 'playing' || phase === 'starting'
  const name = voice ? shortVoiceName(voice) : ''
  // the minutes left on the sleep timer, and in its last minute the seconds
  const ms = sleep?.kind === 'minutes' ? sleep.until - Date.now() : null
  const left = ms === null ? null : ms > 60_000 ? t('minutesLeft', { n: Math.ceil(ms / 60_000) }) : clock(ms)

  const speedMenu = (el: HTMLElement): void =>
    openMenuAbove(el, [
      { header: t('readAloudSpeed') },
      ...READ_ALOUD_RATES.map((r) => ({ label: `${r}×`, checked: r === rate, onSelect: () => readAloud.setRate(r) }))
    ])

  const sleepMenu = (el: HTMLElement): void =>
    openMenuAbove(el, [
      { header: t('sleepTimer') },
      { label: t('off'), checked: !sleep, onSelect: () => readAloud.setSleep(null) },
      ...SLEEP_MINUTES.map((m) => ({
        label: t('minutesN', { n: m }),
        checked: sleep?.kind === 'minutes' && sleep.minutes === m,
        onSelect: () => {
          readAloud.setSleep({ kind: 'minutes', minutes: m, until: Date.now() + m * 60_000 })
          showToast(t('readAloudSleepIn', { n: m }))
        }
      })),
      {
        label: t('sleepEndOfChapter'),
        checked: sleep?.kind === 'chapter',
        onSelect: () => {
          readAloud.setSleep({ kind: 'chapter' })
          showToast(t('readAloudSleepChapter'))
        }
      }
    ])

  return (
    <>
      {/* a scrolled page fades into its paper under the bar */}
      <div className="ra-fade" aria-hidden="true" />
      <div className="read-aloud-bar" role="group" aria-label={t('readAloudControls')} data-testid="read-aloud-bar" onMouseDown={keepFocus}>
        <button className="ra-btn" aria-label={t('previousSentence')} title={t('previousSentence')} onClick={() => void readAloud.step(-1)}>
          <IconPrevious />
        </button>
        <button
          className="ra-btn ra-play"
          aria-label={playing ? t('pause') : t('play')}
          title={playing ? t('pauseTip') : t('playTip')}
          onClick={() => readAloud.toggle()}
        >
          {playing ? <IconPause /> : <IconPlay />}
        </button>
        <button className="ra-btn" aria-label={t('nextSentence')} title={t('nextSentence')} onClick={() => void readAloud.step(1)}>
          <IconNext />
        </button>
        <span className="ra-sep" aria-hidden="true" />
        <button
          className="ra-btn ra-wide ra-speed"
          aria-label={`${t('readAloudSpeed')} ${rate}×`}
          title={t('readAloudSpeed')}
          aria-haspopup="menu"
          onClick={(e) => speedMenu(e.currentTarget)}
        >
          <IconSpeed />
          <span className="ra-value">{rate}×</span>
        </button>
        <button
          className="ra-btn ra-wide ra-voice"
          aria-label={`${t('readAloudVoice')} ${name}`}
          title={voice ? voiceLabel(voice, language) : t('readAloudVoice')}
          aria-haspopup="menu"
          onClick={(e) => voiceMenu(e.currentTarget)}
        >
          <IconVoice />
          <span className="ra-value">{name}</span>
        </button>
        <button
          className={`ra-btn${sleep ? ' on' : ''}${left ? ' ra-wide' : ''}`}
          aria-label={left ? `${t('sleepTimer')} ${left}` : sleep ? `${t('sleepTimer')} ${t('sleepEndOfChapter')}` : t('sleepTimer')}
          title={sleep?.kind === 'chapter' ? `${t('sleepTimer')} — ${t('sleepEndOfChapter')}` : t('sleepTimer')}
          aria-haspopup="menu"
          onClick={(e) => sleepMenu(e.currentTarget)}
        >
          <IconMoon />
          {left && <span className="ra-value">{left}</span>}
        </button>
        <span className="ra-sep" aria-hidden="true" />
        <button className="ra-btn" aria-label={t('stopReadAloud')} title={t('stopReadAloud')} onClick={() => readAloud.stop()}>
          <IconStop />
        </button>
      </div>
    </>
  )
}
