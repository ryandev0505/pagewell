import { describe, expect, it } from 'vitest'
import { cfiOfLetter } from '../src/renderer/src/reader/engine/reader-place'

describe('cfiOfLetter', () => {
  it("leaves a letter's place as it is", () => {
    const place = 'epubcfi(/6/8!/4/2[ch3]/6/1:142)'
    expect(cfiOfLetter(place)).toBe(place)
  })

  it('takes the first letter of a passage (a search result, a highlight)', () => {
    expect(cfiOfLetter('epubcfi(/6/8!/4/2[ch3]/6,/1:142,/1:150)')).toBe('epubcfi(/6/8!/4/2[ch3]/6/1:142)')
    // ...one that begins in one paragraph and ends in another
    expect(cfiOfLetter('epubcfi(/6/8!/4/2[ch3],/6/1:142,/8/1:3)')).toBe('epubcfi(/6/8!/4/2[ch3]/6/1:142)')
  })

  it('gives none for an element: what it begins with is looked for on the page', () => {
    expect(cfiOfLetter('epubcfi(/6/8!/4/2[ch3]/6)')).toBeNull()
  })
})
