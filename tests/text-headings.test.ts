import { DOMParser } from '@xmldom/xmldom'
import { describe, expect, it } from 'vitest'
import { markParagraphs } from '../src/renderer/src/reader/chinese-paragraphs'
import { pickHeadings, textHeadings } from '../src/renderer/src/reader/text-headings'

function chapter(body: string): Document {
  return new DOMParser().parseFromString(
    `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>${body}</body></html>`,
    'application/xhtml+xml'
  ) as unknown as Document
}

const labels = (list: { label: string }[]): string[] => list.map((h) => h.label)
const PROSE = '話說那人走到門前，看了一看，便回身去了。眾人都不知他的來歷，只得各自散了。'

describe('headings found in a text', () => {
  // Project Gutenberg's classics made from plain text list only their licence in their contents
  it('finds numbered headings where a line starts, as a plain-text book is read', () => {
    const doc = chapter(
      `<p>第一回　說楔子敷陳大義　借名流隱括全文</p><p>${PROSE}</p>` +
        // 儒林外史: a chapter's heading, a <br>, its text, in one paragraph
        `<p>第十九回　匡超人幸得良朋　潘自業橫遭禍事<br/>${PROSE}</p>` +
        // 孟子, 古文觀止: volumes
        `<p>卷之一梁惠王上</p><p>${PROSE}</p><p>卷一‧周鄭交質　　左傳‧隱公三年</p><p>${PROSE}</p>`
    )
    expect(labels(textHeadings(doc).numbered)).toEqual([
      '第一回 說楔子敷陳大義 借名流隱括全文',
      '第十九回 匡超人幸得良朋 潘自業橫遭禍事',
      '卷之一梁惠王上',
      '卷一‧周鄭交質 左傳‧隱公三年'
    ])
  })

  it('reads a circle as a zero in a chapter number (第一○○回), where the page marks no heading', () => {
    const doc = chapter(`<p>第九十九回：諸葛亮大破魏兵</p><p>${PROSE}</p><p>第一○○回：漢兵劫寨破曹真</p><p>${PROSE}</p><p>第一○一回：出隴上諸葛妝神</p><p>${PROSE}</p>`)
    markParagraphs(doc)
    const found = textHeadings(doc).numbered
    expect(labels(found)).toEqual(['第九十九回：諸葛亮大破魏兵', '第一○○回：漢兵劫寨破曹真', '第一○一回：出隴上諸葛妝神'])
    // (its own words, not the zero read for the circle)
    expect(found[1].node.data.slice(found[1].offset, found[1].offset + 5)).toBe('第一○○回')
  })

  it('finds a heading run on after the end of the chapter before, never inside a sentence', () => {
    const doc = chapter(
      // 封神演義
      `<div>${PROSE}不知後事如何，且聽下回分解。第三回    姬昌解圍進妲己</div>` +
        `<div>他第二回 來時，眾人都在。</div><div>那是第五回 的事了，不必再提</div>`
    )
    const found = textHeadings(doc).numbered
    expect(labels(found)).toEqual(['第三回 姬昌解圍進妲己'])
    // (where its first letter is)
    expect(found[0].node.data.slice(found[0].offset, found[0].offset + 3)).toBe('第三回')
  })

  it("ends a heading where the chapter's first words run on from it", () => {
    // 儒林外史's 第二十五回, and one run on after the chapter before as well
    const doc = chapter(
      `<p>第二十五回　鮑文卿南京遇舊　倪廷璽安慶招親話說鮑文卿到城北去尋人，覓孩子學戲。</p>` +
        `<p>${PROSE}且聽下回分解。第十四回　蘧公孫書坊送良友　馬秀才山洞遇神仙話說\n馬二先生在酒店里。</p>`
    )
    expect(labels(textHeadings(doc).numbered)).toEqual(['第二十五回 鮑文卿南京遇舊 倪廷璽安慶招親', '第十四回 蘧公孫書坊送良友 馬秀才山洞遇神仙'])
  })

  it('takes a part or a numbered piece only beside its neighbour, with the titles over it', () => {
    const parts = chapter(`<p>德行第一</p><p>${PROSE}</p><p>言語第二</p><p>${PROSE}</p><p>天下第九</p><p>${PROSE}</p>`)
    expect(labels(textHeadings(parts).numbered)).toEqual(['德行第一', '言語第二'])
    // 詩經: sections over numbered poems; a lone numbered line is no piece
    const poems = chapter(
      '<p>國風</p><p>周南</p><p>1.  關睢\n關關雎鳩、在河之洲。</p><p>2.  葛覃\n葛之覃兮、施于中谷。</p>' +
        '<p>邶風\n3.  柏舟\n汎彼柏舟、亦汎其流。</p><p>9.  先生\n他說了一句話。</p>'
    )
    expect(labels(textHeadings(poems).numbered)).toEqual(['國風', '周南', '1. 關睢', '2. 葛覃', '邶風', '3. 柏舟'])
  })

  it("gives a heading of a number alone the title after it, and counts a heading said twice in a row once", () => {
    // 紅樓夢: 第三回 at the foot of the chapter before, a rule, then its title
    const doc = chapter(
      `<p>${PROSE}\n第三回</p><p>————————————————</p><p>　　賈雨村夤緣复舊職　林黛玉拋父進京都</p><p>${PROSE}</p>` +
        `<p>${PROSE}要知端的，下回分解．\n第四十五回　金蘭契互剖金蘭語　風雨夕悶制風雨詞\n————</p><p>第四十五回　金蘭契互剖金蘭語　風雨夕悶制風雨詞</p><p>${PROSE}</p>` +
        // 儒林外史 has 第二十一回 twice, a chapter apart: both are kept
        `<p>第二十一回　冒姓字小子求名　念親戚老夫臥病</p><p>${PROSE.repeat(4)}</p><p>第二十一回　冒姓字小子求名　念親戚老夫臥病</p><p>${PROSE}</p>`
    )
    expect(labels(textHeadings(doc).numbered)).toEqual([
      '第三回 賈雨村夤緣复舊職 林黛玉拋父進京都',
      '第四十五回 金蘭契互剖金蘭語 風雨夕悶制風雨詞',
      '第二十一回 冒姓字小子求名 念親戚老夫臥病',
      '第二十一回 冒姓字小子求名 念親戚老夫臥病'
    ])
  })

  it('reads a short line as a title only alone or nearly, without punctuation, before prose', () => {
    const doc = chapter(
      // 山海經, 朝花夕拾 (a title under the date of the piece before, or first in its paragraph)
      `<p>南山經</p><p>南山經之首曰鵲山。${PROSE}</p>` +
        `<p>五月十日。\n五猖會</p><p>${PROSE}</p>` +
        `<p>阿長與山海經\n長媽媽，已經說過，是一個一向帶領著我的女工。</p>` +
        // ordinary short lines: their punctuation, or several together (a list, verse)
        `<p>詩曰：</p><p>${PROSE}</p><p>不題。</p><p>${PROSE}</p>` +
        `<p>太戊</p><p>仲丁</p><p>外壬</p><p>${PROSE}</p>` +
        // a table set as paragraphs: another short line close after
        `<p>正北</p><p>十二無大餘，無小餘；</p><p>焉逢攝提格太初元年。</p><p>十二</p><p>${PROSE}</p>`
    )
    expect(labels(textHeadings(doc).alone)).toEqual(['南山經', '五猖會', '阿長與山海經'])
  })

  it("takes a line of the book's title and a name for a title wherever it is", () => {
    // 史記's title page runs straight into its first section
    const doc = chapter(`<p>史記</p><p>司馬遷著</p><p>本紀</p><p>史記 五帝本紀</p><p>黃帝者，少典之子，姓公孫，名曰軒轅。</p>`)
    expect(labels(textHeadings(doc, '史記').alone)).toEqual(['史記 五帝本紀'])
    expect(labels(textHeadings(doc).alone)).toEqual([])
  })

  it("reads headings in markup, but not Project Gutenberg's notice or licence", () => {
    const doc = chapter(
      '<div id="pg-header"><h2>The Project Gutenberg eBook of 某書</h2><p>第一章 不是</p></div>' +
        `<h2>第一章</h2><p>${PROSE}</p><h3>尾聲</h3><p>${PROSE}</p><h2>THE FULL PROJECT GUTENBERG LICENSE</h2>`
    )
    const found = textHeadings(doc)
    expect(labels(found.markup)).toEqual(['第一章', '尾聲'])
    expect(labels(found.numbered)).toEqual([])
  })
})

describe('reading a long text for its headings', () => {
  // a web novel in one file: a million and a half characters in one paragraph, a line to a <br>,
  // with a heading every 2000 lines. The reader makes nothing for each character (it made an
  // object for every one, 64 MB for 紅樓夢 in one file), only where a heading is
  it('makes nothing for each character', () => {
    const line = '話說那人走到門前，看了一看，便回身去了。眾人都不知他的來歷，只得各自散。'
    const lines: string[] = []
    for (let i = 0; i < 37_500; i++) lines.push(i % 2000 === 0 ? `第${'一二三四五六七八九十'[(i / 2000) % 10]}章 起` : line)
    const doc = chapter(`<p>${lines.join('<br/>')}</p>`)
    const before = process.memoryUsage().heapUsed
    const found = textHeadings(doc)
    const grown = process.memoryUsage().heapUsed - before
    expect(found.numbered.length).toBe(19)
    expect(grown).toBeLessThan(60e6)
  })
})

describe('the headings a book takes', () => {
  const h = (...names: string[]): { label: string }[] => names.map((label) => ({ label }))

  it("takes markup's, else numbered ones, else titles by their look", () => {
    expect(labels(pickHeadings({ markup: h('一', '二'), numbered: h('第一回', '第二回', '第三回'), alone: [] }))).toEqual(['一', '二'])
    expect(labels(pickHeadings({ markup: h('Contents'), numbered: h('第一回', '第二回'), alone: h('甲', '乙', '丙') }))).toEqual(['第一回', '第二回'])
    expect(labels(pickHeadings({ markup: [], numbered: h('第一回'), alone: h('南山經', '西山經', '北山經') }))).toEqual(['南山經', '西山經', '北山經'])
  })

  it('takes titles by their look only three or more, each said once', () => {
    expect(pickHeadings({ markup: [], numbered: [], alone: h('小引', '後記') })).toEqual([])
    // 史記's calendar: 十二 and 閏十三 again and again
    expect(labels(pickHeadings({ markup: [], numbered: [], alone: h('夏本紀', '正北', '閏十三', '殷本紀', '閏十三', '周本紀') }))).toEqual([
      '夏本紀',
      '正北',
      '殷本紀',
      '周本紀'
    ])
  })
})
