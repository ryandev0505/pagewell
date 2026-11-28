import { describe, expect, it } from 'vitest'
import { maxMeasurePx, MIN_SPREAD_WIDTH, readingMarginPx, sampleTitle } from '../src/renderer/src/reader/themes'

describe('type-style samples', () => {
  it('keep a short title whole', () => {
    expect(sampleTitle('Pride and Prejudice')).toBe('Pride and Prejudice')
    expect(sampleTitle('紅樓夢')).toBe('紅樓夢')
  })

  it('cut a long title at a word, without an ellipsis or a dangling small word', () => {
    expect(sampleTitle("Alice's Adventures in Wonderland")).toBe("Alice's Adventures")
    expect(sampleTitle('The Adventures of Sherlock Holmes')).toBe('The Adventures')
    expect(sampleTitle('Frankenstein; Or, The Modern Prometheus')).toBe('Frankenstein')
    expect(sampleTitle('Moby Dick: Or, the Whale')).toBe('Moby Dick')
    expect(sampleTitle('Supercalifragilisticexpialidocious Tales')).toBe('Supercalifragilisticexpialidocious')
  })

  it('cut CJK titles after eight characters', () => {
    expect(sampleTitle('三國演義：第一回至第一百二十回')).toBe('三國演義')
    expect(sampleTitle('一二三四五六七八九十')).toBe('一二三四五六七八')
  })
})

describe('reading margins', () => {
  const base = 48

  it('leave a two-page spread alone', () => {
    expect(readingMarginPx(1400, base, 100, true)).toBe(base)
  })

  it('hold a single column to the measure', () => {
    // notes pane open: the stage is too narrow for two pages
    const stage = 900
    expect(stage - 2 * base).toBeLessThan(MIN_SPREAD_WIDTH)
    const margin = readingMarginPx(stage, base, 100, true)
    expect(stage - 2 * margin).toBeLessThanOrEqual(maxMeasurePx(100))
    expect(margin).toBeGreaterThan(base)
  })

  it('hold the column when columns are turned off, and never shrink the chosen margin', () => {
    expect(1600 - 2 * readingMarginPx(1600, base, 100, false)).toBeLessThanOrEqual(maxMeasurePx(100))
    expect(readingMarginPx(600, base, 100, true)).toBe(base)
    // large text widens the measure with it
    expect(readingMarginPx(900, base, 200, true)).toBe(base)
  })
})
