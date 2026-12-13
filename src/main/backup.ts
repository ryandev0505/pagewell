// "Back up library…" and "Restore from backup…": the library as one zip in a folder the
// reader picks, and that zip put back in place of the library (the one before is kept aside).
import { existsSync, linkSync, copyFileSync, mkdirSync, renameSync, rmSync } from 'fs'
import { rename } from 'fs/promises'
import { join } from 'path'
import { formatFromPath } from './library-store'
import { isLibraryShape, parseJson } from './library-files'
import { writeZip, ZipReader, type ZipSource } from './zip'

/** The file every backup starts with: what it is and what it holds. */
export const BACKUP_MANIFEST = 'pagewell-backup.json'

export interface BackupManifest {
  app: 'Pagewell'
  /** the version of Pagewell that made it */
  version: string
  createdAt: number
  books: number
  includesBooks: boolean
}

/** A backup's file name, by the time it was made: Pagewell-backup-2026-12-13-1530.zip */
export function backupFileName(date: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `Pagewell-backup-${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}.zip`
}

/** The library folder couldn't be moved aside for a restore: something holds a file in it. */
export class RestoreBusyError extends Error {}

/** A file name not yet taken in a folder: the name itself, or with -2, -3… before its extension. */
export function freeFileName(dir: string, name: string): string {
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? name : `${stem}-${n}${ext}`
    if (!existsSync(join(dir, candidate))) return candidate
  }
}

/**
 * Where a file of a backup goes in the library folder, or null for anything else. Only
 * the library's own kinds of file are restored, under the names Pagewell gives them, so a
 * zip can never write outside the library.
 */
export function restoredPath(name: string): string | null {
  if (name === 'library.json') return name
  let m = /^data\/([\w-]{1,64})\.json$/.exec(name)
  if (m) return join('data', `${m[1]}.json`)
  m = /^covers\/([\w-]{1,64})\.jpg$/.exec(name)
  if (m) return join('covers', `${m[1]}.jpg`)
  m = /^books\/([^\\/:*?"<>|\u0000-\u001f]{1,200})$/.exec(name)
  if (m && m[1] !== '.' && m[1] !== '..' && !m[1].endsWith('.') && formatFromPath(m[1])) return join('books', m[1])
  return null
}

/** Writes a backup of the given files; its size in bytes. The zip appears whole or not at all. */
export async function writeBackup(path: string, manifest: BackupManifest, sources: ZipSource[]): Promise<number> {
  const part = `${path}.part`
  try {
    const bytes = await writeZip(part, [{ name: BACKUP_MANIFEST, data: Buffer.from(JSON.stringify(manifest, null, 2)) }, ...sources])
    await rename(part, path)
    return bytes
  } catch (err) {
    rmSync(part, { force: true })
    throw err
  }
}

/** A Pagewell backup the reader picked: what it holds. Null when the zip isn't one. */
export async function readBackup(file: string): Promise<BackupManifest | null> {
  let zip: ZipReader
  try {
    zip = await ZipReader.open(file)
  } catch {
    return null
  }
  try {
    const manifestEntry = zip.find(BACKUP_MANIFEST)
    const libraryEntry = zip.find('library.json')
    if (!manifestEntry || !libraryEntry) return null
    const manifest = parseJson((await zip.read(manifestEntry, 1024 * 1024)).toString('utf8')) as Partial<BackupManifest> | undefined
    const library = parseJson((await zip.read(libraryEntry)).toString('utf8')) as { books: unknown[] } | undefined
    if (!manifest || manifest.app !== 'Pagewell' || !isLibraryShape(library)) return null
    return {
      app: 'Pagewell',
      version: String(manifest.version ?? ''),
      createdAt: Number(manifest.createdAt) || 0,
      books: library!.books.length,
      includesBooks: zip.entries.some((e) => e.name.startsWith('books/'))
    }
  } catch {
    return null
  } finally {
    await zip.close()
  }
}

/** A hard link where the disk allows one (no space taken), a copy where it doesn't. */
function linkOrCopy(from: string, to: string): void {
  try {
    linkSync(from, to)
  } catch {
    copyFileSync(from, to)
  }
}

/**
 * Replaces the library folder `root` with a backup. The library there is first moved
 * aside, whole, to `<root>.before-restore-<time>`; the backup's files are written into a
 * new folder, and book files the backup leaves out are taken from the library set aside.
 * If anything fails, the library is put back as it was. Returns the folder set aside.
 */
export async function restoreLibrary(file: string, root: string): Promise<string> {
  const zip = await ZipReader.open(file)
  const aside = `${root}.before-restore-${Date.now()}`
  try {
    try {
      renameSync(root, aside)
    } catch (err) {
      // something holds a file in the folder (File Explorer, antivirus): nothing has changed
      console.error('Cannot move the library aside', err)
      throw new RestoreBusyError()
    }
    try {
      for (const dir of ['', 'books', 'covers', 'data']) mkdirSync(join(root, dir), { recursive: true })
      for (const entry of zip.entries) {
        const rel = restoredPath(entry.name)
        if (rel) await zip.extract(entry, join(root, rel))
      }
      const library = parseJson((await zip.read(zip.find('library.json')!)).toString('utf8')) as { books?: { fileName?: unknown }[] }
      for (const book of library.books ?? []) {
        const name = typeof book.fileName === 'string' ? book.fileName : ''
        if (!name || !restoredPath(`books/${name}`)) continue
        const target = join(root, 'books', name)
        const before = join(aside, 'books', name)
        if (!existsSync(target) && existsSync(before)) linkOrCopy(before, target)
      }
    } catch (err) {
      rmSync(root, { recursive: true, force: true })
      renameSync(aside, root)
      throw err
    }
    return aside
  } finally {
    await zip.close()
  }
}
