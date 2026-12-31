/**
 * Read aloud (聽書): reads the book from the page in view, or from a selection, to its end.
 * The sentence being read is marked, the pages turn (and scroll) with it, and chapters
 * follow one another. A paragraph is handed to the voice at a time, so there is no pause
 * between its sentences; where the voice has got to (its word boundaries) tells which
 * sentence is being read. A voice that does not tell is given one sentence at a time.
 *
 * The voice is a VoiceSource (voices.ts): Windows' voices today, others later.
 */

import { create } from 'zustand'
import { SPEECH_SETTINGS_URI } from '@shared/speech'
import { showToast } from '../../components/Dialogs'
import { t } from '../../lib/i18n'
import type { EpubEngine, ShownSection } from '../engine/epub-engine'
import { placeToSend } from '../read-on'
import { getEngine, isEpub, pageScript, saveLocation, useReader } from '../reader-store'
import { blockRange, isLive, readChapter, sentenceAt, sentenceRange, sentenceText, type ChapterText } from './chapter-text'
import { FakeVoices, type FakeVoiceOptions } from './fake-voices'
import { readingLanguage, voicesFor, WebSpeechVoices, type VoiceInfo, type VoiceSource } from './voices'

export type ReadAloudPhase = 'off' | 'starting' | 'playing' | 'paused' | 'novoice'

/** Off, a time to pause at, or the end of the chapter being read. */
export type SleepTimer = { kind: 'minutes'; minutes: number; until: number } | { kind: 'chapter' } | null

export const READ_ALOUD_RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
export const SLEEP_MINUTES = [15, 30, 60]

interface ReadAloudState {
  phase: ReadAloudPhase
  /** 0.5 to 2 */
  rate: number
  /** the language the book is read in (BCP 47) */
  lang: string
  /** the voice reading it */
  voice: VoiceInfo | null
  /** every voice there is, for the voice menu */
  voices: VoiceInfo[]
  sleep: SleepTimer
  /** the sentence being read */
  sentence: { section: number; index: number; text: string } | null
}

const RATE_KEY = 'folio:read-aloud-rate'
const VOICE_KEY = 'folio:read-aloud-voice:'

function savedRate(): number {
  const rate = Number(localStorage.getItem(RATE_KEY))
  return READ_ALOUD_RATES.includes(rate) ? rate : 1
}

export const useReadAloud = create<ReadAloudState>(() => ({
  phase: 'off',
  rate: savedRate(),
  lang: '',
  voice: null,
  voices: [],
  sleep: null,
  sentence: null
}))

/** how much text is handed to the voice at once, at most */
const MOST_CHARS = 1500
/** the most sentences queued at once for a voice that doesn't tell where it is */
const MOST_QUEUED = 12
/** the bar over the foot of a scrolled page: text under it is out of view */
const BAR_COVER = 76
/** how long a page turn of reading aloud may take before the rest goes on without it */
const TURN_LIMIT = 4000
/** how often the next chapter is turned to, at most, while the book is laid out anew again and again */
const MOST_TURNS = 10
/** how often the place read aloud is written to the book's data while reading on */
const SAVE_EVERY = 15_000

/** Where reading starts: the page in view, or a place in the book (a selection's CFI). */
export type StartPoint = { page: true } | { cfi: string }

class ReadAloudController {
  private source: VoiceSource = new WebSpeechVoices()
  private chapter: ChapterText | null = null
  private index = 0
  /** each utterance belongs to a generation; those of an older one are ignored */
  private gen = 0
  /** each start (and restart) is numbered: a slower one that finishes after a newer one gives up */
  private starting = 0
  /** the number of the search for the next (or the last) chapter under way, or 0 */
  private searching = 0
  /** whether a voice tells where it is (its word boundaries): unknown until it has spoken */
  private boundaryVoices = new Map<string, boolean>()
  /** the CFIs of the chapter's sentences: the range (for the mark), and its start (the place) */
  private cfis = new Map<number, { range: string; start: string }>()
  private lastHeard = 0
  private heardSince = false
  /** the voice is not known to tell where it is: the watchdog gives a sentence time by its length */
  private untold = false
  /** the place read aloud not yet written to the book's data, and when and in which section it last was */
  private unsaved: string | null = null
  private savedAt = 0
  private savedSection = -1
  /** the page in view when the place was last written on a page turn */
  private lastPage: string | undefined
  /** the reader's place when the page last moved, and whether they have gone elsewhere since the sentence began */
  private lastPlace: string | undefined
  private strayed = false
  private restarts = 0
  private failures = 0
  /** the page is being turned (or scrolled) by reading aloud, not by the reader */
  private moving = false
  private movedAt = 0
  /** the chapter's page was laid out anew, and where the book is on it hasn't been told of yet */
  private laidOut = false
  private watchdog: ReturnType<typeof setInterval> | null = null
  /** where to start once a voice is chosen (no voice read the book's language) */
  private waiting: StartPoint | null = null
  /** the chapter the sleep timer pauses at the end of */
  private sleepChapter: string | null = null

  // ----------------------------------------------------------------- voices

  /** Puts another voice source in place (the fake one, from tests). */
  useSource(source: VoiceSource): void {
    this.stop()
    this.source = source
    this.boundaryVoices.clear()
  }

  get voiceSource(): VoiceSource {
    return this.source
  }

  private async chooseVoice(sample: string): Promise<boolean> {
    const book = useReader.getState().book
    const engine = epub()
    const lang = readingLanguage({ bookLanguage: book?.language || engine?.getMetadata().language, text: sample, script: pageScript() })
    const voices = await this.source.voices()
    const fitting = voicesFor(lang, voices)
    const saved = localStorage.getItem(VOICE_KEY + lang)
    const current = useReadAloud.getState().voice
    // the voice chosen for this language before, or the one in use when it reads it, or the best
    const voice =
      fitting.find((v) => v.id === saved) ?? (current && fitting.some((v) => v.id === current.id) ? current : null) ?? fitting[0] ?? null
    // a voice of another language chosen by hand for this language
    const chosen = !voice && saved ? voices.find((v) => v.id === saved) ?? null : null
    useReadAloud.setState({ lang, voices, voice: voice ?? chosen })
    return !!(voice ?? chosen)
  }

  /** Reads with another voice, from now on for books in this language. */
  setVoice(voice: VoiceInfo): void {
    const { lang, phase } = useReadAloud.getState()
    if (lang) localStorage.setItem(VOICE_KEY + lang, voice.id)
    useReadAloud.setState({ voice })
    if (phase === 'novoice') {
      const from = this.waiting ?? { page: true }
      this.waiting = null
      void this.start(from)
    } else if (phase === 'playing') this.speakFrom(this.index)
  }

  setRate(rate: number): void {
    localStorage.setItem(RATE_KEY, String(rate))
    useReadAloud.setState({ rate })
    if (useReadAloud.getState().phase === 'playing') this.speakFrom(this.index)
  }

  /** Looks for a fitting voice again (the reader may have added one in Windows' settings). */
  async retryVoices(): Promise<void> {
    if (useReadAloud.getState().phase !== 'novoice') return
    const voices = await this.source.voices()
    const { lang } = useReadAloud.getState()
    if (voicesFor(lang, voices).length) {
      const from = this.waiting ?? { page: true }
      this.waiting = null
      void this.start(from)
    }
  }

  openSpeechSettings(): void {
    void window.folio.openExternal(SPEECH_SETTINGS_URI)
  }

  // ------------------------------------------------------------ start, stop

  /** Starts reading: from the page in view, or from a place (a selection). */
  async start(from: StartPoint): Promise<void> {
    const engine = epub()
    if (!engine) return
    const token = ++this.starting
    this.silence()
    useReadAloud.setState({ phase: 'starting' })
    const place = engine.pagesInView()
    // (its chapter may not be on the screen: laid out anew just as it was turned to, the book went back)
    if ('cfi' in from) await this.open(engine, spineOf(from.cfi), token)
    if (token !== this.starting) return
    // a page with nothing to read (a picture, the end of a chapter): the chapters after it
    const found = this.findStart(engine, from) ?? (place ? await this.findAfter(engine, place.start.index, token) : null)
    if (token !== this.starting) return
    if (!found) {
      this.stop()
      showToast(t('readAloudNothing'))
      return
    }
    this.useChapter(found.chapter)
    const voiced = await this.chooseVoice(this.sample(found.chapter, found.index))
    if (token !== this.starting) return
    if (!voiced) return this.noVoice(from)
    this.begin()
    this.speakFrom(found.index)
  }

  private noVoice(from: StartPoint): void {
    this.waiting = from
    this.chapter = null
    useReadAloud.setState({ phase: 'novoice', sentence: null })
  }

  /**
   * Where to go on from when the sentence being read is not in view: the page the reader went
   * to, or the sentence itself when they stayed and the book was laid out anew under it.
   */
  private startAgain(): StartPoint {
    const cfi = useReader.getState().data.readAloud
    return this.strayed || !cfi ? { page: true } : { cfi }
  }

  /** The chapter and the sentence to start at, or null when the page has no text to read. */
  private findStart(engine: EpubEngine, from: StartPoint): { chapter: ChapterText; index: number } | null {
    const shown = engine.shownSections()
    if ('cfi' in from) {
      const section = spineOf(from.cfi)
      const view = shown.find((s) => s.index === section)
      const range = view?.range(from.cfi)
      if (!view || !range) return null
      const chapter = readChapter(view.document, view.index)
      const index = sentenceAt(chapter, range.startContainer, range.startOffset)
      return index < chapter.sentences.length ? { chapter, index } : null
    }
    // where reading aloud stopped, when that is on the page in view
    const saved = useReader.getState().data.readAloud
    if (saved) {
      const view = shown.find((s) => s.index === spineOf(saved))
      const range = view?.range(saved)
      if (view && range && engine.placeOfRange(expand(range), view.index, BAR_COVER) === 0) {
        const chapter = readChapter(view.document, view.index)
        const index = sentenceAt(chapter, range.startContainer, range.startOffset)
        if (index < chapter.sentences.length) return { chapter, index }
      }
    }
    const place = engine.pagesInView()
    const view = place && shown.find((s) => s.index === place.start.index)
    const start = view && place ? view.range(place.start.cfi) : null
    if (!view || !start) return null
    const chapter = readChapter(view.document, view.index)
    let index = sentenceAt(chapter, start.startContainer, start.startOffset)
    if (index >= chapter.sentences.length) return null
    // a sentence begun on the page before: from the first that begins on this one, if one does
    const first = sentenceRange(chapter, index)
    if (first && start.comparePoint(first.startContainer, first.startOffset) < 0) {
      const next = sentenceRange(chapter, index + 1)
      if (next && engine.placeOfRange(next, view.index, BAR_COVER) === 0) index++
    }
    return { chapter, index }
  }

  /** The first chapter after a section with something to read, turned to, and its first sentence. */
  private async findAfter(engine: EpubEngine, section: number, token: number): Promise<{ chapter: ChapterText; index: number } | null> {
    for (let next = engine.sectionBeside(section, 1); next >= 0; next = engine.sectionBeside(next, 1)) {
      // a page of pictures is passed by without being turned to (a comic's are all)
      const shown = engine.shownSections().some((s) => s.index === next)
      if (!shown && !(await engine.sectionHasText(next))) continue
      if (token !== this.starting) return null
      const view = await this.open(engine, next, token)
      if (token !== this.starting) return null
      if (!view) continue
      const chapter = readChapter(view.document, view.index)
      if (chapter.sentences.length) return { chapter, index: 0 }
      if (chapter.endsBook) return null
    }
    return null
  }

  /** The first words to be read, which tell the language. */
  private sample(chapter: ChapterText, index: number): string {
    let text = ''
    for (let i = index; i < chapter.sentences.length && text.length < 400; i++) text += sentenceText(chapter, i)
    return text
  }

  private begin(): void {
    this.restarts = 0
    this.failures = 0
    // another window reading aloud stops: the voice is this one's now
    claimSpeech()
    useReadAloud.setState({ phase: 'playing' })
    if (!this.watchdog) this.watchdog = setInterval(() => this.check(), 1000)
  }

  /**
   * Stops reading: the mark goes, and the place stays where it was. `quietly`: the voice is
   * left alone (another window speaks with it now, and cancelling would end its words).
   */
  stop(quietly = false): void {
    this.starting++
    this.searching = 0
    if (quietly) this.gen++
    else this.silence()
    this.save()
    this.chapter = null
    this.waiting = null
    this.sleepChapter = null
    if (this.watchdog) clearInterval(this.watchdog)
    this.watchdog = null
    epub()?.showSpeechMark(null)
    useReadAloud.setState({ phase: 'off', sentence: null, sleep: null })
  }

  pause(): void {
    const { phase } = useReadAloud.getState()
    if (phase !== 'playing' && phase !== 'starting') return
    this.starting++
    this.searching = 0
    this.silence()
    this.save()
    useReadAloud.setState({ phase: 'paused' })
  }

  /** Goes on: from the sentence it paused at, or from the page in view when the reader went elsewhere. */
  resume(): void {
    const { phase, sleep } = useReadAloud.getState()
    if (phase !== 'paused') return
    const engine = epub()
    if (!engine) return
    // a sleep timer that ran out while paused has done its work: it doesn't pause again
    if (sleep?.kind === 'minutes' && Date.now() >= sleep.until) this.setSleep(null)
    if (!this.refresh() || !this.inView(this.index)) {
      void this.start(this.startAgain())
      return
    }
    this.begin()
    this.speakFrom(this.index)
  }

  toggle(): void {
    const { phase } = useReadAloud.getState()
    if (phase === 'paused') this.resume()
    else if (phase === 'playing' || phase === 'starting') this.pause()
  }

  /** The next sentence (1) or the one before (-1), into the next or the previous chapter. */
  async step(by: 1 | -1): Promise<void> {
    const engine = epub()
    const chapter = this.chapter
    const { phase } = useReadAloud.getState()
    if (!engine || !chapter || (phase !== 'playing' && phase !== 'paused')) return
    const target = this.index + by
    if (target >= 0 && target < chapter.sentences.length) return this.goTo(target)
    if (by > 0) {
      if (phase === 'playing') return this.goOn(chapter.section)
      return
    }
    // the last sentence of the chapter before
    const token = ++this.starting
    this.searching = token
    this.silence()
    try {
      for (let section = engine.sectionBeside(chapter.section, -1); section >= 0; section = engine.sectionBeside(section, -1)) {
        if (!engine.shownSections().some((s) => s.index === section) && !(await engine.sectionHasText(section))) continue
        if (token !== this.starting) return
        const view = await this.open(engine, section, token)
        if (token !== this.starting) return
        if (!view) continue
        const before = readChapter(view.document, view.index)
        if (!before.sentences.length) continue
        this.useChapter(before)
        this.searching = 0
        return this.goTo(before.sentences.length - 1)
      }
      this.searching = 0
      this.goTo(0)
    } finally {
      if (this.searching === token) this.searching = 0
    }
  }

  private goTo(index: number): void {
    if (useReadAloud.getState().phase === 'playing') {
      this.speakFrom(index)
      return
    }
    this.arrive(index)
    const s = this.chapter?.sentences[index]
    if (s) this.follow(s.block, s.start)
  }

  setSleep(sleep: SleepTimer): void {
    useReadAloud.setState({ sleep })
    this.sleepChapter = sleep?.kind === 'chapter' ? this.chapterKey(this.index) : null
  }

  // --------------------------------------------------------------- speaking

  /** Stops the voice; what it was saying is forgotten. */
  private silence(): void {
    this.gen++
    this.source.cancel()
  }

  private heard(): void {
    this.lastHeard = Date.now()
    this.heardSince = true
  }

  /** Reads from sentence i to the end of its paragraph, then on. */
  private speakFrom(i: number): void {
    const chapter = this.chapter
    const { voice, lang, rate } = useReadAloud.getState()
    if (!chapter || !voice) return
    this.silence()
    const gen = this.gen
    if (!this.arrive(i)) return
    const first = chapter.sentences[i]
    const block = chapter.blocks[first.block]
    const tells = this.boundaryVoices.get(voice.id)
    // the sentences of this paragraph that go with it (only it, until the voice is known to tell where it is)
    let last = i
    const most = tells === false ? MOST_QUEUED : tells ? Infinity : 1
    while (
      last + 1 < chapter.sentences.length &&
      last + 1 - i < most &&
      chapter.sentences[last + 1].block === first.block &&
      chapter.sentences[last + 1].end - first.start <= MOST_CHARS
    )
      last++
    this.lastHeard = Date.now()
    this.heardSince = false
    this.untold = tells !== true
    const failed = (error: string): void => {
      if (gen !== this.gen || error === 'interrupted' || error === 'canceled') return
      console.warn('read aloud: the voice failed', error)
      this.stalled()
    }

    if (tells === false) {
      // one sentence after another
      for (let k = i; k <= last; k++) {
        const s = chapter.sentences[k]
        this.source.speak({
          text: block.text.slice(s.start, s.end),
          lang,
          voice,
          rate,
          onStart: () => {
            if (gen !== this.gen) return
            this.heard()
            if (k !== this.index && !this.arrive(k)) return
            this.follow(s.block, s.start)
          },
          onBoundary: () => gen === this.gen && this.heard(),
          onEnd: () => {
            if (gen !== this.gen) return
            this.heard()
            this.restarts = 0
            this.failures = 0
            if (k === last) this.after(last)
          },
          onError: failed
        })
      }
      return
    }

    const from = first.start
    const text = block.text.slice(from, chapter.sentences[last].end)
    let told = false
    this.source.speak({
      text,
      lang,
      voice,
      rate,
      onStart: () => gen === this.gen && this.heard(),
      onBoundary: (charIndex) => {
        if (gen !== this.gen) return
        this.heard()
        told = true
        this.boundaryVoices.set(voice.id, true)
        const at = from + charIndex
        let k = this.index
        while (k + 1 <= last && chapter.sentences[k + 1].start <= at) k++
        if (k !== this.index && !this.arrive(k)) return
        this.follow(first.block, at)
      },
      onEnd: () => {
        if (gen !== this.gen) return
        this.heard()
        this.restarts = 0
        this.failures = 0
        // a voice that read a sentence of some length without telling where it was never will
        if (!told && tells === undefined && text.replace(/\s/g, '').length >= 4) this.boundaryVoices.set(voice.id, false)
        this.after(last)
      },
      onError: failed
    })
  }

  /** Sentence `last` has been read: the next one, or the next chapter (unless it is being looked for). */
  private after(last: number): void {
    const chapter = this.chapter
    if (!chapter || this.searching) return
    if (last + 1 < chapter.sentences.length) this.speakFrom(last + 1)
    else if (chapter.endsBook) this.finish()
    else void this.goOn(chapter.section)
  }

  /**
   * Goes on into the chapters after a section, past those with nothing to read. A newer
   * search (the next sentence asked for twice) takes over from an older one.
   */
  private async goOn(section: number): Promise<void> {
    const engine = epub()
    if (!engine) return
    const token = ++this.starting
    this.searching = token
    this.silence()
    try {
      const found = await this.findAfter(engine, section, token)
      if (token !== this.starting) return
      this.searching = 0
      if (!found) return this.finish()
      this.useChapter(found.chapter)
      // the sleep timer set to the end of the chapter: stop before this one
      if (this.sleepChapter !== null && this.chapterKey(0) !== this.sleepChapter) {
        this.arrive(0)
        this.pauseForSleep()
        return
      }
      this.speakFrom(0)
    } finally {
      if (this.searching === token) this.searching = 0
    }
  }

  /** A section on the screen, turned to when it isn't (a picture-only one is turned past). */
  private async open(engine: EpubEngine, section: number, token: number): Promise<ShownSection | null> {
    // (laid out anew meanwhile, the book is back at the place before it: it is turned to again)
    for (let tries = 0; tries < MOST_TURNS && token === this.starting; tries++) {
      const shown = this.shownView(section)
      if (shown) return shown
      this.moving = true
      const opening = engine.openSection(section).catch(() => false)
      const opened = await inTime(opening, TURN_LIMIT)
      this.moving = false
      this.movedAt = Date.now()
      // late (a window that draws no frames): the section is turned to all the same, once it draws
      if (!(opened === 'late' ? await opening : opened)) return null
    }
    return this.shownView(section) ?? null
  }

  /** Told when the voice has read the book to its end. */
  onBookRead: () => void = () => undefined

  private finish(): void {
    this.stop()
    showToast(t('readAloudEnd'))
    this.onBookRead()
  }

  private useChapter(chapter: ChapterText): void {
    this.chapter = chapter
    this.laidOut = false
    this.cfis.clear()
  }

  // ------------------------------------------------- the sentence and the page

  /**
   * Sentence i is being read: it is marked, and where it starts is the place to come back
   * to. False when the sleep timer pauses here instead.
   */
  private arrive(i: number): boolean {
    const chapter = this.chapter
    if (!chapter || !chapter.sentences[i]) return false
    this.refresh()
    this.index = i
    this.strayed = false
    const cfi = this.cfiOf(i)
    epub()?.showSpeechMark(cfi?.range ?? null)
    useReadAloud.setState({ sentence: { section: chapter.section, index: i, text: sentenceText(chapter, i) } })
    if (cfi) this.remember(cfi.start, chapter.section)
    const { sleep, phase } = useReadAloud.getState()
    if (phase !== 'playing') return true
    if ((sleep?.kind === 'minutes' && Date.now() >= sleep.until) || (sleep?.kind === 'chapter' && this.chapterKey(i) !== this.sleepChapter)) {
      this.pauseForSleep()
      return false
    }
    return true
  }

  private pauseForSleep(): void {
    this.setSleep(null)
    this.pause()
  }

  /** The chapter a sentence is in: its contents entry, or its section when the contents don't say. */
  private chapterKey(i: number): string | null {
    const chapter = this.chapter
    if (!chapter) return null
    const cfi = this.cfiOf(i)?.start
    return epub()?.chapterAt(chapter.section, cfi) ?? `section-${chapter.section}`
  }

  private cfiOf(i: number): { range: string; start: string } | undefined {
    const chapter = this.chapter
    const known = this.cfis.get(i)
    if (known || !chapter) return known
    const engine = epub()
    const range = sentenceRange(chapter, i)
    if (!engine || !range) return undefined
    try {
      const start = range.cloneRange()
      start.collapse(true)
      const cfi = { range: engine.cfiFromRange(chapter.section, range), start: engine.cfiFromRange(chapter.section, start) }
      this.cfis.set(i, cfi)
      return cfi
    } catch {
      return undefined
    }
  }

  /**
   * Remembers where reading aloud is, so that the book reopens there and reading goes on from
   * there. The book's data is written every SAVE_EVERY while reading, and at once in a new
   * chapter, on a page turn, on pause and stop, and when the window closes.
   */
  private remember(cfi: string, section: number): void {
    const { bookId, data } = useReader.getState()
    if (!bookId || data.readAloud === cfi) return
    useReader.setState((s) => ({ data: { ...s.data, readAloud: cfi } }))
    this.unsaved = cfi
    if (section !== this.savedSection || Date.now() - this.savedAt >= SAVE_EVERY) this.save(section)
  }

  /** Writes the place read aloud to the book's data, when it has moved since it was last written. */
  save(section = this.savedSection, sync = false): void {
    const { bookId, data } = useReader.getState()
    if (!bookId || !this.unsaved) return
    // the book opens again there too: at the page's last turn a sentence begun before it was being read
    const place = this.place()
    const moved = !!place && place !== data.location
    if (moved) saveLocation(place, data.progress ?? 0)
    const patch = { readAloud: this.unsaved, ...(moved ? placeToSend() : undefined) }
    this.unsaved = null
    this.savedAt = Date.now()
    this.savedSection = section
    if (sync) window.folio.saveBookDataSync(bookId, patch)
    else void window.folio.saveBookData(bookId, patch)
  }

  /** The chapter's page was laid out again (new type, new size): read its text from the new page. */
  private refresh(): boolean {
    const chapter = this.chapter
    if (!chapter) return false
    if (isLive(chapter)) return true
    const view = this.shownView(chapter.section)
    if (!view) return false
    const again = readChapter(view.document, view.index)
    // the text is the same (the layout changed, not the words): the sentences keep their numbers
    this.chapter = again.sentences.length === chapter.sentences.length ? again : chapter
    this.cfis.clear()
    this.laidOut = true
    return this.chapter === again
  }

  private shownView(section: number): ShownSection | undefined {
    return epub()?.shownSections().find((s) => s.index === section)
  }

  private inView(i: number): boolean {
    const chapter = this.chapter
    const range = chapter && sentenceRange(chapter, i)
    return !!range && epub()?.placeOfRange(range, chapter.section, BAR_COVER) === 0
  }

  /** Keeps the place being read (a character of a paragraph) on the pages in view. */
  private follow(block: number, at: number): void {
    const engine = epub()
    const chapter = this.chapter
    // (a page the reader is turning to is theirs: turned back to these words, it never stayed)
    if (!engine || !chapter || this.moving || engine.readerMoving || !this.refresh()) return
    const range = blockRange(this.chapter!, block, at, at + 1)
    if (!range) return
    // a scrolled page is scrolled on before the words read reach its last quarter (and the bar)
    const place = engine.placeOfRange(range, chapter.section, Math.max(BAR_COVER, window.innerHeight / 4))
    if (place === 0) return
    // a sentence begun on the page before, still being read on this one: stay
    if (place < 0 && this.inView(this.index)) return
    let cfi: string
    try {
      cfi = engine.cfiFromRange(chapter.section, range)
    } catch {
      return
    }
    this.moving = true
    void inTime(engine.showReadingPlace(range, cfi).catch(() => undefined), TURN_LIMIT).then(() => {
      this.moving = false
      this.movedAt = Date.now()
    })
  }

  /**
   * The page moved. When the reader moved it (turned a page, went to a chapter) and the
   * sentence being read is no longer in view, reading goes on from the page they went to; when
   * the book was laid out anew (another size of type or window), the page goes to that sentence.
   */
  relocated(): void {
    const { phase } = useReadAloud.getState()
    const reading = phase === 'playing' || phase === 'paused'
    // (laid out anew the other way, scrolling for pages, the book has no chapter up yet: it tells
    // where it is once it has)
    if (reading && !epub()?.shownSections().length) return
    const known = this.refresh()
    // (a mark is the page's it was put on: on one laid out anew the sentence is marked again)
    if (reading && known) epub()?.showSpeechMark(this.cfiOf(this.index)?.range ?? null)
    // a page turned (by reading aloud or by the reader): the place read is written down
    const { location: page, place } = useReader.getState().relocation ?? {}
    if (page !== this.lastPage) {
      this.lastPage = page
      this.save()
    }
    const went = place !== this.lastPlace
    this.lastPlace = place
    const byReader = !!epub()?.readerMoving
    const elsewhere = went && !this.shownView(this.chapter?.section ?? -1)
    if (phase === 'playing' && !known && !byReader && !elsewhere && !this.moving && !this.searching) {
      // laid out anew, the book is back in the chapter before, or the page shows other sentences
      // than it did (a book can leave some out on a narrow one): on from the place kept
      return void this.start(this.startAgain())
    }
    const s = this.chapter?.sentences[this.index]
    if (this.laidOut && !byReader && !went) {
      // the book put its page there, not the reader (who, scrolling, has another place)
      this.laidOut = false
      if (s && phase === 'playing') this.follow(s.block, s.start)
      return
    }
    if (this.moving && !byReader) return
    if (!byReader && this.movedLately()) return
    if (went) this.strayed = true
    if (phase !== 'playing' || !s || this.inView(this.index)) return
    if (known && !this.strayed) this.follow(s.block, s.start)
    else void this.start(this.startAgain())
  }

  /**
   * A page turned or scrolled by reading aloud tells where it is a moment later (scrolling, a
   * while later: as the book's pages actually are, vertical lines turning even in scroll view).
   */
  private movedLately(): boolean {
    return Date.now() - this.movedAt < (epub()?.scrolled ? 1500 : 400)
  }

  /** Whether the place now told of is one that reading aloud turned (or scrolled) to, not the reader. */
  get turnedPage(): boolean {
    return !epub()?.readerMoving && (this.moving || this.movedLately())
  }

  /**
   * The place to save while reading aloud: the start of the sentence, not of the page, while
   * that sentence is on the pages in view. Once the reader has turned away from it (or reading
   * has gone on into the next chapter), the page in view is the place.
   */
  place(): string | undefined {
    const { phase } = useReadAloud.getState()
    if ((phase !== 'playing' && phase !== 'paused') || !this.refresh() || !this.inView(this.index)) return undefined
    return this.cfiOf(this.index)?.start
  }

  // --------------------------------------------------------------- watchdog

  /** A voice that has stopped telling where it is has stalled: start the sentence again. */
  private check(): void {
    const { phase, sleep, rate } = useReadAloud.getState()
    // (nothing is being said while the next chapter is looked for)
    if (phase !== 'playing' || this.moving || this.searching || !this.chapter) return
    if (sleep?.kind === 'minutes' && Date.now() >= sleep.until + 20_000) return this.pauseForSleep()
    const s = this.chapter.sentences[this.index]
    if (!s) return
    const slow = 1 / Math.min(1, rate)
    const limit = !this.heardSince ? 6000 : this.untold ? ((s.end - s.start) * 300 + 6000) * slow : 8000 * slow
    if (Date.now() - this.lastHeard < limit) return
    this.stalled()
  }

  private stalled(): void {
    this.restarts++
    if (this.restarts <= 2) {
      this.speakFrom(this.index)
      return
    }
    // the same sentence fails again and again: leave it out, and after a few, give up
    this.restarts = 0
    this.failures++
    if (this.failures >= 3) {
      this.pause()
      showToast(t('readAloudStuck'), 4000)
      return
    }
    this.after(this.index)
  }
}

function epub(): EpubEngine | null {
  const engine = getEngine()
  return isEpub(engine) ? engine : null
}

/** The section of the spine a CFI is in. */
function spineOf(cfi: string): number {
  return epub()?.sectionOf(cfi) ?? -1
}

/**
 * A promise's value, or 'late' after `ms`. epub.js turns pages on animation frames, which a
 * window that draws nothing holds back: reading aloud does not wait on a turn for ever.
 */
function inTime<T>(promise: Promise<T>, ms: number): Promise<T | 'late'> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve('late'), ms)
    void promise.then((value) => {
      clearTimeout(timer)
      resolve(value)
    })
  })
}

/** A point, as a range one character long (a collapsed range has no box on the page). */
function expand(range: Range): Range {
  if (!range.collapsed) return range
  const node = range.startContainer
  const r = range.cloneRange()
  if (node.nodeType === Node.TEXT_NODE && range.startOffset < (node as Text).length) r.setEnd(node, range.startOffset + 1)
  return r
}

// ------------------------------------------------- one window speaks at a time

/**
 * Windows' voices are one queue for the whole app: an utterance from one window waits behind
 * another window's, and cancel() in any window ends them all. A window that starts to speak
 * tells the others, which stop without touching the voice: the new speaker clears it.
 */
const WINDOW = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
const speechChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('pagewell-speech') : null
const whenOtherSpeaks: (() => void)[] = []

/** This window is about to speak: the others stop. */
export function claimSpeech(): void {
  speechChannel?.postMessage({ claim: WINDOW })
}

/** Called when another window starts to speak. */
export function onOtherWindowSpeaks(listener: () => void): void {
  whenOtherSpeaks.push(listener)
}

speechChannel?.addEventListener('message', (e: MessageEvent) => {
  const from = (e.data as { claim?: unknown } | null)?.claim
  if (typeof from === 'string' && from !== WINDOW) for (const listener of whenOtherSpeaks) listener()
})

export const readAloud = new ReadAloudController()

// the window closes: the place read aloud is written before it goes
window.addEventListener('beforeunload', () => readAloud.save(undefined, true))

// a voice reading in this window stops when another window starts (paused, it waits as it is)
onOtherWindowSpeaks(() => {
  const { phase } = useReadAloud.getState()
  if (phase === 'playing' || phase === 'starting') readAloud.stop(true)
})

// While a voice reads, main keeps this window's timers and frames going when it is minimized;
// paused or stopped, the window is slowed again as any window in the background is.
let unslowed = false
useReadAloud.subscribe((s) => {
  const reading = s.phase === 'playing' || s.phase === 'starting'
  if (reading === unslowed) return
  unslowed = reading
  window.folio.setReadingAloud(reading)
})

/** Reads from the page in view, or from a place. */
export function startReadAloud(from: StartPoint): void {
  void readAloud.start(from)
}

export function stopReadAloud(): void {
  readAloud.stop()
}

/** Whether a voice is reading now (the time counts toward the reading goals). */
export function isReadingAloud(): boolean {
  return useReadAloud.getState().phase === 'playing'
}

/** For the reader's test hook (window.__folioReader.readAloud). */
export const readAloudTestApi = {
  useFakeVoices(options?: FakeVoiceOptions): void {
    readAloud.useSource(new FakeVoices(options))
  },
  spoken(): unknown[] {
    const source = readAloud.voiceSource
    return source instanceof FakeVoices ? source.spoken : []
  },
  state: () => useReadAloud.getState(),
  start: startReadAloud,
  stop: stopReadAloud
}
