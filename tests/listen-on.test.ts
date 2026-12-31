import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BookData } from '../src/shared/types'
import type { Place } from '../src/renderer/src/lib/place-keeper'

// An audiobook left open here while it is listened to on another PC: which place the player
// sends, and when it offers to go where the other PC is. (The rules it shares with a book that
// is read are in read-on.test.ts.) The main process stands by as `main`, with its times.

let focused = true
Object.assign(globalThis, { document: { hasFocus: () => focused } })
const { listenOn } = await import('../src/renderer/src/audio/listen-on')
const { locationIn, parseAudioLocation } = await import('../src/renderer/src/audio/location')

const START = 1_800_000_000_000
const HOUR = 3600
let main: BookData
let at: { track: number; time: number } | null
let playing: boolean
let place: ReturnType<typeof listenOn>
let drawn: number
let sent: Place[]

const data = (location?: string, progress = 0, placeAt?: number): BookData => ({ annotations: [], bookmarks: [], location, progress, placeAt })
const position = (): { location: string; progress: number } | null => at && { location: `${at.track}:${Math.floor(at.time)}`, progress: (at.track * HOUR + at.time) / (10 * HOUR) }
function keep(location: string | undefined, progress = 0): void {
  if (location !== main.location) main = data(location, progress, main.location === undefined ? 0 : Math.max(Date.now() + 3, (main.placeAt ?? 0) + 1))
}
function comes(location: string, progress = 0.5): void {
  main = data(location, progress, Math.max(Date.now(), (main.placeAt ?? 0) + 1))
  place.came(main)
}
const pass = (ms: number): void => void vi.setSystemTime(Date.now() + ms)
/** Listens so many seconds, as the player tells of it. */
function listen(seconds: number): void {
  playing = true
  for (let i = 0; i < seconds; i++) {
    at!.time++
    pass(1000)
    place.shown()
    if (i % 5 === 4) place.save()
  }
}
function pause(): void {
  playing = false
  place.save()
}

beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ['Date'] })
  focused = true
  playing = false
  drawn = 0
  sent = []
  at = { track: 0, time: 100 }
  main = data('0:100', 0.01, START - 1000)
  place = listenOn(
    () => ({
      position,
      isPlaying: () => playing,
      own: (location) => locationIn(10, location),
      goTo: (location) => {
        const [track, time] = location.split(':').map(Number)
        at = { track, time: Math.min(time, HOUR - 1) }
        return `${track}:${at.time}`
      },
      save: (to) => {
        sent.push(to)
        keep(to.location, to.progress)
      }
    }),
    () => drawn++
  )
  place.opened(main)
})
afterEach(() => void vi.useRealTimers())

describe('the place another PC has listened on to', () => {
  it('is offered to a paused player, which goes there when the reader says so, and back', () => {
    comes('3:754', 0.33)
    expect([place.offer, place.gone, drawn]).toEqual([{ location: '3:754', progress: 0.33 }, false, 1])
    expect(at).toEqual({ track: 0, time: 100 })
    place.go()
    expect([place.offer, place.gone]).toEqual([null, true])
    expect(at).toEqual({ track: 3, time: 754 })
    expect(main.location).toBe('3:754')
    const there = main.placeAt!
    place.goBack()
    expect([place.offer, place.gone]).toEqual([null, false])
    expect(at).toEqual({ track: 0, time: 100 })
    // (they came back on purpose: it is the later place)
    expect(main).toMatchObject({ location: '0:100', progress: 0.01 })
    expect(main.placeAt).toBeGreaterThan(there)
  })

  it('has a way back only while the reader is about there', () => {
    comes('3:754')
    place.go()
    listen(50)
    expect(place.gone).toBe(true)
    listen(20)
    expect(place.gone).toBe(false)
    comes('5:0')
    pause()
    comes('6:0')
    place.go()
    place.close()
    expect([place.offer, place.gone]).toEqual([null, false])
    expect(main.location).toBe('6:0')
  })

  it('is not offered while the player plays, nor a moment from here', () => {
    listen(7)
    comes('3:754')
    expect(place.offer).toBeNull()
    // (what is listened to here is the later one)
    listen(5)
    expect(main.location).toBe('0:112')
    pause()
    comes('0:140')
    expect(place.offer).toBeNull()
    comes('0:160')
    expect(place.offer?.location).toBe('0:160')
    // (as many seconds into another chapter is somewhere else)
    comes('1:112')
    expect(place.offer?.location).toBe('1:112')
  })

  it('offered already is the last one when the reader plays on here first', () => {
    comes('3:754')
    listen(10)
    comes('4:20', 0.41)
    expect(place.offer).toEqual({ location: '4:20', progress: 0.41 })
    // (and is over as soon as it would have been)
    listen(55)
    expect(place.offer).toBeNull()
  })

  it('leads back to where the reader was, though the other PC went on meanwhile', () => {
    comes('3:754')
    place.go()
    comes('3:900')
    expect([place.offer?.location, place.gone]).toEqual(['3:900', true])
    place.go()
    place.goBack()
    expect(at).toEqual({ track: 0, time: 100 })
    expect(main.location).toBe('0:100')
    // (also from beyond the end of this copy)
    comes('3:9999')
    place.go()
    place.shown()
    expect([at, place.gone]).toEqual([{ track: 3, time: HOUR - 1 }, true])
    place.goBack()
    // but once they have moved on from there, it is where they were then
    comes('3:754')
    place.go()
    at!.time = 800
    comes('5:0')
    place.go()
    place.goBack()
    expect(at).toEqual({ track: 3, time: 800 })
    // put away, it leaves neither
    comes('3:754')
    place.go()
    comes('3:900')
    place.close()
    expect([place.offer, place.gone]).toEqual([null, false])
  })

  it('is one this book has, whatever its data file says', () => {
    expect(['310', '2:310', '0:0', '', '-1:50', '1.5:20', '0:1e999', '99:5', 'x:y', '3:-4', '1:2:3'].map((l) => locationIn(3, l))).toEqual(['0:310', '2:310', '0:0', '0:0', '0:50', '1:20', '0:0', '2:5', '0:0', '2:0', '1:2'])
    expect(['310', '2:310', '-5', 'x'].map((l) => locationIn(0, l))).toEqual(['310', '310', '0', '0'])
    expect(parseAudioLocation(undefined)).toEqual({ track: 0, time: 0 })
    expect(parseAudioLocation(310 as never)).toEqual({ track: 0, time: 310 })
    comes('99:754')
    expect(place.offer?.location).toBe('9:754')
  })

  it('is not taken back by a player that is only paused, saved or closed where it was left', () => {
    comes('3:754')
    place.save()
    expect(sent).toEqual([])
    expect(place.atClosing()).toEqual({})
    expect(main.location).toBe('3:754')
    // moved by a second, it is a place of its own
    at!.time = 130
    expect(place.atClosing()).toEqual({ location: '0:130', progress: position()!.progress })
  })

  it('goes away once the reader has listened on here, or is about there', () => {
    comes('3:754')
    listen(55)
    expect(place.offer).not.toBeNull()
    listen(10)
    expect(place.offer).toBeNull()
    pause()
    comes('3:754')
    at = { track: 3, time: 760 }
    place.shown()
    expect(place.offer).toBeNull()
  })

  it('is not offered again to a reader who stays, until they have left the window', () => {
    comes('3:754')
    place.close()
    comes('3:900')
    expect(place.offer).toBeNull()
    focused = false
    comes('3:1000')
    expect(place.offer?.location).toBe('3:1000')
  })

  it('sends nothing before the sound is loaded, and nothing that is there already', () => {
    at = null
    place.save()
    expect(place.atClosing()).toEqual({})
    at = { track: 0, time: 100.4 }
    expect(place.atClosing()).toEqual({})
    place.save()
    expect(main).toEqual(data('0:100', 0.01, START - 1000))
    // while the next chapter loads, the player is where it was sent
    place.sends({ location: '1:0', progress: 0.1 })
    at = null
    comes('1:20')
    expect(place.offer).toBeNull()
  })
})
