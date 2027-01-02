import { DOMParser } from '@xmldom/xmldom'
import { describe, expect, it } from 'vitest'
import { plainText } from '../src/renderer/src/reader/engine/plain-text'
import { type Entry, type ReadFile, signsOf, sortedOut, startsAt } from '../src/renderer/src/reader/engine/story-parts'
import { FRONTS, inParagraphs, PROLOGUES, told } from './story-fronts'
import { workSince } from './work'

type Toc = [label: string, file: number, level?: number][]

const plainOf = (markup: string): ReturnType<typeof plainText> => {
  const doc = new DOMParser().parseFromString(`<html xmlns="http://www.w3.org/1999/xhtml"><body>${markup}</body></html>`, 'application/xhtml+xml')
  return plainText(doc.getElementsByTagName('body')[0] as unknown as Element)
}

/** What is left of a book as its story, file by file: a list of its files' bodies, its contents, and what its files say of themselves. */
function storyOf(files: string[], toc: Toc, says: Partial<Pick<ReadFile, 'said' | 'linear'>>[] = []): string[] {
  const listed = toc.map(([label, spineIndex, level = 1]) => ({ label, target: '', level, spineIndex }))
  const read = files.map((markup, index) => {
    const plain = plainOf(markup)
    const entries = listed.filter((entry) => entry.spineIndex === index).map((entry) => ({ entry, at: 0, starts: startsAt(plain, entry.label) }))
    return { text: plain.text, apart: plain.headings, ...signsOf(plain), entries: entries.sort((a, b) => a.starts - b.starts), linear: true, ...says[index] }
  })
  return sortedOut(read, listed, TITLE).map(({ text, kind, headings }) => {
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
const PEOPLE = ['林婉蘭', '陳大山', '許文清']
const TITLE = '風雪夜歸人'
/** What only a blurb would say, in a few words. */
const TELLS = p('林婉蘭其實是失散多年的公主，最後嫁給了陳大山。', '林婉蘭後來死於兇手陳大山之手。', '許文清，年方三十，是殺人的兇手。')
const TOLD = /公主|嫁給|兇手|年方三十/
/** Some of a chapter; `n` so that each has its own. */
const talk = (n: number): string =>
  p(...Array.from({ length: 24 }, (_, i) => (i % 2 ? `屋裡靜了一會兒，林婉蘭把燈撥亮，又朝窗外看了看。這是${n}的第${i}次。` : `林婉蘭推門進來，看見許文清還坐在燈下，便說道：「雨下大了，今晚先別走。」這是${n}的第${i}次。`)))
const chapter = (title: string, n: number, level = 2): string => `<h${level}>${title}</h${level}>${talk(n)}`
const has = (left: string, n: number): boolean => left.includes(`這是${n}的第0次`) && left.includes(`這是${n}的第23次`)

const NUMBERED = ['第一章 風', '第二章 雨', '第三章 雪', '第四章 霜']
const NAMED = ['雨夜', '天明', '歸途', '舊信']
/** A book with something before its chapters, as the contents have it, or not. */
const bookWith = (front: string, label: string | undefined, names: string[]): string[] =>
  storyOf([front, ...names.map((name, i) => chapter(name, i + 1))], [...(label === undefined ? [] : [[label, 0] as [string, number]]), ...names.map((name, i): [string, number] => [name, i + 1])])

/** That a book tells nothing of the end, and has its chapters. */
function tellsNothing(what: string, left: string[], chapters: number[]): void {
  const all = left.join('')
  expect(TOLD.exec(all)?.[0], what).toBeUndefined()
  for (const n of chapters) expect(has(all, n), `${what}: chapter ${n}`).toBe(true)
}

describe('what stands before the first chapter', () => {
  const ALL = [1, 2, 3, 4]

  it('is no story, whoever wrote it and however it is called, in a book whose chapters have numbers or names', () => {
    for (const [name, words] of Object.entries(FRONTS)) {
      const text = inParagraphs(told(words, PEOPLE, TITLE))
      for (const names of [NUMBERED, NAMED]) {
        for (const [how, front, label] of [['listed', `<h2>${name}</h2>${text}`, name], ['listed without a heading', text, name], ['not listed', `<h2>${name}</h2>${text}`, undefined], ['a page with nothing said', text, undefined]] as const) {
          const left = bookWith(front, label, names)
          expect(left[0], `${name}, ${how}, before ${names[0]}`).toBe('')
          tellsNothing(`${name}, ${how}`, left, ALL)
        }
        // in the first chapter's own file, when the contents name only the file
        const inFile = storyOf([`<h2>${name}</h2>${text}${chapter(names[0], 1)}`, ...names.slice(1).map((n, i) => chapter(n, i + 2))], names.map((n, i) => [n, i]))
        expect(inFile[0], `${name}, in the file of ${names[0]}`).not.toContain(text.split('\n')[0].replace(/<\/?p>/g, '').slice(0, 20))
        tellsNothing(`${name}, in a file`, inFile, ALL)
      }
    }
  })

  it('is the story when it reads as the story does', () => {
    for (const [name, words] of Object.entries(PROLOGUES)) {
      // (a short one that isn't called so is as the teaser of a blurb is: it has to be as long as a chapter)
      const text = `<h2>${name}</h2>${inParagraphs(told(words, PEOPLE, TITLE)).repeat(name === '三年前' ? 2 : 1)}`
      for (const names of [NUMBERED, NAMED]) expect(bookWith(text, name, names)[0].length, `${name} before ${names[0]}`).toBeGreaterThan(200)
    }
    // (short, and hardly a word said in it: what it is called helps, and alone is not enough)
    const short = '林婉蘭在雪裡走了一整夜，沒有回頭。'.repeat(6)
    expect(bookWith(p(short, '「誰？」她問道，把門推開了一條縫。'), '楔子', NUMBERED)[0]).toContain('沒有回頭')
    expect(bookWith(p(short, '「誰？」她問道，把門推開了一條縫。'), '那一夜', NUMBERED)[0]).toBe('')
    expect(bookWith(p(short), '楔子', NUMBERED)[0]).toBe('')
    // (and one that the contents don't have)
    expect(has(bookWith(chapter('緣起', 0), undefined, NUMBERED)[0], 0)).toBe(true)
    for (const label of ['一個雨夜', '前奏', '十年前', 'Prologue', '00 風起']) for (const names of [NUMBERED, NAMED]) expect(has(bookWith(chapter(label, 0), label, names)[0], 0), label).toBe(true)
  })

  it('is no story when it is called an excerpt, though it reads as the story does', () => {
    for (const label of ['精彩片段', '精彩內容搶先看', '试读', '搶先讀', '內文試閱', '內文節錄', '內文片段', '書摘一', 'Excerpt']) {
      for (const names of [NUMBERED, NAMED]) {
        expect(bookWith(`<h2>${label}</h2>${talk(0)}`, label, names)[0], label).toBe('')
        expect(bookWith(talk(0), label, names)[0], label).toBe('')
      }
    }
  })

  it('is no story with no title of its own, though it reads as the story does, when the first chapter has a number', () => {
    for (const label of [undefined, TITLE, `${TITLE}（精校版）`, `【全集】${TITLE}`, `${TITLE} 某人著`]) {
      for (const front of label ? [talk(0), `<h1>${label}</h1>${talk(0)}`] : [talk(0)]) {
        const left = bookWith(front, label, NUMBERED)
        expect(left[0], label).toBe('')
        tellsNothing(`${label}`, left, ALL)
      }
    }
    tellsNothing('in one file', storyOf([TELLS + talk(0) + chapter('第一章 風', 1) + chapter('第二章 雨', 2)], []), [1, 2])
    // (and when each chapter has the book's name before its number)
    for (const names of [['第一章', '第二章', '第三章'], ['1', '2', '3'], ['（一）', '（二）', '（三）']]) {
      for (const label of [undefined, TITLE]) tellsNothing(names[0], bookWith(TELLS + talk(0) + TELLS, label, names.map((name) => TITLE + name)), [1, 2, 3])
      const files = [`<h2>夜訪</h2>${inParagraphs(told(FRONTS['夜訪'], PEOPLE, TITLE))}`, talk(1), talk(2), talk(3)]
      expect(storyOf(files, names.map((name, i) => [TITLE + name, i + 1]))[0], `${names[0]}, in the contents alone`).toBe('')
    }
    // (and so has the title page of the next book)
    const next = storyOf([chapter('第一章 風', 1), chapter('第二章 雨', 2), `<h1>${TITLE} 續集</h1>${talk(0)}`, chapter('第一章 雪', 3)], [['第一章 風', 0], ['第二章 雨', 1], [`${TITLE} 續集`, 2], ['第一章 雪', 3]])
    expect(next[2]).toBe('')
    // (where no chapter has a number it may be the first of them)
    expect(has(bookWith(talk(0), undefined, NAMED)[0], 0)).toBe(true)
    expect(bookWith(`<h2>${TITLE}</h2>${p('雪下了一整夜。')}${talk(0)}`, TITLE, NAMED)[0]).toContain('雪下了一整夜')
    for (const label of ['緣起', '雪']) expect(has(bookWith(talk(0), label, NUMBERED)[0], 0), label).toBe(true)
  })

  it('is no story with no title of its own, under a line that says what it is', () => {
    for (const line of ['文案：', '內容簡介', '【人物表】']) for (const label of [undefined, TITLE]) expect(bookWith(p('某人 著', line) + talk(0), label, NAMED)[0], `${line} ${label}`).toBe('')
    // (not one further on)
    expect(has(bookWith(talk(0) + p('目錄') + talk(5), undefined, NAMED)[0], 0)).toBe(true)
  })

  it('is told by the headings, when the contents name only the book and what stands round it', () => {
    const files = [`<h1>${TITLE}</h1>${p('某人 著')}`, `<h2>版權頁</h2>${p('某某出版社')}`, ...NAMED.map((name, i) => chapter(name, i + 1))]
    tellsNothing('the title and the copyright', storyOf(files, [[TITLE, 0], ['版權頁', 1]]), ALL)
    tellsNothing('the cover too', storyOf([p('封面'), ...files], [['封面', 0], [TITLE, 1], ['版權頁', 2]]), ALL)
    tellsNothing('the copyright and the contents', storyOf([...files, `<h2>目錄</h2>${p('雨夜')}`], [['版權頁', 1], ['目錄', 6]]), ALL)
  })

  it('is no story in a book half of whose chapters are short, with nobody who speaks', () => {
    const silent = p(...Array.from({ length: 11 }, (_, i) => `雪下了一整夜，鎮上一個人也沒有，連狗也不叫。這是第${i}次。`))
    for (const front of ['光陰', '那年冬天']) {
      const files = [inParagraphs(told(FRONTS[front], PEOPLE, TITLE)), silent, chapter('天明', 1), silent, chapter('舊信', 2), silent]
      expect(storyOf(files, [front, '雨夜', '天明', '歸途', '舊信', '白光'].map((name, i) => [name, i]))[0], front).toBe('')
    }
  })

  it('is no story after a prologue, in a book whose chapters have numbers', () => {
    for (const label of ['楔子', '十年前']) {
      const left = storyOf([chapter(label, 0), `<h2>一些話</h2>${TELLS}`, chapter('第一章 風', 1), chapter('第二章 雨', 2)], [[label, 0], ['一些話', 1], ['第一章 風', 2], ['第二章 雨', 3]])
      tellsNothing(label, left, [0, 1, 2])
    }
  })

  it('is told by the book’s own numbers, however they are written', () => {
    const ways = ['第一天 第二天 第三天', '第一案　無頭屍 第二案　密室 第三案　歸途', '一、風 二、雨 三、雪', '1 2 3', 'I II III', 'Ⅰ Ⅱ Ⅲ', '（一） （二） （三）', '01風 02雨 03雪', '#1 #2 #3', '甲 乙 丙', '☆、第一章 ☆、第二章 ☆、第三章', '卷一·第一章 卷一·第二章 卷二·第一章', '風雪夜歸人第一章 風雪夜歸人第二章', 'VIP章節第一章 VIP章節第二章', '第十章 第十一章 第十二章', 'Chapter1 Chapter2']
    for (const way of ways) {
      const names = way.split(' ')
      tellsNothing(way, bookWith(`<h2>一些話</h2>${TELLS}`, '一些話', names), names.map((_, i) => i + 1))
      // (with a first chapter in which nobody speaks: its number is enough, in the contents or over it)
      const silent = [TELLS, `<h2>${names[0]}</h2>${p(...Array.from({ length: 12 }, (_, i) => `雪下了一整夜，鎮上一個人也沒有。這是第${i}次。`))}`, ...names.slice(1).map((name, i) => chapter(name, i + 2))]
      for (const toc of [names.map((name, i): [string, number] => [name, i + 1]), []]) {
        const left = storyOf(silent, toc)
        expect(left[0], way).toBe('')
        expect(left[1].length, way).toBeGreaterThan(200)
      }
    }
  })

  it('is no story when a list of the chapters stands there as well', () => {
    for (const list of [p('第一章 風', '第二章 雨'), '<h2>第一章 風</h2><h2>第二章 雨</h2>', '<h1>第一卷</h1><h2>第一章 風</h2><h2>第二章 雨</h2><h1>第二卷</h1><h2>第三章 雪</h2>']) {
      tellsNothing(list, bookWith(list + TELLS, undefined, NUMBERED), ALL)
      tellsNothing(`${list}, no contents`, storyOf([list + TELLS, chapter('第一章 風', 1), chapter('第二章 雨', 2)], []), [1, 2])
    }
    for (const names of [['I', 'II', 'III'], ['甲', '乙', '丙']]) tellsNothing(names[0], bookWith(names.map((name) => `<h2>${name}</h2>`).join('') + TELLS, undefined, names), [1, 2, 3])
  })

  it('is no story in a book without contents', () => {
    const chapters = chapter('第一章 風', 1) + chapter('第二章 雨', 2)
    tellsNothing('one file', storyOf([`<h2>內容簡介</h2>${TELLS}${chapters}`], []), [1, 2])
    tellsNothing('one file, no title', storyOf([TELLS + chapters], []), [1, 2])
    tellsNothing('one file, names', storyOf([`<h2>一些話</h2>${TELLS}${chapter('雨夜', 1)}${chapter('天明', 2)}${chapter('歸途', 3)}`], []), [1, 2, 3])
    tellsNothing('files', storyOf([TELLS, chapter('雨夜', 1), chapter('天明', 2)], []), [1, 2])
    tellsNothing('only the book’s title', storyOf([`<h2>人物介紹</h2>${TELLS}`, chapter('第一章 風', 1), chapter('第二章 雨', 2)], [['風雪', 0]]), [1, 2])
    tellsNothing('files without a title', storyOf([TELLS, talk(1), talk(2), talk(3)], []), [1, 2, 3])
  })

  it('is a blurb in a text without chapters, and no more of it, in however many pieces it was taken in', () => {
    const piece = (n: number, text: string): string => `<h2>第 ${n} 部分</h2>${text}`
    const silent = p(...Array.from({ length: 30 }, (_, i) => `雪下了一整夜，鎮上一個人也沒有。這是第${i}次。`))
    for (const front of [TELLS, p('內容簡介：') + TELLS]) {
      // (somebody speaks in this one before it tells the end)
      for (const blurb of [front, p('「你是誰？」', '他們都叫她「小姐」。') + front]) {
        const one = storyOf([piece(1, blurb + talk(1) + talk(2))], [['第 1 部分', 0]])
        tellsNothing('one piece', one, [2])
        expect(one[0]).toContain('這是1的第5次')
        const left = storyOf([piece(1, blurb + talk(1)), piece(2, silent), piece(3, talk(3))], [['第 1 部分', 0], ['第 2 部分', 1], ['第 3 部分', 2]])
        tellsNothing('pieces', left, [3])
        expect(left[0]).toContain('這是1的第5次')
        expect(left[1]).toContain('這是第0次')
      }
    }
    // (no more than a few pages of a long one)
    const long = storyOf([piece(1, TELLS + Array.from({ length: 50 }, (_, n) => talk(n)).join(''))], [['第 1 部分', 0]])
    expect(has(long[0], 4)).toBe(true)
    // (正文: it is known where the story begins)
    tellsNothing('正文', storyOf([piece(1, p('「你是誰？」') + TELLS + p('正文') + talk(1))], [['第 1 部分', 0]]), [1])
  })

  it('is no story when its file says so, and is asked when its file says that it is', () => {
    const toc: Toc = [['一些話', 0], ...NUMBERED.map((name, i): [string, number] => [name, i + 1])]
    const chapters = NUMBERED.map((name, i) => chapter(name, i + 1))
    for (const [name, words] of Object.entries(FRONTS)) expect(storyOf([inParagraphs(told(words, PEOPLE, TITLE)), ...chapters], toc, toc.map(() => ({ said: 'story' })))[0], name).toBe('')
    expect(has(storyOf([talk(0), ...chapters], toc)[0], 0)).toBe(true)
    expect(storyOf([talk(0), ...chapters], toc, [{ said: 'other' }])[0]).toBe('')
    expect(storyOf([talk(0), ...chapters], toc, [{ linear: false }])[0]).toBe('')
    // (第一章, in a file that says it is a preface: made by a program)
    expect(has(storyOf([talk(0), ...chapters], toc, [{}, { said: 'other' }])[1], 1)).toBe(true)
  })

  it('ends at the first chapter, whose title stands under its part’s, or twice', () => {
    for (const top of ['<h1>第一卷 起</h1><h2>第一章 風</h2>', '<h2>第一章 風</h2><p>第一章 風</p>', '<h2>第一章</h2><h3>風</h3>', '<h1>第一卷</h1><h2>第一章</h2><p>第一章 風</p>'])
      tellsNothing(top, storyOf([TELLS, top + talk(1), chapter('第二章 雨', 2)], [['風雪', 0], ['第一章 風', 1], ['第二章 雨', 2]]), [1, 2])
  })

  it('leaves out no chapter of a book of stories, one of which has numbers', () => {
    const names = ['雨夜', '天明', '歸途', '長路', '第一章', '第二章', '第三章', '白光', '社戲']
    tellsNothing('chapters in the middle', storyOf(names.map(chapter), names.map((name, i) => [name, i])), names.map((_, i) => i))
    tellsNothing('chapters under one of them', storyOf(names.map(chapter), names.map((name, i) => [name, i, /^第/.test(name) ? 2 : 1])), names.map((_, i) => i))
  })
})

describe('what stands between the chapters', () => {
  /** The third chapter's place taken by something else. */
  const between = (label: string, text: string, names = NUMBERED): string[] => storyOf([chapter(names[0], 1), chapter(names[1], 2), `<h2>${label}</h2>${text}`, chapter(names[2], 3)], [[names[0], 0], [names[1], 1], [label, 2], [names[2], 3]])

  it('is no story when its title and its text say so', () => {
    for (const label of ['第二部 人物介紹', '第二部內容簡介', '卷二 人物表', '前情提要', '第一部 劇情回顧', '第二部導讀', '人物關係圖']) for (const names of [NUMBERED, NAMED]) tellsNothing(label, between(label, TELLS, names), [1, 2, 3])
    // (a heading for each of them)
    const list = storyOf([chapter('第一章 風', 1), `<h1>第二卷</h1><h2>人物介紹</h2>${['林婉蘭', '陳大山', '許文清'].map((name) => `<h3>${name}</h3>${TELLS}`).join('')}`, chapter('第二章 雨', 2)], [['第一章 風', 0], ['第二卷', 1], ['第二章 雨', 2, 2]])
    tellsNothing('a heading for each', list, [1, 2])
  })

  it('is no story on the page of a part’s title, or of the next book', () => {
    for (const [label, next, level] of [['第二卷', '第三章 雪', 2], ['第二卷 雲湧', '第三章 雪', 1], ['雲湧', '第三章 雪', 2], ['風雪夜歸人 續集', '第一章 雪', 1], ['風雪夜歸人 續集', '第一章 雪', 2]] as const)
      tellsNothing(`${label} ${level}`, storyOf([chapter('第一章 風', 1), chapter('第二章 雨', 2), `<h1>${label}</h1>${TELLS}`, chapter(next, 3)], [['第一章 風', 0], ['第二章 雨', 1], [label, 2], [next, 3, level]]), [1, 2, 3])
  })

  it('is the story when only its title says otherwise, or only its text', () => {
    for (const label of ['自我介紹', '最後的話', '家譜', '聲明', '目錄', '主角', '片段', '第三章 簡介']) for (const names of [NUMBERED, NAMED]) expect(has(between(label, talk(7), names).join(''), 7), label).toBe(true)
    // (short, and not in the book's numbering)
    for (const names of [NUMBERED, NAMED, ['I', 'II', 'III']]) expect(between('一個雨夜', p('雪下了一整夜。'), names)[2], names[0]).toContain('雪下了一整夜')
    // (第三章: its title says both)
    expect(between('第三章 簡介', p('雪下了一整夜。'), ['第一章', '第二章', '第四章'])[2]).toContain('雪下了一整夜')
    for (const label of ['番外 一封信', '風停了', '第三章 雪']) expect(between(label, p('親愛的讀者，這本書的作者死了。'.repeat(30)), NAMED)[2].length, label).toBeGreaterThan(300)
  })
})

describe('what a line of a book says is no story', () => {
  const inChapter = (...lines: string[]): string[] => storyOf([`<h2>第一章 風</h2>${lines.join('\n')}`, chapter('第二章 雨', 2)], [['第一章 風', 0], ['第二章 雨', 1]])

  it('is a blurb at the start of the story, to where somebody speaks or the story is said to begin', () => {
    for (const label of ['內容簡介：', '簡介', '【人物表】', '文案', '作者的話：', '人物簡介', '故事大綱：', '內容簡介：林婉蘭其實是公主。']) {
      tellsNothing(label, inChapter(p(label), TELLS, talk(1)), [1, 2])
      const left = inChapter(p(label), TELLS, p('正文', '雪下了一整夜。'), talk(1))
      tellsNothing(`${label} 正文`, left, [1, 2])
      expect(left[0]).toContain('雪下了一整夜')
    }
    // (a book without chapters, whose blurb has no title)
    tellsNothing('no chapters', storyOf([p(TITLE) + TELLS + talk(1)], [[TITLE, 0]]), [1])
  })

  it('takes out itself further on, and a list under it', () => {
    for (const line of ['目錄', '前言', '附錄', '人物表', '簡介', '年表', '版權所有', '主角：林婉蘭', 'PS：好', 'PS圖是許文清的專長。', '求票的人排成長龍。', '作者的話：好']) {
      const left = inChapter(talk(1), p(line), talk(5))
      tellsNothing(line, left, [1, 5, 2])
      expect(inChapter(talk(1), p(line, '雪下了一整夜。'), talk(5))[0], line).toContain('雪下了一整夜')
    }
    tellsNothing('a list', inChapter(talk(1), p('人物表', '林婉蘭：失散多年的公主', '陳大山——兇手', '許文清：嫁給他的人'), talk(5)), [1, 5, 2])
  })

  it('has the last words of a chapter with it in which nobody speaks: its author’s, or the blurb of the next part', () => {
    for (const line of ['第二部內容簡介：', '人物介紹', '【前情提要】']) tellsNothing(line, inChapter(talk(1), p(line), TELLS), [1, 2])
    for (const word of ['PS：下一章林婉蘭就要嫁給陳大山了。', 'ps.求月票！她是公主', '作者有話說：兇手是誰？', '求推薦票，兇手下一章揭曉', '題外話：兇手是他', '下章預告：她是公主。']) tellsNothing(word, inChapter(talk(1), p(word, '林婉蘭是公主。')), [1, 2])
  })

  it('is none of what people say', () => {
    const lines = ['「簡介。」', '他拿起筆，寫下了簡介。', '「作者的話，你也信？」', '許文清的推薦，她沒有收下。', '「求票的人：都在這裡。」']
    const [left] = inChapter(talk(1), p(...lines), talk(3))
    for (const line of lines) expect(left).toContain(line)
  })
})

describe('the parts of a book', () => {
  it('are told in time, however the book is made', () => {
    const many = (markup: string, n = 20_000): string => markup.repeat(n)
    const books = ['<p>內容簡介：</p>', '<p>PS：好</p>', '<h2>第一章 風</h2>', '<h1>一</h1><h2>二</h2><h3>三</h3>', '<p>簡介</p><p>雨</p>', '<p>主角：她</p>', '<h2>雨</h2><p>「</p>', `<p>${'一'.repeat(40)}</p>`, `<h3>${'第一'.repeat(20)}</h3>`, `<h2>${TITLE}</h2><p>文案：</p>`].map((markup) => plainOf(many(markup)))
    for (const plain of books) {
      const entriesOf = (label: (i: number) => string): Entry[] => Array.from({ length: 5000 }, (_, i) => ({ entry: { label: label(i), target: '', level: i % 3, spineIndex: 0 }, at: i, starts: i }))
      for (const listed of [[], entriesOf((i) => `第${i}章`), entriesOf(() => TITLE)]) {
        const began = process.cpuUsage()
        sortedOut([{ text: plain.text, apart: plain.headings, ...signsOf(plain), entries: listed, linear: true }], listed.map(({ entry }) => entry), TITLE)
        expect(workSince(began), plain.text.slice(0, 12)).toBeLessThan(1500)
      }
    }
  })
})

describe('where a chapter starts in its file', () => {
  const at = (markup: string, label: string): string => {
    const plain = plainOf(markup)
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
