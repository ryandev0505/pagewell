import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Annotation, BookData, BookDataSave, Bookmark, BookRecord } from '../src/shared/types'
import type { Placed, PlaceRequest, ReaderEngine, SelectionInfo } from '../src/renderer/src/reader/engine/types'

// What the reader does with where the words of highlights and bookmarks are (C1): which it draws
// and which it takes for the page's bookmark, what it saves of them, and that no edit made
// meanwhile is lost to it.

const saves: { patch: Partial<BookData>; options?: BookDataSave }[] = []
vi.hoisted(() => {
  const kept = new Map<string, string>()
  Object.assign(globalThis, {
    window: globalThis,
    matchMedia: () => ({ matches: false, addEventListener: () => undefined }),
    localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) }
  })
})
Object.assign(globalThis, {
  folio: {
    saveBookData: async (_id: string, patch: Partial<BookData>, options?: BookDataSave) => void saves.push({ patch: structuredClone(patch), options })
  }
})

const store = await import('../src/renderer/src/reader/reader-store')
const { LOCATIONS_VERSION } = await import('../src/renderer/src/reader/pages')
const { useReader } = store
const KEY = `file-b/${LOCATIONS_VERSION}`
const OTHER = `file-a/${LOCATIONS_VERSION}`
const quote = { exact: 'the words', prefix: 'before ', suffix: ' after' }
const cfi = (n: number, at = 0): string => `epubcfi(/6/${2 * n + 2}!/4/2,/1:${at},/1:${at + 9})`
const mark = (id: string, more: Partial<Annotation> = {}): Annotation => ({ id, color: 'yellow', cfi: cfi(1), text: 'the words', createdAt: 1, updatedAt: 1, ...more })
const page = (id: string, more: Partial<Bookmark> = {}): Bookmark => ({ id, cfi: cfi(1), excerpt: 'the words the page starts with', createdAt: 1, ...more })

/** An engine whose search for the marks' words is answered by the test. */
class Engine {
  drawn: string[] = []
  asked: PlaceRequest[][] = []
  answers: { tell: (placed: Record<string, Placed>) => void; end: () => void; fail: (err: Error) => void }[] = []
  /** the CFIs on the page in view */
  visible: string[] = []
  setAnnotations = (list: Annotation[]): void => void (this.drawn = list.map((a) => a.id))
  placeMarks = (items: PlaceRequest[], onPlaced: (placed: Map<string, Placed>) => void): Promise<void> => {
    this.asked.push(items)
    return new Promise((end, fail) => this.answers.push({ tell: (placed) => onPlaced(new Map(Object.entries(placed))), end, fail }))
  }
  isBookmarkVisible = (b: Bookmark): boolean => this.visible.includes(b.cfi ?? '')
  currentBookmark = async (): Promise<object> => ({ cfi: this.visible[0], excerpt: 'the words the page starts with', progress: 0.3 })
  clearSelection = (): void => undefined
}

let engine: Engine
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
function open(data: Partial<BookData>): void {
  engine = new Engine()
  saves.length = 0
  useReader.setState({ bookId: 'b', book: { id: 'b', hash: 'file-b' } as BookRecord, data: { annotations: [], bookmarks: [], ...data } })
  store.setEngine(engine as unknown as ReaderEngine)
  engine.setAnnotations(store.drawable(useReader.getState().data.annotations))
}
const annotations = (): Record<string, Annotation> => Object.fromEntries(useReader.getState().data.annotations.map((a) => [a.id, a]))
beforeEach(() => vi.restoreAllMocks())

describe('what is where it says in this copy of the book', () => {
  it('is drawn, and nothing else is', () => {
    const list = [
      mark('made before quotes were kept'),
      mark('seen here', { quote, anchoredIn: KEY }),
      mark('kept here without a quote', { anchoredIn: KEY }),
      mark('lost in another copy, back in this', { quote, anchoredIn: KEY, lostIn: OTHER }),
      mark('lost', { quote, anchoredIn: OTHER, lostIn: KEY }),
      mark('lost, without a quote', { lostIn: KEY }),
      mark('from another copy, not looked for yet', { quote, anchoredIn: OTHER }),
      mark('kept in another copy, not looked for yet', { anchoredIn: OTHER })
    ]
    open({ annotations: list })
    expect(engine.drawn).toEqual(list.slice(0, 4).map((a) => a.id))
  })

  it('is the page’s bookmark; one lost, or not looked for yet, is not, and is never taken off by the button', async () => {
    const lost = page('lost', { quote, anchoredIn: OTHER, lostIn: KEY })
    const waiting = page('waiting', { quote, anchoredIn: OTHER })
    open({ bookmarks: [lost, waiting] })
    engine.visible = [cfi(1)]
    expect(store.visibleBookmark()).toBeUndefined()
    // the button adds one here
    await store.toggleBookmark()
    let bookmarks = useReader.getState().data.bookmarks
    expect(bookmarks.map((b) => b.id).slice(0, 2)).toEqual(['lost', 'waiting'])
    expect(bookmarks).toHaveLength(3)
    // and takes that one off again, and only that
    expect(store.visibleBookmark()?.id).toBe(bookmarks[2].id)
    await store.toggleBookmark()
    bookmarks = useReader.getState().data.bookmarks
    expect(bookmarks).toEqual([lost, waiting])
  })

  it('takes the new colour when its words are selected again; one lost, at the same CFI, does not', () => {
    const lost = mark('lost', { quote, anchoredIn: OTHER, lostIn: KEY })
    open({ annotations: [lost] })
    const sel = { cfi: cfi(1), text: 'other words' } as SelectionInfo
    const added = store.addHighlight(sel, 'green')
    expect(annotations().lost).toEqual(lost)
    expect(annotations()[added.id]).toMatchObject({ color: 'green', text: 'other words' })
    store.addHighlight(sel, 'blue')
    expect(useReader.getState().data.annotations).toHaveLength(2)
    expect(annotations()[added.id].color).toBe('blue')
  })
})
