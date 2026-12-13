import { describe, expect, it } from 'vitest'
import type { BookRecord } from '../src/shared/types'
import { keepUnchanged } from '../src/renderer/src/library/library-store'

const book = (id: string, progress = 0): BookRecord =>
  ({ id, title: `Book ${id}`, author: 'A', format: 'epub', fileName: `${id}.epub`, progress, addedAt: 1 }) as BookRecord

describe('the library sent again to the library window', () => {
  it('keeps the books that did not change, and the list itself when none did', () => {
    const before = [book('a'), book('b'), book('c')]
    const same = keepUnchanged(before, structuredClone(before))
    expect(same).toBe(before)

    const after = keepUnchanged(before, [book('a'), book('b', 0.5), book('c')])
    expect(after).not.toBe(before)
    expect(after[0]).toBe(before[0])
    expect(after[1]).not.toBe(before[1])
    expect(after[1].progress).toBe(0.5)
    expect(after[2]).toBe(before[2])
  })

  it('follows books added, removed and reordered', () => {
    const before = [book('a'), book('b')]
    const added = keepUnchanged(before, [book('a'), book('b'), book('c')])
    expect(added.map((b) => b.id)).toEqual(['a', 'b', 'c'])
    expect(added[0]).toBe(before[0])
    const removed = keepUnchanged(before, [book('b')])
    expect(removed).toEqual([before[1]])
    expect(removed[0]).toBe(before[1])
    const reordered = keepUnchanged(before, [book('b'), book('a')])
    expect(reordered).not.toBe(before)
    expect(reordered).toEqual([before[1], before[0]])
  })
})
