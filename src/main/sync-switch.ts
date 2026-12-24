// Turning sync on and off: the library moves into a folder of a cloud drive, merged with the one
// it holds, or back to this PC. Its books are copied while the app goes on; then the windows
// close, and the app starts again with the library in its new place. Until the last step nothing
// has changed: stopped, failing or ended anywhere before it, the library is where it was.
import { existsSync, readFileSync, renameSync } from 'fs'
import { access, readdir, rename, rm, writeFile } from 'fs/promises'
import { dirname, join } from 'path'
import type { Language } from '../shared/types'
import { CopiedAhead, type Copying, FolderCopy, UNFINISHED } from './copy-ahead'
import { inTurns } from './in-turns'
import { LibraryStore } from './library-store'
import { whileHeld } from './while-held'

export interface Switching extends Copying {
  signal: AbortSignal
  /** All is copied but what changed meanwhile: closes what uses the library, and saves it. It isn't stopped from then on. */
  settle: () => Promise<void>
}

/** The reader waits for the library to move: it is told of in a dialog, which stays drawn. */
const TURN_MS = 50
/** A file or folder another program holds is tried again for this long. */
const HELD_MS = 5000

/** Merges the open library into the one in a sync folder. `note`: where the copies being made are written down. */
export async function moveToFolder(
  store: LibraryStore,
  folder: string,
  { note, language, heldMs = HELD_MS }: { note: string; language: Language; heldMs?: number },
  { signal, onProgress, settle }: Switching
): Promise<void> {
  await orStopped(store.importsDone(), signal)
  store.saveAll()
  mustBeSaved(store)
  const files = await inTurns((await openFolder(folder, language, heldMs)).filesToTake(store.root), TURN_MS)
  const ahead = new CopiedAhead()
  await writeFile(note, JSON.stringify([...writtenDown(note), ...files.map(({ to }) => ahead.unfinished(to))]), 'utf8')
  try {
    await ahead.copy(files, { signal, onProgress })
    // (books added meanwhile, a whole folder of them say)
    await orStopped(store.importsDone(), signal)
    await settle()
    mustBeSaved(store)
    for (let attempt = 1; ; attempt++) {
      const there = await openFolder(folder, language, heldMs)
      await inTurns(there.mergeSteps(store.root, { takeSettings: there.isEmpty, ahead }), TURN_MS)
      // (another PC saved its library.json meanwhile: it would be lost under this one)
      if (attempt < 5 && there.changedSinceRead()) continue
      there.saveMerged()
      return
    }
  } finally {
    await clearUnfinished(note, heldMs)
  }
}

/** Waits for what can't itself be stopped, until the switch is. */
function orStopped(work: Promise<void>, signal: AbortSignal): Promise<void> {
  return new Promise((done, stopped) => {
    const stop = (): void => stopped(signal.reason)
    if (signal.aborted) return stop()
    signal.addEventListener('abort', stop, { once: true })
    void work.then(done, stopped).finally(() => signal.removeEventListener('abort', stop))
  })
}

/** The library in a sync folder, to merge into; one that can't be read is an error, before anything is copied. */
async function openFolder(folder: string, language: Language, heldMs: number): Promise<LibraryStore> {
  const until = Date.now() + heldMs
  for (;;) {
    const library = new LibraryStore(folder, language, { readRetryMs: 0 })
    if (!library.getHealth().readOnly) return library
    if (Date.now() >= until) throw new Error(`Cannot read the library in ${folder}`)
    await new Promise((again) => setTimeout(again, 500))
  }
}

/** An edit that could not be saved is in no file: the library would move without it. */
function mustBeSaved(store: LibraryStore): void {
  const { saveFailure } = store.getHealth()
  if (saveFailure) throw new Error(`The library has changes that could not be saved (${saveFailure})`)
}

/** The unfinished copies written down in `note`; none when it isn't there, or was cut short as it was written: nothing was copied yet. */
function writtenDown(note: string): string[] {
  try {
    const paths: unknown = JSON.parse(readFileSync(note, 'utf8'))
    return Array.isArray(paths) ? paths.filter((path): path is string => typeof path === 'string' && path.endsWith(UNFINISHED)) : []
  } catch {
    return []
  }
}

/**
 * Deletes the unfinished copies written down in `note`: those not taken by the merge, or, at a
 * start, those of a switch that the app was ended in. The note stays while one can't be deleted
 * (held by a program, or on a drive that isn't there).
 */
export async function clearUnfinished(note: string, heldMs = HELD_MS): Promise<void> {
  const left: string[] = []
  // (one time for all of them: a folder may let none be deleted, or be on a drive that is away)
  const until = Date.now() + heldMs
  const folders = new Map<string, boolean>()
  for (const path of writtenDown(note)) {
    const folder = dirname(path)
    if (!folders.has(folder)) folders.set(folder, await access(folder).then(() => true, () => false))
    try {
      if (!folders.get(folder)) throw new Error('its folder is not there')
      await whileHeld(() => rm(path, { force: true }), Math.max(0, until - Date.now()))
    } catch (err) {
      left.push(path)
      if (left.length === 1) console.warn('Could not delete an unfinished copy', path, err)
    }
  }
  try {
    if (left.length) await writeFile(note, JSON.stringify(left), 'utf8')
    else await rm(note, { force: true })
  } catch (err) {
    console.warn('Could not write down the unfinished copies', note, err)
  }
}

const incomingOf = (local: string): string => `${local}.incoming`
const LIBRARY_JSON = 'library.json'

/** Copies the library of a sync folder back to this PC, whose library from before is kept aside. */
export async function bringHome(
  store: LibraryStore,
  local: string,
  { heldMs = HELD_MS }: { heldMs?: number },
  { signal, onProgress, settle }: Switching
): Promise<void> {
  // the library is put together beside its place, and takes it once it is whole
  const incoming = incomingOf(local)
  await rm(incoming, { recursive: true, force: true })
  try {
    await orStopped(store.importsDone(), signal)
    store.saveAll()
    // (with the times of its files: which PC read a book last is told by them when sync is on again)
    const copy = new FolderCopy(store.root, incoming)
    await copy.refresh([LIBRARY_JSON], { signal, onProgress })
    await orStopped(store.importsDone(), signal)
    await settle()
    // (as it is before the files are copied: a book whose cover is saved meanwhile is read again)
    const library = store.libraryText()
    await copy.refresh([LIBRARY_JSON])
    await leaveOutRemoved(store, incoming)
    // the last file: with it the library is whole (finishBringingHome)
    store.saveInto(incoming, library)
    await putInPlace(incoming, local, heldMs)
  } finally {
    await rm(incoming, { recursive: true, force: true }).catch((err) => console.warn('Could not delete', incoming, err))
  }
}

/** A book removed while the library was copied: left in the copy, its file would be found again as a book. */
async function leaveOutRemoved(store: LibraryStore, incoming: string): Promise<void> {
  const known = new Set(store.getState().books.map((book) => book.fileName.toLowerCase()))
  for (const name of await readdir(join(incoming, 'books'))) {
    if (known.has(name.toLowerCase()) || existsSync(join(store.root, 'books', name))) continue
    await rm(join(incoming, 'books', name), { recursive: true, force: true })
  }
}

async function putInPlace(incoming: string, local: string, heldMs: number): Promise<void> {
  const aside = existsSync(local) ? `${local}.before-sync-${Date.now()}` : null
  if (aside) await whileHeld(() => rename(local, aside), heldMs)
  try {
    await whileHeld(() => rename(incoming, local), heldMs)
  } catch (err) {
    if (aside) await whileHeld(() => rename(aside, local), heldMs)
    throw err
  }
}

/**
 * At a start, before the library is opened: what a switch the app was ended in left on this PC.
 * A library brought back is deleted, unless it is whole and the one from before had already left
 * its place: then it takes it.
 */
export function finishBringingHome(local: string): Promise<void> {
  const incoming = incomingOf(local)
  if (!existsSync(incoming)) return Promise.resolve()
  if (!existsSync(local) && existsSync(join(incoming, LIBRARY_JSON))) {
    try {
      renameSync(incoming, local)
    } catch (err) {
      console.warn('Could not put the library brought back in its place', err)
    }
    return Promise.resolve()
  }
  return rm(incoming, { recursive: true, force: true }).catch((err) => console.warn('Could not delete', incoming, err))
}
