import { DOMParser } from '@xmldom/xmldom'
import { describe, expect, it } from 'vitest'
import {
  chapterText,
  findQuote,
  fold,
  foldWithPlaces,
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

describe('foldWithPlaces', () => {
  it('folds as fold() does, and knows where each letter came from', () => {
    const text = 'A “Quote”— ＡＢ…\u00adend'
    const folded = foldWithPlaces(text)
    expect(folded.text).toBe(fold(text))
    const at = folded.text.indexOf('ab')
    expect(text.slice(folded.from[at], folded.to[at + 1])).toBe('ＡＢ')
    // (one letter folded into three: the ellipsis)
    const dots = folded.text.indexOf('...')
    expect(text.slice(folded.from[dots], folded.to[dots + 2])).toBe('…')
  })
})

describe('findQuote', () => {
  // sentences unlike one another, as a book's are (a seeded choice of words)
  const WORDS = 'harbor lantern violet quietly marched beneath copper river after seven winters the old keeper spoke of salt and thunder while gulls circled over grey stones near a broken mast'.split(' ')
  const sentence = (n: number): string => {
    let s = n * 7919 + 13
    const next = (): number => ((s = (s * 1103515245 + 12345) & 0x7fffffff) % WORDS.length)
    const words = Array.from({ length: 9 + (n % 5) }, next).map((i) => WORDS[i])
    return `${words.join(' ')} ${n}. `.replace(/^./, (c) => c.toUpperCase())
  }
  const chapter = (from: number, to: number, extra: Record<number, string> = {}): string =>
    Array.from({ length: to - from }, (_, i) => extra[from + i] ?? sentence(from + i)).join('')
  const quoteOf = (text: string, exact: string): { exact: string; prefix: string; suffix: string } => {
    const at = text.indexOf(exact)
    return { exact, prefix: text.slice(Math.max(0, at - 32), at), suffix: text.slice(at + exact.length, at + exact.length + 32) }
  }
  const old = chapter(0, 40)
  const words = sentence(17).trim()

  it('finds words moved by text put in before them', () => {
    const quote = quoteOf(old, words)
    const now = chapter(0, 5) + 'A new paragraph, put in by the new edition. '.repeat(3) + chapter(5, 40)
    const found = findQuote(quote, [foldWithPlaces(now)], [undefined], { fuzzy: true })
    expect(found && now.slice(found.start, found.end)).toBe(words)
    expect(found?.fuzzy).toBe(false)
  })

  it('finds words with a letter or two changed, where the text around them agrees', () => {
    const quote = quoteOf(old, words)
    const changed = words.replace(/[a-z]{5,}/, (w) => w.slice(0, -1))
    const now = chapter(0, 40, { 17: `${changed} ` })
    const found = findQuote(quote, [foldWithPlaces(now)], [undefined], { fuzzy: true })
    expect(found && now.slice(found.start, found.end).trim()).toBe(changed)
    expect(found?.fuzzy).toBe(true)
  })

  it('does not find words that are gone, even where words like them are', () => {
    const quote = quoteOf(old, words)
    const now = chapter(0, 40, { 17: 'Something else entirely is said here, about the land. ' })
    expect(findQuote(quote, [foldWithPlaces(now)], [undefined], { fuzzy: true })).toBeNull()
  })

  it('does not take words like them in another place for words that are gone', () => {
    // the passage itself is gone; the same words stand elsewhere, among other text
    const quote = quoteOf(old, words)
    const now = chapter(0, 40, { 17: 'Something else entirely is said here, about the land. ', 33: `${words} ` })
    expect(findQuote(quote, [foldWithPlaces(now)], [undefined], { fuzzy: true })).toBeNull()
  })

  it('tells the same words apart by the text around them, or by where they were', () => {
    const refrain = 'And the wind blew, and the wind blew. '
    const text = chapter(0, 10) + refrain + chapter(10, 20) + refrain + chapter(20, 30)
    const second = text.lastIndexOf(refrain)
    const quote = { exact: refrain.trim(), prefix: text.slice(second - 32, second), suffix: text.slice(second + refrain.length - 1, second + refrain.length + 31) }
    const folded = foldWithPlaces(text)
    expect(findQuote(quote, [folded], [undefined], { fuzzy: true })?.start).toBe(second)
    // the same words in the same words: told by where they were, if clearly nearer one of them
    const bare = { exact: refrain.trim(), prefix: '', suffix: '' }
    expect(findQuote(bare, [folded], [second + 5], { fuzzy: true })?.start).toBe(second)
    expect(findQuote(bare, [folded], [undefined], { fuzzy: true })).toBeNull()
  })

  it('finds a quote without the text around it only if it is there once (strict)', () => {
    const text = chapter(0, 30)
    expect(findQuote({ exact: words, prefix: '', suffix: '' }, [foldWithPlaces(text)], [undefined], { fuzzy: false, strict: true })).not.toBeNull()
    const twice = chapter(0, 10) + 'Twice over, these words. ' + chapter(10, 20) + 'Twice over, these words. '
    expect(findQuote({ exact: 'Twice over, these words.', prefix: '', suffix: '' }, [foldWithPlaces(twice)], [undefined], { fuzzy: false, strict: true })).toBeNull()
  })

  it('finds a word or two of Chinese only where the text around them agrees', () => {
    const text = '話說天下大勢，分久必合，合久必分。周末七國分爭，并入於秦。及秦滅之後，楚、漢分爭，又并入於漢。'
    const at = text.indexOf('七國')
    const quote = { exact: '七國', prefix: text.slice(at - 10, at), suffix: text.slice(at + 2, at + 12) }
    const now = '前言。' + text
    const found = findQuote(quote, [foldWithPlaces(now)], [undefined], { fuzzy: true })
    expect(found && now.slice(found.start, found.end)).toBe('七國')
    const elsewhere = '他說七國的事，與此無關。' + text.replace('七國', '六國')
    expect(findQuote(quote, [foldWithPlaces(elsewhere)], [undefined], { fuzzy: true })).toBeNull()
  })

  it('looks through a long book quickly', () => {
    const book = Array.from({ length: 60 }, (_, c) => chapter(c * 100, c * 100 + 100))
    const folded = book.map(foldWithPlaces)
    const t0 = performance.now()
    let found = 0
    for (let i = 0; i < 200; i++) {
      const c = (i * 7) % 60
      const exact = sentence(c * 100 + (i % 100)).trim()
      if (findQuote(quoteOf(book[c], exact), folded.slice(Math.max(0, c - 2), c + 3), [], { fuzzy: true })) found++
    }
    expect(found).toBe(200)
    expect(performance.now() - t0).toBeLessThan(5000)
  })
})
