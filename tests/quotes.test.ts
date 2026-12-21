import { DOMParser } from '@xmldom/xmldom'
import { describe, expect, it } from 'vitest'
import {
  chapterText,
  fold,
  pageQuoteAt,
  PAGE_QUOTE,
  QUOTE_CONTEXT,
  quoteAt,
  sameStart,
  sameWords,
  textOffset
} from '../src/renderer/src/reader/engine/quotes'

/** A chapter's body, parsed as a chapter is. */
function body(xhtml: string): Element {
  const doc = new DOMParser().parseFromString(`<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>${xhtml}</body></html>`, 'application/xhtml+xml')
  return doc.getElementsByTagName('body')[0] as unknown as Element
}

describe('chapterText', () => {
  it('reads the text in order, without ruby glosses, scripts or styles', () => {
    const b = body('<p>One <em>two</em></p><style>p{}</style><p><ruby>漢<rt>かん</rt><rp>(</rp></ruby>字</p><script>x()</script><p>end</p>')
    expect(chapterText(b as unknown as Node).text).toBe('One two漢字end')
  })
})

describe('textOffset', () => {
  const b = body('<p>Alpha <b>beta</b></p><p><ruby>漢<rt>かん</rt></ruby>gamma</p>')
  const chapter = chapterText(b as unknown as Node)
  const [p1, p2] = Array.from(b.getElementsByTagName('p')) as unknown as Node[]

  it('places a point in a text by its offset there', () => {
    const beta = (p1.childNodes[1] as Node).firstChild!
    expect(chapter.text.slice(textOffset(chapter, beta, 2))).toBe('ta漢gamma')
  })

  it('places a point between elements, or in a gloss, at the next text', () => {
    expect(textOffset(chapter, p1, 1)).toBe('Alpha '.length)
    expect(textOffset(chapter, b as unknown as Node, 1)).toBe('Alpha beta'.length)
    const rt = (p2.firstChild as Node).childNodes[1].firstChild!
    expect(chapter.text.slice(textOffset(chapter, rt, 1))).toBe('gamma')
    expect(textOffset(chapter, b as unknown as Node, 2)).toBe(chapter.text.length)
  })
})

describe('quoteAt and pageQuoteAt', () => {
  const words = Array.from({ length: 30 }, (_, i) => `word${i}`).join(' ')
  const b = body(`<p>${words}</p><p>The   highlighted\n  wo\u00adrds here.</p><p>${words}</p>`)
  const chapter = chapterText(b as unknown as Node)
  const start = chapter.text.indexOf('The')
  const end = chapter.text.indexOf('here.') + 'here.'.length

  it('keeps the words with their spaces made one, and the text on each side', () => {
    const quote = quoteAt(chapter, start, end)
    expect(quote.exact).toBe('The highlighted words here.')
    expect(Array.from(quote.prefix)).toHaveLength(QUOTE_CONTEXT)
    expect(quote.prefix.endsWith('word29')).toBe(true)
    expect(quote.suffix.startsWith('word0 word1')).toBe(true)
    expect(Array.from(quote.suffix)).toHaveLength(QUOTE_CONTEXT)
  })

  it('has no text before the start of a chapter, nor after its end', () => {
    const all = quoteAt(chapter, 0, chapter.text.length)
    expect(all.prefix).toBe('')
    expect(all.suffix).toBe('')
  })

  it('does not cut a letter outside the BMP in two', () => {
    const c = chapterText(body(`<p>${'𠀀'.repeat(40)}X${'𠀀'.repeat(40)}</p>`) as unknown as Node)
    const at = c.text.indexOf('X')
    const quote = quoteAt(c, at, at + 1)
    expect(quote.prefix).toBe('𠀀'.repeat(QUOTE_CONTEXT))
    expect(quote.suffix).toBe('𠀀'.repeat(QUOTE_CONTEXT))
  })

  it('takes the start of a page for a bookmark', () => {
    const quote = pageQuoteAt(chapter, start)
    expect(Array.from(quote.exact).length).toBeLessThanOrEqual(PAGE_QUOTE)
    expect(quote.exact.startsWith('The highlighted words here.')).toBe(true)
    expect(quote.prefix.endsWith('word29')).toBe(true)
    expect(quote.suffix.length).toBeGreaterThan(0)
  })
})

describe('fold, sameWords and sameStart', () => {
  it('compares words, not how they are set', () => {
    expect(fold('“Don’t—go,” she said.')).toBe(fold('"Don\'t-go," she\nsaid.'))
    expect(sameWords('ＡＢＣ，１２３', 'abc,123')).toBe(true)
    expect(sameWords('「你好」——他說', '“你好”──他說')).toBe(true)
    expect(sameWords('be\u00adgin\u200bning', 'beginning')).toBe(true)
    expect(sameWords('the cat', 'the hat')).toBe(false)
  })

  it('tells a page by the start of its excerpt', () => {
    expect(sameStart('It was the best of times, it was the worst', 'It was the best of times, it was the worst of times. Next paragraph')).toBe(true)
    expect(sameStart('It was the worst of times', 'It was the best of times')).toBe(false)
    // (too little to tell)
    expect(sameStart('It', 'It')).toBe(false)
  })
})
