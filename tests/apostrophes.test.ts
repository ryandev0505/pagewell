import { describe, expect, it } from 'vitest'
import { apostropheFont, apostrophesIn, bookApostrophes, quotesWithCorners, shownApostrophes, shownNote, shownPieces } from '../src/renderer/src/reader/apostrophes'
import { verticalMarkup } from '../src/renderer/src/reader/chinese'
import { joinPieces } from '../src/renderer/src/reader/read-aloud/sentences'
import { fontChoice, FONT_CHOICES, fontCss, withApostrophes } from '../src/renderer/src/reader/themes'
import { workSince } from './work'

/** The text with each apostrophe that is found written as '; `endings` in a chapter that quotes with 「」. */
const marked = (text: string, endings = false): string => {
  const at = new Set(apostrophesIn(text, endings))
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
    // …left as it is where the closing mark can't be told
    expect(marked('他喊‘OK’then，It’s fine。')).toBe('他喊‘OK’then，It’s fine。')
    expect(marked('『It’s OK』他說')).toBe("『It's OK』他說")
  })

  it('are never the closing mark before a note’s number, whatever comes after', () => {
    expect(marked('歌里唱：‘It’s a small world’1。')).toBe("歌里唱：‘It's a small world’1。")
    expect(marked('他引用了‘Ain’t I a Woman’2 这篇演说。')).toBe("他引用了‘Ain't I a Woman’2 这篇演说。")
    for (const text of [
      '笛卡尔的‘cogito’1是近代哲学的起点，见 Descartes’ Meditations 第二篇。',
      '……so shall you reap’4。这是保罗的话。',
      '‘Windows’95 发布时，the users’ groups 排起长队。',
      '‘1984’2 是他的代表作。',
      '‘9·11’3 之后，Dickens’ 的小说',
      '他还记得 9·11’3。',
      // …opened in a paragraph before
      '我以为——’12他停下了。',
      '‘Let’s go’GO！'
    ]) {
      expect(marked(text), text).toBe(text)
    }
    expect(marked('‘Rock’1在’90s的台北很流行。')).toBe("‘Rock’1在'90s的台北很流行。")
    expect(marked('语法书上写着‘can’t’and‘won’t’。')).toBe("语法书上写着‘can’t’and‘won't’。")
    expect(marked('‘OK’，It’s fine。')).toBe("‘OK’，It's fine。")
    expect(marked('身高 5’10”，《12’30”》')).toBe("身高 5'10”，《12'30”》")
    // the ’ after It’s own t; only ’n’ has two of its own
    expect(marked('可是 I don’t’，他说。')).toBe("可是 I don't’，他说。")
  })

  it('at the end of a word are taken only in a chapter that quotes with 「」 alone', () => {
    // the last line of a quotation opened paragraphs before looks the same
    expect(marked('little star’ he sang, 又唱了一遍。')).toBe('little star’ he sang, 又唱了一遍。')
    expect(marked('那本 The boys’ book，Dickens’ 的小說')).toBe('那本 The boys’ book，Dickens’ 的小說')
    expect(marked('那本 The boys’ book，Dickens’ 的小說', true)).toBe("那本 The boys' book，Dickens' 的小說")
    expect(marked('『三打白骨精』和 the boys’ book', true)).toBe("『三打白骨精』和 the boys' book")
    expect(marked('『the boys’ book』', true)).toBe('『the boys’ book』')
    expect(marked('叫做 ’Big Apple’ in English', true)).toBe('叫做 ’Big Apple’ in English')
    expect(quotesWithCorners('「好，」他說：『The boys’ book』，在’90s的台北，Class of ’98。')).toBe(true)
    expect(quotesWithCorners("「It's」和「’Tis」")).toBe(true)
    for (const other of ['他说‘好’。', '……这样’，他说。', "叫做 'Big Apple’ 的城市", '`Hello’ world', '＇Big Apple’ in', "'1984’ by", 'that was all.’', '、’Big Apple’ in English']) {
      expect(quotesWithCorners(`「好」${other}`), other).toBe(false)
    }
    // no sign of either: a quotation may have been opened in the file before
    expect(quotesWithCorners('little star’ he sang')).toBe(false)
  })

  it('at the start of a word are taken only in what is always shortened so', () => {
    expect(marked('rock ’n’ roll')).toBe("rock 'n' roll")
    expect(marked('’Tis the season，「’Tis」，他念道：’Twas the night')).toBe("'Tis the season，「'Tis」，他念道：'Twas the night")
    expect(marked('在’90s的台北，’80s，Class of ’98 的同学（’78–’79）')).toBe("在'90s的台北，'80s，Class of '98 的同学（'78–'79）")
    for (const text of ['“’Hello’他说。”', '在’90 年', '‘复古’90s 风格', '叫做’Big Apple’ in English 的城市。']) expect(marked(text), text).toBe(text)
  })

  it('are found in a paragraph of any length in no time', () => {
    const long = 'It’s 他說 the boys’ book，'.repeat(20_000)
    const started = process.cpuUsage()
    expect(apostrophesIn(long, true)).toHaveLength(40_000)
    expect(shownPieces([`‘${long}`])[0]).toHaveLength(long.length + 1)
    expect(verticalMarkup(`<p>‘${long}’</p>`)).toContain('』')
    expect(workSince(started)).toBeLessThan(5000)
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
    expect(vertical('<p>the boys’ book、café’s、’90s、「好」</p>')).toBe('<p>the boys’ book、café’s、’90s、「好」</p>')
    // (what a style or a title holds tells nothing of the book's quotation marks)
    expect(verticalMarkup("<html><head><title>'a’</title><style>p { font-family: 'zw' }</style></head><body><p>「the boys’ book」和 the boys’ book</p></body></html>")).toContain('和 the boys’ book')
    expect(vertical('<p>“Don<i>’</i>t”</p><p>你好’</p>')).toBe('<p>「Don<i>’</i>t」</p><p>你好』</p>')
    // a closing mark is a bracket as before: with a note's number after it, and in a chapter that quotes with ‘’
    expect(vertical('<p>‘It’s a small world’<sup>1</sup></p>')).toBe('<p>『It’s a small world』<sup>1</sup></p>')
    expect(vertical('<p>‘It’s late,<br/>he said’，</p>')).toBe('<p>『It’s late,<br/>he said』，</p>')
    expect(vertical('<p>可是 I don’t’，</p>')).toBe('<p>可是 I don’t』，</p>')
    expect(vertical('<p>‘Twinkle,<br/>little star’ he sang</p>')).toBe('<p>『Twinkle,<br/>little star』 he sang</p>')
    // a ʼ of the book's own is no apostrophe of ours
    expect(vertical('<p>Qurʼan、It’s</p>')).toBe('<p>Qurʼan、It’s</p>')
  })

  it("are found in each paragraph of a note, which keeps the book's own text", () => {
    const note = [{ tag: 'p' as const, children: ['‘好', { tag: 'i' as const, children: ['Alice'] }, '’s'] }, { tag: 'p' as const, children: ['It’s ', { tag: 'b' as const, children: ['Bob’s'] }] }]
    const before = JSON.stringify(note)
    expect(shownNote(note)).toEqual([
      { tag: 'p', children: ['‘好', { tag: 'i', children: ['Alice'] }, '’s'] },
      { tag: 'p', children: ['Itʼs ', { tag: 'b', children: ['Bobʼs'] }] }
    ])
    expect(JSON.stringify(note)).toBe(before)
    // the same note where nothing changes, or where a ʼ of its own could not be told from ours
    for (const children of [['好'], ['It’s Hawaiʼi']]) {
      const same = [{ tag: 'p' as const, children }]
      expect(shownNote(same)).toBe(same)
    }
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
