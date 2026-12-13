import { describe, expect, it } from 'vitest'
import { gridNeighbour, rangeFrom } from '../src/renderer/src/library/grid-nav'

describe('the arrow keys in a grid of books', () => {
  // three columns of 180 px; seven tiles: rows of 3, 3 and 1
  const tiles = Array.from({ length: 7 }, (_, i) => ({ left: (i % 3) * 180, top: Math.floor(i / 3) * 320 + (i % 2 ? 0.4 : 0), width: 164 }))

  it('go to the tile drawn above or below', () => {
    expect(gridNeighbour(tiles, 1, true)).toBe(4)
    expect(gridNeighbour(tiles, 4, false)).toBe(1)
    expect(gridNeighbour(tiles, 0, false)).toBe(-1)
  })

  it('go to the nearest tile of a shorter last row', () => {
    expect(gridNeighbour(tiles, 5, true)).toBe(6)
    expect(gridNeighbour(tiles, 6, true)).toBe(-1)
  })
})

describe('Shift+click in a set of books', () => {
  const ids = ['a', 'b', 'c', 'd', 'e']
  it('selects from the anchor to the book clicked, either way', () => {
    expect(rangeFrom(ids, 'b', 'd')).toEqual(['b', 'c', 'd'])
    expect(rangeFrom(ids, 'd', 'a')).toEqual(['a', 'b', 'c', 'd'])
  })
  it('keeps its anchor: a second Shift+click stretches the range from the same book', () => {
    expect(rangeFrom(ids, 'b', 'e')).toEqual(['b', 'c', 'd', 'e'])
    expect(rangeFrom(ids, 'b', 'a')).toEqual(['a', 'b'])
  })
  it('selects the book alone with no anchor shown', () => {
    expect(rangeFrom(ids, null, 'c')).toEqual(['c'])
    expect(rangeFrom(ids, 'z', 'c')).toEqual(['c'])
  })
})
