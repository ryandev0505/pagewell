import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MarkAnchors } from '../src/shared/anchors'
import type { Annotation, BookData, Bookmark, BookRecord } from '../src/shared/types'
import type { Placed, PlaceRequest, ReaderEngine, SelectionInfo } from '../src/renderer/src/reader/engine/types'
import type { PlaceFinder } from '../src/renderer/src/reader/txt-places'

// What the reader does with where the words of highlights and bookmarks are (C1): which it draws
// and which it takes for the page's bookmark, what it saves of them, and that no edit made
// meanwhile is lost to it.

const saves: MarkAnchors[] = []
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
    saveBookData: async () => undefined,
    saveAnchors: async (_id: string, anchors: MarkAnchors) => void saves.push(structuredClone(anchors))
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
  chapterOf = (cfi: string): string => `Chapter at ${cfi}`
  isBookmarkVisible = (b: Bookmark): boolean => this.visible.includes(b.cfi ?? '')
  currentBookmark = async (): Promise<object> => ({ cfi: this.visible[0], excerpt: 'the words the page starts with', progress: 0.3 })
  clearSelection = (): void => undefined
}

let engine: Engine
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0))
function open(data: Partial<BookData>): void {
  engine = new Engine()
  saves.length = 0
  useReader.setState({ bookId: 'b', status: 'loading', book: { id: 'b', hash: 'file-b' } as BookRecord, data: { annotations: [], bookmarks: [], ...data } })
  store.setEngine(engine as unknown as ReaderEngine)
  engine.setAnnotations(store.drawable(useReader.getState().data.annotations))
}
const annotations = (): Record<string, Annotation> => Object.fromEntries(useReader.getState().data.annotations.map((a) => [a.id, a]))
beforeEach(() => vi.restoreAllMocks())

describe('the places of a book whose chapters are made otherwise now', () => {
  const now = (cfi: string): string => cfi.replace('!', '[c2-1]!')
  const OLD = `file-b/${LOCATIONS_VERSION - 1}`
  const fresh = { exact: 'the words', prefix: 'anew ', suffix: '' }
  let asked: string[][]
  /** Finds every place but that of cfi(9), and the words of those kept with `the words`. */
  const find: PlaceFinder = (kept) => {
    if (kept.length) asked.push(kept.map((x) => x.cfi))
    return kept.map(({ cfi: was, words }) => (was === cfi(9) ? undefined : { cfi: now(was), ...(words?.startsWith('the words') ? { quote: fresh } : {}) }))
  }
  /** The library's file of the book, when it isn't the one open in the window. */
  const another = (): void => useReader.setState({ book: { id: 'b', hash: 'file-a' } as BookRecord })
  beforeEach(() => void (asked = []))
  afterEach(() => store.setEngine(null))

  it('are put where they are now, and saved so, before the book is shown', () => {
    open({
      location: cfi(3),
      readAloud: now(cfi(2)),
      annotations: [
        mark('from 1.10', { chapter: 'Part 3' }),
        mark('moved once', { cfi: cfi(2), quote, anchoredIn: OLD, earlierCfi: 'first' }),
        mark('its words not surely there', { cfi: cfi(8), text: 'others' }),
        mark('here already', { cfi: now(cfi(1)), quote, anchoredIn: KEY }),
        mark('nowhere', { cfi: cfi(9) }),
        mark('seen where it is', { cfi: cfi(7), quote, anchoredIn: KEY }),
        mark('in another file', { cfi: cfi(4), quote, anchoredIn: OTHER }),
        mark('lost', { cfi: cfi(5), quote, lostIn: OLD })
      ],
      bookmarks: [page('page', { cfi: cfi(6) }), page('of a PDF', { cfi: undefined, page: 3 })]
    })
    expect(store.movePlaces('file-b', find)).toBe(true)
    expect(asked).toEqual([[cfi(3)], [cfi(1), cfi(2), cfi(8), cfi(9)], [cfi(6)]])
    const { data } = useReader.getState()
    expect(data.location).toBe(now(cfi(3)))
    expect(data.annotations.map((a) => [a.id, a.cfi, a.earlierCfi])).toEqual([
      ['from 1.10', now(cfi(1)), cfi(1)],
      ['moved once', now(cfi(2)), 'first'],
      ['its words not surely there', now(cfi(8)), cfi(8)],
      ['here already', now(cfi(1)), undefined],
      ['nowhere', cfi(9), undefined],
      ['seen where it is', cfi(7), undefined],
      ['in another file', cfi(4), undefined],
      ['lost', cfi(5), undefined]
    ])
    // known to be there, with its words as they are in the text now (its chapter has no name yet)
    expect(data.annotations[0]).toMatchObject({ quote: fresh, anchoredIn: KEY, chapter: 'Part 3' })
    expect(data.annotations[2]).not.toHaveProperty('anchoredIn')
    expect(data.bookmarks[0]).toMatchObject({ cfi: now(cfi(6)), earlierCfi: cfi(6), quote: fresh })
    expect(saves).toHaveLength(1)
    expect(saves[0].places).toEqual([{ was: cfi(3), cfi: now(cfi(3)) }])
    expect(saves[0].annotations.map((a) => a.id)).toEqual(['from 1.10', 'moved once', 'its words not surely there'])
  })

  it('have the chapters they are in now named as the contents show them, once those are shown', async () => {
    open({ annotations: [mark('from 1.10', { chapter: 'Part 3' }), mark('here already', { cfi: now(cfi(2)), chapter: 'as it was named', quote, anchoredIn: KEY })], bookmarks: [page('page', { cfi: cfi(6), chapter: 'Part 3' })] })
    store.movePlaces('file-b', find)
    saves.length = 0
    void store.anchorMarks()
    await settle()
    const named = { 'from 1.10': `Chapter at ${now(cfi(1))}`, 'here already': 'as it was named' }
    expect(Object.fromEntries(useReader.getState().data.annotations.map((a) => [a.id, a.chapter]))).toEqual(named)
    expect(useReader.getState().data.bookmarks[0].chapter).toBe(`Chapter at ${now(cfi(6))}`)
    expect(saves[0]).toMatchObject({ annotations: [{ id: 'from 1.10', was: now(cfi(1)), set: { chapter: named['from 1.10'] } }], bookmarks: [{ id: 'page' }] })
    // those that come later as well
    saves.length = 0
    useReader.setState({ status: 'ready' })
    store.takeMarks({ annotations: [mark('new', { cfi: cfi(4), chapter: 'Part 5' })], bookmarks: [] })
    await settle()
    expect(annotations().new.chapter).toBe(`Chapter at ${now(cfi(4))}`)
  })

  it('are left alone where all are of now', () => {
    open({ location: now(cfi(3)), annotations: [mark('a', { cfi: now(cfi(1)) })] })
    expect(store.movePlaces('file-b', find)).toBe(true)
    expect([asked, saves]).toEqual([[], []])
  })

  it('are of this window only when the library has another file of the book', () => {
    open({ location: cfi(3), annotations: [mark('a'), mark('its words not surely there', { cfi: cfi(8), text: 'others' })] })
    another()
    expect(store.movePlaces('file-b', find)).toBe(false)
    // (what isn't surely there keeps the CFI that is right in the library's file)
    expect(useReader.getState().data).toMatchObject({ location: now(cfi(3)), annotations: [{ cfi: now(cfi(1)) }, { cfi: cfi(8) }] })
    store.takeMarks({ annotations: [mark('a'), mark('theirs', { cfi: cfi(4) })], bookmarks: [] })
    expect(annotations().theirs.cfi).toBe(now(cfi(4)))
    expect(saves).toEqual([])
  })

  it('that come from a PC with an older version while the book is open are put there too, and saved', () => {
    open({ annotations: [mark('a')] })
    store.movePlaces('file-b', find)
    saves.length = 0
    store.takeMarks({ annotations: [{ ...mark('a'), note: 'theirs', updatedAt: 5 }, mark('new', { cfi: cfi(4) })], bookmarks: [page('page', { cfi: cfi(6) })] })
    expect(annotations()).toMatchObject({ a: { cfi: now(cfi(1)), note: 'theirs' }, new: { cfi: now(cfi(4)), anchoredIn: KEY, earlierCfi: cfi(4) } })
    expect(engine.drawn).toEqual(['a', 'new'])
    expect(saves).toHaveLength(1)
    expect(saves[0]).toMatchObject({ annotations: [{ id: 'a', was: cfi(1) }, { id: 'new', was: cfi(4) }], bookmarks: [{ id: 'page', was: cfi(6) }] })
    // the place it has gone on to is of this version as well, when it is asked for
    expect([store.placeNow(cfi(5)), store.placeNow(now(cfi(5))), store.placeNow(cfi(9))]).toEqual([now(cfi(5)), now(cfi(5)), cfi(9)])
    // ...and as it was once the window has another book
    store.setEngine(null)
    expect(store.placeNow(cfi(5))).toBe(cfi(5))
  })
})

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

describe('anchorMarks', () => {
  it('asks for those not known to be in place, and tells what is known of each', async () => {
    open({
      annotations: [mark('old'), mark('here', { quote, anchoredIn: KEY }), mark('kept', { anchoredIn: KEY }), mark('lost', { quote, lostIn: KEY }), mark('from-a', { quote, anchoredIn: OTHER }), mark('kept-in-a', { anchoredIn: OTHER }), mark('version', { anchoredIn: 'file-b/1' })],
      bookmarks: [page('page'), page('page-lost', { lostIn: KEY })]
    })
    void store.anchorMarks()
    expect(engine.asked[0].map((x) => [x.id, x.changed])).toEqual([['old', 'maybe'], ['from-a', 'file'], ['kept-in-a', 'file'], ['version', 'maybe'], ['page', 'maybe']])
    engine.answers[0].end()
    await settle()
    // (its locations were taken from the chapters as they are: nothing says that the book changed)
    open({ annotations: [mark('old')], locationsVersion: LOCATIONS_VERSION })
    void store.anchorMarks()
    expect(engine.asked[0]).toMatchObject([{ id: 'old', changed: undefined }])
    engine.answers[0].end()
    await settle()
  })

  it('saves what is found, as no edit, as soon as it is told, and draws it', async () => {
    open({ annotations: [mark('same', { anchoredIn: OTHER, quote }), mark('moved', { anchoredIn: OTHER, quote, chapter: 'One' }), mark('gone', { anchoredIn: OTHER, quote }), mark('unread', { anchoredIn: OTHER, quote }), mark('old')] })
    expect(engine.drawn).toEqual(['old'])
    const done = store.anchorMarks()
    engine.answers[0].tell({ same: { state: 'same' } })
    expect(engine.drawn).toEqual(['same', 'old'])
    expect(saves).toHaveLength(1)
    engine.answers[0].tell({ moved: { state: 'moved', cfi: cfi(3), chapter: 'Three', progress: 0.5 }, gone: { state: 'lost' }, unread: { state: 'unread' }, old: { state: 'same', quote } })
    engine.answers[0].end()
    await done
    const now = annotations()
    expect(now.same).toEqual(mark('same', { quote, anchoredIn: KEY }))
    expect(now.moved).toEqual(mark('moved', { quote, anchoredIn: KEY, cfi: cfi(3), earlierCfi: cfi(1), chapter: 'Three', progress: 0.5 }))
    expect(now.gone).toEqual(mark('gone', { quote, anchoredIn: OTHER, lostIn: KEY }))
    expect(now.unread).toEqual(mark('unread', { quote, anchoredIn: OTHER }))
    expect(now.old).toEqual(mark('old', { quote, anchoredIn: KEY }))
    expect(engine.drawn).toEqual(['same', 'moved', 'old'])
    // (each by itself, with the place it was looked for from, and only what is new)
    const set = { anchoredIn: KEY, lostIn: null }
    expect(saves).toEqual([
      { annotations: [{ id: 'same', was: cfi(1), set }], bookmarks: [] },
      {
        annotations: [
          { id: 'moved', was: cfi(1), set: { ...set, cfi: cfi(3), earlierCfi: cfi(1), chapter: 'Three', progress: 0.5 } },
          { id: 'gone', was: cfi(1), set: { lostIn: KEY } },
          { id: 'old', was: cfi(1), set: { ...set, quote } }
        ],
        bookmarks: []
      }
    ])
  })

  it('keeps what the reader does while the words are looked for', async () => {
    const list = ['recoloured', 'noted', 'removed', 'left'].map((id) => mark(id, { anchoredIn: OTHER, quote }))
    open({ annotations: list, bookmarks: [page('page')] })
    const done = store.anchorMarks()
    store.updateAnnotation('recoloured', { color: 'blue' })
    store.updateAnnotation('noted', { note: 'mine' })
    store.removeAnnotation('removed')
    const added = store.addHighlight({ cfi: cfi(2), text: 'new' } as SelectionInfo, 'pink')
    // (another window, or a sync, puts one elsewhere)
    useReader.setState((s) => ({ data: { ...s.data, annotations: s.data.annotations.map((a) => (a.id === 'left' ? { ...a, cfi: cfi(7) } : a)) } }))
    store.removeBookmark('page')
    engine.answers[0].tell({ ...Object.fromEntries(list.map((a) => [a.id, { state: 'moved', cfi: cfi(3) }])), page: { state: 'lost' } })
    const now = annotations()
    expect(Object.keys(now)).toEqual(['recoloured', 'noted', 'left', added.id])
    expect(now.recoloured).toMatchObject({ color: 'blue', cfi: cfi(3), anchoredIn: KEY })
    expect(now.noted).toMatchObject({ note: 'mine', cfi: cfi(3) })
    expect(now.noted.updatedAt).toBeGreaterThan(1)
    expect(now.left.cfi).toBe(cfi(7))
    expect(useReader.getState().data.bookmarks).toEqual([])
    // the one made meanwhile is seen to next, and the one put elsewhere from there
    engine.answers[0].end()
    await settle()
    expect(engine.asked[1]).toMatchObject([{ id: 'left', cfi: cfi(7), made: false }, { id: added.id, made: true }])
    engine.answers[1].end()
    await done
  })

  it('keeps a bookmark made while the others are placed, and their places', async () => {
    open({ bookmarks: [page('old')] })
    engine.visible = [cfi(4)]
    const done = store.anchorMarks()
    const added = store.toggleBookmark()
    engine.answers[0].tell({ old: { state: 'same', quote } })
    await added
    expect(useReader.getState().data.bookmarks).toMatchObject([{ id: 'old', quote, anchoredIn: KEY }, { cfi: cfi(4) }])
    engine.answers[0].end()
    await settle()
    engine.answers[1].end()
    await done
  })

  it('asks for each once a book opened, however many chapters are shown and whatever goes wrong', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    open({ annotations: [mark('a', { quote, anchoredIn: OTHER }), mark('b', { cfi: cfi(5), quote, anchoredIn: OTHER }), mark('old', { cfi: cfi(6) })] })
    const first = store.anchorMarks(0)
    expect(engine.asked[0].map((x) => x.id)).toEqual(['a', 'b', 'old'])
    engine.answers[0].tell({ b: { state: 'same' }, old: { state: 'kept' } })
    engine.answers[0].fail(new Error('no'))
    await first
    expect(warn).toHaveBeenCalledOnce()
    for (const chapter of [2, 3, 4, 6, 2]) await store.anchorMarks(chapter)
    expect(engine.asked).toHaveLength(1)
    // the chapter of the one that isn't known of comes on the screen: once more, and no more
    const again = store.anchorMarks(1)
    expect(engine.asked[1].map((x) => x.id)).toEqual(['a'])
    engine.answers[1].tell({ a: { state: 'unread' } })
    engine.answers[1].end()
    await again
    await store.anchorMarks(1)
    expect(engine.asked).toHaveLength(2)
    // opened again, it is asked for again
    const { data } = useReader.getState()
    open({ annotations: data.annotations })
    void store.anchorMarks(1)
    expect(engine.asked[0].map((x) => x.id)).toEqual(['a'])
    engine.answers[0].end()
    await settle()
  })

  it('looks once more at those of a chapter shown, and saves nothing when they are where they were', async () => {
    const found = mark('found', { quote, anchoredIn: KEY, cfi: cfi(3), earlierCfi: cfi(1) })
    open({ annotations: [found, mark('elsewhere', { quote, anchoredIn: KEY, cfi: cfi(8) })] })
    const done = store.anchorMarks(3)
    expect(engine.asked[0]).toMatchObject([{ id: 'found', here: true }])
    engine.answers[0].tell({ found: { state: 'same' } })
    engine.answers[0].end()
    await done
    await store.anchorMarks(3)
    expect(engine.asked).toHaveLength(1)
    expect(saves).toEqual([])
  })

  it('goes by the file the window has open, whatever file the book has by now', async () => {
    const [here, there] = [mark('here', { quote, anchoredIn: KEY }), mark('there', { quote, anchoredIn: OTHER, cfi: cfi(5) })]
    open({ annotations: [here] })
    // another PC gave the book another file, and has found its highlights in that
    useReader.setState({ book: { id: 'b', hash: 'file-a' } as BookRecord })
    store.takeMarks({ annotations: [here, there], bookmarks: [] })
    expect(engine.drawn).toEqual(['here'])
    const done = store.anchorMarks()
    expect(engine.asked[0]).toMatchObject([{ id: 'there', changed: 'file' }])
    engine.answers[0].tell({ there: { state: 'moved', cfi: cfi(3) } })
    engine.answers[0].end()
    await done
    // shown here, where it is in this file; the library keeps where it is in the book's
    expect(engine.drawn).toEqual(['here', 'there'])
    expect(annotations().there).toMatchObject({ cfi: cfi(3), anchoredIn: KEY })
    expect(saves).toEqual([])
    // one made in this file is known by it
    const added = store.addHighlight({ cfi: cfi(2), text: 'new' } as SelectionInfo, 'pink')
    engine.answers[1].tell({ [added.id]: { state: 'same', quote } })
    expect(saves).toEqual([{ annotations: [{ id: added.id, was: cfi(2), set: { quote, anchoredIn: KEY, lostIn: null } }], bookmarks: [] }])
    engine.answers[1].end()
    await settle()
    // the file read can be the one before that of the record, when that came first
    const early = new Engine()
    store.setEngine(early as unknown as ReaderEngine, 'file-b')
    expect(store.fileKey()).toBe(KEY)
  })

  it('looks once an opening, last of all, for those that were not found in this copy before', async () => {
    const lost = Array.from({ length: 101 }, (_, i) => mark(`lost ${i}`, { quote, anchoredIn: OTHER, lostIn: KEY }))
    open({ annotations: [...lost, mark('from-a', { quote, anchoredIn: OTHER })], bookmarks: [page('page', { lostIn: KEY })], locationsVersion: LOCATIONS_VERSION })
    const done = store.anchorMarks(1)
    expect(engine.asked[0].map((x) => x.id)).toEqual(['from-a'])
    // (one the reader makes meanwhile goes before them)
    const added = store.addHighlight({ cfi: cfi(2), text: 'new' } as SelectionInfo, 'pink')
    engine.answers[0].tell({ 'from-a': { state: 'lost' } })
    engine.answers[0].end()
    await settle()
    expect(engine.asked[1].map((x) => x.id)).toEqual([added.id])
    engine.answers[1].end()
    await settle()
    expect(engine.asked[2].map((x) => x.id)).toEqual([...lost.map((a) => a.id), 'page'])
    // (with letters changed, only so many; and the file may not be the one a mark without a quote was made in)
    expect(engine.asked[2].filter((x) => !x.exact).map((x) => x.id)).toEqual(lost.slice(0, 100).map((a) => a.id))
    expect(engine.asked[2].at(-1)).toMatchObject({ id: 'page', changed: 'maybe' })
    saves.length = 0
    engine.answers[2].tell({ 'lost 1': { state: 'moved', cfi: cfi(3) }, 'lost 2': { state: 'lost' }, 'lost 3': { state: 'unread' }, page: { state: 'same', quote } })
    engine.answers[2].end()
    await done
    // what is still not found is no news
    expect(saves.map((s) => [...s.annotations, ...s.bookmarks].map((a) => a.id))).toEqual([['lost 1', 'page']])
    expect(annotations()['lost 1']).toEqual(mark('lost 1', { quote, anchoredIn: KEY, cfi: cfi(3), earlierCfi: cfi(1) }))
    expect(engine.drawn).toEqual(['lost 1', added.id])
    for (const chapter of [1, 4, 5]) await store.anchorMarks(chapter)
    expect(engine.asked.flatMap((x) => x.map(({ id }) => id)).filter((id) => id.startsWith('lost ') || id === 'from-a')).toHaveLength(102)
  })

  it('says of those a chapter that can’t be read may hold that they are not found, while the book is open', async () => {
    const away = mark('away', { quote, anchoredIn: OTHER })
    open({ annotations: [away, mark('old'), mark('lost', { quote, lostIn: KEY })], bookmarks: [page('page', { quote, anchoredIn: OTHER })] })
    const notFound = (): string[] => [...useReader.getState().data.annotations, ...useReader.getState().data.bookmarks].filter(store.isNotFound).map((x) => x.id)
    expect(notFound()).toEqual(['lost'])
    void store.anchorMarks()
    engine.answers[0].tell({ away: { state: 'unread' }, old: { state: 'unread' }, page: { state: 'unread' } })
    engine.answers[0].end()
    // (one made before quotes were kept is drawn where it always was)
    expect(engine.drawn).toEqual(['old'])
    expect(notFound()).toEqual(['away', 'lost', 'page'])
    // it isn't said to be lost, by the notice or in the file
    expect(annotations().away).toEqual(away)
    expect(store.isLost(annotations().away)).toBe(false)
    expect(saves).toEqual([])
    // it is found: when its chapter is shown, or by the other PC
    store.takeMarks({ annotations: [{ ...away, anchoredIn: KEY }], bookmarks: [] })
    expect(notFound()).toEqual([])
    open({ annotations: [away] })
    expect(notFound()).toEqual([])
    await settle()
  })

  it('has the marks of the other PC’s list in place, whatever that knows of this copy', async () => {
    const list = [mark('moved', { quote, anchoredIn: OTHER }), mark('lost', { quote, anchoredIn: OTHER }), mark('old'), mark('unread', { quote, anchoredIn: OTHER })]
    open({ annotations: list })
    useReader.setState({ status: 'ready' })
    const done = store.anchorMarks()
    engine.answers[0].tell({ moved: { state: 'moved', cfi: cfi(3) }, lost: { state: 'lost' }, old: { state: 'same', quote }, unread: { state: 'unread' } })
    engine.answers[0].end()
    await done
    const known = annotations()
    saves.length = 0
    // it comes as it was before this window found them, but for a colour; and with one that is new
    store.takeMarks({ annotations: [{ ...list[0], color: 'blue', updatedAt: 5 }, ...list.slice(1), mark('new', { quote, anchoredIn: OTHER, cfi: cfi(6) })], bookmarks: [] })
    expect(engine.drawn).toEqual(['moved', 'old'])
    expect(annotations()).toMatchObject({ ...known, moved: { ...known.moved, color: 'blue', updatedAt: 5 } })
    // only what isn't known is looked for, and saved
    expect(engine.asked[1].map((x) => x.id)).toEqual(['new'])
    engine.answers[1].tell({ new: { state: 'same' } })
    engine.answers[1].end()
    await settle()
    expect(saves.map((s) => s.annotations.map((a) => a.id))).toEqual([['new']])
    expect(engine.drawn).toEqual(['moved', 'old', 'new'])
    // nor is one found here lost because the other PC didn't find it
    store.takeMarks({ annotations: [{ ...list[0], lostIn: KEY }, { ...list[1], lostIn: KEY }], bookmarks: [] })
    expect(annotations()).toEqual({ moved: known.moved, lost: known.lost })
  })

  it('looks for one the other PC has put elsewhere from there, and answers it no more than once', async () => {
    const [here, there] = [mark('a', { quote, anchoredIn: KEY }), mark('a', { quote, anchoredIn: OTHER, cfi: cfi(5) })]
    open({ annotations: [here] })
    useReader.setState({ status: 'ready' })
    for (let turn = 0; turn < 3; turn++) {
      store.takeMarks({ annotations: [there], bookmarks: [] })
      if (!turn) {
        expect(engine.asked[0]).toMatchObject([{ id: 'a', cfi: cfi(5) }])
        engine.answers[0].tell({ a: { state: 'moved', cfi: cfi(1) } })
        engine.answers[0].end()
      }
      await settle()
      expect(annotations().a).toMatchObject({ cfi: cfi(1), anchoredIn: KEY, earlierCfi: cfi(5) })
    }
    expect(engine.asked).toHaveLength(1)
    expect(saves).toHaveLength(1)
  })

  it('looks for the others whatever one of them has in it: the file can hold anything', async () => {
    const good = mark('good', { quote, anchoredIn: OTHER })
    for (const wrong of [{ anchoredIn: 5 }, { text: 5 }, { cfi: 5 }, { quote: {} }, { quote: 'x' }, { quote: { exact: 5, prefix: '', suffix: '' } }, { lostIn: 3 }, { progress: 'x' }, { id: undefined }]) {
      open({ annotations: [mark('bad', wrong as never), good], bookmarks: [page('page', { ...wrong, excerpt: 7 } as never)] })
      const done = store.anchorMarks(1)
      const what = JSON.stringify(wrong)
      expect(engine.asked[0]?.map((x) => x.id), what).toContain('good')
      for (const { cfi: at, text, quote: words, progress } of engine.asked[0]) {
        expect([typeof at, typeof text, words?.exact ?? quote.exact, progress], what).toEqual(['string', 'string', quote.exact, undefined])
      }
      engine.answers[0].tell({ good: { state: 'same' } })
      expect(annotations().good.anchoredIn, what).toBe(KEY)
      engine.answers[0].end()
      await done
    }
    // (what was wrong with it is put right, when its words are there)
    open({ annotations: [mark('bad', { quote: 'x', anchoredIn: 5, earlierCfi: 5 } as never)] })
    void store.anchorMarks()
    engine.answers[0].tell({ bad: { state: 'moved', cfi: cfi(3), quote } })
    engine.answers[0].end()
    expect(annotations().bad).toEqual(mark('bad', { quote, anchoredIn: KEY, cfi: cfi(3), earlierCfi: cfi(1) }))
  })

  it('remembers where the reader made it, however often it moves', async () => {
    open({ annotations: [mark('a', { quote, anchoredIn: OTHER, cfi: cfi(3), earlierCfi: cfi(1) })] })
    const done = store.anchorMarks()
    engine.answers[0].tell({ a: { state: 'moved', cfi: cfi(5) } })
    engine.answers[0].end()
    await done
    expect(annotations().a).toMatchObject({ cfi: cfi(5), earlierCfi: cfi(1) })
  })
})

describe('the note typed in a highlight’s editor', () => {
  /** What is kept of the note of `a` when `typed` stands in the editor, opened on `opened`, and the note is `now`. */
  const kept = (typed: string, opened: string | undefined, now: string | undefined, closing = false): string | undefined => {
    open({ annotations: [mark('a', { note: now }), mark('b', { note: 'another' })] })
    store.saveNote('a', typed, opened ?? '', closing)
    const { a, b } = Object.fromEntries(useReader.getState().data.annotations.map((x) => [x.id, x]))
    expect(b).toEqual(mark('b', { note: 'another' }))
    // (an edit only where there is one: libraries are merged by when that was)
    expect(a.updatedAt > 1).toBe(a.note !== now)
    return a.note
  }

  it('is the highlight’s note, and an empty box is none', () => {
    expect(kept(' a thought\n', undefined, undefined)).toBe('a thought')
    expect(kept('a thought, and more', 'a thought', 'a thought')).toBe('a thought, and more')
    expect(kept(' ', 'a thought', 'a thought')).toBeUndefined()
    expect(kept('', undefined, undefined)).toBeUndefined()
  })

  it('is kept as the window closes, but an empty box then takes no note away', () => {
    expect(kept('half a tho', undefined, undefined, true)).toBe('half a tho')
    expect(kept('a thought, and', 'a thought', 'a thought', true)).toBe('a thought, and')
    expect(kept('', 'a thought', 'a thought', true)).toBe('a thought')
  })

  for (const closing of [false, true]) {
    it(`undoes nothing another PC wrote of it meanwhile${closing ? ', as the window closes' : ''}`, () => {
      // (nothing was typed: the box still has the note it opened with)
      expect(kept('a thought', 'a thought', 'their thought', closing)).toBe('their thought')
      expect(kept('', undefined, 'their thought', closing)).toBe('their thought')
      expect(kept('a thought', 'a thought', undefined, closing)).toBeUndefined()
      expect(kept('mine', undefined, 'their thought', closing)).toBe('mine\n\ntheir thought')
      expect(kept('mine, and their thought', undefined, 'their thought', closing)).toBe('mine, and their thought')
      expect(kept('mine', 'a thought', undefined, closing)).toBe('mine')
      expect(kept('', 'a thought', 'their thought', closing)).toBe('their thought')
    })
  }

  it('of a highlight deleted meanwhile on another PC brings nothing back', () => {
    open({ annotations: [mark('b')] })
    store.saveNote('a', 'a thought', '')
    expect(useReader.getState().data.annotations).toEqual([mark('b')])
  })
})
