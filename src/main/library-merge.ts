/**
 * Two PCs' copies of library.json merged (C2). Books and collections are merged by id, and none
 * is removed for being missing from a copy: only a tombstone (tombstones.json) removes one.
 * Each field takes the change either copy made since their common ancestor (`base`), this
 * PC's where both changed it; the place read is the later one (placeAt). Pure functions.
 */
import type { AppSettings, BookRecord, Collection, ReadingStats } from '../shared/types'
import { canonicalJson } from './notes-merge'

/** Which write of library.json a copy is, when it was made (its PC's clock), and the writes it was made from (C2). */
export interface Lineage {
  id: string
  at?: number
  from: string[]
}

export interface LibraryFile {
  version: number
  books: BookRecord[]
  collections: Collection[]
  settings: AppSettings
  stats: ReadingStats
  /** when the library was restored from a backup: a copy from a later restore is taken whole */
  restoredAt?: number
  /** for the merge only, never shown (1.10 drops it) */
  sync?: Lineage
}

/** Books and collections removed, and when (grow-only, in tombstones.json beside library.json). */
export interface Tombstones {
  /** the last restore from a backup: what was removed before it doesn't count */
  restoredAt?: number
  books: Record<string, number>
  collections: Record<string, number>
}

/**
 * A copy a cloud client kept beside one of the library's files that two PCs changed at once:
 * OneDrive adds "-<computer name>" (library-DESKTOP-1A2B.json), Dropbox " (<user>'s conflicted
 * copy <date>)", Google Drive " (1)". Their names vary, so any name made of the file's own name,
 * then a space, -, _, . or (, then anything, ending in .json, is taken for one; what it holds
 * is checked before it is merged. The files themselves, .bak, temp and set-aside files never are.
 */
export function conflictCopyOf(name: string): { file: 'library' } | { file: 'tombstones' } | { file: 'data'; id: string } | null {
  if (/^library[\s\-_.(].*\.json$/i.test(name)) return { file: 'library' }
  if (/^tombstones[\s\-_.(].*\.json$/i.test(name)) return { file: 'tombstones' }
  const data = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})[\s\-_.(].*\.json$/i.exec(name)
  return data ? { file: 'data', id: data[1].toLowerCase() } : null
}

/** The most ancestors a copy of library.json lists. */
const MAX_LINEAGE = 64

/** The most versions of library.json a PC keeps for merging, and the most bytes they take in all. */
export const MAX_VERSIONS = 12
export const MAX_VERSIONS_BYTES = 25 * 1024 * 1024

/**
 * Of the versions kept (the oldest first), those to forget: the newest are kept while they fit
 * within MAX_VERSIONS and MAX_VERSIONS_BYTES, and from the first that doesn't, all older go.
 */
export function versionsToForget<T extends { key: string; bytes: number }>(versions: T[], maxCount = MAX_VERSIONS, maxBytes = MAX_VERSIONS_BYTES): string[] {
  let [count, bytes, full] = [0, 0, false]
  const forget: string[] = []
  for (const v of [...versions].reverse()) {
    if (!full && count < maxCount && bytes + v.bytes <= maxBytes) {
      count++
      bytes += v.bytes
    } else {
      full = true
      forget.push(v.key)
    }
  }
  return forget
}

export const emptyTombstones = (): Tombstones => ({ books: {}, collections: {} })

const isTime = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
const isWriteId = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,64}$/.test(value)

/** The lineage of a copy of library.json, if it has a sound one. */
export function parseLineage(value: unknown): Lineage | undefined {
  const v = value as Partial<Lineage> | undefined
  if (!v || typeof v !== 'object' || !isWriteId(v.id) || !Array.isArray(v.from)) return undefined
  return { id: v.id, ...(isTime(v.at) ? { at: v.at } : {}), from: v.from.filter(isWriteId).slice(0, MAX_LINEAGE) }
}

/** The write ids a copy of library.json comes from, itself first. */
export function lineageIds(file: Pick<LibraryFile, 'sync'>): string[] {
  return file.sync ? [file.sync.id, ...file.sync.from] : []
}

/** Lineage for a new write made at `at`: what this one was made from, none twice. */
export function nextLineage(id: string, at: number, ...from: string[][]): Lineage {
  return { id, at, from: [...new Set(from.flat())].slice(0, MAX_LINEAGE) }
}

/** tombstones.json as it is read: anything that isn't a tombstone is passed over. */
export function parseTombstones(value: unknown): Tombstones {
  const v = value as Partial<Tombstones> | undefined
  const times = (record: unknown): Record<string, number> => {
    const out: Record<string, number> = {}
    if (record && typeof record === 'object' && !Array.isArray(record)) {
      for (const [id, at] of Object.entries(record)) if (isWriteId(id) && isTime(at)) out[id] = at
    }
    return out
  }
  if (!v || typeof v !== 'object') return emptyTombstones()
  return { ...(isTime(v.restoredAt) && v.restoredAt ? { restoredAt: v.restoredAt } : {}), books: times(v.books), collections: times(v.collections) }
}

/** Two sets of tombstones as one: each removal at its later time, none from before the last restore. */
export function mergeTombstones(a: Tombstones, b: Tombstones): Tombstones {
  const restoredAt = Math.max(a.restoredAt ?? 0, b.restoredAt ?? 0)
  const merge = (x: Record<string, number>, y: Record<string, number>): Record<string, number> => {
    const out: Record<string, number> = {}
    for (const [id, at] of [...Object.entries(x), ...Object.entries(y)]) if (at >= restoredAt) out[id] = Math.max(out[id] ?? 0, at)
    return out
  }
  return { ...(restoredAt ? { restoredAt } : {}), books: merge(a.books, b.books), collections: merge(a.collections, b.collections) }
}

/** Whether two values are the same: values as they are, objects by their JSON (keys in order). */
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  return canonicalJson(a) === canonicalJson(b)
}

/** Whether two records say the same, field by field. */
function sameRecord(a: object, b: object): boolean {
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>]
  const keys = Object.keys(x).filter((key) => x[key] !== undefined)
  if (keys.length !== Object.keys(y).filter((key) => y[key] !== undefined).length) return false
  return keys.every((key) => same(x[key], y[key]))
}

/** Whether two lists of records hold the same, whatever order they are in. */
function sameRecords<T extends { id: string }>(a: T[], b: T[]): boolean {
  if (a.length !== b.length) return false
  const there = byId(b)
  return a.every((record) => {
    const other = there.get(record.id)
    return !!other && sameRecord(record, other)
  })
}
const byId = <T extends { id: string }>(list: T[]): Map<string, T> => new Map(list.map((x) => [x.id, x]))

/** What a merge met: fields both PCs changed, each its own way (this PC's kept). */
export interface MergeCounts {
  conflicts: number
}

/** Field by field: this PC's value where it changed since `base`, the other PC's where not. */
function mergeFields<T extends object>(base: T | undefined, ours: T, theirs: T, counts?: MergeCounts): T {
  const was = (base ?? {}) as Record<string, unknown>
  const here = ours as Record<string, unknown>
  const there = theirs as Record<string, unknown>
  const merged: Record<string, unknown> = {}
  for (const key of new Set([...Object.keys(there), ...Object.keys(here)])) {
    const changedHere = !same(here[key], was[key])
    if (counts && changedHere && !same(there[key], was[key]) && !same(here[key], there[key])) counts.conflicts++
    const value = changedHere ? here[key] : there[key]
    if (value !== undefined) merged[key] = value
  }
  return merged as T
}

/** Settings that are one thing, not merged key by key. */
const WHOLE_SETTINGS = new Set(['libraryBounds', 'readerBounds'])

const isPlainObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * Settings merged key by key, and so are the objects in them (the reader settings, the goals,
 * a type style's layout), each key as either PC changed it since `base`, this PC's where both did.
 */
function mergeNested(base: unknown, ours: unknown, theirs: unknown, whole = false): unknown {
  if (whole || !isPlainObject(ours) || !isPlainObject(theirs) || (base !== undefined && !isPlainObject(base))) return same(ours, base) ? theirs : ours
  const was = (base ?? {}) as Record<string, unknown>
  const merged: Record<string, unknown> = {}
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(ours)])) {
    // (a window's place and size go together)
    const value = mergeNested(was[key], ours[key], theirs[key], WHOLE_SETTINGS.has(key))
    if (value !== undefined) merged[key] = value
  }
  return merged
}

/** A record with the fields of another, in place: code that holds the record (an import under way) keeps it. */
function refill<T extends object>(record: T, fields: T): T {
  for (const key of Object.keys(record)) if (!(key in fields)) delete (record as Record<string, unknown>)[key]
  return Object.assign(record, fields)
}

/** A book on both PCs: its fields merged, the later place read, the later opening. */
function mergeBook(base: BookRecord | undefined, ours: BookRecord, theirs: BookRecord, counts?: MergeCounts): BookRecord {
  const merged = mergeFields(base, ours, theirs, counts)
  const [here, there] = [ours.placeAt ?? 0, theirs.placeAt ?? 0]
  // (as late, or no time, as 1.10 leaves it: the field merge has it)
  if (here !== there) {
    const later = here > there ? ours : theirs
    merged.progress = later.progress
    merged.placeAt = later.placeAt
  }
  const opened = Math.max(ours.lastOpenedAt ?? 0, theirs.lastOpenedAt ?? 0)
  if (opened) merged.lastOpenedAt = opened
  return merged
}

/**
 * A collection's books: added on either PC kept, removed on either PC gone. Where both changed
 * it, those it had stay in their order and those added follow, by id: the same on every PC.
 */
function mergeIds(base: string[], ours: string[], theirs: string[]): string[] {
  if (same(ours, base)) return theirs
  if (same(theirs, base)) return ours
  const kept = base.filter((id) => ours.includes(id) && theirs.includes(id))
  const added = [...new Set([...ours, ...theirs])].filter((id) => !base.includes(id)).sort()
  return [...kept, ...added]
}

/** Records in an order that is the same on every PC: books by their order, collections by when they were made, then by id. */
const byOrder = (a: BookRecord, b: BookRecord): number => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const byMaking = (a: Collection, b: Collection): number => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** A library without the books and collections removed (since the last restore), nor them in collections. */
export function withoutRemoved(file: LibraryFile, tombstones: Tombstones): LibraryFile {
  const restore = Math.max(file.restoredAt ?? 0, tombstones.restoredAt ?? 0)
  const removed = (record: Record<string, number>, id: string): boolean => record[id] !== undefined && record[id] >= restore
  const books = file.books.filter((b) => !removed(tombstones.books, b.id))
  const ids = new Set(books.map((b) => b.id))
  const collections = file.collections
    .filter((c) => !removed(tombstones.collections, c.id))
    .map((c) => (c.bookIds.every((id) => ids.has(id)) ? c : { ...c, bookIds: c.bookIds.filter((id) => ids.has(id)) }))
  return { ...file, books, collections }
}

/** Whether two copies of library.json say the same: their lineage, and the order books and collections are listed in, aside. */
export function sameLibrary(a: LibraryFile, b: LibraryFile): boolean {
  return (
    sameRecords(a.books, b.books) &&
    sameRecords(a.collections, b.collections) &&
    same(a.settings, b.settings) &&
    same(a.stats, b.stats) &&
    a.restoredAt === b.restoredAt &&
    a.version === b.version
  )
}

/**
 * The library another PC wrote (`theirs`) with this PC's (`ours`), from their common ancestor
 * `base`, and the books and collections removed. A copy from a later restore from a backup is
 * taken whole; a copy made by Pagewell 1.11 or later from before the restore this PC has, not
 * at all. This PC's book records are changed in place. The reading time is the caller's (it
 * keeps the larger value per day: mergeStats).
 */
export function mergeLibraries(base: LibraryFile, ours: LibraryFile, theirs: LibraryFile, tombstones: Tombstones, counts?: MergeCounts): LibraryFile {
  const [ourRestore, theirRestore] = [ours.restoredAt ?? 0, theirs.restoredAt ?? 0]
  const live = (file: LibraryFile): LibraryFile => withoutRemoved(file, tombstones)
  if (theirRestore > ourRestore) return live(theirs)
  // (a copy with lineage but without this restore was written before it; one without lineage, by 1.10)
  if (ourRestore > theirRestore && theirs.sync) return live(ours)

  const was = byId(base.books)
  const there = byId(theirs.books)
  const here = new Set(ours.books.map((b) => b.id))
  const books: BookRecord[] = []
  for (const o of ours.books) {
    const t = there.get(o.id)
    // (a book the same in both, most of them, is left as it is)
    books.push(t && !sameRecord(o, t) ? refill(o, mergeBook(was.get(o.id), o, t, counts)) : o)
  }
  for (const t of theirs.books) if (!here.has(t.id)) books.push(t)
  // the order of the books is one thing: a PC that reordered them (1.10 numbers them all anew) has it whole
  const reordered = (list: BookRecord[]): boolean => list.some((b) => was.has(b.id) && was.get(b.id)!.order !== b.order)
  const orderFrom = reordered(ours.books) ? byId(ours.books) : reordered(theirs.books) ? there : null
  if (orderFrom) {
    for (const b of books) {
      const order = orderFrom.get(b.id)?.order
      if (order !== undefined) b.order = order
    }
  }

  const wasCollection = byId(base.collections)
  const thereCollection = byId(theirs.collections)
  const hereCollection = new Set(ours.collections.map((c) => c.id))
  const collections: Collection[] = []
  for (const o of ours.collections) {
    const t = thereCollection.get(o.id)
    const b = wasCollection.get(o.id)
    collections.push(t ? { ...mergeFields(b, o, t, counts), bookIds: mergeIds(b?.bookIds ?? [], o.bookIds, t.bookIds) } : o)
  }
  for (const t of theirs.collections) if (!hereCollection.has(t.id)) collections.push(t)

  return live({
    version: 1,
    books: books.sort(byOrder),
    collections: collections.sort(byMaking),
    settings: mergeNested(base.settings, ours.settings, theirs.settings) as AppSettings,
    stats: theirs.stats,
    // (the files' own restore: tombstones.json can come before the library.json of its restore)
    ...(Math.max(ourRestore, theirRestore) ? { restoredAt: Math.max(ourRestore, theirRestore) } : {}),
    ...(ours.sync ? { sync: ours.sync } : {})
  })
}
