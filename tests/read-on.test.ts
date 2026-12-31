import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BookData, Bookmark } from '../src/shared/types'
import type { ReaderEngine } from '../src/renderer/src/reader/engine/types'
import type { PlaceFinder } from '../src/renderer/src/reader/txt-places'

// A book open here while it is read on another PC: which place the window sends, and when it
// offers to go where the other PC is. The main process stands by as `main`, with its times.

const kept = new Map<string, string>()
let focused = true
Object.assign(globalThis, {
  window: globalThis,
  matchMedia: () => ({ matches: false, addEventListener: () => undefined }),
  localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
  document: { hasFocus: () => focused }
})
const { movePlaces, setEngine, useReader } = await import('../src/renderer/src/reader/reader-store')
const { goReadOn, placeAtClosing, placeCame, placeMoved, placeOpened, placeShown, placeToSend, stayHere } = await import('../src/renderer/src/reader/read-on')

const START = 1_800_000_000_000
let main: BookData
let visible: string[]
let went: string[]
const data = (location?: string, progress = 0, placeAt?: number): BookData => ({ annotations: [], bookmarks: [], location, progress, placeAt })
const offered = (): string | undefined => useReader.getState().readOn?.location

/** The window shows a place, and what it sends is kept as LibraryStore.saveBookData does. */
function show(location: string, progress: number): void {
  visible = [location]
  useReader.setState((s) => ({ data: { ...s.data, location, progress } }))
  const place = placeToSend()
  if (place && place.location !== main.location) main = data(place.location, place.progress, main.location === undefined ? 0 : Math.max(Date.now() + 3, (main.placeAt ?? 0) + 1))
  placeShown()
}
/** Another PC's place comes, and the windows are told of it. */
function comes(location: string, progress: number, placeAt = Math.max(Date.now(), (main.placeAt ?? 0) + 1)): void {
  main = data(location, progress, placeAt)
  placeCame(main)
}
function open(at: BookData): void {
  main = at
  useReader.setState({ data: { ...at }, jump: null, relocation: null })
  placeOpened(at)
}

beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ['Date'] })
  focused = true
  went = []
  setEngine({ kind: 'epub', isBookmarkVisible: (b: Bookmark) => visible.includes(b.cfi ?? ''), goTo: async (to: string) => (to === 'nowhere' ? Promise.reject(new Error('No Section Found')) : void went.push(to)) } as unknown as ReaderEngine)
  open(data('p10', 0.1, START - 1000))
  show('p10', 0.1)
})
afterEach(() => void vi.useRealTimers())
const later = (ms: number): void => void vi.setSystemTime(Date.now() + ms)

describe('the place another PC has read on to in a PDF', () => {
  it('isn’t taken back by a page laid out anew, though the window begins a hair further up or down it', () => {
    setEngine({ kind: 'pdf', isBookmarkVisible: (b: Bookmark) => visible.map((place) => parseInt(place, 10)).includes(b.page!) } as unknown as ReaderEngine)
    open(data('400@0.602', 0.33, START - 1000))
    show('400@0.602', 0.33)
    comes('900', 0.75)
    expect(offered()).toBe('900')
    // the window is made narrower, and then turns pages where it scrolled
    show('400@0.601', 0.33)
    show('400', 0.33)
    expect(main.location).toBe('900')
    // read on in, it has the later place again
    show('401@0.1', 0.34)
    expect(main.location).toBe('401@0.1')
  })

  it('isn’t offered on the page that the window is on', () => {
    // (pdf.js is at the next page once that has most of the window)
    setEngine({ kind: 'pdf', isBookmarkVisible: (b: Bookmark) => b.page === 51 } as unknown as ReaderEngine)
    open(data('50@0.800', 0.5, START - 1000))
    show('50@0.800', 0.5)
    comes('50@0.801', 0.5)
    expect(offered()).toBeUndefined()
  })
})

describe('a place of an older version, whose words have another CFI now', () => {
  const now = (place: string): string => `${place}[c2-1]`
  const find: PlaceFinder = (places) => places.map(({ cfi }) => ({ cfi: now(cfi), chapter: '' }))
  afterEach(() => setEngine(null))
  /** The book is opened, its place put where it is in the chapters made now. */
  function openNow(saved: boolean): void {
    open(data('p10', 0.1, START - 1000))
    movePlaces('b', find)
    placeMoved(saved)
    visible = [now('p10')]
    useReader.setState((s) => ({ data: { ...s.data, location: now('p10') } }))
  }

  it('is where the book opens, and no place gone to', () => {
    openNow(true)
    expect(placeAtClosing()).toEqual({})
    // (laid out anew there)
    expect(placeToSend()?.location).toBe(now('p10'))
  })

  it('stays as it was in the library, when its file is another, until the reader goes elsewhere', () => {
    openNow(false)
    expect(placeAtClosing()).toEqual({})
    expect(placeToSend()).toBeUndefined()
    show(now('p11'), 0.11)
    expect(main.location).toBe(now('p11'))
  })

  it('is one of now when it comes from another PC, and is offered', async () => {
    openNow(true)
    comes('p50', 0.5)
    expect(useReader.getState().readOn).toEqual({ location: now('p50'), progress: 0.5 })
    // the same place again is no news, nor taken back
    comes('p50', 0.5, main.placeAt)
    expect(placeToSend()).toBeUndefined()
    await goReadOn()
    expect(went).toEqual([now('p50')])
    comes('p10', 0.1)
    expect(offered(), 'it is where the window is').toBeUndefined()
  })

  it('that came while the book was made ready is offered as it is now, and is the later one', () => {
    open(data('p10', 0.1, START - 1000))
    comes('p50', 0.5)
    movePlaces('b', find)
    placeMoved(true)
    useReader.setState((s) => ({ data: { ...s.data, location: now('p10') } }))
    expect(offered()).toBe(now('p50'))
    expect(placeToSend()).toBeUndefined()
    expect(main.location).toBe('p50')
  })
})

describe('the place another PC has read on to', () => {
  it('is offered, and gone to when the reader says so', async () => {
    comes('p50', 0.5)
    expect(useReader.getState().readOn).toEqual({ location: 'p50', progress: 0.5 })
    await goReadOn()
    expect(went).toEqual(['p50'])
    expect(offered()).toBeUndefined()
    show('p50', 0.5)
    expect(main.location).toBe('p50')
  })

  it('is the last one, as the other PC reads on; and one further back, if it was gone to later', () => {
    comes('p50', 0.5)
    comes('p51', 0.51)
    expect(offered()).toBe('p51')
    comes('p05', 0.05)
    expect(offered()).toBe('p05')
  })

  it('that is not in this copy leaves the reader where they are, with no way back to there', async () => {
    useReader.setState({ relocation: { place: 'p10', pageLeft: 10, totalPages: 100, pagesCounted: true } as never })
    comes('nowhere', 0.5)
    await goReadOn()
    expect(offered()).toBeUndefined()
    expect(useReader.getState().jump).toBeNull()
  })

  it('is no longer offered once the other PC is back at the page shown here; it is, for a highlight made there', () => {
    comes('p50', 0.5)
    placeCame({ ...main, annotations: [{ id: 'x' }] as never })
    expect(offered()).toBe('p50')
    comes('p10', 0.1)
    expect(offered()).toBeUndefined()
  })

  it('is no place this window has just gone on from, told of before the new one is sent', () => {
    later(1000)
    show('p11', 0.11)
    // (the next page waits a moment to be sent)
    useReader.setState((s) => ({ data: { ...s.data, location: 'p12', progress: 0.12 } }))
    placeCame({ ...main, annotations: [{ id: 'x' }] as never })
    expect(offered()).toBeUndefined()
  })

  it('is no place of this window’s own, though word of it comes late, nor one on the page in view', () => {
    const before = main
    later(1000)
    show('p11', 0.11)
    placeCame(before)
    expect(offered()).toBeUndefined()
    placeCame(main)
    expect(offered()).toBeUndefined()
    visible.push('p11, further down')
    comes('p11, further down', 0.111)
    expect(offered()).toBeUndefined()
  })

  it('is not an earlier one, nor one that a book only opened at', () => {
    comes('p02', 0.02, START - 5000)
    expect(offered()).toBeUndefined()
    comes('p00', 0, 0)
    expect(offered()).toBeUndefined()
  })

  it('is offered in a book opened here for the first time, before that place had come', () => {
    open(data())
    show('p00', 0)
    comes('p50', 0.5, START - 60_000)
    expect(offered()).toBe('p50')
  })

  it('is offered still as the page is turned here, for a minute of reading on; and no more once it is reached', () => {
    comes('p50', 0.5)
    later(300_000)
    // (laid out anew: nobody has read on)
    show('p10', 0.1)
    expect(offered()).toBe('p50')
    show('p12', 0.12)
    later(30_000)
    show('p13', 0.13)
    expect(offered()).toBe('p50')
    later(31_000)
    show('p14', 0.14)
    expect(offered()).toBeUndefined()
    comes('p50', 0.5)
    show('p50', 0.5)
    expect(offered()).toBeUndefined()
  })

  it('is not offered again to a reader who stays and reads here, until they have left the window', () => {
    comes('p50', 0.5)
    stayHere()
    expect(offered()).toBeUndefined()
    for (const page of [11, 12, 13]) {
      later(4 * 60_000)
      show(`p${page}`, page / 100)
      comes(`p${page + 40}`, page / 100 + 0.4)
      expect(offered()).toBeUndefined()
    }
    focused = false
    comes('p60', 0.6)
    expect(offered()).toBe('p60')
  })

  it('is offered to one who stayed, but has gone to the other PC with this window left in front', () => {
    comes('p50', 0.5)
    stayHere()
    later(6 * 60_000)
    comes('p52', 0.52)
    expect(offered()).toBe('p52')
  })

  it('is offered as long as the bar of reading aloud is over it, however far that reads', () => {
    comes('p50', 0.5)
    for (const page of [11, 12, 13]) {
      later(60_000)
      useReader.setState((s) => ({ data: { ...s.data, location: `p${page}`, progress: page / 100 } }))
      placeShown(true)
    }
    expect(offered()).toBe('p50')
  })
})

describe('the place this window sends', () => {
  it('is none while another PC’s is the later and the reader has gone nowhere: laid out anew, or closed', () => {
    comes('p50', 0.5)
    expect(placeToSend()).toBeUndefined()
    // (how far that is, told anew once the book is measured)
    useReader.setState((s) => ({ data: { ...s.data, progress: 0.101 } }))
    expect(placeToSend()).toBeUndefined()
    expect(placeAtClosing()).toEqual({})
    show('p11', 0.11)
    expect(main.location).toBe('p11')
  })

  it('is the one the book opened at too, and at closing only what was not sent', () => {
    expect(placeToSend()).toEqual({ location: 'p10', progress: 0.1 })
    expect(placeAtClosing()).toEqual({})
    useReader.setState((s) => ({ data: { ...s.data, location: 'p11', progress: 0.11 } }))
    expect(placeAtClosing()).toEqual({ location: 'p11', progress: 0.11 })
  })
})
