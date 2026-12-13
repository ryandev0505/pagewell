/**
 * Read aloud: the voices. A voice source speaks text and tells how far it has got; the
 * playback (controller.ts) knows nothing else of it. Today's source is Windows' own voices
 * through the Web Speech API; a downloaded neural voice can be another source later.
 */

import type { ChineseScript } from '@shared/language'

export interface VoiceInfo {
  /** stable within its source (the Web Speech voiceURI) */
  id: string
  /** as the source names it: "Microsoft Yating - Chinese (Traditional, Taiwan)" */
  name: string
  /** BCP 47: zh-TW, en-US */
  lang: string
  /** the system's default voice */
  isDefault?: boolean
}

export interface Utterance {
  text: string
  /** the language the text is read in (BCP 47) */
  lang: string
  voice: VoiceInfo
  /** 0.5 to 2; 1 is the voice's own pace */
  rate: number
  onStart(): void
  /** the voice reached a word or a sentence: where it starts in `text` */
  onBoundary(charIndex: number): void
  onEnd(): void
  onError(error: string): void
}

export interface VoiceSource {
  /** the voices this source has (waits for them to be listed) */
  voices(): Promise<VoiceInfo[]>
  /** queues an utterance after those queued before it */
  speak(utterance: Utterance): void
  /** stops speaking and drops everything queued, without their events */
  cancel(): void
}

/** Windows' voices, as Chromium's Web Speech API offers them. */
export class WebSpeechVoices implements VoiceSource {
  private live = new Set<SpeechSynthesisUtterance>()

  async voices(): Promise<VoiceInfo[]> {
    const synth = window.speechSynthesis
    if (!synth) return []
    // Chromium lists the voices a moment after the page loads
    if (!synth.getVoices().length) {
      await new Promise<void>((resolve) => {
        const done = (): void => {
          clearTimeout(timer)
          synth.removeEventListener('voiceschanged', done)
          resolve()
        }
        const timer = setTimeout(done, 2000)
        synth.addEventListener('voiceschanged', done)
      })
    }
    return synth.getVoices().map((v) => ({ id: v.voiceURI, name: v.name, lang: v.lang, isDefault: v.default }))
  }

  speak(u: Utterance): void {
    const synth = window.speechSynthesis
    const voice = synth.getVoices().find((v) => v.voiceURI === u.voice.id)
    const utterance = new SpeechSynthesisUtterance(u.text)
    utterance.lang = u.lang
    if (voice) utterance.voice = voice
    utterance.rate = u.rate
    // cancel() makes Chromium end the utterances it drops: those events are not passed on
    const live = (): boolean => this.live.has(utterance)
    utterance.onstart = () => live() && u.onStart()
    utterance.onboundary = (e) => live() && u.onBoundary(e.charIndex)
    utterance.onend = () => {
      if (!live()) return
      this.live.delete(utterance)
      u.onEnd()
    }
    utterance.onerror = (e) => {
      if (!live()) return
      this.live.delete(utterance)
      u.onError(e.error)
    }
    this.live.add(utterance)
    synth.speak(utterance)
  }

  cancel(): void {
    this.live.clear()
    window.speechSynthesis?.cancel()
  }
}

/** Chinese read in Mandarin (Taiwan, mainland China, Singapore) and in Cantonese (Hong Kong, Macau). */
const MANDARIN = ['zh-tw', 'zh-cn', 'zh-sg']
const CANTONESE = ['zh-hk', 'zh-mo']

function normalTag(lang: string): string {
  return lang.toLowerCase().replace(/_/g, '-')
}

/**
 * The language a book is read in: Chinese by the characters the page shows (zh-TW for
 * Traditional, zh-CN for Simplified; zh-HK for a Traditional book from Hong Kong),
 * Japanese and Korean by their own letters, anything else by the book's language (English
 * when it doesn't say).
 */
export function readingLanguage(input: { bookLanguage?: string; text: string; script: ChineseScript }): string {
  const tag = normalTag(input.bookLanguage ?? '')
  const text = input.text
  if (/[぀-ヿ]/.test(text) || (/^ja\b/.test(tag) && /[一-鿿]/.test(text))) return 'ja-JP'
  if (/[가-힯]/.test(text)) return 'ko-KR'
  const han = (text.match(/[㐀-鿿]/g) ?? []).length
  const latin = (text.match(/[A-Za-z]/g) ?? []).length
  const chinese = input.script === 'hans' ? 'zh-CN' : /^zh-(hk|mo)\b/.test(tag) ? 'zh-HK' : 'zh-TW'
  if (han > 0 && han * 2 >= latin) return chinese
  // no text to tell by: the book's word for it
  if (!han && !latin) {
    if (/^zh\b/.test(tag)) return chinese
    if (/^ja\b/.test(tag)) return 'ja-JP'
    if (/^ko\b/.test(tag)) return 'ko-KR'
  }
  if (tag && !/^(zh|ja|ko)\b/.test(tag)) return input.bookLanguage!
  return 'en-US'
}

/**
 * The voices that can read a language, best first: the language's own (the system's
 * default voice first among them), then others of the same language. Chinese voices read
 * Chinese in any characters: Mandarin before Cantonese for Taiwan and mainland China,
 * Cantonese first for Hong Kong. A voice of another language is never offered.
 */
export function voicesFor(lang: string, voices: readonly VoiceInfo[]): VoiceInfo[] {
  const want = normalTag(lang)
  const base = want.split('-')[0]
  let order: string[]
  if (base === 'zh') order = CANTONESE.includes(want) ? [want, ...CANTONESE, ...MANDARIN] : [want, ...MANDARIN, ...CANTONESE]
  else order = [want]
  const rank = (v: VoiceInfo): number => {
    const tag = normalTag(v.lang)
    const i = order.indexOf(tag)
    if (i >= 0) return i
    return tag === base || tag.startsWith(`${base}-`) ? order.length : -1
  }
  return voices
    .map((voice, i) => ({ voice, i, rank: rank(voice) }))
    .filter((v) => v.rank >= 0)
    .sort((a, b) => a.rank - b.rank || Number(!!b.voice.isDefault) - Number(!!a.voice.isDefault) || a.i - b.i)
    .map((v) => v.voice)
}

/** A voice's own name, without the maker and the language: "Microsoft Yating - Chinese (…)" is "Yating". */
export function shortVoiceName(voice: VoiceInfo): string {
  const name = voice.name.replace(/^(Microsoft|Google)\s+/i, '').replace(/\s+-\s+.*$/, '').replace(/\s*\(.*\)\s*$/, '').trim()
  return name || voice.name
}
