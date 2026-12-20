import * as OpenCC from 'opencc-js'
import { describe, expect, it } from 'vitest'
import { ownedCopy } from '../src/renderer/src/lib/catalog'
import { chineseAuthorName, classicByGutenberg, CHINESE_CLASSICS, classicStoreItems, gutenbergNumber, starterBooks } from '../src/renderer/src/lib/classics'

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
    expect(starterBooks('zh-TW').map((b) => b.title)).toEqual(['西遊記', '紅樓夢', '三國志演義', '水滸傳', '論語', '聊齋志異'])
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

  it('come in the order of the shelf: the four novels, then what a first minute and a student go to', () => {
    expect(CHINESE_CLASSICS.map((b) => b.title.hant)).toEqual([
      '西遊記', '紅樓夢', '三國志演義', '水滸傳', '論語', '聊齋志異', '孟子', '古文觀止', '世說新語', '浮生六記', '儒林外史', '老殘遊記',
      '朝花夕拾', '三俠五義', '東周列國志', '封神演義', '道德經', '孫子兵法', '鏡花緣', '史記', '詩經', '山海經'
    ])
    // the edition of 鏡花緣 without missing characters
    expect(classicByGutenberg(25377)?.title.hant).toBe('鏡花緣')
    // ...and a copy taken from the shelf before, as 23818, is still that classic: in Chinese, and
    // the one the shelf opens, not a second download
    expect(classicByGutenberg(23818)?.title.hant).toBe('鏡花緣')
    const shelved = classicStoreItems('hant').find((item) => item.title === '鏡花緣')!
    const taken = { id: 'b1', source: 'gutenberg:23818' }
    expect(ownedCopy(shelved, [{ id: 'b0', source: 'gutenberg:23962' }, taken])).toBe(taken)
    expect(ownedCopy(classicStoreItems('hant')[0], [taken])).toBeUndefined()
    expect(chineseAuthorName('Menglong Feng', 'hans')).toBe('冯梦龙')
  })

  it('say what each book is in both sets of characters, the one as the other', () => {
    const converted = OpenCC.Converter({ from: 'tw', to: 'cn' })
    /** The characters of a Simplified text that aren't OpenCC's for the Traditional one, but where both read as written. */
    const unlike = (hant: string, hans: string): string[] =>
      [...hans].filter((c, i) => c !== [...converted(hant)][i] && !(c === [...hant][i] && KEPT.has(c)))
    // (OpenCC writes 著 as 着 in 所著, "written by")
    const KEPT = new Set('著')
    for (const book of CHINESE_CLASSICS) {
      expect(book.about.hant, book.title.hant).toMatch(/^\p{Script=Han}.{6,30}。$/u)
      expect([...book.about.hans].length, book.title.hant).toBe([...book.about.hant].length)
      expect(unlike(book.about.hant, book.about.hans), book.title.hant).toEqual([])
      expect(unlike(book.title.hant, book.title.hans), book.title.hant).toEqual([])
      expect(unlike(book.author.hant, book.author.hans), book.title.hant).toEqual([])
    }
  })

  it('list each book once, with both sets of characters', () => {
    const ids = CHINESE_CLASSICS.map((b) => b.gutenberg)
    expect(new Set(ids).size).toBe(ids.length)
    for (const book of CHINESE_CLASSICS) {
      expect(book.title.hant && book.title.hans && book.author.hant && book.author.hans).toBeTruthy()
    }
  })
})
