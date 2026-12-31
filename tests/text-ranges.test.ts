import { describe, expect, it } from 'vitest'
import { cjkWordAround, hyphenatedWord, pageParts, tokenOffsets, wordBounds } from '../src/renderer/src/reader/engine/text-ranges'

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

describe('a hyphenated word under a double-click', () => {
  const at = (text: string, half: string): string => {
    const { start, end } = hyphenatedWord(text, text.indexOf(half), text.indexOf(half) + half.length)
    return text.slice(start, end)
  }

  it('is all of the word, whichever half is clicked', () => {
    const text = 'a good-natured jack-in-the-box, gone to\u2010morrow'
    for (const half of ['good', 'natured']) expect(at(text, half)).toBe('good-natured')
    for (const part of ['jack', 'the', 'box']) expect(at(text, part)).toBe('jack-in-the-box')
    expect(at(text, 'morrow')).toBe('to\u2010morrow')
    expect(at(text, 'gone')).toBe('gone')
    // the hyphen itself, which is what a click on the end of the letter before it selects
    expect(at(text, '-')).toBe('good-natured')
    expect(at(text, '\u2010')).toBe('to\u2010morrow')
  })

  it('doesn’t run over a dash, a figure, or into Chinese', () => {
    expect(at('he said--well, no', 'said')).toBe('said')
    expect(at('he said - well, no', '-')).toBe('-')
    expect(at('from 1914-1918', '1914')).toBe('1914')
    expect(at('from 1914-1918', '-')).toBe('-')
    expect(at('用e-mail寄', 'mail')).toBe('e-mail')
    expect(at('A-中文', '中文')).toBe('中文')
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

describe('pageParts', () => {
  const rect = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height })

  it('keeps the lines of one page together', () => {
    expect(pageParts([rect(400, 100, 120, 24), rect(80, 134, 460, 24), rect(80, 168, 60, 24)], 'horizontal')).toEqual([rect(80, 100, 460, 92)])
    // letters in another element on the same line, a little higher
    expect(pageParts([rect(80, 100, 40, 24), rect(120, 94, 20, 14)], 'horizontal')).toEqual([rect(80, 94, 60, 30)])
  })

  it('parts words that begin at the foot of a page and end at the head of the next', () => {
    expect(pageParts([rect(501, 720, 40, 24), rect(641, 75, 20, 24)], 'horizontal')).toEqual([rect(501, 720, 40, 24), rect(641, 75, 20, 24)])
  })

  it('parts them in vertical lines, whose pages follow one under the other in the frame', () => {
    // (as 西遊記 is laid out: the last line at the left of a page, the first at the right of the next)
    expect(pageParts([rect(24, 1319, 31, 557), rect(947, 1958, 31, 557)], 'vertical-rl')).toEqual([rect(24, 1319, 31, 557), rect(947, 1958, 31, 557)])
    // the next line of the same page is to the left
    expect(pageParts([rect(560, 600, 24, 100), rect(520, 80, 24, 60)], 'vertical-rl')).toEqual([rect(520, 80, 64, 620)])
    expect(pageParts([rect(520, 600, 24, 100), rect(560, 80, 24, 60)], 'vertical-lr')).toEqual([rect(520, 80, 64, 620)])
    expect(pageParts([rect(947, 1319, 31, 557), rect(24, 1958, 31, 557)], 'vertical-lr')).toHaveLength(2)
  })

  it('keeps a reading set beside its character with it', () => {
    expect(pageParts([rect(24, 525, 19, 31), rect(21, 518, 25, 15), rect(43, 525, 19, 31)], 'horizontal')).toHaveLength(1)
    // clear of its line, where lines are far apart
    expect(pageParts([rect(24, 525, 19, 31), rect(21, 506, 25, 15)], 'horizontal')).toHaveLength(1)
    expect(pageParts([rect(414, 916, 31, 19), rect(446, 913, 15, 25), rect(414, 935, 31, 19)], 'vertical-rl')).toHaveLength(1)
  })

  it('leaves out what has no size', () => {
    expect(pageParts([rect(80, 100, 0, 24), rect(80, 100, 40, 24)], 'horizontal')).toEqual([rect(80, 100, 40, 24)])
    expect(pageParts([], 'horizontal')).toEqual([])
  })
})
