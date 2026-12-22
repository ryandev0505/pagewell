import { describe, expect, it, vi } from 'vitest'
import { placesOf } from '../src/renderer/src/lib/search-match'
import { FoundInPdf, pageTextOf, placesInPieces } from '../src/renderer/src/reader/engine/pdf-found'

// A page as pdf.js gives it: a spaced heading, and a word over the end of a line
const pieces = [
  { str: '結 論', hasEOL: true },
  { str: '' },
  { str: '這是結論的' },
  { str: '開頭，結', hasEOL: true },
  {},
  { str: '論很短', hasEOL: true },
  { str: 'The ﬁrst', hasEOL: true },
  { str: 'line' }
]

describe('places found in a PDF', () => {
  it('are where pdf.js has their letters in the pieces it draws', () => {
    const page = pageTextOf(pieces)
    expect(page.text).toBe('結 論\n這是結論的開頭，結\n論很短\nThe ﬁrst\nline')
    const drawn = pieces.map((p) => p.str ?? '').join('')
    const marked = (query: string): string[] => {
      const { starts, lengths } = placesInPieces(page, placesOf(page.text, query))
      return starts.map((at, i) => drawn.slice(at, at + lengths[i]))
    }
    // (the ends of lines are in no piece)
    expect(marked('結論')).toEqual(['結 論', '結論', '結論'])
    expect(marked('結論很短')).toEqual(['結論很短'])
    expect(marked('first line')).toEqual(['ﬁrstline'])
    expect(marked('the')).toEqual(['The'])
  })

  it('are marked when one is gone to, brought into view once, and let go', () => {
    const dispatch = vi.fn()
    const found = new FoundInPdf({ dispatch } as never)
    found.begin()
    found.add(2, { starts: [3, 9], lengths: [2, 2] })
    expect(dispatch).not.toHaveBeenCalled()
    found.show(2, 1)
    expect([found.highlightMatches, found.selected, found.pageMatches[1], found.pageMatchesLength[1]]).toEqual([true, { pageIdx: 1, matchIdx: 1 }, [3, 9], [2, 2]])
    expect(dispatch).toHaveBeenLastCalledWith('updatetextlayermatches', expect.objectContaining({ pageIndex: -1 }))
    const element = { scrollIntoView: vi.fn() } as unknown as HTMLElement
    found.scrollMatchIntoView({ element: null })
    found.scrollMatchIntoView({ element })
    found.scrollMatchIntoView({ element })
    expect(element.scrollIntoView).toHaveBeenCalledTimes(1)
    // more of the search comes in
    found.add(5, { starts: [0], lengths: [2] })
    expect(dispatch).toHaveBeenLastCalledWith('updatetextlayermatches', expect.objectContaining({ pageIndex: 4 }))
    found.clear()
    expect(found.highlightMatches).toBe(false)
    // the next search has none of the last one's
    found.begin()
    expect(found.pageMatches).toEqual([])
  })
})
