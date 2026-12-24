// The copies a cloud drive keeps beside a file of a synced library that two PCs changed before
// either had the other's change. What only such a copy held was gone from both PCs.
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { parseJson } from './library-files'

/**
 * Whose copy a file is, by its name: of library.json, or of a book's data. OneDrive adds
 * "-<computer name>" (library-DESKTOP-1A2B.json), Dropbox " (<user>'s conflicted copy <date>)" in
 * the reader's language, Google Drive " (1)". So any name made of the file's own, then a space, -,
 * _, . or (, then anything, ending in .json, is taken for one: what it holds is checked by whoever
 * reads it.
 */
export function conflictCopyOf(name: string): 'library' | { id: string } | null {
  if (/^library[\s\-_.(].*\.json$/i.test(name)) return 'library'
  const data = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[\s\-_.(].*\.json$/i.exec(name)
  return data ? { id: data[1].toLowerCase() } : null
}

/** A copy that isn't dealt with: not whole yet, or with books (`books`) whose files haven't come. */
interface Waiting {
  since: number
  books?: string[]
}

/** How long a copy is looked at again: what hasn't come by then was removed, or was never a copy. */
const WAITS_FOR = 7 * 24 * 60 * 60_000

/**
 * The copies in a library's folder this PC has dealt with, by their path in it. Written down on
 * the PC: the folder is every PC's, and each takes what a copy holds for itself. The copies stay
 * in the folder, as the cloud drive keeps them.
 */
export class SeenCopies {
  private readonly seen = new Map<string, string>()
  private readonly waiting = new Map<string, Waiting>()
  /** nothing is written down yet: the first start that reads such copies */
  first = true

  constructor(private readonly file: string) {
    try {
      const { seen, waiting } = parseJson(readFileSync(file, 'utf8')) as { seen: Record<string, string>; waiting: Record<string, Waiting> }
      for (const [path, stamp] of Object.entries(seen)) this.seen.set(path, stamp)
      for (const [path, wait] of Object.entries(waiting)) this.waiting.set(path, wait)
      this.first = false
    } catch {
      // none, or not whole
    }
  }

  /**
   * Those of the copies in the folder still to be dealt with. None the first time: they can be
   * months old, and would bring back what was deleted since.
   */
  fresh(root: string, paths: string[]): string[] {
    const there = new Map<string, string>()
    for (const path of paths) {
      try {
        const { size, mtimeMs } = statSync(join(root, path))
        there.set(path, `${size} ${mtimeMs}`)
      } catch {
        // (gone again)
      }
    }
    for (const list of [this.seen, this.waiting]) for (const path of list.keys()) if (!there.has(path)) list.delete(path)
    if (this.first) for (const [path, stamp] of there) this.seen.set(path, stamp)
    const fresh = [...there].filter(([path, stamp]) => this.seen.get(path) !== stamp).map(([path]) => path)
    if (this.first) this.save()
    this.first = false
    this.stamps = there
    return fresh
  }

  private stamps = new Map<string, string>()

  /** The books of a copy that were waited for, if it was dealt with but for them. */
  waitedFor(path: string): Set<string> | null {
    const { books } = this.waiting.get(path) ?? {}
    return books ? new Set(books) : null
  }

  /** A copy is dealt with. */
  taken(path: string): void {
    this.waiting.delete(path)
    this.seen.set(path, this.stamps.get(path) ?? '')
  }

  /** A copy isn't whole, or the files of these books of it haven't come: it is looked at again, for a while. */
  waits(path: string, books?: string[]): void {
    const since = this.waiting.get(path)?.since ?? Date.now()
    if (Date.now() - since > WAITS_FOR) this.taken(path)
    else this.waiting.set(path, { since, ...(books ? { books } : {}) })
  }

  /** Whether a copy waits for something that may come. */
  get waitingForMore(): boolean {
    return this.waiting.size > 0
  }

  save(): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      writeFileSync(this.file, JSON.stringify({ seen: Object.fromEntries(this.seen), waiting: Object.fromEntries(this.waiting) }), 'utf8')
    } catch (err) {
      console.warn('Could not write down the conflicted copies dealt with', this.file, err)
    }
  }
}
