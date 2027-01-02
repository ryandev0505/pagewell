import type { HighlightColor } from '@shared/types'
import { showToast } from '../components/Dialogs'
import type { MenuItem } from '../components/Menu'
import type { Translate } from '../lib/app-store'
import { getLanguage, translate } from '../lib/i18n'
import type { ContextInfo, SelectionInfo } from './engine/types'
import { claimSpeech, onOtherWindowSpeaks, readAloud, startReadAloud, stopReadAloud, useReadAloud } from './read-aloud/controller'
import { runSearch } from './SearchPanel'
import {
  addHighlight,
  canLookUp,
  getEngine,
  isEpub,
  isPdf,
  openLookup,
  pageScript,
  removeAnnotation,
  toggleBookmark,
  toggleNotes,
  togglePanel,
  updateAnnotation,
  useReader,
  visibleBookmark
} from './reader-store'
import { HIGHLIGHT_COLORS, HIGHLIGHT_LABELS, MARK_STYLES } from './themes'

// ------------------------------------------------------------------ speech

/** A Chinese voice for the characters the page shows: Mandarin as read in mainland China or in Taiwan. */
function chineseVoice(): string {
  return pageScript() === 'hans' ? 'zh-CN' : 'zh-TW'
}

function bookLanguage(): string {
  const lang = useReader.getState().book?.language ?? ''
  if (/^zh/i.test(lang)) return chineseVoice()
  // (what a Chinese voice is to read has Chinese in it, and has one already: speak)
  return lang || 'en-US'
}

function pickVoice(lang: string): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices()
  const base = lang.slice(0, 2).toLowerCase()
  return (
    voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ??
    voices.find((v) => v.lang.toLowerCase().startsWith(base)) ??
    undefined
  )
}

let currentUtterance: SpeechSynthesisUtterance | null = null

// another window starts to speak: this one's words are over (the voice is that window's now)
onOtherWindowSpeaks(() => {
  if (!currentUtterance) return
  currentUtterance = null
  useReader.setState({ speaking: false })
})

/** Edit > Speech > Start Speaking (Windows voices through the Web Speech API). */
export function speak(text: string): void {
  const synth = window.speechSynthesis
  if (!synth || !text.trim()) return
  // one window speaks at a time: another window reading aloud stops
  claimSpeech()
  synth.cancel()
  const utterance = new SpeechSynthesisUtterance(text.slice(0, 32000))
  const lang = /[㐀-鿿]/.test(text) ? chineseVoice() : bookLanguage()
  utterance.lang = lang
  const voice = pickVoice(lang)
  if (voice) utterance.voice = voice
  // cancel() fires end/error for the previous utterance after this one starts
  const finished = (): void => {
    if (currentUtterance === utterance) {
      currentUtterance = null
      useReader.setState({ speaking: false })
    }
  }
  utterance.onend = finished
  utterance.onerror = finished
  currentUtterance = utterance
  useReader.setState({ speaking: true })
  synth.speak(utterance)
}

export function stopSpeaking(): void {
  currentUtterance = null
  window.speechSynthesis?.cancel()
  useReader.setState({ speaking: false })
}

export async function speakPage(): Promise<void> {
  const engine = getEngine()
  if (!engine) return
  if (isPdf(engine)) await engine.prepareVisibleText()
  const text = engine.visibleText()
  // (a scanned book, or a page that is all a picture)
  if (isPdf(engine) && !text.trim()) showToast(translate(getLanguage(), 'pdfNothingToRead'))
  else speak(text)
}

/** Whether reading aloud is on: a book that reflows read on and on, or a PDF's page. */
export function readingAloud(): boolean {
  return getEngine()?.kind === 'pdf' ? useReader.getState().speaking : useReadAloud.getState().phase !== 'off'
}

/**
 * Read aloud (the toolbar's headphones, Ctrl+Shift+U): from the page in view to the end
 * of the book, or stop. A PDF's page is read on its own, as before.
 */
export function toggleReadAloud(): void {
  const engine = getEngine()
  if (!engine || useReader.getState().status !== 'ready') return
  if (engine.kind === 'pdf') {
    if (useReader.getState().speaking) stopSpeaking()
    else void speakPage()
    return
  }
  if (useReadAloud.getState().phase !== 'off') stopReadAloud()
  else startReadAloud({ page: true })
}

/** Reads aloud from a place in the book (a selection, a highlight). */
export function readAloudFrom(cfi: string): void {
  getEngine()?.clearSelection()
  useReader.setState({ selection: null, activeAnnotation: null })
  startReadAloud({ cfi })
}

/**
 * The keys of reading aloud: Ctrl+Shift+U starts and stops it (as in Windows' browsers);
 * while it is on, Space pauses and goes on (as in the audiobook player), and Ctrl+← and
 * Ctrl+→ go to the sentence before and after. True when the key was taken.
 */
export function readAloudKey(e: KeyboardEvent): boolean {
  const ctrl = e.ctrlKey || e.metaKey
  if (ctrl && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'u') {
    e.preventDefault()
    toggleReadAloud()
    return true
  }
  const { phase } = useReadAloud.getState()
  if (phase === 'off' || phase === 'novoice' || e.altKey) return false
  // a menu or a field takes its own keys
  const target = e.target as HTMLElement | null
  if (target?.closest?.('[role="menu"], input, textarea, select')) return false
  if (e.key === ' ' && !ctrl && !e.shiftKey) {
    // a button of the bar presses itself (play, pause), and the page does not turn
    if (target?.closest?.('.read-aloud-bar')) return true
    e.preventDefault()
    readAloud.toggle()
    return true
  }
  if (ctrl && !e.shiftKey && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
    e.preventDefault()
    // vertical lines, and a book whose pages turn right to left: the left goes on
    const engine = getEngine()
    const leftGoesOn = (isEpub(engine) && engine.vertical) || useReader.getState().rtlBook
    void readAloud.step((e.key === 'ArrowRight') !== leftGoesOn ? 1 : -1)
    return true
  }
  return false
}

// ---------------------------------------------------------------- people

/** The longest name asked about, in letters: 安德烈・尼古拉耶維奇 */
const LONGEST_NAME = 12

/** Whether the words selected may be somebody's name, in a book whose people are known. */
export function canAskWho(sel: SelectionInfo): boolean {
  const name = sel.text.replace(/\s+/g, '')
  return useReader.getState().people > 0 && name.length <= LONGEST_NAME && /\p{Script=Han}/u.test(name) && !/[，。！？；：、「」『』“”（）…]/.test(name)
}

/** Shows who it is that is selected on the page. */
export function askWho(): void {
  const engine = getEngine()
  if (isEpub(engine)) void engine.whoIsSelected()
}

// ------------------------------------------------------------- utilities

export async function copyText(text: string, t: Translate): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    showToast(t('copied'), 1200)
  } catch {
    // ignore
  }
}

// Google can't be reached from mainland China, so the Simplified Chinese interface uses Bing.

export function translateText(text: string): void {
  const q = encodeURIComponent(text.slice(0, 2000))
  const language = getLanguage()
  void window.folio.openExternal(
    language === 'zh-CN'
      ? `https://www.bing.com/translator?from=auto&to=zh-Hans&text=${q}`
      : `https://translate.google.com/?sl=auto&tl=${language === 'en' ? 'en' : 'zh-TW'}&text=${q}&op=translate`
  )
}

export function searchWeb(text: string): void {
  const q = encodeURIComponent(text.slice(0, 200))
  void window.folio.openExternal(getLanguage() === 'zh-CN' ? `https://www.bing.com/search?q=${q}` : `https://www.google.com/search?q=${q}`)
}

function shortQuote(text: string): string {
  const s = text.replace(/\s+/g, ' ').trim()
  return s.length > 18 ? `${s.slice(0, 18)}…` : s
}

function colorItems(t: Translate, current: HighlightColor | undefined, pick: (c: HighlightColor) => void): MenuItem[] {
  return MARK_STYLES.map((c) => ({
    label: t(HIGHLIGHT_LABELS[c]),
    swatch: HIGHLIGHT_COLORS[c],
    swatchUnderline: c === 'underline',
    checked: current === c,
    onSelect: () => pick(c)
  }))
}

/** Reading aloud from text: in a book that reflows, from there to the end of the book; in a PDF, the text itself. */
function readItem(text: string, t: Translate, cfi: string | undefined): MenuItem {
  if (cfi && getEngine()?.kind === 'epub') return { label: t('readAloudFromHere'), onSelect: () => readAloudFrom(cfi) }
  return useReader.getState().speaking ? { label: t('stopSpeaking'), onSelect: stopSpeaking } : { label: t('speak'), onSelect: () => speak(text) }
}

function textItems(text: string, t: Translate, cfi?: string): MenuItem[] {
  return [
    { label: t('copy'), onSelect: () => void copyText(text, t) },
    {
      label: t('searchShort'),
      onSelect: () => {
        useReader.setState({ panel: 'search', chromeVisible: true })
        runSearch(text.slice(0, 80))
      }
    },
    { label: t('translate', { q: shortQuote(text) }), onSelect: () => translateText(text) },
    { label: t('searchWeb'), onSelect: () => searchWeb(text) },
    { separator: true },
    readItem(text, t, cfi)
  ]
}

/**
 * Right-click menu for selected text: highlight colours, Underline, Add Note,
 * Edit Note / Remove, Search, Translate, plus Copy and Speech.
 */
export function contextMenuItems(info: ContextInfo, t: Translate): MenuItem[] {
  const { selection, annotationId } = info
  if (selection) {
    const sel: SelectionInfo = selection
    return [
      ...colorItems(t, undefined, (c) => addHighlight(sel, c)),
      { separator: true },
      {
        label: t('addNote'),
        onSelect: () => {
          const a = addHighlight(sel, 'yellow')
          useReader.setState({ noteEditor: { id: a.id, rect: sel.clientRect } })
        }
      },
      { separator: true },
      ...(canLookUp(sel) ? [{ label: t('lookUp'), onSelect: () => openLookup(sel) }] : []),
      ...(canAskWho(sel) ? [{ label: t('whoIsThis'), onSelect: askWho }] : []),
      ...textItems(sel.text, t, sel.cfi)
    ]
  }
  const annotation = annotationId ? useReader.getState().data.annotations.find((a) => a.id === annotationId) : undefined
  if (annotation) {
    const rect = new DOMRect(info.x, info.y, 1, 1)
    return [
      ...colorItems(t, annotation.color, (c) => updateAnnotation(annotation.id, { color: c })),
      { separator: true },
      {
        label: annotation.note ? t('editNote') : t('addNote'),
        onSelect: () => useReader.setState({ noteEditor: { id: annotation.id, rect } })
      },
      ...(annotation.note
        ? [{ label: t('removeNoteOnly'), onSelect: () => updateAnnotation(annotation.id, { note: undefined }) } as MenuItem]
        : []),
      {
        label: annotation.note ? t('removeNoteAndHighlight') : t('removeHighlight'),
        danger: true,
        onSelect: () => removeAnnotation(annotation.id)
      },
      { separator: true },
      ...textItems(annotation.text, t, annotation.cfi)
    ]
  }
  const bookmarked = !!visibleBookmark()
  const pdf = getEngine()?.kind === 'pdf'
  const reading = readingAloud()
  return [
    { label: bookmarked ? t('removeBookmark') : t('addBookmark'), onSelect: () => void toggleBookmark() },
    {
      label: reading ? t(pdf ? 'stopSpeaking' : 'stopReadAloud') : t(pdf ? 'speakPage' : 'readAloudFromPage'),
      onSelect: toggleReadAloud
    },
    { separator: true },
    { label: t('tableOfContents'), onSelect: () => togglePanel('toc') },
    { label: t('showBookmarks'), onSelect: () => toggleNotes('bookmarks') },
    { label: t('highlights'), onSelect: () => toggleNotes('notes') }
  ]
}
