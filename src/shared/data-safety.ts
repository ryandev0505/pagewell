// What the library tells the reader about their own data: files it couldn't read or save,
// books it couldn't add, and the copies it keeps. Shared by the main process and the windows.

/**
 * Why a file wasn't added to the library. ('backup': it is a Pagewell backup, to be restored,
 * not added; 'comicArchive': a comic in an archive that isn't a zip, as a CBR is, whatever it
 * is called; 'noPictures': a CBZ with none that can be shown; 'archive': another archive than a
 * zip; 'pictureFolder': a folder with pictures and no books; 'comicBeside': a folder that looks
 * like a comic, among books that were added; 'ticket': an .acsm, which a shop or
 * a public library gives in place of a protected book; 'empty': a file of no bytes.)
 */
export type ImportRejectReason =
  | 'unsupported'
  | 'unreadable'
  | 'diskFull'
  | 'noPermission'
  | 'noBooks'
  | 'backup'
  | 'comicArchive'
  | 'noPictures'
  | 'archive'
  | 'pictureFolder'
  | 'comicBeside'
  | 'picturesTooLarge'
  | 'ticket'
  | 'empty'
  | 'zipNoBooks'
  | 'zipOfArchives'
  | 'zipOfProgram'
  | 'zipMethod'
  | 'zipLocked'
  | 'zipTooLarge'

/** Why a save failed. */
export type SaveFailure = 'diskFull' | 'noPermission' | 'other'

/** What went wrong with the library's own files, for the banners at the top of the library. */
export interface LibraryHealth {
  /** library.json couldn't be read at start-up: nothing is saved this session */
  readOnly?: boolean
  /** what was wrong with library.json at start-up */
  problem?: 'damaged' | 'unreadable' | 'missing'
  /** the library shown is the copy saved at this time, with this many books */
  recovered?: { savedAt: number; books: number }
  /** the damaged library.json was kept under this name, next to it */
  keptAs?: string
  /** the last save failed (cleared by the next one that works) */
  saveFailure?: SaveFailure
  /** book files in the library without a record, given one again at start-up */
  adopted?: number
  /** the sync folder couldn't be reached at start-up (the library on this PC is shown) */
  syncUnavailable?: string
  /** the library has just been restored from a backup; the one before was kept in `aside` */
  restored?: { books: number; aside: string }
  /** a restore cut short was undone at start-up: the library is as it was */
  restoreUndone?: boolean
  /**
   * a restore could neither finish nor put the library back: nothing is saved, and the
   * next start tries again; the library from before is in this folder
   */
  restoreStuck?: string
}

/** A book's highlights and notes couldn't be read: nothing is saved for it this session. */
export interface BookDataIssue {
  /** the file couldn't be parsed, or couldn't be read at all (in use, or a cloud file not downloaded) */
  kind: 'damaged' | 'unreadable'
  /** the damaged file was kept under this name, in the library's data folder */
  keptAs?: string
  /** what the reader sees is the copy saved at this time */
  recoveredAt?: number
}

/** The error a book whose file has gone missing fails to open with. */
export const BOOK_FILE_MISSING = 'BOOK_FILE_MISSING'

/** Where the library is, for Settings. */
export interface LibraryInfo {
  /** the folder as File Explorer finds it */
  path: string
  books: number
  /** the book files' size in bytes */
  booksBytes: number
  /** uninstalling the app deletes the folder (the Microsoft Store version's AppData) */
  removedWithApp: boolean
}

export type BackupError = 'notBackup' | 'damaged' | 'busy' | 'diskFull' | 'noPermission' | 'other' | 'stuck'

export interface BackupResult {
  path?: string
  books?: number
  bytes?: number
  /** books whose highlights and notes couldn't be read, and are not in the backup */
  notesLeftOut?: number
  error?: BackupError
}

/** Text saved to a file the reader chose: where it went, or why it couldn't be written. */
export interface SaveTextResult {
  path?: string
  error?: SaveFailure
}

/** A backup the reader picked, before they agree to restore it. */
export interface RestorePreview {
  token: string
  fileName: string
  createdAt: number
  books: number
  includesBooks: boolean
}

export interface RestoreResult {
  books?: number
  aside?: string
  error?: BackupError
}

/** The text formats highlights and notes are exported in. */
export type NotesFormat = 'md' | 'txt'

/** The error code of a failed file operation ('' when there is none). */
export function errorCode(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : ''
}

/**
 * What a file error means to the reader. Windows reports a full disk as ENOSPC, a
 * read-only folder or file as EPERM or EACCES; anything else (a file in use, a cloud
 * file that can't be downloaded) is "can't be read".
 */
export function fileErrorReason(code: string): 'diskFull' | 'noPermission' | 'unreadable' {
  if (code === 'ENOSPC' || code === 'EDQUOT') return 'diskFull'
  if (code === 'EPERM' || code === 'EACCES' || code === 'EROFS') return 'noPermission'
  return 'unreadable'
}

/** Why a save failed, from its error code. */
export function saveFailureOf(code: string): SaveFailure {
  const reason = fileErrorReason(code)
  return reason === 'unreadable' ? 'other' : reason
}
