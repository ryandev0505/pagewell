import { describe, expect, it } from 'vitest'
import { chineseAuthorName, classicByGutenberg, CHINESE_CLASSICS, gutenbergNumber, starterBooks } from '../src/renderer/src/lib/classics'

describe('Chinese classics on Project Gutenberg', () => {
  it('are found by the number in a Gutenberg identifier', () => {
    expect(gutenbergNumber('http://www.gutenberg.org/23962')).toBe(23962)
    expect(gutenbergNumber('https://www.gutenberg.org/ebooks/24264')).toBe(24264)
    expect(gutenbergNumber('urn:isbn:123')).toBeUndefined()
    expect(classicByGutenberg(23962)?.title).toEqual({ hant: '西遊記', hans: '西游记' })
  })

  it("give pinyin authors their Chinese names, in either name order", () => {
    expect(chineseAuthorName("Cheng'en Wu", 'hant')).toBe('吳承恩')
    expect(chineseAuthorName("Wu, Cheng'en", 'hans')).toBe('吴承恩')
    expect(chineseAuthorName('Xueqin Cao', 'hant')).toBe('曹雪芹')
    expect(chineseAuthorName('Lu Xun', 'hans')).toBe('鲁迅')
    expect(chineseAuthorName('Lewis Carroll', 'hant')).toBeUndefined()
    expect(chineseAuthorName('Anonymous', 'hant')).toBeUndefined()
  })

  it('head the books an empty library offers, in the characters of the interface', () => {
    expect(starterBooks('zh-TW').map((b) => b.title)).toEqual(['西遊記', '紅樓夢', '三國志演義', '水滸傳', '論語', '道德經'])
    expect(starterBooks('zh-CN')[0]).toMatchObject({ title: '西游记', author: '吴承恩', source: 'gutenberg:23962' })
  })

  it('give way to English classics under the English interface, each with where to get it', () => {
    const books = starterBooks('en')
    expect(books).toHaveLength(6)
    expect(books[0]).toMatchObject({
      kind: 'ebook',
      source: 'gutenberg:1342',
      title: 'Pride and Prejudice',
      author: 'Jane Austen',
      epubUrl: 'https://www.gutenberg.org/ebooks/1342.epub3.images',
      coverUrl: 'https://www.gutenberg.org/cache/epub/1342/pg1342.cover.medium.jpg'
    })
    expect(new Set(books.map((b) => b.source)).size).toBe(6)
    for (const book of books) expect(book.description).toBeTruthy()
  })

  it('list each book once, with both sets of characters', () => {
    const ids = CHINESE_CLASSICS.map((b) => b.gutenberg)
    expect(new Set(ids).size).toBe(ids.length)
    for (const book of CHINESE_CLASSICS) {
      expect(book.title.hant && book.title.hans && book.author.hant && book.author.hans).toBeTruthy()
    }
  })
})
