// "Back up library…" and "Restore from backup…": the library as one zip in a folder the
// reader picks, and that zip put back in place of the library (the one before is kept aside).
import { randomUUID } from 'crypto'
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, renameSync, rmSync, statfsSync, writeFileSync } from 'fs'
import { open, rename } from 'fs/promises'
import { basename, dirname, join } from 'path'
import { isBookDataShape, isLibraryShape, parseJson, readTextFile } from './library-files'
import { formatOfFile } from '../shared/types'
import { writeZip, ZipError, ZipReader, type ZipSource } from './zip'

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
  if (m && m[1] !== '.' && m[1] !== '..' && !m[1].endsWith('.') && formatOfFile(m[1])) return join('books', m[1])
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

/** A zip that isn't a Pagewell backup, or a backup that is damaged or would not fit. */
export class BackupRefusedError extends Error {
  constructor(readonly reason: 'notBackup' | 'damaged' | 'diskFull') {
    super(reason)
  }
}

/** The largest JSON file of a backup (library.json, a book's data). */
const MAX_JSON_BYTES = 256 * 1024 * 1024

/**
 * A backup's manifest. Any other zip is refused as no backup: one without a manifest or a
 * library.json at its top, or with another app's. A manifest that can't be read is damaged.
 */
async function backupManifest(zip: ZipReader): Promise<Partial<BackupManifest>> {
  const entry = zip.find(BACKUP_MANIFEST)
  if (!entry || !zip.find('library.json')) throw new BackupRefusedError('notBackup')
  let manifest: Partial<BackupManifest> | undefined
  try {
    manifest = parseJson((await zip.read(entry, 1024 * 1024)).toString('utf8')) as Partial<BackupManifest> | undefined
  } catch {
    throw new BackupRefusedError('damaged')
  }
  if (!manifest || manifest.app !== 'Pagewell') throw new BackupRefusedError('notBackup')
  return manifest
}

/** Whether a file starts with the manifest, as every backup Pagewell writes does. */
async function startsAsBackup(path: string): Promise<boolean> {
  const handle = await open(path, 'r')
  try {
    const head = Buffer.alloc(30 + BACKUP_MANIFEST.length)
    const { bytesRead } = await handle.read(head, 0, head.length, 0)
    return bytesRead === head.length && head.readUInt32LE(0) === 0x04034b50 && head.toString('latin1', 30) === BACKUP_MANIFEST
  } finally {
    await handle.close()
  }
}

/**
 * Whether a file added to the library is a Pagewell backup (a damaged one too), told by its
 * manifest as a restore tells it: its covers are pictures, and would pass for a comic's
 * pages. A file that can't be read is an error.
 */
export async function isBackup(path: string): Promise<boolean> {
  // a zip from anywhere isn't read through for this, but a large library's backup has a
  // great many entries: that one is known by its first
  const limits = (await startsAsBackup(path)) ? { maxEntries: 200_000 } : { maxEntries: 10_000, maxDirectory: 16 * 1024 * 1024 }
  try {
    const zip = await ZipReader.open(path, limits)
    try {
      await backupManifest(zip)
      return true
    } finally {
      await zip.close()
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).syscall) throw err
    return err instanceof BackupRefusedError && err.reason === 'damaged'
  }
}

/**
 * What a backup holds, checked as a whole before any of it is written: a manifest and a
 * library.json of the right shape, book files and covers stored as they are (never
 * compressed: a few kilobytes can't then stand for gigabytes), JSON of a sane size. Returns
 * the manifest and how many bytes restoring it writes.
 */
async function checkBackup(zip: ZipReader): Promise<{ manifest: BackupManifest; bytes: number }> {
  const manifest = await backupManifest(zip)
  let library: unknown
  try {
    library = parseJson((await zip.read(zip.find('library.json')!, MAX_JSON_BYTES)).toString('utf8'))
  } catch {
    throw new BackupRefusedError('damaged')
  }
  if (!isLibraryShape(library)) throw new BackupRefusedError('damaged')
  let bytes = 0
  for (const entry of zip.entries) {
    const rel = restoredPath(entry.name)
    if (!rel) continue
    const binary = entry.name.startsWith('books/') || entry.name.startsWith('covers/')
    if (binary ? entry.method !== 0 || entry.compressedSize !== entry.size : entry.size > MAX_JSON_BYTES) {
      throw new BackupRefusedError('damaged')
    }
    bytes += entry.size
  }
  return {
    manifest: {
      app: 'Pagewell',
      version: String(manifest.version ?? ''),
      createdAt: Number(manifest.createdAt) || 0,
      books: (library as { books: unknown[] }).books.length,
      includesBooks: zip.entries.some((e) => e.name.startsWith('books/'))
    },
    bytes
  }
}

/** Opens a backup: a zip that isn't one, or is damaged (overlapping or twice-named entries), is refused. */
async function openBackup(file: string): Promise<ZipReader> {
  try {
    return await ZipReader.open(file)
  } catch (err) {
    throw new BackupRefusedError(err instanceof ZipError && err.message !== 'Not a zip' ? 'damaged' : 'notBackup')
  }
}

/** A Pagewell backup the reader picked: what it holds, or why it can't be restored. */
export async function readBackup(file: string): Promise<{ manifest: BackupManifest } | { error: 'notBackup' | 'damaged' }> {
  let zip: ZipReader
  try {
    zip = await openBackup(file)
  } catch (err) {
    return { error: err instanceof BackupRefusedError && err.reason === 'damaged' ? 'damaged' : 'notBackup' }
  }
  try {
    return { manifest: (await checkBackup(zip)).manifest }
  } catch (err) {
    return { error: err instanceof BackupRefusedError && err.reason === 'damaged' ? 'damaged' : 'notBackup' }
  } finally {
    await zip.close()
  }
}

/** Bytes free on the disk a folder is on (none known: as good as unlimited). */
function freeBytes(dir: string): number {
  try {
    const fs = statfsSync(dir)
    return fs.bavail * fs.bsize
  } catch {
    return Number.MAX_SAFE_INTEGER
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

/** Removes a folder if it can; what can't be removed now is left for later. */
function removeIfPossible(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true })
  } catch (err) {
    console.warn('Could not remove', path, err)
  }
}

/**
 * Where a restore is, kept beside the user data while it swaps folders, so a restore cut
 * short is finished or undone at the next start.
 */
export interface RestoreJournal {
  root: string
  /** the backup, unpacked and checked, beside the library */
  staging: string
  /** where the library from before the restore goes */
  aside: string
  /** staged: unpacked and checked; aside: the library has moved aside; swapped: done */
  step: 'staged' | 'aside' | 'swapped'
}

function writeJournal(path: string, journal: RestoreJournal): void {
  writeFileSync(`${path}.tmp`, JSON.stringify(journal), 'utf8')
  renameSync(`${path}.tmp`, path)
}

/** The restore could neither finish nor put the library back; the library is in `aside`. */
export class RestoreStuckError extends Error {
  constructor(readonly aside: string) {
    super(`The library could not be put back from ${aside}`)
  }
}

export interface RestoreOptions {
  /** the journal's file, beside the user data */
  journal: string
  /** renames a folder (tests make it fail) */
  rename?: (from: string, to: string) => void
  /** tests: stop as a crash would, right after the journal reaches this step */
  crashAt?: RestoreJournal['step']
  /** tests: the bytes free on the disk */
  freeBytes?: number
}

/** The books' data files of a library folder, as far as they can be read. */
function dataFiles(root: string): { path: string; data: Record<string, unknown> }[] {
  let names: string[]
  try {
    names = readdirSync(join(root, 'data'))
  } catch {
    return []
  }
  const files: { path: string; data: Record<string, unknown> }[] = []
  for (const name of names) {
    if (!/^[\w-]+\.json$/.test(name)) continue
    const path = join(root, 'data', name)
    const read = readTextFile(path)
    const data = read.kind === 'ok' ? parseJson(read.text) : undefined
    if (isBookDataShape(data)) files.push({ path, data: data as Record<string, unknown> })
  }
  return files
}

/** When the library, or the backup, was last restored (restoredAt, in its files); 0 if never. */
function lastRestore(...roots: string[]): number {
  let last = 0
  const take = (value: unknown): void => {
    const at = (value as { restoredAt?: unknown } | undefined)?.restoredAt
    if (typeof at === 'number' && Number.isFinite(at)) last = Math.max(last, at)
  }
  for (const root of roots) {
    for (const { data } of dataFiles(root)) take(data)
    for (const name of ['library.json', 'tombstones.json']) {
      const read = readTextFile(join(root, name))
      if (read.kind === 'ok') take(parseJson(read.text))
    }
  }
  return last
}

/** What is kept free on the disk after a restore, for Windows and the reader's next save. */
const SPARE_BYTES = 64 * 1024 * 1024

/**
 * Unpacks a backup into `staging`: its files, and the book files it leaves out, from `root`.
 * The whole backup is checked again first (the file may have changed since it was picked),
 * and it must fit on the disk with room to spare.
 */
async function unpack(file: string, root: string, staging: string, options: RestoreOptions, stamp: number): Promise<void> {
  const zip = await openBackup(file)
  try {
    const { bytes } = await checkBackup(zip)
    if (bytes + SPARE_BYTES > (options.freeBytes ?? freeBytes(dirname(root)))) throw new BackupRefusedError('diskFull')
    for (const dir of ['', 'books', 'covers', 'data']) mkdirSync(join(staging, dir), { recursive: true })
    for (const entry of zip.entries) {
      const rel = restoredPath(entry.name)
      if (rel) await zip.extract(entry, join(staging, rel))
    }
    const library = parseJson((await zip.read(zip.find('library.json')!)).toString('utf8')) as { books?: { fileName?: unknown }[] }
    for (const book of library.books ?? []) {
      const name = typeof book.fileName === 'string' ? book.fileName : ''
      if (!name || !restoredPath(`books/${name}`)) continue
      const target = join(staging, 'books', name)
      const before = join(root, 'books', name)
      if (!existsSync(target) && existsSync(before)) linkOrCopy(before, target)
    }
    // each book's data says when it was restored: another PC sharing the library takes it as it
    // is, rather than merging its own copy from before into it, which would undo the restore.
    // (after any restore seen before, so a PC whose clock is behind doesn't make this one older)
    const restoredAt = Math.max(stamp, lastRestore(root, staging) + 1)
    for (const { path, data } of dataFiles(staging)) writeFileSync(path, JSON.stringify({ ...data, restoredAt }))
    // so is the library's own file (with no lineage of before), and removals from before it don't count
    // (a lineage of its own, from nothing before it: not one of 1.10, which has none)
    const restoredLibrary: Record<string, unknown> = { ...(library as Record<string, unknown>), restoredAt, sync: { id: randomUUID(), at: restoredAt, from: [] } }
    writeFileSync(join(staging, 'library.json'), JSON.stringify(restoredLibrary))
    writeFileSync(join(staging, 'tombstones.json'), JSON.stringify({ restoredAt, books: {}, collections: {} }))
  } finally {
    await zip.close()
  }
}

/**
 * Replaces the library folder `root` with a backup. The backup is unpacked and checked in
 * `<root>.restoring-<time>` first, with the book files it leaves out taken from the library,
 * while nothing in the library changes. Then two renames swap the folders, the library going
 * to `<root>.before-restore-<time>`, each step written to a journal so that a restore cut
 * short is finished or undone at the next start. If the second rename fails, the library is
 * put back. Returns the folder set aside.
 */
export async function restoreLibrary(file: string, root: string, options: RestoreOptions): Promise<string> {
  const rename = options.rename ?? renameSync
  const stamp = Date.now()
  const journal: RestoreJournal = { root, staging: `${root}.restoring-${stamp}`, aside: `${root}.before-restore-${stamp}`, step: 'staged' }
  const reach = (step: RestoreJournal['step']): void => {
    journal.step = step
    writeJournal(options.journal, journal)
    if (options.crashAt === step) throw new Error(`stopped at ${step}`)
  }
  try {
    await unpack(file, root, journal.staging, options, stamp)
  } catch (err) {
    removeIfPossible(journal.staging)
    throw err
  }
  reach('staged')
  try {
    rename(root, journal.aside)
  } catch (err) {
    // something holds a file in the library (File Explorer, antivirus): nothing has changed
    console.error('Cannot move the library aside', err)
    removeIfPossible(journal.staging)
    rmSync(options.journal, { force: true })
    throw new RestoreBusyError()
  }
  reach('aside')
  try {
    rename(journal.staging, root)
  } catch (err) {
    console.error('Cannot move the restored library in place', err)
    try {
      rename(journal.aside, root)
    } catch {
      // the journal stays: the next start finishes the restore or puts the library back
      throw new RestoreStuckError(journal.aside)
    }
    removeIfPossible(journal.staging)
    rmSync(options.journal, { force: true })
    throw new RestoreBusyError()
  }
  reach('swapped')
  rmSync(options.journal, { force: true })
  return journal.aside
}

function isEmptyFolder(path: string): boolean {
  try {
    return readdirSync(path).length === 0
  } catch {
    return false
  }
}

/** What a start did with a restore that was cut short. */
export interface RestoreRecovery {
  outcome: 'finished' | 'undone' | 'stuck'
  root: string
  /** the library from before the restore */
  aside: string
}

/**
 * Finishes or undoes a restore cut short (a crash, a power cut, a folder that couldn't be
 * renamed), from its journal: a backup unpacked and checked whole is put in place; one whose
 * library never moved is dropped. Null when no restore was under way.
 */
export function finishInterruptedRestore(journalPath: string, rename: (from: string, to: string) => void = renameSync): RestoreRecovery | null {
  const read = readTextFile(journalPath)
  if (read.kind === 'missing') return null
  const j = (read.kind === 'ok' ? parseJson(read.text) : undefined) as Partial<RestoreJournal> | undefined
  if (!j || typeof j.root !== 'string' || typeof j.staging !== 'string' || typeof j.aside !== 'string' || !j.step) {
    rmSync(journalPath, { force: true })
    return null
  }
  const { root, staging, aside } = j as RestoreJournal
  const result = (outcome: RestoreRecovery['outcome']): RestoreRecovery => {
    if (outcome !== 'stuck') rmSync(journalPath, { force: true })
    return { outcome, root, aside }
  }
  try {
    if (j.step === 'swapped') return result('finished')
    if (j.step === 'staged' && existsSync(root)) {
      // the library never moved: what was unpacked goes
      removeIfPossible(staging)
      return result('undone')
    }
    if (existsSync(staging)) {
      // the backup was unpacked and checked whole: put it in place
      if (existsSync(root)) {
        if (!isEmptyFolder(root)) return result('stuck')
        rmSync(root, { recursive: true })
      }
      rename(staging, root)
      return result('finished')
    }
    if (existsSync(root)) return result('finished')
    if (existsSync(aside)) {
      rename(aside, root)
      return result('undone')
    }
    return result('stuck')
  } catch (err) {
    console.error('Could not finish the restore', err)
    return result('stuck')
  }
}

/** Removes what a restore cut short while unpacking left beside the library (it has no journal). */
export function removeStaleStaging(root: string): void {
  const prefix = `${basename(root)}.restoring-`
  let names: string[] = []
  try {
    names = readdirSync(dirname(root))
  } catch {
    return
  }
  for (const name of names) {
    if (name.startsWith(prefix) && /^\d+$/.test(name.slice(prefix.length))) removeIfPossible(join(dirname(root), name))
  }
}
