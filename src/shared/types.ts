import type { MarkAnchors } from './anchors'
import type { CardSpec } from './quote-card'
import type { DictionaryId, DictionaryState, LookupRequest, LookupResult } from './dictionary'
import type {
  BackupResult,
  BookDataIssue,
  ImportRejectReason,
  LibraryHealth,
  LibraryInfo,
  NotesFormat,
  RestorePreview,
  RestoreResult,
  SaveTextResult
} from './data-safety'
// Types shared between the main process, preload and renderer.

export type BookFormat = 'epub' | 'pdf' | 'txt' | 'mobi' | 'comic' | 'fb2' | 'audio'

/**
 * File extension → format. Audio files are audiobooks; Kindle books (AZW3 too) are 'mobi';
 * a comic is a CBZ or a ZIP of pictures (one without pictures is refused when added).
 */
export const EXTENSION_FORMATS: Record<string, BookFormat> = {
  epub: 'epub',
  pdf: 'pdf',
  txt: 'txt',
  mobi: 'mobi',
  azw3: 'mobi',
  azw: 'mobi',
  prc: 'mobi',
  cbz: 'comic',
  zip: 'comic',
  fb2: 'fb2',
  mp3: 'audio',
  m4a: 'audio',
  m4b: 'audio',
  aac: 'audio',
  wav: 'audio',
  ogg: 'audio',
  oga: 'audio',
  opus: 'audio',
  flac: 'audio'
}

export const SUPPORTED_EXTENSIONS: readonly string[] = Object.keys(EXTENSION_FORMATS)
export const AUDIO_EXTENSIONS: readonly string[] = SUPPORTED_EXTENSIONS.filter((e) => EXTENSION_FORMATS[e] === 'audio')

/** An FB2 book zipped on its own, as FB2 libraries hand them out: book.fb2.zip. */
const ZIPPED_FB2 = /\.fb2\.zip$/i

/**
 * A book file's extension as the library keeps it, in lower case with its dot: ".epub",
 * or ".fb2.zip" for a zipped FB2 (which is an FB2 book, not a comic).
 */
export function bookExtension(name: string): string {
  if (ZIPPED_FB2.test(name)) return '.fb2.zip'
  const m = /\.[^.\\/]+$/.exec(name)
  return m ? m[0].toLowerCase() : ''
}

/** The format of a book file from its name, or null for a file Pagewell doesn't read. */
export function formatOfFile(name: string): BookFormat | null {
  const ext = bookExtension(name)
  if (ext === '.fb2.zip') return 'fb2'
  // (a file may be called x.constructor, which every object has)
  return Object.hasOwn(EXTENSION_FORMATS, ext.slice(1)) ? EXTENSION_FORMATS[ext.slice(1)] : null
}

/** Whether a file is named as a comic in an archive Pagewell doesn't read (RAR, 7-Zip, TAR, ACE). */
export const isOtherComic = (name: string): boolean => /\.(cbr|cb7|cbt|cba)$/i.test(name)

export interface BookRecord {
  id: string
  title: string
  author: string
  format: BookFormat
  /** File name inside <library>/books */
  fileName: string
  /** Where the file was imported from (informational only). */
  originalPath?: string
  fileSize: number
  /** sha1 of the file content, used to detect duplicates */
  hash: string
  addedAt: number
  lastOpenedAt?: number
  /** 0..1 */
  progress: number
  finished: boolean
  /** the day it was finished; a finished book without one was read before it was added, and counts in no year */
  finishedAt?: number
  wantToRead: boolean
  hasCover: boolean
  /** bumped every time the cover image changes (cache busting) */
  coverVersion: number
  publisher?: string
  language?: string
  description?: string
  /** its text is encrypted (DRM): only the app of the store that sold it can open it */
  locked?: boolean
  /** true once title/author/cover were extracted from the file */
  metadataReady: boolean
  pageCount?: number
  /** audiobooks: length in seconds */
  duration?: number
  /** where the book came from, e.g. "gutenberg:23962" or "librivox:47" */
  source?: string
  /** multi-part audiobooks (LibriVox): one entry per chapter */
  tracks?: AudioTrack[]
  /** an audiobook's file: the album and the title in its tag (the title may be a part's: lib/albums.ts) */
  album?: string
  part?: string
  /** Manual sort order inside "All" */
  order: number
  /** when the reader last changed what they can write of a book (its title, say), by field: of two PCs' the later is kept */
  edited?: Record<string, number>
}

/**
 * What the count of a year and its review need of a book that was read: of one in the library, or
 * of one that was finished and has been removed since.
 */
export type ReadBook = Pick<BookRecord, 'id' | 'title' | 'author' | 'format' | 'finished' | 'finishedAt' | 'hasCover' | 'coverVersion'>

/** A page of a comic: a picture in its file, in reading order. */
export interface ComicPage {
  /** the picture's size in pixels, as it is shown (turned as its EXIF says); unknown for a kind not read */
  width?: number
  height?: number
  /** the folder it is in inside the file ('' at the top), when its name could be read: a chapter */
  folder?: string
}

/** What a comic holds, read from its file without unpacking its pictures. */
export interface ComicContents {
  pages: ComicPage[]
  /** the text of its ComicInfo.xml (title, series, writer, reading direction), if it has one */
  comicInfo?: string
}

export interface AudioTrack {
  title: string
  /** streamed from the store */
  url?: string
  /** or stored in the library folder */
  fileName?: string
  /** seconds */
  duration?: number
}

/** "Read free" from Free books (a book or an audiobook). */
export interface StoreGetRequest {
  kind: 'ebook' | 'audiobook'
  source: string
  title: string
  author: string
  coverUrl?: string
  /** ebook download URL */
  url?: string
  tracks?: AudioTrack[]
}

export interface StoreGetResult {
  book: BookRecord
  existed: boolean
}

export interface Collection {
  id: string
  name: string
  bookIds: string[]
  createdAt: number
  /** when it was last given another name, and when it was last changed at all */
  renamedAt?: number
  changedAt?: number
  /** when the reader last moved it among the others: they stand in the order of the library's list of them */
  movedAt?: number
}

/** The paper a book is printed on: page colours for a light and a dark page. */
export type PaperId = 'white' | 'rice' | 'mist' | 'kraft' | 'celadon' | 'contrast'

/** A type style: a font with its own text layout, which the reader can adjust. */
export type TypeStyleId = 'book' | 'classic' | 'elegant' | 'clear' | 'ming' | 'hei'

/** Page background: light, dark, or automatic (dark while Pagewell is in dark mode). */
export type PageBackground = 'light' | 'dark' | 'auto'

/** Page turning, or vertical / horizontal scrolling. */
export type ScrollMode = 'paged' | 'vertical' | 'horizontal'

/** Text layout options of a type style (undefined = the style's default). */
export interface Typography {
  fontFamily?: string
  bold?: boolean
  /** line-height multiplier, 0 = publisher default */
  lineSpacing?: number
  /** em */
  characterSpacing?: number
  /** em */
  wordSpacing?: number
  /** 0..4 */
  margins?: number
  justify?: boolean
  multipleColumns?: boolean
}

/** A font family installed on this PC, as its files describe it. */
export interface InstalledFont {
  /** its English name, or the only one it has: what the settings keep and CSS finds it by */
  family: string
  /** its Chinese names, for the font list */
  names: Partial<Record<Language, string>>
  /** it is drawn for Traditional and for Simplified text */
  hant: boolean
  hans: boolean
  /** it has Chinese characters at all (a Japanese font does, in its own shapes) */
  han: boolean
  /** it has the shapes punctuation takes in vertical lines */
  vertical: boolean
  /** the sizes, in screen pixels, that Windows draws it at from bitmaps instead of its outlines */
  bitmaps: number[]
}

/** The fonts installed on this PC, as far as they could be read. */
export interface InstalledFontList {
  fonts: InstalledFont[]
  /** nothing was kept from being read: a font that isn't here isn't on this PC */
  whole: boolean
}

export interface ReaderSettings {
  paper: PaperId
  /** the type style of books in Latin letters (and of Chinese ones, until chineseTypeStyle is set) */
  typeStyle: TypeStyleId
  /** the type style of Chinese books, once the reader has chosen one for them (1.9) */
  chineseTypeStyle?: TypeStyleId
  background: PageBackground
  /** Percentage, 100 = publisher default */
  fontSize: number
  /** how the pages of books go on (and of PDFs, until pdfScrollMode is set) */
  scrollMode: ScrollMode
  /** how those of PDFs do, once the reader has chosen it for them, or for books (1.11) */
  pdfScrollMode?: ScrollMode
  /** whether PDFs are shown two pages at a time in a wide window, once the reader has said (until then as the type style has its columns) */
  pdfTwoPages?: boolean
  /** the same for books of fixed pages, as comics are */
  fixedTwoPages?: boolean
  /** the reader's changes to each type style's text layout */
  customizations: Partial<Record<TypeStyleId, Typography>>
  /** Settings > Reading > auto-hyphenation */
  autoHyphenation: boolean
  /** Settings > Reading > keep the display awake while reading */
  keepAwake: boolean
  /** a narrow space between Chinese and Latin letters or digits (CSS text-autospace) */
  cjkSpacing: boolean
  /** a name pressed in a Chinese novel tells who it is; off until the reader has said, as long as the defaults don't have it */
  whoIsThis?: boolean
}

export interface ReadingGoals {
  enabled: boolean
  dailyMinutes: number
  yearlyBooks: number
}

export type LibrarySort = 'recent' | 'title' | 'author' | 'manual'
export type LibraryViewMode = 'grid' | 'list'
/** The interface language: Traditional Chinese, Simplified Chinese or English. */
export type Language = 'zh-TW' | 'zh-CN' | 'en'
export type AppearanceMode = 'system' | 'light' | 'dark'

export interface WindowBounds {
  x?: number
  y?: number
  width: number
  height: number
  maximized?: boolean
}

export interface AppSettings {
  language: Language
  appearance: AppearanceMode
  librarySort: LibrarySort
  libraryView: LibraryViewMode
  reader: ReaderSettings
  goals: ReadingGoals
  libraryBounds?: WindowBounds
  readerBounds?: WindowBounds
  /** ask GitHub for a new version at start and once a day (not in the Microsoft Store version) */
  checkForUpdates: boolean
  /** the new version whose notice the reader closed */
  dismissedUpdate?: string
  /** the Microsoft Store version has asked once for a rating (shown, answered or not) */
  ratingAsked?: boolean
  /** the reader has been told once that a name can be pressed (PeopleHint) */
  peopleHinted?: boolean
}

export interface UpdateStatus {
  /** false in the Microsoft Store version: the Store keeps it up to date */
  supported: boolean
  state: 'idle' | 'checking' | 'current' | 'available' | 'failed'
  /** the newer release, when state is 'available' */
  latest?: { version: string; url: string }
}

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  paper: 'white',
  typeStyle: 'book',
  // the page follows Windows' dark mode, as the rest of Pagewell does
  background: 'auto',
  fontSize: 100,
  scrollMode: 'paged',
  customizations: {},
  autoHyphenation: true,
  keepAwake: true,
  cjkSpacing: true
}

export const DEFAULT_READING_GOALS: ReadingGoals = {
  enabled: true,
  dailyMinutes: 5,
  yearlyBooks: 3
}

export const DEFAULT_SETTINGS: AppSettings = {
  language: 'zh-TW',
  appearance: 'system',
  librarySort: 'recent',
  libraryView: 'grid',
  reader: DEFAULT_READER_SETTINGS,
  goals: DEFAULT_READING_GOALS,
  checkForUpdates: true
}

/** Highlighter inks, or an underline; purple is from 1.x and stays readable. */
export type HighlightColor = 'yellow' | 'orange' | 'green' | 'blue' | 'pink' | 'purple' | 'underline'

/**
 * The words a highlight or a bookmark is on, as the book file has them (not as the page shows
 * them), with some of the text on each side: what the W3C's TextQuoteSelector keeps. A CFI says
 * where the words are in one copy of a book; this says what they are, in any copy.
 */
export interface TextQuote {
  exact: string
  prefix: string
  suffix: string
}

export interface Annotation {
  id: string
  color: HighlightColor
  /** EPUB: CFI range */
  cfi?: string
  /** EPUB: its words (taken once its CFI is seen to hold the words it was made on) */
  quote?: TextQuote
  /**
   * the book file, and our version of its chapters' markup, `cfi` was last seen to hold its words
   * in (without a quote: was left as it is in, its words not surely the same)
   */
  anchoredIn?: string
  /** the book file (as anchoredIn) in which its words were looked for and not found */
  lostIn?: string
  /** the CFI it was made at, once its words were found elsewhere: to tell, or undo, a move */
  earlierCfi?: string
  /** PDF: 1-based page number */
  page?: number
  /** PDF: rectangles normalised to the page box: [left, top, width, height] in 0..1 */
  rects?: number[][]
  text: string
  note?: string
  chapter?: string
  /** 0..1 position in the book, used for sorting */
  progress?: number
  createdAt: number
  updatedAt: number
}

export interface Bookmark {
  id: string
  /** EPUB: CFI of the page start */
  cfi?: string
  /** EPUB: the words the page starts with (see Annotation) */
  quote?: TextQuote
  anchoredIn?: string
  lostIn?: string
  earlierCfi?: string
  /** PDF, and a book of fixed pages (a comic): 1-based page number */
  page?: number
  chapter?: string
  excerpt?: string
  progress?: number
  createdAt: number
}

export interface BookData {
  /** EPUB: CFI, PDF: page number as string */
  location?: string
  progress?: number
  /** when the reader last went to another place: of two PCs' the later is kept; 0 at the page a book has only opened at */
  placeAt?: number
  annotations: Annotation[]
  bookmarks: Bookmark[]
  /** cached epub.js locations JSON */
  locations?: string
  /** the version of the chapter markup the locations were taken on (LOCATIONS_VERSION) */
  locationsVersion?: number
  /** PDF zoom value ('auto', 'page-fit', 'page-width' or a number as string) */
  pdfScale?: string
  /** a book of fixed pages (a comic): how much larger than fits the window its pages are drawn */
  pageZoom?: number
  /** how this book's Chinese text is shown */
  chinese?: ChineseDisplay
  /** a book of fixed pages (a comic): the reader's choice of which way its pages turn */
  rightToLeft?: boolean
  /** where reading aloud was: the CFI of the start of the sentence it read last */
  readAloud?: string
  /** the pages of each chapter file in the last few layouts the book was read in, newest first */
  pageCounts?: PageCounts[]
  /**
   * the highlights and bookmarks deleted, by their ids, and when: in a library other PCs share,
   * they aren't added again from what another PC saved without knowing of it
   */
  removedNotes?: Record<string, number>
  /**
   * the words taken for somebody's name that the reader has said are none, and when (`out`: that
   * was taken back); of two PCs' the later counts, for each
   */
  notNames?: Record<string, { at: number; out?: true }>
}

/** A book's pages counted in one layout, so they aren't counted again when it is read so again. */
export interface PageCounts {
  /** the window size, type and settings they were counted in (reader/pages.ts paginationKey) */
  key: string
  /** the pages of each section of the book, in reading order; 0 for one not counted yet */
  pages: number[]
  /**
   * the page of its section (1, its first) each chapter that starts inside a section begins
   * on, by the CFI of its start, as far as it was laid out
   */
  starts?: Record<string, number>
}

/** How a Chinese book is shown. Only the page changes, never the book file. */
export interface ChineseDisplay {
  /** Simplified text shown in Traditional characters */
  traditional?: boolean
  /** with Taiwan terms (軟體 for 軟件), where they keep the text's length */
  taiwanTerms?: boolean
  /** Traditional text shown in Simplified characters */
  simplified?: boolean
  /** with mainland terms (软件 for 软体), where they keep the text's length */
  mainlandTerms?: boolean
  /** set in vertical lines, read right to left (直排) */
  vertical?: boolean
  /** the reader has answered the "show in Traditional?" (or Simplified) question for this book */
  asked?: boolean
}

/** Reading time, kept on this PC (and the sync folder) only. */
export interface ReadingStats {
  /** seconds read per local day, keyed YYYY-MM-DD */
  days: Record<string, number>
  /** seconds per book per day: book id, then YYYY-MM-DD (since 1.3) */
  books?: Record<string, Record<string, number>>
  /** seconds per hour of the day (24 numbers, 0 = midnight) per month YYYY-MM (since 1.3) */
  hours?: Record<string, number[]>
}

export interface LibraryState {
  books: BookRecord[]
  /** the books that were finished and have been removed since: what was read stays read */
  removedRead: ReadBook[]
  collections: Collection[]
  settings: AppSettings
  stats: ReadingStats
  userName: string
}

/** What marking books as finished came to, by their ids: finished today, or read before, on no day known. */
export interface FinishedMarks {
  today: string[]
  before: string[]
}

export interface ImportResult {
  added: BookRecord[]
  duplicates: BookRecord[]
  rejected: string[]
  /** why each rejected path wasn't added */
  reasons?: Record<string, ImportRejectReason>
  /** a folder held more books than one import takes: this many were looked at */
  limited?: number
  /** folders of pictures that weren't added yet: the reader says how first */
  question?: PictureQuestion
}

/** Folders of pictures as books: each for itself, or together as one with the folders for its chapters. */
export type PicturesAs = 'apart' | 'one'

/** What there is to ask about folders of pictures that may be one book or several, or are very large. */
export interface PictureQuestion {
  /** the folders, to be given back with the answer */
  folders: string[]
  names: string[]
  pictures: number
  bytes: number
  /** the books they make apart, by their titles */
  apart: string[]
  /** whether they can be one book */
  one: boolean
  /** what they look like */
  suggested: PicturesAs
}

export interface TitleBarColors {
  color: string
  symbolColor: string
}

/** The API exposed on window.folio by the preload script. */
export interface FolioApi {
  platform: string
  getLibrary(): Promise<LibraryState>
  /** `as`: how the reader wants the folders of pictures among them (ImportResult.question) */
  importFiles(paths?: string[], as?: PicturesAs): Promise<ImportResult>
  /** files opened with Pagewell (from File Explorer) were not all added: takeOpenReports says why */
  onOpenReport(cb: () => void): () => void
  /** what came of files opened with Pagewell, each time some could not be added; given once */
  takeOpenReports(): Promise<ImportResult[]>
  pathForFile(file: File): string
  updateBook(id: string, patch: Partial<BookRecord>): Promise<void>
  /**
   * marks books as finished: today if they were read here, else as read before. `as`: the reader
   * says which, also of books marked already
   */
  markFinished(ids: string[], as?: keyof FinishedMarks): Promise<FinishedMarks>
  removeBooks(ids: string[]): Promise<void>
  /** takes the record of a book that was read and removed out of the count and the review */
  forgetRead(id: string): Promise<void>
  reorderBooks(ids: string[]): Promise<void>
  saveCover(id: string, bytes: Uint8Array): Promise<void>
  /** remove a book's cover picture: Pagewell draws one instead */
  clearCover(id: string): Promise<void>
  /** a book's file; for a zipped FB2, the FB2 inside it (a comic's pages come one at a time: comicContents) */
  readBookFile(id: string): Promise<ArrayBuffer>
  /** the first bytes of a book's file (an audiobook's tags), at most 16 MB of them */
  readBookHead(id: string, bytes: number): Promise<Uint8Array>
  /** a comic's pages in reading order (each at folio://comic/<id>/<index>) and its ComicInfo.xml */
  comicContents(id: string): Promise<ComicContents>
  /** the bytes of a comic's page (a page's own <img> loads it from folio://comic) */
  comicPage(id: string, page: number): Promise<Uint8Array>
  createCollection(name: string, bookIds?: string[]): Promise<Collection>
  renameCollection(id: string, name: string): Promise<void>
  deleteCollection(id: string): Promise<void>
  /** moves a collection to stand before another, or last */
  moveCollection(id: string, before: string | null): Promise<void>
  addToCollection(collectionId: string, bookIds: string[]): Promise<void>
  removeFromCollection(collectionId: string, bookIds: string[]): Promise<void>
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  getBookData(id: string): Promise<BookData>
  saveBookData(id: string, patch: Partial<BookData>): Promise<void>
  /** where the words of highlights and bookmarks were found in the book file */
  saveAnchors(id: string, anchors: MarkAnchors): Promise<void>
  saveBookDataSync(id: string, patch: Partial<BookData>): void
  openBook(id: string): Promise<void>
  showLibrary(): Promise<void>
  showInFolder(id: string): Promise<void>
  openExternal(url: string): Promise<void>
  /** open a new GitHub issue in the browser: a problem report, or an idea */
  openFeedback(kind: 'bug' | 'idea'): Promise<void>
  /** whether this is the Microsoft Store version */
  isStoreApp(): Promise<boolean>
  /** opens Pagewell's ratings and reviews in the Microsoft Store app */
  openStoreReview(): Promise<void>
  /** opens Windows' Default apps settings, at Pagewell's own page where Windows knows it */
  openDefaultApps(): Promise<void>
  /** whether this copy can be the default app (the portable copy, which moves, can't) */
  canBeDefault(): Promise<boolean>
  /** the fonts in Windows' font folders */
  installedFonts(): Promise<InstalledFontList>
  getUpdateStatus(): Promise<UpdateStatus>
  /** ask GitHub now; resolves with the new status */
  checkForUpdates(): Promise<UpdateStatus>
  onUpdateStatus(cb: (status: UpdateStatus) => void): () => void
  /** the text of the licence or of the third-party notices that ship with the app */
  readLegalText(doc: LegalDocument): Promise<string>
  setTitleBarColors(colors: TitleBarColors): void
  toggleFullScreen(): void
  isFullScreen(): Promise<boolean>
  closeWindow(): void
  /** the Windows accent colour and whether this window shows the Mica material */
  onLibraryChanged(cb: (state: LibraryState) => void): () => void
  /** how far a book is read changed (a page turned): sent alone, not with the library */
  onBookProgress(cb: (id: string, progress: number) => void): () => void
  /** reading time was added: the reading statistics alone, not with the library */
  onStatsChanged(cb: (stats: ReadingStats) => void): () => void
  onSettingsChanged(cb: (settings: AppSettings) => void): () => void
  onBookDataChanged(cb: (id: string, data: BookData) => void): () => void
  onFullScreenChanged(cb: (full: boolean) => void): () => void
  /** add seconds of active reading time to today's statistics */
  /** seconds of reading or listening, and the book */
  addReadingTime(seconds: number, bookId?: string): void
  /** renders a card and copies it, or saves it where the reader chooses; false if cancelled */
  renderCard(spec: CardSpec, action: 'copy' | 'save'): Promise<boolean>
  /** the reading time, and the records of books read and removed */
  clearReadingStats(): Promise<void>
  /** keep the display awake (Settings > Reading) */
  setKeepAwake(on: boolean): void
  /** a voice reads this window's book aloud: its timers and frames go on when it is minimized */
  setReadingAloud(on: boolean): void
  /** URL that streams a book file (supports HTTP range requests; used for audiobooks) */
  bookFileUrl(id: string): string
  /** fetch JSON from the free catalogues used by the stores (allow-listed hosts) */
  storeFetch(url: string): Promise<unknown>
  storeGet(req: StoreGetRequest): Promise<StoreGetResult>
  onStoreProgress(cb: (source: string, fraction: number) => void): () => void
  /** look a word up in a dictionary on this PC; nothing goes online */
  lookUp(req: LookupRequest): Promise<LookupResult>
  getDictionaries(): Promise<DictionaryState[]>
  /** download a dictionary, once the reader has asked for it; how it goes comes with onDictionariesChanged */
  downloadDictionary(id: DictionaryId): Promise<void>
  cancelDictionary(id: DictionaryId): Promise<void>
  /** false when its file couldn't be deleted (another program holds it) */
  removeDictionary(id: DictionaryId): Promise<boolean>
  /** the licence that came with a dictionary, or null when it isn't on this PC */
  dictionaryLicense(id: DictionaryId): Promise<string | null>
  onDictionariesChanged(cb: (states: DictionaryState[]) => void): () => void
  /** library folder sync (the library kept in a OneDrive/Dropbox/Google Drive folder) */
  getSyncInfo(): Promise<SyncInfo>
  /** pick a cloud folder, merge the library into it and relaunch; false if cancelled */
  enableSync(): Promise<boolean>
  /** copy the synced library back to this PC and relaunch */
  disableSync(): Promise<void>
  /** the books copied before either; null once none are */
  onSyncProgress(cb: (progress: SyncProgress | null) => void): () => void
  /** stop copying them: sync stays as it was */
  cancelSync(): void
  /** open Settings in the library window (Ctrl+, from any window) */
  openSettings(): void
  onOpenSettings(cb: () => void): () => void
  quit(): void

  // ---- your data is safe and yours ----
  /** what went wrong with the library's files, if anything (the banners in the library) */
  getLibraryHealth(): Promise<LibraryHealth>
  onLibraryHealth(cb: (health: LibraryHealth) => void): () => void
  /** try a failed save again; true when everything was saved */
  retrySave(): Promise<boolean>
  /** what went wrong reading a book's highlights and notes (null when nothing did) */
  getBookDataIssue(id: string): Promise<BookDataIssue | null>
  /** pick the missing file of a book; true when the book has its file again, else why the file picked was not used, if one was */
  locateBookFile(id: string): Promise<boolean | 'otherFormat' | 'unreadable'>
  /** every book's highlights, by book id, for exporting them all */
  getAllAnnotations(): Promise<Record<string, Annotation[]>>
  /** save text where the reader chooses: the file's path or why it failed, null when cancelled */
  saveTextFile(name: string, text: string, format: NotesFormat): Promise<SaveTextResult | null>
  /** put text on the clipboard */
  copyText(text: string): Promise<void>
  getLibraryInfo(): Promise<LibraryInfo>
  /** open the library folder in File Explorer, or the one set aside by the last restore */
  openLibraryFolder(which?: 'library' | 'restoredAside'): Promise<void>
  /** a zip of the library in a folder the reader picks; null when cancelled */
  backupLibrary(includeBooks: boolean): Promise<BackupResult | null>
  /** pick a backup to restore; null when cancelled */
  chooseBackup(): Promise<RestorePreview | { error: BackupResult['error'] } | null>
  /** replace the library with the backup picked (the current one is kept aside) */
  restoreBackup(token: string): Promise<RestoreResult>
}

export const IPC = {
  getLibrary: 'library:get',
  importFiles: 'library:import',
  openReport: 'event:open-report',
  takeOpenReports: 'library:take-open-reports',
  updateBook: 'library:update-book',
  markFinished: 'library:mark-finished',
  removeBooks: 'library:remove-books',
  forgetRead: 'library:forget-read',
  reorderBooks: 'library:reorder-books',
  saveCover: 'library:save-cover',
  clearCover: 'library:clear-cover',
  readBookFile: 'library:read-book',
  readBookHead: 'library:read-book-head',
  comicContents: 'library:comic-contents',
  comicPage: 'library:comic-page',
  createCollection: 'collections:create',
  renameCollection: 'collections:rename',
  deleteCollection: 'collections:delete',
  moveCollection: 'collections:move',
  addToCollection: 'collections:add',
  removeFromCollection: 'collections:remove',
  updateSettings: 'settings:update',
  getBookData: 'bookdata:get',
  saveBookData: 'bookdata:save',
  saveBookDataSync: 'bookdata:save-sync',
  saveAnchors: 'bookdata:save-anchors',
  openBook: 'window:open-book',
  showLibrary: 'window:show-library',
  showInFolder: 'shell:show-in-folder',
  openExternal: 'shell:open-external',
  openFeedback: 'shell:open-feedback',
  isStoreApp: 'app:is-store',
  openStoreReview: 'shell:open-store-review',
  openDefaultApps: 'shell:open-default-apps',
  canBeDefault: 'app:can-be-default',
  installedFonts: 'app:installed-fonts',
  updateStatus: 'updates:status',
  checkForUpdates: 'updates:check',
  updateStatusChanged: 'event:update-status',
  readLegalText: 'app:read-legal-text',
  setTitleBarColors: 'window:titlebar-colors',
  toggleFullScreen: 'window:toggle-fullscreen',
  isFullScreen: 'window:is-fullscreen',
  closeWindow: 'window:close',
  libraryChanged: 'event:library-changed',
  settingsChanged: 'event:settings-changed',
  bookDataChanged: 'event:bookdata-changed',
  bookProgress: 'event:book-progress',
  statsChanged: 'event:stats-changed',
  fullScreenChanged: 'event:fullscreen-changed',
  addReadingTime: 'stats:add',
  renderCard: 'card:render',
  clearReadingStats: 'stats:clear',
  setKeepAwake: 'power:keep-awake',
  setReadingAloud: 'window:reading-aloud',
  openSettings: 'window:open-settings',
  openSettingsEvent: 'event:open-settings',
  quit: 'app:quit',
  storeFetch: 'store:fetch',
  storeGet: 'store:get',
  storeProgress: 'event:store-progress',
  dictionaryLookUp: 'dictionary:look-up',
  dictionaryStates: 'dictionary:states',
  dictionaryDownload: 'dictionary:download',
  dictionaryCancel: 'dictionary:cancel',
  dictionaryRemove: 'dictionary:remove',
  dictionaryLicense: 'dictionary:license',
  dictionariesChanged: 'event:dictionaries-changed',
  syncInfo: 'sync:info',
  syncEnable: 'sync:enable',
  syncDisable: 'sync:disable',
  syncCancel: 'sync:cancel',
  syncProgress: 'event:sync-progress',
  // your data is safe and yours
  libraryHealth: 'data:health',
  libraryHealthChanged: 'event:data-health',
  retrySave: 'data:retry-save',
  bookDataIssue: 'data:book-issue',
  locateBookFile: 'data:locate-book',
  allAnnotations: 'data:all-annotations',
  saveTextFile: 'data:save-text',
  copyText: 'data:copy-text',
  libraryInfo: 'data:library-info',
  openLibraryFolder: 'data:open-library-folder',
  backupLibrary: 'data:backup',
  chooseBackup: 'data:choose-backup',
  restoreBackup: 'data:restore'
} as const

export interface SyncInfo {
  enabled: boolean
  /** folder holding the library */
  path: string
  /** the synced folder could not be reached at startup (the local library is shown) */
  unavailable?: string
}

/** Sync being turned on or off: bytes of the library copied, of all (0 before they are counted). */
export interface SyncProgress {
  done: number
  total: number
  /** all is copied, and the library moves: it can't be stopped any more */
  moving?: true
}

/** The licence (LICENSE) or the third-party notices (THIRD_PARTY_NOTICES.md). */
export type LegalDocument = 'license' | 'notices'

export const SOURCE_CODE_URL = 'https://github.com/ryandev0505/pagewell'
export const COPYRIGHT = 'Copyright © 2026 ryandev0505'

/**
 * The name shown in each interface language. The product itself (installer, files,
 * shortcuts, the user-data folder) is always "Pagewell".
 */
export const APP_NAME: Record<Language, string> = { 'zh-TW': '頁頁', 'zh-CN': '页页', en: 'Pagewell' }
