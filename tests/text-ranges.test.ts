import { describe, expect, it } from 'vitest'
import { cjkWordAround, tokenOffsets, wordBounds } from '../src/renderer/src/reader/engine/text-ranges'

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

const WORD_JOINER = String.fromCodePoint(0x2060)

describe('the Chinese word under a double-click', () => {
  const at = (text: string, char: string): string | undefined => {
    const w = cjkWordAround(text, text.indexOf(char))
    return w && text.slice(w.start, w.end)
  }

  it('is the word the character is in, whichever of its characters', () => {
    const text = '卻說雨村忙回頭看時，不是別人，乃是當日同僚'
    expect(at(text, '雨')).toBe('雨村')
    expect(at(text, '村')).toBe('雨村')
    expect(at(text, '僚')).toBe('同僚')
    // a word of one character is that character
    expect(at(text, '忙')).toBe('忙')
  })

  it('keeps out spaces and the characters Pagewell adds beside punctuation', () => {
    expect(at('通靈　寶玉', '靈')).toBe('通靈')
    expect(at(`雨村${WORD_JOINER}，忙回頭`, '村')).toBe('雨村')
    expect(at(`「${WORD_JOINER}開卷`, '開')).toBe('開卷')
  })

  it('works far into a long paragraph', () => {
    const text = '話說'.repeat(4000) + '雨村忙回頭'
    const i = text.indexOf('村')
    const w = cjkWordAround(text, i)!
    expect(text.slice(w.start, w.end)).toBe('雨村')
  })

  it('leaves punctuation, Latin words and places past the end to the browser', () => {
    expect(cjkWordAround('說，Alice', 1)).toBeUndefined()
    expect(cjkWordAround('說，Alice', 3)).toBeUndefined()
    expect(cjkWordAround('說', 1)).toBeUndefined()
    expect(cjkWordAround('說', -1)).toBeUndefined()
  })
})
