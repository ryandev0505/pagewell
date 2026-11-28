import { describe, expect, it } from 'vitest'
import { cardFileName, cardImageName, clampText, isCardSpec, isQuoteCardSpec, MAX_QUOTE_LENGTH, QuoteCardSpec, ReviewCardSpec } from '../src/shared/quote-card'
import { readingReview } from '../src/shared/review'
import { hourOfDay, readingTime, summarySentences } from '../src/renderer/src/card/review-text'

const spec: QuoteCardSpec = {
  quote: '花果山福地，水簾洞洞天。',
  ink: '#ffd43b',
  title: '西遊記',
  author: '吳承恩',
  paper: 'rice',
  dark: false,
  typeStyle: 'ming',
  vertical: true,
  size: 'portrait',
  showSource: true,
  language: 'zh-TW'
}

describe('quote cards', () => {
  it('cut a long quote at a whole character, with an ellipsis', () => {
    expect(clampText('  a   b \n c ', 10)).toBe('a b c')
    const long = '一'.repeat(MAX_QUOTE_LENGTH + 20)
    const cut = clampText(long, MAX_QUOTE_LENGTH)
    expect([...cut]).toHaveLength(MAX_QUOTE_LENGTH)
    expect(cut.endsWith('…')).toBe(true)
    // characters outside the Basic Multilingual Plane count as one
    expect(clampText('𠀀'.repeat(5), 3)).toBe('𠀀𠀀…')
  })

  it('accept only a well-formed card over IPC', () => {
    expect(isQuoteCardSpec(spec)).toBe(true)
    expect(isQuoteCardSpec({ ...spec, note: '筆記' })).toBe(true)
    expect(isQuoteCardSpec({ ...spec, quote: '  ' })).toBe(false)
    expect(isQuoteCardSpec({ ...spec, quote: '一'.repeat(MAX_QUOTE_LENGTH + 1) })).toBe(false)
    expect(isQuoteCardSpec({ ...spec, ink: 'red' })).toBe(false)
    expect(isQuoteCardSpec({ ...spec, paper: 'parchment' })).toBe(false)
    expect(isQuoteCardSpec({ ...spec, typeStyle: 'book' })).toBe(false)
    expect(isQuoteCardSpec({ ...spec, size: 'poster' })).toBe(false)
    expect(isQuoteCardSpec({ ...spec, size: 'toString' })).toBe(false)
    expect(isQuoteCardSpec(null)).toBe(false)
  })

  it('accept a well-formed reading review card, and nothing outside its bounds', () => {
    const review = readingReview({ days: { '2026-11-28': 1200 }, hours: { '2026-11': Object.assign(new Array(24).fill(0), { 21: 1200 }) } }, [], { year: 2026 })
    const card: ReviewCardSpec = { kind: 'review', face: 'summary', review, paper: 'rice', dark: false, typeStyle: 'ming', size: 'story', language: 'zh-TW' }
    expect(isCardSpec(card)).toBe(true)
    expect(isCardSpec({ ...card, face: 'poster' })).toBe(false)
    expect(isCardSpec({ ...card, review: { ...review, hours: [1, 2, 3] } })).toBe(false)
    expect(isCardSpec({ ...card, review: { ...review, period: { year: 2026, month: 13 } } })).toBe(false)
    expect(isCardSpec({ ...card, review: { ...review, days: { nope: 1 } } })).toBe(false)
    expect(isCardSpec({ ...spec, kind: 'quote' })).toBe(true)
    expect(cardImageName(card)).toBe('Pagewell 2026.png')
    expect(cardImageName({ ...card, review: { ...review, period: { year: 2026, month: 3 } } })).toBe('Pagewell 2026-03.png')
  })

  it('put a reading review in sentences, in either language', () => {
    expect(readingTime(1200, 'zh-TW')).toBe('20 分鐘')
    expect(readingTime(5400, 'zh-TW')).toBe('1.5 小時')
    expect(readingTime(3600 * 86.4, 'en')).toBe('86 hours')
    expect(readingTime(60, 'en')).toBe('1 minute')
    expect(hourOfDay(21, 'zh-TW')).toBe('晚上 9 點')
    expect(hourOfDay(0, 'zh-TW')).toBe('深夜 12 點')
    expect(hourOfDay(12, 'en')).toBe('12 pm')
    const review = readingReview({ days: { '2026-11-27': 600, '2026-11-28': 600 }, hours: { '2026-11': Object.assign(new Array(24).fill(0), { 21: 1200 }) } }, [], { year: 2026 })
    expect(summarySentences(review, 'zh-TW')).toEqual(['讀了 20 分鐘。', '2 天翻開書，最長連讀 2 天。', '還沒有讀完的書。', '最常在晚上 9 點讀書。'])
    expect(summarySentences(review, 'en')[1]).toBe('You opened a book on 2 days, 2 in a row at most.')
    expect(summarySentences(readingReview({ days: {} }, [], { year: 2026 }), 'en')).toEqual(['No reading recorded in this period yet.'])
  })

  it('name the saved image after the book, without characters Windows refuses', () => {
    expect(cardFileName('西遊記')).toBe('西遊記.png')
    expect(cardFileName('Alice: In "Wonderland"?')).toBe('Alice In Wonderland.png')
    expect(cardFileName('  /\\  ')).toBe('Pagewell.png')
  })
})
