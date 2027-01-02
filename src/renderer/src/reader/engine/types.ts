import type { Annotation, Bookmark, PageCounts, TextQuote } from '@shared/types'
import type { Place } from '../people/types'
import type { SlipAnchor } from '../slip'
import type { EngineSettings, ThemeColors } from '../themes'
import type { LineFlow, NoteNode } from './notes'

/** The engine's error when a PDF locked by a password was not opened: none was given. */
export const PDF_PASSWORD_REFUSED = 'pdf-password-refused'

export interface TocItem {
  id: string
  label: string
  /** EPUB href, or PDF page number as string */
  target: string
  level: number
  /** display page number (estimated for EPUB) */
  page?: number
  children: TocItem[]
}

export interface Relocation {
  /** where the pages in view begin: an EPUB CFI or PDF page number */
  location: string
  /**
   * where the reader is, on those pages: the place they last turned or went to. It stays the
   * same when the book is laid out anew (another size of type or window), so it is the place
   * to save and to come back to; `location` tells one page from another.
   */
  place: string
  /** 0..1 */
  progress: number
  /** the progress is a guess from the number of the book's files: its text isn't measured yet */
  progressGuessed?: boolean
  chapterId?: string
  chapterLabel?: string
  /** page numbers shown under the left/right page */
  pageLeft?: number
  pageRight?: number
  totalPages?: number
  /** totalPages is counted, not estimated: every section's pages are known for this layout */
  pagesCounted?: boolean
  /**
   * pageLeft and pageRight are estimates: a section before this one hasn't had its pages
   * counted in this layout yet (after a jump, or in a new size of window or type)
   */
  pageGuessed?: boolean
  /** the book is too long to count its pages (pages.ts LONGEST_COUNTED): its page numbers are estimates */
  tooLongToCount?: boolean
  pagesLeftInChapter?: number
  atStart: boolean
  atEnd: boolean
  /**
   * the story is read to its end: the page shows its last line, or what follows it (Project
   * Gutenberg's licence, after its end marker)
   */
  storyEnded?: boolean
}

/** The text beside a selection, and the lines it is on. */
export interface SelectionAround {
  /** the paragraph's text just before it and just after it */
  before: string
  after: string
  /** the words, on the page they begin on (a selection can go on over the next), in viewport coordinates */
  rect: DOMRect
  /** their lines there, with their share of the spacing between lines */
  line: DOMRect
  flow: LineFlow
}

export interface SelectionInfo {
  text: string
  cfi?: string
  page?: number
  rects?: number[][]
  /** viewport rectangle used to anchor the selection menu */
  clientRect: DOMRect
  /** where it is in its paragraph, to look it up (a page drawn from its text, not a PDF's) */
  around?: SelectionAround
  chapter?: string
  progress?: number
}

export interface SearchResult {
  id: string
  location: string
  excerpt: string
  /** index of the match inside excerpt */
  matchIndex: number
  matchLength: number
  chapter?: string
  page?: number
}

export interface BookMetadata {
  title?: string
  author?: string
  language?: string
}

/** Right-click inside the book content. */
export interface ContextInfo {
  /** viewport coordinates */
  x: number
  y: number
  selection: SelectionInfo | null
  /** highlight under the pointer */
  annotationId: string | null
}

/** A footnote or an endnote of the book, shown over the page at the link that points at it. */
export interface BookNote {
  /** the note's text, as text and a few known elements (engine/notes.ts) */
  content: NoteNode[]
  /** where the note is in the book, to go there */
  target: string
  /** the link, in viewport coordinates */
  rect: DOMRect
  /** the line the link is on, in viewport coordinates: the note opens clear of it */
  line: DOMRect
  /** how the line runs (across the page, or down it read right to left or left to right) */
  flow: LineFlow
  /** the link was followed from the keyboard (Enter): the slip takes the focus */
  byKeyboard?: boolean
}

/** Somebody the reader asks about: a name pressed on the page, or words selected. */
export interface AskedPerson {
  name: string
  /** where it stands: what comes before is told of them, and nothing after */
  place: Place
  /** the name and its line, in viewport coordinates: the card opens clear of it */
  anchor: SlipAnchor
  /** asked of words selected, from a menu: the card takes the focus if it was chosen with a key */
  byKeyboard?: boolean
  /** pressed in the list of those met */
  fromList?: true
  /** pressed with the mouse, when (performance.now): a second press soon after makes it a double-click, which selects a word */
  pressedAt?: number
}

export interface EngineEvents {
  onRelocate(r: Relocation): void
  onSelection(sel: SelectionInfo | null): void
  onAnnotationClick(id: string, rect: DOMRect): void
  onKey(e: KeyboardEvent): void
  /** pointer activity inside the content (used to reveal the toolbar) */
  onActivity(e: MouseEvent): void
  onContentMouseDown(): void
  /** the buttons at a mouse's side, let go of on a page in a frame of its own */
  onSideButton(e: MouseEvent): void
  /** a finger inside the content: put down, moved, lifted, taken over by the browser, or a click */
  onTouch(e: PointerEvent): void
  /** wheel events from inside the content (iframes don't bubble to the app) */
  onWheel(e: WheelEvent): void
  onExternalLink(url: string): void
  /** a link in the text points at a note: show it */
  onNote?(note: BookNote): void
  /** somebody's name was pressed, or asked about */
  onPerson?(asked: AskedPerson): void
  /** whether a press on a name only puts away what was open over the page */
  pressPutsAway?(place: Place): boolean
  /** how many people the book has, once they are known (0: none, or they aren't told of any more) */
  onPeople?(count: number): void
  /** a link in the text is about to take the reader elsewhere in the book */
  onLinkJump?(): void
  onLocationsReady?(serialized: string): void
  onContextMenu(info: ContextInfo): void
  /** the contents changed after opening (chapters found in the text) */
  onTocChanged?(toc: TocItem[]): void
  /** pages were counted in a layout: the book's page counts to save, newest first */
  onPageCounts?(counts: PageCounts[]): void
}

/** A highlight or a bookmark whose words are to be found in this copy of the book (C1). */
export interface PlaceRequest {
  id: string
  cfi: string
  /** a highlight's words as the page showed them; a bookmark's excerpt */
  text: string
  /** a bookmark: the start of a page */
  page?: boolean
  /** its words as a book file has them; none for one made before quotes were kept: taken now, if they are at its CFI */
  quote?: TextQuote
  /** how far into the book it was (0 to 1): where to look when its chapter is gone */
  progress?: number
  /** made a moment ago: its CFI is right, whatever it holds */
  made?: boolean
  /** its CFI was seen to be right in this very copy */
  here?: boolean
  /** looked for only as they were, not with letters changed */
  exact?: boolean
  /** without a quote: whether the book changed since its CFI was right. It may have; or this is another file */
  changed?: 'maybe' | 'file'
}

/**
 * Where a highlight's or a bookmark's words are in this copy of the book: at its CFI (with their
 * quote, taken now); at its CFI for all that can be told, though not surely the same (`kept`);
 * elsewhere; nowhere it can be sure of; or not known, as a chapter could not be read.
 */
export type Placed =
  | { state: 'same'; quote?: TextQuote }
  | { state: 'kept' }
  | { state: 'moved'; cfi: string; quote?: TextQuote; chapter?: string; progress?: number }
  | { state: 'lost' }
  | { state: 'unread' }

export interface BookmarkSnapshot {
  cfi?: string
  page?: number
  excerpt: string
  chapter?: string
  progress: number
}

export interface ReaderEngine {
  readonly kind: 'epub' | 'pdf'
  /**
   * Whether the pages scroll rather than turn, which isn't what the reader has chosen for books
   * in general: vertical lines and fixed pages always turn.
   */
  readonly scrolled: boolean
  /** Whether its pages are drawn larger to read them better, and not its type (a PDF, a book of fixed pages). */
  readonly zooms: boolean
  /** Draws them a step larger or smaller; what is at `at` in the window stays there, where the engine can. */
  zoom(direction: 1 | -1, at?: { x: number; y: number }): void
  /** Draws them as they fit the window. */
  zoomToFit(): void
  /** how large they are drawn, in percent */
  readonly zoomPercent: number
  /** Whether they are larger than the window, which shows a part of them at a time. */
  readonly larger: boolean
  /** Whether the window can be moved down (or up) over them before the page is turned. */
  canScrollFurther(direction: 1 | -1): boolean
  open(): Promise<void>
  destroy(): void
  getToc(): TocItem[]
  getMetadata(): BookMetadata
  next(): void
  prev(): void
  goTo(location: string): Promise<void>
  goToToc(item: TocItem): Promise<void>
  goToProgress(progress: number): Promise<void>
  /** Where the reader has gone that hasn't been told of yet (onRelocate), to be saved as the window closes. */
  untold?(): Pick<Relocation, 'place' | 'progress'> | undefined
  /** "Search" accepts a page number: jump to that (display) page */
  goToPage(page: number): Promise<void>
  /** text currently visible on screen (for Speech) */
  visibleText(): string
  /** the text of the book's first sections with CJK characters, for telling Simplified from Traditional */
  sampleText?(limit?: number): Promise<string>
  applySettings(settings: EngineSettings, theme: ThemeColors): Promise<void>
  setAnnotations(list: Annotation[]): void
  /** gives how many of the book's chapters (or pages) could not be read, and so were not searched */
  search(query: string, onResults: (results: SearchResult[]) => void, signal: AbortSignal): Promise<number>
  showSearchResult(result: SearchResult): Promise<void>
  /** where the words of the result gone to are in the window, once they are marked */
  foundWords(): DOMRect | null
  clearSearchHighlight(): void
  currentBookmark(): Promise<BookmarkSnapshot | null>
  /** the name of the chapter a CFI is in, as the contents show it */
  chapterOf?(cfi: string): string | undefined
  /** where the words of highlights and bookmarks are in this copy of the book, told as it is known (a book that reflows) */
  placeMarks?(items: PlaceRequest[], onPlaced: (placed: Map<string, Placed>) => void): Promise<void>
  isBookmarkVisible(bookmark: Bookmark): boolean
  clearSelection(): void
  /** Re-computes the layout after the container changed size. */
  resize(): void
}
