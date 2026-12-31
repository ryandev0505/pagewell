import { describe, expect, it } from 'vitest'
import type { BookRecord, Collection } from '../src/shared/types'
import { booksForSection, homeShelves, kindsIn, lastReadDay, progressLabel } from '../src/renderer/src/library/filter'
import type { BookKind } from '../src/renderer/src/library/filter'
import { loadOneForm } from '../src/renderer/src/reader/chinese'

let n = 0
function book(p: Partial<BookRecord>): BookRecord {
  n++
  return {
    id: p.id ?? `b${n}`,
    title: `Book ${n}`,
    author: '',
    format: 'epub',
    fileName: 'x.epub',
    fileSize: 1,
    hash: `h${n}`,
    addedAt: n,
    progress: 0,
    finished: false,
    wantToRead: false,
    hasCover: false,
    coverVersion: 0,
    metadataReady: true,
    order: n,
    ...p
  }
}

const books = [
  book({ id: 'a', title: 'Zebra', author: 'Bob', addedAt: 1, lastOpenedAt: 50, progress: 0.3 }),
  book({ id: 'b', title: 'apricot', author: 'Alice', addedAt: 2, format: 'pdf', wantToRead: true }),
  book({ id: 'c', title: '三國演義', author: '羅貫中', addedAt: 3, finished: true, finishedAt: 9 }),
  book({ id: 'd', title: 'Mango', author: '', addedAt: 4, format: 'txt', order: -5 })
]
/** Where a part stands among its siblings: 上 and 前 first, 中, then 下, 後 and 后. */
const order = (title: string): number => (/[上前]/.test(title.slice(-3)) ? 1 : /中/.test(title.slice(-3)) ? 2 : 3)
const collections: Collection[] = [{ id: 'col', name: 'C', bookIds: ['d', 'a'], createdAt: 0 }]

describe('booksForSection', () => {
  it('filters sections', () => {
    const ids = (s: Parameters<typeof booksForSection>[2]): string[] =>
      booksForSection(books, collections, s, '', 'title', 'en').map((b) => b.id)
    expect(ids('all')).toHaveLength(4)
    expect(ids('want')).toEqual(['b'])
    expect(ids('finished')).toEqual(['c'])
    expect(ids('collection:col').sort()).toEqual(['a', 'd'])
  })

  it('finds a title as it is typed: a keyboard’s apostrophe, either kind of Chinese characters', async () => {
    const shelf = [book({ id: 'alice', title: 'Alice’s  Adventures' }), book({ id: '三体', title: '三体', author: '刘慈欣' }), book({ id: '紅樓夢', title: '紅樓夢', author: '曹雪芹' })]
    const oneForm = await loadOneForm()
    const find = (query: string, simplified = true): string[] => booksForSection(shelf, [], 'all', query, 'title', 'en', undefined, simplified ? oneForm : undefined).map((b) => b.id)
    expect(find("alice's adv")).toEqual(['alice'])
    expect(find('三體')).toEqual(['三体'])
    expect(find('劉慈欣')).toEqual(['三体'])
    expect(find('红楼梦')).toEqual(['紅樓夢'])
    expect(find('西遊記')).toEqual([])
    // nothing that can be seen: no title
    expect(find('\u00ad')).toEqual([])
    // (until the characters are loaded, as the title has it)
    expect(find('三体', false)).toEqual(['三体'])
    expect(find('三體', false)).toEqual([])
  })

  describe('finds every word typed, in any order, in the title or the author', () => {
    const shelf = [
      ['1Q84 Book 1', '村上春樹'],
      ['海邊的卡夫卡', '村上春樹'],
      ['Kafka on the Shore', 'Haruki Murakami'],
      ['哈利波特(2)', 'J. K. Rowling'],
      ['The Casual Vacancy', 'J.K. Rowling'],
      ['Cien años de soledad', 'Gabriel García Márquez'],
      ['Atemschaukel', 'Müller, Herta'],
      ['L’Étranger', 'Albert Camus'],
      ['étranger, L’', 'Camus, Albert'],
      ['Catch-22', 'Joseph Heller'],
      ['Snømannen', 'Jo Nesbø'],
      ['Straße', 'Stanisław Lem'],
      ['ＡＢＣ 全形書名', '全形作者'],
      ['射鵰英雄傳（一）', '金庸'],
      ['百年孤寂', '加布列‧賈西亞‧馬奎斯'],
      ['À rebours', 'J.-K. Huysmans'],
      ['C++ & <script>', 'A&B'],
      ['The Art of Heat', 'Ebo Okri'],
      ['ガラスの街', '村上かつら']
    ].map(([title, author]) => book({ id: title, title, author }))
    const find = (query: string, oneForm?: (text: string) => string): string[] =>
      booksForSection(shelf, [], 'all', query, 'title', 'en', undefined, oneForm).map((b) => b.title)

    it.each([
      ['村上 1Q84', ['1Q84 Book 1']],
      ['1Q84 村上春樹', ['1Q84 Book 1']],
      ['海邊 卡夫卡', ['海邊的卡夫卡']],
      ['海邊　卡夫卡', ['海邊的卡夫卡']],
      ['Murakami Haruki', ['Kafka on the Shore']],
      ['Murakami, Haruki', ['Kafka on the Shore']],
      ['murakami shore kafka', ['Kafka on the Shore']],
      ['射鵰 一', ['射鵰英雄傳（一）']],
      ['《海邊的卡夫卡》', ['海邊的卡夫卡']],
      ['Murakami 1Q84', []],
      ['murakami the zzz', []]
    ])('%s', (typed, titles) => expect(find(typed)).toEqual(titles))

    it.each([
      ['Marquez', ['Cien años de soledad']],
      ['márquez anos', ['Cien años de soledad']],
      ['Muller', ['Atemschaukel']],
      ['Herta Müller', ['Atemschaukel']],
      ['nesbo', ['Snømannen']],
      ['STRASSE stanislaw', ['Straße']],
      ['abc 全形', ['ＡＢＣ 全形書名']],
      ['ｎｅｓｂｏ', ['Snømannen']]
    ])('whatever its accents, its case and its width: %s', (typed, titles) => expect(find(typed)).toEqual(titles))

    it.each(['JK Rowling', 'J.K. Rowling', 'J. K. Rowling', 'j k rowling', 'Rowling, J.K.', 'Rowling JK', 'J. K. R', 'J K', 'J.K.'])(
      'with initials however they are written: %s',
      (typed) => expect(find(typed)).toEqual(expect.arrayContaining(['The Casual Vacancy', '哈利波特(2)']))
    )

    it('...and those of no one else', () => {
      expect(find('JK Rowling')).toHaveLength(2)
      expect(find('J. K. Rowling')).toHaveLength(2)
      expect(find('JK Huysmans')).toEqual(['À rebours'])
    })

    it.each([
      ['letranger', ['L’Étranger']],
      ["l'etranger", ['L’Étranger']],
      ['l´étranger', ['L’Étranger']],
      ['etranger camus', ['étranger, L’', 'L’Étranger']],
      ['catch 22', ['Catch-22']],
      ['catch22', ['Catch-22']],
      ['catch-22', ['Catch-22']],
      ['賈西亞馬奎斯', ['百年孤寂']],
      ['賈西亞·馬奎斯', ['百年孤寂']],
      ['馬奎斯 孤寂', ['百年孤寂']]
    ])('with or without its apostrophe, hyphen or dot: %s', (typed, titles) => expect(find(typed)).toEqual(titles))

    it('and what is typed with a hyphen in a title that has a space, or an apostrophe before one', () => {
      const more = [book({ title: 'Catch 22' }), book({ title: 'The Book Thief' }), book({ title: 'L’ Étranger' })]
      const titles = (query: string): string[] => booksForSection(more, [], 'all', query, 'title', 'en').map((b) => b.title)
      expect(titles('catch-22')).toEqual(['Catch 22'])
      expect(titles("l'étranger")).toEqual(['L’ Étranger'])
      // (not the end of one word with the next)
      expect(titles('e-book')).toEqual([])
    })

    it('but not letters of two words, other kana, or nothing at all', () => {
      expect(find('heartof')).toEqual([])
      expect(find('カラス')).toEqual([])
      expect(find('ガラス')).toEqual(['ガラスの街'])
      for (const typed of ['-', '—', "'", '…', '¿']) expect(find(typed), typed).not.toHaveLength(shelf.length)
      expect(find('C++')).toEqual(['C++ & <script>'])
      expect(find('A&B')[0]).toBe('C++ & <script>')
    })

    it('in either kind of Chinese characters', async () => {
      const oneForm = await loadOneForm()
      expect(find('村上春树 1q84', oneForm)).toEqual(['1Q84 Book 1'])
      expect(find('海边 卡夫卡', oneForm)).toEqual(['海邊的卡夫卡'])
      expect(find('射雕 一', oneForm)).toEqual(['射鵰英雄傳（一）'])
    })

    it('with the books that have it all as typed first, each lot in its order', () => {
      const war = ['And War Came, and Peace', 'Peace and War', 'War and Peace', 'War and Peace II'].map((title) => book({ title }))
      expect(booksForSection(war, [], 'all', 'war and peace', 'title', 'en').map((b) => b.title)).toEqual([
        'War and Peace',
        'War and Peace II',
        'And War Came, and Peace',
        'Peace and War'
      ])
      // its dots and accents are part of what is typed
      const short = ['A Secret History', 'Dr. No', 'Children of Men', 'E.T. the Extra-Terrestrial', 'L’été'].map((title) => book({ title }))
      const first = (query: string): string => booksForSection(short, [], 'all', query, 'title', 'en')[0].title
      expect(['E.T.', 'Dr.', 'été'].map(first)).toEqual(['E.T. the Extra-Terrestrial', 'Dr. No', 'L’été'])
    })
  })

  it('filters All by kind: books to read, audiobooks, PDFs', () => {
    const ids = (kind: BookKind): string[] => booksForSection(books, collections, 'all', '', 'title', 'en', kind).map((b) => b.id)
    expect(ids('pdfs')).toEqual(['b'])
    expect(ids('books').sort()).toEqual(['a', 'c', 'd'])
    expect(ids('audiobooks')).toEqual([])
    // the filters offered are the kinds the library has, in their order
    expect(kindsIn(books)).toEqual(['books', 'pdfs'])
    expect(kindsIn([books[1]])).toEqual(['pdfs'])
    // a comic is a kind of its own, an FB2 a book to read
    expect(kindsIn([book({ format: 'comic' }), book({ format: 'fb2' }), books[1]])).toEqual(['books', 'comics', 'pdfs'])
  })

  it('keeps collection order when sorting manually', () => {
    expect(booksForSection(books, collections, 'collection:col', '', 'manual').map((b) => b.id)).toEqual(['d', 'a'])
  })

  it('sorts by recent, title, author and manual order', () => {
    expect(booksForSection(books, [], 'all', '', 'recent').map((b) => b.id)[0]).toBe('a')
    expect(
      booksForSection(books, [], 'all', '', 'title', 'en')
        .map((b) => b.title)
        .slice(0, 3)
    ).toEqual(['apricot', 'Mango', 'Zebra'])
    const byAuthor = booksForSection(books, [], 'all', '', 'author', 'en').map((b) => b.id)
    expect(byAuthor.slice(0, 2)).toEqual(['b', 'a'])
    expect(byAuthor[byAuthor.length - 1]).toBe('d') // unknown author last
    expect(booksForSection(books, [], 'all', '', 'manual').map((b) => b.id)[0]).toBe('d')
  })

  it('sorts the parts of a book in two or three as they are read: 上中下, 前後, in every language', () => {
    const parts = [
      ['西遊記（下）', '西遊記（上）', '西遊記（中）'],
      ['水滸傳 下卷', '水滸傳 上卷'],
      ['銀河英雄傳說 後篇', '銀河英雄傳說 前篇'],
      ['银河英雄传说 后篇', '银河英雄传说 前篇'],
      ['紅樓夢 卷下', '紅樓夢 卷中', '紅樓夢 卷上'],
      ['三體 下冊', '三體 中冊', '三體 上冊']
    ]
    for (const locale of ['zh-Hant', 'zh-Hans', 'en']) {
      for (const titles of parts) {
        const sorted = booksForSection(titles.map((title) => book({ title })), [], 'all', '', 'title', locale).map((b) => b.title)
        expect(sorted, `${locale}: ${titles.join(' ')}`).toEqual([...titles].sort((a, b) => order(a) - order(b)))
      }
      // a part before a space, a bracket or other punctuation
      for (const titles of [
        ['三國演義 下 (中文版)', '三國演義 上 (中文版)'],
        ['上・下巻 下', '上・下巻 上'],
        ['史記【下】', '史記【上】']
      ]) {
        const sorted = booksForSection(titles.map((title) => book({ title })), [], 'all', '', 'title', locale).map((b) => b.title)
        expect(sorted, `${locale}: ${titles.join(' ')}`).toEqual([...titles].reverse())
      }
      // ...by author too, and words that only begin with such a character keep their places
      const byAuthor = booksForSection(['三體 下冊', '三體 上冊'].map((title) => book({ title, author: '劉慈欣' })), [], 'all', '', 'author', locale)
      expect(byAuthor.map((b) => b.title), locale).toEqual(['三體 上冊', '三體 下冊'])
      const words = ['上海灘', '中國通史', '下一站', '前言', '後記', '中の人', '上を向いて歩こう', '前ぶれ', '下町ロケット', '上a']
      const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
      expect(booksForSection(words.map((title) => book({ title })), [], 'all', '', 'title', locale).map((b) => b.title), locale).toEqual([...words].sort(collator.compare))
    }
  })

  it('searches title and author case-insensitively', () => {
    expect(booksForSection(books, [], 'all', 'APRI', 'title').map((b) => b.id)).toEqual(['b'])
    expect(booksForSection(books, [], 'all', '羅貫', 'title').map((b) => b.id)).toEqual(['c'])
    expect(booksForSection(books, [], 'all', 'zzz', 'title')).toEqual([])
  })
})

describe('home shelves & labels', () => {
  it('builds continue-reading from opened, unfinished books', () => {
    const shelves = homeShelves(books)
    expect(shelves.continueReading.map((b) => b.id)).toEqual(['a'])
    expect(shelves.wantToRead.map((b) => b.id)).toEqual(['b'])
    expect(shelves.recentlyAdded[0].id).toBe('d')
    expect(shelves.finished.map((b) => b.id)).toEqual(['c'])
  })

  it('leave a book opened but not yet read out of continue-reading', () => {
    const opened = book({ id: 'e', lastOpenedAt: 99, progress: 0 })
    expect(homeShelves([...books, opened]).continueReading.map((b) => b.id)).toEqual(['a'])
  })

  it('puts each book on one shelf only', () => {
    const reading = book({ id: 'r', lastOpenedAt: 60, progress: 0.004, addedAt: 50 })
    const wantedAndReading = book({ id: 'w', lastOpenedAt: 40, progress: 0.2, wantToRead: true, addedAt: 40 })
    const shelves = homeShelves([...books, reading, wantedAndReading])
    const all = [...shelves.continueReading, ...shelves.wantToRead, ...shelves.recentlyAdded, ...shelves.finished].map((b) => b.id)
    expect(new Set(all).size).toBe(all.length)
    expect(shelves.continueReading.map((b) => b.id)).toEqual(['r', 'a', 'w'])
    expect(shelves.recentlyAdded.map((b) => b.id)).toEqual(['d'])
  })

  it('formats progress', () => {
    expect(progressLabel(books[0])).toBe('30%')
    expect(progressLabel(books[1])).toBeNull()
    // begun is at least 1%, everywhere the progress shows
    expect(progressLabel(book({ lastOpenedAt: 5, progress: 0.004 }))).toBe('1%')
    expect(progressLabel(book({ lastOpenedAt: 5, progress: 0 }))).toBe('0%')
    expect(progressLabel(book({ lastOpenedAt: 5, progress: 1 }))).toBe('100%')
  })

  it('says when a book was last read in words for the last week', () => {
    const now = new Date(2026, 11, 2, 21, 0).getTime()
    const at = (days: number, hour = 9): number => new Date(2026, 11, 2 - days, hour).getTime()
    expect(lastReadDay(at(0), now)).toEqual({ key: 'today' })
    expect(lastReadDay(at(1, 23), now)).toEqual({ key: 'yesterday' })
    expect(lastReadDay(at(5), now)).toEqual({ key: 'daysAgo', n: 5 })
    expect(lastReadDay(at(30), now)).toEqual({ key: 'date', date: at(30) })
  })
})
