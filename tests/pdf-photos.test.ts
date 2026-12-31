import { describe, expect, it } from 'vitest'
import { firstWithin, isPhoto, picturesOf } from '../src/renderer/src/reader/engine/pdf-photos'

/** The corners pdf.js tells of a picture upright on its page: top left, bottom left, top right. */
const upright = (left: number, top: number, right: number, bottom: number): number[] => [left, top, left, bottom, right, top]
const box = (left: number, top: number, right: number, bottom: number): object => ({ left, top, right, bottom })

describe('the pictures of a PDF’s page', () => {
  it('are those large enough, upright or on their side, that aren’t the page', () => {
    expect(picturesOf([])).toEqual([])
    expect(picturesOf(upright(0.1, 0.1, 0.5, 0.4))).toEqual([box(0.1, 0.1, 0.5, 0.4)])
    // turned by a quarter: its top left corner is at the top right of the page's
    expect(picturesOf([0.5, 0.1, 0.1, 0.1, 0.5, 0.4])).toEqual([box(0.1, 0.1, 0.5, 0.4)])
    // an icon, a scanned page, and one at an angle
    expect(picturesOf([...upright(0.1, 0.1, 0.12, 0.12), ...upright(0, 0, 1, 1), ...[0.3, 0.1, 0.1, 0.3, 0.5, 0.3]])).toEqual([])
    // one that hangs over the edge of the page
    expect(picturesOf(upright(-0.2, 0.5, 0.5, 0.8))).toEqual([box(0, 0.5, 0.5, 0.8)])
  })

  it('cut into strips are one, and a page made of strips is the page', () => {
    const strips = [0, 1, 2, 3].flatMap((n) => upright(0.1, 0.1 + n * 0.03, 0.5, 0.13 + n * 0.03))
    expect(picturesOf(strips)).toHaveLength(1)
    expect(picturesOf(strips)[0]).toMatchObject({ left: 0.1, right: 0.5, top: 0.1 })
    expect(picturesOf([...upright(0, 0, 1, 0.5), ...upright(0, 0.5, 1, 1)])).toEqual([])
    // two photographs beside each other, of two sizes, are two
    expect(picturesOf([...upright(0.1, 0.1, 0.4, 0.3), ...upright(0.4, 0.1, 0.8, 0.5)])).toHaveLength(2)
  })

  it('are photographs but for those that are mostly paper', () => {
    const points = (...colours: [number, number, number][]): number[] => colours.flatMap((c) => [...c, 255])
    expect(isPhoto(points([20, 40, 90], [200, 180, 150], [255, 255, 255], [90, 60, 40]))).toBe(true)
    expect(isPhoto(points([255, 255, 255], [250, 251, 249], [0, 0, 0], [30, 90, 200]))).toBe(false)
  })

  it('end where the last of the paper’s white does', () => {
    const lines = (...values: number[]): number[][] => values.map((value) => [value, value, value])
    // (the fourth of the eight is where pdf.js said)
    expect(firstWithin(lines(255, 255, 255, 60, 62, 58, 61, 60))).toBe(3)
    expect(firstWithin(lines(255, 255, 60, 62, 58, 61, 60, 59))).toBe(2)
    // one line is half of each
    expect(firstWithin(lines(255, 255, 255, 160, 58, 61, 60, 59))).toBe(4)
    // nothing to tell it by: another picture beside it, of the same colours
    expect(firstWithin(lines(60, 61, 60, 62, 58, 61, 60, 59))).toBeUndefined()
  })
})
