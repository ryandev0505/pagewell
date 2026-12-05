import { describe, expect, it } from 'vitest'
import { stripSoftHyphens } from '../src/renderer/src/reader/engine/hyphenation'
import {
  cornerQuotes,
  curlyQuotes,
  tidyCjkSpaces,
  verticalMarkup,
  equalLengthTerms,
  isChineseText,
  lengthKeeping,
  loadSimplified,
  loadSimplifiedDisplay,
  loadTraditional,
  looksSimplified,
  looksTraditional,
  offeredConversion,
  shownScript
} from '../src/renderer/src/reader/chinese'

// The opening of Journey to the West (public domain), as printed in Traditional.
const TRADITIONAL =
  '蓋聞天地之數，有十二萬九千六百歲為一元。將一元分為十二會，乃子、丑、寅、卯、辰、巳、午、未、申、酉、戌、亥之十二支也。' +
  '每會該一萬八百歲。且就一日而論：子時得陽氣，而丑則雞鳴；寅不通光，而卯則日出；辰時食後，而巳則挨排；日午天中，而未則西蹉。' +
  '感盤古開闢，三皇治世，五帝定倫，世界之間，遂分為四大部洲：曰東勝神洲，曰西牛賀洲，曰南贍部洲，曰北俱蘆洲。'

describe('Simplified books shown in Traditional', () => {
  it('converts characters without changing the length of the text', async () => {
    const toSimplified = await loadSimplified()
    const toTraditional = await loadTraditional(false)
    const simplified = toSimplified(TRADITIONAL)
    expect(simplified).toContain('东胜神洲')
    const back = toTraditional(simplified)
    expect(back).toHaveLength(simplified.length)
    expect(back).toContain('東勝神洲')
  })

  it('tells a Simplified book from a Traditional one', async () => {
    const toSimplified = await loadSimplified()
    const toTraditional = await loadTraditional(false)
    expect(looksSimplified(TRADITIONAL, toTraditional)).toBe(false)
    expect(looksSimplified(toSimplified(TRADITIONAL), toTraditional)).toBe(true)
    // too little Chinese to judge
    expect(looksSimplified('Chapter 1 东', toTraditional)).toBe(false)
  })

  it('uses Taiwan terms only where they keep the length', async () => {
    expect(equalLengthTerms('U盤 隨身碟|軟件 軟體|信息 資訊|一樣 一樣')).toEqual([
      ['軟件', '軟體'],
      ['信息', '資訊']
    ])
    const plain = await loadTraditional(false)
    const taiwan = await loadTraditional(true)
    expect(plain('软件和信息')).toBe('軟件和信息')
    expect(taiwan('软件和信息')).toBe('軟體和資訊')
    // 隨身碟 would be longer than U盘: the characters convert, the term stays
    expect(taiwan('U盘')).toBe('U盤')
  })

  it('leaves text alone where a converter would change its length', () => {
    const grow = lengthKeeping((t) => t.replace('盘', '隨身碟'))
    expect(grow('U盘')).toBe('U盘')
    expect(lengthKeeping((t) => t.toUpperCase())('abc')).toBe('ABC')
  })

  it('tells Chinese from Japanese and from text with only a few Han characters', () => {
    expect(isChineseText(TRADITIONAL)).toBe(true)
    expect(isChineseText('吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。何でも薄暗いじめじめした所でニャーニャー泣いていた事だけは記憶している。')).toBe(false)
    expect(isChineseText('Chapter 1 東勝神洲')).toBe(false)
  })

  it('sets curly quotes as corner brackets for vertical text, one for one', () => {
    const text = '他說：“好，‘就這樣’。”'
    expect(cornerQuotes(text)).toBe('他說：「好，『就這樣』。」')
    expect(cornerQuotes(text)).toHaveLength(text.length)
    // an apostrophe inside a Latin word stays
    expect(cornerQuotes('Alice’s 書')).toBe('Alice’s 書')
  })

  it('sets a chapter’s markup in vertical lines, changing only its text', () => {
    const xhtml = '<html><head><title>“一”</title></head><body><p class="“x”">他說：“好。”</p></body></html>'
    const out = verticalMarkup(xhtml)
    expect(out).toContain('writing-mode: vertical-rl')
    expect(out).toContain('<p class="“x”">他說：「好。」</p>')
    expect(out.indexOf('<style>')).toBeLessThan(out.indexOf('</head>'))
    expect(verticalMarkup('<html><body><p>“a”</p></body></html>')).toMatch(/<style>.*<\/style><body><p>「a」<\/p>/)
  })

  it('closes the gaps that stray spaces and line breaks leave between Chinese characters', () => {
    const wrapped = '且就\n一日而論：明明 朗朗，怎麼  樣'
    const tidy = tidyCjkSpaces(wrapped)
    expect(tidy).toBe('且就\u200b一日而論：明明\u200b朗朗，怎麼\u200b\u200b樣')
    expect(tidy).toHaveLength(wrapped.length)
    // spaces next to Latin text, and ideographic spaces (indents), stay
    expect(tidyCjkSpaces('第 1 回　花果山 Mountain')).toBe('第 1 回　花果山 Mountain')
  })

  it('keeps a line from starting with a closing mark, or ending with an opening one, where a gap was', () => {
    const JOINER = String.fromCharCode(0x2060)
    const SPACE = String.fromCharCode(0x200b)
    // a zero-width space lets the line break: a line began with this comma
    expect(tidyCjkSpaces('我們這海藏中\n，那一塊')).toBe(`我們這海藏中${JOINER}，那一塊`)
    expect(tidyCjkSpaces('悟空道\n」又')).toBe(`悟空道${JOINER}」又`)
    expect(tidyCjkSpaces('叫道：「\n小的們')).toBe(`叫道：「${JOINER}小的們`)
    expect(tidyCjkSpaces('他說“\n好')).toBe(`他說“${JOINER}好`)
    // whatever is on the other side: a ? stands for a character the transcriber lacked
    expect(tidyCjkSpaces('奈我這口刀著實櫥?\n，不遂我意')).toBe(`奈我這口刀著實櫥?${JOINER}，不遂我意`)
    expect(tidyCjkSpaces('寫著「\nOK」二字')).toBe(`寫著「${JOINER}OK」二字`)
    // a gap in Latin text stays, curly quotes and all
    expect(tidyCjkSpaces('he said “ok” and left')).toBe('he said “ok” and left')
    // after a comma, or before an opening mark, the line may break
    expect(tidyCjkSpaces('海藏中，\n那一塊')).toBe(`海藏中，${SPACE}那一塊`)
    expect(tidyCjkSpaces('叫道：\n「小的們')).toBe(`叫道：${SPACE}「小的們`)
    // text as the reader means it (copied, read aloud) has neither
    expect(stripSoftHyphens(tidyCjkSpaces('海藏中\n，那一塊 天河'))).toBe('海藏中，那一塊天河')
  })

  it('closes the gaps beside the curly quotes of a mainland edition too', () => {
    // Project Gutenberg wraps lines after ” and before “: justified, the break was a wide gap
    expect(tidyCjkSpaces('如何？”\n悟空道：\n“静字门中是甚正果？” 祖师道')).toBe('如何？”​悟空道：​“静字门中是甚正果？”​祖师道')
    // a quotation in Latin text keeps its spaces, even with Chinese inside the quotes
    expect(tidyCjkSpaces('he said “a” “b”, then “你好” and left')).toBe('he said “a” “b”, then “你好” and left')
  })

  it('turns a query typed in Traditional into Simplified for searching', async () => {
    const toSimplified = await loadSimplified()
    expect(toSimplified('東勝神洲')).toBe('东胜神洲')
  })
})

describe('Simplified and Traditional characters', () => {
  it('converts characters, and mainland terms where they keep the length', async () => {
    const plain = await loadSimplifiedDisplay(false)
    const mainland = await loadSimplifiedDisplay(true)
    expect(plain(TRADITIONAL)).toHaveLength(TRADITIONAL.length)
    expect(plain(TRADITIONAL)).toContain('东胜神洲')
    expect(plain('這個軟體的資訊')).toBe('这个软体的资讯')
    expect(mainland('這個軟體的資訊')).toBe('这个软件的信息')
    // 隨身碟 would be shorter as U盘: the characters convert, the term stays
    expect(mainland('隨身碟')).toBe('随身碟')
  })

  it('tells a Traditional book from a Simplified one', async () => {
    const toSimplified = await loadSimplified()
    expect(looksTraditional(TRADITIONAL, toSimplified)).toBe(true)
    expect(looksTraditional(toSimplified(TRADITIONAL), toSimplified)).toBe(false)
  })

  it('sets quotation marks as mainland China does across the page, one for one', () => {
    const text = '他说：「好，『就这样』。」'
    expect(curlyQuotes(text)).toBe('他说：“好，‘就这样’。”')
    expect(curlyQuotes(text)).toHaveLength(text.length)
    // and back, as Taiwan has them
    expect(cornerQuotes(curlyQuotes(text))).toBe(text)
  })

  it('converts a text that changes length a sentence at a time', () => {
    const grow = lengthKeeping((t) => t.replace(/盘/g, '隨身碟').replace(/书/g, '書'))
    // the sentence with the longer term stays; the next one converts
    expect(grow('U盘里的书，桌上的书。')).toBe('U盘里的书，桌上的書。')
  })

  it('sets a page in the faces for the characters it shows', () => {
    const simplifiedBook = { chinese: true, simplified: true }
    const traditionalBook = { chinese: true, simplified: false }
    const other = { chinese: false, simplified: false }
    expect(shownScript(simplifiedBook, undefined, 'zh-TW')).toBe('hans')
    expect(shownScript(simplifiedBook, { traditional: true }, 'zh-CN')).toBe('hant')
    expect(shownScript(traditionalBook, undefined, 'zh-CN')).toBe('hant')
    expect(shownScript(traditionalBook, { simplified: true }, 'zh-TW')).toBe('hans')
    // a book that isn't Chinese follows the interface
    expect(shownScript(other, undefined, 'zh-CN')).toBe('hans')
    expect(shownScript(other, undefined, 'en')).toBe('hant')
  })

  it('offers the other characters once, to the readers who would want them', () => {
    const simplifiedBook = { chinese: true, simplified: true, traditional: false }
    const traditionalBook = { chinese: true, simplified: false, traditional: true }
    expect(offeredConversion(simplifiedBook, 'zh-TW')).toBe('traditional')
    expect(offeredConversion(simplifiedBook, 'en')).toBe('traditional')
    expect(offeredConversion(simplifiedBook, 'zh-CN')).toBeNull()
    expect(offeredConversion(traditionalBook, 'zh-CN')).toBe('simplified')
    expect(offeredConversion(traditionalBook, 'zh-TW')).toBeNull()
    expect(offeredConversion({ chinese: true, simplified: false, traditional: false }, 'zh-CN')).toBeNull()
  })
})
