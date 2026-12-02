import { describe, expect, it } from 'vitest'
import { chineseAuthorName, classicByGutenberg, CHINESE_CLASSICS, gutenbergNumber } from '../src/renderer/src/lib/classics'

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

  it('list each book once, with both sets of characters', () => {
    const ids = CHINESE_CLASSICS.map((b) => b.gutenberg)
    expect(new Set(ids).size).toBe(ids.length)
    for (const book of CHINESE_CLASSICS) {
      expect(book.title.hant && book.title.hans && book.author.hant && book.author.hans).toBeTruthy()
    }
  })
})
