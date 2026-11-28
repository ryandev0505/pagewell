import type { HighlightColor } from '@shared/types'
import { showToast } from '../components/Dialogs'
import type { MenuItem } from '../components/Menu'
import type { Translate } from '../lib/app-store'
import { getLanguage } from '../lib/i18n'
import type { ContextInfo, SelectionInfo } from './engine/types'
import { PdfEngine } from './engine/pdf-engine'
import { runSearch } from './SearchPanel'
import {
  addHighlight,
  getEngine,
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
  if (lang) return lang
  return getLanguage() === 'en' ? 'en-US' : chineseVoice()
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

/** Edit > Speech > Start Speaking (Windows voices through the Web Speech API). */
export function speak(text: string): void {
  const synth = window.speechSynthesis
  if (!synth || !text.trim()) return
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
  if (engine instanceof PdfEngine) await engine.prepareVisibleText()
  speak(engine.visibleText())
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

function textItems(text: string, t: Translate): MenuItem[] {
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
    useReader.getState().speaking
      ? { label: t('stopSpeaking'), onSelect: stopSpeaking }
      : { label: t('speak'), onSelect: () => speak(text) }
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
      ...textItems(sel.text, t)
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
      ...textItems(annotation.text, t)
    ]
  }
  const bookmarked = !!visibleBookmark()
  const speaking = useReader.getState().speaking
  return [
    { label: bookmarked ? t('removeBookmark') : t('addBookmark'), onSelect: () => void toggleBookmark() },
    { label: speaking ? t('stopSpeaking') : t('speakPage'), onSelect: () => (speaking ? stopSpeaking() : void speakPage()) },
    { separator: true },
    { label: t('tableOfContents'), onSelect: () => togglePanel('toc') },
    { label: t('showBookmarks'), onSelect: () => toggleNotes('bookmarks') },
    { label: t('highlights'), onSelect: () => toggleNotes('notes') }
  ]
}
