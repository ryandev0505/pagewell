import { describe, expect, it } from 'vitest'
import { apostropheFont, apostrophesIn, bookApostrophes, shownApostrophes, shownNote, shownPieces } from '../src/renderer/src/reader/apostrophes'
import { verticalMarkup } from '../src/renderer/src/reader/chinese'
import { joinPieces } from '../src/renderer/src/reader/read-aloud/sentences'
import { fontChoice, FONT_CHOICES, fontCss, withApostrophes } from '../src/renderer/src/reader/themes'

/** The text with each apostrophe that is found written as '. */
const marked = (text: string): string => {
  const at = new Set(apostrophesIn(text))
  return [...text].map((c, i) => (at.has(i) ? "'" : c)).join('')
}

describe('the apostrophes of English words in Chinese text', () => {
  it('are those between Latin letters or digits', () => {
    expect(marked('他說：「It’s a long way……」')).toBe("他說：「It's a long way……」")
    expect(marked('《Alice’s Adventures》和 O’Brien、café’s、Xi’an、1990’s')).toBe("《Alice's Adventures》和 O'Brien、café's、Xi'an、1990's")
    // the e of cafe with its accent as a character of its own
    expect(marked('café’s')).toBe("café's")
    // full-width letters are Chinese text's
    expect(marked('ＯＫ’ｓ')).toBe('ＯＫ’ｓ')
  })

  it('are never a Chinese quotation mark', () => {
    for (const text of [
      '“第 27 页，‘三打白骨精’那一回。”',
      '他说‘好’。',
      '‘你好’Hello',
      '他喊‘OK’then 走了',
      '‘iPhone’和‘iPad’',
      '他说‘Hello’，又说‘Goodbye World’。',
      // a quotation opened in the paragraph before
      '……就是 Alice’，他说。',
      '他读完了 The Boys’。',
      '你好’Hello'
    ]) {
      expect(marked(text), text).toBe(text)
    }
    // …in the same paragraph as an apostrophe
    expect(marked('“‘三打白骨精’那一回。”又说：“那本 Alice’s Adventures”')).toBe("“‘三打白骨精’那一回。”又说：“那本 Alice's Adventures”")
    expect(marked('‘It’s late’，他说。')).toBe("‘It's late’，他说。")
    expect(marked('他喊‘OK’then，It’s fine。')).toBe("他喊‘OK’then，It's fine。")
    expect(marked('『It’s OK』他說')).toBe("『It's OK』他說")
  })

  it('at the end or the start of a word are taken only among English, with no ‘ before them', () => {
    expect(marked('那本 The boys’ book 很好')).toBe("那本 The boys' book 很好")
    expect(marked('rock ’n’ roll')).toBe("rock 'n' roll")
    expect(marked('’Tis the season，「’Tis」')).toBe("'Tis the season，「'Tis」")
    expect(marked('在’90s的台北，’80s')).toBe("在'90s的台北，'80s")
    // it could be a quotation mark: left as it is
    expect(marked('‘the boys’ book’')).toBe('‘the boys’ book’')
    expect(marked('‘好’ the boys’ book')).toBe('‘好’ the boys’ book')
    expect(marked('the boys’ 的書')).toBe('the boys’ 的書')
    expect(marked('在’90 年')).toBe('在’90 年')
  })

  it('are shown as ʼ, a character for a character, and read as ’ again', () => {
    const text = '“‘好’，It’s Alice’s。”'
    expect(shownApostrophes(text)).toBe('“‘好’，Itʼs Aliceʼs。”')
    expect(shownApostrophes(text)).toHaveLength(text.length)
    expect(bookApostrophes(shownApostrophes(text))).toBe(text)
    // found in the whole paragraph, whatever element each part is in (Don<i>’</i>t)
    expect(shownPieces(['Don', '’', 't ‘', 'OK', '’'])).toEqual(['Don', 'ʼ', 't ‘', 'OK', '’'])
    expect(shownPieces(['沒有'])).toEqual(['沒有'])
  })

  it('stay apostrophes in vertical lines, where quotation marks turn into brackets', () => {
    const vertical = (body: string): string => /<body>(.*)<\/body>/.exec(verticalMarkup(`<html><head></head><body>${body}</body></html>`))![1]
    expect(vertical('<p>the boys’ book、café’s、’90s、‘好’</p>')).toBe('<p>the boys’ book、café’s、’90s、『好』</p>')
    expect(vertical('<p>“Don<i>’</i>t”</p><p>你好’</p>')).toBe('<p>「Don<i>’</i>t」</p><p>你好』</p>')
    // the mark before is in another paragraph
    expect(vertical('<p>‘好</p><p>the boys’ book</p>')).toBe('<p>『好</p><p>the boys’ book</p>')
  })

  it("are found in each paragraph of a note, which keeps the book's own text", () => {
    const note = [{ tag: 'p' as const, children: ['‘好', { tag: 'i' as const, children: ['Alice'] }, '’s'] }, { tag: 'p' as const, children: ['the boys’ book'] }]
    const before = JSON.stringify(note)
    expect(shownNote(note)).toEqual([
      { tag: 'p', children: ['‘好', { tag: 'i', children: ['Alice'] }, '’s'] },
      { tag: 'p', children: ['the boysʼ book'] }
    ])
    expect(shownNote([{ tag: 'p', children: ['It’s ', { tag: 'b', children: ['Bob’s'] }] }])).toEqual([{ tag: 'p', children: ['Itʼs ', { tag: 'b', children: ['Bobʼs'] }] }])
    expect(JSON.stringify(note)).toBe(before)
  })

  it("are read aloud as the book's", () => {
    expect(joinPieces(['Itʼs ', 'Aliceʼs']).text).toBe('It’s Alice’s')
  })

  it('have a face of their own, before the fonts of the text and importing nothing where there are none', () => {
    expect(apostropheFont(fontCss('notoserif'))).toBe(`'Folio Apostrophe Serif', ${fontCss('notoserif')}`)
    expect(apostropheFont(fontCss('notosans', 'hans'))).toBe(`'Folio Apostrophe Sans', ${fontCss('notosans', 'hans')}`)
    expect(withApostrophes('p {}', '沒有')).toBe('p {}')
    expect(withApostrophes('p {}', 'It’s')).toContain('folio-fonts-apostrophe-serif.css')
    // every Chinese font of ours but 粉圓, whose ’ is a Latin one
    expect(FONT_CHOICES.filter((f) => f.wideApostrophe).map((f) => f.key)).toEqual(['jhenghei', 'notoserif', 'mingliu', 'kai', 'notosans'])
    expect(fontChoice('huninn').wideApostrophe).toBeUndefined()
  })
})
