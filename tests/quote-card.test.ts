import { describe, expect, it } from 'vitest'
import { cardFileName, cardImageName, clampText, isCardSpec, isQuoteCardSpec, isVerse, MAX_QUOTE_LENGTH, QuoteCardSpec, ReviewCardSpec } from '../src/shared/quote-card'
import { readingReview } from '../src/shared/review'
import { chineseNumber, chineseYear, colophonEntries, colophonTitle, hourOfDay, periodHeading, readingTime, typographic } from '../src/renderer/src/card/review-text'

const spec: QuoteCardSpec = {
  quote: '花果山福地，水簾洞洞天。',
  title: '西遊記',
  author: '吳承恩',
  paper: 'rice',
  dark: false,
  typeStyle: 'ming',
  vertical: true,
  size: 'portrait',
  showSource: true,
  language: 'zh-TW'
}

describe('quote cards', () => {
  it('cut a long quote at a whole character, with an ellipsis', () => {
    expect(clampText('  a   b \t c ', 10)).toBe('a b c')
    const long = '一'.repeat(MAX_QUOTE_LENGTH + 20)
    const cut = clampText(long, MAX_QUOTE_LENGTH)
    expect([...cut]).toHaveLength(MAX_QUOTE_LENGTH)
    expect(cut.endsWith('…')).toBe(true)
    // characters outside the Basic Multilingual Plane count as one
    expect(clampText('𠀀'.repeat(5), 3)).toBe('𠀀𠀀…')
  })

  it('keep the lines of a passage', () => {
    // a poem set line by line, as the page gives its text
    expect(clampText('床前明月光，\n疑是地上霜。 \r\n　舉頭望明月，\n低頭思故鄉。\n', 300)).toBe('床前明月光，\n疑是地上霜。\n舉頭望明月，\n低頭思故鄉。')
    // ...its stanzas stay apart, by one line
    expect(clampText('a\nb\n\n\n\nc\nd', 300)).toBe('a\nb\n\nc\nd')
    // paragraphs the page sets apart have a blank line after each: they follow one another
    expect(clampText('One paragraph.\n\nAnd the next.\n\n\nAnd one more.', 300)).toBe('One paragraph.\nAnd the next.\nAnd one more.')
    // the ends of lines count: the card's check over IPC counts them too
    const poem = Array(80).fill('五言詩一句').join('\n')
    expect([...clampText(poem, MAX_QUOTE_LENGTH)]).toHaveLength(MAX_QUOTE_LENGTH)
    expect(isQuoteCardSpec({ ...spec, quote: clampText(poem, MAX_QUOTE_LENGTH) })).toBe(true)
    // (cut at the end of a line, the ellipsis is on that line)
    expect(clampText('一二三\n四五', 5)).toBe('一二三…')
  })

  it('tell the lines of a poem from paragraphs', () => {
    expect(isVerse('床前明月光，\n疑是地上霜。\n舉頭望明月，\n低頭思故鄉。')).toBe(true)
    expect(isVerse('Shall I compare thee to a summer’s day?\nThou art more lovely and more temperate:\n\nRough winds do shake')).toBe(true)
    // a paragraph's end, and the one after it; one line alone
    expect(isVerse('手裡卻緊緊握著一柄斷劍。\n他忽然停住腳步，前方的雪地上，躺著一個人，那是一名女子，約莫十七八歲，臉色蒼白得像紙。')).toBe(false)
    expect(isVerse('“Which way?”\nAlice waited a little, half expecting to see it again, but it did not appear, and after a minute she walked on.')).toBe(false)
    expect(isVerse('床前明月光')).toBe(false)
  })

  it('accept only a well-formed card over IPC', () => {
    expect(isQuoteCardSpec(spec)).toBe(true)
    expect(isQuoteCardSpec({ ...spec, note: '筆記' })).toBe(true)
    expect(isQuoteCardSpec({ ...spec, quote: '  ' })).toBe(false)
    expect(isQuoteCardSpec({ ...spec, quote: '一'.repeat(MAX_QUOTE_LENGTH + 1) })).toBe(false)
    expect(isQuoteCardSpec({ ...spec, paper: 'parchment' })).toBe(false)
    expect(isQuoteCardSpec({ ...spec, typeStyle: 'book' })).toBe(false)
    expect(isQuoteCardSpec({ ...spec, size: 'poster' })).toBe(false)
    expect(isQuoteCardSpec({ ...spec, size: 'toString' })).toBe(false)
    expect(isQuoteCardSpec(null)).toBe(false)
  })

  it('accept a well-formed reading review card, and nothing outside its bounds', () => {
    const review = readingReview({ days: { '2026-11-28': 1200 }, hours: { '2026-11': Object.assign(new Array(24).fill(0), { 21: 1200 }) } }, [], { year: 2026 })
    const card: ReviewCardSpec = { kind: 'review', face: 'summary', review, paper: 'rice', dark: false, typeStyle: 'ming', size: 'story', language: 'zh-TW' }
    expect(isCardSpec(card)).toBe(true)
    expect(isCardSpec({ ...card, face: 'poster' })).toBe(false)
    expect(isCardSpec({ ...card, review: { ...review, hours: [1, 2, 3] } })).toBe(false)
    expect(isCardSpec({ ...card, review: { ...review, period: { year: 2026, month: 13 } } })).toBe(false)
    expect(isCardSpec({ ...card, review: { ...review, days: { nope: 1 } } })).toBe(false)
    expect(isCardSpec({ ...spec, kind: 'quote' })).toBe(true)
    expect(cardImageName(card)).toBe('Pagewell 2026.png')
    expect(cardImageName({ ...card, review: { ...review, period: { year: 2026, month: 3 } } })).toBe('Pagewell 2026-03.png')
  })

  it('put a reading review as the entries of a colophon, in either language', () => {
    expect(readingTime(1200, 'zh-TW')).toBe('20 分鐘')
    expect(readingTime(5400, 'zh-TW')).toBe('1.5 小時')
    expect(readingTime(3600 * 86.4, 'en')).toBe('86 hours')
    expect(readingTime(60, 'en')).toBe('1 minute')
    expect(hourOfDay(21, 'zh-TW')).toBe('晚上 9 點')
    expect(hourOfDay(0, 'zh-TW')).toBe('深夜 12 點')
    expect(hourOfDay(12, 'en')).toBe('12 pm')
    const review = readingReview({ days: { '2026-11-27': 600, '2026-11-28': 600 }, hours: { '2026-11': Object.assign(new Array(24).fill(0), { 21: 1200 }) } }, [], { year: 2026 })
    expect(colophonEntries(review, 'zh-TW')).toEqual([
      ['閱讀', '二十分鐘'],
      ['開卷', '二日'],
      ['連讀', '最長二日'],
      ['讀畢', '尚無'],
      ['常讀', '晚上九時']
    ])
    expect(colophonEntries(review, 'en')[2]).toEqual(['Longest run', '2 days'])
    expect(colophonEntries(readingReview({ days: {} }, [], { year: 2026 }), 'en')).toEqual([])
    expect(colophonTitle({ year: 2026, month: 11 })).toBe('二〇二六年十一月閱讀錄')
  })

  it('put a reading review in Simplified Chinese, in its own words', () => {
    expect(readingTime(1200, 'zh-CN')).toBe('20 分钟')
    expect(readingTime(5400, 'zh-CN')).toBe('1.5 小时')
    expect(hourOfDay(21, 'zh-CN')).toBe('晚上 9 点')
    expect(periodHeading({ year: 2026, month: 11 }, 'zh-CN')).toBe('2026 年 11 月的阅读')
    expect(periodHeading({ year: 2026 }, 'zh-TW')).toBe('2026 年的閱讀')
    const book = { id: 'b1', title: '西游记', author: '吴承恩', hasCover: false, coverVersion: 0, finished: true, finishedAt: new Date(2026, 10, 28).getTime() }
    const review = readingReview(
      {
        days: { '2026-11-27': 600, '2026-11-28': 600 },
        books: { b1: { '2026-11-28': 1200 } },
        hours: { '2026-11': Object.assign(new Array(24).fill(0), { 21: 1200 }) }
      },
      [book] as never,
      { year: 2026 }
    )
    expect(colophonEntries(review, 'zh-CN')).toEqual([
      ['阅读', '二十分钟'],
      ['开卷', '二日'],
      ['连读', '最长二日'],
      ['读毕', '一册'],
      ['常读', '晚上九时'],
      ['最久', '《西游记》']
    ])
    expect(colophonTitle({ year: 2026, month: 11 }, 'hans')).toBe('二〇二六年十一月阅读录')
    expect(chineseNumber(12000, 'hans')).toBe('一万二千')
    expect(chineseNumber(12000)).toBe('一萬二千')
  })

  it('accept a Simplified card, and the characters its passage is in', () => {
    expect(isQuoteCardSpec({ ...spec, language: 'zh-CN', script: 'hans' })).toBe(true)
    expect(isQuoteCardSpec({ ...spec, script: 'hant' })).toBe(true)
    expect(isQuoteCardSpec({ ...spec, script: 'latin' })).toBe(false)
    expect(isQuoteCardSpec({ ...spec, language: 'zh-HK' })).toBe(false)
  })

  it('set quotes and apostrophes as a typesetter does', () => {
    expect(typographic("Alice's Adventures")).toBe('Alice\u2019s Adventures')
    expect(typographic('"Begin," he said, \'twice\'')).toBe('\u201cBegin,\u201d he said, \u2018twice\u2019')
  })

  it('write numbers in Chinese numerals, as a colophon does', () => {
    expect([0, 9, 10, 11, 20, 43, 101, 109, 110, 1005, 1464].map(chineseNumber)).toEqual([
      '〇',
      '九',
      '十',
      '十一',
      '二十',
      '四十三',
      '一百零一',
      '一百零九',
      '一百一十',
      '一千零五',
      '一千四百六十四'
    ])
    expect(chineseYear(2026)).toBe('二〇二六')
  })

  it('name the saved image after the book, without characters Windows refuses', () => {
    expect(cardFileName('西遊記')).toBe('西遊記.png')
    expect(cardFileName('Alice: In "Wonderland"?')).toBe('Alice In Wonderland.png')
    expect(cardFileName('  /\\  ')).toBe('Pagewell.png')
  })
})
