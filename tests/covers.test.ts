import { describe, expect, it } from 'vitest'
import { coverDesign, hashString, isGeneratedGutenbergCover } from '../src/renderer/src/lib/covers'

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
