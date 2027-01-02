// A book's data from two libraries made one (turning sync on where both have the book).
import { laterNotNames } from '../shared/not-names'
import type { Annotation, BookData, Bookmark } from '../shared/types'
import { timeOf } from './times'

type Note = Annotation | Bookmark

/** Worked out from the book's file, not made by the reader: those of the file kept stay. */
const CACHES = ['locations', 'locationsVersion', 'pageCounts']

/** What a highlight is on, or a bookmark's page begins with. */
const words = (n: Note): string => (n as Annotation).text ?? (n as Bookmark).excerpt ?? ''
const changedAt = (n: Note): number => (n as Annotation).updatedAt ?? n.createdAt ?? 0

/** Where a note is, as a key; a PDF's highlights of the same words on one page share it. */
const placeOf = (n: Note): string => (n.cfi ? `cfi ${n.cfi}` : `page ${n.page} ${(n as Annotation).text ?? ''}`)

const isRects = (value: unknown): value is number[][] => Array.isArray(value) && value.every(Array.isArray)

/** Whether a PDF's rectangles are the same, but for what another zoom rounds off (they are parts of the page). */
function sameRects(a: Note, b: Note): boolean {
  const [x, y] = [(a as Annotation).rects ?? [], (b as Annotation).rects ?? []]
  if (JSON.stringify(x) === JSON.stringify(y)) return true
  // (of a wrong shape, as a file can hold them)
  if (!isRects(x) || !isRects(y)) return false
  return x.length === y.length && x.every((r, i) => r.length === y[i].length && r.every((v, j) => Math.abs(v - y[i][j]) < 0.005))
}

/** What is known of where a note's words are, all one thing: the CFI holds them in the file the rest names. */
const WHERE = ['cfi', 'quote', 'anchoredIn', 'lostIn', 'earlierCfi', 'chapter', 'progress'] as const

/**
 * A note, where the other copy of it says its words are, if only that says what they are: it was
 * changed later on a PC with an older version, which knew no quote and left it where it was.
 */
function withPlaceOf<T extends Note>(note: T, other: Note): T {
  if (note.quote || !other.quote || words(note) !== words(other)) return note
  const there = { ...note }
  delete there.anchoredIn
  delete there.lostIn
  delete there.earlierCfi
  return Object.assign(there, Object.fromEntries(WHERE.filter((key) => other[key] !== undefined).map((key) => [key, other[key]])))
}

/**
 * One highlight of both libraries: the copy changed last, with its note. One without a note
 * keeps the other's: a note taken out can't be told from a new colour. What was written in each
 * is kept, the later first, for two made apart at one place (their ids differ), and where the
 * colours differ: it may be the colour that was changed last, and the note before. That makes
 * a copy later than either.
 */
function oneNote<T extends Note>(mine: T, theirs: T): T {
  const [later, earlier] = changedAt(theirs) > changedAt(mine) ? [theirs, mine] : [mine, theirs]
  const [note, other] = [(later as Annotation).note, (earlier as Annotation).note]
  const kept = withPlaceOf({ ...later, id: mine.id } as T, earlier)
  if (!other) return kept
  if (!note) return { ...kept, note: other }
  const edited = mine.id === theirs.id && (mine as Annotation).color === (theirs as Annotation).color
  if (edited || `\n\n${note}\n\n`.includes(`\n\n${other}\n\n`)) return kept
  return { ...kept, note: `${note}\n\n${other}`, updatedAt: changedAt(later) + 1 }
}

/**
 * The highlights (or bookmarks) of both. Two at one place are one: the page would be marked
 * twice, and one of the marks stay when a highlight is deleted. So are two with one id and the
 * same words, whose place (a CFI) was found anew in one library. Else one id at two places is
 * two highlights, and theirs gets an id of its own. In another file of the book
 * (`sameFile` false: another edition) one place is not the same words, unless they are. Nor is
 * it for one that isn't in this file (lostIn), or was last seen to be in place in another.
 */
function bothNotes<T extends Note>(mine: T[], theirs: T[], sameFile: boolean): T[] {
  const notes = [...mine]
  const byId = new Map(mine.map((n, i) => [n.id, i]))
  const byPlace = new Map<string, number[]>()
  const place = (i: number): void => {
    const at = byPlace.get(placeOf(notes[i]))
    if (at) at.push(i)
    else byPlace.set(placeOf(notes[i]), [i])
  }
  mine.forEach((_n, i) => place(i))
  // (one that was moved is still listed at the place it had)
  const sameCopy = (a: T, b: T): boolean => sameFile && !a.lostIn && !b.lostIn && (!a.anchoredIn || !b.anchoredIn || a.anchoredIn === b.anchoredIn)
  const isAt = (n: T, at: number): boolean => placeOf(notes[at]) === placeOf(n) && sameRects(notes[at], n) && (sameCopy(notes[at], n) || words(notes[at]) === words(n))
  for (const n of theirs) {
    const i = n.id ? byId.get(n.id) : undefined
    const moved = i !== undefined && !!n.cfi && !!notes[i].cfi && !!words(n) && words(notes[i]) === words(n)
    const same = moved ? i : byPlace.get(placeOf(n))?.find((at) => isAt(n, at))
    if (same !== undefined) {
      notes[same] = oneNote(notes[same], n)
      place(same)
      continue
    }
    let id = n.id
    for (let copy = 2; id && byId.has(id); copy++) id = `${n.id}-${copy}`
    byId.set(id, notes.length)
    notes.push(id === n.id ? n : { ...n, id })
    place(notes.length - 1)
  }
  return notes
}

/**
 * The highlights, or bookmarks, of two PCs that both began with `base`: one that only one of them
 * has changed is as that one has it, a note taken out too. `deleted`: whether the other PC says
 * it has deleted one; it is kept if it was changed here. (Where its words were found is no change
 * of the reader's, and is kept from either.)
 */
export function notesSince<T extends Note>(base: T[], mine: T[], theirs: T[], deleted: (n: T) => boolean): T[] {
  const [was, here, there] = [base, mine, theirs].map((list) => new Map(list.map((n) => [n.id, n])))
  const changed = (n: T): boolean => changedAt(n) !== changedAt(was.get(n.id)!)
  const kept = mine
    .filter((n) => !was.has(n.id) || there.has(n.id) || changed(n) || !deleted(n))
    .map((n) => {
      const other = was.has(n.id) ? there.get(n.id) : undefined
      if (!other || changed(n) === changed(other)) return n
      return changed(n) ? withPlaceOf(n, other) : withPlaceOf(other, n)
    })
  const came = theirs.filter((n) => {
    if (!was.has(n.id)) return true
    // (one that isn't here was deleted here)
    const own = here.get(n.id)
    return !!own && changed(n) === changed(own)
  })
  return bothNotes(kept, came, true)
}

/**
 * When the reader went to the place a book's data has, 0 when to none. A place that an older
 * version saved has no time: `written` is when its file was, if that is known.
 */
function placedAt(data: BookData, written: number): number {
  if (typeof data.location !== 'string') return 0
  if (data.placeAt === undefined) return written
  return typeof data.progress === 'number' ? timeOf(data, 'placeAt') : 0
}

/**
 * The data of a book two libraries have. The highlights, notes and bookmarks of both are kept
 * (one deleted in one of them comes back: nothing tells that it was deleted). Everything else
 * is one thing: the place, the zoom, the way pages turn, each choice for Chinese text. It is
 * the newer file's, or the other's where that has none; but the place is the one gone to last,
 * where the times tell (BookData.placeAt), and so is what was said of each name (notNames).
 * `mine` is unchanged where `theirs` brings nothing.
 * `sameFile`: both libraries have the same file of the book. `written`: when the file of each
 * was, where that is known. (Else a place with no time comes before any that has one, and after
 * the page a book has only opened at.)
 */
export function mergeBookData(mine: BookData, theirs: BookData, theirsNewer: boolean, sameFile: boolean, written: [number, number] = [1, 1]): BookData {
  const merged = { ...mine } as Record<string, unknown>
  for (const [key, value] of Object.entries(theirs)) {
    if (!CACHES.includes(key) && (theirsNewer || !(key in mine))) merged[key] = value
  }
  const [here, there] = [placedAt(mine, written[0]), placedAt(theirs, written[1])]
  if (sameFile && here !== there) {
    const { location, progress, placeAt, readAloud } = there > here ? theirs : mine
    Object.assign(merged, { location, progress, placeAt }, readAloud ? { readAloud } : {})
  } else {
    // (the time is that of the place kept)
    merged.placeAt = merged.location === mine.location ? mine.placeAt : theirs.placeAt
  }
  const notNames = laterNotNames(mine.notNames, theirs.notNames)
  if (notNames) merged.notNames = notNames
  if (mine.chinese && theirs.chinese) merged.chinese = theirsNewer ? { ...mine.chinese, ...theirs.chinese } : { ...theirs.chinese, ...mine.chinese }
  return { ...(merged as unknown as BookData), annotations: bothNotes(mine.annotations, theirs.annotations, sameFile), bookmarks: bothNotes(mine.bookmarks, theirs.bookmarks, sameFile) }
}
