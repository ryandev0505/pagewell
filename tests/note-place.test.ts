import { describe, expect, it } from 'vitest'
import { Box, placeNoteSlip, SLIP_GAP, SLIP_MIN_HEIGHT } from '../src/renderer/src/reader/note-place'
import { lineFlow } from '../src/renderer/src/reader/engine/notes'

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height })
/** A window of 1240 × 820 inside its margins, with two pages side by side. */
const win = box(8, 8, 1224, 804)
const leftPage = { ...win, right: 620 }
const rightPage = { ...win, left: 620 }
const slip = { width: 380, height: 100 }

/** The slip's box, as placed and as large as it is let be. */
function slipBox(place: ReturnType<typeof placeNoteSlip>, size = slip): Box {
  return box(place.left, place.top, Math.min(size.width, place.maxWidth ?? Infinity), Math.min(size.height, place.maxHeight ?? Infinity))
}

const overlaps = (a: Box, b: Box): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom

describe('placeNoteSlip, across the page', () => {
  // the Store picture's note: a mark at the end of a line in the middle of the left page
  const mark = box(542, 352, 9, 26)
  const line = box(77, 355, 480, 30)

  it('opens above the line, over what was read, leaving the line and the rest of the sentence in view', () => {
    const place = placeNoteSlip({ mark, line, flow: 'horizontal', page: leftPage, window: win, size: slip })
    const shown = slipBox(place)
    expect(shown.bottom).toBe(line.top - SLIP_GAP)
    expect(overlaps(shown, line)).toBe(false)
    // centred on the mark as far as its page lets it
    expect(shown.right).toBeLessThanOrEqual(leftPage.right)
    expect(shown.left).toBeLessThan(mark.left)
  })

  it('opens below the line when there is no room above it', () => {
    const top = box(77, 30, 480, 30)
    const place = placeNoteSlip({ mark: box(300, 28, 9, 26), line: top, flow: 'horizontal', page: leftPage, window: win, size: slip })
    expect(place.top).toBe(top.bottom + SLIP_GAP)
  })

  it('that will grow opens on the side with room for all of it, close to the line as it is now', () => {
    const place = placeNoteSlip({ mark, line, flow: 'horizontal', page: leftPage, window: win, size: slip, roomFor: 390 })
    expect(place.top).toBe(line.bottom + SLIP_GAP)
    // grown, it is still there
    const grown = placeNoteSlip({ mark, line, flow: 'horizontal', page: leftPage, window: win, size: { width: 380, height: 390 }, roomFor: 390 })
    expect(grown).toEqual(place)
    // and with that room above, it opens above, down to the line
    const low = box(77, 600, 480, 30)
    const above = placeNoteSlip({ mark: box(542, 600, 9, 26), line: low, flow: 'horizontal', page: leftPage, window: win, size: slip, roomFor: 390 })
    expect(slipBox(above).bottom).toBe(low.top - SLIP_GAP)
  })

  it('keeps to the page of its mark, clear of the facing page', () => {
    const place = placeNoteSlip({ mark: box(1210, 352, 9, 26), line: box(660, 355, 560, 30), flow: 'horizontal', page: rightPage, window: win, size: slip })
    expect(place.left).toBeGreaterThanOrEqual(rightPage.left)
    expect(place.left + slip.width).toBeLessThanOrEqual(rightPage.right)
  })

  it('is made shorter where neither side has room for it, and still leaves the line in view', () => {
    // a small window: a long note, a line in the middle
    const small = box(8, 8, 544, 544)
    const middle = box(40, 290, 480, 30)
    const long = { width: 380, height: 400 }
    const place = placeNoteSlip({ mark: box(285, 290, 9, 26), line: middle, flow: 'horizontal', page: small, window: small, size: long })
    const shown = slipBox(place, long)
    expect(overlaps(shown, middle)).toBe(false)
    expect(shown.top).toBeGreaterThanOrEqual(small.top)
    expect(shown.bottom).toBeLessThanOrEqual(small.bottom)
    // drawn that short, it is placed where it was: no flicker between the two sides
    const again = placeNoteSlip({ mark: box(285, 290, 9, 26), line: middle, flow: 'horizontal', page: small, window: small, size: { width: 380, height: shown.bottom - shown.top } })
    expect(again).toEqual(place)
  })

  it('covers the line only in a window too small for a slip either side of it', () => {
    const tiny = box(8, 8, 400, 200)
    const middle = box(40, 90, 300, 30)
    const place = placeNoteSlip({ mark: box(200, 90, 9, 26), line: middle, flow: 'horizontal', page: tiny, window: tiny, size: { width: 380, height: 300 } })
    expect(place.maxHeight).toBe(SLIP_MIN_HEIGHT)
    expect(place.top).toBeGreaterThanOrEqual(tiny.top)
  })

  it('never covers its line where the page has room for it, wherever the mark is', () => {
    // (lines fall on fractions of a pixel, as they do on a page: a slip placed at the nearest
    // whole pixel lay half a pixel over the top of a mark)
    for (let top = 20.78; top < 780; top += 37.3) {
      for (const height of [80, 200, 400]) {
        const line = box(77, top, 480, 28)
        const size = { width: 380, height }
        const place = placeNoteSlip({ mark: box(400, top - 3, 9, 26), line, flow: 'horizontal', page: leftPage, window: win, size })
        expect(overlaps(slipBox(place, size), line), `line at ${top}, slip ${height} high`).toBe(false)
      }
    }
  })
})

describe('placeNoteSlip, in vertical lines', () => {
  // a column in the middle of a page, read right to left
  const column = box(240, 160, 30, 620)
  const mark = box(254, 204, 17, 8)

  it('opens beside the line, over the lines read before it, level with the mark', () => {
    const place = placeNoteSlip({ mark, line: column, flow: 'vertical-rl', page: win, window: win, size: slip })
    const shown = slipBox(place)
    expect(shown.left).toBe(column.right + SLIP_GAP)
    expect(overlaps(shown, column)).toBe(false)
    // ...and clear of it on a fraction of a pixel too
    const between = box(240.4, 160, 30.5, 620)
    expect(overlaps(slipBox(placeNoteSlip({ mark, line: between, flow: 'vertical-rl', page: win, window: win, size: slip })), between)).toBe(false)
    expect(shown.top).toBeLessThanOrEqual(mark.top)
    expect(shown.bottom).toBeGreaterThanOrEqual(mark.bottom)
  })

  it('opens on the other side when the lines read before it leave no room', () => {
    const last = box(1180, 160, 30, 620)
    const place = placeNoteSlip({ mark: box(1194, 300, 17, 8), line: last, flow: 'vertical-rl', page: win, window: win, size: slip })
    expect(place.left + slip.width).toBe(last.left - SLIP_GAP)
  })

  it('keeps to its page of a spread, made narrower if it must, and clear of its line', () => {
    // a line in the middle of the right page: less room than the slip on either side of it
    const middle = box(920, 160, 30, 620)
    const place = placeNoteSlip({ mark: box(934, 300, 17, 8), line: middle, flow: 'vertical-rl', page: rightPage, window: win, size: slip })
    const shown = slipBox(place)
    expect(overlaps(shown, middle)).toBe(false)
    expect(shown.left).toBeGreaterThanOrEqual(rightPage.left)
    expect(shown.right).toBeLessThanOrEqual(rightPage.right)
    expect(place.maxWidth).toBeLessThan(slip.width)
  })

  it('is made as short as its page where it is longer, and stays there as it is drawn so', () => {
    const low = box(8, 8, 944, 400)
    const place = placeNoteSlip({ mark: box(254, 380, 17, 8), line: box(240, 40, 30, 360), flow: 'vertical-rl', page: low, window: low, size: { width: 380, height: 566 } })
    expect([place.top, place.maxHeight]).toEqual([low.top, 400])
    expect(placeNoteSlip({ mark: box(254, 380, 17, 8), line: box(240, 40, 30, 360), flow: 'vertical-rl', page: low, window: low, size: { width: 380, height: 400 } })).toEqual(place)
  })

  it('opens on the left of lines read left to right (Mongolian), over the ones read before', () => {
    const column = box(700, 160, 30, 620)
    const place = placeNoteSlip({ mark: box(714, 300, 17, 8), line: column, flow: 'vertical-lr', page: win, window: win, size: slip })
    expect(place.left + slip.width).toBe(column.left - SLIP_GAP)
    // ...and on their right where the left has no room
    const first = box(40, 160, 30, 620)
    expect(placeNoteSlip({ mark: box(54, 300, 17, 8), line: first, flow: 'vertical-lr', page: win, window: win, size: slip }).left).toBe(first.right + SLIP_GAP)
  })
})

describe('lineFlow', () => {
  it('tells how the lines of a writing mode run', () => {
    expect(lineFlow('horizontal-tb')).toBe('horizontal')
    expect(lineFlow('')).toBe('horizontal')
    expect(lineFlow('vertical-rl')).toBe('vertical-rl')
    expect(lineFlow('sideways-rl')).toBe('vertical-rl')
    expect(lineFlow('vertical-lr')).toBe('vertical-lr')
    expect(lineFlow('sideways-lr')).toBe('vertical-lr')
  })
})
