import { describe, expect, it } from 'vitest'
import { coverDesign, coverShifts, hashString, isGeneratedGutenbergCover } from '../src/renderer/src/lib/covers'
import { starterBooks } from '../src/renderer/src/lib/classics'

describe('drawn covers', () => {
  it('bind a Chinese title in thread with a title slip, any other in cloth', () => {
    expect(coverDesign('紅樓夢', '曹雪芹').kind).toBe('thread')
    expect(coverDesign('西游记').kind).toBe('thread')
    expect(coverDesign("Alice's Adventures in Wonderland", 'Lewis Carroll').kind).toBe('cloth')
  })

  it('look the same every time a book is imported', () => {
    expect(coverDesign('紅樓夢', '曹雪芹')).toEqual(coverDesign('紅樓夢', '曹雪芹'))
    expect(hashString('紅樓夢')).toBe(hashString('紅樓夢'))
    // and differ from book to book
    const grounds = new Set(['紅樓夢', '西遊記', '三國演義', '水滸傳', '儒林外史', '聊齋誌異'].map((t) => coverDesign(t).ground))
    expect(grounds.size).toBeGreaterThan(2)
  })

  it('never break a word: a long word makes the title smaller instead', () => {
    const short = coverDesign('Emma')
    const long = coverDesign('hongloumeng')
    const longer = coverDesign('Supercalifragilisticexpialidocious')
    expect(long.titleSize).toBeLessThanOrEqual(short.titleSize)
    expect(longer.titleSize).toBeLessThan(long.titleSize)
    // a word of n characters at about 0.6em each fits 52% of the cover's height (its width)
    const word = 'Extraordinarily'
    expect(coverDesign(`An ${word} Tale`).titleSize * word.length * 0.6).toBeLessThanOrEqual(52.01)
  })

  it('never look alike side by side, nor one apart', () => {
    const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
    const apart = (a: string, b: string): number => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]))
    // the welcome screen's rows of classics, in each set of characters, then a row of many
    const classics = (['zh-TW', 'zh-CN'] as const).map((language) => starterBooks(language).map(({ title, author }) => ({ title, author })))
    const many = Array.from({ length: 60 }, (_, i) => ({ title: `第${i}卷`, author: '' }))
    for (const row of [...classics, many]) {
      const shifts = coverShifts(row)
      const grounds = row.map((c, i) => coverDesign(c.title, c.author, shifts[i]).ground)
      // nor like the one before that
      for (let i = 1; i < grounds.length; i++) expect(apart(grounds[i], grounds[i - 1])).toBeGreaterThanOrEqual(56)
      for (let i = 2; i < grounds.length; i++) expect(apart(grounds[i], grounds[i - 2])).toBeGreaterThanOrEqual(56)
      // many keep their own colour
      expect(shifts.filter((s) => s === 0).length).toBeGreaterThan(row.length / 3)
    }
    // a book with a picture of its own stands between: the drawn ones on either side may match
    expect(coverShifts([{ title: '紅樓夢' }, null, { title: '紅樓夢' }])).toEqual([0, 0, 0])
    expect(coverShifts([{ title: '紅樓夢' }, { title: '紅樓夢' }])[1]).toBeGreaterThan(0)
  })

  it('set a long Chinese title in two columns on the slip', () => {
    expect(coverDesign('紅樓夢').lines).toBe(1)
    expect(coverDesign('三國志通俗演義嘉靖壬午本').lines).toBe(2)
  })
})

describe("Project Gutenberg's placeholder covers", () => {
  it("are told from a book's own cover by their file name", () => {
    const pg = 'http://www.gutenberg.org/23962'
    expect(isGeneratedGutenbergCover(pg, '2631482042015714055_23962-cover.png')).toBe(true)
    expect(isGeneratedGutenbergCover('http://www.gutenberg.org/11', '7981341119032183217_cover.jpg')).toBe(false)
    expect(isGeneratedGutenbergCover(pg, undefined)).toBe(false)
    // other publishers' covers are always their own
    expect(isGeneratedGutenbergCover('urn:isbn:9780000000000', '12_34-cover.png')).toBe(false)
  })
})
