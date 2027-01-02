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
  utimesSync,
  watch,
  writeFileSync
} from 'fs'
import { open, readdir, readFile, rm, stat, writeFile } from 'fs/promises'
import { basename, dirname, join, relative } from 'path'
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
import { booksInFolder, copyWhole, firstLine, MAX_FOLDER_FILES, refusalOf, SAVE_EVERY_FILES, sizesOf } from './import-files'
import { isReadable, ZippedBooks } from './zipped-books'
import { areNotes, comicsBeside, fits, type FolderComic, type Found, isOfPictures, plansOf, zipComic } from './comic-folder'
import { mergeBookData, notesSince } from './book-data-merge'
import { bookKind } from './book-kind'
import { isLocked } from './locked'
import { readHere } from './read-here'
import { bothRecords, forget, forgetAll, isOnRecord, markedAt, noteRemoved, parseReadRecords, type ReadRecords, removedRead } from './read-records'
import { atOnce, inTurns } from './in-turns'
import { sleepSync } from './while-held'
import type { CopiedAhead, FileToCopy } from './copy-ahead'
import { laterThan, timeOf } from './times'
import { ConflictCopies, conflictCopyOf, nestedTooDeep, restOf, WAITS_FOR_MS } from './conflict-copies'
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
  FinishedMarks,
  formatOfFile,
  ImportResult,
  isOtherComic,
  Language,
  LibraryState,
  PageBackground,
  PictureQuestion,
  PicturesAs,
  AudioTrack,
  ReadingStats,
  ReaderSettings,
  PaperId,
  TypeStyleId,
  Typography
} from '../shared/types'
import { type MarkAnchors, withAnchors, withPlaces } from '../shared/anchors'
import { movedBefore } from '../shared/collection-order'
import { storedFontKey } from '../shared/font-name'
import { isLanguage } from '../shared/language'
import { laterNotNames, notNamesFrom, withNotNames } from '../shared/not-names'
import { PAPERS, TYPE_STYLE_TYPOGRAPHY, TYPE_STYLES } from '../shared/reader-themes'

/** Tells the reader what there is to ask about folders of pictures. */
type Ask = (question: PictureQuestion) => void
/** Pictures of more bytes than this are copied only once the reader has said so: they may be a phone's photos. */
const ASKED_BEFORE_COPYING = 500 * 1024 * 1024

interface LibraryFile {
  version: number
  books: BookRecord[]
  collections: Collection[]
  settings: AppSettings
  stats: ReadingStats
  /**
   * What the reader took away in a library other PCs share, and when: a book or a shelf (its id),
   * a book from a shelf ("<shelf> <book>"). It isn't added again from a conflicted copy, which
   * another PC saved without knowing of it.
   */
  removed?: Record<string, number>
  /**
   * The books that were read and have been removed. In library.json they are among the settings:
   * 1.10 and 1.11 write a library back without what they don't know of it, but the settings whole.
   */
  readRecords?: ReadRecords
}

/** How long what was taken away is remembered: a PC may be away as long before it syncs. */
const REMOVED_FOR_MS = 90 * 24 * 60 * 60_000

/** What the reader was asked, or told of, once: they are not asked again, whichever library they go on with. */
function keepAsked(mine: AppSettings, theirs: AppSettings): void {
  for (const key of ['ratingAsked', 'peopleHinted'] as const) if (theirs[key]) mine[key] = true
}

/** What was taken away, from library.json: only what is known by an id, and not longer than that. */
function parseRemoved(value: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!value || typeof value !== 'object') return out
  for (const [key, at] of Object.entries(value)) {
    if (/^[\w-]{1,64}( [\w-]{1,64})?$/.test(key) && !(key in Object.prototype) && typeof at === 'number' && at > Date.now() - REMOVED_FOR_MS) out[key] = at
  }
  return out
}

/** When a shelf was last changed, or made. */
const changeOf = (c: Collection): number => Math.max(...['createdAt', 'renamedAt', 'changedAt'].map((key) => timeOf(c, key)))

/** Writes down that something was changed now, later than any change of it that is known. */
function changedNow(book: BookRecord, key: string): void {
  book.edited = { ...book.edited, [key]: laterThan(timeOf(book.edited, key)) }
}

/** Both lists of what was taken away, with the later time of each. */
function laterOf(a: Record<string, number> | undefined, b: Record<string, number> | undefined): Record<string, number> {
  const both = { ...a, ...b }
  for (const key of Object.keys(both)) both[key] = Math.max(timeOf(a, key), timeOf(b, key))
  return both
}

const EMPTY_BOOK_DATA = (): BookData => ({ annotations: [], bookmarks: [] })

/** The highlights and bookmarks deleted from a book, with those the reader has just deleted. */
function notesRemoved(before: BookData['removedNotes'], now: BookData['removedNotes']): BookData['removedNotes'] {
  const known = Object.entries(before ?? {}).filter(([, at]) => at > Date.now() - REMOVED_FOR_MS)
  // (later than another PC's, whose clock may be ahead)
  const gone = Object.keys(now ?? {}).map((id) => [id, laterThan(timeOf(before, id))])
  return Object.fromEntries([...known, ...gone])
}

/** Takes what was changed of a book on another PC later than here. */
function takeEdits(mine: BookRecord, theirs: BookRecord): void {
  for (const [key, kind] of Object.entries(EDITS) as [keyof typeof EDITS, string][]) {
    const at = timeOf(theirs.edited, key)
    const value = theirs[key]
    if (at <= timeOf(mine.edited, key) || typeof value !== kind) continue
    // (a book is never without a title)
    if (key === 'title' && !String(value).trim()) continue
    Object.assign(mine, { [key]: typeof value === 'string' ? value.slice(0, LONGEST_TEXT[key]) : value })
    mine.edited = { ...mine.edited, [key]: at }
    if (key === 'finished') mine.finishedAt = value && typeof theirs.finishedAt === 'number' ? theirs.finishedAt : undefined
  }
}

/**
 * Takes a mark as finished that an older version made, which has no time: it is there, unless
 * the reader has taken one back here since the day it says the book was finished.
 */
function takeOldMark(mine: BookRecord, theirs: BookRecord): void {
  if (!theirs.finished || mine.finished || timeOf(theirs.edited, 'finished')) return
  const takenBack = timeOf(mine.edited, 'finished')
  if (!takenBack || timeOf(theirs, 'finishedAt') > takenBack) Object.assign(mine, { finished: true, finishedAt: theirs.finishedAt })
}

/** Takes the name a shelf was given on another PC later than here. */
function takeShelfChanges(mine: Collection, theirs: Collection): void {
  if (changeOf(theirs) > changeOf(mine)) mine.changedAt = changeOf(theirs)
  const renamedAt = timeOf(theirs, 'renamedAt')
  if (renamedAt > timeOf(mine, 'renamedAt') && typeof theirs.name === 'string' && theirs.name.trim()) Object.assign(mine, { name: theirs.name, renamedAt })
}

/**
 * This library's shelves, with those moved on another PC later than here where they stand there:
 * each after the one it follows there, or, the first there, before one that wasn't moved. (One
 * that was moved here since stands for no place there.)
 */
function takeMoves(mine: Collection[], theirs: Collection[]): Collection[] {
  const here = new Map(mine.map((c) => [c.id, timeOf(c, 'movedAt')]))
  const stands = (c: Collection): boolean => here.has(c.id) && timeOf(c, 'movedAt') >= here.get(c.id)!
  const moved = new Set(theirs.filter((c) => stands(c) && timeOf(c, 'movedAt') !== here.get(c.id)))
  let shelves = mine
  for (const shelf of moved) {
    const at = theirs.indexOf(shelf)
    const before = theirs.slice(0, at).reverse().find(stands)
    const after = theirs.slice(at + 1).find((c) => stands(c) && !moved.has(c))
    const own = shelves.find((c) => c.id === shelf.id)!
    const others = shelves.filter((c) => c !== own)
    const placeOf = (c: Collection): number => others.findIndex((x) => x.id === c.id)
    others.splice(before ? placeOf(before) + 1 : after ? placeOf(after) : 0, 0, { ...own, movedAt: shelf.movedAt })
    shelves = others
  }
  return shelves
}

/** When a file was last written, if it is there. */
function writtenAt(path: string): number | undefined {
  try {
    return statSync(path).mtimeMs
  } catch {
    return undefined
  }
}

/** A book's data as parsed from its file, with lists that hold only records. */
function bookDataFrom(value: unknown): BookData {
  const data = { ...EMPTY_BOOK_DATA(), ...(value as BookData) }
  data.annotations = data.annotations.filter((a) => !!a && typeof a === 'object')
  data.bookmarks = data.bookmarks.filter((b) => !!b && typeof b === 'object')
  const notNames = notNamesFrom(data.notNames)
  if (notNames) data.notNames = notNames
  else delete data.notNames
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
  'part',
  'locked'
]

/**
 * What of a book the reader writes or chooses, with the time of the last change in `edited`: what
 * each may be. The day it was finished is one thing with the mark.
 */
const EDITS = {
  title: 'string',
  author: 'string',
  publisher: 'string',
  language: 'string',
  description: 'string',
  album: 'string',
  part: 'string',
  wantToRead: 'boolean',
  finished: 'boolean'
} as const satisfies Partial<Record<keyof BookRecord, string>>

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

/**
 * Write JSON via a temp file + rename. On Windows the rename can fail with
 * EPERM/EBUSY while antivirus or the indexer holds the target, so retry and
 * finally fall back to copying over it. Never throws: returns why it failed, or null.
 * `changedAt`: the time the file is given as its last change, instead of now.
 */
function writeJsonSafe(path: string, json: string, changedAt = 0): SaveFailure | null {
  const tmp = `${path}.tmp`
  try {
    writeFileSync(tmp, json, 'utf8')
  } catch (err) {
    console.error('Failed to write', tmp, err)
    return saveFailureOf(errorCode(err))
  }
  try {
    if (changedAt) utimesSync(tmp, changedAt / 1000, changedAt / 1000)
  } catch (err) {
    console.warn('Could not set the time of', tmp, err)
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

function copyIfThere({ from, to }: FileToCopy): void {
  try {
    copyFileSync(from, to)
  } catch (err) {
    if (errorCode(err) !== 'ENOENT' || existsSync(from)) throw err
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
   * Nothing is written to the folder, not even a missing subfolder: a restore could
   * neither finish nor put the library back, and the next start tries again.
   */
  frozen?: boolean
  /** Where the conflicted copies in a synced library's folder that are read are written down (ConflictCopies). */
  seenCopies?: string
  /** how long after a conflicted copy has come it is read */
  copiesAfterMs?: number
}

/** How long a library.json held by another program is tried again at start-up. */
const READ_RETRY_MS = 5000
/**
 * How long after a conflicted copy has come it is read: the rest of what the cloud drive brings
 * comes with it, such as the removal of a book's file.
 */
const COPIES_AFTER_MS = 5000
/** How many copies are read at once: a PC that was away for long may find many. */
const COPIES_AT_ONCE = 10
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
/** Whether a string can be a book's id: what is kept by book is kept under it, so no name every object has (__proto__). */
const isBookId = (id: unknown): id is string => typeof id === 'string' && SAFE_BOOK_ID.test(id) && !(id in Object.prototype)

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
    isBookId(b.id) &&
    typeof b.fileName === 'string' &&
    isSafeFileName(b.fileName)
  )
}

function isCollection(value: unknown): value is Collection {
  const c = value as Collection
  return !!c && typeof c === 'object' && typeof c.id === 'string' && Array.isArray(c.bookIds)
}

function typographyObject(value: unknown): Typography | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const typography = { ...(value as Typography) }
  const font = storedFontKey(typography.fontFamily)
  if (font) typography.fontFamily = font
  else delete typography.fontFamily
  return typography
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
  const modes = ['paged', 'vertical', 'horizontal']
  if (!modes.includes(r.scrollMode as string)) out.scrollMode = 'paged'
  if (!modes.includes(r.pdfScrollMode as string)) delete out.pdfScrollMode
  if (typeof r.pdfTwoPages !== 'boolean') delete out.pdfTwoPages
  if (typeof r.fixedTwoPages !== 'boolean') delete out.fixedTwoPages
  if (!(typeof out.fontSize === 'number' && out.fontSize > 0)) out.fontSize = 100
  if (typeof out.cjkSpacing !== 'boolean') out.cjkSpacing = DEFAULT_READER_SETTINGS.cjkSpacing
  if (typeof out.whoIsThis !== 'boolean') out.whoIsThis = DEFAULT_READER_SETTINGS.whoIsThis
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

/** The settings about updates, and what the reader is asked, or told of, once. */
type Once = Pick<AppSettings, 'checkForUpdates' | 'dismissedUpdate' | 'ratingAsked' | 'peopleHinted'>

/** The update settings in `patch`, or the ones in `current` where `patch` has none that are valid. */
function updateSettingsFrom(patch: Partial<AppSettings>, current: Once): Once {
  return {
    checkForUpdates: typeof patch.checkForUpdates === 'boolean' ? patch.checkForUpdates : current.checkForUpdates,
    dismissedUpdate: typeof patch.dismissedUpdate === 'string' ? patch.dismissedUpdate : current.dismissedUpdate,
    ratingAsked: typeof patch.ratingAsked === 'boolean' ? patch.ratingAsked : current.ratingAsked,
    peopleHinted: typeof patch.peopleHinted === 'boolean' ? patch.peopleHinted : current.peopleHinted
  }
}

function emptyStats(): ReadingStats {
  return { days: {}, books: {}, hours: {} }
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const MONTH = /^\d{4}-\d{2}$/

/** The seconds of each day from a stored map; anything else is dropped. */
function daysMap(value: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (!value || typeof value !== 'object') return out
  for (const [day, n] of Object.entries(value)) if (DAY.test(day) && typeof n === 'number' && Number.isFinite(n) && n > 0) out[day] = n
  return out
}

/** Reading statistics from library.json, keeping only well-formed entries. */
export function parseStats(value: unknown): ReadingStats {
  const stats = emptyStats()
  if (!value || typeof value !== 'object') return stats
  const raw = value as Partial<Record<keyof ReadingStats, unknown>>
  stats.days = daysMap(raw.days)
  if (raw.books && typeof raw.books === 'object') {
    for (const [id, days] of Object.entries(raw.books)) {
      const map = daysMap(days)
      if (isBookId(id) && Object.keys(map).length) stats.books![id] = map
    }
  }
  if (raw.hours && typeof raw.hours === 'object') {
    for (const [month, hours] of Object.entries(raw.hours)) {
      if (MONTH.test(month) && Array.isArray(hours) && hours.length === 24) stats.hours![month] = hours.map((n) => (typeof n === 'number' && n > 0 ? n : 0))
    }
  }
  return stats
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
  /** books added that library.json doesn't have yet (importFilesNow) */
  private addedUnsaved: BookRecord[] = []
  /** books are being added: all of them are kept there until the last is in, saved or not */
  private adding = false
  /** a write of library.json for reading alone (READING_SAVE_MS) */
  private readingTimer: NodeJS.Timeout | null = null
  /** how far books are read, as not written yet: kept when another PC's library.json is taken */
  private pendingProgress = new Map<string, number>()
  private dataTimers = new Map<string, NodeJS.Timeout>()

  /** the interface language for a library that has none yet: the system's */
  private readonly defaultLanguage: Language
  private readonly backupDir: string | null
  /** the conflicted copies in the folder; null in a library that isn't synced */
  private readonly copies: ConflictCopies | null
  private readonly copiesAfterMs: number
  private readonly readRetryMs: number

  /**
   * library.json couldn't be read (or a damaged one couldn't be moved aside) at start-up:
   * it is never written this session, so nothing it holds is lost.
   */
  private readOnly = false
  private health: LibraryHealth = {}
  /** books whose data file couldn't be read: their data is never written this session */
  private bookDataIssues = new Map<string, BookDataIssue>()
  /** the library.json this library was read from at start-up, if it was */
  private loadedFrom: string | null = null
  /** called when the health of the library's files changes (a save fails or works again) */
  onHealthChange: (() => void) | null = null

  constructor(root: string, defaultLanguage: Language = DEFAULT_SETTINGS.language, options: LibraryStoreOptions = {}) {
    this.root = root
    this.defaultLanguage = defaultLanguage
    this.backupDir = options.backupDir ?? null
    this.copies = options.seenCopies ? new ConflictCopies(root, options.seenCopies) : null
    this.copiesAfterMs = options.copiesAfterMs ?? COPIES_AFTER_MS
    this.readRetryMs = options.readRetryMs ?? READ_RETRY_MS
    if (options.frozen) {
      this.closing = this.closed = this.readOnly = true
      this.readRetryMs = 0
    } else {
      for (const dir of [root, this.booksDir, this.coversDir, this.dataDir]) {
        if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
      }
    }
    this.state = this.load()
    if (this.readOnly && !options.frozen) this.health.readOnly = true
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
    const { readRecords, ...settings } = (parsed!.settings ?? {}) as Partial<AppSettings> & { readRecords?: unknown }
    return {
      version: 1,
      // Records are kept even if their file is missing so nothing is lost
      // silently; opening such a book shows an error and it can be removed.
      // (store-only entries from an earlier version have no file of their own: dropped)
      books: parsed!.books!
        .filter(isBookRecord)
        .filter((b) => !(b as { storeOnly?: boolean }).storeOnly)
        // (free-book samples are gone: a sample from 1.8 is a whole book now)
        .map(withoutSampleMark)
        // (a .txt that names no author was saved without one up to 1.10: its Edit info window failed)
        .map((b) => (typeof b.author === 'string' ? b : { ...b, author: '' })),
      collections: (Array.isArray(parsed!.collections) ? parsed!.collections : []).filter(isCollection),
      settings: mergeSettings(settings, this.defaultLanguage),
      stats: parseStats(parsed!.stats),
      removed: parseRemoved(parsed!.removed),
      readRecords: parseReadRecords(readRecords, isBookId, Date.now() - REMOVED_FOR_MS)
    }
  }

  /** The library as library.json has it (LibraryFile.readRecords). */
  private asFile(): object {
    const { readRecords, ...file } = this.state
    return readRecords && Object.keys(readRecords).length ? { ...file, settings: { ...file.settings, readRecords } } : file
  }

  /**
   * Remembers what the reader takes away (LibraryFile.removed). Put back, it is still known to
   * have been. `changed`: when it was last changed, by a PC whose clock is ahead perhaps.
   */
  private took(keys: string[], changed = 0): void {
    if (!this.shared) return
    const removed = (this.state.removed ??= {})
    for (const key of keys) removed[key] = laterThan(Math.max(timeOf(removed, key), changed))
  }

  /** Something removed on another PC since this one was synced last is put back. */
  private putBack(key: string): void {
    const at = timeOf(this.state.removed, key)
    if (at) this.state.removed = { ...this.state.removed, [key]: laterThan(at) }
  }

  /** Whether something was taken away here that a copy has: not if the copy knows of it (`knew`), and has it put back. */
  private wasTaken(key: string, knew: Record<string, number> = {}): boolean {
    return timeOf(this.state.removed, key) > timeOf(knew, key)
  }

  /**
   * This library was put in the place of `before` from a backup: what the backup has is put
   * back now, later than what was changed or taken away since. Another PC's conflicted copy,
   * which has it as it was before the restore, doesn't undo it.
   */
  restoredOver(before: LibraryStore): void {
    const { books, collections, removed } = before.state
    keepAsked(this.state.settings, before.state.settings)
    for (const { id, edited } of books) {
      const book = this.getBook(id)
      if (!book) continue
      for (const [key, kind] of Object.entries(EDITS) as [keyof typeof EDITS, string][]) {
        const at = timeOf(edited, key)
        if (at <= timeOf(book.edited, key)) continue
        // (what the backup's book has none of is said to be none)
        Object.assign(book, { [key]: book[key] ?? (kind === 'boolean' ? false : ''), edited: { ...book.edited, [key]: laterThan(at) } })
      }
    }
    for (const was of collections) {
      const shelf = this.state.collections.find((c) => c.id === was.id)
      if (shelf && timeOf(was, 'renamedAt') > timeOf(shelf, 'renamedAt')) shelf.renamedAt = shelf.changedAt = laterThan(changeOf(was))
      if (shelf && timeOf(was, 'movedAt') > timeOf(shelf, 'movedAt')) shelf.movedAt = laterThan(timeOf(was, 'movedAt'))
    }
    this.state.removed = Object.fromEntries(Object.entries(laterOf(removed, this.state.removed)).map(([key, at]) => [key, laterThan(at)]))
    const records = (this.state.readRecords ??= {})
    for (const [id, { at }] of Object.entries(before.state.readRecords ?? {})) {
      if (at > timeOf(records[id], 'at')) records[id] = { ...(records[id] ?? { out: true }), at: laterThan(at) }
    }
    this.scheduleSave()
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
        this.loadedFrom = read.text
        this.written.set(file, read.text)
        // the last good copy, for the day this one is damaged
        this.refreshCopy(`${file}.bak`, read.text, libraryBookCount)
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
  /** the day's copies are being made a little at a time (snapshotInTurns) */
  private snapshotting = false

  /**
   * Refreshes today's copy of library.json and of the changed data files, and keeps the
   * last seven days. Run when the app quits, and after saves (at most every two minutes).
   */
  snapshot(): void {
    atOnce(this.snapshotSteps())
  }

  /**
   * The same after a save, while the app goes on: the first of a day copies the data of every
   * book, which took seconds in a library of thousands. Quitting meanwhile does the rest.
   */
  private async snapshotInTurns(): Promise<void> {
    if (this.snapshotting) return
    this.snapshotting = true
    await inTurns(this.snapshotSteps())
    this.snapshotting = false
  }

  private *snapshotSteps(): Generator<void> {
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
        yield
        // (the library was closed meanwhile: a restore replaces its folder)
        if (this.closed) return
        const from = join(this.dataDir, name)
        const to = join(dir, 'data', name)
        try {
          // (a file merged, or brought by a sync client, has the time it was changed elsewhere)
          const { mtimeMs, ctimeMs } = statSync(from)
          if (Math.max(mtimeMs, ctimeMs) <= statSync(to).mtimeMs) continue
        } catch {
          // no copy yet today
        }
        const data = readTextFile(from)
        if (data.kind === 'ok' && isBookDataShape(parseJson(data.text))) this.refreshCopy(to, data.text, bookDataItemCount)
      }
      for (const old of backupsToPrune(this.backupDays(), BACKUP_DAYS)) {
        const data = join(this.backupDir, old, 'data')
        for (const name of existsSync(data) ? readdirSync(data) : []) {
          yield
          rmSync(join(data, name), { recursive: true, force: true })
        }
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
    this.saveTimer = setTimeout(() => this.flushLibrary(), 250)
  }

  /** Schedules a write of library.json for a change only of reading: within READING_SAVE_MS, not each time. */
  private scheduleReadingSave(): void {
    // (a write already waiting takes it along)
    if (this.closed || this.saveTimer || this.readingTimer) return
    this.readingTimer = setTimeout(() => this.flushReading(), READING_SAVE_MS)
  }

  /**
   * Another PC's library.json that has come and isn't told of yet (watchExternalChanges waits
   * a moment), taken in before what only follows from reading is saved, or all of it as the
   * app quits: written over it, how long a book was read took away what the other PC had just
   * done. (An edit made here that waits is still written over it: reloadLibrary.)
   */
  takeWhatCame(): void {
    // (what couldn't be saved must be)
    if (!this.shared || this.saveFailures.has(this.libraryFile)) return
    if (this.reloadLibrary()) this.onExternalChange?.({ library: true })
  }

  /**
   * Another PC's library.json that came as an edit made here waited, and is about to be written
   * over: what it added to the one this PC knew is kept. (What that one had and this library
   * hasn't was deleted here.)
   */
  private keepWhatCame(): void {
    if (!this.shared) return
    const read = readTextFile(this.libraryFile)
    const known = this.written.get(this.libraryFile)
    if (read.kind !== 'ok' || read.text === known) return
    // (none was there when this PC looked: all of it is new)
    const [theirs, base] = [this.libraryFromText(read.text), known === undefined ? this.emptyLibrary() : this.libraryFromText(known)]
    if (!theirs || !base) return
    const [knownBooks, myBooks] = [base.books, this.state.books].map((books) => new Set(books.map((b) => b.id)))
    const shelves = new Map(base.collections.map((c) => [c.id, c]))
    const added: LibraryFile = {
      ...theirs,
      // (of one that is here too, what was changed later there)
      books: theirs.books.filter((b) => !knownBooks.has(b.id) || myBooks.has(b.id)),
      collections: theirs.collections.flatMap((c) => {
        const was = shelves.get(c.id)
        if (!was) return c
        return this.state.collections.some((mine) => mine.id === c.id) ? { ...c, bookIds: c.bookIds.filter((id) => !was.bookIds.includes(id)) } : []
      })
    }
    const before = JSON.stringify(this.state)
    const told = new Set<string>()
    this.noteFinished(theirs.books.filter((b) => knownBooks.has(b.id) && !myBooks.has(b.id)), theirs.readRecords)
    this.addFrom(added, { told, anyway: true })
    if (JSON.stringify(this.state) !== before) this.onExternalChange?.({ library: true })
    for (const bookId of told) this.onExternalChange?.({ library: false, bookId })
  }

  /**
   * The same for a book's data: the highlights and bookmarks made, changed or deleted on the
   * other PC as a change made here waited, and a later place.
   */
  private keepNotesThatCame(id: string): void {
    const file = join(this.dataDir, `${id}.json`)
    const known = this.written.get(file)
    const read = this.shared ? readTextFile(file) : null
    if (read?.kind !== 'ok' || read.text === known) return
    const [theirs, base] = [parseJson(read.text), parseJson(known ?? '{}')].map((data) => (isBookDataShape(data) ? bookDataFrom(data) : null))
    if (!theirs || !base) return
    const mine = this.getBookData(id)
    const { location, progress, placeAt, readAloud, removedNotes, notNames } = theirs
    const deleted = ({ id }: { id: string }): boolean => timeOf(removedNotes, id) > timeOf(mine.removedNotes, id)
    const notes = {
      annotations: notesSince(base.annotations, mine.annotations, theirs.annotations, deleted),
      bookmarks: notesSince(base.bookmarks, mine.bookmarks, theirs.bookmarks, deleted)
    }
    const both = mergeBookData({ ...mine, ...notes }, { ...EMPTY_BOOK_DATA(), location, progress, placeAt, readAloud, notNames }, false, true)
    if (removedNotes) both.removedNotes = laterOf(mine.removedNotes, removedNotes)
    if (JSON.stringify(both) === JSON.stringify(mine)) return
    this.bookData.set(id, both)
    if (both.location !== mine.location && typeof both.progress === 'number') this.updateProgress(id, both.progress)
    this.onExternalChange?.({ library: false, bookId: id })
  }

  /** Writes library.json now if a change waits for it (a reader window closed: its place, its size), or couldn't be written. */
  flushReading(): void {
    if (!this.readingTimer && !this.saveTimer && !this.saveFailures.has(this.libraryFile)) return
    this.takeWhatCame()
    this.flushLibrary()
  }

  flushLibrary(): void {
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
    this.keepWhatCame()
    // what isn't written yet is kept over another PC's library.json until it is
    if (!this.writeJson(this.libraryFile, this.asFile())) return
    this.pendingProgress.clear()
    if (!this.adding) this.addedUnsaved = []
  }

  /** Tries the saves again (after the reader freed space, say); true when everything was saved. */
  retrySave(): boolean {
    this.flushAll()
    // (one that can't be written this session, or was removed since, is no failure to show)
    for (const id of this.unsavedBooks()) {
      if (!this.bookData.has(id) || !this.getBook(id) || this.bookDataIssues.has(id)) this.setSaveFailure(join(this.dataDir, `${id}.json`), null)
    }
    return !this.health.saveFailure
  }

  /** The books whose data couldn't be saved the last time. */
  private unsavedBooks(): string[] {
    return [...this.saveFailures.keys()].filter((path) => path !== this.libraryFile).map((path) => basename(path, '.json'))
  }

  /** JSON this process last wrote to each file, or read in a book's, so the sync watcher tells another PC's. */
  private written = new Map<string, string>()
  private watcher: FSWatcher | null = null
  /** other PCs write to this library too, also once it is no longer watched (the app quits, the library moves) */
  private shared = false
  private onExternalChange: ((change: { library: boolean; bookId?: string }) => void) | undefined
  private watchTimers = new Map<string, NodeJS.Timeout>()

  private writeJson(path: string, data: unknown): boolean {
    if (this.closed) return false
    const json = JSON.stringify(data)
    const before = this.written.get(path)
    this.written.set(path, json)
    const failure = writeJsonSafe(path, json)
    if (failure && before === undefined) this.written.delete(path)
    else if (failure) this.written.set(path, before!)
    this.setSaveFailure(path, failure)
    if (!failure && Date.now() - this.snapshotAt > SNAPSHOT_EVERY_MS) void this.snapshotInTurns()
    return !failure
  }

  /**
   * Live sync for a library kept in a cloud folder (OneDrive, Dropbox…): when
   * another PC changes library.json or a book's data file, reload it.
   * Pending local edits win (they are written right after and reach the other PC).
   */
  watchExternalChanges(onChange: (change: { library: boolean; bookId?: string }) => void): void {
    if (this.watcher) return
    this.shared = true
    this.onExternalChange = onChange
    try {
      this.watcher = watch(this.root, { recursive: true }, (_event, name) => {
        if (!name) return
        const rel = String(name).replace(/\\/g, '/')
        if (conflictCopyOf(rel.replace(/^data\//, '')) || (this.copiesWait && /^(books\/|data\/|library\.json$)/.test(rel))) this.readCopiesSoon()
        const bookData = /^data\/([\w-]+)\.json$/.exec(rel)
        if (rel !== 'library.json' && !bookData) return
        const prev = this.watchTimers.get(rel)
        if (prev) clearTimeout(prev)
        this.watchTimers.set(
          rel,
          setTimeout(() => {
            this.watchTimers.delete(rel)
            if (bookData) {
              if (this.reloadBookData(bookData[1])) onChange({ library: false, bookId: bookData[1] })
            } else if (this.reloadLibrary()) {
              onChange({ library: true })
            }
          }, 300)
        )
      })
    } catch (err) {
      console.error('Cannot watch library folder', err)
    }
  }

  /** a copy holds a book whose file, or data whose book, hasn't come yet */
  private copiesWait = false
  /** the copies that wait: read after the others */
  private waited = new Set<string>()
  private copiesFrom = 0

  /** Reads the conflicted copies there are, or that have just come, in a moment: never sooner than asked before. */
  readCopiesSoon(afterMs = this.copiesAfterMs): void {
    if (!this.copies || !this.watcher) return
    this.copiesFrom = Math.max(this.copiesFrom, Date.now() + afterMs)
    clearTimeout(this.watchTimers.get('copies'))
    this.watchTimers.set(
      'copies',
      setTimeout(() => {
        this.watchTimers.delete('copies')
        this.takeConflictCopies()
      }, this.copiesFrom - Date.now())
    )
  }

  /**
   * Adds what only a conflicted copy holds (conflictCopyOf): books, whose file is there,
   * collections, marks as finished, reading time, highlights and bookmarks. What is here is
   * changed for it only where it was changed later on the other PC, which the times of the
   * changes tell (BookRecord.edited, Collection.renamedAt, BookData.placeAt).
   * What was taken away here isn't added again (LibraryFile.removed, BookData.removedNotes).
   */
  takeConflictCopies(): void {
    const { copies } = this
    if (!copies || !this.watcher || this.readOnly || this.closed) return
    let paths: string[]
    try {
      // (library.json's first: they bring the books that data is of)
      paths = [...readdirSync(this.root), ...readdirSync(this.dataDir).map((name) => `data/${name}`)].filter((path) => conflictCopyOf(basename(path)))
    } catch (err) {
      console.warn('Cannot look for conflicted copies', err)
      return
    }
    this.copiesWait = false
    const fresh = copies.fresh(paths)
    const unread = fresh.filter((path) => !this.waited.has(path))
    // (those that wait take turns, after the others)
    const now = [...unread, ...[...this.waited].filter((path) => fresh.includes(path))].slice(0, COPIES_AT_ONCE)
    this.waited = new Set([...this.waited].filter((path) => fresh.includes(path) && !now.includes(path)))
    if (!now.length) return
    this.takeWhatCame()
    const before = JSON.stringify(this.state)
    const told = new Set<string>()
    /** what is left of a copy that is taken but for a few books */
    const rests = new Map<string, string>()
    const taken = now.filter((path) => {
      try {
        if (this.takeCopy(path, told, rests)) return true
        this.waited.add(path)
      } catch (err) {
        console.warn('Could not take what a conflicted copy holds', path, err)
        copies.leave(path)
      }
      return false
    })
    if (JSON.stringify(this.state) !== before) {
      this.flushLibrary()
      this.onExternalChange?.({ library: true })
    }
    for (const bookId of told) this.onExternalChange?.({ library: false, bookId })
    // (not saved, it is all taken again)
    if (!this.saveFailures.has(this.libraryFile)) {
      for (const path of taken) {
        const rest = rests.get(path)
        if (rest && writeJsonSafe(join(this.root, restOf(this.root, path)), rest)) continue
        this.copiesWait ||= !!rest
        copies.putAway(path)
      }
    }
    copies.save()
    if (unread.length > COPIES_AT_ONCE) this.readCopiesSoon()
  }

  /** Takes what a copy holds; false when it is to be read again: it isn't whole, or waits for a file. */
  private takeCopy(path: string, told: Set<string>, rests: Map<string, string>): boolean {
    const copies = this.copies!
    const file = join(this.root, path)
    const read = readTextFile(file)
    if (read.kind !== 'ok') return false
    const value = parseJson(read.text)
    const of = conflictCopyOf(basename(path))
    const waits = (): boolean => {
      if (copies.ageOf(path) > WAITS_FOR_MS) return true
      this.copiesWait = true
      return false
    }
    if (nestedTooDeep(value)) throw new Error('It holds more than a library does')
    if (of && of !== 'library') {
      if (!isBookDataShape(value)) {
        copies.leave(path)
        return false
      }
      return this.getBook(of.id) && this.addNotes(of.id, file, true, told) ? true : waits()
    }
    const copy = this.libraryFromText(read.text)
    if (!copy) {
      copies.leave(path)
      return false
    }
    // what is left of a copy that was taken but for these books, and the notes of those
    const { rest } = value as { rest?: { notesOf: string[] } }
    if (!rest) this.dropRemoved(copy)
    const left = this.addFrom(copy, { told, rest })
    if (!left.books.length && !left.notesOf.length) return true
    if (rest) return waits()
    const missing = new Set([...left.books, ...left.notesOf])
    const json: LibraryFile & { rest: { notesOf: string[] } } = {
      ...copy,
      books: copy.books.filter((b) => missing.has(b.id)),
      collections: copy.collections.map((c) => ({ ...c, bookIds: c.bookIds.filter((id) => left.books.includes(id)) })).filter((c) => c.bookIds.length),
      stats: { days: {}, hours: {}, books: Object.fromEntries(Object.entries(copy.stats.books ?? {}).filter(([id]) => left.books.includes(id))) },
      readRecords: undefined,
      rest: { notesOf: left.notesOf }
    }
    rests.set(path, JSON.stringify(json))
    return true
  }

  /**
   * Drops what the copy's PC took away later than it was changed here: shelves, and the books
   * whose files are gone with them, which could not be opened.
   */
  private dropRemoved(copy: LibraryFile): void {
    const shelves = new Set(copy.collections.map((c) => c.id))
    this.state.collections = this.state.collections.filter((c) => {
      const at = timeOf(copy.removed, c.id)
      // (known of here too, it is gone but for a library.json that came with it: as with the books)
      if (shelves.has(c.id) || at <= changeOf(c) || at < timeOf(this.state.removed, c.id)) return true
      this.state.removed = { ...this.state.removed, [c.id]: at }
      return false
    })
    const there = new Set(copy.books.map((b) => b.id))
    const gone = new Set(
      Object.keys(copy.removed ?? {}).filter((id) => {
        const book = there.has(id) ? undefined : this.getBook(id)
        // (as this library knows of too, but for one put back since: restored from a backup, say)
        const known = timeOf(copy.removed, id) >= timeOf(this.state.removed, id)
        return !!book?.fileName && known && !existsSync(join(this.booksDir, book.fileName))
      })
    )
    if (!gone.size) return
    this.noteFinished(this.state.books.filter((b) => gone.has(b.id)), copy.readRecords)
    this.state.books = this.state.books.filter((b) => !gone.has(b.id))
    for (const c of this.state.collections) c.bookIds = c.bookIds.filter((id) => !gone.has(id))
    for (const id of gone) if (!this.onRecord(id) && !isOnRecord(copy.readRecords, id)) delete this.state.stats.books?.[id]
    this.state.removed = laterOf(this.state.removed, Object.fromEntries([...gone].map((id) => [id, timeOf(copy.removed, id)])))
  }

  /**
   * Adds what another library.json holds. Returns the ids of the books whose file isn't there,
   * which aren't added (but `anyway`), and of those this library has under another id, whose
   * notes can't be read (yet). `rest`: it is what was left of a copy, of which nothing else is
   * taken a second time. `told`: the books whose data has changed.
   */
  private addFrom(
    copy: LibraryFile,
    { told, rest, anyway }: { told: Set<string>; rest?: { notesOf: string[] }; anyway?: boolean }
  ): { books: string[]; notesOf: string[] } {
    const left = { books: [] as string[], notesOf: [] as string[] }
    const idMap = new Map<string, string>()
    /** books it has that were removed here */
    const taken: BookRecord[] = []
    keepAsked(this.state.settings, copy.settings)
    this.state.readRecords = bothRecords(this.state.readRecords, copy.readRecords)
    for (const book of copy.books) {
      const mine = this.ownOf(book)
      if (!mine) {
        if (this.wasTaken(book.id, copy.removed)) taken.push(book)
        if (this.wasTaken(book.id, copy.removed) || rest?.notesOf.includes(book.id)) continue
        if (!anyway && book.fileName && !existsSync(join(this.booksDir, book.fileName))) {
          left.books.push(book.id)
          continue
        }
        this.state.books.push({ ...book })
        // (dropped a moment ago, with another PC's library.json: a change made in it waits)
        if (this.bookData.has(book.id)) this.scheduleDataSave(book.id)
      } else {
        if (!rest) takeEdits(mine, book)
        // (of these two it is known which is the later)
        if (!rest && Number(book.lastOpenedAt) > (mine.lastOpenedAt ?? 0)) {
          mine.lastOpenedAt = Number(book.lastOpenedAt)
          const progress = this.progressKnown(mine.id) ?? book.progress
          if (progress >= 0 && progress <= 1) mine.progress = progress
        }
        if (!rest) takeOldMark(mine, book)
        // the same book added on both PCs: under the id it has there it has data of its own
        if (mine.id !== book.id && !this.addNotes(mine.id, join(this.dataDir, `${book.id}.json`), mine.hash === book.hash, told)) left.notesOf.push(book.id)
      }
      idMap.set(book.id, mine?.id ?? book.id)
    }
    this.noteFinished(taken)
    for (const c of copy.collections) {
      const ids = c.bookIds.map((id) => idMap.get(id) ?? (anyway ? this.getBook(id)?.id : undefined)).filter((id): id is string => !!id)
      const mine = this.state.collections.find((x) => x.id === c.id)
      if (mine) {
        takeShelfChanges(mine, c)
        mine.bookIds = [...new Set([...mine.bookIds, ...ids.filter((id) => !this.wasTaken(`${c.id} ${id}`, copy.removed))])]
      } else if (!rest && (!this.wasTaken(c.id, copy.removed) || changeOf(c) > timeOf(this.state.removed, c.id))) {
        // (one deleted here, but changed after that on the other PC, is still in use there; one
        // that was put back there is known here to have been from now on)
        this.state.collections.push({ ...c, bookIds: ids, movedAt: undefined })
        const at = timeOf(copy.removed, c.id)
        if (at) this.state.removed = laterOf(this.state.removed, { [c.id]: at })
      }
    }
    this.state.collections = takeMoves(this.state.collections, copy.collections)
    mergeStats(this.state.stats, copy.stats, (id) => this.onRecord(id) ?? idMap.get(id))
    return left
  }

  /** Adds the highlights and bookmarks of another file of a book's data to its own; false when they can't be, now. */
  private addNotes(id: string, path: string, sameFile: boolean, told: Set<string>): boolean {
    const read = readTextFile(path)
    const theirs = read.kind === 'ok' ? parseJson(read.text) : undefined
    if (!isBookDataShape(theirs)) return false
    // (what another PC has saved since comes first)
    if (this.reloadBookData(id)) told.add(id)
    const mine = this.getBookData(id)
    if (this.bookDataIssues.has(id)) return false
    const { removedNotes: knew, ...copy } = bookDataFrom(theirs)
    // (not one deleted here, unless the copy knows of that and has it back, or it was written in since)
    const kept = (n: Annotation | BookData['bookmarks'][number]): boolean => {
      const at = timeOf(mine.removedNotes, n.id)
      return at <= timeOf(knew, n.id) || ((n as Annotation).updatedAt ?? 0) > at
    }
    const both = mergeBookData(mine, { ...copy, annotations: copy.annotations.filter(kept), bookmarks: copy.bookmarks.filter(kept) }, false, sameFile)
    if (JSON.stringify(both) === JSON.stringify(mine)) return true
    this.bookData.set(id, both)
    told.add(id)
    const book = this.getBook(id)
    if (book && typeof both.progress === 'number') book.progress = Math.min(1, Math.max(0, both.progress))
    this.scheduleDataSave(id)
    this.flushBookData(id)
    return !this.saveFailures.has(join(this.dataDir, `${id}.json`))
  }

  stopWatching(): void {
    this.watcher?.close()
    this.watcher = null
    for (const timer of this.watchTimers.values()) clearTimeout(timer)
    this.watchTimers.clear()
  }

  /** How far a book was read here, as it waits to be written, or as its own data says if that is known. */
  private progressKnown(id: string): number | undefined {
    return this.pendingProgress.get(id) ?? this.bookData.get(id)?.progress
  }

  /** Re-reads library.json after an external change; false when nothing changed. */
  reloadLibrary(): boolean {
    // (an edit made here waits to be written, or couldn't be: it is written with what has come, see keepWhatCame)
    if (this.saveTimer || this.saveFailures.has(this.libraryFile)) return false
    let json: string
    try {
      json = readFileSync(this.libraryFile, 'utf8')
    } catch {
      return false
    }
    if (json === this.written.get(this.libraryFile)) return false
    const next = this.libraryFromText(json)
    if (!next) return false
    // nor are books being added here, a whole folder of them say (unless they were added there too)
    for (const book of this.addedUnsaved) {
      if (!next.books.some((b) => b.id === book.id || b.hash === book.hash)) next.books.push(book)
    }
    // reading time from either PC is never lost, nor what either took away
    mergeStats(next.stats, this.state.stats)
    const there = new Set(next.books.map((b) => b.id))
    const gone = this.state.books.filter((b) => !there.has(b.id) && timeOf(next.removed, b.id) > timeOf(this.state.removed, b.id))
    next.removed = laterOf(this.state.removed, next.removed)
    next.readRecords = bothRecords(this.state.readRecords, next.readRecords)
    // nor where a shelf was moved to here, when an older version, which knows nothing of that, has
    // saved them as they stood before
    next.collections = takeMoves(next.collections, this.state.collections)
    keepAsked(next.settings, this.state.settings)
    // nor how far a book was read here, waiting to be written; one whose own data is known is
    // read as far as that says (another PC's library.json can be older than it)
    for (const book of next.books) {
      const progress = this.progressKnown(book.id)
      if (typeof progress === 'number') book.progress = Math.min(1, Math.max(0, progress))
    }
    this.state = next
    this.noteFinished(gone)
    this.written.set(this.libraryFile, json)
    if (this.readOnly && this.health.problem === 'unreadable') {
      // the file that couldn't be read at start-up has been read now: saving is safe again
      this.readOnly = false
      this.health = this.health.saveFailure ? { saveFailure: this.health.saveFailure } : {}
      this.onHealthChange?.()
    }
    return true
  }

  /** Takes the data of a book changed by another PC; false when nothing changed. */
  reloadBookData(id: string): boolean {
    const book = this.getBook(id)
    const file = join(this.dataDir, `${id}.json`)
    // (a change made here waits to be written)
    if (!book || this.dataTimers.has(id)) return false
    if (this.saveFailures.has(file) && this.bookData.has(id)) {
      if (!this.mergeUnsaved(id)) return false
      this.scheduleDataSave(id)
    } else {
      let json: string
      try {
        json = readFileSync(file, 'utf8')
      } catch {
        return false
      }
      if (json === this.written.get(file)) return false
      this.written.set(file, json)
      const said = this.bookData.get(id)?.notNames
      this.bookData.delete(id)
      // (an older version saves the book with the names it knew of as it read it: none said since is lost to that)
      const data = this.getBookData(id)
      const notNames = laterNotNames(data.notNames, said)
      if (JSON.stringify(notNames) !== JSON.stringify(data.notNames)) {
        data.notNames = notNames
        this.scheduleDataSave(id)
      }
    }
    const { progress } = this.getBookData(id)
    if (typeof progress === 'number') book.progress = Math.min(1, Math.max(0, progress))
    return true
  }

  /** When each book's data was last changed here. */
  private dataChangedAt = new Map<string, number>()

  /**
   * A book's data that couldn't be saved, with what another PC has written to its file since:
   * the highlights of both. Written whole over the file, it took away what the other PC had
   * made, for as long as the save had been waiting. False when the file is as it was.
   */
  private mergeUnsaved(id: string): boolean {
    const file = join(this.dataDir, `${id}.json`)
    const read = readTextFile(file)
    if (read.kind !== 'ok' || read.text === this.written.get(file)) return false
    const theirs = parseJson(read.text)
    // (half of a file on its way: the rest is told of too)
    if (!isBookDataShape(theirs)) return false
    let theirsNewer = false
    try {
      theirsNewer = statSync(file).mtimeMs > (this.dataChangedAt.get(id) ?? 0)
    } catch {
      // gone again
    }
    this.written.set(file, read.text)
    this.bookData.set(id, mergeBookData(this.getBookData(id), bookDataFrom(theirs), theirsNewer, true))
    return true
  }

  /**
   * Merges another library folder into this one (turning sync on).
   * Books missing here are copied with their cover and data; a book on both
   * sides (same id, file hash or store source) keeps the more recently opened
   * record, but what the reader changed of it as it was changed last (BookRecord.edited), a
   * mark as finished on either (takeOldMark), and the highlights of both (mergeBookData).
   * Collections are united and daily reading time keeps the larger value. Returns the number of books added.
   * Throws when either library, or a book's data, can't be read or written: nothing was
   * lost on either side, and it can be merged again. `ahead`: book files copied before it
   * (filesToTake).
   */
  mergeFrom(otherRoot: string, options: { takeSettings: boolean; ahead?: CopiedAhead }): number {
    const added = atOnce(this.mergeSteps(otherRoot, options))
    this.saveMerged()
    return added
  }

  /** The same a book at a time, not saved yet (saveMerged). */
  *mergeSteps(otherRoot: string, options: { takeSettings: boolean; ahead?: CopiedAhead }): Generator<void, number> {
    const otherFile = join(otherRoot, 'library.json')
    const other = this.parseLibrary(otherFile)
    if (!other) {
      if (existsSync(otherFile)) throw new Error(`Cannot read ${otherFile}`)
      return 0
    }
    const idMap = new Map<string, string>()
    let added = 0
    for (const book of other.books) {
      yield
      const mine = this.ownOf(book)
      const otherData = join(otherRoot, 'data', `${book.id}.json`)
      const otherCover = join(otherRoot, 'covers', `${book.id}.jpg`)
      const file = this.fileToTake(otherRoot, book, mine)
      // (missing there too: the book keeps its record and its highlights, as it did there)
      if (file && !options.ahead?.take(file)) copyIfThere(file)
      if (mine) {
        idMap.set(book.id, mine.id)
        const was = { ...mine }
        const openedLater = (book.lastOpenedAt ?? 0) > (mine.lastOpenedAt ?? 0)
        if (openedLater) {
          // reading state from the other side; this side's file, id and cover stay
          const { id: _id, fileName: _f, hash: _h, hasCover: _c, coverVersion: _v, ...rest } = book
          Object.assign(mine, rest, { edited: book.edited, finishedAt: book.finishedAt })
        }
        takeEdits(mine, openedLater ? was : book)
        // (finished on either side: opened again since on the other, it is no less read)
        for (const side of [was, book]) takeOldMark(mine, side)
        const { progress } = this.takeBookData(mine.id, otherData, mine.hash === book.hash) ?? this.getBookData(mine.id)
        // (read as far as the place kept)
        if (typeof progress === 'number') mine.progress = Math.min(1, Math.max(0, progress))
        if (!mine.hasCover && book.hasCover && existsSync(otherCover)) {
          copyFileSync(otherCover, this.coverPath(mine.id))
          mine.hasCover = true
          mine.coverVersion = (mine.coverVersion ?? 0) + 1
        }
        continue
      }
      if (existsSync(otherCover)) copyFileSync(otherCover, this.coverPath(book.id))
      this.takeBookData(book.id, otherData, true)
      this.state.books.push({ ...book })
      this.putBack(book.id)
      idMap.set(book.id, book.id)
      added++
    }
    for (const c of other.collections) {
      const ids = c.bookIds.map((id) => idMap.get(id)).filter((id): id is string => !!id)
      const mine = this.state.collections.find((x) => x.id === c.id)
      if (mine) {
        takeShelfChanges(mine, c)
        mine.bookIds = [...new Set([...mine.bookIds, ...ids])]
      } else {
        this.state.collections.push({ ...c, bookIds: ids, movedAt: undefined })
        this.putBack(c.id)
      }
    }
    this.state.collections = takeMoves(this.state.collections, other.collections)
    this.state.readRecords = bothRecords(this.state.readRecords, other.readRecords)
    mergeStats(this.state.stats, other.stats, (id) => this.onRecord(id) ?? idMap.get(id))
    const { settings } = this.state
    if (options.takeSettings) this.state.settings = other.settings
    keepAsked(this.state.settings, options.takeSettings ? settings : other.settings)
    return added
  }

  /** Saves what was merged; throws when it can't be. */
  saveMerged(): void {
    this.flushLibrary()
    if (this.readOnly || this.health.saveFailure) throw new Error(`Cannot save ${this.libraryFile}`)
  }

  /** Whether library.json is another than this library was read from: another PC has saved it since (or is saving it). */
  changedSinceRead(): boolean {
    const now = readTextFile(this.libraryFile)
    return now.kind === 'unreadable' || (now.kind === 'ok' ? now.text : null) !== this.loadedFrom
  }

  /** The library as library.json holds it. */
  libraryText(): string {
    if (this.readOnly) throw new Error(`Cannot read ${this.libraryFile}`)
    return JSON.stringify(this.asFile())
  }

  /**
   * Puts the library (libraryText) into a copy of its folder, with what could not be saved in
   * its own: a cloud drive that is full is a reason to stop syncing.
   */
  saveInto(root: string, library: string): void {
    const write = (path: string, json: string): void => {
      const failure = writeJsonSafe(path, json)
      if (failure) throw new Error(`Cannot write ${path}: ${failure}`)
    }
    for (const id of this.unsavedBooks()) {
      const data = this.bookData.get(id)
      if (data && !this.bookDataIssues.has(id)) write(join(root, 'data', `${id}.json`), JSON.stringify(data))
    }
    write(join(root, 'library.json'), library)
  }

  /** This library's record of another's book: the same id, file or store source. */
  private ownOf(book: BookRecord): BookRecord | undefined {
    return (
      this.getBook(book.id) ??
      this.state.books.find((b) => (!!b.hash && b.hash === book.hash) || (!!b.source && b.source === book.source))
    )
  }

  /** Where the file of another library's book goes: one this library has no such book of, or has it without its file. */
  private fileToTake(otherRoot: string, book: BookRecord, mine = this.ownOf(book)): FileToCopy | null {
    if (!book.fileName) return null
    const from = join(otherRoot, 'books', book.fileName)
    if (!mine) return { from, to: join(this.booksDir, book.fileName) }
    if (!mine.fileName || !mine.hash || mine.hash !== book.hash) return null
    const to = join(this.booksDir, mine.fileName)
    return existsSync(to) ? null : { from, to }
  }

  /** The book files a merge of another library (mergeSteps) copies, to be copied before it. */
  *filesToTake(otherRoot: string): Generator<void, FileToCopy[]> {
    const files: FileToCopy[] = []
    for (const book of this.parseLibrary(join(otherRoot, 'library.json'))?.books ?? []) {
      yield
      const file = this.fileToTake(otherRoot, book)
      if (file) files.push(file)
    }
    return files
  }

  /**
   * Another library's data of a book, taken into this one's (mergeBookData). A file that can't
   * be read, on either side, or written here is an error: with sync on, the reader would find
   * highlights missing. Returns the book's data as it is now, unless there was none to take.
   */
  private takeBookData(id: string, from: string, sameFile: boolean): BookData | undefined {
    let read = readTextFile(from)
    // missing or damaged: its last good copy, as its own library shows the book
    if (read.kind === 'missing' || (read.kind === 'ok' && !isBookDataShape(parseJson(read.text)))) read = readTextFile(`${from}.bak`)
    if (read.kind === 'unreadable') throw new Error(`Cannot read ${from}: ${read.code}`)
    const theirs = read.kind === 'ok' ? parseJson(read.text) : undefined
    if (read.kind === 'missing' || !isBookDataShape(theirs)) return undefined
    const file = join(this.dataDir, `${id}.json`)
    const [here, there] = [writtenAt(file) ?? 0, writtenAt(from) ?? writtenAt(`${from}.bak`) ?? 0]
    let json = read.text
    let data = bookDataFrom(theirs)
    if (existsSync(file) || existsSync(`${file}.bak`)) {
      // (this also keeps the last good copy of it, and moves a damaged one aside)
      const mine = this.readBookData(id)
      const issue = this.bookDataIssues.get(id)
      if (issue && !issue.keptAs) throw new Error(`Cannot read ${file}`)
      this.bookDataIssues.delete(id)
      this.bookData.delete(id)
      data = mergeBookData(mine, data, there > here, sameFile, [here, there])
      json = JSON.stringify(data)
      if (json === JSON.stringify(mine)) return data
    }
    // with the time it was last changed by the reader, not by this merge: the place in it is
    // compared by that time with the next PC's
    const failure = writeJsonSafe(file, json, Math.max(here, there))
    if (failure) throw new Error(`Cannot write ${file}: ${failure}`)
    return data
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
    this.saveAll()
    this.snapshot()
  }

  /** Writes all that waits to be written (flushAll makes the day's copies too). */
  saveAll(): void {
    // book data first: it holds the most recent edits (position, highlights)
    for (const id of new Set([...this.dataTimers.keys(), ...this.unsavedBooks()])) this.flushBookData(id)
    this.takeWhatCame()
    this.flushLibrary()
  }

  userName = ''

  getState(): LibraryState {
    return {
      books: this.state.books,
      removedRead: removedRead(this.state.readRecords, this.state.books),
      collections: this.state.collections,
      settings: this.state.settings,
      stats: this.state.stats,
      userName: this.userName
    }
  }

  // ---- reading statistics -------------------------------------------------

  /** Adds reading (or listening) time to the day, the hour of the day and, when known, the book. */
  addReadingTime(seconds: number, date = new Date(), bookId?: string): void {
    if (!(seconds > 0) || seconds > 3600) return
    const add = Math.round(seconds)
    const stats = this.state.stats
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
    return this.state.stats.days[dayKey(date)] ?? 0
  }

  /** Clears the reading time, and with it the records of books read and removed: their titles would stay. */
  clearStats(): void {
    this.state.stats = emptyStats()
    forgetAll(this.state.readRecords ?? {})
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

  /** Waits for the books being added. */
  async importsDone(): Promise<void> {
    await this.importChain
  }

  importFiles(paths: string[], as?: PicturesAs): Promise<ImportResult> {
    if (this.closing) return Promise.resolve({ added: [], duplicates: [], rejected: [] })
    const run = this.importChain.then(() => this.importFilesNow(paths, as))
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
    onCapped: () => void,
    as: PicturesAs | Ask
  ): Promise<(string | (FolderComic & { info?: string }))[]> {
    const files: (string | (FolderComic & { info?: string }))[] = []
    const ofPictures: { folder: string; pictures: Found[] }[] = []
    const infos: string[] = []
    for (const path of paths) {
      let folder = false
      try {
        folder = (await stat(path)).isDirectory()
      } catch (err) {
        // a file that isn't there or can't be reached: what it is decides what the reader is told
        // (a folder that was asked about may be gone by the time of the answer)
        reject(path, formatFromPath(path) || typeof as === 'string' ? fileErrorReason(errorCode(err)) : 'unsupported')
        continue
      }
      if (!folder) {
        // (a CBR may be a zip: what it is decides)
        if (formatFromPath(path) || isOtherComic(path)) files.push(path)
        else reject(path, refusalOf(path))
        continue
      }
      try {
        const found = await booksInFolder(path)
        // (pictures beside books are their covers; a note beside pictures is about them)
        const ofScans = isOfPictures(path, found.pictures.length, found.others)
        const books = found.files.map((file) => relative(path, file).replaceAll('\\', '/'))
        let comic = ofScans && books.every((file) => formatFromPath(file) === 'txt')
        if (comic) {
          const texts = await sizesOf(path, books)
          const pictures = await sizesOf(path, found.pictures)
          comic = areNotes(texts, pictures)
          if (comic) ofPictures.push({ folder: path, pictures })
        }
        if (comic) infos.push(...found.infos)
        else files.push(...found.files)
        if (ofScans && !comic && books.length) for (const beside of comicsBeside(books, found.pictures)) reject(join(path, beside), 'comicBeside')
        // a subfolder that can't be read is said so; the rest of the folder is still added
        for (const sub of found.unreadable) reject(sub.path, fileErrorReason(sub.code))
        if (!comic && !found.files.length && !found.unreadable.length) reject(path, found.pictures.length ? 'pictureFolder' : 'noBooks')
        if (found.capped) onCapped()
      } catch (err) {
        reject(path, fileErrorReason(errorCode(err)))
      }
    }
    if (ofPictures.length) {
      const plans = plansOf(ofPictures)
      // (one book of all of them is for folders from one place; from several, each place is what it looks like)
      const [plan] = plans
      const one = plans.length === 1 && !plan.plain && fits(plan.one)
      const comics = plans.length === 1 ? plan.apart : plans.flatMap((p) => (p.suggested === 'one' ? [p.one] : p.apart))
      const pictures = ofPictures.flatMap((of) => of.pictures)
      const bytes = pictures.reduce((sum, p) => sum + p.size, 0)
      if (typeof as === 'function' && (bytes > ASKED_BEFORE_COPYING || plans.some((p) => !p.plain))) {
        as({
          folders: ofPictures.map((of) => of.folder),
          names: plans.flatMap((p) => (p.plain ? p.apart : [p.one])).map((comic) => comic.title),
          pictures: pictures.length,
          bytes,
          apart: comics.map((comic) => comic.title),
          one,
          suggested: one ? plan.suggested : 'apart'
        })
      } else {
        for (const comic of as === 'one' && one ? [plan.one] : comics) {
          if (fits(comic)) files.push({ ...comic, info: infos.find((path) => dirname(path) === comic.folder) })
          else reject(comic.folder, 'picturesTooLarge')
        }
      }
    }
    return files
  }

  private async importFilesNow(paths: string[], as?: PicturesAs): Promise<ImportResult> {
    this.adding = true
    try {
      return await this.addFiles(paths, as)
    } finally {
      this.adding = false
    }
  }

  /**
   * The files to add, one at a time: of a zip of books that the reader chose, those in it, and
   * where each was. (One that is only in a folder they chose is passed over, as a folder of
   * downloads has many.) A folder of pictures is a comic, or several.
   */
  private async *filesToAdd(paths: string[], reject: (path: string, reason: ImportRejectReason) => void, onCapped: () => void, as: PicturesAs | Ask): AsyncGenerator<{ path: string; from: string }> {
    const refuse = (path: string, err: unknown): void => {
      console.error('Could not get a book ready to be added', path, err)
      reject(path, fileErrorReason(errorCode(err)))
    }
    for (const path of await this.bookFilesOf(paths, reject, onCapped, as)) {
      if (typeof path !== 'string') {
        const comic = await zipComic(path, path.info).catch((err) => refuse(path.folder, err))
        if (!comic) continue
        try {
          yield { path: comic.path, from: path.folder }
        } finally {
          await comic.remove()
        }
        continue
      }
      let zip: Awaited<ReturnType<typeof ZippedBooks.open>> = null
      try {
        if (paths.includes(path) && /\.zip$/i.test(path)) zip = await ZippedBooks.open(path, this.state.settings.language === 'zh-CN')
      } catch (err) {
        refuse(path, err)
        continue
      }
      if (!zip) yield { path, from: path }
      else if ('refused' in zip) reject(path, zip.refused)
      else {
        try {
          for (const book of zip.books) {
            const from = zip.from(book)
            if (!isReadable(book)) {
              reject(from, 'zipMethod')
              continue
            }
            // (one that is damaged takes none of the others with it)
            const taken = await zip.take(book).catch((err) => refuse(from, err))
            if (taken) yield { path: taken, from }
          }
        } finally {
          await zip.close()
        }
      }
    }
  }

  private async addFiles(paths: string[], as?: PicturesAs): Promise<ImportResult> {
    const result: ImportResult = { added: [], duplicates: [], rejected: [], reasons: {} }
    const reject = (path: string, reason: ImportRejectReason): void => {
      result.rejected.push(path)
      result.reasons![path] = reason
    }
    const capped = (): void => {
      result.limited = MAX_FOLDER_FILES
    }
    const ask = (question: PictureQuestion): void => {
      result.question = question
    }
    // zips in a folder that are no books: passed over without a word, as its other files are
    const passedOver: string[] = []
    for await (const { path, from } of this.filesToAdd(paths, reject, capped, as ?? ask)) {
      try {
        const info = await stat(path)
        if (!info.isFile()) {
          reject(from, 'unreadable')
          continue
        }
        // (a download that never came)
        if (!info.size) {
          reject(from, 'empty')
          continue
        }
        const kind = await bookKind(path)
        if ('refused' in kind) {
          if (paths.includes(path) || bookExtension(path) !== '.zip') reject(from, kind.refused)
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
          originalPath: from,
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
        if (await isLocked(path, format)) record.locked = true
        this.state.books.push(record)
        result.added.push(record)
        // a crash or a power cut in a long import loses at most the last few books
        this.addedUnsaved.push(record)
        if (result.added.length % SAVE_EVERY_FILES === 0) this.flushLibrary()
      } catch (err) {
        console.error('Import failed for', path, err)
        reject(from, fileErrorReason(errorCode(err)))
      }
    }
    // (a folder with nothing else in it had no books)
    if (!result.added.length && !result.duplicates.length && !result.rejected.length) {
      for (const path of paths) if (passedOver.some((zip) => zip.startsWith(path))) reject(path, 'noBooks')
    }
    // books added together stand in the order they came in (a folder's, by name), not the last
    // first: where the reader orders them, and by when they were added
    const orders = result.added.map((b) => b.order).sort((a, b) => a - b)
    const latest = result.added.at(-1)?.addedAt ?? 0
    result.added.forEach((b, i) => {
      const place = { order: orders[i], addedAt: latest - i }
      Object.assign(b, place)
      // (its record is another one once another PC's library.json has been taken in)
      const book = this.getBook(b.id)
      if (book) Object.assign(book, place)
    })
    this.adding = false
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
        const id = isBookId(stem) && !this.getBook(stem) ? stem : randomUUID()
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
    this.pendingProgress.set(id, book.progress)
    this.scheduleReadingSave()
    return book
  }

  updateBook(id: string, patch: Partial<BookRecord>): BookRecord | undefined {
    const book = this.getBook(id)
    if (!book) return undefined
    const wasFinished = book.finished
    for (const key of EDITABLE_BOOK_FIELDS) {
      if (!(key in patch)) continue
      const value = patch[key]
      // (a book always has these, if only as nothing: the windows show them as they are)
      if ((key === 'title' || key === 'author') && typeof value !== 'string') continue
      if (key === 'locked' && typeof value !== 'boolean') continue
      const longest = LONGEST_TEXT[key]
      // (a character of two halves is not cut in two)
      const kept = typeof value === 'string' && longest ? value.slice(0, longest).replace(/[\ud800-\udbff]$/, '') : value
      // (what is read from the book's file, as it is added, is no change of the reader's)
      const edit = key === 'finishedAt' ? 'finished' : key
      if (edit in EDITS && kept !== book[key] && !patch.metadataReady) changedNow(book, edit)
      ;(book as unknown as Record<string, unknown>)[key] = kept
    }
    if (typeof book.progress !== 'number' || !Number.isFinite(book.progress)) book.progress = 0
    book.progress = Math.min(1, Math.max(0, book.progress))
    if (patch.finished === true && !book.finishedAt) {
      book.finishedAt = Date.now()
      // (read before, and now here: it was marked already, and the day alone is the change)
      if (wasFinished) changedNow(book, 'finished')
    }
    if (patch.finished === false) book.finishedAt = undefined
    this.scheduleSave()
    return book
  }

  /**
   * Marks books as finished: today if they were read here (readHere), else as read before, which
   * has no day and counts in no year. Those marked already keep the day they have, unless the
   * reader says what they are (`as`).
   */
  markFinished(ids: string[], as?: keyof FinishedMarks): FinishedMarks {
    const marks: FinishedMarks = { today: [], before: [] }
    for (const id of ids) {
      const book = this.getBook(id)
      if (!book || (book.finished && (!as || (as === 'before' && !book.finishedAt)))) continue
      const when = as ?? (readHere(book, this.state.stats.books?.[id]) ? 'today' : 'before')
      Object.assign(book, { finished: true, finishedAt: when === 'today' ? Date.now() : undefined })
      changedNow(book, 'finished')
      marks[when].push(id)
    }
    this.scheduleSave()
    return marks
  }

  async removeBooks(ids: string[]): Promise<void> {
    if (this.closed) return
    const set = new Set(ids)
    const removed = this.state.books.filter((b) => set.has(b.id))
    this.state.books = this.state.books.filter((b) => !set.has(b.id))
    this.addedUnsaved = this.addedUnsaved.filter((b) => !set.has(b.id))
    for (const c of this.state.collections) c.bookIds = c.bookIds.filter((id) => !set.has(id))
    // a removed book takes its reading time with it, unless it was finished, now or before (the
    // same one can have come back): the review of that year tells of it. (The daily totals stay.)
    this.noteRemoved(removed)
    for (const { id } of removed) if (!this.onRecord(id)) delete this.state.stats.books?.[id]
    this.took(removed.map((b) => b.id))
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

  /** The id a book had that was read and removed, if it is on record: its reading time is kept under it. */
  private onRecord(id: string): string | undefined {
    return isOnRecord(this.state.readRecords, id) ? id : undefined
  }

  /** Notes books that go (read-records.ts). One that takes the place of a record has its reading time, where that is more. */
  private noteRemoved(books: BookRecord[]): void {
    const { stats } = this.state
    for (const { had, by } of noteRemoved((this.state.readRecords ??= {}), books)) {
      const days = stats.books?.[had]
      if (days) mergeStats(stats, { days: {}, books: { [by]: days } })
      delete stats.books?.[had]
    }
  }

  /**
   * The same of books that one PC has and another removed: those whose finished mark is later than
   * the note of them. `theirs`: the notes that come with them.
   */
  private noteFinished(books: BookRecord[], theirs: ReadRecords = {}): void {
    const noted = bothRecords(this.state.readRecords, theirs)
    this.noteRemoved(books.filter((book) => book.finished && book.finishedAt && markedAt(book) > timeOf(noted[book.id], 'at')))
  }

  /** The reader takes a book that was read and removed out of the count and the review. */
  forgetRead(id: string): void {
    for (const had of forget(this.state.readRecords ?? {}, id)) delete this.state.stats.books?.[had]
    this.scheduleSave()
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
    book.locked = (await isLocked(path, book.format)) || undefined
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
      c.renamedAt = c.changedAt = laterThan(changeOf(c))
      this.scheduleSave()
    }
  }

  deleteCollection(id: string): void {
    const shelf = this.state.collections.find((c) => c.id === id)
    this.state.collections = this.state.collections.filter((c) => c.id !== id)
    this.took([id], shelf && changeOf(shelf))
    this.scheduleSave()
  }

  /** Moves a collection to stand before another, or last. */
  moveCollection(id: string, before: string | null): void {
    const moved = movedBefore(this.state.collections, id, before)
    const c = moved.find((x) => x.id === id)
    if (!c || moved === this.state.collections) return
    c.movedAt = laterThan(timeOf(c, 'movedAt'))
    this.state.collections = moved
    this.scheduleSave()
  }

  addToCollection(collectionId: string, bookIds: string[]): void {
    const c = this.state.collections.find((x) => x.id === collectionId)
    if (!c) return
    for (const id of bookIds) if (!c.bookIds.includes(id) && this.getBook(id)) c.bookIds.push(id)
    c.changedAt = laterThan(changeOf(c))
    this.scheduleSave()
  }

  removeFromCollection(collectionId: string, bookIds: string[]): void {
    const c = this.state.collections.find((x) => x.id === collectionId)
    if (!c) return
    const set = new Set(bookIds)
    c.bookIds = c.bookIds.filter((id) => !set.has(id))
    c.changedAt = laterThan(changeOf(c))
    this.took(bookIds.map((id) => `${c.id} ${id}`))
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
    const data = this.readBookData(id)
    this.bookData.set(id, data)
    return data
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
        this.written.set(file, read.text)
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
    const sources: { name: string; data?: Buffer; file?: string }[] = [{ name: 'library.json', data: Buffer.from(JSON.stringify(this.asFile())) }]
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
    // (nothing new, as a book opens at the place it was left, or a window closes: nothing is
    // written, over what another PC may be about to bring, nor does the file look changed)
    if (Object.entries(patch).every(([key, value]) => value === before[key as keyof BookData])) return before
    const data = { ...before, ...patch }
    if (this.shared && patch.removedNotes) data.removedNotes = notesRemoved(before.removedNotes, patch.removedNotes)
    else data.removedNotes = before.removedNotes
    // (only of the names it was said of now: another PC may have said it of others meanwhile)
    data.notNames = patch.notNames ? withNotNames(before.notNames, patch.notNames) : before.notNames
    // (the place a book is only opened at, the first time or again, is none the reader went to)
    if (data.location === before.location) data.placeAt = before.placeAt
    else data.placeAt = before.location === undefined ? 0 : laterThan(timeOf(before, 'placeAt'))
    this.bookData.set(id, data)
    this.dataChangedAt.set(id, Date.now())
    this.scheduleDataSave(id)
    return data
  }

  /**
   * Where a window found the words of a book's highlights and bookmarks, put onto them as they
   * are here by now: another PC's may have been taken in since. And where the place it was left
   * at is, when that has another CFI: the reader went there when they did (placeAt). No change the
   * reader made, so the data isn't changed later for it (dataChangedAt). Undefined when it is
   * nothing new.
   */
  saveAnchors(id: string, anchors: MarkAnchors): BookData | undefined {
    if (!this.getBook(id)) return undefined
    const data = this.getBookData(id)
    const annotations = withAnchors(data.annotations, anchors.annotations)
    const bookmarks = withAnchors(data.bookmarks, anchors.bookmarks)
    const placed = withPlaces(data, anchors.places)
    if (annotations === data.annotations && bookmarks === data.bookmarks && placed === data) return undefined
    const next = { ...placed, annotations, bookmarks }
    this.bookData.set(id, next)
    this.scheduleDataSave(id)
    return next
  }

  private scheduleDataSave(id: string): void {
    if (this.closed) return
    clearTimeout(this.dataTimers.get(id))
    this.dataTimers.set(
      id,
      setTimeout(() => this.flushBookData(id), 400)
    )
  }

  /** Writes a book's data now if a change of it waits to be written, or couldn't be. */
  flushBookData(id: string): void {
    const file = join(this.dataDir, `${id}.json`)
    const timer = this.dataTimers.get(id)
    const failed = this.saveFailures.has(file)
    // (written for nothing, it could replace what another PC has just written)
    if (!timer && !failed) return
    clearTimeout(timer)
    this.dataTimers.delete(id)
    // (what came while the save waited, if the watcher hasn't told of it: the window shows it too)
    if (failed && this.bookData.has(id) && !this.bookDataIssues.has(id) && this.mergeUnsaved(id)) this.onExternalChange?.({ library: false, bookId: id })
    else if (!failed && this.bookData.has(id) && !this.bookDataIssues.has(id)) this.keepNotesThatCame(id)
    const data = this.bookData.get(id)
    // a data file that couldn't be read is never written over this session
    if (!data || !this.getBook(id) || this.bookDataIssues.has(id)) return
    // (a place an older version saved has no time: it was gone to before its file was written)
    if (data.location !== undefined && data.placeAt === undefined) data.placeAt = writtenAt(file) ?? writtenAt(`${file}.bak`)
    this.writeJson(file, data)
  }
}
