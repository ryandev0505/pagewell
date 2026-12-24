// The copies a cloud drive keeps beside a file of a synced library that two PCs changed before
// either had the other's change. What only such a copy held was gone from both PCs.
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { parseJson } from './library-files'

/**
 * Whose copy a file is, by its name: of library.json, or of a book's data. OneDrive adds
 * "-<computer name>" (library-DESKTOP-1A2B.json), Dropbox " (<user>'s conflicted copy <date>)" in
 * the reader's language, Google Drive " (1)". So any name made of the file's own, then a space or
 * a sign, then anything, ending in .json, is taken for one: what it holds is checked by whoever
 * reads it.
 */
export function conflictCopyOf(name: string): 'library' | { id: string } | null {
  if (/^library[\s\-_.~([（].*\.json$/i.test(name)) return 'library'
  const data = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[\s\-_.~([（].*\.json$/i.exec(name)
  return data ? { id: data[1].toLowerCase() } : null
}

/** A copy's name once what it holds is taken: no PC reads it any more. */
const TAKEN = '.taken'
/** No library.json is as large: such a file is no copy of one. */
const MAX_SIZE = 64 * 1024 * 1024
/** More levels than anything the library keeps: too many can't be saved again. */
const MAX_LEVELS = 64

/** Whether a value from a file holds values in values deeper than any the library keeps. */
export function nestedTooDeep(value: unknown, levels = MAX_LEVELS): boolean {
  if (!value || typeof value !== 'object') return false
  return !levels || Object.values(value).some((inner) => nestedTooDeep(inner, levels - 1))
}

/** What tells one version of a file from another; null when it isn't there. */
function stampOf(file: string): string | null {
  try {
    const { size, mtimeMs } = statSync(file)
    return `${size} ${mtimeMs}`
  } catch {
    return null
  }
}

/** How long the books whose files haven't come are waited for: by then they were removed. */
export const WAITS_FOR_MS = 7 * 24 * 60 * 60_000

/**
 * The copies in a library's folder, as this PC sees them. One that is taken is given another name
 * (putAway), which comes to every PC with the rest of the folder: read again by a PC that opens
 * days later, it would bring back what was deleted since. What is written down on the PC is only
 * what it needs for that: since when it reads them, and which it has read and could not rename.
 */
export class ConflictCopies {
  /** when this PC first looked for copies: older ones, which can be months old, are left alone */
  private since = Date.now()
  private readonly seen = new Map<string, string>()
  private stamps = new Map<string, string>()

  /** `file`: where it is written down. */
  constructor(
    private readonly root: string,
    private readonly file: string
  ) {
    try {
      const { since, seen } = parseJson(readFileSync(file, 'utf8')) as { since: number; seen: Record<string, string> }
      if (!Number.isFinite(since)) throw new Error('no time')
      for (const [path, stamp] of Object.entries(seen)) this.seen.set(path, stamp)
      // (its clock was ahead then)
      this.since = Math.min(since, Date.now())
    } catch {
      this.save()
    }
  }

  /** Those of the copies (by their path in the folder) that are to be read. */
  fresh(paths: string[]): string[] {
    this.stamps = new Map()
    const fresh: string[] = []
    for (const path of paths) {
      const stamp = stampOf(join(this.root, path))
      if (!stamp) continue
      this.stamps.set(path, stamp)
      const [size, mtimeMs] = stamp.split(' ').map(Number)
      const seen = this.seen.get(path)
      if (seen === `${stamp} ${TAKEN}`) this.putAway(path)
      else if (mtimeMs >= this.since && size <= MAX_SIZE && seen !== stamp) fresh.push(path)
    }
    for (const path of this.seen.keys()) if (!this.stamps.has(path)) this.seen.delete(path)
    return fresh
  }

  /** Not read again by this PC while it is as it is now: it holds no library. */
  leave(path: string): void {
    this.seen.set(path, this.stamps.get(path) ?? '')
  }

  /**
   * Gives a copy that is taken a name no PC reads. It stays in the folder. One that can't be
   * renamed now, as another program holds it, is renamed at a later look (fresh).
   */
  putAway(path: string): void {
    const from = join(this.root, path)
    const stamp = this.stamps.get(path)
    // (gone, as another PC has read it too; or another version has come since it was read)
    if (!stamp || stampOf(from) !== stamp) return
    let to = `${from}${TAKEN}`
    for (let n = 2; existsSync(to); n++) to = `${from}${TAKEN}-${n}`
    try {
      renameSync(from, to)
    } catch (err) {
      console.warn('Could not rename a conflicted copy yet', from, err)
      this.seen.set(path, `${stamp} ${TAKEN}`)
    }
  }

  /** How long ago a copy was made, as its file says. */
  ageOf(path: string): number {
    return Date.now() - Number(this.stamps.get(path)?.split(' ')[1] ?? Date.now())
  }

  save(): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      writeFileSync(`${this.file}.tmp`, JSON.stringify({ since: this.since, seen: Object.fromEntries(this.seen) }), 'utf8')
      renameSync(`${this.file}.tmp`, this.file)
    } catch (err) {
      console.warn('Could not write down the conflicted copies dealt with', this.file, err)
    }
  }
}

/** The name of what is left of a copy of library.json to be taken: a copy itself, for every PC. */
export function restOf(root: string, path: string): string {
  const name = path.replace(/\.json$/i, '')
  for (let n = 1; ; n++) {
    const rest = `${name}.rest${n > 1 ? `-${n}` : ''}.json`
    if (!existsSync(join(root, rest))) return rest
  }
}
