// Reading the library's own files without mistaking "can't read it" for "there is nothing".
import { readFileSync } from 'fs'
import { win32 } from 'path'
import { errorCode } from '../shared/data-safety'

/**
 * Where File Explorer finds a folder under %APPDATA% when Pagewell runs as the Microsoft
 * Store version: Windows keeps a packaged app's AppData in a private folder of its package,
 * %LOCALAPPDATA%\Packages\<family name>\LocalCache\Roaming, and removes it with the app.
 * Null when the app isn't packaged or the folder isn't under %APPDATA%.
 */
export function packagedPath(path: string, execPath: string, appData: string, localAppData: string): string | null {
  // ...\WindowsApps\<Name>_<Version>_<Architecture>_<ResourceId>_<PublisherId>\...
  const m = /[\\/]WindowsApps[\\/]([^\\/]+)[\\/]/i.exec(execPath)
  const parts = m ? m[1].split('_') : []
  if (parts.length < 5 || !parts[0] || !parts[parts.length - 1]) return null
  const rel = win32.relative(appData, path)
  if (!rel || rel.startsWith('..') || win32.isAbsolute(rel)) return null
  return win32.join(localAppData, 'Packages', `${parts[0]}_${parts[parts.length - 1]}`, 'LocalCache', 'Roaming', rel)
}

/** A file read: not there, there but unreadable (in use, a cloud file offline), or its text. */
export type ReadOutcome = { kind: 'missing' } | { kind: 'unreadable'; code: string } | { kind: 'ok'; text: string }

export function readTextFile(path: string): ReadOutcome {
  try {
    return { kind: 'ok', text: readFileSync(path, 'utf8') }
  } catch (err) {
    const code = errorCode(err)
    if (code === 'ENOENT' || code === 'ENOTDIR') return { kind: 'missing' }
    return { kind: 'unreadable', code }
  }
}

/** The value of a JSON text, or undefined when it isn't JSON (a torn write, an empty file). */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Whether a parsed library.json looks like one: an object with a list of books. Valid JSON
 * of another shape (`[]`, `{}`, `"…"`) is as damaged as a torn file, and is never trusted or
 * copied over a backup.
 */
export function isLibraryShape(value: unknown): boolean {
  if (!isPlainObject(value) || !Array.isArray(value.books)) return false
  if (value.collections !== undefined && !Array.isArray(value.collections)) return false
  if (value.settings !== undefined && !isPlainObject(value.settings)) return false
  return true
}

/** Whether a parsed data/<id>.json looks like a book's data: an object whose lists are lists. */
export function isBookDataShape(value: unknown): boolean {
  if (!isPlainObject(value)) return false
  if (value.annotations !== undefined && !Array.isArray(value.annotations)) return false
  if (value.bookmarks !== undefined && !Array.isArray(value.bookmarks)) return false
  return true
}

/** How many books a library.json text holds (0 when it isn't one). */
export function libraryBookCount(text: string): number {
  const value = parseJson(text)
  return isLibraryShape(value) ? ((value as { books: unknown[] }).books.length) : 0
}

/** How many highlights and bookmarks a book's data text holds (0 when it isn't one). */
export function bookDataItemCount(text: string): number {
  const value = parseJson(text) as { annotations?: unknown[]; bookmarks?: unknown[] } | undefined
  if (!isBookDataShape(value)) return 0
  return (value!.annotations?.length ?? 0) + (value!.bookmarks?.length ?? 0)
}

/**
 * Whether a copy may replace a backup: never a copy holding nothing over a backup that
 * holds something. An empty library or an empty data file is what a bad read or a bad
 * sync leaves behind, and the backup is what gets it back.
 */
export function mayReplaceBackup(newCount: number, backupCount: number): boolean {
  return newCount > 0 || backupCount === 0
}

/** The folder name of a daily backup: the local day, YYYY-MM-DD. */
export const BACKUP_DAY = /^\d{4}-\d{2}-\d{2}$/

/** The daily backups to delete so that the newest `keep` remain. */
export function backupsToPrune(names: string[], keep: number): string[] {
  return names
    .filter((n) => BACKUP_DAY.test(n))
    .sort()
    .reverse()
    .slice(keep)
}
