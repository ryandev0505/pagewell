// Where the words of a book's highlights and bookmarks are in its file (C1), told by the window
// that looked for them, mark by mark: never as a list of marks, which would take away what
// another PC made since that window last had it. The window and the library each put it onto
// the marks they have.
import type { Annotation, BookData, Bookmark, TextQuote } from './types'

/**
 * All that is known of where a mark's words are. None of it is the reader's doing, and it is one
 * thing: a CFI is right in the file, and holds the words, that the rest says.
 */
type Place = Pick<Annotation, 'cfi' | 'quote' | 'anchoredIn' | 'earlierCfi' | 'chapter' | 'progress'>

export interface MarkAnchor {
  id: string
  /** the CFI its words were looked for from: a mark that has another by now is left as it is */
  was: string
  /** what was found out; what isn't named stays (`lostIn: null`: it is in this file, and lost no more) */
  set: Place & { lostIn?: string | null }
}

/** A place whose words have another CFI now: the one it had, and has. */
export interface MovedPlace {
  was: string
  cfi: string
}

export interface MarkAnchors {
  annotations: MarkAnchor[]
  bookmarks: MarkAnchor[]
  /** where the book was left, or reading aloud was, in chapters our conversion made otherwise before */
  places?: MovedPlace[]
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object'
const isText = (value: unknown): value is string => typeof value === 'string'
export const isQuote = (value: unknown): value is TextQuote => isObject(value) && [value.exact, value.prefix, value.suffix].every(isText)

const KINDS = new Map<string, (value: unknown) => boolean>([
  ['cfi', isText],
  ['quote', isQuote],
  ['anchoredIn', isText],
  ['lostIn', (value) => value === null || isText(value)],
  ['earlierCfi', isText],
  ['chapter', isText],
  ['progress', Number.isFinite]
])

const isAnchor = (value: unknown): value is MarkAnchor =>
  isObject(value) && isText(value.id) && isText(value.was) && isObject(value.set) && Object.entries(value.set).every(([key, x]) => KINDS.get(key)?.(x))

/** Anchors as a window sends them: one that names anything else of a mark, or is of a wrong kind, is none. */
export function markAnchors(value: unknown): MarkAnchors {
  const list = (anchors: unknown): MarkAnchor[] => (Array.isArray(anchors) ? anchors.filter(isAnchor) : [])
  const { annotations, bookmarks, places } = isObject(value) ? value : {}
  const moved = Array.isArray(places) ? places.filter((x): x is MovedPlace => isObject(x) && isText(x.was) && isText(x.cfi)) : []
  return { annotations: list(annotations), bookmarks: list(bookmarks), ...(moved.length ? { places: moved } : {}) }
}

/** A mark with what was found out about it; the mark itself where that is nothing new, or is about another place. */
export function withAnchor<T extends Annotation | Bookmark>(mark: T, anchor: MarkAnchor | undefined): T {
  if (!anchor || anchor.id !== mark.id || anchor.was !== mark.cfi) return mark
  const { lostIn, ...set } = anchor.set
  const next = { ...mark, ...set }
  if (lostIn) next.lostIn = lostIn
  else if (lostIn === null) delete next.lostIn
  return JSON.stringify(next) === JSON.stringify(mark) ? mark : next
}

/** The marks with what was found out about them: the same list where that is nothing new. */
export function withAnchors<T extends Annotation | Bookmark>(marks: T[], anchors: MarkAnchor[]): T[] {
  const byId = new Map(anchors.map((anchor) => [anchor.id, anchor]))
  const next = marks.map((mark) => withAnchor(mark, byId.get(mark.id)))
  return next.some((mark, i) => mark !== marks[i]) ? next : marks
}

/** A book's data with the places in it that have another CFI now; the data itself where none has. */
export function withPlaces<T extends Pick<BookData, 'location' | 'readAloud'>>(data: T, places: MovedPlace[] = []): T {
  const now = new Map(places.map(({ was, cfi }) => [was, cfi]))
  const next = { ...data }
  for (const key of ['location', 'readAloud'] as const) next[key] = now.get(data[key] ?? '') ?? data[key]
  return next.location === data.location && next.readAloud === data.readAloud ? data : next
}
