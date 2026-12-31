import { describe, expect, it } from 'vitest'
import type { Annotation } from '../src/shared/types'
import { translate } from '../src/renderer/src/lib/i18n'
import { allNotes, notesMarkdown, notesText } from '../src/renderer/src/lib/notes-export'

const day = new Date(2026, 11, 13, 10).getTime()
const a = (id: string, extra: Partial<Annotation>): Annotation => ({ id, color: 'yellow', text: id, createdAt: day, updatedAt: day, ...extra })

const alice = {
  title: 'Alice’s Adventures in Wonderland',
  author: 'Lewis Carroll',
  annotations: [
    a('second', { text: 'Curiouser and curiouser!', chapter: 'Chapter II', progress: 0.2, color: 'blue', note: 'She forgot how to speak\ngood English.' }),
    a('first', { text: 'Down, down, down.\nWould the fall never come to an end?', chapter: 'Chapter I', progress: 0.1 }),
    a('third', { text: '# not a heading', chapter: 'Chapter II', progress: 0.25, color: 'underline' })
  ]
}

describe('exported highlights and notes', () => {
  it('in Markdown: title, author, chapter headings, each quote with its note, colour and date', () => {
    expect(notesMarkdown(alice, 'en')).toBe(
      [
        '# Alice’s Adventures in Wonderland',
        'Lewis Carroll',
        '## Chapter I',
        '> Down, down, down.  \n> Would the fall never come to an end?',
        '*Yellow · December 13, 2026*',
        '## Chapter II',
        '> Curiouser and curiouser!',
        '**Note**: She forgot how to speak  \ngood English.',
        '*Blue · December 13, 2026*',
        '> \\# not a heading',
        '*Underline · December 13, 2026*'
      ].join('\n\n') + '\n'
    )
  })

  it('in plain text, in the words of the interface', () => {
    const text = notesText({ title: '西遊記', author: '吳承恩', annotations: [a('x', { text: '花果山', chapter: '第一回', note: '美猴王', page: 3, color: 'green' })] }, 'zh-TW')
    expect(text).toBe('西遊記\n吳承恩\n\n【第一回】\n\n「花果山」\n筆記：美猴王\n綠色 · 2026年12月13日 · 第 3 頁\n')
  })

  it('for every book: one file, a section for each book with notes', () => {
    const md = allNotes([alice, { title: 'Empty', annotations: [] }, { title: '紅樓夢', annotations: [a('q', { text: '假作真時真亦假' })] }], 'zh-TW', 'md', day)
    expect(md.startsWith('# 我的畫線與筆記\n\n*2026年12月13日 從頁頁匯出*\n')).toBe(true)
    expect(md).toContain('## Alice’s Adventures in Wonderland')
    expect(md).toContain('### Chapter I')
    expect(md).toContain('## 紅樓夢\n\n> 假作真時真亦假')
    expect(md).not.toContain('Empty')
    const txt = allNotes([alice], 'en', 'txt', day)
    expect(txt).toContain('My highlights and notes\nExported from Pagewell on December 13, 2026')
    expect(txt).toContain('“Curiouser and curiouser!”\nNote: She forgot how to speak\ngood English.\nBlue · December 13, 2026')
  })

  it('follow the book, not the order they were made in (book-order.ts), in either format', () => {
    // (made from the foot of a page up, all of them as far into the book)
    const annotations = [60, 20, 5].map((at) => a(`letter ${at}`, { cfi: `epubcfi(/6/4!/4/2,/1:${at},/1:${at + 9})`, progress: 0.2 }))
    for (const text of [notesMarkdown({ title: 'x', annotations }, 'en'), notesText({ title: 'x', annotations }, 'en')]) {
      expect(text.match(/letter \d+/g)).toEqual(['letter 5', 'letter 20', 'letter 60'])
    }
  })
})
