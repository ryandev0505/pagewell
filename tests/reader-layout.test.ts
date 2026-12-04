import { describe, expect, it } from 'vitest'
import {
  epubColumnGap,
  isImagePage,
  maxMeasurePx,
  MIN_SPREAD_WIDTH,
  readingMarginPx,
  sampleTitle,
  singleLine,
  VERTICAL_LINE_CHARS,
  verticalPageBox
} from '../src/renderer/src/reader/themes'

describe('labels and picture pages', () => {
  it('put a contents label on one line without touching its letters', () => {
    expect(singleLine("The Pool of Tears\n  Alice's  Evidence ")).toBe("The Pool of Tears Alice's Evidence")
    expect(singleLine(undefined)).toBeUndefined()
  })

  /** A document with one picture and the given text, enough for isImagePage. */
  function onePicture(text: string): Document {
    const picture = { parentElement: null }
    return { body: { querySelectorAll: () => [picture], textContent: text } } as unknown as Document
  }

  it('count letters, not whitespace, when deciding whether a page is a picture', () => {
    expect(isImagePage(onePicture(`Cover${' '.repeat(60)}\n\n`))).toBe(true)
    expect(isImagePage(onePicture('s'.repeat(60)))).toBe(false)
  })
})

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

describe('a page of vertical text', () => {
  it('is a page-shaped block in the middle of a large window, not the whole window', () => {
    const box = verticalPageBox(1860, 1180, 100, 1.8)
    const width = 1860 - 2 * box.side
    const height = 1180 - box.top - box.bottom
    // up to 32 lines across, at 19.2 px text, and epub.js's 20 px at each side
    expect(width).toBeLessThanOrEqual(Math.ceil(32 * 19.2 * 1.85) + 41)
    expect(box.side).toBeGreaterThan(300)
    expect(box.top).toBeGreaterThanOrEqual(56)
    // a line runs 40 characters, the most a printed column holds, plus epub.js's padding
    // of half its column gap at each end
    const pad = epubColumnGap(width) / 2
    expect(Math.floor((height - 2 * pad) / 19.2)).toBe(VERTICAL_LINE_CHARS)
  })

  it('fills the height of a smaller window with whole characters', () => {
    const box = verticalPageBox(1280, 760, 100, 1.8)
    const width = 1280 - 2 * box.side
    const height = 760 - box.top - box.bottom
    const pad = epubColumnGap(width) / 2
    const chars = (height - 2 * pad) / 19.2
    // most of the stage, less the toolbar and footer
    expect(height).toBeGreaterThan(760 - 64 - 88 - 19.2 - 1)
    expect(chars).toBeLessThan(VERTICAL_LINE_CHARS)
    expect(chars - Math.floor(chars)).toBeLessThan(0.1)
  })

  it('holds a whole number of lines, so the text stands in the middle', () => {
    // vertical lines fill a page from the right: room for part of a line would be blank at the left
    for (const [stageWidth, fontSize] of [
      [1240, 100],
      [1240, 110],
      [1860, 100],
      [1860, 110],
      [1280, 135],
      [900, 100]
    ]) {
      const box = verticalPageBox(stageWidth, 800, fontSize, 1.8)
      const pitch = 16 * 1.2 * (fontSize / 100) * 1.85
      const lines = (stageWidth - 2 * box.side - 40) / pitch
      expect(lines - Math.floor(lines)).toBeLessThan(2 / pitch)
      expect(Math.floor(lines)).toBeLessThanOrEqual(32)
    }
    // the 32 lines of a large window are all there (the side margin is rounded down, not up)
    const large = verticalPageBox(1860, 1180, 100, 1.8)
    expect(Math.floor((1860 - 2 * large.side - 40) / (19.2 * 1.85))).toBe(32)
  })

  it('fits a small window', () => {
    const box = verticalPageBox(700, 520, 100, 1.8)
    expect(700 - 2 * box.side).toBeLessThanOrEqual(700 - 2 * 72)
    expect(520 - box.top - box.bottom).toBeLessThanOrEqual(520 - 64 - 88)
    expect(box.bottom).toBeGreaterThan(0)
  })
})
