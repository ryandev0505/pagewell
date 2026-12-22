import { create } from 'zustand'
import type { DictionaryId } from '@shared/dictionary'
import type { ChineseScript } from '@shared/language'
import type { Annotation, BookData, BookDataSave, Bookmark, BookRecord, ChineseDisplay, HighlightColor, TextQuote } from '@shared/types'
import { useAppStore } from '../lib/app-store'
import { getLanguage } from '../lib/i18n'
import { shownScript } from './chinese'
import type { BookNote, Placed, PlaceRequest, QuoteRequest, ReaderEngine, Relocation, SearchResult, SelectionInfo, TocItem } from './engine/types'
import type { EpubEngine } from './engine/epub-engine'
import type { PdfEngine } from './engine/pdf-engine'
import { dictionaryFor } from './lookup'
import { LOCATIONS_VERSION, namedPages } from './pages'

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

function persist(patch: Partial<BookData>, options?: BookDataSave): void {
  const { bookId } = useReader.getState()
  if (bookId) void window.folio.saveBookData(bookId, patch, options)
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

function setAnnotations(annotations: Annotation[]): void {
  useReader.setState((s) => ({ data: { ...s.data, annotations } }))
  engine?.setAnnotations(drawable(annotations))
  persist({ annotations })
}

function setBookmarks(bookmarks: Bookmark[]): void {
  useReader.setState((s) => ({ data: { ...s.data, bookmarks } }))
  persist({ bookmarks })
}

/**
 * Saves what is taken from the book file about highlights and bookmarks (their quotes, where
 * they lie): every such change, and only those, is saved here. It is no edit of them
 * (BookDataSave.derived): their updatedAt stays as it is.
 */
function setAnchors(annotations: Annotation[] | null, bookmarks: Bookmark[] | null): void {
  // (a list not changed is not sent: an empty key would empty it)
  const patch: Partial<BookData> = {}
  if (annotations) patch.annotations = annotations
  if (bookmarks) patch.bookmarks = bookmarks
  if (!annotations && !bookmarks) return
  useReader.setState((s) => ({ data: { ...s.data, ...patch } }))
  if (annotations) engine?.setAnnotations(drawable(annotations))
  persist(patch, { derived: true })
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
  // of stacking a second one on top (epub.js keys marks by CFI). (Not one that isn't in this
  // copy of the book, whose old CFI happens to be this one.)
  const existing = sel.cfi ? useReader.getState().data.annotations.find((a) => a.cfi === sel.cfi && isPlaced(a)) : undefined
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
  setAnnotations([...useReader.getState().data.annotations, annotation])
  engine?.clearSelection()
  useReader.setState({ selection: null })
  void takeQuotes()
  return annotation
}

export function updateAnnotation(id: string, patch: Partial<Annotation>): void {
  if (patch.color) localStorage.setItem(LAST_COLOR_KEY, patch.color)
  const list = useReader
    .getState()
    // (later than it was, even if it was changed on a PC whose clock is ahead: libraries are merged by this)
    .data.annotations.map((a) => (a.id === id ? { ...a, ...patch, updatedAt: Math.max(Date.now(), (a.updatedAt ?? 0) + 1) } : a))
  setAnnotations(list)
}

export function removeAnnotation(id: string): void {
  setAnnotations(useReader.getState().data.annotations.filter((a) => a.id !== id))
  useReader.setState((s) => ({
    activeAnnotation: s.activeAnnotation?.id === id ? null : s.activeAnnotation,
    noteEditor: s.noteEditor?.id === id ? null : s.noteEditor
  }))
}

/** The bookmark on the pages in view (not one that isn't in this copy of the book, wherever its old CFI falls). */
export function visibleBookmark(): Bookmark | undefined {
  if (!engine) return undefined
  return useReader.getState().data.bookmarks.find((b) => isPlaced(b) && engine!.isBookmarkVisible(b))
}

export async function toggleBookmark(): Promise<void> {
  if (!engine) return
  const existing = visibleBookmark()
  const { bookmarks } = useReader.getState().data
  if (existing) {
    setBookmarks(bookmarks.filter((b) => b.id !== existing.id))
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
  // (onto the list as it is now: the others may have been placed meanwhile)
  setBookmarks([...useReader.getState().data.bookmarks, bookmark])
  void takeQuotes()
}

// ------------------------------------------------------------- quotes (C1)

/** The book file, and our version of its chapters' markup, the CFIs of this book are made in now. */
export function fileKey(): string | undefined {
  const hash = useReader.getState().book?.hash
  return hash ? `${hash}/${LOCATIONS_VERSION}` : undefined
}

/**
 * Whether a highlight's or a bookmark's CFI is where it is in this copy of the book: not of one
 * whose words aren't in it, nor of one from another copy that hasn't been looked for yet (a
 * moment, after the book opens). One made before any of this was kept is where it always was.
 */
export function isPlaced(x: Pick<Annotation, 'quote' | 'anchoredIn' | 'lostIn'>): boolean {
  const key = fileKey()
  return !key || (x.lostIn !== key && (x.anchoredIn === key || (!x.anchoredIn && !x.quote)))
}

/** The highlights the page draws. */
export function drawable(list: Annotation[]): Annotation[] {
  return list.filter(isPlaced)
}

/** Whether a highlight's or a bookmark's words are known not to be in this copy of the book. */
export function isLost(x: { lostIn?: string }): boolean {
  return !!x.lostIn && x.lostIn === fileKey()
}

/** The spine index of the chapter a CFI is in (epubcfi(/6/N!...)), or -1. */
function sectionOfCfi(cfi: string | undefined): number {
  const m = cfi && /^epubcfi\(\/6\/(\d+)/.exec(cfi)
  return m ? Number(m[1]) / 2 - 1 : -1
}

let anchoring: Promise<void> | null = null
let anchorAgain = false
/** chapters whose highlights are looked at once this session, as they are shown (anchorMarks) */
const shownChapters = new Set<number>()
const checkedChapters = new Set<number>()
let checkedFor: ReaderEngine | null = null

/**
 * Takes the quotes of highlights and bookmarks that have none yet, and finds the words of those
 * whose CFI was made in another copy of the book (or before our conversion of it changed):
 * where they are now, or that they are nowhere it can be sure of. `chapter`: a chapter being
 * shown, whose highlights are looked at once this session whatever copy they were made in.
 * Nothing here is an edit of them: updatedAt stays (setAnchors).
 */
export function anchorMarks(chapter?: number): Promise<void> {
  if (checkedFor !== engine) {
    checkedFor = engine
    shownChapters.clear()
    checkedChapters.clear()
  }
  if (chapter !== undefined && chapter >= 0) shownChapters.add(chapter)
  if (anchoring) {
    anchorAgain = true
    return anchoring
  }
  anchoring = (async () => {
    do {
      anchorAgain = false
      await takeQuotesOnce()
      if (await placeMarksOnce()) await takeQuotesOnce()
    } while (anchorAgain)
  })().finally(() => (anchoring = null))
  return anchoring
}

/** The quotes of a new highlight or bookmark (and of any other without one). */
export function takeQuotes(): Promise<void> {
  return anchorMarks()
}

async function takeQuotesOnce(): Promise<void> {
  const e = engine
  const key = fileKey()
  if (!e?.quotesOf || !key) return
  const { annotations, bookmarks } = useReader.getState().data
  const items: QuoteRequest[] = [
    ...annotations.filter((a) => a.cfi && !a.quote).map((a) => ({ id: a.id, cfi: a.cfi!, text: a.text })),
    ...bookmarks.filter((b) => b.cfi && !b.quote && b.excerpt).map((b) => ({ id: b.id, cfi: b.cfi!, text: b.excerpt!, page: true }))
  ]
  if (!items.length) return
  const quotes = await e.quotesOf(items)
  if (engine !== e || fileKey() !== key || !quotes.size) return
  const asked = new Map(items.map((item) => [item.id, item.cfi]))
  // (onto the lists as they are now: one may have been changed or removed meanwhile)
  const quoted = <T extends { id: string; cfi?: string; quote?: TextQuote }>(list: T[]): T[] | null => {
    let changed = false
    const next = list.map((x) => {
      const quote = quotes.get(x.id)
      if (!quote || x.quote || x.cfi !== asked.get(x.id)) return x
      changed = true
      return { ...x, quote, anchoredIn: key }
    })
    return changed ? next : null
  }
  const data = useReader.getState().data
  setAnchors(quoted(data.annotations), quoted(data.bookmarks))
}

/** Letters of a bookmark's excerpt looked for, when it has no quote (the excerpt runs into the next paragraph). */
const EXCERPT_LOOKED_FOR = 40

/**
 * Finds the words of highlights and bookmarks where their CFIs may no longer hold them (C1 step
 * 2). Whether any that had no quote was found elsewhere (its quote is to be taken there).
 */
async function placeMarksOnce(): Promise<boolean> {
  const e = engine
  const key = fileKey()
  if (!e?.placeQuotes || !key) return false
  const chapters = [...shownChapters].filter((c) => !checkedChapters.has(c))
  for (const c of chapters) checkedChapters.add(c)
  const { annotations, bookmarks } = useReader.getState().data
  type Mark = { id: string; cfi?: string; quote?: TextQuote; anchoredIn?: string; lostIn?: string; progress?: number }
  const request = (x: Mark, page: boolean, text: string | undefined): PlaceRequest | null => {
    if (!x.cfi || x.lostIn === key) return null
    if (x.quote) {
      // (made in this copy: looked at only as its chapter is shown, once)
      if (x.anchoredIn === key && !chapters.includes(sectionOfCfi(x.cfi))) return null
      return { id: x.id, cfi: x.cfi, quote: x.quote, progress: x.progress, page }
    }
    // made before quotes were kept, and its CFI doesn't hold its words: only as they were, once in the book
    const exact = page ? (text ?? '').slice(0, EXCERPT_LOOKED_FOR) : text
    return exact ? { id: x.id, cfi: x.cfi, quote: { exact, prefix: '', suffix: '' }, progress: x.progress, page, strict: true } : null
  }
  const items = [
    ...annotations.map((a) => request(a, false, a.text)),
    ...bookmarks.map((b) => request(b, true, b.excerpt))
  ].filter((x): x is PlaceRequest => !!x)
  if (!items.length) return false
  const placed = await e.placeQuotes(items)
  if (engine !== e || fileKey() !== key || !placed.size) return false
  const asked = new Map(items.map((item) => [item.id, item.cfi]))
  let foundUnquoted = false
  const anchored = <T extends Mark & { chapter?: string }>(list: T[]): T[] | null => {
    let changed = false
    const next = list.map((x) => {
      const where: Placed | undefined = placed.get(x.id)
      if (!where || x.cfi !== asked.get(x.id)) return x
      const { lostIn: _lost, ...rest } = x
      let out: T
      if (where.state === 'lost') out = { ...x, lostIn: key }
      else if (where.state === 'same') out = (x.quote ? { ...rest, anchoredIn: key } : rest) as T
      else {
        if (!x.quote) foundUnquoted = true
        out = {
          ...rest,
          cfi: where.cfi,
          earlierCfi: x.cfi,
          ...(x.quote ? { anchoredIn: key } : {}),
          ...(where.chapter ? { chapter: where.chapter } : {}),
          ...(where.progress !== undefined ? { progress: where.progress } : {})
        } as unknown as T
      }
      if (JSON.stringify(out) === JSON.stringify(x)) return x
      changed = true
      return out
    })
    return changed ? next : null
  }
  const data = useReader.getState().data
  setAnchors(anchored(data.annotations), anchored(data.bookmarks))
  return foundUnquoted
}

export function removeBookmark(id: string): void {
  setBookmarks(useReader.getState().data.bookmarks.filter((b) => b.id !== id))
}

export function saveLocation(location: string, progress: number): void {
  useReader.setState((s) => ({ data: { ...s.data, location, progress } }))
}
