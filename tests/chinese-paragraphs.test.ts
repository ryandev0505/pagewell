import { DOMParser } from '@xmldom/xmldom'
import { describe, expect, it } from 'vitest'
import {
  HEADING_ATTR,
  markLineBreaks,
  markParagraphs,
  SOFT_BREAK_ATTR,
  softBreaks,
  VERSE_ATTR
} from '../src/renderer/src/reader/chinese-paragraphs'

const NBSP = ' '

function chapter(body: string): Document {
  return new DOMParser().parseFromString(
    `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>${body}</body></html>`,
    'application/xhtml+xml'
  ) as unknown as Document
}

describe('prose wrapped with <br>', () => {
  it('runs on where a line ends no sentence, and keeps the lines of a poem', () => {
    // 西遊記, chapter 2 (Project Gutenberg 23962): prose wrapped at a fixed width, then a poem
    const lines = [
      '當日悟空與眾等喜喜歡歡，在三星仙洞之前，盼望天色，急不能到晚。及黃昏時',
      '\n\n，卻與眾就寢，假合眼，定息存神。山中又沒打更傳箭，不知時分，只自家將鼻',
      '\n\n孔中出入之氣調定。約到子時前後，輕輕的起來，穿了衣服，偷開前門，躲離大',
      '\n\n眾，走出外，抬頭觀看，正是那：',
      `\n\n${NBSP.repeat(4)}月明清露冷，八極迥無塵。`,
      `\n\n${NBSP.repeat(4)}深樹幽禽宿，源頭水溜汾。`,
      '\n'
    ]
    expect(softBreaks(lines)).toEqual([true, true, true, false, false, false])
  })

  it('runs on a line that fills the measure, though it ends a sentence; a source indent of spaces is no indent', () => {
    // 老殘遊記 (Project Gutenberg 25124): every line after the first starts with two spaces of markup
    const lines = [
      '話說山東登州府東門外有一座大山，名叫蓬萊山。山上有個閣子，名叫蓬萊閣。',
      '\n  這閣造得畫棟飛雲，珠簾捲雨，十分壯麗。西面看城中人戶，煙雨萬家；東面看',
      '\n  海上波濤，崢嶸萬里。所以城中人士往往於下午攜尊挈酒在閣中住宿，準備次日',
      '\n  天未明時看海中出日，習以為常。'
    ]
    expect(softBreaks(lines)).toEqual([true, true, true])
    // a short line that ends a sentence ends its paragraph's line
    expect(softBreaks(['他說完了。', '\n第二天，他又來了'])).toEqual([false])
  })

  it('keeps every break of a poem, and marks it as verse', () => {
    const doc = chapter(
      `<p>${NBSP.repeat(2)}詩曰：<br/>\n\n${NBSP.repeat(4)}混沌未分天地亂，茫茫渺渺無人見。<br/>\n\n${NBSP.repeat(4)}自從盤古破鴻濛，開闢從茲清濁辨。<br/>\n</p>` +
        `<p>及黃昏時<br/>\n\n，卻與眾就寢，假合眼，定息存神。</p>`
    )
    markLineBreaks(doc)
    const [poem, prose] = Array.from(doc.getElementsByTagName('p'))
    expect(poem.hasAttribute(VERSE_ATTR)).toBe(true)
    expect(Array.from(poem.getElementsByTagName('br')).some((br) => br.hasAttribute(SOFT_BREAK_ATTR))).toBe(false)
    expect(prose.hasAttribute(VERSE_ATTR)).toBe(false)
    expect(prose.getElementsByTagName('br')[0].hasAttribute(SOFT_BREAK_ATTR)).toBe(true)
    // only attributes change
    expect(prose.textContent).toBe('及黃昏時\n\n，卻與眾就寢，假合眼，定息存神。')
  })
})

describe('chapter headings', () => {
  it('knows the parts of 論語 and 孫子兵法, and the volumes of 聊齋志異', () => {
    const doc = chapter('<p>學而第一</p><p>1. 子曰：「學而時習之」</p><p>始計第一</p><p>九地第十一</p><p>卷二</p><p>天下第一的好漢</p><p>第一回　靈根育孕源流出</p>')
    markParagraphs(doc)
    const marked = Array.from(doc.getElementsByTagName('p')).map((p) => p.hasAttribute(HEADING_ATTR))
    expect(marked).toEqual([true, false, true, true, true, false, true])
  })
})
