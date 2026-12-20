import { describe, expect, it } from 'vitest'
import { applyNoteChanges, DELETED_NOTE_KEPT_MS, laterRestore, mergeNotes, noteChanges, putsOf, withoutOldDeletes } from '../src/main/notes-merge'
import type { Annotation, BookData, Bookmark, NoteChange } from '../src/shared/types'

const hl = (id: string, at: number, more: Partial<Annotation> = {}): Annotation => ({
  id,
  color: 'yellow',
  cfi: `epubcfi(/6/4!/4/2,/1:${at % 100},/1:${(at % 100) + 5})`,
  text: id,
  createdAt: at,
  updatedAt: at,
  ...more
})
const bm = (id: string, at: number): Bookmark => ({ id, cfi: `epubcfi(/6/4!/4/${at})`, createdAt: at })
const data = (annotations: Annotation[] = [], bookmarks: Bookmark[] = [], more: Partial<BookData> = {}): BookData => ({
  annotations,
  bookmarks,
  ...more
})
const ids = (d: Pick<BookData, 'annotations' | 'bookmarks'>): string[] => [...d.annotations, ...d.bookmarks].map((n) => n.id).sort()
/** Now, in these tests: a little after the times they give notes (and well within 30 days of them). */
const T = 1_000_000
const apply = (d: BookData, ...changes: NoteChange[]): BookData => applyNoteChanges(d, changes, T)
const merge = (a: BookData, b: BookData, now = T): Pick<BookData, 'annotations' | 'bookmarks' | 'deleted'> => mergeNotes(a, b, now)

describe('applyNoteChanges', () => {
  it('adds and edits a highlight; an edit older than the copy kept is passed over', () => {
    let d = apply(data(), { list: 'annotations', op: 'put', item: hl('a', 10) })
    d = apply(d, { list: 'annotations', op: 'put', item: hl('a', 20, { color: 'blue' }) })
    d = apply(d, { list: 'annotations', op: 'put', item: hl('a', 15, { color: 'pink' }) })
    expect(d.annotations).toEqual([hl('a', 20, { color: 'blue' })])
  })

  it('deletes a highlight and keeps what it was, its note too', () => {
    const d = apply(data([hl('a', 10, { note: 'my thought' }), hl('b', 10)]), { list: 'annotations', op: 'delete', id: 'a', at: 50 })
    expect(ids(d)).toEqual(['b'])
    expect(d.deleted).toEqual([{ list: 'annotations', id: 'a', at: 50, item: hl('a', 10, { note: 'my thought' }) }])
  })

  it('deletes later than the copy deleted, even when this clock is behind it', () => {
    const d = apply(data([hl('a', 1000)]), { list: 'annotations', op: 'delete', id: 'a', at: 400 })
    expect(d.deleted?.[0].at).toBe(1001)
    // a copy as old as the one deleted doesn't bring it back
    expect(ids(apply(d, { list: 'annotations', op: 'put', item: hl('a', 1000) }))).toEqual([])
  })

  it('adds and deletes a bookmark', () => {
    let d = apply(data(), { list: 'bookmarks', op: 'put', item: bm('m', 10) })
    expect(ids(d)).toEqual(['m'])
    d = apply(d, { list: 'bookmarks', op: 'delete', id: 'm', at: 20 })
    expect(ids(d)).toEqual([])
    expect(d.deleted).toHaveLength(1)
  })

  it('sets anchor fields without a new time, takes one sent as null away, and touches nothing else', () => {
    const before = hl('a', 10, { note: 'kept', lostIn: 'v1' } as Partial<Annotation>)
    const d = apply(data([before]), {
      list: 'annotations',
      op: 'anchor',
      id: 'a',
      fields: { cfi: 'epubcfi(/6/8!/4/2,/1:0,/1:5)', anchoredIn: 'v2', lostIn: null, chapter: 'II', progress: 0.5 }
    })
    expect(d.annotations[0]).toEqual({ ...hl('a', 10, { note: 'kept' }), cfi: 'epubcfi(/6/8!/4/2,/1:0,/1:5)', anchoredIn: 'v2', chapter: 'II', progress: 0.5 })
    expect(d.annotations[0].updatedAt).toBe(10)
  })

  it('passes over an anchor change for a note it hasn\'t, or one deleted', () => {
    const start = apply(data([hl('a', 10)]), { list: 'annotations', op: 'delete', id: 'a', at: 20 })
    const d = apply(
      start,
      { list: 'annotations', op: 'anchor', id: 'a', fields: { anchoredIn: 'v2' } },
      { list: 'annotations', op: 'anchor', id: 'nobody', fields: { anchoredIn: 'v2' } }
    )
    expect(d).toEqual(start)
  })

  it("keeps the anchor taken from the book file when the reader's copy hasn't one", () => {
    const anchored = { ...hl('a', 10), anchoredIn: 'v2' } as Annotation
    const d = apply(data([anchored]), { list: 'annotations', op: 'put', item: hl('a', 20, { color: 'blue' }) })
    expect(d.annotations[0]).toMatchObject({ color: 'blue', anchoredIn: 'v2', updatedAt: 20 })
  })
})

describe("a reader's edit and the anchor taken from the book file (C1)", () => {
  // anchored by C1: the words found again further on, after a new edition of the book
  const moved = { ...hl('a', 10, { chapter: 'II', progress: 0.4 }), cfi: 'epubcfi(/6/8!/4/40,/1:0,/1:5)', anchoredIn: 'hash2/3', quote: { exact: 'a', prefix: '', suffix: '' } } as Annotation
  // a window that still holds the highlight as it was before that, recoloured
  const stale = hl('a', 20, { color: 'blue', note: 'mine', chapter: 'I', progress: 0.1 })

  it("a put changes the reader's fields of a stored highlight, never where an anchor change put it", () => {
    const d = apply(data([moved]), { list: 'annotations', op: 'put', item: stale })
    expect(d.annotations[0]).toEqual({ ...stale, cfi: moved.cfi, anchoredIn: 'hash2/3', quote: moved.quote, chapter: 'II', progress: 0.4 })
  })

  it('a put over a highlight no anchor change has written is taken as sent', () => {
    const d = apply(data([hl('a', 10, { chapter: 'I' })]), { list: 'annotations', op: 'put', item: { ...hl('a', 20), cfi: 'epubcfi(/6/4!/4/2,/1:1,/1:6)' } })
    expect(d.annotations[0]).toEqual({ ...hl('a', 20, { chapter: 'I' }), cfi: 'epubcfi(/6/4!/4/2,/1:1,/1:6)' })
  })

  it("two PCs' copies: the reader's fields of the later one, and the anchor of the anchored one", () => {
    for (const merged of [merge(data([moved]), data([stale])), merge(data([stale]), data([moved]))]) {
      expect(merged.annotations[0]).toEqual({ ...stale, cfi: moved.cfi, anchoredIn: 'hash2/3', quote: moved.quote, chapter: 'II', progress: 0.4 })
    }
  })
})

describe('mergeNotes', () => {
  it("keeps both PCs' new highlights: one missing from a copy is not deleted by that", () => {
    const seed = [hl('s', 1)]
    const a = data([...seed, hl('a1', 10), hl('a2', 11)])
    const b = data([...seed, hl('b1', 12)], [bm('m', 13)])
    expect(ids(merge(a, b))).toEqual(['a1', 'a2', 'b1', 'm', 's'])
    expect(ids(merge(b, a))).toEqual(['a1', 'a2', 'b1', 'm', 's'])
  })

  it('takes the later copy of a highlight edited on both, the same on both PCs', () => {
    const a = data([hl('x', 10, { color: 'blue' })])
    const b = data([hl('x', 20, { color: 'pink', note: 'later' })])
    expect(merge(a, b).annotations).toEqual([hl('x', 20, { color: 'pink', note: 'later' })])
    expect(merge(b, a).annotations).toEqual([hl('x', 20, { color: 'pink', note: 'later' })])
  })

  it('deletes a copy made before the delete, from either side', () => {
    const deleted = apply(data([hl('x', 10)]), { list: 'annotations', op: 'delete', id: 'x', at: 30 })
    const other = data([hl('x', 10)])
    expect(ids(merge(deleted, other))).toEqual([])
    expect(ids(merge(other, deleted))).toEqual([])
    expect(merge(other, deleted).deleted).toHaveLength(1)
  })

  it("keeps a note edited after another PC's delete, and the delete with it", () => {
    const deleted = apply(data([hl('x', 10)]), { list: 'annotations', op: 'delete', id: 'x', at: 30 })
    const edited = data([hl('x', 40, { note: 'written later' })])
    for (const merged of [merge(deleted, edited), merge(edited, deleted)]) {
      expect(merged.annotations).toEqual([hl('x', 40, { note: 'written later' })])
      expect(merged.deleted).toHaveLength(1)
    }
  })

  it("keeps the note's words written on another PC before a later delete of it", () => {
    const deleted = apply(data([hl('x', 10)]), { list: 'annotations', op: 'delete', id: 'x', at: 50 })
    const edited = data([hl('x', 40, { note: 'written on B' })])
    for (const merged of [merge(deleted, edited), merge(edited, deleted)]) {
      expect(merged.annotations).toEqual([])
      expect(merged.deleted).toEqual([{ list: 'annotations', id: 'x', at: 50, item: hl('x', 40, { note: 'written on B' }) }])
    }
    // ...and when that edit comes to this PC as a put
    expect(apply(deleted, { list: 'annotations', op: 'put', item: hl('x', 40, { note: 'written on B' }) }).deleted).toEqual([
      { list: 'annotations', id: 'x', at: 50, item: hl('x', 40, { note: 'written on B' }) }
    ])
  })

  it('keeps what a deleted highlight was when two deletes of it meet', () => {
    const one = data([], [], { deleted: [{ list: 'annotations', id: 'x', at: 30, item: hl('x', 10, { note: 'kept' }) }] })
    const two = data([], [], { deleted: [{ list: 'annotations', id: 'x', at: 35 }] })
    for (const merged of [merge(one, two), merge(two, one)]) {
      expect(merged.deleted).toEqual([{ list: 'annotations', id: 'x', at: 35, item: hl('x', 10, { note: 'kept' }) }])
    }
  })

  it('of two copies as late, keeps the one anchored more recently, whichever side it is on', () => {
    const plain = hl('x', 10)
    const anchored = { ...hl('x', 10), quote: { exact: 'x', prefix: '', suffix: '' }, anchoredIn: 'v2' } as Annotation
    expect(merge(data([plain]), data([anchored])).annotations).toEqual([anchored])
    expect(merge(data([anchored]), data([plain])).annotations).toEqual([anchored])
    const older = { ...anchored, anchoredIn: 'v1' } as Annotation
    expect(merge(data([older]), data([anchored])).annotations).toEqual([anchored])
    expect(merge(data([anchored]), data([older])).annotations).toEqual([anchored])
  })

  it('merges to the same notes in either order, and again to the same', () => {
    const a = apply(data([hl('s', 1), hl('a', 10)], [bm('m', 5)]), { list: 'bookmarks', op: 'delete', id: 'm', at: 20 })
    const b = data([hl('s', 3, { color: 'green' }), hl('b', 12)], [bm('m', 5), bm('n', 6)])
    const ab = merge(a, b)
    const ba = merge(b, a)
    const sorted = (d: Pick<BookData, 'annotations' | 'bookmarks' | 'deleted'>): unknown => ({
      annotations: [...d.annotations].sort((x, y) => x.id.localeCompare(y.id)),
      bookmarks: [...d.bookmarks].sort((x, y) => x.id.localeCompare(y.id)),
      deleted: d.deleted
    })
    expect(sorted(ab)).toEqual(sorted(ba))
    expect(sorted(merge({ ...a, ...ab }, b))).toEqual(sorted(ab))
    expect(ids(ab)).toEqual(['a', 'b', 'n', 's'])
  })
})

describe('what a deleted note was, kept for 30 days', () => {
  const day = 24 * 60 * 60 * 1000
  const deletedAt = 1_000 * day
  const gone = applyNoteChanges(data([hl('a', 10, { note: 'my words' })]), [{ list: 'annotations', op: 'delete', id: 'a', at: deletedAt }], deletedAt)

  it('keeps it for 30 days to settle an edit made meanwhile, then only the delete', () => {
    const later = (days: number): BookData => applyNoteChanges(gone, [], deletedAt + days * day)
    expect(later(29).deleted).toEqual([{ list: 'annotations', id: 'a', at: deletedAt, item: hl('a', 10, { note: 'my words' }) }])
    expect(later(31).deleted).toEqual([{ list: 'annotations', id: 'a', at: deletedAt }])
    expect(DELETED_NOTE_KEPT_MS).toBe(30 * day)
  })

  it('forgets it when merging, and the delete still holds against an old copy', () => {
    const merged = merge(gone, data([hl('a', 10, { note: 'my words' })]), deletedAt + 31 * day)
    expect(merged.annotations).toEqual([])
    expect(merged.deleted).toEqual([{ list: 'annotations', id: 'a', at: deletedAt }])
  })

  it('says when a book holds any to forget', () => {
    expect(withoutOldDeletes(gone, deletedAt + 29 * day)).toBeNull()
    expect(withoutOldDeletes(gone, deletedAt + 31 * day)?.deleted).toEqual([{ list: 'annotations', id: 'a', at: deletedAt }])
  })
})

describe('laterRestore', () => {
  it('names the copy from a later restore from a backup, which is taken whole; none when both come from the same', () => {
    expect(laterRestore(data([], [], { restoredAt: 50 }), data())).toBe('ours')
    expect(laterRestore(data(), data([], [], { restoredAt: 50 }))).toBe('theirs')
    expect(laterRestore(data([], [], { restoredAt: 40 }), data([], [], { restoredAt: 50 }))).toBe('theirs')
    expect(laterRestore(data([], [], { restoredAt: 50 }), data([], [], { restoredAt: 50 }))).toBeNull()
    expect(laterRestore(data(), data())).toBeNull()
    expect(laterRestore(data([], [], { restoredAt: Number.NaN }), data())).toBeNull()
  })
})

describe('changes a window sends', () => {
  it('takes changes, and passes over anything that is not one', () => {
    const sent = [
      { list: 'annotations', op: 'put', item: hl('a', 1) },
      { list: 'bookmarks', op: 'delete', id: 'm', at: 5 },
      { list: 'annotations', op: 'anchor', id: 'a', fields: { anchoredIn: 'v2', lostIn: null, color: 'red', note: 'no' } },
      { list: 'books', op: 'delete', id: 'x', at: 1 },
      { list: 'annotations', op: 'put', item: { color: 'yellow' } },
      { list: 'annotations', op: 'delete', id: 'a', at: Number.NaN },
      null,
      'put'
    ]
    expect(noteChanges(sent)).toEqual([
      { list: 'annotations', op: 'put', item: hl('a', 1) },
      { list: 'bookmarks', op: 'delete', id: 'm', at: 5 },
      { list: 'annotations', op: 'anchor', id: 'a', fields: { anchoredIn: 'v2', lostIn: null } }
    ])
    expect(noteChanges({ list: 'annotations' })).toEqual([])
  })

  it('takes lists as puts only: what a list leaves out is not deleted', () => {
    expect(putsOf({ annotations: [hl('a', 1)], bookmarks: [bm('m', 2)] })).toEqual([
      { list: 'annotations', op: 'put', item: hl('a', 1) },
      { list: 'bookmarks', op: 'put', item: bm('m', 2) }
    ])
    const d = data([hl('a', 1), hl('b', 2)])
    expect(ids(applyNoteChanges(d, putsOf({ annotations: [] })))).toEqual(['a', 'b'])
  })
})
