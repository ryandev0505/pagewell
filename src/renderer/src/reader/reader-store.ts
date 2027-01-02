import { create } from 'zustand'
import { laterNotNames, withNotNames } from '@shared/not-names'
import { isQuote, type MarkAnchor, type MarkAnchors, withAnchor, withAnchors, withPlaces } from '@shared/anchors'
import type { DictionaryId } from '@shared/dictionary'
import type { ChineseScript } from '@shared/language'
import type { Annotation, BookData, Bookmark, BookRecord, ChineseDisplay, HighlightColor } from '@shared/types'
import { useAppStore } from '../lib/app-store'
import { getLanguage } from '../lib/i18n'
import { shownScript } from './chinese'
import type { AskedPerson, BookNote, Placed, PlaceRequest, ReaderEngine, Relocation, SearchResult, SelectionInfo, TocItem } from './engine/types'
import type { EpubEngine } from './engine/epub-engine'
import type { PdfEngine } from './engine/pdf-engine'
import { dictionaryFor } from './lookup'
import { LOCATIONS_VERSION, namedPages } from './pages'
import { isPlaceNow, type PlaceFinder } from './txt-places'

export type ReaderPanel = 'toc' | 'appearance' | 'search' | null
export type NotesTab = 'notes' | 'bookmarks' | 'people'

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
  /** the notes pane shows highlights and notes, bookmarks, or the people met so far */
  notesTab: NotesTab
  selection: SelectionInfo | null
  activeAnnotation: { id: string; rect: DOMRect } | null
  noteEditor: { id: string; rect: DOMRect } | null
  /** a footnote or an endnote of the book, shown at its link */
  bookNote: BookNote | null
  /** a word looked up in a dictionary, shown beside its line */
  lookup: Lookup | null
  /** somebody of the book the reader has asked about, whose card is shown beside their name */
  person: AskedPerson | null
  /** how many people the book has; 0 until they are known, and where they aren't told of */
  people: number
  /** they were known, and are looked for again in the book's other characters */
  peopleSought: boolean
  /** goes up when they are told of otherwise: a word was said to be no name, or to be one after all */
  peopleChanges: number
  /** somebody looked for in the list of them, by any of their names, and since when (performance.now); `goneOn`: the keys go there, unless the reader has gone on meanwhile; `changes`: not in a list from before that many of them */
  peopleAt: { names: string[]; since: number; goneOn?: () => boolean; changes: number } | null
  searchQuery: string
  searchResults: SearchResult[]
  searching: boolean
  searchDone: boolean
  /** the chapters (or pages) the last search could not read */
  searchUnread: number
  activeResultId: string | null
  chromeVisible: boolean
  fullScreen: boolean
  /** how large a PDF's pages, or fixed ones, are drawn, in percent */
  pageZoom: number
  /** bumps when the TOC page numbers change */
  tocVersion: number
  /** which tab the TOC popover opens on */
  tocTab: 'toc' | 'thumbs'
  /** jump history: "Go Back" (lower left) and "Return" (lower right) */
  jump: { back?: JumpTarget; forward?: JumpTarget } | null
  /** where another PC has read on to while the book was open here (read-on.ts) */
  readOn: { location: string; progress: number } | null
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
  /** the book's title and its author as shown: in the other characters when the book is */
  shownTitle: string
  shownAuthor: string
  /** the passage being made into a quote card */
  cardDraft: CardDraft | null
  /** the highlights and bookmarks not found while a chapter that may hold them can't be read, by id */
  unread: ReadonlySet<string>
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
  person: null,
  people: 0,
  peopleSought: false,
  peopleChanges: 0,
  peopleAt: null,
  searchQuery: '',
  searchResults: [],
  searching: false,
  searchDone: false,
  searchUnread: 0,
  activeResultId: null,
  chromeVisible: true,
  fullScreen: false,
  pageZoom: 100,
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
  shownAuthor: '',
  cardDraft: null,
  unread: new Set(),
  jump: null,
  readOn: null,
  speaking: false
}))

let engine: ReaderEngine | null = null
/** the book file it shows, by its hash */
let opened: string | undefined

export function getEngine(): ReaderEngine | null {
  return engine
}

/**
 * `hash`: of the file the engine was given. The book's record says it too, as it is now, but
 * another PC can give the book another file while this window shows the old one, and the
 * record comes before the file does.
 */
export function setEngine(e: ReaderEngine | null, hash = useReader.getState().book?.hash): void {
  engine = e
  if (!e) {
    finder = null
    unnamed = new Set()
    return
  }
  opened = hash
  useReader.setState({ unread: new Set() })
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

/**
 * Looks the selection up. It stays marked on the page while its entry is open beside it. A word
 * of the book's note that is open (`inNote`) has its entry in the note's place, and the note waits
 * behind it.
 */
export function openLookup(sel: SelectionInfo, inNote = false): void {
  const dictionary = dictionaryOfSelection(sel)
  if (!dictionary) return
  const { before = '', after = '', rect = sel.clientRect, line = rect, flow = 'horizontal' } = sel.around ?? {}
  const lookup: Lookup = { id: ++lookups, dictionary, text: sel.text, before, after, anchor: { rect, line, flow } }
  useReader.setState((s) => ({ lookup, selection: null, activeAnnotation: null, bookNote: inNote ? s.bookNote : null, person: null, panel: null }))
}

/** Puts a word's entry away; the note it was looked up in shows again. */
export function closeLookup(): void {
  engine?.clearSelection()
  useReader.setState({ lookup: null })
}

/** Puts away the card of somebody in the book. */
export function closePerson(): void {
  engine?.clearSelection()
  useReader.setState({ person: null })
}

/** From somebody's card to the list of all who have been met, with them marked in it; with the keys, if it is told how to know who has gone on. */
export function showAmongPeople(names: string[], goneOnSince?: () => () => boolean, changes = useReader.getState().peopleChanges): void {
  closePerson()
  useReader.setState({ notesOpen: true, notesTab: 'people', panel: null, peopleAt: { names, since: performance.now(), goneOn: goneOnSince?.(), changes } })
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

/** `removed`: the one of them the reader has just deleted. */
function setAnnotations(annotations: Annotation[], removed?: string): void {
  useReader.setState((s) => ({ data: { ...s.data, annotations } }))
  engine?.setAnnotations(drawable(annotations))
  persist({ annotations, ...deleted(removed) })
}

function setBookmarks(bookmarks: Bookmark[], removed?: string): void {
  useReader.setState((s) => ({ data: { ...s.data, bookmarks } }))
  persist({ bookmarks, ...deleted(removed) })
}

const deleted = (id: string | undefined): Pick<BookData, 'removedNotes'> => (id ? { removedNotes: { [id]: Date.now() } } : {})

/**
 * Takes in, and saves, what was found out about highlights and bookmarks (their quotes, where
 * they lie), onto the lists as they are now: one may have been changed or removed meanwhile.
 * It is no edit of them: their updatedAt stays as it is. And it is saved of each mark by itself:
 * the library's lists may have more in them by now than these.
 */
function takeAnchors(found: MarkAnchor[]): void {
  const { bookId, book, data } = useReader.getState()
  const byId = new Map(found.map((anchor) => [anchor.id, anchor]))
  const news = (marks: (Annotation | Bookmark)[]): MarkAnchor[] => marks.filter((x) => withAnchor(x, byId.get(x.id)) !== x).map((x) => byId.get(x.id)!)
  const anchors = { annotations: news(data.annotations), bookmarks: news(data.bookmarks) }
  if (!anchors.annotations.length && !anchors.bookmarks.length) return
  const annotations = withAnchors(data.annotations, anchors.annotations)
  useReader.setState({ data: { ...data, annotations, bookmarks: withAnchors(data.bookmarks, anchors.bookmarks) } })
  if (anchors.annotations.length) engine?.setAnnotations(drawable(annotations))
  // (when the book has another file by now, where they are in this one is for this window only,
  // but for those made in it)
  const toSave = (list: MarkAnchor[]): MarkAnchor[] => (book?.hash === opened ? list : list.filter(({ id, was }) => placingNow().made.has(placeOf({ id, cfi: was }))))
  const saved = { annotations: toSave(anchors.annotations), bookmarks: toSave(anchors.bookmarks) }
  if (saved.annotations.length || saved.bookmarks.length) void window.folio.saveAnchors(bookId, saved)
}

/**
 * The book's highlights and bookmarks as another PC, or another window, has left them: with what
 * was found out about them here, if that list is from before it; the others are looked for now.
 * (What is known already isn't saved again: with two files of the book open on two PCs, each
 * would answer the other's for ever.) Those kept by an earlier version are put where they are now.
 */
export function takeMarks(came: Pick<BookData, 'annotations' | 'bookmarks' | 'notNames'>): void {
  const { lookedFor } = placingNow()
  const key = fileKey()
  const moved = movedFrom({ annotations: came.annotations, bookmarks: came.bookmarks }, opened)
  if (moved) saveMoved(moved, opened)
  const marks = moved ? { annotations: withAnchors(came.annotations, moved.annotations), bookmarks: withAnchors(came.bookmarks, moved.bookmarks) } : came
  const known = <T extends Annotation | Bookmark>(x: T): T => (x.anchoredIn === key && x.lostIn !== key ? x : withAnchor(x, lookedFor.get(placeOf(x)) ?? undefined))
  const [annotations, bookmarks] = [marks.annotations.map(known), marks.bookmarks.map(known)]
  useReader.setState((s) => {
    // (said here a moment ago, it may not be in what came; and the same object, where nothing is new)
    const notNames = laterNotNames(s.data.notNames, came.notNames)
    return { data: { ...s.data, annotations, bookmarks, notNames: JSON.stringify(notNames) === JSON.stringify(s.data.notNames) ? s.data.notNames : notNames } }
  })
  engine?.setAnnotations(drawable(annotations))
  if (useReader.getState().status === 'ready') void anchorMarks()
}

/** What the reader says of a word that was taken for somebody's name in this book: that it is none, or is one after all. */
export function sayNotName(name: string, isOne = false): void {
  const said: BookData['notNames'] = { [name]: { at: Date.now(), ...(isOne && { out: true }) } }
  useReader.setState((s) => ({ data: { ...s.data, notNames: withNotNames(s.data.notNames, said) } }))
  persist({ notNames: said })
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
  placeMade(annotation)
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

/**
 * Saves what was typed in the editor of a highlight's note, over the note it `opened` with. What
 * another PC or window has made of the note since stays: as it is when nothing was typed, and
 * else after what was. `closing`: the window closes on the editor, and nobody said it was done.
 * An empty box then takes no note away.
 */
export function saveNote(id: string, typed: string, opened: string, closing = false): void {
  const text = typed.trim()
  const annotation = useReader.getState().data.annotations.find((a) => a.id === id)
  if (!annotation || text === opened.trim() || (closing && !text)) return
  const now = annotation.note ?? ''
  const theirs = now === opened || text.includes(now) ? '' : now
  const note = [text, theirs].filter(Boolean).join('\n\n')
  if (note !== now) updateAnnotation(id, { note: note || undefined })
}

export function removeAnnotation(id: string): void {
  setAnnotations(
    useReader.getState().data.annotations.filter((a) => a.id !== id),
    id
  )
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
    setBookmarks(
      bookmarks.filter((b) => b.id !== existing.id),
      existing.id
    )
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
  placeMade(bookmark)
}

/** Takes the quote of a highlight or a bookmark just made. */
function placeMade(mark: Annotation | Bookmark): void {
  placingNow().made.add(placeOf(mark))
  void anchorMarks()
}

// ------------------------------------------------------------- quotes (C1)

/** The book file, and our version of its chapters' markup, that CFIs are made in in this window. */
export function fileKey(): string | undefined {
  return opened ? `${opened}/${LOCATIONS_VERSION}` : undefined
}

/** What is known of a highlight or a bookmark by the book file (C1). */
type Mark = Pick<Annotation, 'id' | 'cfi' | 'quote' | 'anchoredIn' | 'lostIn' | 'earlierCfi' | 'progress'> & Pick<Bookmark, 'chapter'>

/**
 * Whether a highlight's or a bookmark's CFI is where it is in this copy of the book: not of one
 * whose words aren't in it, nor of one from another copy that hasn't been looked for yet (a
 * moment, after the book opens). One made before any of this was kept is where it always was.
 */
export function isPlaced(x: Pick<Mark, 'quote' | 'anchoredIn' | 'lostIn'>): boolean {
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

/**
 * Whether the lists say that a highlight or a bookmark isn't found: one that is lost, or that
 * can't be told of (a chapter can't be read), which the page doesn't draw either. That is of
 * this opening only, and nothing is kept of it.
 */
export function isNotFound(x: Pick<Mark, 'id' | 'quote' | 'anchoredIn' | 'lostIn'>): boolean {
  return isLost(x) || (!isPlaced(x) && useReader.getState().unread.has(x.id))
}

/** The spine index of the chapter a CFI is in (epubcfi(/6/N!...)), or -1. */
function sectionOfCfi(cfi: string | undefined): number {
  const m = cfi && /^epubcfi\(\/6\/(\d+)/.exec(cfi)
  return m ? Number(m[1]) / 2 - 1 : -1
}

/** The search for the words of a book's highlights and bookmarks, since it was opened. */
interface Placing {
  engine: ReaderEngine | null
  running: Promise<void> | null
  /** more to look for when it is done */
  again: boolean
  /** chapters shown, whose marks are looked at once more (each once) as they are */
  toCheck: Set<number>
  checked: Set<number>
  /** those looked for (placeOf), and what was found out: not again at every chapter, whatever came of it */
  lookedFor: Map<string, MarkAnchor | null>
  /** ...and those not found when this copy was open before, once the others are seen to */
  lostToo: boolean
  /** those made since (placeOf) */
  made: Set<string>
}

/** A highlight or a bookmark where it is: another PC may put it elsewhere, and it is looked for from there. */
const placeOf = ({ id, cfi }: Pick<Mark, 'id' | 'cfi'>): string => `${id} ${cfi}`

let placing: Placing | null = null

/** The search in the book as it is open now (opened again, it starts anew). */
function placingNow(): Placing {
  if (placing?.engine !== engine) {
    placing = { engine, running: null, again: false, toCheck: new Set(), checked: new Set(), lookedFor: new Map(), lostToo: false, made: new Set() }
  }
  return placing!
}

/**
 * Finds where the words of highlights and bookmarks are in this copy of the book, of those not
 * known to be at their CFI in it: made in another copy, or before our conversion of the book
 * changed, or before quotes were kept (theirs are taken now). Each once, after the book opens.
 * `chapter`: a chapter being shown, whose marks are looked at once more. Last come those that
 * weren't found when this copy was open before: that can have been a mistake, or another PC's.
 * Nothing here is an edit of them: updatedAt stays (takeAnchors).
 */
export function anchorMarks(chapter = -1): Promise<void> {
  const now = placingNow()
  if (chapter >= 0 && !now.checked.has(chapter)) now.toCheck.add(chapter)
  if (now.running) {
    now.again = true
    return now.running
  }
  now.running = (async () => {
    do {
      now.again = false
      await placeOnce(now).catch((err: unknown) => console.warn('highlights: could not look for their words', err))
      if (!now.again && !now.lostToo) now.again = now.lostToo = true
    } while (now.again && now === placing)
    now.running = null
  })()
  return now.running
}

/** A text a book's data file holds, which can hold anything there: one of a wrong kind is as none. */
const textOf = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined)

/** So many of the highlights that weren't found before are looked for with letters changed too, which takes longest. */
const LOST_LOOKED_FOR = 100

async function placeOnce(now: Placing): Promise<void> {
  const e = now.engine
  const key = fileKey()
  if (!e?.placeMarks || !key) return
  nameChapters(e)
  const chapters = now.toCheck
  now.toCheck = new Set()
  for (const c of chapters) now.checked.add(c)
  const { annotations, bookmarks, locationsVersion } = useReader.getState().data
  let lost = 0
  const request = (x: Mark, page: boolean, words: string | undefined): PlaceRequest | null => {
    const [cfi, anchoredIn] = [textOf(x.cfi), textOf(x.anchoredIn)]
    const quote = isQuote(x.quote) ? x.quote : undefined
    const text = textOf(words) ?? quote?.exact
    if (!cfi || !text) return null
    const here = anchoredIn === key
    const notFound = x.lostIn === key
    const shown = chapters.has(sectionOfCfi(cfi)) && (quote || !here)
    const lookedFor = now.lookedFor.has(placeOf(x))
    if (notFound ? !now.lostToo || lookedFor : !shown && (here || lookedFor)) return null
    return {
      id: x.id,
      cfi,
      text,
      page,
      quote,
      progress: typeof x.progress === 'number' ? x.progress : undefined,
      here,
      made: now.made.has(placeOf(x)),
      exact: notFound && ++lost > LOST_LOOKED_FOR,
      // (the book's locations are taken again when its file is replaced, or our conversion changes)
      changed: anchoredIn ? (anchoredIn.startsWith(`${key.split('/')[0]}/`) ? 'maybe' : 'file') : locationsVersion === LOCATIONS_VERSION && !notFound ? undefined : 'maybe'
    }
  }
  const items = [...annotations.map((a) => request(a, false, a.text)), ...bookmarks.map((b) => request(b, true, b.excerpt))].filter((x): x is PlaceRequest => !!x)
  if (!items.length) return
  for (const item of items) now.lookedFor.set(placeOf(item), null)
  const asked = new Map([...annotations, ...bookmarks].map((x: Mark) => [x.id, x]))
  await e.placeMarks(items, (placed) => {
    if (engine !== e || fileKey() !== key) return
    const found = [...placed].flatMap(([id, where]) => anchorOf(asked.get(id)!, where, key) ?? [])
    for (const anchor of found) now.lookedFor.set(placeOf({ id: anchor.id, cfi: anchor.was }), anchor)
    takeAnchors(found)
    const unread = [...placed].filter(([, { state }]) => state === 'unread').map(([id]) => id)
    if (unread.length) useReader.setState((s) => ({ unread: new Set([...s.unread, ...unread]) }))
  })
}

/** Finds places kept in the chapters an earlier version made of the book open in this window: a TXT's. */
let finder: PlaceFinder | null = null
/** The highlights and bookmarks moved by it (placeOf), whose chapters aren't named yet as the contents name them. */
let unnamed = new Set<string>()

/** Names the chapters that moved highlights and bookmarks are in now, once the book shows its contents, as those of new ones are. */
function nameChapters(e: ReaderEngine): void {
  if (!unnamed.size) return
  const { annotations, bookmarks } = useReader.getState().data
  const moved = [...annotations, ...bookmarks].filter((x) => unnamed.has(placeOf(x)))
  unnamed = new Set()
  takeAnchors(
    moved.flatMap(({ id, cfi }) => {
      const chapter = e.chapterOf?.(cfi!)
      return chapter ? { id, was: cfi!, set: { cfi, chapter } } : []
    })
  )
}

/**
 * The places in a book's data that an earlier version kept, here or on another PC, as they are in
 * the chapters this version makes of the book `hash`: highlights and bookmarks, and where the
 * book was left or reading aloud was. One whose words are surely those it was kept with is known
 * to be there; the others are looked at as after any opening (anchorMarks). In another file than
 * the library's those stay as they were kept: it can have other words there, and the list is saved
 * whole when the reader adds to it.
 */
function movedFrom(data: Pick<BookData, 'annotations' | 'bookmarks' | 'location' | 'readAloud'>, hash: string | undefined): MarkAnchors | null {
  if (!finder) return null
  const key = hash && `${hash}/${LOCATIONS_VERSION}`
  const own = useReader.getState().book?.hash === hash
  const isOld = (cfi: unknown): cfi is string => !!textOf(cfi) && !isPlaceNow(cfi as string)
  // (not one seen where it is by this version, nor one last seen in another file, or not found in
  // this one: that is looked for by its words)
  const seenBefore = ({ anchoredIn, lostIn }: Mark): boolean => {
    const at = textOf(anchoredIn)
    return !hash || ((!at || (at.startsWith(hash) && at !== key)) && !textOf(lostIn)?.startsWith(hash))
  }
  const old = <T extends Annotation | Bookmark>(marks: T[]): T[] => marks.filter((x) => isOld(x.cfi) && seenBefore(x))
  const [annotations, bookmarks] = [old(data.annotations), old(data.bookmarks)]
  const places = [data.location, data.readAloud].filter(isOld)
  if (!annotations.length && !bookmarks.length && !places.length) return null
  const anchors = (marks: { mark: Annotation | Bookmark; words: unknown }[]): MarkAnchor[] => {
    const found = finder!(marks.map(({ mark, words }) => ({ cfi: mark.cfi!, words: textOf(words) })))
    return marks.flatMap(({ mark: { id, cfi, earlierCfi } }, i) => {
      const now = found[i]
      if (!now || (!own && !now.quote)) return []
      const known = now.quote && key ? { quote: now.quote, anchoredIn: key, lostIn: null } : {}
      unnamed.add(placeOf({ id, cfi: now.cfi }))
      return { id, was: cfi!, set: { cfi: now.cfi, earlierCfi: textOf(earlierCfi) ?? cfi, ...known } }
    })
  }
  const found = finder(places.map((cfi) => ({ cfi })))
  return {
    annotations: anchors(annotations.map((mark) => ({ mark, words: mark.text }))),
    bookmarks: anchors(bookmarks.map((mark) => ({ mark, words: mark.excerpt }))),
    places: places.flatMap((was, i) => (found[i] ? { was, cfi: found[i].cfi } : []))
  }
}

/** Saves where places are now, unless the book has another file by now than this window's: they are for the window only then. */
function saveMoved(moved: MarkAnchors, hash: string | undefined): boolean {
  const { bookId, book } = useReader.getState()
  if (book?.hash !== hash) return false
  if (moved.annotations.length || moved.bookmarks.length || moved.places?.length) void window.folio.saveAnchors(bookId, moved)
  return true
}

/**
 * Before a book is shown whose chapters an earlier version made otherwise: the places kept in it
 * are put where they are now, as `find` finds them, and so are those that come from another PC
 * while it is open. Whether they are saved so.
 */
export function movePlaces(hash: string | undefined, find: PlaceFinder): boolean {
  finder = find
  const { data } = useReader.getState()
  const moved = movedFrom(data, hash)
  if (!moved) return true
  useReader.setState({ data: { ...withPlaces(data, moved.places), annotations: withAnchors(data.annotations, moved.annotations), bookmarks: withAnchors(data.bookmarks, moved.bookmarks) } })
  return saveMoved(moved, hash)
}

/** A place in the book, of another PC perhaps, as this version has it. */
export function placeNow(cfi: string): string {
  return finder && !isPlaceNow(cfi) ? (finder([{ cfi }])[0]?.cfi ?? cfi) : cfi
}

/** What is known of a highlight or a bookmark, as it was asked for, now that its words were looked for in the copy `key`. */
function anchorOf({ id, cfi, earlierCfi }: Mark, where: Placed, key: string): MarkAnchor | null {
  if (where.state === 'unread') return null
  const was = cfi!
  if (where.state === 'lost') return { id, was, set: { lostIn: key } }
  const quote = 'quote' in where && where.quote ? { quote: where.quote } : {}
  if (where.state !== 'moved') return { id, was, set: { ...quote, anchoredIn: key, lostIn: null } }
  return {
    id,
    was,
    set: {
      ...quote,
      cfi: where.cfi,
      // (the first one: where the reader made it)
      earlierCfi: textOf(earlierCfi) ?? was,
      anchoredIn: key,
      lostIn: null,
      ...(where.chapter ? { chapter: where.chapter } : {}),
      ...(where.progress !== undefined ? { progress: where.progress } : {})
    }
  }
}

export function removeBookmark(id: string): void {
  setBookmarks(
    useReader.getState().data.bookmarks.filter((b) => b.id !== id),
    id
  )
}

export function saveLocation(location: string, progress: number): void {
  useReader.setState((s) => ({ data: { ...s.data, location, progress } }))
}
