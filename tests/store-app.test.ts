import { describe, expect, it } from 'vitest'
import { shouldAskForRating, STORE_REVIEW_URI } from '../src/shared/store-app'

describe('asking for a rating in the Microsoft Store', () => {
  const days = (n: number): Record<string, number> => Object.fromEntries(Array.from({ length: n }, (_, i) => [`2026-11-${10 + i}`, 600]))

  it('waits for a finished book or five days of reading', () => {
    expect(shouldAskForRating([{ finished: false }], { days: days(4) }, undefined)).toBe(false)
    expect(shouldAskForRating([{ finished: false }], { days: days(5) }, undefined)).toBe(true)
    expect(shouldAskForRating([{ finished: true }], { days: {} }, undefined)).toBe(true)
    // a day with no reading in it doesn't count
    expect(shouldAskForRating([], { days: { ...days(4), '2026-11-30': 0 } }, false)).toBe(false)
  })

  it('asks only once', () => {
    expect(shouldAskForRating([{ finished: true }], { days: days(9) }, true)).toBe(false)
  })

  it("opens Pagewell's reviews in the Store app", () => {
    expect(STORE_REVIEW_URI).toBe('ms-windows-store://review/?ProductId=9NGJ6910SZ7H')
  })
})
