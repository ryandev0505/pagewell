import { createHash, randomUUID } from 'crypto'
import {
  copyFileSync,
  createReadStream,
  existsSync,
  FSWatcher,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  watch,
  writeFileSync
} from 'fs'
import { mkdir, open, readdir, readFile, rm, stat, writeFile } from 'fs/promises'
import { gunzipSync, gzip } from 'zlib'
import { basename, dirname, join } from 'path'
import {
  BOOK_FILE_MISSING,
  BookDataIssue,
  errorCode,
  fileErrorReason,
  ImportRejectReason,
  LibraryHealth,
  SaveFailure,
  saveFailureOf
} from '../shared/data-safety'
import {
  BACKUP_DAY,
  backupsToPrune,
  bookDataItemCount,
  isBookDataShape,
  isLibraryShape,
  libraryBookCount,
  mayReplaceBackup,
  parseJson,
  readTextFile
} from './library-files'
import { booksInFolder, copyWhole, firstLine, MAX_FOLDER_FILES, SAVE_EVERY_FILES } from './import-files'
import {
  conflictCopyOf,
  emptyTombstones,
  LibraryFile,
  lineageIds,
  mergeLibraries,
  mergeTombstones,
  nextLineage,
  parseLineage,
  parseTombstones,
  sameLibrary,
  Tombstones,
  versionsToForget,
  withoutRemoved
} from './library-merge'
import { applyNoteChanges, canonicalJson, laterRestore, mergeBookData, mergeNotes, sameBookData, withoutOldDeletes } from './notes-merge'
import { bookKind } from './book-kind'
import { closeAllComics, closeComic, comicContents, comicPage, zippedFb2 } from './comic'
import {
  Annotation,
  AppSettings,
  BookData,
  bookExtension,
  BookFormat,
  BookRecord,
  Collection,
  ComicContents,
  DEFAULT_READER_SETTINGS,
  DEFAULT_SETTINGS,
  formatOfFile,
  ImportResult,
  isOtherComic,
  Language,
  LibraryState,
  NoteChange,
  PageBackground,
  AudioTrack,
  ReadingStats,
  ReaderSettings,
  PaperId,
  TypeStyleId,
  Typography
} from '../shared/types'
import { isLanguage } from '../shared/language'
import { PAPERS, TYPE_STYLE_TYPOGRAPHY, TYPE_STYLES } from '../shared/reader-themes'


const EMPTY_BOOK_DATA = (): BookData => ({ annotations: [], bookmarks: [] })

/** A file's text now, or null when it is missing or can't be read. */
function readNow(path: string): string | null {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

/** A file's text, read away from this thread (a cloud file may have to come down), or null. */
function readLater(path: string): Promise<string | null> {
  return readFile(path, 'utf8').catch(() => null)
}

/** A book's data as parsed from its file, with lists that hold only records. */
function bookDataFrom(value: unknown): BookData {
  const data = { ...EMPTY_BOOK_DATA(), ...(value as BookData) }
  data.annotations = data.annotations.filter((a) => !!a && typeof a === 'object')
  data.bookmarks = data.bookmarks.filter((b) => !!b && typeof b === 'object')
  return data
}

/** Fields a renderer is allowed to change on a book record. */
const EDITABLE_BOOK_FIELDS: (keyof BookRecord)[] = [
  'title',
  'author',
  'progress',
  'finished',
  'finishedAt',
  'wantToRead',
  'lastOpenedAt',
  'publisher',
  'language',
  'description',
  'metadataReady',
  'pageCount',
  'duration',
  'album',
  'part'
]

/**
 * What a book's file says of it, or the reader typed, and the most of it that is kept: it is
 * saved with the library and sent to every window, and a file can say megabytes.
 */
const LONGEST_TEXT: Partial<Record<keyof BookRecord, number>> = { title: 300, author: 300, publisher: 300, language: 300, album: 300, part: 300, description: 2000 }

/** The most of a book's file that is read for its tags: they come first, a large cover with them. */
export const MAX_BOOK_HEAD = 16 * 1024 * 1024

export function formatFromPath(path: string): BookFormat | null {
  return formatOfFile(basename(path))
}

function hashFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha1')
    const stream = createReadStream(path)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/**
 * Write JSON via a temp file + rename. On Windows the rename can fail with
 * EPERM/EBUSY while antivirus or the indexer holds the target, so retry and
 * finally fall back to copying over it. Never throws: returns why it failed, or null.
 */
function writeJsonSafe(path: string, json: string): SaveFailure | null {
  // (a name of its own: another PC sharing the folder can be writing the same file)
  const tmp = `${path}.${process.pid}-${randomUUID().slice(0, 8)}.tmp`
  try {
    writeFileSync(tmp, json, 'utf8')
  } catch (err) {
    console.error('Failed to write', tmp, err)
    return saveFailureOf(errorCode(err))
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      renameSync(tmp, path)
      return null
    } catch {
      sleepSync(40 * (attempt + 1))
    }
  }
  try {
    copyFileSync(tmp, path)
    unlinkSync(tmp)
    return null
  } catch (err) {
    console.error('Failed to save', path, err)
    return saveFailureOf(errorCode(err))
  }
}

/** Moves an unreadable file out of the way as `<name>.corrupt-<time>`; its new path, or null if it can't be moved. */
function setAside(path: string): string | null {
  const kept = `${path}.corrupt-${Date.now()}`
  try {
    renameSync(path, kept)
    return kept
  } catch (err) {
    console.error('Could not set aside', path, err)
    return null
  }
}

export interface LibraryStoreOptions {
  /**
   * Where the daily copies of library.json and data/ are kept (the last seven days).
   * Without one there are none (a library opened only to merge another into it).
   */
  backupDir?: string
  /** how long an unreadable library.json is tried again at start-up before the library opens read-only */
  readRetryMs?: number
  /**
   * Where a synced library keeps the last versions of library.json it read or wrote, on this
   * PC (never in the synced folder, nor in backups): the common ancestors of a merge (C2).
   */
  versionsDir?: string
  /** this PC: in a synced folder it records its reading time in a file of its own (stats/<deviceId>.json) */
  deviceId?: string
  /**
   * Nothing is written to the folder, not even a missing subfolder: a restore could
   * neither finish nor put the library back, and the next start tries again.
   */
  frozen?: boolean
}

/** How long a library.json held by another program is tried again at start-up. */
const READ_RETRY_MS = 5000
/** How often the day's copy of the library is refreshed after a save. */
const SNAPSHOT_EVERY_MS = 2 * 60_000
/** How many days of copies are kept. */
const BACKUP_DAYS = 7
/**
 * How long a change only of reading (how far a book is read, reading time) may wait to be
 * written to library.json: it changes at every page turn. The place in the book is in its
 * data file, written at once.
 */
export const READING_SAVE_MS = 10_000

/**
 * Book ids and file names become paths (books/<fileName>, covers/<id>.jpg,
 * data/<id>.json), and library.json may come from a shared sync folder: only
 * plain ids (UUIDs) and bare file names are accepted, so a crafted record can't
 * reach outside the library.
 */
const SAFE_BOOK_ID = /^[\w-]{1,64}$/

function isSafeFileName(name: string): boolean {
  return name === '' || (!/[\\/:]/.test(name) && name !== '.' && name !== '..')
}

/**
 * Free books could be taken as a "sample" up to 1.8: the whole book, closed at a tenth by a
 * page with a button that opened it for nothing. 1.9 has no samples, so such a book is a
 * book like any other (its file was always complete; its place and notes are kept).
 */
export function withoutSampleMark(book: BookRecord): BookRecord {
  if (!('sample' in book)) return book
  const { sample: _sample, ...rest } = book as BookRecord & { sample?: unknown }
  return rest
}

function isBookRecord(value: unknown): value is BookRecord {
  const b = value as BookRecord
  return (
    !!b &&
    typeof b === 'object' &&
    typeof b.id === 'string' &&
    SAFE_BOOK_ID.test(b.id) &&
    typeof b.fileName === 'string' &&
    isSafeFileName(b.fileName)
  )
}

function isCollection(value: unknown): value is Collection {
  const c = value as Collection
  return !!c && typeof c === 'object' && typeof c.id === 'string' && Array.isArray(c.bookIds)
}

function typographyObject(value: unknown): Typography | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? { ...(value as Typography) } : null
}

/**
 * The six themes of 1.0: the paper and type style each one becomes, and its text
 * layout. Where a theme's layout differs from its new type style, the difference is
 * kept as the reader's own adjustment, so the page looks exactly as before.
 */
const THEMES_1_0: Record<string, { paper: PaperId; typeStyle: TypeStyleId; typography: Required<Typography> }> = {
  standard: { paper: 'white', typeStyle: 'book', typography: TYPE_STYLE_TYPOGRAPHY.book },
  soft: {
    paper: 'mist',
    typeStyle: 'classic',
    typography: { ...TYPE_STYLE_TYPOGRAPHY.book, fontFamily: 'charis', lineSpacing: 1.6 }
  },
  paper: { paper: 'rice', typeStyle: 'classic', typography: TYPE_STYLE_TYPOGRAPHY.classic },
  // (in bold, which Clear no longer is by default)
  strong: { paper: 'contrast', typeStyle: 'clear', typography: { ...TYPE_STYLE_TYPOGRAPHY.clear, bold: true } },
  warm: { paper: 'kraft', typeStyle: 'elegant', typography: TYPE_STYLE_TYPOGRAPHY.elegant },
  airy: {
    paper: 'rice',
    typeStyle: 'classic',
    typography: {
      ...TYPE_STYLE_TYPOGRAPHY.book,
      fontFamily: 'georgia',
      lineSpacing: 1.75,
      characterSpacing: 0.01,
      wordSpacing: 0.05,
      margins: 3,
      multipleColumns: false
    }
  }
}

/** The fields of `wanted` that differ from `base`. */
function typographyDiff(wanted: Required<Typography>, base: Required<Typography>): Typography {
  const diff: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(wanted)) {
    if (value !== (base as Record<string, unknown>)[key]) diff[key] = value
  }
  return diff as Typography
}

/**
 * Reader settings as stored, with the defaults filled in and anything unknown
 * dropped. Settings from 1.0 (one of six themes) become a paper and a type style.
 * Decides from the *stored* values (defaults are merged afterwards).
 */
export function migrateReaderSettings(stored: Partial<ReaderSettings> | undefined): ReaderSettings {
  const r = (stored ?? {}) as Record<string, unknown>
  const out: ReaderSettings = { ...DEFAULT_READER_SETTINGS, ...(stored ?? {}) } as ReaderSettings
  const storedCustomizations = typographyObject(r.customizations) as Record<string, unknown> | null
  const customizations: Partial<Record<TypeStyleId, Typography>> = {}
  const theme = THEMES_1_0[String(r.theme ?? '')]
  if (!('paper' in r) && theme) {
    out.paper = theme.paper
    out.typeStyle = theme.typeStyle
    const typography = { ...theme.typography, ...(typographyObject(storedCustomizations?.[String(r.theme)]) ?? {}) } as Required<Typography>
    const diff = typographyDiff(typography, TYPE_STYLE_TYPOGRAPHY[theme.typeStyle])
    if (Object.keys(diff).length) customizations[theme.typeStyle] = diff
  } else {
    if (!PAPERS.includes(r.paper as PaperId)) out.paper = DEFAULT_READER_SETTINGS.paper
    if (!TYPE_STYLES.includes(r.typeStyle as TypeStyleId)) out.typeStyle = DEFAULT_READER_SETTINGS.typeStyle
    for (const [key, value] of Object.entries(storedCustomizations ?? {})) {
      const typography = typographyObject(value)
      if (TYPE_STYLES.includes(key as TypeStyleId) && typography) customizations[key as TypeStyleId] = typography
    }
  }
  delete (out as unknown as Record<string, unknown>).theme
  // the type style of Chinese books, once chosen (1.9)
  if (!TYPE_STYLES.includes(r.chineseTypeStyle as TypeStyleId)) delete out.chineseTypeStyle
  out.customizations = customizations
  out.background = ['light', 'dark', 'auto'].includes(r.background as PageBackground) ? (r.background as PageBackground) : DEFAULT_READER_SETTINGS.background
  if (!['paged', 'vertical', 'horizontal'].includes(r.scrollMode as string)) out.scrollMode = 'paged'
  if (!(typeof out.fontSize === 'number' && out.fontSize > 0)) out.fontSize = 100
  if (typeof out.cjkSpacing !== 'boolean') out.cjkSpacing = DEFAULT_READER_SETTINGS.cjkSpacing
  return out
}

/** Stored settings over the defaults; a library without a language gets `language` (the system's). */
export function mergeSettings(stored: Partial<AppSettings> | undefined, language: Language = DEFAULT_SETTINGS.language): AppSettings {
  const s = stored ?? {}
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    language: isLanguage(s.language) ? s.language : language,
    reader: migrateReaderSettings(s.reader),
    goals: { ...DEFAULT_SETTINGS.goals, ...(s.goals ?? {}) },
    ...updateSettingsFrom(s, DEFAULT_SETTINGS)
  }
}

/** The update settings in `patch`, or the ones in `current` where `patch` has none that are valid. */
function updateSettingsFrom(
  patch: Partial<AppSettings>,
  current: Pick<AppSettings, 'checkForUpdates' | 'dismissedUpdate' | 'ratingAsked'>
): Pick<AppSettings, 'checkForUpdates' | 'dismissedUpdate' | 'ratingAsked'> {
  return {
    checkForUpdates: typeof patch.checkForUpdates === 'boolean' ? patch.checkForUpdates : current.checkForUpdates,
    dismissedUpdate: typeof patch.dismissedUpdate === 'string' ? patch.dismissedUpdate : current.dismissedUpdate,
    ratingAsked: typeof patch.ratingAsked === 'boolean' ? patch.ratingAsked : current.ratingAsked
  }
}

function emptyStats(): ReadingStats {
  return { days: {}, books: {}, hours: {} }
}

/** Positive numbers from a stored map; anything else is dropped. */
function numberMap(value: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!value || typeof value !== 'object') return out
  for (const [key, n] of Object.entries(value)) if (typeof n === 'number' && Number.isFinite(n) && n > 0) out[key] = n
  return out
}

/** Reading statistics from library.json, keeping only well-formed entries. */
export function parseStats(value: unknown): ReadingStats {
  const stats = emptyStats()
  if (!value || typeof value !== 'object') return stats
  const raw = value as Partial<Record<keyof ReadingStats, unknown>>
  stats.days = numberMap(raw.days)
  if (raw.books && typeof raw.books === 'object') {
    for (const [id, days] of Object.entries(raw.books)) {
      const map = numberMap(days)
      if (Object.keys(map).length) stats.books![id] = map
    }
  }
  if (raw.hours && typeof raw.hours === 'object') {
    for (const [month, hours] of Object.entries(raw.hours)) {
      if (Array.isArray(hours) && hours.length === 24) stats.hours![month] = hours.map((n) => (typeof n === 'number' && n > 0 ? n : 0))
    }
  }
  if (typeof raw.clearedAt === 'number' && Number.isFinite(raw.clearedAt) && raw.clearedAt > 0) stats.clearedAt = raw.clearedAt
  return stats
}

/**
 * Reading time from two PCs' copies of one library: the larger value of each (mergeStats). One
 * cleared later than the other wins: what the other had from before, up to the day of that
 * clear, is not merged back; what it has of the days after is.
 */
export function mergeReadingStats(ours: ReadingStats, theirs: ReadingStats): ReadingStats {
  const [here, there] = [ours.clearedAt ?? 0, theirs.clearedAt ?? 0]
  if (here === there) {
    const merged = structuredClone(theirs)
    mergeStats(merged, ours)
    return merged
  }
  const [kept, other] = here > there ? [ours, theirs] : [theirs, ours]
  const merged = structuredClone(kept)
  mergeStats(merged, statsAfter(other, dayKey(new Date(Math.max(here, there)))))
  return merged
}

/** Reading time of the days after `day` (and of the months after its month, by the hour). */
function statsAfter(stats: ReadingStats, day: string): ReadingStats {
  const after = (record: Record<string, number>): Record<string, number> => Object.fromEntries(Object.entries(record).filter(([d]) => d > day))
  return {
    days: after(stats.days),
    books: Object.fromEntries(Object.entries(stats.books ?? {}).map(([id, days]) => [id, after(days)])),
    hours: Object.fromEntries(Object.entries(stats.hours ?? {}).filter(([month]) => month > day.slice(0, 7)))
  }
}

/** Adds reading time to reading time, day by day, book by book, hour by hour. */
function addStats(into: ReadingStats, from: ReadingStats): void {
  for (const [day, seconds] of Object.entries(from.days)) into.days[day] = (into.days[day] ?? 0) + seconds
  for (const [id, days] of Object.entries(from.books ?? {})) {
    const mine = ((into.books ??= {})[id] ??= {})
    for (const [day, seconds] of Object.entries(days)) mine[day] = (mine[day] ?? 0) + seconds
  }
  for (const [month, hours] of Object.entries(from.hours ?? {})) {
    const mine = ((into.hours ??= {})[month] ??= new Array<number>(24).fill(0))
    hours.forEach((seconds, hour) => (mine[hour] = (mine[hour] ?? 0) + seconds))
  }
}

/**
 * The reading time of a synced library: the library's own (from before each PC kept a file of
 * its own, and what Pagewell 1.10 adds to it) and each PC's file, added up: a second is in one
 * of them only. A clear on any PC counts for all: what a file has of the days up to it, unless
 * that file was cleared since, isn't counted. A removed book's isn't either.
 */
export function totalReadingTime(shared: ReadingStats, pcs: ReadingStats[], removed: Record<string, number> = {}): ReadingStats {
  const clearedAt = Math.max(shared.clearedAt ?? 0, ...pcs.map((pc) => pc.clearedAt ?? 0))
  const day = clearedAt ? dayKey(new Date(clearedAt)) : ''
  const fresh = (stats: ReadingStats): ReadingStats => ((stats.clearedAt ?? 0) >= clearedAt ? stats : statsAfter(stats, day))
  const total = structuredClone(fresh(shared))
  for (const pc of pcs) addStats(total, fresh(pc))
  for (const id of Object.keys(removed)) delete total.books?.[id]
  return clearedAt ? { ...total, clearedAt } : total
}

/**
 * Reading time from either PC is never lost: the larger value wins, per day, per book
 * and day, and per month and hour. `bookId` maps the other side's book ids to ours.
 */
export function mergeStats(into: ReadingStats, from: ReadingStats, bookId: (id: string) => string | undefined = (id) => id): void {
  for (const [day, seconds] of Object.entries(from.days)) into.days[day] = Math.max(into.days[day] ?? 0, seconds)
  for (const [id, days] of Object.entries(from.books ?? {})) {
    const target = bookId(id)
    if (!target) continue
    const mine = ((into.books ??= {})[target] ??= {})
    for (const [day, seconds] of Object.entries(days)) mine[day] = Math.max(mine[day] ?? 0, seconds)
  }
  for (const [month, hours] of Object.entries(from.hours ?? {})) {
    const mine = ((into.hours ??= {})[month] ??= new Array<number>(24).fill(0))
    hours.forEach((seconds, hour) => {
      mine[hour] = Math.max(mine[hour] ?? 0, seconds)
    })
  }
}

/** Local calendar day, YYYY-MM-DD. */
export function dayKey(date = new Date()): string {
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${m}-${d}`
}

/**
 * Persistent library: book files, covers, metadata, collections, settings and
 * per-book reading data (position, highlights, bookmarks).
 *
 * Layout on disk (root = <userData>/library):
 *   library.json          books + collections + settings
 *   books/<id>.<ext>      copies of the imported files
 *   covers/<id>.jpg       cover thumbnails
 *   data/<id>.json        BookData
 */
export class LibraryStore {
  readonly root: string
  private state: LibraryFile
  private bookData = new Map<string, BookData>()
  private saveTimer: NodeJS.Timeout | null = null
  /** a write of library.json for reading alone (READING_SAVE_MS) */
  private readingTimer: NodeJS.Timeout | null = null
  private dataTimers = new Map<string, NodeJS.Timeout>()

  /** the interface language for a library that has none yet: the system's */
  private readonly defaultLanguage: Language
  private readonly backupDir: string | null
  private readonly readRetryMs: number

  /**
   * library.json couldn't be read (or a damaged one couldn't be moved aside) at start-up:
   * it is never written this session, so nothing it holds is lost.
   */
  private readOnly = false
  private health: LibraryHealth = {}
  /** books whose data file couldn't be read: their data is never written this session */
  private bookDataIssues = new Map<string, BookDataIssue>()
  /** called when the health of the library's files changes (a save fails or works again) */
  onHealthChange: (() => void) | null = null

  constructor(root: string, defaultLanguage: Language = DEFAULT_SETTINGS.language, options: LibraryStoreOptions = {}) {
    this.root = root
    this.defaultLanguage = defaultLanguage
    this.backupDir = options.backupDir ?? null
    this.readRetryMs = options.readRetryMs ?? READ_RETRY_MS
    this.versionsDir = options.versionsDir ?? null
    this.loadCounts()
    this.deviceId = options.deviceId && /^[\w-]{1,64}$/.test(options.deviceId) ? options.deviceId : null
    if (options.frozen) {
      this.closing = this.closed = this.readOnly = true
      this.readRetryMs = 0
    } else {
      for (const dir of [root, this.booksDir, this.coversDir, this.dataDir]) {
        if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      }
      this.removeStaleTemps()
    }
    this.state = this.load()
    if (this.readOnly && !options.frozen) this.health.readOnly = true
    // what another PC removed stays removed, even if a library.json written without it says otherwise
    this.tombstones = this.readTombstones() ?? emptyTombstones()
    this.state = withoutRemoved(this.state, this.tombstones)
  }

  /**
   * Removes this app's temp files that a save cut short (a crash, a power cut) left over an
   * hour ago: each holds a copy of the library, and in a synced folder it would go to every PC.
   */
  private removeStaleTemps(): void {
    const ownTemp = /\.json(\.\d+-[0-9a-f]{8})?\.tmp$/
    const before = Date.now() - 60 * 60 * 1000
    for (const dir of [this.root, this.dataDir]) {
      let names: string[] = []
      try {
        names = readdirSync(dir)
      } catch {
        continue
      }
      for (const name of names) {
        if (!ownTemp.test(name)) continue
        try {
          if (statSync(join(dir, name)).mtimeMs < before) rmSync(join(dir, name), { force: true })
        } catch {
          // (held: the next start tries again)
        }
      }
    }
  }

  /** What went wrong with the library's files, if anything. */
  getHealth(): LibraryHealth {
    return { ...this.health }
  }

  /** What went wrong reading a book's highlights and notes, if anything. */
  bookDataIssue(id: string): BookDataIssue | null {
    if (!this.getBook(id)) return null
    this.getBookData(id)
    return this.bookDataIssues.get(id) ?? null
  }

  /** the files whose last save failed, and why: a save that works clears only its own file */
  private saveFailures = new Map<string, SaveFailure>()

  private setSaveFailure(path: string, failure: SaveFailure | null): void {
    this.saveFailures.delete(path)
    // the latest failure is the one shown
    if (failure) this.saveFailures.set(path, failure)
    const shown = [...this.saveFailures.values()].pop() ?? null
    if ((this.health.saveFailure ?? null) === shown) return
    if (shown) this.health.saveFailure = shown
    else delete this.health.saveFailure
    this.onHealthChange?.()
  }

  get booksDir(): string {
    return join(this.root, 'books')
  }
  get coversDir(): string {
    return join(this.root, 'covers')
  }
  get dataDir(): string {
    return join(this.root, 'data')
  }
  private get libraryFile(): string {
    return join(this.root, 'library.json')
  }

  /** A library from the text of a library.json, or null when it isn't one (not JSON, or the wrong shape). */
  private libraryFromText(text: string): LibraryFile | null {
    const parsed = parseJson(text) as Partial<LibraryFile> | undefined
    if (!isLibraryShape(parsed)) return null
    return {
      version: 1,
      // Records are kept even if their file is missing so nothing is lost
      // silently; opening such a book shows an error and it can be removed.
      // (store-only entries from an earlier version have no file of their own: dropped)
      books: parsed!.books!
        .filter(isBookRecord)
        .filter((b) => !(b as { storeOnly?: boolean }).storeOnly)
        // (free-book samples are gone: a sample from 1.8 is a whole book now)
        .map(withoutSampleMark),
      collections: (Array.isArray(parsed!.collections) ? parsed!.collections : []).filter(isCollection),
      settings: mergeSettings(parsed!.settings, this.defaultLanguage),
      stats: parseStats(parsed!.stats),
      ...(typeof parsed!.restoredAt === 'number' && Number.isFinite(parsed!.restoredAt) && parsed!.restoredAt > 0 ? { restoredAt: parsed!.restoredAt } : {}),
      ...(parseLineage(parsed!.sync) ? { sync: parseLineage(parsed!.sync) } : {})
    }
  }

  private parseLibrary(path: string): LibraryFile | null {
    const read = readTextFile(path)
    return read.kind === 'ok' ? this.libraryFromText(read.text) : null
  }

  private emptyLibrary(): LibraryFile {
    return { version: 1, books: [], collections: [], settings: mergeSettings(undefined, this.defaultLanguage), stats: emptyStats() }
  }

  /**
   * Reads library.json, telling apart "not there", "can't be read" and "damaged". A file
   * held by another program is tried again for a few seconds, then the library opens
   * read-only from its last good copy; a damaged one is moved aside and the last good copy
   * is used. Nothing that couldn't be read is ever written over.
   */
  private load(): LibraryFile {
    const file = this.libraryFile
    let read = readTextFile(file)
    // a sync client, a backup tool or antivirus can hold the file for a moment
    const until = Date.now() + this.readRetryMs
    while (read.kind === 'unreadable' && Date.now() < until) {
      sleepSync(250)
      read = readTextFile(file)
    }
    if (read.kind === 'ok') {
      const main = this.libraryFromText(read.text)
      if (main) {
        // the last good copy, for the day this one is damaged
        this.refreshCopy(`${file}.bak`, read.text, libraryBookCount)
        this.libraryOnDisk = read.text
        // (written by 1.10 since this PC last had the library open?)
        this.noteOlderPagewell(main)
        this.libraryOnDiskId = main.sync?.id
        this.libraryOnDiskAt = main.sync?.at
        this.lineage = lineageIds(main)
        if (main.sync) this.rememberVersion(main.sync.id, read.text, main.sync.at)
        return main
      }
      console.error('library.json is damaged:', file)
      this.health.problem = 'damaged'
      const kept = setAside(file)
      if (kept) this.health.keptAs = basename(kept)
      // a damaged file that can't be moved aside is never written over either
      else this.readOnly = true
    } else if (read.kind === 'unreadable') {
      console.error('library.json cannot be read:', file, read.code)
      this.health.problem = 'unreadable'
      this.readOnly = true
    }
    const recovered = this.lastGoodLibrary()
    if (recovered) {
      const { books, collections } = recovered.file
      // a missing file whose copies hold nothing is a new library
      if (this.health.problem || books.length || collections.length) {
        this.health.problem ??= 'missing'
        this.health.recovered = { savedAt: recovered.savedAt, books: books.length }
        console.warn('Recovered the library from', recovered.path)
      }
      return recovered.file
    }
    return this.emptyLibrary()
  }

  /** The newest good copy of library.json; one holding books is preferred to an empty one. */
  private lastGoodLibrary(): { file: LibraryFile; savedAt: number; path: string } | null {
    let empty: { file: LibraryFile; savedAt: number; path: string } | null = null
    for (const { path, savedAt } of this.copiesOf('library.json')) {
      const file = this.parseLibrary(path)
      if (!file) continue
      if (file.books.length) return { file, savedAt, path }
      empty ??= { file, savedAt, path }
    }
    return empty
  }

  /** The copies kept of a file of the library (`library.json`, `data/<id>.json`), newest first. */
  private copiesOf(rel: string): { path: string; savedAt: number }[] {
    const paths = [`${join(this.root, rel)}.bak`]
    if (this.backupDir) {
      for (const day of this.backupDays()) paths.push(join(this.backupDir, day, rel))
    }
    const copies: { path: string; savedAt: number }[] = []
    for (const path of paths) {
      try {
        copies.push({ path, savedAt: statSync(path).mtimeMs })
      } catch {
        // no copy there
      }
    }
    return copies.sort((a, b) => b.savedAt - a.savedAt)
  }

  private backupDays(): string[] {
    if (!this.backupDir) return []
    try {
      return readdirSync(this.backupDir).filter((name) => BACKUP_DAY.test(name))
    } catch {
      return []
    }
  }

  /**
   * Writes `text` as a backup copy at `path`, unless the copy there is the same, or holds
   * something while `text` holds nothing (what a bad read leaves behind).
   */
  private refreshCopy(path: string, text: string, count: (text: string) => number): void {
    const old = readTextFile(path)
    if (old.kind === 'ok' && (old.text === text || !mayReplaceBackup(count(text), count(old.text)))) return
    writeJsonSafe(path, text)
  }

  private snapshotAt = 0

  /**
   * Refreshes today's copy of library.json and of the changed data files, and keeps the
   * last seven days. Run after saves (at most every two minutes) and when the app quits.
   */
  snapshot(): void {
    if (!this.backupDir || this.readOnly || this.closed) return
    this.snapshotAt = Date.now()
    const dir = join(this.backupDir, dayKey())
    try {
      mkdirSync(join(dir, 'data'), { recursive: true })
      const library = readTextFile(this.libraryFile)
      if (library.kind === 'ok' && this.libraryFromText(library.text)) {
        this.refreshCopy(join(dir, 'library.json'), library.text, libraryBookCount)
      }
      for (const name of readdirSync(this.dataDir)) {
        if (!/^[\w-]+\.json$/.test(name)) continue
        const from = join(this.dataDir, name)
        const to = join(dir, 'data', name)
        try {
          if (statSync(from).mtimeMs <= statSync(to).mtimeMs) continue
        } catch {
          // no copy yet today
        }
        const data = readTextFile(from)
        if (data.kind === 'ok' && isBookDataShape(parseJson(data.text))) this.refreshCopy(to, data.text, bookDataItemCount)
      }
      for (const old of backupsToPrune(this.backupDays(), BACKUP_DAYS)) {
        rmSync(join(this.backupDir, old), { recursive: true, force: true })
      }
    } catch (err) {
      console.warn('Could not back up the library', err)
    }
  }

  /** Schedule a debounced write of library.json */
  private scheduleSave(): void {
    if (this.closed) return
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.flushLibraryLater(), 250)
  }

  /** Schedules a write of library.json for a change only of reading: within READING_SAVE_MS, not each time. */
  private scheduleReadingSave(): void {
    // (a write already waiting takes it along)
    if (this.closed || this.saveTimer || this.readingTimer) return
    this.readingTimer = setTimeout(() => this.flushLibraryLater(), READING_SAVE_MS)
  }

  /** Writes library.json now if a change waits for it (a reader window closed: its place, its size). */
  flushReading(): void {
    if (this.readingTimer || this.saveTimer) this.flushLibrary()
  }

  /** library.json being read for a save on a timer */
  private libraryRead: Promise<void> | null = null
  /** saves on a timer waiting for their file to be read */
  private savesWaiting = new Set<Promise<void>>()

  /** Done when the saves made on a timer that wait for their file to be read are made (tests). */
  async savesDone(): Promise<void> {
    while (this.savesWaiting.size) await Promise.all([...this.savesWaiting])
  }

  private waitFor(save: Promise<void>): Promise<void> {
    this.savesWaiting.add(save)
    void save.finally(() => this.savesWaiting.delete(save))
    return save
  }

  /**
   * A save on a timer. In a synced folder library.json is read first away from this thread
   * (a cloud file may have to come down), then the save is made if it is still due.
   */
  private flushLibraryLater(): void {
    if (!this.onExternalChange) return this.flushLibrary()
    if (this.libraryRead) return
    this.libraryRead = this.waitFor(
      readLater(this.libraryFile).then((json) => {
        this.libraryRead = null
        if (this.saveTimer || this.readingTimer) this.flushLibrary(json)
      })
    )
  }

  /** Writes library.json; in a synced folder, `json` is the file as it was just read (null: none), else it is read now. */
  flushLibrary(json?: string | null): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    if (this.readingTimer) {
      clearTimeout(this.readingTimer)
      this.readingTimer = null
    }
    // the file on disk couldn't be read: it may hold more than this session knows
    if (this.readOnly || this.closed) return
    if (!this.onExternalChange) {
      if (this.writeJson(this.libraryFile, this.state)) {
        this.libraryOnDisk = this.written.get(this.libraryFile)!
        this.libraryOnDiskId = this.libraryOnDiskAt = undefined
      }
      return
    }
    // a synced folder: another PC's removals and library.json are merged in, not written over
    this.flushTombstones()
    this.flushOwnStats()
    this.takeInOtherPC(json === undefined ? readNow(this.libraryFile) : json)
    const id = randomUUID()
    const at = Date.now()
    this.state.sync = nextLineage(id, at, this.lineage)
    if (this.writeJson(this.libraryFile, this.state)) {
      const text = this.written.get(this.libraryFile)!
      this.libraryOnDisk = text
      this.libraryOnDiskId = id
      this.libraryOnDiskAt = at
      this.lineage = [id, ...this.lineage].slice(0, 64)
      this.rememberVersion(id, text, at)
    }
  }

  /** In a synced folder, right before library.json is written: what another PC wrote to it since this PC last read or wrote it, merged in. */
  private takeInOtherPC(json: string | null): void {
    if (json === null) return
    if (json === this.libraryOnDisk || json === this.written.get(this.libraryFile)) return
    const theirs = this.libraryFromText(json)
    if (!theirs) return
    this.mergeIn(json, theirs)
    this.onExternalChange?.({ library: true })
  }

  /**
   * Another PC's library.json merged into the state here (mergeLibraries), from the latest
   * version both come from that this PC still has. Reading time keeps the larger value.
   */
  private mergeIn(json: string, theirs: LibraryFile): void {
    this.tombstones = mergeTombstones(this.tombstones, this.readTombstones() ?? emptyTombstones())
    const ours = this.state
    this.noteOlderPagewell(theirs)
    // (a copy from a later restore is taken whole: there is nothing to merge it from)
    const restored = (theirs.restoredAt ?? 0) > (ours.restoredAt ?? 0)
    const merged = mergeLibraries(restored ? theirs : this.baseFor(theirs), ours, theirs, this.tombstones, this.syncCounts)
    this.syncCounts.merges++
    // reading time from either PC is never lost, unless it was cleared since; a removed book's goes with it
    merged.stats = mergeReadingStats(ours.stats, theirs.stats)
    for (const id of Object.keys(this.tombstones.books)) delete merged.stats.books?.[id]
    for (const id of Object.keys(this.tombstones.books)) this.bookData.delete(id)
    this.state = merged
    this.followClear()
    this.lineage = [...new Set([...lineageIds(theirs), ...this.lineage])].slice(0, 64)
    this.saveCounts()
    if (theirs.sync) this.rememberVersion(theirs.sync.id, json, theirs.sync.at)
  }

  /**
   * The common ancestor of this library and another PC's copy: the latest version this one
   * has that the copy was made from. Else (a copy 1.10 wrote, which has no lineage; or one
   * from versions this PC never had or no longer keeps) the file as this PC last read or wrote it.
   */
  private baseFor(theirs: LibraryFile): LibraryFile {
    // (after merges, a lineage isn't in the order its writes were made: the newest this PC has is taken)
    const kept = this.keptVersionTimes()
    const known = lineageIds(theirs)
      .map((id) => ({ id, at: id === this.libraryOnDiskId ? (this.libraryOnDiskAt ?? 0) : kept.get(id) }))
      .filter((v): v is { id: string; at: number } => v.at !== undefined)
      .sort((x, y) => y.at - x.at)
    for (const { id } of known) {
      const text = id === this.libraryOnDiskId ? this.libraryOnDisk : this.versionText(id)
      const file = text ? this.libraryFromText(text) : null
      if (file) return file
    }
    if (theirs.sync) this.syncCounts.noAncestor++
    return (this.libraryOnDisk && this.libraryFromText(this.libraryOnDisk)) || this.emptyLibrary()
  }

  // ---- versions of library.json kept for merging (C2) ------------------------------------

  /** library.json as this PC last read or wrote it: what the state here was in step with. */
  private libraryOnDisk: string | null = null
  /** its write id and time, if it has them */
  private libraryOnDiskId: string | undefined
  private libraryOnDiskAt: number | undefined
  /** the writes of library.json the state here comes from, latest first */
  private lineage: string[] = []
  private readonly versionsDir: string | null
  /** versions of library.json read or written here, by write id, the oldest first: packed, or as text until they are */
  private versions = new Map<string, Buffer | string>()
  /** when each was written (its PC's clock) */
  private versionTimes = new Map<string, number>()
  private versionsWork: Promise<void> = Promise.resolve()
  /**
   * What merging met in this library, counted on this PC (C2; shown nowhere yet): merges that
   * took another PC's library.json in, fields both changed, merges with no common version known,
   * conflicted copies merged, and files a PC with Pagewell 1.10 wrote. Kept beside the versions.
   */
  readonly syncCounts = { merges: 0, conflicts: 0, noAncestor: 0, conflictCopies: 0, olderPagewell: 0, olderPagewellShown: false }

  private get countsFile(): string | null {
    return this.versionsDir ? join(this.versionsDir, 'counts.json') : null
  }

  private loadCounts(): void {
    const file = this.countsFile
    const read = file ? readTextFile(file) : null
    const value = read?.kind === 'ok' ? (parseJson(read.text) as Record<string, unknown> | undefined) : undefined
    if (!value || typeof value !== 'object') return
    for (const key of Object.keys(this.syncCounts) as (keyof typeof this.syncCounts)[]) {
      const kept = value[key]
      if (typeof kept === typeof this.syncCounts[key]) (this.syncCounts as Record<string, unknown>)[key] = kept
    }
  }

  private saveCounts(): void {
    const file = this.countsFile
    if (!file) return
    try {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify(this.syncCounts))
    } catch (err) {
      console.warn('Could not keep the sync counts', err)
    }
  }

  /**
   * library.json with no lineage after this PC has seen one in this folder (this session, or in
   * the versions it keeps of it): a PC with Pagewell 1.10 wrote it. Told once (LibraryHealth).
   */
  private noteOlderPagewell(theirs: LibraryFile): void {
    if (theirs.sync || (!this.lineage.length && !this.versions.size && !this.versionFiles().size)) return
    this.syncCounts.olderPagewell++
    if (!this.syncCounts.olderPagewellShown) {
      this.syncCounts.olderPagewellShown = true
      this.health.olderPagewell = true
      this.onHealthChange?.()
    }
    this.saveCounts()
  }

  /**
   * Keeps a version of library.json for later merges, packed (gzip) away from this thread,
   * within MAX_VERSIONS and MAX_VERSIONS_BYTES: in memory, and in versionsDir for the next start.
   */
  private rememberVersion(id: string, text: string, at = 0): void {
    if (this.versions.has(id)) return
    this.versions.set(id, text)
    this.versionTimes.set(id, at)
    this.versionsWork = this.versionsWork.then(
      () =>
        new Promise<void>((done) => {
          gzip(text, { level: 1 }, (err, packed) => {
            if (err) done()
            else void this.keepVersion(id, packed, at).finally(done)
          })
        })
    )
  }

  /** (its disk work away from this thread) */
  private async keepVersion(id: string, packed: Buffer, at: number): Promise<void> {
    this.versions.set(id, packed)
    // (a version not packed yet counts by its length)
    for (const old of versionsToForget([...this.versions].map(([key, value]) => ({ key, bytes: value.length })))) {
      this.versions.delete(old)
      this.versionTimes.delete(old)
    }
    const dir = this.versionsDir
    if (!dir) return
    try {
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, `${at}-${id}.json.gz`), packed)
      const kept = await Promise.all(
        (await readdir(dir))
          .filter((name) => name.endsWith('.json.gz'))
          .map(async (name) => {
            const info = await stat(join(dir, name))
            return { key: name, bytes: info.size, at: info.mtimeMs }
          })
      )
      kept.sort((a, b) => a.at - b.at)
      for (const old of versionsToForget(kept)) await rm(join(dir, old), { force: true })
    } catch (err) {
      console.warn('Could not keep a version of the library', err)
    }
  }

  /** Done when the versions being kept are (tests; closing). */
  versionsKept(): Promise<void> {
    return this.versionsWork
  }

  private versionText(id: string): string | undefined {
    try {
      const name = this.versions.has(id) ? undefined : this.versionFiles().get(id)?.name
      const kept = this.versions.get(id) ?? (name && this.versionsDir ? readFileSync(join(this.versionsDir, name)) : undefined)
      return typeof kept === 'string' ? kept : kept ? gunzipSync(kept).toString('utf8') : undefined
    } catch {
      return undefined
    }
  }

  /** The versions kept on this PC's disk, by write id: their files, named `<time>-<id>.json.gz`. */
  private versionFiles(): Map<string, { name: string; at: number }> {
    const files = new Map<string, { name: string; at: number }>()
    if (!this.versionsDir) return files
    let names: string[] = []
    try {
      names = readdirSync(this.versionsDir)
    } catch {
      return files
    }
    for (const name of names) {
      const m = /^(\d+)-([\w-]+)\.json\.gz$/.exec(name)
      if (m) files.set(m[2], { name, at: Number(m[1]) })
    }
    return files
  }

  /** When each version kept (in memory or on disk) was written. */
  private keptVersionTimes(): Map<string, number> {
    const times = new Map([...this.versionFiles()].map(([id, file]) => [id, file.at]))
    for (const [id, at] of this.versionTimes) times.set(id, at)
    return times
  }

  // ---- copies a cloud client kept of files two PCs changed at once (C2) -------------------

  /**
   * Merges the copies a cloud client kept beside library.json, tombstones.json and the books'
   * data files when two PCs changed one at once (conflictCopyOf), then, once what they hold
   * is written, moves them to this PC's backups: never deletes them. Returns how many merged.
   */
  mergeConflictCopies(): number {
    if (!this.onExternalChange || this.readOnly || this.closed) return 0
    const list = (dir: string): string[] => {
      try {
        return readdirSync(dir)
      } catch {
        return []
      }
    }
    const read = (path: string): unknown => {
      const text = readTextFile(path)
      return text.kind === 'ok' ? parseJson(text.text) : undefined
    }
    const merged: string[] = []
    const copies = list(this.root).map((name) => ({ name, copy: conflictCopyOf(name) }))
    for (const { name, copy } of copies) {
      if (copy?.file !== 'tombstones') continue
      const value = read(join(this.root, name))
      if (!value || typeof value !== 'object') continue
      this.tombstones = mergeTombstones(this.tombstones, parseTombstones(value))
      this.state = withoutRemoved(this.state, this.tombstones)
      merged.push(join(this.root, name))
    }
    for (const { name, copy } of copies) {
      if (copy?.file !== 'library') continue
      const text = readTextFile(join(this.root, name))
      const file = text.kind === 'ok' ? this.libraryFromText(text.text) : null
      if (!file || text.kind !== 'ok') continue
      this.mergeIn(text.text, file)
      merged.push(join(this.root, name))
    }
    for (const name of list(this.dataDir)) {
      const copy = conflictCopyOf(name)
      if (copy?.file !== 'data') continue
      const path = join(this.dataDir, name)
      // (a removed book's is only kept, in the backups; one whose book hasn't come yet waits)
      if (!this.getBook(copy.id)) {
        if (this.tombstones.books[copy.id] !== undefined) merged.push(path)
        continue
      }
      const value = read(path)
      if (!isBookDataShape(value) || this.bookDataIssues.has(copy.id)) continue
      this.bookData.set(copy.id, mergeBookData(this.getBookData(copy.id), bookDataFrom(value), 'ours'))
      this.flushBookData(copy.id)
      this.onExternalChange?.({ library: false, bookId: copy.id })
      merged.push(path)
    }
    if (!merged.length) return 0
    this.flushLibrary()
    this.onExternalChange?.({ library: true })
    if (!this.health.saveFailure) for (const path of merged) this.keepInBackups(path)
    this.syncCounts.conflictCopies += merged.length
    this.saveCounts()
    return merged.length
  }

  /** Moves a file out of the synced folder to this PC's backups (conflicts/): it is copied, and only then taken away. */
  private keepInBackups(path: string): void {
    if (!this.backupDir) return
    const dir = join(this.backupDir, 'conflicts')
    const to = join(dir, `${Date.now()}-${basename(path)}`)
    try {
      mkdirSync(dir, { recursive: true })
      copyFileSync(path, to)
      if (statSync(to).size === statSync(path).size) rmSync(path)
    } catch (err) {
      console.warn('Could not move a conflicted copy to the backups', err)
    }
  }

  // ---- reading time, each PC's in a file of its own (C2) ----------------------------------

  private readonly deviceId: string | null
  /** the reading time this PC recorded since it keeps a file of its own; the other PCs' files */
  private ownStats: ReadingStats = emptyStats()
  private ownStatsChanged = false
  private otherStats = new Map<string, ReadingStats>()

  /** In a synced folder, this PC's reading time goes to stats/<deviceId>.json, written by this PC only. */
  private get statsPerPC(): boolean {
    return !!this.onExternalChange && !!this.deviceId
  }

  private get statsDir(): string {
    return join(this.root, 'stats')
  }

  /** The PCs' reading-time files: this PC's own as it last wrote it, and the others'. */
  private readStatsFiles(): void {
    if (!this.statsPerPC) return
    let names: string[] = []
    try {
      names = readdirSync(this.statsDir)
    } catch {
      return
    }
    for (const name of names) this.takeStatsFile(name, readNow(join(this.statsDir, name)))
    this.followClear()
  }

  /** Takes in a PC's reading-time file; false when it isn't one (or is this PC's own, written here). */
  private takeStatsFile(name: string, text: string | null): boolean {
    const id = /^([\w-]{1,64})\.json$/.exec(name)?.[1]
    const value = text === null ? undefined : parseJson(text)
    if (!id || !value || typeof value !== 'object') return false
    if (id !== this.deviceId) this.otherStats.set(id, parseStats(value))
    else if (!this.ownStatsChanged) this.ownStats = parseStats(value)
    else return false
    return true
  }

  /** A clear made on another PC clears what this PC's own file has of the days up to it too. */
  private followClear(): void {
    const clearedAt = Math.max(this.state.stats.clearedAt ?? 0, ...[...this.otherStats.values()].map((pc) => pc.clearedAt ?? 0))
    if (clearedAt <= (this.ownStats.clearedAt ?? 0)) return
    this.ownStats = { ...statsAfter(this.ownStats, dayKey(new Date(clearedAt))), clearedAt }
    this.ownStatsChanged = true
  }

  /** Writes this PC's reading-time file, if anything was read since. */
  private flushOwnStats(): void {
    if (!this.statsPerPC || !this.ownStatsChanged) return
    try {
      mkdirSync(this.statsDir, { recursive: true })
    } catch {
      return
    }
    if (this.writeJson(join(this.statsDir, `${this.deviceId}.json`), this.ownStats)) this.ownStatsChanged = false
  }

  /** The reading time shown: in a synced folder, the library's own and every PC's added up (totalReadingTime). */
  private readingTime(): ReadingStats {
    if (!this.statsPerPC) return this.state.stats
    return totalReadingTime(this.state.stats, [this.ownStats, ...this.otherStats.values()], this.tombstones.books)
  }

  // ---- books and collections removed (tombstones.json, C2) --------------------------------

  /** the books and collections removed, as this PC knows them */
  private tombstones: Tombstones = emptyTombstones()

  private get tombstonesFile(): string {
    return join(this.root, 'tombstones.json')
  }

  /**
   * tombstones.json as it is: null when it can't be read now (held, half written or half
   * synced): it is then neither taken as empty nor written over.
   */
  private readTombstones(): Tombstones | null {
    const read = readTextFile(this.tombstonesFile)
    if (read.kind === 'missing') return emptyTombstones()
    const value = read.kind === 'ok' ? parseJson(read.text) : undefined
    return value && typeof value === 'object' && !Array.isArray(value) ? parseTombstones(value) : null
  }

  /** Writes the removals made here that tombstones.json hasn't got, with another PC's taken in. */
  private flushTombstones(): void {
    const onDisk = this.readTombstones()
    if (!onDisk) return
    this.tombstones = mergeTombstones(this.tombstones, onDisk)
    if (canonicalJson(this.tombstones) !== canonicalJson(onDisk)) this.writeJson(this.tombstonesFile, this.tombstones)
  }

  /** Takes in tombstones.json changed by another PC: what it removed goes here too; false when nothing did. */
  reloadTombstones(): boolean {
    const merged = mergeTombstones(this.tombstones, this.readTombstones() ?? emptyTombstones())
    if (canonicalJson(merged) === canonicalJson(this.tombstones)) return false
    this.tombstones = merged
    const before = this.state
    this.state = withoutRemoved(before, merged)
    return this.state.books.length !== before.books.length || this.state.collections.length !== before.collections.length
  }

  /** When a book or collection removed now is removed: after the last restore, whatever this clock says. */
  private removedAt(): number {
    return Math.max(Date.now(), (this.state.restoredAt ?? 0) + 1, (this.tombstones.restoredAt ?? 0) + 1)
  }

  /** Tries the saves again (after the reader freed space, say); true when everything was saved. */
  retrySave(): boolean {
    this.flushAll()
    // a book's data that failed to save and hasn't changed since is written again too
    for (const path of [...this.saveFailures.keys()]) {
      if (path === this.libraryFile) continue
      const id = basename(path, '.json')
      const data = this.bookData.get(id)
      if (data && this.getBook(id) && !this.bookDataIssues.has(id)) this.writeJson(path, data)
      else this.setSaveFailure(path, null)
    }
    return !this.health.saveFailure
  }

  /** JSON this process last wrote to each file, so the sync watcher can skip its own writes. */
  private written = new Map<string, string>()
  /**
   * Set for a library in a synced folder (watchExternalChanges), and kept when the watching
   * stops (the saves at quitting merge too): told of another PC's changes merged in.
   */
  private onExternalChange: ((change: { library: boolean; bookId?: string }) => void) | null = null
  private watcher: FSWatcher | null = null
  private watchTimers = new Map<string, NodeJS.Timeout>()

  private writeJson(path: string, data: unknown): boolean {
    if (this.closed) return false
    const json = JSON.stringify(data)
    this.written.set(path, json)
    const failure = writeJsonSafe(path, json)
    this.setSaveFailure(path, failure)
    if (!failure && Date.now() - this.snapshotAt > SNAPSHOT_EVERY_MS) this.snapshot()
    return !failure
  }

  /**
   * Live sync for a library kept in a cloud folder (OneDrive, Dropbox…): when
   * another PC changes library.json or a book's data file, reload it.
   * Pending local edits win (they are written right after and reach the other PC).
   */
  watchExternalChanges(onChange: (change: { library: boolean; bookId?: string }) => void): void {
    const first = !this.onExternalChange
    this.onExternalChange = onChange
    if (first) this.readStatsFiles()
    if (this.watcher) return
    try {
      this.watcher = watch(this.root, { recursive: true }, (_event, name) => {
        if (!name) return
        const rel = String(name).replace(/\\/g, '/')
        // a copy a cloud client kept of a file two PCs changed at once: merged a moment later
        const inFolder = rel.startsWith('data/') ? rel.slice('data/'.length) : rel
        if (!inFolder.includes('/') && conflictCopyOf(inFolder)) {
          const prev = this.watchTimers.get('conflicts')
          if (prev) clearTimeout(prev)
          this.watchTimers.set(
            'conflicts',
            setTimeout(() => {
              this.watchTimers.delete('conflicts')
              this.mergeConflictCopies()
            }, 1000)
          )
          return
        }
        const statsFile = /^stats\/([\w-]+\.json)$/.exec(rel)
        if (statsFile) {
          void readLater(join(this.statsDir, statsFile[1])).then((json) => {
            if (this.written.get(join(this.statsDir, statsFile[1])) === json || !this.takeStatsFile(statsFile[1], json)) return
            this.followClear()
            onChange({ library: true })
          })
          return
        }
        const bookData = /^data\/([\w-]+)\.json$/.exec(rel)
        if (rel !== 'library.json' && rel !== 'tombstones.json' && !bookData) return
        const prev = this.watchTimers.get(rel)
        if (prev) clearTimeout(prev)
        this.watchTimers.set(
          rel,
          setTimeout(() => {
            this.watchTimers.delete(rel)
            // (read away from this thread: a cloud file may have to come down)
            if (bookData) {
              const id = bookData[1]
              void readLater(join(this.dataDir, `${id}.json`)).then((json) => {
                if (this.reloadBookData(id, json)) onChange({ library: false, bookId: id })
              })
            } else if (rel === 'tombstones.json') {
              if (this.reloadTombstones()) onChange({ library: true })
            } else {
              void readLater(this.libraryFile).then((json) => {
                if (this.reloadLibrary(json)) onChange({ library: true })
              })
            }
          }, 300)
        )
      })
    } catch (err) {
      console.error('Cannot watch library folder', err)
    }
  }

  stopWatching(): void {
    this.watcher?.close()
    this.watcher = null
    for (const timer of this.watchTimers.values()) clearTimeout(timer)
    this.watchTimers.clear()
  }

  /** Re-reads library.json after an external change; false when nothing changed. */
  reloadLibrary(read?: string | null): boolean {
    if (this.saveTimer) return false
    const json = read === undefined ? readNow(this.libraryFile) : read
    if (json === null || json === this.written.get(this.libraryFile)) return false
    const next = this.libraryFromText(json)
    if (!next) return false
    if (this.readOnly && this.health.problem === 'unreadable') {
      // the file that couldn't be read at start-up has been read now: it is the library
      mergeStats(next.stats, this.state.stats)
      this.state = withoutRemoved(next, this.tombstones)
    } else {
      this.mergeIn(json, next)
      // what the file lacks (a book, a change made here, a later place) is written to it
      if (!sameLibrary(this.state, next)) this.scheduleSave()
    }
    this.written.set(this.libraryFile, json)
    this.libraryOnDisk = json
    this.libraryOnDiskId = next.sync?.id
    this.libraryOnDiskAt = next.sync?.at
    if (this.readOnly && this.health.problem === 'unreadable') {
      // the file that couldn't be read at start-up has been read now: saving is safe again
      this.readOnly = false
      this.health = this.health.saveFailure ? { saveFailure: this.health.saveFailure } : {}
      this.onHealthChange?.()
    }
    return true
  }

  /**
   * Takes in a book's data file changed by another PC; false when nothing changed. Its
   * highlights and bookmarks are merged with the ones here, note by note: one this PC has
   * that the other PC's file hasn't is kept, and written, not lost.
   */
  reloadBookData(id: string, read?: string | null): boolean {
    if (!this.getBook(id)) return false
    // (a change here waits to be written: the file is merged in right before, and read again after)
    if (this.dataTimers.has(id)) {
      this.dataReloadsWaiting.add(id)
      return false
    }
    const file = join(this.dataDir, `${id}.json`)
    const json = read === undefined ? readNow(file) : read
    if (json === null || json === this.written.get(file)) return false
    this.written.set(file, json)
    const cached = this.bookData.get(id)
    const value = parseJson(json)
    if (!isBookDataShape(value)) {
      this.bookData.delete(id)
      return true
    }
    if (!cached) {
      // not loaded here: merged with the notes this PC last had of it, if the file lacks any
      const theirs = bookDataFrom(value)
      const merged = this.withKnownNotes(id, theirs)
      if (merged === theirs) this.bookData.delete(id)
      else {
        this.bookData.set(id, merged)
        this.scheduleBookData(id)
      }
      return true
    }
    const theirs = bookDataFrom(value)
    const merged = mergeBookData(cached, theirs, 'theirs')
    this.bookData.set(id, merged)
    // what the file lacks (a note, a later place, a restore it was written before) is written to it
    if (!sameBookData(merged, theirs)) this.scheduleBookData(id)
    return true
  }

  /** Books whose data file another PC changed while a change here waited to be written. */
  private dataReloadsWaiting = new Set<string>()

  /**
   * In a synced folder, right before a book's data is written: what another PC wrote to the
   * file since this PC last read or wrote it is merged in (mergeBookData), not written over.
   */
  private takeInOtherPCData(id: string, ours: BookData, json: string | null): BookData {
    const file = join(this.dataDir, `${id}.json`)
    if (json === null || json === this.written.get(file)) return ours
    const value = parseJson(json)
    if (!isBookDataShape(value)) return ours
    const merged = mergeBookData(ours, bookDataFrom(value), 'ours')
    this.bookData.set(id, merged)
    if (!sameBookData(merged, ours)) this.onExternalChange?.({ library: false, bookId: id })
    return merged
  }

  /**
   * Another library's data file for a book here: the highlights and bookmarks of both, note by
   * note, and the place and settings of the one restored from a backup later (else of the newer
   * file), which keeps that restore's mark. A file that can't be read is taken whole if it is
   * the newer, as before.
   */
  private mergeBookDataFrom(id: string, otherFile: string, otherNewer: boolean): void {
    const other = readTextFile(otherFile)
    const value = other.kind === 'ok' ? parseJson(other.text) : undefined
    const mine = this.getBookData(id)
    if (!isBookDataShape(value) || this.bookDataIssues.has(id)) {
      if (otherNewer) {
        copyFileSync(otherFile, join(this.dataDir, `${id}.json`))
        this.bookData.delete(id)
      }
      return
    }
    const theirs = bookDataFrom(value)
    const restored = laterRestore(mine, theirs)
    const fields = restored ? (restored === 'theirs' ? theirs : mine) : otherNewer ? theirs : mine
    const restoredAt = Math.max(mine.restoredAt ?? 0, theirs.restoredAt ?? 0)
    this.bookData.set(id, { ...fields, ...mergeNotes(mine, theirs), ...(restoredAt ? { restoredAt } : {}) })
    this.flushBookData(id)
  }

  /**
   * Merges another library folder into this one (turning sync on or off).
   * Books missing here are copied with their cover and data; a book on both
   * sides (same id, file hash or store source) keeps the more recently opened
   * record and the newer data file. Collections are united and daily reading
   * time keeps the larger value. Returns the number of books added.
   */
  mergeFrom(otherRoot: string, options: { takeSettings: boolean }): number {
    const other = this.parseLibrary(join(otherRoot, 'library.json'))
    if (!other) return 0
    const newer = (a: string, b: string): boolean => {
      try {
        return statSync(a).mtimeMs > statSync(b).mtimeMs
      } catch {
        return existsSync(a)
      }
    }
    const idMap = new Map<string, string>()
    let added = 0
    // (a book removed in either library stays removed, even if a library.json written without its removal lists it)
    const theirTombstones = readTextFile(join(otherRoot, 'tombstones.json'))
    const removed = mergeTombstones(this.tombstones, theirTombstones.kind === 'ok' ? parseTombstones(parseJson(theirTombstones.text)) : emptyTombstones()).books
    for (const book of other.books) {
      if (removed[book.id] !== undefined) continue
      const mine = this.state.books.find(
        (b) => b.id === book.id || (!!b.hash && b.hash === book.hash) || (!!b.source && b.source === book.source)
      )
      const otherData = join(otherRoot, 'data', `${book.id}.json`)
      const otherCover = join(otherRoot, 'covers', `${book.id}.jpg`)
      if (mine) {
        idMap.set(book.id, mine.id)
        const myData = join(this.dataDir, `${mine.id}.json`)
        if ((book.lastOpenedAt ?? 0) > (mine.lastOpenedAt ?? 0)) {
          // reading state from the other side; this side's file, id and cover stay
          const { id: _id, fileName: _f, hash: _h, hasCover: _c, coverVersion: _v, ...rest } = book
          Object.assign(mine, rest)
        }
        if (existsSync(otherData)) this.mergeBookDataFrom(mine.id, otherData, newer(otherData, myData))
        if (!mine.hasCover && book.hasCover && existsSync(otherCover)) {
          copyFileSync(otherCover, this.coverPath(mine.id))
          mine.hasCover = true
          mine.coverVersion = (mine.coverVersion ?? 0) + 1
        }
        continue
      }
      if (book.fileName) {
        if (/[\\/]/.test(book.fileName)) continue
        const from = join(otherRoot, 'books', book.fileName)
        if (!existsSync(from)) continue
        copyFileSync(from, join(this.booksDir, book.fileName))
      }
      if (existsSync(otherCover)) copyFileSync(otherCover, this.coverPath(book.id))
      if (existsSync(otherData)) copyFileSync(otherData, join(this.dataDir, `${book.id}.json`))
      this.state.books.push({ ...book })
      idMap.set(book.id, book.id)
      added++
    }
    for (const c of other.collections) {
      const ids = c.bookIds.map((id) => idMap.get(id)).filter((id): id is string => !!id)
      const mine = this.state.collections.find((x) => x.id === c.id)
      if (mine) mine.bookIds = [...new Set([...mine.bookIds, ...ids])]
      else this.state.collections.push({ ...c, bookIds: ids })
    }
    // (a synced library's reading time is its own and each PC's file's: totalReadingTime)
    const pcs: ReadingStats[] = []
    try {
      for (const name of readdirSync(join(otherRoot, 'stats'))) {
        const text = readNow(join(otherRoot, 'stats', name))
        const value = /^[\w-]{1,64}\.json$/.test(name) && text !== null ? parseJson(text) : undefined
        if (value && typeof value === 'object') pcs.push(parseStats(value))
      }
    } catch {
      // no reading-time files: a library not synced, or synced by 1.10
    }
    mergeStats(this.state.stats, totalReadingTime(other.stats, pcs), (id) => idMap.get(id))
    if (options.takeSettings) this.state.settings = other.settings
    this.flushLibrary()
    return added
  }

  /** True when this folder holds no library yet. */
  get isEmpty(): boolean {
    return !this.state.books.length && !this.state.collections.length
  }


  /** imports are refused: the library is about to be closed */
  private closing = false
  /** nothing is written to the library's folder any more (a restore is replacing it) */
  private closed = false
  /** no part of a book is read any more: an open file keeps the library's folder from moving */
  private readsClosed = false
  /** books a part is being read of right now: closing the library, or removing a book, waits for them */
  private readonly partReads = new Set<Promise<unknown>>()

  /**
   * Closes the library for good before a restore replaces its folder: imports and the
   * search for books without a record finish, what is pending is saved, and from then on
   * nothing is written to the folder, and no file in it is held open. Changes made
   * afterwards are dropped.
   */
  async close(): Promise<void> {
    this.closing = true
    await this.importChain
    this.stopWatching()
    this.flushAll()
    this.closed = true
    this.readsClosed = true
    await Promise.allSettled(this.partReads)
    await closeAllComics()
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = null
    for (const timer of this.dataTimers.values()) clearTimeout(timer)
    this.dataTimers.clear()
  }

  flushAll(): void {
    // book data first: it holds the most recent edits (position, highlights)
    for (const id of [...this.dataTimers.keys()]) this.flushBookData(id)
    this.flushLibrary()
    this.snapshot()
  }

  userName = ''

  getState(): LibraryState {
    return {
      books: this.state.books,
      collections: this.state.collections,
      settings: this.state.settings,
      stats: this.readingTime(),
      userName: this.userName
    }
  }

  // ---- reading statistics -------------------------------------------------

  /** Adds reading (or listening) time to the day, the hour of the day and, when known, the book. */
  addReadingTime(seconds: number, date = new Date(), bookId?: string): void {
    if (!(seconds > 0) || seconds > 3600) return
    const add = Math.round(seconds)
    // (in a synced folder, in this PC's own file: totalReadingTime)
    const stats = this.statsPerPC ? this.ownStats : this.state.stats
    if (this.statsPerPC) this.ownStatsChanged = true
    const key = dayKey(date)
    stats.days[key] = (stats.days[key] ?? 0) + add
    const hours = ((stats.hours ??= {})[key.slice(0, 7)] ??= new Array<number>(24).fill(0))
    hours[date.getHours()] += add
    if (bookId && this.getBook(bookId)) {
      const book = ((stats.books ??= {})[bookId] ??= {})
      book[key] = (book[key] ?? 0) + add
    }
    this.scheduleReadingSave()
  }

  todaySeconds(date = new Date()): number {
    return this.readingTime().days[dayKey(date)] ?? 0
  }

  clearStats(): void {
    // (after any clear before it, whatever this clock says: another PC's reading time from before isn't merged back)
    const before = Math.max(this.readingTime().clearedAt ?? 0, this.state.stats.clearedAt ?? 0)
    this.state.stats = { ...emptyStats(), clearedAt: Math.max(Date.now(), before + 1) }
    if (this.statsPerPC) {
      this.ownStats = { ...emptyStats(), clearedAt: this.state.stats.clearedAt }
      this.ownStatsChanged = true
    }
    this.scheduleSave()
  }

  getSettings(): AppSettings {
    return this.state.settings
  }

  getBook(id: string): BookRecord | undefined {
    return this.state.books.find((b) => b.id === id)
  }

  bookPath(id: string): string | null {
    const book = this.getBook(id)
    return book && book.fileName ? join(this.booksDir, book.fileName) : null
  }

  coverPath(id: string): string {
    return join(this.coversDir, `${id}.jpg`)
  }

  private importChain: Promise<unknown> = Promise.resolve()

  importFiles(paths: string[]): Promise<ImportResult> {
    if (this.closing) return Promise.resolve({ added: [], duplicates: [], rejected: [] })
    const run = this.importChain.then(() => this.importFilesNow(paths))
    this.importChain = run.catch(() => undefined)
    return run
  }

  /**
   * The book files a list of dropped or chosen paths stands for: a folder stands for the
   * books in it and its subfolders. What can't be added is recorded with the reason.
   */
  private async bookFilesOf(
    paths: string[],
    reject: (path: string, reason: ImportRejectReason) => void,
    onCapped: () => void
  ): Promise<string[]> {
    const files: string[] = []
    for (const path of paths) {
      let folder = false
      try {
        folder = (await stat(path)).isDirectory()
      } catch (err) {
        // a file that isn't there or can't be reached: what it is decides what the reader is told
        reject(path, formatFromPath(path) ? fileErrorReason(errorCode(err)) : 'unsupported')
        continue
      }
      if (!folder) {
        // (a CBR may be a zip: what it is decides)
        if (formatFromPath(path) || isOtherComic(path)) files.push(path)
        else reject(path, 'unsupported')
        continue
      }
      try {
        const found = await booksInFolder(path)
        files.push(...found.files)
        // a subfolder that can't be read is said so; the rest of the folder is still added
        for (const sub of found.unreadable) reject(sub.path, fileErrorReason(sub.code))
        if (!found.files.length && !found.unreadable.length) reject(path, 'noBooks')
        if (found.capped) onCapped()
      } catch (err) {
        reject(path, fileErrorReason(errorCode(err)))
      }
    }
    return files
  }

  private async importFilesNow(paths: string[]): Promise<ImportResult> {
    const result: ImportResult = { added: [], duplicates: [], rejected: [], reasons: {} }
    const reject = (path: string, reason: ImportRejectReason): void => {
      result.rejected.push(path)
      result.reasons![path] = reason
    }
    let unsaved = 0
    const capped = (): void => {
      result.limited = MAX_FOLDER_FILES
    }
    // zips in a folder that are no books: passed over without a word, as its other files are
    const passedOver: string[] = []
    for (const path of await this.bookFilesOf(paths, reject, capped)) {
      try {
        const info = await stat(path)
        if (!info.isFile()) {
          reject(path, 'unreadable')
          continue
        }
        const kind = await bookKind(path)
        if ('refused' in kind) {
          if (paths.includes(path) || bookExtension(path) !== '.zip') reject(path, kind.refused)
          else passedOver.push(path)
          continue
        }
        const { format, extension } = kind
        const hash = await hashFile(path)
        const existing = this.state.books.find((b) => b.hash === hash)
        if (existing) {
          // restore the library copy if it went missing
          const target = join(this.booksDir, existing.fileName)
          if (!existsSync(target)) await copyWhole(path, target)
          result.duplicates.push(existing)
          continue
        }
        const id = randomUUID()
        const fileName = `${id}${extension}`
        await copyWhole(path, join(this.booksDir, fileName))
        const title = basename(path).slice(0, -bookExtension(path).length || undefined)
        const minOrder = this.state.books.reduce((m, b) => Math.min(m, b.order), 0)
        const record: BookRecord = {
          id,
          title,
          author: '',
          format,
          fileName,
          originalPath: path,
          fileSize: info.size,
          hash,
          addedAt: Date.now(),
          progress: 0,
          finished: false,
          wantToRead: false,
          hasCover: false,
          coverVersion: 0,
          metadataReady: false,
          order: minOrder - 1
        }
        this.state.books.push(record)
        result.added.push(record)
        // a crash or a power cut in a long import loses at most the last few books
        if (++unsaved >= SAVE_EVERY_FILES) {
          unsaved = 0
          this.flushLibrary()
        }
      } catch (err) {
        console.error('Import failed for', path, err)
        reject(path, fileErrorReason(errorCode(err)))
      }
    }
    // (a folder with nothing else in it had no books)
    if (!result.added.length && !result.duplicates.length && !result.rejected.length) {
      for (const path of paths) if (passedOver.some((zip) => zip.startsWith(path))) reject(path, 'noBooks')
    }
    // books added together stand in the order they came in (a folder's, by name), not the last first
    const orders = result.added.map((b) => b.order).sort((a, b) => a - b)
    result.added.forEach((b, i) => (b.order = orders[i]))
    if (result.added.length) this.flushLibrary()
    return result
  }

  /**
   * Book files in the library folder that no record points at (an import cut short by a
   * crash, a library.json restored from an older copy) get their record back. The file name
   * is the book's old id, so its cover and highlights come back with it. A file whose book
   * is already in the library is a leftover copy, and is deleted. Returns how many books
   * came back. `foundTitle` is the title a book gets until its own is read from the file.
   * It waits for imports under way (and closing the library waits for it).
   */
  adoptOrphans(foundTitle = 'Found book'): Promise<number> {
    if (this.closing) return Promise.resolve(0)
    const run = this.importChain.then(() => this.adoptOrphansNow(foundTitle))
    this.importChain = run.catch(() => undefined)
    return run
  }

  private async adoptOrphansNow(foundTitle: string): Promise<number> {
    let names: string[]
    try {
      names = await readdir(this.booksDir)
    } catch {
      return 0
    }
    const known = new Set(this.state.books.map((b) => b.fileName.toLowerCase()))
    let adopted = 0
    let relinked = false
    for (const name of names) {
      // the library is being closed for a restore: what is left waits for the next start
      if (this.closing) break
      const path = join(this.booksDir, name)
      if (name.endsWith('.part')) {
        // a copy cut short: never a whole book
        await rm(path, { force: true }).catch(() => undefined)
        continue
      }
      const format = formatFromPath(name)
      if (known.has(name.toLowerCase()) || !format || !isSafeFileName(name)) continue
      // a book removed (here or on another PC) whose file's deletion hasn't come, or failed
      if (this.tombstones.books[name.slice(0, -bookExtension(name).length || undefined)] !== undefined) continue
      try {
        const info = await stat(path)
        if (!info.isFile()) continue
        const hash = await hashFile(path)
        const existing = this.state.books.find((b) => b.hash === hash)
        if (existing) {
          if (existing.fileName && existsSync(join(this.booksDir, existing.fileName))) {
            await rm(path, { force: true })
          } else {
            // the record whose own copy went missing takes this one
            existing.fileName = name
            known.add(name.toLowerCase())
            relinked = true
          }
          continue
        }
        const stem = name.slice(0, -bookExtension(name).length || undefined)
        const id = SAFE_BOOK_ID.test(stem) && !this.getBook(stem) ? stem : randomUUID()
        const minOrder = this.state.books.reduce((m, b) => Math.min(m, b.order), 0)
        const hasCover = existsSync(this.coverPath(id))
        this.state.books.push({
          id,
          title: (format === 'txt' && firstLine(path)) || foundTitle,
          author: '',
          format,
          fileName: name,
          fileSize: info.size,
          hash,
          addedAt: Math.round(info.mtimeMs) || Date.now(),
          progress: 0,
          finished: false,
          wantToRead: false,
          hasCover,
          coverVersion: hasCover ? 1 : 0,
          // the title, author and cover are read from the file again
          metadataReady: false,
          order: minOrder - 1
        })
        known.add(name.toLowerCase())
        adopted++
      } catch (err) {
        console.error('Could not take back', path, err)
      }
    }
    if (adopted) {
      this.health.adopted = (this.health.adopted ?? 0) + adopted
      this.onHealthChange?.()
    }
    if (adopted || relinked) this.flushLibrary()
    return adopted
  }

  /**
   * How far a book is read, as its pages turn: written with the next other change or within
   * READING_SAVE_MS, not at every turn (with library sync on, each write is an upload).
   */
  updateProgress(id: string, progress: number): BookRecord | undefined {
    const book = this.getBook(id)
    if (!book) return undefined
    book.progress = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0
    // (later than the place it replaces, even if another PC's clock was ahead of this one's)
    book.placeAt = Math.max(Date.now(), (book.placeAt ?? 0) + 1)
    this.scheduleReadingSave()
    return book
  }

  updateBook(id: string, patch: Partial<BookRecord>): BookRecord | undefined {
    const book = this.getBook(id)
    if (!book) return undefined
    for (const key of EDITABLE_BOOK_FIELDS) {
      if (!(key in patch)) continue
      const value = patch[key]
      const longest = LONGEST_TEXT[key]
      // (a character of two halves is not cut in two)
      const kept = typeof value === 'string' && longest ? value.slice(0, longest).replace(/[\ud800-\udbff]$/, '') : value
      ;(book as unknown as Record<string, unknown>)[key] = kept
    }
    if (typeof book.progress !== 'number' || !Number.isFinite(book.progress)) book.progress = 0
    book.progress = Math.min(1, Math.max(0, book.progress))
    if (patch.finished === true && !book.finishedAt) book.finishedAt = Date.now()
    if (patch.finished === false) book.finishedAt = undefined
    this.scheduleSave()
    return book
  }

  async removeBooks(ids: string[]): Promise<void> {
    if (this.closed) return
    const set = new Set(ids)
    const removed = this.state.books.filter((b) => set.has(b.id))
    this.state.books = this.state.books.filter((b) => !set.has(b.id))
    const at = this.removedAt()
    for (const book of removed) this.tombstones.books[book.id] = at
    for (const c of this.state.collections) c.bookIds = c.bookIds.filter((id) => !set.has(id))
    // a removed book takes its reading time with it; the daily totals stay
    for (const id of set) {
      delete this.state.stats.books?.[id]
      if (this.ownStats.books?.[id]) {
        delete this.ownStats.books[id]
        this.ownStatsChanged = true
      }
    }
    this.scheduleSave()
    // (a page asked for just now opens its comic once more: the file is let go after that)
    await Promise.allSettled(this.partReads)
    for (const book of removed) {
      const timer = this.dataTimers.get(book.id)
      if (timer) clearTimeout(timer)
      this.dataTimers.delete(book.id)
      this.bookData.delete(book.id)
      this.bookDataIssues.delete(book.id)
      this.setSaveFailure(join(this.dataDir, `${book.id}.json`), null)
      const files = [this.coverPath(book.id), join(this.dataDir, `${book.id}.json`), join(this.dataDir, `${book.id}.json.bak`)]
      // streaming audiobooks have no file of their own (empty fileName)
      if (book.fileName && !book.fileName.includes('/') && !book.fileName.includes('\\')) {
        files.push(join(this.booksDir, book.fileName))
        // (a comic's file is held open while its pages are read)
        await closeComic(join(this.booksDir, book.fileName))
      }
      for (const file of files) {
        try {
          await rm(file, { force: true })
        } catch (err) {
          console.error('Could not delete', file, err)
        }
      }
    }
  }

  /** Persist a manual order: ids listed first in the given order. */
  reorderBooks(ids: string[]): void {
    const pos = new Map(ids.map((id, i) => [id, i]))
    const others = this.state.books.filter((b) => !pos.has(b.id)).sort((a, b) => a.order - b.order)
    ids.forEach((id, i) => {
      const book = this.getBook(id)
      if (book) book.order = i
    })
    others.forEach((b, i) => (b.order = ids.length + i))
    this.scheduleSave()
  }

  async saveCover(id: string, bytes: Uint8Array): Promise<void> {
    const book = this.getBook(id)
    if (!book || this.closed) return
    await writeFile(this.coverPath(id), bytes)
    book.hasCover = true
    book.coverVersion = (book.coverVersion ?? 0) + 1
    this.scheduleSave()
  }

  /** Remove a book's cover picture; the library draws one in its place. */
  async clearCover(id: string): Promise<void> {
    const book = this.getBook(id)
    if (!book || this.closed) return
    await rm(this.coverPath(id), { force: true })
    book.hasCover = false
    book.coverVersion = (book.coverVersion ?? 0) + 1
    this.scheduleSave()
  }

  async readBookFile(id: string): Promise<Buffer> {
    const path = this.bookPath(id)
    if (!path) throw new Error(`Unknown book ${id}`)
    try {
      // a zipped FB2 is read as the FB2 in it
      return await (bookExtension(path) === '.fb2.zip' ? zippedFb2(path) : readFile(path))
    } catch (err) {
      // deleted, or a cloud copy not downloaded yet: the reader offers to find it or remove the book
      if (errorCode(err) === 'ENOENT') throw new Error(BOOK_FILE_MISSING)
      throw err
    }
  }

  /** The first bytes of a book's file, at most MAX_BOOK_HEAD of them whatever is asked for. */
  async readBookHead(id: string, bytes: number): Promise<Uint8Array> {
    const path = this.bookPath(id)
    if (!path) throw new Error(`Unknown book ${id}`)
    return this.untilClosed(async () => {
      const handle = await open(path, 'r')
      try {
        const wanted = Math.min(MAX_BOOK_HEAD, Math.max(0, Math.floor(bytes) || 0), (await handle.stat()).size)
        const head = new Uint8Array(wanted)
        const { bytesRead } = await handle.read(head, 0, wanted, 0)
        return head.subarray(0, bytesRead)
      } finally {
        await handle.close()
      }
    })
  }

  /** Reads from a comic's file, which stays open a while for the next page (comic.ts). */
  private async fromComic<T>(id: string, read: (path: string) => Promise<T>): Promise<T> {
    const path = this.bookPath(id)
    if (!path || this.getBook(id)?.format !== 'comic') throw new Error(`Not a comic: ${id}`)
    return this.untilClosed(() => read(path))
  }

  /** Reads part of a book, unless the library is closed; closing it waits for what is being read. */
  private async untilClosed<T>(read: () => Promise<T>): Promise<T> {
    if (this.readsClosed) throw new Error('The library is closed')
    const reading = read()
    this.partReads.add(reading)
    try {
      return await reading
    } finally {
      this.partReads.delete(reading)
    }
  }

  /** A page of a comic, read from its file: its bytes and media type. */
  async comicPage(id: string, page: number): Promise<{ bytes: Buffer; type: string }> {
    return this.fromComic(id, (path) => comicPage(path, page))
  }

  /** A comic's pages and its ComicInfo.xml (comic.ts), its file missing said as readBookFile says it. */
  async comicContents(id: string): Promise<ComicContents> {
    try {
      return await this.fromComic(id, comicContents)
    } catch (err) {
      if (errorCode(err) === 'ENOENT') throw new Error(BOOK_FILE_MISSING)
      throw err
    }
  }

  /**
   * A book whose file went missing takes the file the reader found in its place, if it is of
   * the same format: another would not open as this book, nor hold its place and notes. A
   * file that can't be read (no permission, a cloud copy that isn't here) is said to be so.
   */
  async relinkBookFile(id: string, path: string): Promise<BookRecord | 'otherFormat' | 'unreadable' | undefined> {
    const book = this.getBook(id)
    if (!book?.fileName || this.closed) return undefined
    const looked = await Promise.all([stat(path), bookKind(path)]).catch((err: unknown) => {
      console.error('Could not read', path, err)
      return undefined
    })
    if (!looked) return 'unreadable'
    const [info, kind] = looked
    if (!info.isFile()) return undefined
    if ('refused' in kind || kind.format !== book.format) return 'otherFormat'
    const old = join(this.booksDir, book.fileName)
    await closeComic(old)
    // (kept under its own extension, which says how it is read: .fb2 or .fb2.zip, .mp3 or .m4b)
    const fileName = `${book.fileName.slice(0, -bookExtension(book.fileName).length || undefined)}${kind.extension}`
    await copyWhole(path, join(this.booksDir, fileName))
    if (fileName !== book.fileName) await rm(old, { force: true })
    book.fileName = fileName
    book.hash = await hashFile(path)
    book.fileSize = info.size
    book.originalPath = path
    // perhaps another edition: its locations and page counts are taken again (the place and
    // the notes stay, as CFIs into chapters of the same names)
    const data = this.getBookData(id)
    if (data.locations || data.locationsVersion !== undefined || data.pageCounts) {
      this.saveBookData(id, { locations: undefined, locationsVersion: undefined, pageCounts: undefined })
    }
    this.scheduleSave()
    return book
  }

  // ---- store items -----------------------------------------------------------

  findBySource(source: string): BookRecord | undefined {
    return this.state.books.find((b) => b.source === source)
  }

  /** Attach store information to a freshly imported book. */
  setStoreInfo(id: string, info: { source: string; title?: string; author?: string }): BookRecord | undefined {
    const book = this.getBook(id)
    if (!book) return undefined
    book.source = info.source
    if (info.title) book.title = info.title
    if (info.author) book.author = info.author
    this.scheduleSave()
    return book
  }

  /** An audiobook whose chapters stream from LibriVox. */
  addStreamingAudiobook(info: { source: string; title: string; author: string; tracks: AudioTrack[] }): BookRecord {
    const id = randomUUID()
    const minOrder = this.state.books.reduce((m, b) => Math.min(m, b.order), 0)
    const duration = info.tracks.reduce((n, t) => n + (t.duration ?? 0), 0)
    const record: BookRecord = {
      id,
      title: info.title,
      author: info.author,
      format: 'audio',
      fileName: '',
      fileSize: 0,
      hash: info.source,
      addedAt: Date.now(),
      progress: 0,
      finished: false,
      wantToRead: false,
      hasCover: false,
      coverVersion: 0,
      metadataReady: true,
      duration: duration || undefined,
      source: info.source,
      tracks: info.tracks,
      order: minOrder - 1
    }
    this.state.books.push(record)
    this.scheduleSave()
    return record
  }

  // ---- collections ---------------------------------------------------------

  createCollection(name: string, bookIds: string[] = []): Collection {
    const collection: Collection = {
      id: randomUUID(),
      name: name.trim() || 'Untitled',
      bookIds: [...new Set(bookIds)],
      createdAt: Date.now()
    }
    this.state.collections.push(collection)
    this.scheduleSave()
    return collection
  }

  renameCollection(id: string, name: string): void {
    const c = this.state.collections.find((x) => x.id === id)
    if (c && name.trim()) {
      c.name = name.trim()
      this.scheduleSave()
    }
  }

  deleteCollection(id: string): void {
    this.state.collections = this.state.collections.filter((c) => c.id !== id)
    this.tombstones.collections[id] = this.removedAt()
    this.scheduleSave()
  }

  addToCollection(collectionId: string, bookIds: string[]): void {
    const c = this.state.collections.find((x) => x.id === collectionId)
    if (!c) return
    for (const id of bookIds) if (!c.bookIds.includes(id) && this.getBook(id)) c.bookIds.push(id)
    this.scheduleSave()
  }

  removeFromCollection(collectionId: string, bookIds: string[]): void {
    const c = this.state.collections.find((x) => x.id === collectionId)
    if (!c) return
    const set = new Set(bookIds)
    c.bookIds = c.bookIds.filter((id) => !set.has(id))
    this.scheduleSave()
  }

  // ---- settings ------------------------------------------------------------

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    const current = this.state.settings
    this.state.settings = {
      ...current,
      ...patch,
      language: isLanguage(patch.language) ? patch.language : current.language,
      reader: migrateReaderSettings({ ...current.reader, ...(patch.reader ?? {}) }),
      goals: { ...current.goals, ...(patch.goals ?? {}) },
      ...updateSettingsFrom(patch, current)
    }
    this.scheduleSave()
    return this.state.settings
  }

  // ---- per-book data -------------------------------------------------------

  getBookData(id: string): BookData {
    if (!this.getBook(id)) return EMPTY_BOOK_DATA()
    const cached = this.bookData.get(id)
    if (cached) return cached
    const read = this.readBookData(id)
    // (what this PC last had of its notes: a file 1.10 wrote whole may lack some)
    const data = this.withKnownNotes(id, read)
    this.bookData.set(id, data)
    if (data !== read) this.scheduleBookData(id)
    return data
  }

  // ---- what this PC last had of each book's notes (C2) ------------------------------------

  private get notesDir(): string | null {
    return this.versionsDir ? join(this.versionsDir, 'notes') : null
  }

  /**
   * Keeps what this PC last read or wrote of a book's notes, on this PC (packed, away from this
   * thread): a data file another PC wrote whole without one of them (1.10 does) is merged with it.
   */
  private rememberNotes(id: string, data: BookData): void {
    const dir = this.notesDir
    if (!dir || !this.onExternalChange) return
    const notes = JSON.stringify({ annotations: data.annotations, bookmarks: data.bookmarks, deleted: data.deleted })
    this.versionsWork = this.versionsWork.then(
      () =>
        new Promise<void>((done) => {
          gzip(notes, { level: 1 }, (err, packed) => {
            if (err) return done()
            mkdir(dir, { recursive: true })
              .then(() => writeFile(join(dir, `${id}.json.gz`), packed))
              .catch((failed) => console.warn('Could not keep the notes of a book', failed))
              .finally(done)
          })
        })
    )
  }

  /** A book's data with the notes this PC last had of it merged in; the same object when none were missing. */
  private withKnownNotes(id: string, data: BookData): BookData {
    if (!this.notesDir || !this.onExternalChange || this.bookDataIssues.has(id)) return data
    let known: BookData
    try {
      known = bookDataFrom(JSON.parse(gunzipSync(readFileSync(join(this.notesDir, `${id}.json.gz`))).toString('utf8')))
    } catch {
      return data
    }
    const merged = { ...data, ...mergeNotes(known, data) }
    if (merged.deleted === undefined) delete merged.deleted
    return sameBookData(merged, data) ? data : merged
  }

  /**
   * A book's data from its file. No file is a book without highlights yet (or, when a copy
   * of it was kept, one whose file went missing: the copy is used). A file that can't be
   * read (in use, a cloud file offline) or can't be parsed is never written over this
   * session: a damaged one is moved aside, and the last good copy, if any, is shown.
   */
  private readBookData(id: string): BookData {
    const file = join(this.dataDir, `${id}.json`)
    const read = readTextFile(file)
    this.bookDataIssues.delete(id)
    if (read.kind === 'ok') {
      const value = parseJson(read.text)
      if (isBookDataShape(value)) {
        // the last good copy, for the day this one is damaged
        this.refreshCopy(`${file}.bak`, read.text, bookDataItemCount)
        return bookDataFrom(value)
      }
    }
    const copy = this.lastGoodBookData(id)
    if (read.kind === 'missing') return copy?.data ?? EMPTY_BOOK_DATA()
    const issue: BookDataIssue = { kind: read.kind === 'ok' ? 'damaged' : 'unreadable' }
    if (read.kind === 'ok') {
      console.error('Book data is damaged:', file)
      const kept = setAside(file)
      if (kept) issue.keptAs = basename(kept)
    } else {
      console.error('Book data cannot be read:', file, read.code)
    }
    if (copy) issue.recoveredAt = copy.savedAt
    this.bookDataIssues.set(id, issue)
    return copy?.data ?? EMPTY_BOOK_DATA()
  }

  /** The newest good copy of a book's data; one holding highlights or bookmarks is preferred. */
  private lastGoodBookData(id: string): { data: BookData; savedAt: number } | null {
    let empty: { data: BookData; savedAt: number } | null = null
    for (const { path, savedAt } of this.copiesOf(join('data', `${id}.json`))) {
      const read = readTextFile(path)
      const value = read.kind === 'ok' ? parseJson(read.text) : undefined
      if (!isBookDataShape(value)) continue
      const data = bookDataFrom(value)
      if (data.annotations.length || data.bookmarks.length) return { data, savedAt }
      empty ??= { data, savedAt }
    }
    return empty
  }

  /**
   * The files of a backup: the library as this session knows it, each book's data, covers
   * and, if asked for, the book files. Paths use forward slashes, as zips do. A book whose
   * data file couldn't be read this session has it read again; if it still can't be, its
   * data is left out (what this session shows of it may be an older copy, and a restore
   * would put that over the real file) and its id is added to `notesLeftOut`.
   */
  backupSources(includeBooks: boolean, notesLeftOut: string[] = []): { name: string; data?: Buffer; file?: string }[] {
    // (the lineage is for merging here, not part of the library)
    const sources: { name: string; data?: Buffer; file?: string }[] = [{ name: 'library.json', data: Buffer.from(JSON.stringify({ ...this.state, sync: undefined })) }]
    for (const book of this.state.books) {
      const cached = this.bookDataIssues.has(book.id) ? undefined : this.bookData.get(book.id)
      if (cached) {
        sources.push({ name: `data/${book.id}.json`, data: Buffer.from(JSON.stringify(cached)) })
      } else {
        const read = readTextFile(join(this.dataDir, `${book.id}.json`))
        if (read.kind === 'ok' && isBookDataShape(parseJson(read.text))) sources.push({ name: `data/${book.id}.json`, data: Buffer.from(read.text) })
        else if (this.bookDataIssues.has(book.id)) notesLeftOut.push(book.id)
      }
      const cover = this.coverPath(book.id)
      if (book.hasCover && existsSync(cover)) sources.push({ name: `covers/${book.id}.jpg`, file: cover })
      const path = book.fileName ? join(this.booksDir, book.fileName) : ''
      if (includeBooks && path && existsSync(path)) sources.push({ name: `books/${book.fileName}`, file: path })
    }
    return sources
  }

  /** The size of the book files, in bytes. */
  get booksBytes(): number {
    return this.state.books.reduce((n, b) => n + (b.fileName ? b.fileSize || 0 : 0), 0)
  }

  /** Every book's highlights, for exporting them all (books without any are left out). */
  allAnnotations(): Record<string, Annotation[]> {
    const out: Record<string, Annotation[]> = {}
    for (const book of this.state.books) {
      if (!this.bookData.has(book.id) && !existsSync(join(this.dataDir, `${book.id}.json`))) continue
      const { annotations } = this.getBookData(book.id)
      if (annotations.length) out[book.id] = annotations
    }
    return out
  }

  saveBookData(id: string, patch: Partial<BookData>): BookData | undefined {
    if (!this.getBook(id)) return undefined
    const before = this.getBookData(id)
    const data = { ...before, ...patch }
    // (later than the place it replaces, even if another PC's clock was ahead of this one's)
    if ('location' in patch || 'progress' in patch) data.placeAt = Math.max(Date.now(), (before.placeAt ?? 0) + 1)
    this.bookData.set(id, data)
    this.scheduleBookData(id)
    return data
  }

  /** Adds, changes and deletes a book's highlights and bookmarks one by one (NoteChange). */
  changeNotes(id: string, changes: NoteChange[]): BookData | undefined {
    if (!this.getBook(id)) return undefined
    const data = applyNoteChanges(this.getBookData(id), changes)
    this.bookData.set(id, data)
    this.scheduleBookData(id)
    return data
  }

  private scheduleBookData(id: string): void {
    if (this.closed) return
    const timer = this.dataTimers.get(id)
    if (timer) clearTimeout(timer)
    this.dataTimers.set(
      id,
      setTimeout(() => this.flushBookDataLater(id), 400)
    )
  }

  /**
   * Forgets what notes deleted long ago were, in every book's data: their deletes stay
   * (DELETED_NOTE_KEPT_MS, PRIVACY.md). A file at a time; returns how many books changed.
   */
  async forgetOldDeletes(now = Date.now()): Promise<number> {
    let names: string[]
    try {
      names = await readdir(this.dataDir)
    } catch {
      return 0
    }
    let changed = 0
    for (const name of names) {
      if (this.closing) break
      const id = /^([\w-]+)\.json$/.exec(name)?.[1]
      if (!id || !this.getBook(id)) continue
      const text = await readFile(join(this.dataDir, name), 'utf8').catch(() => '')
      if (!text.includes('"deleted"')) continue
      const kept = withoutOldDeletes(this.getBookData(id), now)
      if (!kept || this.bookDataIssues.has(id)) continue
      this.bookData.set(id, kept)
      this.flushBookData(id)
      changed++
    }
    return changed
  }

  /** A save of a book's data on a timer: in a synced folder its file is read away from this thread first. */
  private flushBookDataLater(id: string): void {
    if (!this.onExternalChange) return this.flushBookData(id)
    void this.waitFor(
      readLater(join(this.dataDir, `${id}.json`)).then((json) => {
        if (this.dataTimers.has(id)) this.flushBookData(id, json)
      })
    )
  }

  /** Writes a book's data; in a synced folder, `json` is its file as just read (null: none), else it is read now. */
  flushBookData(id: string, json?: string | null): void {
    const timer = this.dataTimers.get(id)
    if (timer) clearTimeout(timer)
    this.dataTimers.delete(id)
    const data = this.bookData.get(id)
    // a data file that couldn't be read is never written over this session
    if (!data || !this.getBook(id) || this.bookDataIssues.has(id)) return
    const file = join(this.dataDir, `${id}.json`)
    const written = this.onExternalChange ? this.takeInOtherPCData(id, data, json === undefined ? readNow(file) : json) : data
    if (this.writeJson(join(this.dataDir, `${id}.json`), written)) this.rememberNotes(id, written)
    if (this.dataReloadsWaiting.delete(id) && this.reloadBookData(id)) this.onExternalChange?.({ library: false, bookId: id })
  }
}
