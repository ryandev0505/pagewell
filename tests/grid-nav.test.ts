import { describe, expect, it } from 'vitest'
import { gridNeighbour } from '../src/renderer/src/library/grid-nav'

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
