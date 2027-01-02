import { describe, expect, it } from 'vitest'
import { mergeBookData, notesSince } from '../src/main/book-data-merge'
import type { Annotation, BookData, Bookmark } from '../src/shared/types'
import { workSince } from './work'

const mark = (id: string, more: Partial<Annotation> = {}): Annotation => ({ id, color: 'yellow', cfi: `epubcfi(/6/4!/4/${id})`, text: `words of ${id}`, createdAt: 1, updatedAt: 1, ...more })
const data = (annotations: Annotation[], bookmarks: Bookmark[] = []): BookData => ({ annotations, bookmarks })
const notes = (mine: Annotation[], theirs: Annotation[], sameFile = true): Annotation[] => {
  const merged = mergeBookData(data(mine), data(theirs), true, sameFile)
  // merged with the same again, whichever file is the newer, nothing changes
  for (const newer of [true, false]) expect(mergeBookData(merged, data(theirs), newer, sameFile)).toEqual(merged)
  return merged.annotations
}

describe('one highlight in both libraries', () => {
  it('has the colour it was given last, whichever side that is', () => {
    expect(notes([mark('1', { color: 'blue', updatedAt: 2 })], [mark('1', { color: 'pink', updatedAt: 3 })])).toEqual([mark('1', { color: 'pink', updatedAt: 3 })])
    expect(notes([mark('1', { color: 'blue', updatedAt: 3 })], [mark('1', { color: 'pink', updatedAt: 2 })])).toEqual([mark('1', { color: 'blue', updatedAt: 3 })])
  })

  it('has the note written last, whole, or the only one there is', () => {
    expect(notes([mark('1', { note: 'mine', updatedAt: 2 })], [mark('1', { note: 'theirs', updatedAt: 3 })])[0].note).toBe('theirs')
    expect(notes([mark('1', { note: 'mine', updatedAt: 3 })], [mark('1', { note: 'theirs', updatedAt: 2 })])[0].note).toBe('mine')
    // (a note taken out can't be told from a new colour)
    expect(notes([mark('1', { note: 'mine', updatedAt: 2 })], [mark('1', { color: 'blue', updatedAt: 3 })])[0]).toMatchObject({ note: 'mine', color: 'blue' })
    expect(notes([mark('1')], [mark('1', { note: 'theirs' })])[0].note).toBe('theirs')
    expect(notes([mark('1', { note: 'same' })], [mark('1', { note: 'same', updatedAt: 3 })])[0].note).toBe('same')
  })

  it('keeps both notes where the colour differs too: a new colour alone makes an old note no newer', () => {
    const [mine, theirs] = [mark('1', { note: 'old, and much more', updatedAt: 2 }), mark('1', { note: 'old', color: 'blue', updatedAt: 3 })]
    expect(notes([mine], [theirs])[0]).toMatchObject({ color: 'blue', note: 'old\n\nold, and much more' })
  })

  it('two made apart at one place have both notes, the later first', () => {
    const [mine, theirs] = [mark('a', { cfi: 'one place', note: 'no', updatedAt: 2 }), mark('b', { cfi: 'one place', note: 'I know', updatedAt: 3 })]
    const [both] = notes([mine], [theirs])
    expect(both).toMatchObject({ id: 'a', note: 'I know\n\nno' })
    // and still do where one of the two, as it was, is merged with it the other way round
    for (const one of [{ ...mine }, { ...theirs, id: 'a' }]) expect(mergeBookData(data([one]), data([both]), true, true).annotations).toEqual([both])
  })

  it('is one still where its place was found anew in one library: the later copy, whole', () => {
    const moved = { ...mark('1', { cfi: 'found anew', updatedAt: 1 }), anchoredIn: 'file' } as Annotation
    expect(notes([mark('1')], [moved])).toEqual([mark('1')])
    expect(notes([moved], [mark('1', { color: 'blue', updatedAt: 2 })])).toEqual([mark('1', { color: 'blue', updatedAt: 2 })])
  })

  it('keeps where its words were found, when it was changed later on a PC that knew no quote', () => {
    const quote = { exact: 'words of 1', prefix: 'the ', suffix: ' here' }
    const found = mark('1', { quote, cfi: 'found anew', anchoredIn: 'two/4', earlierCfi: mark('1').cfi, chapter: 'II', progress: 0.5 })
    const later = mark('1', { color: 'green', chapter: 'I', progress: 0.1, updatedAt: 5 })
    const both = { ...found, color: 'green', updatedAt: 5 }
    expect(notes([found], [later])).toEqual([both])
    expect(notes([later], [found])).toEqual([both])
    // (called lost by an older version of ours, before it was found)
    expect(notes([found], [{ ...later, lostIn: 'two/4' }])).toEqual([both])
    // lost there, it is lost still
    expect(notes([mark('1', { quote, anchoredIn: 'one/4', lostIn: 'two/4' })], [later])[0]).toMatchObject({ color: 'green', quote, anchoredIn: 'one/4', lostIn: 'two/4' })
    // where the later one has its quote, or is on other words, it is taken whole
    const own = { ...later, quote, cfi: 'and again', anchoredIn: 'three/4' }
    expect(notes([found], [own])).toEqual([own])
    expect(notes([{ ...found, cfi: later.cfi }], [{ ...later, text: 'other words' }])).toEqual([{ ...later, text: 'other words' }])
  })

  it('one lost in this file, and another at the CFI it had in the file before, are two', () => {
    const lost = mark('lost', { cfi: 'one place', note: 'mine', anchoredIn: 'one/4', lostIn: 'two/4' })
    const added = mark('new', { cfi: 'one place', color: 'blue', anchoredIn: 'two/4', updatedAt: 9 })
    expect(notes([lost], [added])).toEqual([lost, added])
    expect(notes([added], [lost])).toEqual([added, lost])
    // (one made before quotes were kept says only that it is lost)
    const { anchoredIn: _anchored, ...old } = lost
    expect(notes([old], [added])).toEqual([old, added])
    // nor are they one before it was looked for there
    const { lostIn: _lost, ...waiting } = lost
    expect(notes([waiting], [added])).toEqual([waiting, added])
    // the same words are the same highlight
    expect(notes([lost], [{ ...added, text: lost.text }])).toHaveLength(1)
  })

  it('one id for other words at another place is two highlights', () => {
    const other = mark('1', { cfi: 'elsewhere', text: 'other words' })
    expect(notes([mark('1')], [other])).toEqual([mark('1'), { ...other, id: '1-2' }])
    expect(notes([mark('1'), mark('1-2')], [other]).map((n) => n.id)).toEqual(['1', '1-2', '1-3'])
  })

  it('the same words highlighted in each, under two ids, are one', () => {
    expect(notes([mark('a', { cfi: 'one place', note: 'mine' })], [mark('b', { cfi: 'one place', color: 'blue', updatedAt: 5 })])).toEqual([mark('a', { cfi: 'one place', text: 'words of b', color: 'blue', updatedAt: 5, note: 'mine' })])
  })

  it('another highlight at the place one was moved from stays a highlight of its own', () => {
    const [moved, other] = [mark('1', { cfi: 'found anew', updatedAt: 2 }), mark('2', { cfi: mark('1').cfi })]
    expect(notes([mark('1')], [moved, other])).toEqual([moved, other])
  })

  it('one place in two editions of a book is two highlights, unless the words are the same', () => {
    const [here, there] = [mark('a', { cfi: 'one place' }), mark('b', { cfi: 'one place' })]
    expect(notes([here], [there], false)).toEqual([here, there])
    expect(notes([here], [{ ...there, text: here.text }], false)).toHaveLength(1)
  })

  it('the same words of a PDF are one at another zoom, and two where they come twice on a page', () => {
    const pdf = (id: string, left: number, page = 3): Annotation => ({ ...mark(id), cfi: undefined, page, text: 'the word', rects: [[left, 0.5, 0.1, 0.02]] })
    expect(notes([pdf('a', 0.2)], [pdf('b', 0.2008)]).map((n) => n.id)).toEqual(['a'])
    expect(notes([pdf('a', 0.2)], [pdf('b', 0.4), pdf('c', 0.2, 4)]).map((n) => n.id)).toEqual(['a', 'b', 'c'])
    expect(notes([pdf('a', 0.2)], [pdf('a', 0.2, 4)]).map((n) => n.id)).toEqual(['a', 'a-2'])
  })

  it('rectangles of a wrong shape stop nothing, and no highlight is lost to them', () => {
    const odd = [undefined, null, 'x', 7, {}, [], [1], [null], ['ab'], [[1, 'x', null]], [[0.2, 0.5, 0.1, 0.02]]]
    const pdf = (id: string, rects: unknown): Annotation => ({ ...mark(id), cfi: undefined, page: 3, text: 'the word', rects }) as Annotation
    for (const a of odd) for (const b of odd) expect(notes([pdf('a', a)], [pdf('b', b)]).length).toBe(JSON.stringify(a ?? []) === JSON.stringify(b ?? []) ? 1 : 2)
  })
})

it('bookmarks of both are kept, one of each place', () => {
  const at = (id: string, more: Partial<Bookmark>): Bookmark => ({ id, createdAt: 1, ...more })
  const merged = mergeBookData(data([], [at('a', { cfi: 'x' }), at('b', { page: 1 })]), data([], [at('c', { cfi: 'x' }), at('d', { page: 1 }), at('e', { page: 2 })]), true, true)
  expect(merged.bookmarks.map((b) => b.id)).toEqual(['a', 'b', 'e'])
})

it('two bookmarks with one id, or with none, at different places stay two', () => {
  const both = (id: unknown): Bookmark[] => {
    const [mine, theirs] = ['x', 'y'].map((cfi) => data([], [{ ...(id ? { id } : {}), cfi, createdAt: 1 } as Bookmark]))
    const merged = mergeBookData(mine, theirs, true, true)
    expect(mergeBookData(merged, theirs, true, true)).toEqual(merged)
    return merged.bookmarks
  }
  expect(both('a').map((b) => [b.id, b.cfi])).toEqual([['a', 'x'], ['a-2', 'y']])
  expect(both(undefined)).toEqual([{ cfi: 'x', createdAt: 1 }, { cfi: 'y', createdAt: 1 }])
})

it('a bookmark whose place was found anew is one, by its words', () => {
  const at = (cfi: string): BookData => data([], [{ id: 'a', cfi, excerpt: 'the words there', createdAt: 1 }])
  expect(mergeBookData(at('x'), at('found anew'), true, true).bookmarks).toHaveLength(1)
})

it('thousands of highlights on each side are merged at once', () => {
  const list = (from: number): Annotation[] => Array.from({ length: 10_000 }, (_, i) => mark(String(from + i)))
  const started = process.cpuUsage()
  expect(mergeBookData(data(list(0)), data(list(5000)), true, true).annotations).toHaveLength(15_000)
  // (a second is far more than it takes: comparing each with each would take many)
  expect(workSince(started)).toBeLessThan(1000)
})

describe('highlights both PCs began with', () => {
  const first = mark('1', { note: 'first' })
  const since = (here: Annotation[], there: Annotation[], gone: string[] = []): Annotation[] => notesSince([first], here, there, (n) => gone.includes(n.id))
  const found = { ...first, cfi: 'epubcfi(/6/4!/4/99)', earlierCfi: first.cfi, anchoredIn: 'the file', quote: { exact: 'words of 1', prefix: '', suffix: '' } }
  const edits: Partial<Annotation>[] = [{ color: 'blue' }, { note: 'second' }, { note: 'first, and more' }, { note: undefined }]

  it('are as the one PC that changed them has them, a note taken out too, whether the other found their words or not', () => {
    for (const edit of edits) {
      const changed = { ...first, ...edit, updatedAt: 5 }
      for (const other of [first, found]) {
        for (const list of [since([changed], [other]), since([other], [changed])]) {
          expect(list).toHaveLength(1)
          expect([list[0].color, list[0].note, list[0].cfi]).toEqual([changed.color, changed.note, other.cfi])
        }
      }
    }
  })

  it('changed on both, have the later colour and both notes', () => {
    const [blue, noted] = [{ ...first, color: 'blue' as const, updatedAt: 5 }, { ...first, note: 'second', updatedAt: 6 }]
    for (const [list] of [since([blue], [noted]), since([noted], [blue])]) expect(list.note).toContain('second')
  })

  it('deleted on one PC are gone, unless the other changed them; one put back is there', () => {
    expect(since([], [first])).toEqual([])
    expect(since([], [{ ...first, note: 'second', updatedAt: 5 }])).toEqual([])
    expect(since([first], [], ['1'])).toEqual([])
    expect(since([found], [], ['1'])).toEqual([])
    expect(since([{ ...first, note: 'second', updatedAt: 5 }], [], ['1'])).toHaveLength(1)
    expect(since([first], [first], ['1'])).toEqual([first])
    // (not known to be deleted there: that PC may not have seen it yet)
    expect(since([first], [])).toEqual([first])
  })

  it('made on either are there, and words found on one', () => {
    expect(since([first, mark('2')], [first, mark('3')]).map((n) => n.id)).toEqual(['1', '2', '3'])
    for (const list of [since([first], [found]), since([found], [first])]) expect(list).toEqual([found])
  })
})
