import { describe, expect, it } from 'vitest'
import { shouldAskForRating, STORE_REVIEW_URI } from '../src/shared/store-app'

describe('asking for a rating in the Microsoft Store', () => {
  const today = '2026-12-13'
  const days = (n: number): Record<string, number> => Object.fromEntries(Array.from({ length: n }, (_, i) => [`2026-11-${10 + i}`, 600]))

  it('asks at the end of a chapter from the third day of reading', () => {
    expect(shouldAskForRating('chapter', { days: days(1) }, undefined, today)).toBe(false)
    expect(shouldAskForRating('chapter', { days: days(2) }, undefined, today)).toBe(true)
    // today is the third day: the two before it count, today itself doesn't make a day
    expect(shouldAskForRating('chapter', { days: { ...days(1), [today]: 900 } }, undefined, today)).toBe(false)
    // a day with no reading in it doesn't count
    expect(shouldAskForRating('chapter', { days: { ...days(1), '2026-11-30': 0 } }, false, today)).toBe(false)
  })

  it('asks right after a quote card is made, or at the end of a book, on any day', () => {
    expect(shouldAskForRating('card', { days: {} }, undefined, today)).toBe(true)
    expect(shouldAskForRating('end', { days: {} }, undefined, today)).toBe(true)
  })

  it('asks only once', () => {
    for (const moment of ['chapter', 'card', 'end'] as const) expect(shouldAskForRating(moment, { days: days(9) }, true, today)).toBe(false)
  })

  it("opens Pagewell's reviews in the Store app", () => {
    expect(STORE_REVIEW_URI).toBe('ms-windows-store://review/?ProductId=9NGJ6910SZ7H')
  })
})
