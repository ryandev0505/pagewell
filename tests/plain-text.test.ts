import { DOMParser } from '@xmldom/xmldom'
import { describe, expect, it } from 'vitest'
import { placeOfLetter, plainText } from '../src/renderer/src/reader/engine/plain-text'
import { kindOfTitle } from '../src/renderer/src/reader/engine/story'
import { workSince } from './work'

const body = (markup: string): Element => {
  const doc = new DOMParser().parseFromString(`<html xmlns="http://www.w3.org/1999/xhtml"><body>${markup}</body></html>`, 'application/xhtml+xml')
  return doc.getElementsByTagName('body')[0] as unknown as Element
}
const text = (markup: string): string => plainText(body(markup)).text

describe('the text of a chapter, for the names in it', () => {
  it('is its paragraphs, a line each, without their spaces', () => {
    expect(text('<h2>第一回　 風雪</h2>\n  <p>　　林若蘭 道：「好。」</p>\n<p>陳大\n  山笑了。</p>')).toBe('第一回風雪\n林若蘭道：「好。」\n陳大山笑了。\n')
    expect(text('<div>甲<p>乙</p>丙</div><hr/>丁')).toBe('甲\n乙\n丙\n丁\n')
  })

  it('has no soft hyphens, joiners or glosses, nor what only they are beside', () => {
    expect(text('<p>林\u00ad若\u200b蘭\u2060——\u2060</p>')).toBe('林若蘭——\n')
    expect(text('<p><ruby>林<rt>ㄌㄧㄣˊ</rt>若<rp>(</rp><rt>ㄖㄨㄛˋ</rt><rp>)</rp></ruby>蘭</p>')).toBe('林若蘭\n')
    expect(text('<p>林若<style>p { }</style><script>若()</script>蘭</p>')).toBe('林若蘭\n')
  })

  it('has no marks of notes', () => {
    expect(text('<p>林若蘭<a data-folio-note="digits" href="#n1">12</a>道</p>')).toBe('林若蘭道\n')
    expect(text('<p>林若蘭<sup>[3]</sup>道，十<sup>平方</sup></p>')).toBe('林若蘭道，十平方\n')
    expect(text('<p>林若<a href="n.xhtml#n1"><img src="note.png"/></a>蘭<img class="qqreader-footnote" alt="她是陳大山的妻子"/>道</p>')).toBe('林若蘭道\n')
    expect(text('<p>林若<img alt="註" src="n.png"/>蘭</p>')).toBe('林若蘭\n')
  })

  it('goes on over a line that is only wrapped, and ends at one that is broken', () => {
    expect(text('<p>林若<br data-folio-soft=""/>蘭道：<br/>「好。」<br/><br/>她說</p>')).toBe('林若蘭道：\n「好。」\n她說\n')
  })

  it('takes a character drawn as a picture as what it says it is, or as one not known', () => {
    expect(text('<p><img alt="林" src="l.png"/>若蘭笑道</p>')).toBe('林若蘭笑道\n')
    expect(text('<p>林<img alt="黛" src="d.png"/>玉</p>')).toBe('林黛玉\n')
    expect(text('<p>林<img src="d.png"/>玉</p>')).toBe('林〓玉\n')
    // (an initial that says nothing, and a drawing at either end of a paragraph)
    expect(text('<p><img src="i.png"/>若蘭笑道<img src="leaf.png"/></p><p><img src="map.png"/></p>')).toBe('若蘭笑道\n')
  })

  it('tells where its headings are, and what was marked to be apart', () => {
    const { text, headings } = plainText(body('<h1>林若蘭</h1><p data-folio-heading="">第一回</p><p>她<i>笑</i>了。</p><div data-folio-apart=""><p>註：兇手</p><p>是她</p></div>'))
    expect(headings.map(([from, to]) => text.slice(from, to))).toEqual(['林若蘭\n', '第一回\n', '註：兇手\n是她\n'])
  })

  it('takes no line of prose for a heading, whatever its file says', () => {
    const { text, headings } = plainText(body('<h5>我要做這件事，已經不止一兩年了。但一面要做</h5><h5>以人傳，漸漸的不甚了然，仿佛</h5><h5>宴桃園豪傑三結義，斬黃巾英雄首立功</h5><h2>一、二、三</h2>'))
    expect(headings.map(([from, to]) => text.slice(from, to))).toEqual(['宴桃園豪傑三結義，斬黃巾英雄首立功\n', '一、二、三\n'])
  })

  it('takes a small heading that ends as a sentence does for a line of the story, and a title for none', () => {
    const kept = (words: string, level = 5): boolean => plainText(body(`<h${level}>${words}</h${level}><p>她笑了。</p>`)).headings.length > 0
    const prose = ['陳大山不開口。', '“老陳。”', '「你這沒良心的陳大山！」', '她喊：「救命！」', '林若蘭談閒天︰', '她想出這樣的話來：', '三年九月十四日，', '“過了二十年又是一個……”陳大山在百忙中說出半句從來不說的話來給站在門外的']
    for (const level of [4, 5, 6]) expect(prose.filter((words) => kept(words, level))).toEqual([])
    // (a large one is a title, whatever it ends in)
    for (const level of [1, 2, 3]) expect([...prose, '誰殺了他？'].filter((words) => !kept(words, level))).toEqual([])
    const titles = ['陳大山正傳', '第三章「狼來了」', '第三章 誰殺了他？', '第十二回 「你是誰？」', '風雪夜，歸人', '。粗體字', '然而……', '甄士隱詳說太虛情 賈雨村歸結紅樓夢', 'The Adventure of the Second Stain and the Missing Letter']
    expect(titles.filter((words) => !kept(words))).toEqual([])
    // (a title that tells the end is worse in the story than a line of it lost)
    const telling = ['三、誰殺了林若蘭？', '（三）林若蘭，你在哪裡？', '卷三 林若蘭死了！', '番外 她死了！他走了！', 'Chapter 3 誰殺了他？', '三、「你是誰？」']
    for (const level of [4, 5, 6]) expect(telling.filter((words) => !kept(words, level))).toEqual([])
  })

  it('knows where each letter of a page is in it', () => {
    const root = body('<p>林\u00ad若<b>蘭 道</b></p><p><ruby>許<rt>ㄒㄩˇ</rt></ruby>文清</p>')
    const plain = plainText(root)
    const [first, bold] = [root.getElementsByTagName('p')[0].firstChild!, root.getElementsByTagName('b')[0].firstChild!]
    expect(placeOfLetter(plain, first, 0)).toBe(0)
    expect(placeOfLetter(plain, first, 2)).toBe(1)
    expect(placeOfLetter(plain, bold, 0)).toBe(2)
    expect(placeOfLetter(plain, bold, 2)).toBe(3)
    expect(plain.text[placeOfLetter(plain, root.getElementsByTagName('ruby')[0].firstChild!, 0)!]).toBe('許')
    expect(placeOfLetter(plain, root.getElementsByTagName('rt')[0].firstChild!, 0)).toBeUndefined()
  })

  it('reads markup nested as deep as a broken book has it, in its time', () => {
    const root = body('')
    const doc = root.ownerDocument!
    let at: Element = root
    for (let i = 0; i < 50_000; i++) at = at.appendChild(doc.createElement(i % 2 ? 'a' : 'sup'))
    at.appendChild(doc.createTextNode('林若蘭'))
    const began = process.cpuUsage()
    expect(plainText(root).text).toBe('')
    expect(workSince(began)).toBeLessThan(2000)
  })
})

describe('what a title says is under it', () => {
  it('is no story when it is called as what stands round one, in either set of characters', () => {
    const round = '序|自序|推荐序二|推薦序一：一部奇書|譯者序|前言|導讀|《紅樓夢》導讀|〈導讀〉 一部奇書|凡例|【內容簡介】|内容简介|內容提要|故事大綱|前情回顧|人物|人物表|主要人物|人物關係圖|角色设定|賈府世系表|目錄|版權頁|出版說明|嚴正聲明|編輯推薦|書評|作者訪談|附錄一 賈府世系圖|附錄三 一封信|附录二：年表|後記|跋|註釋|致謝|作者的話|第一部主要人物表|12 自我介紹|Preface|Main Characters|The Project Gutenberg License'
    expect(round.split('|').filter((title) => kindOfTitle(title) !== 'other')).toEqual([])
  })

  it('is the story by any other title', () => {
    const story = '第一回 甄士隱夢幻識通靈|楔子 張天師祈禳瘟疫|序幕|番外 林若蘭|卷之二 上|01 雨夜|雨夜|前言不搭後語|目錄學家|介紹信|說明書|跋山涉水|附近的人|Chapter 1|Prologue'
    expect(story.split('|').filter((title) => kindOfTitle(title) !== 'story')).toEqual([])
  })
})
