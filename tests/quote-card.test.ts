import { describe, expect, it } from 'vitest'
import { cardFileName, clampText, isQuoteCardSpec, MAX_QUOTE_LENGTH, QuoteCardSpec } from '../src/shared/quote-card'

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

  it('name the saved image after the book, without characters Windows refuses', () => {
    expect(cardFileName('西遊記')).toBe('西遊記.png')
    expect(cardFileName('Alice: In "Wonderland"?')).toBe('Alice In Wonderland.png')
    expect(cardFileName('  /\\  ')).toBe('Pagewell.png')
  })
})
