import { describe, expect, it } from 'vitest'
import { estimateCharsPerPage, locationCountsBySection, PageEstimator } from '../src/renderer/src/reader/pages'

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

  it('drops measurements when the layout changes', () => {
    const est = new PageEstimator([2, 2], 1000)
    est.setLayout(1000, 'a')
    est.measure(0, 9)
    expect(est.total()).toBe(11)
    est.setLayout(500, 'b')
    expect(est.total()).toBe(8)
  })
})
