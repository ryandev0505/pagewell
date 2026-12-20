import { create } from 'zustand'
import type { DictionaryId } from '@shared/dictionary'
import type { ChineseScript } from '@shared/language'
import type { Annotation, BookData, Bookmark, BookRecord, ChineseDisplay, HighlightColor, NoteChange } from '@shared/types'
import { useAppStore } from '../lib/app-store'
import { getLanguage } from '../lib/i18n'
import { shownScript } from './chinese'
import type { BookNote, ReaderEngine, Relocation, SearchResult, SelectionInfo, TocItem } from './engine/types'
import type { EpubEngine } from './engine/epub-engine'
import type { PdfEngine } from './engine/pdf-engine'
import { dictionaryFor } from './lookup'
import { namedPages } from './pages'

export type ReaderPanel = 'toc' | 'appearance' | 'search' | null
export type NotesTab = 'notes' | 'bookmarks'

/** A place to return to after a jump (Go Back / Return). */
export interface JumpTarget {
  location: string
  page?: number
}

/** A word or a phrase of the page being looked up, and where it is. */
export interface Lookup {
  id: number
  dictionary: DictionaryId
  text: string
  /** the text of its paragraph on each side of it */
  before: string
  after: string
  /** the slip opens beside its line */
  anchor: Pick<BookNote, 'rect' | 'line' | 'flow'>
}

interface ReaderState {
  bookId: string
  book: BookRecord | null
  data: BookData
  status: 'loading' | 'ready' | 'error'
  error?: string
  engineKind: 'epub' | 'pdf' | null
  toc: TocItem[]
  relocation: Relocation | null
  panel: ReaderPanel
  notesOpen: boolean
  /** the notes pane shows highlights and notes, or bookmarks */
  notesTab: NotesTab
  selection: SelectionInfo | null
  activeAnnotation: { id: string; rect: DOMRect } | null
  noteEditor: { id: string; rect: DOMRect } | null
  /** a footnote or an endnote of the book, shown at its link */
  bookNote: BookNote | null
  /** a word looked up in a dictionary, shown beside its line */
  lookup: Lookup | null
  searchQuery: string
  searchResults: SearchResult[]
  searching: boolean
  searchDone: boolean
  /** the chapters (or pages) the last search could not read */
  searchUnread: number
  activeResultId: string | null
  chromeVisible: boolean
  fullScreen: boolean
  pdfZoom: number
  /** bumps when the TOC page numbers change */
  tocVersion: number
  /** which tab the TOC popover opens on */
  tocTab: 'toc' | 'thumbs'
  /** jump history: "Go Back" (lower left) and "Return" (lower right) */
  jump: { back?: JumpTarget; forward?: JumpTarget } | null
  speaking: boolean
  /** the book's text is Chinese (the Reading settings pane shows the Chinese options) */
  chineseBook: boolean
  /** the publisher set the book in vertical lines (Reading settings offers horizontal ones) */
  verticalBook: boolean
  /** every page of the book is drawn at a fixed size (a comic, a picture book): no type to set */
  fixedLayout: boolean
  /** the book's fixed pages are shown one at a time, never side by side */
  onePage: boolean
  /** the book's pages turn right to left without vertical lines (Arabic, Hebrew, a manga) */
  rtlBook: boolean
  /** goes up when the book is to be opened again as it is set now (see setRightToLeft) */
  openings: number
  /** the book's text reads as Simplified (Reading settings offers Traditional); before the
   * text is read, what the book's metadata says (zh-CN) */
  simplifiedBook: boolean
  /** the book's text reads as Traditional */
  traditionalBook: boolean
  /** the book's text reads as Simplified, but is Traditional with Simplified characters mixed in */
  mixedBook: boolean
  /** the other characters the book is offered in, once: in Traditional, or in Simplified */
  conversionPrompt: 'traditional' | 'simplified' | null
  /** the book's title as shown: in the other characters when the book is */
  shownTitle: string
  /** the passage being made into a quote card */
  cardDraft: CardDraft | null
}

/** A passage to make a quote card of. */
export interface CardDraft {
  /** tells one opening of the card maker from the next */
  id: number
  quote: string
  note?: string
}

export const useReader = create<ReaderState>(() => ({
  bookId: '',
  book: null,
  data: { annotations: [], bookmarks: [] },
  status: 'loading',
  engineKind: null,
  toc: [],
  relocation: null,
  panel: null,
  notesOpen: false,
  notesTab: 'notes',
  selection: null,
  activeAnnotation: null,
  noteEditor: null,
  bookNote: null,
  lookup: null,
  searchQuery: '',
  searchResults: [],
  searching: false,
  searchDone: false,
  searchUnread: 0,
  activeResultId: null,
  chromeVisible: true,
  fullScreen: false,
  pdfZoom: 100,
  tocVersion: 0,
  tocTab: 'toc',
  chineseBook: false,
  verticalBook: false,
  fixedLayout: false,
  onePage: false,
  rtlBook: false,
  openings: 0,
  simplifiedBook: false,
  traditionalBook: false,
  mixedBook: false,
  conversionPrompt: null,
  shownTitle: '',
  cardDraft: null,
  jump: null,
  speaking: false
}))

let engine: ReaderEngine | null = null

export function getEngine(): ReaderEngine | null {
  return engine
}

export function setEngine(e: ReaderEngine | null): void {
  engine = e
}

/**
 * Which engine shows the book. Each engine is loaded with the book that needs it
 * (ReaderApp), with its library (epub.js, pdf.js), so they are told apart by kind, not
 * by instanceof.
 */
export function isEpub(e: ReaderEngine | null | undefined): e is EpubEngine {
  return e?.kind === 'epub'
}

export function isPdf(e: ReaderEngine | null | undefined): e is PdfEngine {
  return e?.kind === 'pdf'
}

function currentTarget(): JumpTarget | undefined {
  const r = useReader.getState().relocation
  // (a page not counted has no number to name: Back, not Back to page 3,512 of a book too long
  // to count, or to an estimate that the count then moves)
  return r ? { location: r.place, page: namedPages(r).page === undefined ? undefined : r.pageLeft } : undefined
}

/** Call before any multi-page jump (TOC, search, notes, bookmarks, go to page). */
export function recordJump(): void {
  const { jump } = useReader.getState()
  if (jump?.back) return // keep the original starting point across successive jumps
  const back = currentTarget()
  if (back) useReader.setState({ jump: { back } })
}

export async function jumpBack(): Promise<void> {
  const { jump } = useReader.getState()
  if (!jump?.back || !engine) return
  const forward = currentTarget()
  await engine.goTo(jump.back.location)
  useReader.setState({ jump: forward ? { forward } : null })
}

export async function jumpForward(): Promise<void> {
  const { jump } = useReader.getState()
  if (!jump?.forward || !engine) return
  const back = currentTarget()
  await engine.goTo(jump.forward.location)
  useReader.setState({ jump: back ? { back } : null })
}

/** Manual page turns end the jump history. */
export function clearJump(): void {
  if (useReader.getState().jump) useReader.setState({ jump: null })
}

export function setPanel(panel: ReaderPanel): void {
  useReader.setState({ panel })
}

/** Opens the notes pane on a tab, or closes it when it already shows that tab. */
export function toggleNotes(tab: NotesTab): void {
  useReader.setState((s) => (s.notesOpen && s.notesTab === tab ? { notesOpen: false } : { notesOpen: true, notesTab: tab, panel: null }))
}

export function togglePanel(panel: Exclude<ReaderPanel, null>): void {
  useReader.setState((s) => ({ panel: s.panel === panel ? null : panel, selection: null, activeAnnotation: null }))
}

// ------------------------------------------------------------- persistence

function persist(patch: Partial<BookData>): void {
  const { bookId } = useReader.getState()
  if (bookId) void window.folio.saveBookData(bookId, patch)
}

/** Opens the card maker on a passage. */
export function openCard(draft: Omit<CardDraft, 'id'>): void {
  useReader.setState({ cardDraft: { ...draft, id: Date.now() }, selection: null, activeAnnotation: null })
}

const dictionaryOfSelection = (sel: SelectionInfo): DictionaryId | null =>
  dictionaryFor(sel.text, useReader.getState().book?.language, useAppStore.getState().settings.language)

/** Whether what is selected can be looked up: a few words, in a language there is a dictionary of. */
export const canLookUp = (sel: SelectionInfo): boolean => dictionaryOfSelection(sel) !== null

let lookups = 0

/** Looks the selection up. It stays marked on the page while its entry is open beside it. */
export function openLookup(sel: SelectionInfo): void {
  const dictionary = dictionaryOfSelection(sel)
  if (!dictionary) return
  const { before = '', after = '', rect = sel.clientRect, line = rect, flow = 'horizontal' } = sel.around ?? {}
  const lookup: Lookup = { id: ++lookups, dictionary, text: sel.text, before, after, anchor: { rect, line, flow } }
  useReader.setState({ lookup, selection: null, activeAnnotation: null, bookNote: null, panel: null })
}

export function closeLookup(): void {
  engine?.clearSelection()
  useReader.setState({ lookup: null })
}

export function closeCard(): void {
  useReader.setState({ cardDraft: null })
}

/** The characters the page shows (picks the faces of Chinese fonts, and the voice that reads aloud). */
export function pageScript(): ChineseScript {
  const s = useReader.getState()
  return shownScript({ chinese: s.chineseBook, simplified: s.simplifiedBook, mixed: s.mixedBook }, s.data.chinese, getLanguage())
}

/** pageScript() as a hook: follows the book, how it is shown, and the interface language. */
export function usePageScript(): ChineseScript {
  const chinese = useReader((s) => s.chineseBook)
  const simplified = useReader((s) => s.simplifiedBook)
  const mixed = useReader((s) => s.mixedBook)
  const display = useReader((s) => s.data.chinese)
  const language = useAppStore((s) => s.settings.language)
  return shownScript({ chinese, simplified, mixed }, display, language)
}

/**
 * Whether the book is set in the type styles made for Chinese text: its text reads as
 * Chinese, or before it is read, its metadata says so (so its first page is set in them).
 */
export function isChineseStyled(s: Pick<ReaderState, 'chineseBook' | 'book'>): boolean {
  return s.chineseBook || /^zh\b/i.test(s.book?.language ?? '')
}

/** Changes how this book's Chinese text is shown, and remembers the reader answered. */
export function updateChineseDisplay(patch: Partial<ChineseDisplay>): void {
  const chinese: ChineseDisplay = { ...useReader.getState().data.chinese, ...patch, asked: true }
  useReader.setState((s) => ({ data: { ...s.data, chinese }, conversionPrompt: null }))
  persist({ chinese })
}

/**
 * Which way the pages of a book of fixed pages turn, kept with the book. The book is opened
 * again at the page it is on: which pages face each other, and in a comic how a drawing
 * across two of them is cut, follow from it.
 */
export function setRightToLeft(rightToLeft: boolean): void {
  const { data, status } = useReader.getState()
  // (one opening at a time)
  if (status !== 'ready') return
  useReader.setState((s) => ({ data: { ...s.data, rightToLeft }, status: 'loading', openings: s.openings + 1 }))
  persist({ rightToLeft, ...(data.location ? { location: data.location, progress: data.progress } : {}) })
}

/**
 * Shows the highlights and saves how they changed: one by one, never the list. A list made
 * before another PC's highlight came would delete it (NoteChange).
 */
function changeAnnotations(annotations: Annotation[], change: NoteChange): void {
  useReader.setState((s) => ({ data: { ...s.data, annotations } }))
  engine?.setAnnotations(annotations)
  sendNoteChange(change)
}

function changeBookmarks(bookmarks: Bookmark[], change: NoteChange): void {
  useReader.setState((s) => ({ data: { ...s.data, bookmarks } }))
  sendNoteChange(change)
}

function sendNoteChange(change: NoteChange): void {
  const { bookId } = useReader.getState()
  if (bookId) void window.folio.changeNotes(bookId, [change])
}

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

const LAST_COLOR_KEY = 'folio:last-highlight-color'

export function lastHighlightColor(): HighlightColor {
  const v = localStorage.getItem(LAST_COLOR_KEY) as HighlightColor | null
  return v ?? 'yellow'
}

export function addHighlight(sel: SelectionInfo, color: HighlightColor): Annotation {
  // Re-selecting exactly the same range changes the existing highlight instead
  // of stacking a second one on top (epub.js keys marks by CFI).
  const existing = sel.cfi ? useReader.getState().data.annotations.find((a) => a.cfi === sel.cfi) : undefined
  if (existing) {
    updateAnnotation(existing.id, { color })
    engine?.clearSelection()
    useReader.setState({ selection: null })
    return { ...existing, color }
  }
  const now = Date.now()
  const annotation: Annotation = {
    id: newId(),
    color,
    cfi: sel.cfi,
    page: sel.page,
    rects: sel.rects,
    text: sel.text,
    chapter: sel.chapter,
    progress: sel.progress,
    createdAt: now,
    updatedAt: now
  }
  localStorage.setItem(LAST_COLOR_KEY, color)
  changeAnnotations([...useReader.getState().data.annotations, annotation], { list: 'annotations', op: 'put', item: annotation })
  engine?.clearSelection()
  useReader.setState({ selection: null })
  return annotation
}

export function updateAnnotation(id: string, patch: Partial<Annotation>): void {
  if (patch.color) localStorage.setItem(LAST_COLOR_KEY, patch.color)
  const { annotations } = useReader.getState().data
  const old = annotations.find((a) => a.id === id)
  if (!old) return
  // (later than the copy changed, even if another PC's clock was ahead of this one's)
  const item = { ...old, ...patch, updatedAt: Math.max(Date.now(), old.updatedAt + 1) }
  changeAnnotations(
    annotations.map((a) => (a.id === id ? item : a)),
    { list: 'annotations', op: 'put', item }
  )
}

export function removeAnnotation(id: string): void {
  changeAnnotations(
    useReader.getState().data.annotations.filter((a) => a.id !== id),
    { list: 'annotations', op: 'delete', id, at: Date.now() }
  )
  useReader.setState((s) => ({
    activeAnnotation: s.activeAnnotation?.id === id ? null : s.activeAnnotation,
    noteEditor: s.noteEditor?.id === id ? null : s.noteEditor
  }))
}

export function visibleBookmark(): Bookmark | undefined {
  if (!engine) return undefined
  return useReader.getState().data.bookmarks.find((b) => engine!.isBookmarkVisible(b))
}

export async function toggleBookmark(): Promise<void> {
  if (!engine) return
  const existing = visibleBookmark()
  const { bookmarks } = useReader.getState().data
  if (existing) {
    removeBookmark(existing.id)
    return
  }
  const snap = await engine.currentBookmark()
  if (!snap) return
  const bookmark: Bookmark = {
    id: newId(),
    cfi: snap.cfi,
    page: snap.page,
    chapter: snap.chapter,
    excerpt: snap.excerpt,
    progress: snap.progress,
    createdAt: Date.now()
  }
  changeBookmarks([...bookmarks, bookmark], { list: 'bookmarks', op: 'put', item: bookmark })
}

export function removeBookmark(id: string): void {
  changeBookmarks(
    useReader.getState().data.bookmarks.filter((b) => b.id !== id),
    { list: 'bookmarks', op: 'delete', id, at: Date.now() }
  )
}

export function saveLocation(location: string, progress: number): void {
  useReader.setState((s) => ({ data: { ...s.data, location, progress } }))
}
