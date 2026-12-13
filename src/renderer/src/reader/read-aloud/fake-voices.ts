/**
 * A voice source for tests: it speaks nothing, and tells of words, sentences and the end on
 * a timer, as Windows' voices do. A test machine may have no voices at all. Installed from
 * the reader's test hook (window.__folioReader.readAloud).
 */

import type { Utterance, VoiceInfo, VoiceSource } from './voices'

export interface FakeVoiceOptions {
  voices?: VoiceInfo[]
  /** how long each character takes at rate 1 */
  msPerChar?: number
  /** tells where each word starts, as Windows' voices do; without, only start and end */
  boundaries?: boolean
  /** the first utterance starts and then says nothing more, as a stuck voice does */
  stallFirst?: boolean
}

export const FAKE_VOICES: VoiceInfo[] = [
  { id: 'fake-zh-tw', name: 'Fake Yating - Chinese (Traditional, Taiwan)', lang: 'zh-TW', isDefault: true },
  { id: 'fake-zh-hk', name: 'Fake Tracy - Chinese (Traditional, Hong Kong S.A.R.)', lang: 'zh-HK' },
  { id: 'fake-en-us', name: 'Fake Aria - English (United States)', lang: 'en-US' }
]

export interface FakeSpoken {
  text: string
  lang: string
  voice: string
  rate: number
}

export class FakeVoices implements VoiceSource {
  /** every utterance spoken, for the tests to read */
  readonly spoken: FakeSpoken[] = []
  private readonly options: Required<FakeVoiceOptions>
  private queue: Utterance[] = []
  private timers: ReturnType<typeof setTimeout>[] = []
  private busy = false
  private stalled = false

  constructor(options: FakeVoiceOptions = {}) {
    this.options = { voices: FAKE_VOICES, msPerChar: 12, boundaries: true, stallFirst: false, ...options }
  }

  async voices(): Promise<VoiceInfo[]> {
    return this.options.voices
  }

  speak(u: Utterance): void {
    this.queue.push(u)
    if (!this.busy) this.next()
  }

  cancel(): void {
    for (const t of this.timers) clearTimeout(t)
    this.timers = []
    this.queue = []
    this.busy = false
  }

  private at(ms: number, fn: () => void): void {
    this.timers.push(setTimeout(fn, ms))
  }

  private next(): void {
    const u = this.queue.shift()
    if (!u) {
      this.busy = false
      return
    }
    this.busy = true
    this.spoken.push({ text: u.text, lang: u.lang, voice: u.voice.id, rate: u.rate })
    const step = this.options.msPerChar / u.rate
    this.at(20, () => u.onStart())
    if (this.options.stallFirst && !this.stalled) {
      this.stalled = true
      return
    }
    if (this.options.boundaries) {
      // where each word starts: after a space, and every other Chinese character
      for (let i = 0; i < u.text.length; i++) {
        const c = u.text[i]
        const starts = !/\s/.test(c) && (i === 0 || /\s/.test(u.text[i - 1]) || (/[㐀-鿿]/.test(c) && i % 2 === 0))
        if (starts) this.at(20 + i * step, () => u.onBoundary(i))
      }
    }
    this.at(20 + u.text.length * step, () => {
      u.onEnd()
      this.next()
    })
  }
}
