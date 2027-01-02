import { DOMParser } from '@xmldom/xmldom'
import { describe, expect, it } from 'vitest'
import { plainText } from '../src/renderer/src/reader/engine/plain-text'
import { signsOf, sortedOut, startsAt } from '../src/renderer/src/reader/engine/story-parts'
import { workSince } from './work'

type Toc = [label: string, file: number, how?: { level?: number; at?: string }][]

/** What is left of a book as its story: a list of its files' bodies, and its contents. */
function storyOf(files: string[], toc: Toc, title = '風雪夜歸人'): string[] {
  const listed = toc.map(([label, spineIndex, { level = 1 } = {}]) => ({ label, target: '', level, spineIndex }))
  const read = files.map((markup, index) => {
    const doc = new DOMParser().parseFromString(`<html xmlns="http://www.w3.org/1999/xhtml"><body>${markup}</body></html>`, 'application/xhtml+xml')
    const plain = plainText(doc.getElementsByTagName('body')[0] as unknown as Element)
    const entries = toc.flatMap(([label, file, { at } = {}], i) => {
      if (file !== index) return []
      const from = at ? plain.text.indexOf(at) : 0
      return [{ entry: listed[i], at: from, starts: at ? from : startsAt(plain, label) }]
    })
    return { text: plain.text, apart: plain.headings, ...signsOf(plain), entries: entries.sort((a, b) => a.starts - b.starts), linear: true }
  })
  return sortedOut(read, listed, title).map(({ text, kind, headings }) => {
    if (kind === 'other') return ''
    let left = ''
    let at = 0
    for (const [from, to] of headings) {
      left += text.slice(at, from)
      at = to
    }
    return left + text.slice(at)
  })
}

const p = (...lines: string[]): string => lines.map((line) => `<p>${line}</p>`).join('\n')
/** What only a blurb would say. */
const TELLS = p('林婉蘭其實是失散多年的公主，最後嫁給了陳大山。', '林婉蘭後來死於兇手陳大山之手。', '許文清，年方三十，是殺人的兇手。')
const TOLD = /公主|嫁給|兇手|年方三十/
/** Some of a chapter; `n` so that each has its own. */
const talk = (n: number): string => p(...Array.from({ length: 12 }, (_, i) => `林婉蘭推門進來，看見許文清還坐在燈下，便說道：「雨下大了，今晚先別走。」這是${n}的第${i}次。`))
const chapter = (title: string, n: number, level = 2): string => `<h${level}>${title}</h${level}>${talk(n)}`
const [ONE, TWO] = [chapter('第一章 風', 1), chapter('第二章 雨', 2)]

const has = (left: string, n: number): boolean => left.includes(`這是${n}的第0次`) && left.includes(`這是${n}的第11次`)
/** That a book tells nothing of the end, and has its chapters. */
function tellsNothing(what: string, left: string[], chapters = [1, 2]): void {
  const all = left.join('')
  expect(TOLD.exec(all)?.[0], what).toBeUndefined()
  for (const n of chapters) expect(has(all, n), `${what}: chapter ${n}`).toBe(true)
}

describe('what a book has before its first chapter', () => {
  it('is no story, whatever the contents call it', () => {
    for (const label of ['風雪夜歸人', '風雪', '內容簡介', '人物', '人物設定', '作品相關', '各界好評', '楔子前的話', '給讀者的幾句閒話', '一部奇書的誕生', 'Cast of Characters'])
      tellsNothing(label, storyOf([`<h2>${label}</h2>${TELLS}`, ONE, TWO], [[label, 0], ['第一章 風', 1], ['第二章 雨', 2]]))
  })

  it('is no story where the contents leave it out, with a title and without', () => {
    for (const top of ['', '<h2>人物介紹</h2>', '<p>風雪</p>']) tellsNothing(top, storyOf([top + TELLS, ONE, TWO], [['第一章 風', 1], ['第二章 雨', 2]]))
  })

  it('is no story in the first chapter’s own file, when the contents name only the file', () => {
    for (const top of ['<h2>內容簡介</h2>', '<h2>人物介紹</h2>', '<p><b>內容簡介</b></p>', '<h1>風雪</h1>', '']) {
      tellsNothing(top, storyOf([top + TELLS + ONE, TWO], [['第一章 風', 0], ['第二章 雨', 1]]))
      tellsNothing(`${top}, the contents have only its number`, storyOf([top + TELLS + ONE, TWO], [['第一章', 0], ['第二章', 1]]))
      tellsNothing(`${top}, the first is listed by the book’s title`, storyOf([top + TELLS + ONE, TWO], [['風雪', 0], ['第二章 雨', 1]]))
      tellsNothing(`${top}, the chapter’s title is a line of its text`, storyOf([top + TELLS + p('第一章 風') + talk(1), TWO], [['第一章 風', 0], ['第二章 雨', 1]]))
    }
  })

  it('is no story in a book without contents', () => {
    tellsNothing('one file', storyOf([`<h2>內容簡介</h2>${TELLS}${ONE}${TWO}`], []))
    tellsNothing('one file, no title', storyOf([TELLS + ONE + TWO], []))
    tellsNothing('files', storyOf([`<h2>人物介紹</h2>${TELLS}`, ONE, TWO], []))
    tellsNothing('only the book’s title', storyOf([`<h2>人物介紹</h2>${TELLS}`, ONE, TWO], [['風雪', 0]]))
  })

  it('is no story when a list of the chapters stands before it', () => {
    const list = p('第一章 風', '第二章 雨')
    tellsNothing('a list', storyOf([list + TELLS, ONE, TWO], [['第一章 風', 1], ['第二章 雨', 2]]))
    tellsNothing('a list of parts as well', storyOf([p('第一卷 起', '第一章 風', '第二章 雨', '第二卷 落', '第三章 雪') + TELLS, ONE, TWO], [['第一章 風', 1], ['第二章 雨', 2]]))
    tellsNothing('a list in the one file there is', storyOf([`<h2>目錄</h2>${list}<h2>人物表</h2>${TELLS}${ONE}${TWO}`], []))
  })

  it('ends at the first chapter, whose title stands under its part’s, or twice', () => {
    for (const top of ['<h1>第一卷 起</h1><h2>第一章 風</h2>', '<h2>第一章 風</h2><p>第一章 風</p>', '<h1>第一卷</h1><h2>第一章</h2><p>第一章 風</p>'])
      tellsNothing(top, storyOf([TELLS, top + talk(1), TWO], [['風雪', 0], ['第一章 風', 1], ['第二章 雨', 2]]))
    tellsNothing('in one file', storyOf([TELLS + '<h1>第一卷 起</h1><h2>第一章 風</h2><p>第一章 風</p>' + talk(1) + TWO], []))
  })

  it('ends at a prologue, which is the story’s', () => {
    for (const label of ['楔子', '序章 黎明', '引子', '序幕', '上卷', '正文', 'Prologue']) {
      const left = storyOf([TELLS, chapter(label, 0), ONE, TWO], [['一些話', 0], [label, 1], ['第一章 風', 2], ['第二章 雨', 3]])
      tellsNothing(label, left, [0, 1, 2])
    }
  })

  it('is told by chapters that have a number and no unit', () => {
    const files = [TELLS, chapter('01 風', 1), chapter('02 雨', 2), chapter('03 雪', 3)]
    tellsNothing('01', storyOf(files, [['風雪', 0], ['01 風', 1], ['02 雨', 2], ['03 雪', 3]]), [1, 2, 3])
  })

  it('is the page with the book’s name, where the chapters have names', () => {
    const files = [TELLS, chapter('雨夜', 1), chapter('天明', 2), chapter('歸途', 3)]
    tellsNothing('the title page', storyOf(files, [['《風雪夜歸人》', 0], ['雨夜', 1], ['天明', 2], ['歸途', 3]]), [1, 2, 3])
    // (but not the story itself, with something after it)
    expect(has(storyOf([talk(1) + talk(1), chapter('番外 雨夜', 2)], [['風雪夜歸人', 0], ['番外 雨夜', 1]])[0], 1)).toBe(true)
  })

  it('is the page of a part as well', () => {
    const files = ['<h1>風起</h1>' + TELLS, ONE, TWO]
    tellsNothing('a part', storyOf([chapter('楔子', 0), ...files], [['楔子', 0], ['風起', 1], ['第一章 風', 2, { level: 2 }], ['第二章 雨', 3, { level: 2 }]]), [0, 1, 2])
  })

  it('is not half a collection of stories, one of which has chapters', () => {
    const left = storyOf([chapter('雨夜', 1), chapter('天明', 2), chapter('歸途', 3), chapter('第一章', 4), chapter('第二章', 5)], [['雨夜', 0], ['天明', 1], ['歸途', 2], ['長路', 3], ['第一章', 3, { level: 2 }], ['第二章', 4, { level: 2 }]])
    tellsNothing('a collection', left, [1, 2, 3, 4, 5])
    // (吶喊 has nine chapters in the middle of it, as high as its stories)
    const names = ['雨夜', '天明', '歸途', '長路', '第一章', '第二章', '第三章', '第四章', '第五章', '白光', '社戲']
    tellsNothing('chapters in the middle', storyOf(names.map((name, i) => chapter(name, i)), names.map((name, i) => [name, i])), names.map((_, i) => i))
  })

  it('stays the story’s where the chapters have names and one of them has parts with numbers', () => {
    const left = storyOf([chapter('雨夜', 1), chapter('天明', 2) + ONE, chapter('歸途', 3)], [['雨夜', 0], ['天明', 1], ['歸途', 2]])
    tellsNothing('names', left, [1, 2, 3])
  })
})

describe('what a line of a book says is no story', () => {
  const inChapter = (...lines: string[]): string[] => storyOf([`<h2>第一章 風</h2>${lines.join('\n')}`, TWO], [['第一章 風', 0], ['第二章 雨', 1]])

  it('is out to where the story is said to begin, or to a blank stretch', () => {
    for (const label of ['內容簡介：', '簡介', '【人物表】', '文案', '作者的話：', '人物簡介', '故事大綱：']) {
      tellsNothing(label, inChapter(p(label), TELLS, p('正文'), talk(1)))
      tellsNothing(`${label} …<hr/>`, inChapter(p(label), TELLS, '<hr/>', talk(1)))
      tellsNothing(`${label} …<p/>`, inChapter(p(label), '<p/>', TELLS, '<p>\u00a0</p>', talk(1)))
      tellsNothing(`${label} … with blanks in it`, inChapter(p(label), TELLS.replace('</p>', '</p><p/>'), '<br/><br/>', talk(1)))
    }
    tellsNothing('on the same line', inChapter(p('內容簡介：林婉蘭其實是失散多年的公主。'), TELLS, '<hr/>', talk(1)))
  })

  it('is out as far as a blurb goes when nothing says where it ends', () => {
    const long = Array.from({ length: 12 }, (_, i) => talk(10 + i)).join('')
    const [first] = storyOf([p('風雪', '內容簡介：') + TELLS + long], [['風雪', 0]])
    expect(TOLD.test(first)).toBe(false)
    expect(has(first, 21)).toBe(true)
  })

  it('is out under a heading to the next as high', () => {
    const left = storyOf([chapter('雨夜', 1, 1) + `<h2>人物介紹</h2><h3>林家</h3>${TELLS}` + chapter('天明', 2, 2)], [['雨夜', 0]])
    tellsNothing('a heading', left)
  })

  it('has a word to the readers at the end of a chapter, and not the chapter after one at its start', () => {
    for (const word of ['PS：下一章林婉蘭就要嫁給陳大山了。', 'ps：求月票！她是公主', '作者有話說：兇手是誰？', '求推薦票，兇手下一章揭曉', '題外話：兇手是他']) {
      tellsNothing(word, inChapter(talk(1), p(word, '林婉蘭是公主。')))
      tellsNothing(`${word} first`, inChapter(p(word), talk(1)))
    }
  })

  it('is only itself in a chapter further on, where a character has one too', () => {
    const files = [chapter('第一章 風', 1) + talk(3) + talk(4) + talk(5) + talk(6), '<h2>第二章 雨</h2>' + p('【簡介：此女是公主。】', '主角：她') + talk(2)]
    const left = storyOf(files, [['第一章 風', 0], ['第二章 雨', 1]])
    tellsNothing('a label', left)
  })

  it('is none of what people say, nor of what stands in a story', () => {
    const lines = ['「簡介。」', '人物', '他拿起筆，寫下了簡介。', '「作者的話，你也信？」', '後記', '說明', '林婉蘭介紹：這位是許文清。']
    const [left] = inChapter(talk(1), p(...lines), talk(3))
    for (const line of lines) expect(left).toContain(line)
  })

  it('takes no longer than it should, however a book is made', () => {
    const many = (line: string, n = 60_000): string => `<p>${line}</p>`.repeat(n)
    for (const line of ['內容簡介：', 'PS：好', '第一章 風', '簡介</p><p/><p>雨', '主角：她']) {
      const began = process.cpuUsage()
      storyOf([many(line)], [['第一章 風', 0], ['第二章 雨', 0]])
      // (most of it is this test's own parser)
      expect(workSince(began), line).toBeLessThan(6000)
    }
  })
})

describe('where a chapter starts in its file', () => {
  const at = (markup: string, label: string): string => {
    const doc = new DOMParser().parseFromString(`<html xmlns="http://www.w3.org/1999/xhtml"><body>${markup}</body></html>`, 'application/xhtml+xml')
    const plain = plainText(doc.getElementsByTagName('body')[0] as unknown as Element)
    return plain.text.slice(startsAt(plain, label)).split('\n')[0]
  }
  it('is the heading with its title, or with its number, or the line that is its title', () => {
    expect(at('<p>甲</p><h2>第二回　 風雪</h2>', '第二回 風雪')).toBe('第二回風雪')
    expect(at('<p>甲</p><h2>第二回</h2><h3>風雪</h3>', '第二回 風雪')).toBe('第二回')
    expect(at('<h1>紅樓夢</h1><h2>第二回：風雪</h2>', '第二回')).toBe('第二回：風雪')
    expect(at('<p>甲</p><p>風雪之夜</p><p>乙</p>', '風雪之夜')).toBe('風雪之夜')
    // (and its beginning when it has none of these)
    expect(at('<p>甲</p><p>風雪之夜他來了</p>', '風雪之夜')).toBe('甲')
  })
})
