import { describe, expect, it } from 'vitest'
import { Finger, sideOf } from '../src/renderer/src/reader/touch'

/** A finger's event: where it is on the screen, and when. */
const at = (screenX: number, screenY: number, timeStamp = 0, more: object = {}): PointerEvent =>
  ({ pointerType: 'touch', isPrimary: true, screenX, screenY, timeStamp, ...more }) as PointerEvent

describe('a finger on the page', () => {
  it('swiped sideways, asks for the page on the side it came from, as it is lifted', () => {
    const finger = new Finger()
    finger.down(at(500, 300))
    finger.move(at(300, 305))
    expect(finger.lift(at(200, 305))).toBe('right')
    // (a click that came with it would be no tap)
    expect(finger.tapped(at(200, 305, 300))).toBe(false)
    finger.down(at(100, 300))
    expect(finger.lift(at(160, 310))).toBe('left')
    // too short, or slid back to where it was
    finger.down(at(500, 300))
    expect(finger.lift(at(470, 300))).toBeNull()
    finger.down(at(500, 300))
    finger.move(at(300, 300))
    expect(finger.lift(at(490, 300))).toBeNull()
  })

  it('moved up or down, asks for nothing, not even when it turns aside later', () => {
    const finger = new Finger()
    finger.down(at(500, 300))
    finger.move(at(495, 360))
    expect(finger.lift(at(300, 360))).toBeNull()
    expect(finger.tapped(at(300, 360, 200))).toBe(false)
  })

  it('put down and lifted, taps; held, or with a second finger down, it does not', () => {
    const finger = new Finger()
    finger.down(at(500, 300, 1000))
    expect(finger.tapped(at(504, 297, 1120))).toBe(true)
    // (one press is one tap)
    expect(finger.tapped(at(504, 297, 1121))).toBe(false)
    finger.down(at(500, 300, 2000))
    expect(finger.tapped(at(500, 300, 2700))).toBe(false)
    finger.down(at(500, 300, 3000))
    finger.down(at(600, 300, 3050, { isPrimary: false }))
    expect(finger.lift(at(400, 300, 3100))).toBeNull()
    expect(finger.tapped(at(500, 300, 3150))).toBe(false)
  })

  it('held first, then moved, turns nothing: it selects', () => {
    const finger = new Finger()
    finger.down(at(500, 300, 1000))
    finger.move(at(503, 301, 1600))
    finger.move(at(420, 300, 1750))
    expect(finger.lift(at(400, 300, 1800))).toBeNull()
    // (a slow swipe that sets off at once is one)
    finger.down(at(500, 300, 3000))
    finger.move(at(480, 300, 3200))
    finger.move(at(430, 300, 4000))
    expect(finger.lift(at(400, 300, 4200))).toBe('right')
  })

  it('taken over by the browser, to scroll or to select, asks for nothing more', () => {
    const finger = new Finger()
    finger.down(at(500, 300))
    finger.cancel()
    expect(finger.lift(at(300, 300))).toBeNull()
    expect(finger.tapped(at(500, 300))).toBe(false)
  })

  it('leaves the mouse and the pen as they are', () => {
    const finger = new Finger()
    for (const pointerType of ['mouse', 'pen']) {
      finger.down(at(500, 300, 0, { pointerType }))
      expect(finger.lift(at(300, 300, 50, { pointerType }))).toBeNull()
      expect(finger.tapped(at(500, 300, 100, { pointerType }))).toBe(false)
    }
  })

  it('taps the left quarter, the right quarter, or the middle', () => {
    expect([0, 199, 201, 400, 599, 601, 800].map((x) => sideOf(x, 800))).toEqual(['left', 'left', null, null, null, 'right', 'right'])
  })
})
