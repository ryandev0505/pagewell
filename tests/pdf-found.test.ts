import { describe, expect, it, vi } from 'vitest'
import { placesOf } from '../src/renderer/src/lib/search-match'
import { FoundInPdf, inOneLine, pageTextOf, placesInPage, placesInPieces } from '../src/renderer/src/reader/engine/pdf-found'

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

describe('text over several lines of a PDF', () => {
  it('is read in one, Chinese without a space where a line ends', () => {
    expect(inOneLine('這是本研究的重要線\n索，也是“結\n論”。\n「好」\n他說')).toBe('這是本研究的重要線索，也是“結論”。「好」他說')
    expect(inOneLine('使用 Python\n與 R 語言')).toBe('使用 Python 與 R 語言')
    expect(inOneLine('제1장\n서론')).toBe('제1장 서론')
    expect(inOneLine('he said “yes”\n“No,” she said')).toBe('he said “yes” “No,” she said')
    // (a space that is in a line stays)
    expect(inOneLine('結 論')).toBe('結 論')
  })

  it('has its parted words whole, and the hyphens that are theirs', () => {
    expect(inOneLine('a new meth-\nod for inter-\r\nnational use')).toBe('a new method for international use')
    expect(inOneLine('the state-of-\nthe-art')).toBe('the state-of-the-art')
    expect(inOneLine('pages 10-\n12, and COVID-\n19')).toBe('pages 10-12, and COVID-19')
    expect(inOneLine('a dash -\nhere')).toBe('a dash - here')
    expect(inOneLine('two-\nand three-day trips, Haupt-\nund Nebensatz')).toBe('two- and three-day trips, Haupt- und Nebensatz')
    expect(inOneLine('the bro-\nther, an under-\ntone')).toBe('the brother, an undertone')
  })

  it('is searched for parted words, whichever way they are parted, and marked where they are', () => {
    const text = 'A new meth-\nod, the method, a state-of-\nthe-art meth-\nod of a well-\nknown kind'
    const found = (query: string): [string, string][] => placesInPage(text, query).map(({ place: [start, end], shown }) => [text.slice(start, end), shown.excerpt.slice(shown.matchIndex, shown.matchIndex + shown.matchLength)])
    expect(found('method')).toEqual([['meth-\nod', 'method'], ['method', 'method'], ['meth-\nod', 'method']])
    expect(found('state-of-the-art')).toEqual([['state-of-\nthe-art', 'state-of-the-art']])
    expect(found('well-known')).toEqual([['well-\nknown', 'well-known']])
    expect(found('new method, the')).toEqual([['new meth-\nod, the', 'new method, the']])
    // (as it stands on the page, too, and once)
    expect(found('kind')).toHaveLength(1)
    expect(found('線索')).toEqual([])
  })
})
