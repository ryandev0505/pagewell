import { describe, expect, it } from 'vitest'
import { curlyQuotes } from '../src/renderer/src/reader/chinese'
import { edgeChar, hasLatinQuote, LATIN_QUOTES_ATTR, pageLang, sameFamilies, textParagraph } from '../src/renderer/src/reader/page-marks'
import { workSince } from './work'

/* eslint-disable @typescript-eslint/no-explicit-any */
/** A text node and an element, as edgeChar reads them: an element whose whole text is read throws. */
const textNode = (value: string): any => ({ nodeType: 3, nodeValue: value, previousSibling: null, nextSibling: null })
const element = (children: any[]): any => {
  children.forEach((child, i) => {
    child.previousSibling = children[i - 1] ?? null
    child.nextSibling = children[i + 1] ?? null
  })
  return {
    nodeType: 1,
    nodeValue: null,
    firstChild: children[0] ?? null,
    lastChild: children[children.length - 1] ?? null,
    get textContent(): string {
      throw new Error('read an element’s whole text')
    }
  }
}

/** A chapter of paragraphs (text, and whether it is marked as quoting English), as textParagraph reads one. */
const chapter = (paragraphs: [string, boolean][]): Pick<Document, 'getElementsByTagNameNS'> =>
  ({
    getElementsByTagNameNS: () =>
      paragraphs.map(([textContent, quoting]) => ({ textContent, hasAttribute: (name: string) => quoting && name === LATIN_QUOTES_ATTR }))
  }) as unknown as Pick<Document, 'getElementsByTagNameNS'>

describe('page marks', () => {
  it('tell the fonts a page is set in from those a publisher names', () => {
    expect(sameFamilies(`"Folio Punctuation Serif TC", "Folio Charis", PMingLiU, serif`, `'Folio Punctuation Serif TC', 'Folio Charis', PMingLiU, serif`)).toBe(true)
    expect(sameFamilies(`"Source Han Serif TC", serif`, `'Folio Charis', serif`)).toBe(false)
  })

  it('give a chapter without a language its book’s, naming a Chinese book’s characters', () => {
    expect(pageLang({ language: 'zh', chinese: true, script: 'hant' })).toBe('zh-Hant')
    expect(pageLang({ language: undefined, chinese: true, script: 'hans' })).toBe('zh-Hans')
    expect(pageLang({ language: 'zh-TW', chinese: true, script: 'hant' })).toBe('zh-TW')
    expect(pageLang({ language: 'en', chinese: false, script: 'hant' })).toBe('en')
    expect(pageLang({ language: '', chinese: false, script: 'hant' })).toBeUndefined()
  })

  it('tell an English apostrophe or quotation mark from a Chinese one', () => {
    for (const text of ['他說：It’s a day', 'isn’t it', '‘Hello’', 'the Foundation’s', 'café’s', '‘Été’', 'the ’90s']) {
      expect(hasLatinQuote(text), text).toBe(true)
    }
    // Chinese quotation marks, a Traditional book's 『』 shown as ‘’ among them, around full-width letters too
    for (const text of ['‘老孙便是。’', '老孙便是。’却', '“那个是妖仙？”', curlyQuotes('道：『未入流』？'), '‘ＯＫ’', '‘ 1999 ’', 'Project Gutenberg-tm']) {
      expect(hasLatinQuote(text), text).toBe(false)
    }
    // a node that starts after an element (<em>It</em>’s), and a mark alone in one (Don<i>’</i>t)
    expect(hasLatinQuote('’s goals')).toBe(true)
    expect(hasLatinQuote('’', 'n', 't')).toBe(true)
    expect(hasLatinQuote('’', '是', '却')).toBe(false)
  })

  it('read only the character beside a quotation mark, however large the element there', () => {
    // Don<b>…a chapter's worth of text…n</b><i>’</i><b>t…</b>
    const many = Array.from({ length: 200_000 }, () => textNode('中文的段落'))
    const before = element([textNode('Do'), ...many, element([element([textNode('n'), textNode('')])])])
    const after = element([element([textNode(''), textNode('t worry')]), ...many.slice(0, 1000)])
    const started = process.cpuUsage()
    expect(edgeChar(before, 'last')).toBe('n')
    expect(edgeChar(after, 'first')).toBe('t')
    expect(hasLatinQuote('’', edgeChar(before, 'last'), edgeChar(after, 'first'))).toBe(true)
    expect(edgeChar(textNode('老孙'), 'last')).toBe('孙')
    // nothing found within a few steps (an element nested a thousand deep) is nothing beside it
    let deep = element([textNode('a')])
    for (let i = 0; i < 1000; i++) deep = element([deep])
    expect(edgeChar(deep, 'first')).toBe('')
    expect(edgeChar(null, 'last')).toBe('')
    expect(workSince(started)).toBeLessThan(50)
  })

  it('measure a chapter on a paragraph without English quotation marks, or on one with them where all have them', () => {
    const plain = '玉帝垂帘问曰：“那个是妖仙？”悟空却才躬身答应道'
    const quoting = '老师说：It’s a fine day，我们一起去公园散步吧'
    expect(textParagraph(chapter([[quoting, true], [plain, false]]))?.textContent).toBe(plain)
    // a bilingual reader's chapter, every paragraph with an apostrophe: still measured, so the
    // page is marked plain and its apostrophes keep their fonts
    expect(textParagraph(chapter([[quoting, true], [quoting.replace('It’s', 'Don’t'), true]]))?.textContent).toBe(quoting)
    expect(textParagraph(chapter([['It’s short', true]]))).toBeUndefined()
  })
})
