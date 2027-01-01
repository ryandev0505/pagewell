import { describe, expect, it } from 'vitest'
import { DEFAULT_READER_SETTINGS } from '../src/shared/types'
import {
  estimateCharsPerPage,
  locationCountsBySection,
  namedPages,
  PAGE_COUNT_LAYOUTS,
  PageEstimator,
  paginationKey,
  progressReckoned,
  ReadingPace,
  rememberedPageCounts,
  rememberPageCounts,
  savedChapterStarts,
  savedPageCounts,
  type PaginationLayout
} from '../src/renderer/src/reader/pages'
import { useInstalledFonts } from '../src/renderer/src/reader/installed-fonts'
import { engineSettings } from '../src/renderer/src/reader/themes'

describe('estimateCharsPerPage', () => {
  it('fits more Latin characters than CJK characters on a page', () => {
    const base = { textWidth: 600, textHeight: 700, fontPx: 16, lineHeight: 0 }
    const latin = estimateCharsPerPage({ ...base, cjk: false })
    const cjk = estimateCharsPerPage({ ...base, cjk: true })
    expect(latin).toBeGreaterThan(cjk * 1.5)
    expect(cjk).toBeGreaterThan(300)
  })

  it('shrinks when the font grows', () => {
    const g = { textWidth: 600, textHeight: 700, lineHeight: 0, cjk: false }
    expect(estimateCharsPerPage({ ...g, fontPx: 24 })).toBeLessThan(estimateCharsPerPage({ ...g, fontPx: 16 }))
  })
})

describe('PageEstimator', () => {
  it('counts locations per section', () => {
    expect(locationCountsBySection([0, 0, 1, 3, 3, 3, 9], 4)).toEqual([2, 1, 0, 3])
  })

  it('estimates totals and prefers measured section lengths', () => {
    const est = new PageEstimator([2, 0, 4], 1000)
    est.setLayout(1000, 'a')
    expect(est.sectionPages(0)).toBe(2)
    expect(est.sectionPages(1)).toBe(1) // empty sections still take a page
    expect(est.total()).toBe(7)
    expect(est.pagesBefore(2)).toBe(3)
    est.measure(0, 5)
    expect(est.pagesBefore(2)).toBe(6)
    expect(est.total()).toBe(10)
  })

  it('says where a section starts among the locations', () => {
    const est = new PageEstimator([2, 0, 4], 1000)
    expect(est.locationsBefore(0)).toBe(0)
    expect(est.locationsBefore(2)).toBe(2)
    expect(est.locationCount(2)).toBe(4)
    expect(est.locationCount(7)).toBe(0)
  })

  it('tells when its pages change, for what is worked out from them (the contents pages)', () => {
    const est = new PageEstimator([2, 2], 1000)
    est.setLayout(1000, 'a')
    const v = est.version
    est.measure(0, 3)
    expect(est.version).not.toBe(v)
    const measured = est.version
    // a turn measures the page's chapter again, as it was
    est.measure(0, 3)
    est.setLayout(1000, 'a')
    expect(est.version).toBe(measured)
    est.setLayout(1000, 'b')
    expect(est.version).not.toBe(measured)
  })

  it('drops measurements when the layout changes', () => {
    const est = new PageEstimator([2, 2], 1000)
    est.setLayout(1000, 'a')
    est.measure(0, 9)
    expect(est.total()).toBe(11)
    est.setLayout(500, 'b')
    expect(est.total()).toBe(8)
  })

  it('knows a page number is counted only when every section before it is', () => {
    const est = new PageEstimator([2, 2, 2, 2], 1000)
    est.setLayout(1000, 'a')
    // the first section's pages need nothing before them
    expect(est.countedBefore(0)).toBe(true)
    expect(est.countedBefore(1)).toBe(false)
    // read on from the start: each section measured as it is shown
    est.measure(0, 3)
    est.measure(1, 2)
    expect(est.countedBefore(2)).toBe(true)
    // a jump past a section: the pages after it are estimates
    est.measure(3, 4)
    expect(est.countedBefore(3)).toBe(false)
    est.measure(2, 5)
    expect(est.countedBefore(3)).toBe(true)
    // a new size of type: nothing before the page is counted in it yet
    est.setLayout(800, 'b')
    expect(est.countedBefore(2)).toBe(false)
  })
})

describe('where chapters inside a section start, saved with the counts', () => {
  it('takes the pages saved for the layout, and only well-formed ones', () => {
    const list = [
      { key: 'b', pages: [3, 4], starts: { 'epubcfi(/6/2!/4/10)': 7 } },
      {
        key: 'a',
        pages: [3, 4],
        starts: { 'epubcfi(/6/2!/4/2)': 1, 'epubcfi(/6/2!/4/8)': 3, 'epubcfi(/6/4!/4/6)': 0, 'epubcfi(/6/4!/4/9)': 2.5, constructor: 4 }
      }
    ] as never
    expect([...savedChapterStarts(list, 'a')]).toEqual([
      ['epubcfi(/6/2!/4/2)', 1],
      ['epubcfi(/6/2!/4/8)', 3]
    ])
    // counts saved before the starts were (1.9) have none
    expect(savedChapterStarts([{ key: 'a', pages: [3, 4] }], 'a').size).toBe(0)
    expect(savedChapterStarts([{ key: 'a', pages: [3, 4], starts: 'x' }] as never, 'a').size).toBe(0)
  })

  it('takes nothing from starts another PC or a damaged file wrote wrong', () => {
    const saved = (starts: unknown): number[] =>
      [...savedChapterStarts([{ key: 'a', pages: [3, 4], starts }] as never, 'a').values()]
    for (const starts of [null, 7, true, ['epubcfi(/6/2!/4/2)', 1], [[1, 2]]]) expect(saved(starts), JSON.stringify(starts)).toEqual([])
    const wrong = { 'epubcfi(/6/2!/4/2)': -1, 'epubcfi(/6/2!/4/4)': '3', 'epubcfi(/6/2!/4/6)': null, 'epubcfi(/6/2!/4/8)': Infinity, '/6/2!/4/10': 2, '': 2 }
    expect(saved(wrong)).toEqual([])
    // ...and none for a layout they weren't saved for
    expect(savedChapterStarts([{ key: 'b', pages: [3], starts: { 'epubcfi(/6/2!/4/2)': 1 } }], 'a').size).toBe(0)
  })

  it('are kept with their counts: when a layout is counted again, and read back from the data file', () => {
    const starts = { 'epubcfi(/6/2!/4/8)': 3 }
    const list = rememberPageCounts([{ key: 'b', pages: [1] }], { key: 'a', pages: [3, 4], starts })
    expect(list[0]).toEqual({ key: 'a', pages: [3, 4], starts })
    expect(rememberPageCounts(list, { key: 'b', pages: [2] }).find((c) => c.key === 'a')?.starts).toEqual(starts)
    expect(rememberedPageCounts(JSON.parse(JSON.stringify(list)))[0].starts).toEqual(starts)
    expect([...savedChapterStarts(rememberedPageCounts(JSON.parse(JSON.stringify(list))), 'a')]).toEqual([['epubcfi(/6/2!/4/8)', 3]])
  })
})

describe('the pages the footer names', () => {
  const counted = { pageLeft: 12, pageRight: 13, totalPages: 826, pagesCounted: true }

  it('names the page and the book’s pages once they are counted', () => {
    expect(namedPages(counted)).toEqual({ page: 13, total: 826 })
    expect(namedPages({ pageLeft: 12, totalPages: 826, pagesCounted: true })).toEqual({ page: 12, total: 826 })
  })

  it('names a counted page alone while the rest of the book is counted, never the estimated total', () => {
    expect(namedPages({ ...counted, totalPages: 495, pagesCounted: false })).toEqual({ page: 13, total: undefined })
  })

  it('names no page that is an estimate: after a jump or a new layout, until the count reaches it', () => {
    // (Pride and Prejudice at a larger type: page 283, which the count made 366)
    expect(namedPages({ pageLeft: 283, totalPages: 826, pagesCounted: false, pageGuessed: true })).toEqual({})
  })

  it('names no page in a book too long to count', () => {
    expect(namedPages({ ...counted, tooLongToCount: true })).toEqual({})
  })
})

describe('page counts kept with the book', () => {
  const layout = (): PaginationLayout => ({
    version: '1.9.0/4',
    width: 1100,
    height: 760,
    pixelRatio: 1.5,
    book: { language: 'zh-TW', cjk: true, chinese: true, gutenberg: false, verticalBook: false },
    settings: engineSettings(DEFAULT_READER_SETTINGS, 'epub', { traditional: false }, 'hant', 1.5)
  })

  it('counts again when any setting that moves a page break changes', () => {
    const base = layout()
    const before = paginationKey(base)
    expect(paginationKey(layout())).toBe(before)
    const names = Object.keys(base.settings)
    // every setting the engine is given, including ones added later
    expect(names.length).toBeGreaterThanOrEqual(20)
    for (const name of names) {
      const value = (base.settings as unknown as Record<string, unknown>)[name]
      const changed = typeof value === 'boolean' ? !value : typeof value === 'number' ? value + 1 : `${String(value)}-other`
      const key = paginationKey({ ...base, settings: { ...base.settings, [name]: changed } })
      // pages are counted only when they turn: how a scrolled book scrolls moves no page break
      if (name === 'scrollMode' || name === 'scrolled') expect(key, name).toBe(before)
      else expect(key, name).not.toBe(before)
    }
  })

  it("doesn't take the counts of a PC that has the reader's installed font for one that hasn't", () => {
    const reader = { ...DEFAULT_READER_SETTINGS, typeStyle: 'ming' as const, customizations: { ming: { fontFamily: 'local:DFLiSong' } } }
    const key = (): string => paginationKey({ ...layout(), settings: engineSettings(reader, 'epub', undefined, 'hant', 1.5) })
    const without = key()
    // the pages it shows are the type style's own, and count as those
    expect(without).toBe(paginationKey({ ...layout(), settings: engineSettings({ ...reader, customizations: {} }, 'epub', undefined, 'hant', 1.5) }))
    const font = { family: 'DFLiSong', names: {}, hant: true, hans: false, han: true, vertical: true, bitmaps: [], ownMarks: { hant: true, hans: true }, wideApostrophe: true, avoid: [] }
    useInstalledFonts.setState({ looked: new Map([['DFLiSong', font]]) })
    try {
      expect(key()).not.toBe(without)
    } finally {
      useInstalledFonts.setState({ looked: new Map() })
    }
  })

  it('counts again in another window size, pixel ratio, version or book', () => {
    const base = layout()
    const before = paginationKey(base)
    expect(paginationKey({ ...base, width: 1101 })).not.toBe(before)
    expect(paginationKey({ ...base, height: 761 })).not.toBe(before)
    expect(paginationKey({ ...base, pixelRatio: 1 })).not.toBe(before)
    expect(paginationKey({ ...base, version: '1.9.1/4' })).not.toBe(before)
    for (const [name, value] of Object.entries(base.book)) {
      expect(paginationKey({ ...base, book: { ...base.book, [name]: typeof value === 'boolean' ? !value : 'en' } }), name).not.toBe(before)
    }
  })

  it('keeps the last few layouts, the newest first', () => {
    let list = rememberPageCounts([], { key: 'a', pages: [1] })
    for (const key of ['b', 'c', 'a', 'd', 'e']) list = rememberPageCounts(list, { key, pages: [2] })
    expect(PAGE_COUNT_LAYOUTS).toBe(4)
    expect(list.map((c) => c.key)).toEqual(['e', 'd', 'a', 'c'])
  })

  it('takes saved counts only when they fit the book', () => {
    const list = rememberedPageCounts([null, 'x', { key: 'k', pages: [3, 0, 5] }, { key: 'bad', pages: 'no' }, { key: 'half', pages: [1.5, 2, 2] }])
    expect(list.map((c) => c.key)).toEqual(['k', 'half'])
    expect(rememberedPageCounts(undefined)).toEqual([])
    expect(savedPageCounts(list, 'k', 3)).toEqual([3, 0, 5])
    expect(savedPageCounts(list, 'k', 4)).toBeNull() // another edition of the book
    expect(savedPageCounts(list, 'half', 3)).toBeNull()
    expect(savedPageCounts(list, 'other', 3)).toBeNull()
  })

  it('gives back what it measured, and says when the layout changed', () => {
    const est = new PageEstimator([2, 2, 2], 1000)
    expect(est.setLayout(1000, 'a')).toBe(true)
    expect(est.setLayout(900, 'a')).toBe(false)
    est.measure(0, 4)
    est.measure(2, 6)
    expect(est.measuredCounts()).toEqual([4, 0, 6])
    expect(est.complete).toBe(false)
    est.measure(1, 1)
    expect(est.complete).toBe(true)
  })
})

describe('progress reckoned before the end of the story is known', () => {
  it('is in proportion to what it was where the book was left', () => {
    // (the story ends at 80% of the text: half of that is 62.5% of the story)
    expect(progressReckoned(0.5, 0.4, 0.5)).toBeCloseTo(0.625)
    expect(progressReckoned(0.5, 0.4, 0.2)).toBeCloseTo(0.25)
    expect(progressReckoned(0.5, 0.4, 0.9)).toBe(1)
  })

  it('is what it was at the place itself, which can be further down its page', () => {
    expect(progressReckoned(0.4321, 0.433, 0.433)).toBe(0.4321)
    // ...and from there never less than the share of the text
    expect(progressReckoned(0.4321, 0.433, 0.8)).toBe(0.8)
  })

  it('is not told from a place near the start: a page more or less is a third of it', () => {
    expect(progressReckoned(0.0018, 0.0027, 0.8)).toBeUndefined()
    expect(progressReckoned(0.0018, 0.0027, 0.0027)).toBe(0.0018)
  })
})

describe('ReadingPace', () => {
  it("learns this sitting's time per page from page turns, ignoring jumps, skims and breaks", () => {
    const pace = new ReadingPace()
    let t = 0
    const turn = (page: number, seconds: number): void => {
      t += seconds * 1000
      pace.record(page, t)
    }
    pace.record(10, t)
    turn(12, 80) // a spread: 40 s a page
    turn(14, 70) // 35 s
    turn(16, 90) // 45 s
    expect(pace.secondsPerPage()).toBeUndefined() // too few turns yet
    turn(60, 5) // a jump
    turn(62, 1) // a skim
    turn(64, 3600) // a break
    turn(66, 80) // 40 s
    turn(68, 76) // 38 s
    expect(pace.secondsPerPage()).toBe(40)
    // nine pages left in the chapter at 40 s each
    expect(pace.minutesFor(9)).toBe(6)
    expect(pace.minutesFor(0)).toBe(1)
  })
})
