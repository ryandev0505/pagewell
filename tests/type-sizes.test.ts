import { describe, expect, it } from 'vitest'
import { scaledSize } from '../src/renderer/src/reader/engine/type-sizes'

describe('sizes of type in a book', () => {
  it('that are absolute are set by the reader’s size', () => {
    expect(scaledSize('12pt')).toBe('calc(12pt * var(--folio-type-scale, 1))')
    expect(scaledSize('.5in')).toBe('calc(.5in * var(--folio-type-scale, 1))')
    expect(scaledSize('Medium')).toBe('calc(16px * var(--folio-type-scale, 1))')
  })

  it('that follow it already are left alone, as are those set by it before', () => {
    for (const size of ['', '1.2em', '120%', '1rem', '1.5', 'normal', 'smaller', 'inherit', scaledSize('12pt')!]) expect(scaledSize(size)).toBeUndefined()
  })
})
