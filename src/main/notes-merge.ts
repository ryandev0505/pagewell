/**
 * A book's highlights, notes and bookmarks, changed one by one and merged item by item
 * (C2): two PCs that share a library folder each keep what the other added, and a delete
 * stays a delete. Pure functions, no files.
 */
import { ANCHOR_FIELDS } from '../shared/types'
import type { AnchorChange, Annotation, BookData, Bookmark, DeletedNote, NoteChange, NoteList } from '../shared/types'

type Note = Annotation | Bookmark

/** The most changes a window sends at once that are taken. */
const MAX_CHANGES = 10_000

/**
 * How long what a deleted note was is kept with its delete: an edit of it made meanwhile on
 * another PC is settled against it. Then only the delete itself (id, time) is kept (PRIVACY.md).
 */
export const DELETED_NOTE_KEPT_MS = 30 * 24 * 60 * 60 * 1000

/** Deletes with what was deleted forgotten once it was DELETED_NOTE_KEPT_MS ago. */
function forgetOld(deleted: DeletedNote[], now: number): DeletedNote[] {
  return deleted.map((d) => (d.item && now - d.at > DELETED_NOTE_KEPT_MS ? { list: d.list, id: d.id, at: d.at } : d))
}

/** A book's data with what notes deleted long ago were forgotten; null when there is none. */
export function withoutOldDeletes(data: BookData, now = Date.now()): BookData | null {
  if (!data.deleted?.some((d) => d.item && now - d.at > DELETED_NOTE_KEPT_MS)) return null
  return { ...data, deleted: forgetOld(data.deleted, now) }
}

/** A value as JSON with each object's keys in order: two values are the same when it is. */
export function canonicalJson(value: unknown): string {
  const sorted = (_key: string, v: unknown): unknown =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v
  return JSON.stringify(value, sorted) ?? ''
}

/** When a highlight was last changed by the reader (a bookmark, made): the later copy wins. */
export function noteStamp(note: Note): number {
  const at = (note as Partial<Annotation>).updatedAt ?? note.createdAt
  return typeof at === 'number' && Number.isFinite(at) ? at : 0
}

/** A note's anchor fields, as they are. */
function anchorsOf(note: Note): AnchorChange {
  const fields: AnchorChange = {}
  for (const key of ANCHOR_FIELDS) {
    const value = (note as unknown as Record<string, unknown>)[key]
    if (value !== undefined) fields[key] = value
  }
  return fields
}

/** A note with anchor fields set; one given as null is taken away. Nothing else changes. */
function withAnchors<T extends Note>(note: T, fields: AnchorChange): T {
  const next = { ...note } as unknown as Record<string, unknown>
  for (const key of ANCHOR_FIELDS) {
    const value = fields[key]
    if (value === undefined) continue
    if (value === null) delete next[key]
    else next[key] = value
  }
  return next as unknown as T
}

const deletedKey = (list: NoteList, id: string): string => `${list}/${id}`

/** Whether an anchor change (C1) has written a note's anchor fields: a reader's put leaves them be. */
function isAnchored(note: Note): boolean {
  const n = note as { anchoredIn?: unknown; lostIn?: unknown }
  return n.anchoredIn !== undefined || n.lostIn !== undefined
}

/** A note with the anchor fields of another copy of it, and none of its own. */
function withAnchorsOf<T extends Note>(note: T, source: Note): T {
  const next = { ...note } as unknown as Record<string, unknown>
  for (const key of ANCHOR_FIELDS) delete next[key]
  return { ...next, ...anchorsOf(source) } as unknown as T
}

/**
 * The copy of a note whose anchor is kept: the one anchored in the larger file key (C1),
 * then the one with the larger anchor fields, so every PC keeps the same.
 */
function anchorSource(a: Note, b: Note): Note {
  const [aa, ab] = [String((a as { anchoredIn?: unknown }).anchoredIn ?? ''), String((b as { anchoredIn?: unknown }).anchoredIn ?? '')]
  if (aa !== ab) return aa > ab ? a : b
  return canonicalJson(anchorsOf(a)) >= canonicalJson(anchorsOf(b)) ? a : b
}

/**
 * Of two copies of one note, the one kept: the reader's fields of the later (of two as late,
 * the larger JSON), and the anchor fields of anchorSource, so every PC keeps the same.
 */
function laterNote<T extends Note>(a: T, b: T): T {
  const [sa, sb] = [noteStamp(a), noteStamp(b)]
  const later = sa !== sb ? (sa > sb ? a : b) : canonicalJson(a) >= canonicalJson(b) ? a : b
  return withAnchorsOf(later, anchorSource(a, b))
}

/** Of two records of one delete, the one kept: the later, then the one that keeps what was deleted. */
function laterDelete(a: DeletedNote, b: DeletedNote): DeletedNote {
  const kept = a.at !== b.at ? (a.at > b.at ? a : b) : canonicalJson(a) >= canonicalJson(b) ? a : b
  const other = kept === a ? b : a
  return kept.item || !other.item ? kept : { ...kept, item: other.item }
}

/** A delete with the latest copy of what it deleted: the words of a note edited meanwhile are kept too. */
function withLatestItem(d: DeletedNote, note: Note): DeletedNote {
  return d.item && noteStamp(d.item) >= noteStamp(note) ? d : { ...d, item: note }
}

/** A note is shown unless deleted at or after its last change. */
function isLive(deleted: Map<string, DeletedNote>, list: NoteList, note: Note): boolean {
  const gone = deleted.get(deletedKey(list, note.id))
  return !gone || noteStamp(note) > gone.at
}

/**
 * A book's data with changes made: notes added, edited, deleted (and kept as deleted), or their
 * anchors set. A put older than the copy kept, or than its delete, is passed over.
 */
export function applyNoteChanges(data: BookData, changes: NoteChange[], now = Date.now()): BookData {
  const lists: Record<NoteList, Note[]> = { annotations: [...data.annotations], bookmarks: [...data.bookmarks] }
  const deleted = new Map((data.deleted ?? []).map((d) => [deletedKey(d.list, d.id), d]))
  for (const change of changes) {
    const list = lists[change.list]
    const id = change.op === 'put' ? change.item.id : change.id
    const index = list.findIndex((n) => n.id === id)
    const gone = deleted.get(deletedKey(change.list, id))
    if (change.op === 'put') {
      const item = change.item
      if (gone && gone.at >= noteStamp(item)) {
        deleted.set(deletedKey(change.list, id), withLatestItem(gone, item))
        continue
      }
      if (index < 0) list.push(item)
      else if (noteStamp(item) >= noteStamp(list[index])) {
        // where an anchor change put it stays: a window can hold it as it was before that
        const stored = list[index]
        list[index] = isAnchored(stored) ? withAnchorsOf(item, stored) : ({ ...anchorsOf(stored), ...item } as Note)
      }
    } else if (change.op === 'delete') {
      const old = index >= 0 ? list[index] : undefined
      // (later than the copy deleted, whatever this PC's clock says)
      const at = Math.max(change.at, old ? noteStamp(old) + 1 : 0, gone?.at ?? 0)
      if (old) list.splice(index, 1)
      deleted.set(deletedKey(change.list, id), { list: change.list, id, at, ...(old ? { item: old } : gone?.item ? { item: gone.item } : {}) })
    } else if (index >= 0) {
      list[index] = withAnchors(list[index], change.fields)
    }
  }
  return {
    ...data,
    annotations: lists.annotations as Annotation[],
    bookmarks: lists.bookmarks as Bookmark[],
    ...(deleted.size ? { deleted: forgetOld([...deleted.values()], now) } : {})
  }
}

/** Two copies of a list by id, each note the later of its copies; this side's order first. */
function mergeList<T extends Note>(ours: T[], theirs: T[]): T[] {
  const there = new Map(theirs.map((n) => [n.id, n]))
  const here = new Set(ours.map((n) => n.id))
  const merged = ours.map((n) => {
    const other = there.get(n.id)
    return other ? laterNote(n, other) : n
  })
  for (const n of theirs) if (!here.has(n.id)) merged.push(n)
  return merged
}

/**
 * The highlights, notes and bookmarks of two copies of a book's data (this PC's and the file
 * another PC wrote): every note of either, the later copy of one on both, and none deleted
 * at or after its last change. A note missing from one copy is not deleted by that.
 */
export function mergeNotes(ours: BookData, theirs: BookData, now = Date.now()): Pick<BookData, 'annotations' | 'bookmarks' | 'deleted'> {
  const deleted = new Map<string, DeletedNote>()
  for (const d of [...(ours.deleted ?? []), ...(theirs.deleted ?? [])]) {
    if (!isDeletedNote(d)) continue
    const key = deletedKey(d.list, d.id)
    const had = deleted.get(key)
    deleted.set(key, had ? laterDelete(had, d) : d)
  }
  const live = <T extends Note>(list: NoteList, notes: T[]): T[] =>
    notes.filter((n) => {
      if (isLive(deleted, list, n)) return true
      const key = deletedKey(list, n.id)
      deleted.set(key, withLatestItem(deleted.get(key)!, n))
      return false
    })
  return {
    annotations: live('annotations', mergeList(ours.annotations, theirs.annotations)),
    bookmarks: live('bookmarks', mergeList(ours.bookmarks, theirs.bookmarks)),
    deleted: deleted.size ? forgetOld([...deleted.values()], now) : undefined
  }
}

/**
 * Of two copies of a book's data in one library, the one from a later restore from a backup:
 * it is taken whole, not merged with the other, so that the restore is not undone. null when
 * both come from the same restore (or none): they are merged.
 */
export function laterRestore(ours: BookData, theirs: BookData): 'ours' | 'theirs' | null {
  const at = (d: BookData): number => (typeof d.restoredAt === 'number' && Number.isFinite(d.restoredAt) ? d.restoredAt : 0)
  return at(ours) === at(theirs) ? null : at(ours) > at(theirs) ? 'ours' : 'theirs'
}

/** A book's caches: never merged, nor a reason to write a file again (they come from the book). */
const CACHE_FIELDS = ['locations', 'locationsVersion', 'pageCounts'] as const
/** Where a book is read to, kept or taken together. */
const PLACE_FIELDS = ['location', 'progress', 'placeAt'] as const

function setField(data: BookData, key: keyof BookData, value: unknown): void {
  if (value === undefined) delete data[key]
  else (data as unknown as Record<string, unknown>)[key] = value
}

/**
 * Two copies of a book's data in one library: this PC's and the file another PC wrote. A
 * copy from a later restore is taken whole (laterRestore). Otherwise the notes are merged note
 * by note; the place is the later one (placeAt; of two as late, the file's); the caches stay as
 * they are here; and the rest comes from `fieldsFrom`: the file's when it is taken in, this PC's
 * when a change made here waits to be written over it.
 */
export function mergeBookData(ours: BookData, theirs: BookData, fieldsFrom: 'ours' | 'theirs', now = Date.now()): BookData {
  const restored = laterRestore(ours, theirs)
  if (restored) return restored === 'theirs' ? theirs : ours
  const merged: BookData = { ...(fieldsFrom === 'theirs' ? theirs : ours) }
  const place = (ours.placeAt ?? 0) > (theirs.placeAt ?? 0) ? ours : theirs
  for (const key of PLACE_FIELDS) setField(merged, key, place[key])
  for (const key of CACHE_FIELDS) setField(merged, key, ours[key] ?? theirs[key])
  return { ...merged, ...mergeNotes(ours, theirs, now) }
}

/** Whether two copies of a book's data say the same, caches aside. */
export function sameBookData(a: BookData, b: BookData): boolean {
  const withoutCaches = (d: BookData): BookData => {
    const copy = { ...d }
    for (const key of CACHE_FIELDS) delete copy[key]
    return copy
  }
  return canonicalJson(withoutCaches(a)) === canonicalJson(withoutCaches(b))
}

/** A list of highlights or bookmarks as puts: each added or changed, none deleted. */
export function putsOf(patch: Partial<BookData>): NoteChange[] {
  const puts: NoteChange[] = []
  for (const item of Array.isArray(patch.annotations) ? patch.annotations : []) {
    if (isNote(item)) puts.push({ list: 'annotations', op: 'put', item })
  }
  for (const item of Array.isArray(patch.bookmarks) ? patch.bookmarks : []) {
    if (isNote(item)) puts.push({ list: 'bookmarks', op: 'put', item })
  }
  return puts
}

function isNote(value: unknown): value is Annotation & Bookmark {
  return !!value && typeof value === 'object' && !Array.isArray(value) && typeof (value as Note).id === 'string' && (value as Note).id.length <= 200
}

function isNoteList(value: unknown): value is NoteList {
  return value === 'annotations' || value === 'bookmarks'
}

function isDeletedNote(value: unknown): value is DeletedNote {
  const d = value as DeletedNote
  return !!d && typeof d === 'object' && isNoteList(d.list) && typeof d.id === 'string' && typeof d.at === 'number' && Number.isFinite(d.at)
}

/** The changes a window sent, as far as they are changes: anything else is passed over. */
export function noteChanges(value: unknown): NoteChange[] {
  if (!Array.isArray(value)) return []
  const changes: NoteChange[] = []
  for (const c of value.slice(0, MAX_CHANGES) as Record<string, unknown>[]) {
    if (!c || typeof c !== 'object' || !isNoteList(c.list)) continue
    if (c.op === 'put' && isNote(c.item)) {
      changes.push({ list: c.list, op: 'put', item: c.item } as NoteChange)
    } else if (c.op === 'delete' && typeof c.id === 'string' && typeof c.at === 'number' && Number.isFinite(c.at)) {
      changes.push({ list: c.list, op: 'delete', id: c.id, at: c.at })
    } else if (c.op === 'anchor' && typeof c.id === 'string' && c.fields && typeof c.fields === 'object' && !Array.isArray(c.fields)) {
      const fields: AnchorChange = {}
      for (const key of ANCHOR_FIELDS) {
        const v = (c.fields as Record<string, unknown>)[key]
        if (v === null || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v)) || (!!v && typeof v === 'object')) fields[key] = v
      }
      changes.push({ list: c.list, op: 'anchor', id: c.id, fields })
    }
  }
  return changes
}
