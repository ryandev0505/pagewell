import { describe, expect, it } from 'vitest'
import { tokenOffsets, wordBounds } from '../src/renderer/src/reader/engine/text-ranges'

const words = (text: string): string[] => tokenOffsets(text).map(([s, e]) => text.slice(s, e))

describe('tokenOffsets', () => {
  it('uses offsets of the untrimmed text', () => {
    const text = '\n    Alice was  beginning'
    expect(tokenOffsets(text)[0]).toEqual([5, 10])
    expect(words(text)).toEqual(['Alice', 'was', 'beginning'])
  })

  it('splits CJK text per character and keeps Latin words together', () => {
    expect(words('　　石猴喜不自勝，EPUB 3')).toEqual(['　', '　', '石', '猴', '喜', '不', '自', '勝', '，', 'EPUB', '3'])
  })

  it('returns nothing for whitespace-only text', () => {
    expect(tokenOffsets(' \n\t ')).toEqual([])
  })
})

describe('epub.js next-spread patch', () => {
  it('scrolls to the last spread even when the spread width is fractional', async () => {
    const { nextSpreadAvailable } = await import('../src/renderer/src/reader/engine/epub-patches')
    // 14 pages = 7 spreads of 1015.5 px (fractional) in a 1016 px viewport; scrollWidth
    // is an integer. On pages 11–12 epub.js' own test fails by about a pixel, so pages
    // 13–14 can never be reached.
    const delta = 1015.5
    const scrollWidth = 7108
    expect(5 * delta + 1016 + delta <= scrollWidth).toBe(false)
    expect(nextSpreadAvailable(5 * delta, 1016, delta, scrollWidth)).toBe(true)
    // the last spread goes on to the next chapter, as before
    expect(nextSpreadAvailable(6 * delta, 1016, delta, scrollWidth)).toBe(false)
    // a chapter ending part-way through a spread is not padded with an extra step
    expect(nextSpreadAvailable(5 * 1016, 1016, 1016, 6 * 1016 + 508)).toBe(false)
  })
})

describe('selections widened to whole words', () => {
  it('moves a start or end inside a word to the word’s edge', () => {
    const text = 'Alice was beginning to get very tired of sitting by her sister'
    const start = text.indexOf('ginning')
    const end = text.indexOf('sitting') + 3
    const b = wordBounds(text, start, text, end)
    expect(text.slice(b.start, b.end)).toBe('beginning to get very tired of sitting')
  })

  it('leaves edges already between words, and Chinese text, as they are', () => {
    const text = 'Alice was beginning'
    expect(wordBounds(text, 6, text, 9)).toEqual({ start: 6, end: 9 })
    const zh = '東勝神洲海外有一國土'
    expect(wordBounds(zh, 1, zh, 3)).toEqual({ start: 1, end: 3 })
  })

  it('keeps soft hyphens inside the word', () => {
    const text = 'tired of sit­ting by'
    const b = wordBounds(text, 0, text, text.indexOf('sit') + 2)
    expect(text.slice(b.start, b.end)).toBe('tired of sit­ting')
  })
})
