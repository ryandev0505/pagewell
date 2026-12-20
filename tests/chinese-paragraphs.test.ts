import { DOMParser } from '@xmldom/xmldom'
import { describe, expect, it } from 'vitest'
import {
  chineseHeadingCss,
  chineseNumber,
  HEADING_ATTR,
  markLineBreaks,
  markParagraphs,
  SOFT_BREAK_ATTR,
  softBreaks,
  VERSE_ATTR,
  wrapMeasure
} from '../src/renderer/src/reader/chinese-paragraphs'

const NBSP = ' '

function chapter(body: string): Document {
  return new DOMParser().parseFromString(
    `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>${body}</body></html>`,
    'application/xhtml+xml'
  ) as unknown as Document
}

describe('prose wrapped with <br>', () => {
  // 西遊記, chapter 2 (Project Gutenberg 23962): prose wrapped at a fixed width, then a poem
  const xiyouji = [
    '當日悟空與眾等喜喜歡歡，在三星仙洞之前，盼望天色，急不能到晚。及黃昏時',
    '\n\n，卻與眾就寢，假合眼，定息存神。山中又沒打更傳箭，不知時分，只自家將鼻',
    '\n\n孔中出入之氣調定。約到子時前後，輕輕的起來，穿了衣服，偷開前門，躲離大',
    '\n\n眾，走出外，抬頭觀看，正是那：',
    `\n\n${NBSP.repeat(4)}月明清露冷，八極迥無塵。`,
    `\n\n${NBSP.repeat(4)}深樹幽禽宿，源頭水溜汾。`,
    '\n'
  ]

  it('runs on where a line fills the measure the prose is wrapped at, and keeps the lines of a poem', () => {
    expect(wrapMeasure([xiyouji])).toBe(35)
    expect(softBreaks(xiyouji, 35)).toEqual([true, true, true, false, false, false])
  })

  it('runs on a line that fills the measure, though it ends a sentence; a source indent of spaces is no indent', () => {
    // 老殘遊記 (Project Gutenberg 25124): every line after the first starts with two spaces of markup
    const lines = [
      '話說山東登州府東門外有一座大山，名叫蓬萊山。山上有個閣子，名叫蓬萊閣。',
      '\n  這閣造得畫棟飛雲，珠簾捲雨，十分壯麗。西面看城中人戶，煙雨萬家；東面看',
      '\n  海上波濤，崢嶸萬里。所以城中人士往往於下午攜尊挈酒在閣中住宿，準備次日',
      '\n  天未明時看海中出日，習以為常。'
    ]
    expect(wrapMeasure([lines])).toBe(35)
    expect(softBreaks(lines, 35)).toEqual([true, true, true])
    // a short line ends its paragraph's line, whatever ends it
    expect(softBreaks(['他說完了。', '\n第二天，他又來了'], 35)).toEqual([false])
    expect(softBreaks(['他說', '\n第二天，他又來了'], 35)).toEqual([false])
  })

  it('keeps every line of a poem, a lyric or an address, with or without punctuation', () => {
    const lines: Record<string, string[]> = {
      靜夜思: ['床前明月光，', '疑是地上霜。', '舉頭望明月，', '低頭思故鄉。'],
      再別康橋: ['輕輕的我走了，', '正如我輕輕的來；', '我輕輕的招手，', '作別西天的雲彩。'],
      金柳: ['那河畔的金柳', '是夕陽中的新娘', '波光裡的艷影', '在我的心頭蕩漾'],
      address: ['臺北市中正區', '某某路一段一號', '收件人：王小明'],
      lyric: ['月亮代表我的心', '你問我愛你有多深', '我愛你有幾分']
    }
    expect(wrapMeasure(Object.values(lines))).toBe(0)
    for (const poem of Object.values(lines)) expect(softBreaks(poem, 0).some(Boolean)).toBe(false)
    // ...and in a chapter whose prose is wrapped at 35, a poem's short lines stay too
    for (const poem of Object.values(lines)) expect(softBreaks(poem, 35).some(Boolean)).toBe(false)
  })

  it('takes no measure from a book that ends each paragraph with <br>, after headings of one length', () => {
    // 儒林外史 (Project Gutenberg 24032): a chapter's heading (19 characters), then a paragraph to a line
    const heading = '第十九回　匡超人幸得良朋　潘自業橫遭禍事'
    const chapters = Array.from({ length: 6 }, (_, i) => [
      heading,
      '\n\n話說匡超人睡在樓上，听見有客來拜，慌忙穿衣起來下樓。'.repeat(3 + i),
      '\n\n  說罷，自己下去拿茶，又托書店買了兩盤點心。'
    ])
    expect(wrapMeasure(chapters)).toBe(0)
  })

  it('in a book that is not wrapped at a fixed width, keeps every <br> and sets the poems as verse', () => {
    const doc = chapter(
      '<p class="poem">床前明月光，<br/>疑是地上霜。<br/>舉頭望明月，<br/>低頭思故鄉。</p>' +
        `<p>${xiyouji.slice(0, 4).join('<br/>')}</p>`
    )
    markLineBreaks(doc, false)
    const [poem, prose] = Array.from(doc.getElementsByTagName('p'))
    expect(Array.from(doc.getElementsByTagName('br')).some((br) => br.hasAttribute(SOFT_BREAK_ATTR))).toBe(false)
    expect(poem.hasAttribute(VERSE_ATTR)).toBe(true)
    expect(prose.hasAttribute(VERSE_ATTR)).toBe(true)
  })

  it('in a book wrapped at a fixed width, runs the prose on and keeps the poems', () => {
    const doc = chapter(
      `<p>${NBSP.repeat(2)}詩曰：<br/>\n\n${NBSP.repeat(4)}混沌未分天地亂，茫茫渺渺無人見。<br/>\n\n${NBSP.repeat(4)}自從盤古破鴻濛，開闢從茲清濁辨。<br/>\n</p>` +
        `<p>${xiyouji.join('<br/>')}</p>`
    )
    markLineBreaks(doc, true)
    const [poem, prose] = Array.from(doc.getElementsByTagName('p'))
    expect(poem.hasAttribute(VERSE_ATTR)).toBe(true)
    expect(Array.from(poem.getElementsByTagName('br')).some((br) => br.hasAttribute(SOFT_BREAK_ATTR))).toBe(false)
    expect(prose.hasAttribute(VERSE_ATTR)).toBe(false)
    expect(Array.from(prose.getElementsByTagName('br')).map((br) => br.hasAttribute(SOFT_BREAK_ATTR))).toEqual([true, true, true, false, false, false])
    // only attributes change
    expect(prose.textContent).toBe(xiyouji.join(''))
  })
})

describe('chapter headings', () => {
  it('knows the parts of 論語 and 孫子兵法, and the volumes of 聊齋志異', () => {
    const doc = chapter(
      '<p>學而第一</p><p>1. 子曰：「學而時習之」</p><p>為政第二</p><p>八佾第三</p><p>九地第十一</p><p>九變第十二</p><p>卷二</p><p>天下第一的好漢</p><p>第一回　靈根育孕源流出</p>'
    )
    markParagraphs(doc)
    const marked = Array.from(doc.getElementsByTagName('p')).map((p) => p.hasAttribute(HEADING_ATTR))
    expect(marked).toEqual([true, false, true, true, true, true, true, false, true])
  })

  it('takes a part’s title for one only beside the part before or after it', () => {
    // a paragraph that only reads 天下第一, in a publisher's book: no title, and no page of its own
    const doc = chapter('<p>他說：</p><p>天下第一</p><p>後面還有一段文字。</p><p>第三回　遊戲</p><p>武林第五</p>')
    markParagraphs(doc)
    expect(Array.from(doc.getElementsByTagName('p')).map((p) => p.hasAttribute(HEADING_ATTR))).toEqual([false, false, false, true, false])
    expect(chineseNumber('十二')).toBe(12)
    expect(chineseNumber('二十一')).toBe(21)
    expect(chineseNumber('一百')).toBe(100)
  })

  it('numbers chapter headings as 1.8 did, and section titles apart, so a saved place keeps its heading', () => {
    const doc = chapter('<p>卷一</p><p>第一回　靈根育孕源流出</p><p>學而第一</p><p>為政第二</p><p>第二回　悟徹菩提真妙理</p>')
    markParagraphs(doc)
    expect(Array.from(doc.getElementsByTagName('p')).map((p) => p.getAttribute('id'))).toEqual([
      'folio-section-0',
      'folio-heading-0',
      'folio-section-1',
      'folio-section-2',
      'folio-heading-1'
    ])
  })

  it('leaves a chapter numbered with a circle for its zero (第一○○回) as it was, and the ids after it', () => {
    // 三國志演義, 紅樓夢 and 三俠五義 from Project Gutenberg write 第一○○回. A saved place names a
    // heading by its id (folio-heading-N): marking those would move every place after them
    const doc = chapter('<p>第九十九回：諸葛亮大破魏兵</p><p>第一○○回：漢兵劫寨破曹真</p><p>第一○一回：出隴上諸葛妝神</p><p>第一一一回：鄧士載智敗姜伯約</p>')
    markParagraphs(doc)
    const paragraphs = Array.from(doc.getElementsByTagName('p'))
    expect(paragraphs.map((p) => p.getAttribute('id') || null)).toEqual(['folio-heading-0', null, null, 'folio-heading-1'])
    expect(paragraphs.map((p) => p.hasAttribute(HEADING_ATTR))).toEqual([true, false, false, true])
  })

  it('starts a page at a heading only in a book wrapped at a fixed width', () => {
    const css = chineseHeadingCss().join('\n')
    expect(css).toContain('html[data-folio-wrapped] p[data-folio-heading] { break-before: column; }')
    expect(css).toMatch(/^p\[data-folio-heading\] \{ break-after: avoid;/)
    expect(css).not.toMatch(/^p\[data-folio-heading\] \{[^}]*break-before/)
  })
})
