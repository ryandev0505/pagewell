import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BookData, Bookmark } from '../src/shared/types'
import type { ReaderEngine } from '../src/renderer/src/reader/engine/types'

// A book open here while it is read on another PC: which place the window sends, and when it
// offers to go where the other PC is. The main process stands by as `main`, with its times.

const kept = new Map<string, string>()
const listeners = new Map<string, () => void>()
Object.assign(globalThis, {
  window: globalThis,
  matchMedia: () => ({ matches: false, addEventListener: () => undefined }),
  localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
  addEventListener: (name: string, run: () => void) => void listeners.set(name, run)
})
const { setEngine, useReader } = await import('../src/renderer/src/reader/reader-store')
const { goReadOn, placeAtClosing, placeCame, placeOpened, placeShown, placeToSend, stayHere } = await import('../src/renderer/src/reader/read-on')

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
  went = []
  setEngine({ kind: 'epub', isBookmarkVisible: (b: Bookmark) => visible.includes(b.cfi ?? ''), goTo: async (to: string) => void went.push(to) } as unknown as ReaderEngine)
  open(data('p10', 0.1, START - 1000))
  show('p10', 0.1)
})
afterEach(() => void vi.useRealTimers())
const later = (ms: number): void => void vi.setSystemTime(Date.now() + ms)

describe('the place another PC has read on to', () => {
  it('is offered, and gone to when the reader says so', () => {
    comes('p50', 0.5)
    expect(useReader.getState().readOn).toEqual({ location: 'p50', progress: 0.5 })
    goReadOn()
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

  it('is not offered again to a reader who stays, until they have left the window', () => {
    comes('p50', 0.5)
    stayHere()
    expect(offered()).toBeUndefined()
    comes('p51', 0.51)
    expect(offered()).toBeUndefined()
    listeners.get('blur')!()
    comes('p52', 0.52)
    expect(offered()).toBe('p52')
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
