import { describe, expect, it } from 'vitest'
import { cfiOfLetter, placeOfCfi } from '../src/renderer/src/reader/engine/reader-place'

describe('placeOfCfi', () => {
  it('leaves a place in a chapter as it is', () => {
    for (const place of ['epubcfi(/6/8!/4/2[ch3]/6/1:142)', 'epubcfi(/6/8!/4/2[ch3]/6)', 'epubcfi(/6/8!/4/2[ch3]/6,/1:142,/1:150)']) {
      expect(placeOfCfi(place)).toBe(place)
    }
  })

  it('gives the chapter of a place that names no step inside it, as other readers save them', () => {
    expect(placeOfCfi('epubcfi(/6/10)')).toBe(4)
    expect(placeOfCfi('epubcfi(/6/10!)')).toBe(4)
    expect(placeOfCfi('epubcfi(/6/10[chapter05])')).toBe(4)
    expect(placeOfCfi('epubcfi(/6/2)')).toBe(0)
  })

  it('gives none for one that names no chapter', () => {
    for (const place of ['epubcfi(/6)', 'epubcfi()', 'epubcfi(/6/9)', 'epubcfi(/6/0)']) expect(placeOfCfi(place), place).toBeNull()
  })
})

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
