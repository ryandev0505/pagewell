import { describe, expect, it } from 'vitest'
import { excerptOf, folded, placesOf } from '../src/renderer/src/lib/search-match'
import { loadOneForm } from '../src/renderer/src/reader/chinese'

/** What of the text is found, at each place. */
const found = (text: string, query: string): string[] => placesOf(text, query).map(([start, end]) => text.slice(start, end))

describe('words typed in the search', () => {
  it('are found whatever their case, and wherever they are', () => {
    expect(found('The Pequod, the PEQUOD', 'pequod')).toEqual(['Pequod', 'PEQUOD'])
    expect(found('aaaa', 'aa')).toHaveLength(3)
    expect(found('孫悟空和悟空', '悟空')).toEqual(['悟空', '悟空'])
    expect(found('ΟΔΥΣΣΕΥΣ Ὀδυσσεύς', 'οδυσσευς')).toEqual(['ΟΔΥΣΣΕΥΣ'])
    expect(found('the words', 'word s')).toEqual([])
    for (const nothing of ['', '  ', '\u00ad']) expect(found('any text', nothing)).toEqual([])
  })

  it('are found with a keyboard’s quotation marks and apostrophes for the book’s, and the other way', () => {
    expect(found('I don’t care, don\'t you?', "don't")).toEqual(['don’t', "don't"])
    expect(found("I don't care", 'don’t')).toEqual(["don't"])
    expect(found('“and what is the use”', '"and what')).toEqual(['“and what'])
    expect(found('他說：「不吃。」', '“不吃。”')).toEqual(['「不吃。」'])
    expect(found('Itʼs', "it's")).toEqual(['Itʼs'])
  })

  it('are found over the end of a line in the file, and over what is not seen', () => {
    expect(found('beginning to\n      get very\u00a0tired', 'to get very tired')).toEqual(['to\n      get very\u00a0tired'])
    expect(found('exam\u00adple, pro\u2060ject', 'example')).toEqual(['exam\u00adple'])
    expect(found('one two', 'one  two ')).toEqual(['one two'])
  })

  it('are placed right after letters that fold to more or fewer of them, or are of two halves', () => {
    expect(found('İstanbul and İzmir', 'izmir')).toEqual(['İzmir'])
    expect(found('ISPARTA', 'ısparta')).toEqual(['ISPARTA'])
    expect(found('İİ then Paris', 'paris')).toEqual(['Paris'])
    expect(found('𠮷野家的𠮷', '野家')).toEqual(['野家'])
    expect(found('𠮷野家的𠮷', '的𠮷')).toEqual(['的𠮷'])
  })

  it('takes no time in a long text without them', () => {
    const long = 'It was the best of times, it was the worst of times. '.repeat(40_000)
    expect(found(long, 'nowhere')).toEqual([])
    expect(placesOf(`${long}Nowhere`, 'nowhere')).toHaveLength(1)
    expect(folded('A  B')).toBe('a b')
  })
})

describe('Chinese in either set of characters', () => {
  it('is found when it is compared in one form, where it is in the text', async () => {
    const oneForm = await loadOneForm()
    const text = '寶玉听了，忙笑道：「裡面坐。」'
    for (const typed of ['寶玉聽了', '宝玉听了', '寶玉听了', '宝玉聽了']) expect(placesOf(text, typed, oneForm), typed).toEqual([[0, 4]])
    expect(placesOf(text, '里面坐', oneForm)).toEqual([[10, 13]])
    expect(placesOf(text, '寶玉聽了')).toEqual([])
  })
})

describe('Chinese in lines of a set length in the file', () => {
  const text = '取出遞与士隱．士\n隱接了看時，原來是“通靈\r\n寶玉”，\n　　兩邊又有一幅對聯'

  it('is found across the end of a line, whatever is typed', () => {
    expect(found(text, '士隱')).toEqual(['士隱', '士\n隱'])
    expect(found(text, '通靈寶玉')).toEqual(['通靈\r\n寶玉'])
    expect(found(text, '寶玉”，兩邊')).toEqual(['寶玉”，\n　　兩邊'])
    expect(found(text, '士 隱接')).toEqual(['士\n隱接'])
    expect(found('床前明月光　疑是地上霜', '光疑')).toEqual(['光　疑'])
    // (a quotation mark at an end of what is typed, as in the text)
    expect(found('「猫である』 『名前', 'である』 『')).toEqual(['である』 『'])
    expect(found('孩子\u200b\n們', '孩子們')).toEqual(['孩子\u200b\n們'])
    expect(found('他說：\n“靜。”\n他又說', '他說： “')).toEqual(['他說：\n“'])
    expect(found('他說：\n“靜。”\n他又說', '” 他又')).toEqual(['”\n他又'])
    // ...but words that have spaces keep them
    expect(found('서울에 갔다', '서울에갔다')).toEqual([])
    expect(found('read on\nthe page', 'onthe')).toEqual([])
    expect(found('用 Word 打字', '用Word')).toEqual([])
  })

  it('is found by characters that look like others, as a PDF can have them', () => {
    expect(found('⼀天，⽼太太', '老太太')).toEqual(['⽼太太'])
    expect(found('the ﬁrst oﬃce', 'office')).toEqual(['oﬃce'])
    expect(found('5 \u00b5m, 7 \u03bcm', '\u03bcm')).toEqual(['\u00b5m', '\u03bcm'])
    expect(found('the ﬁrst oﬃce', 'the first')).toEqual(['the ﬁrst'])
  })

  it('is quoted in one line, as the page has it', () => {
    const [start, end] = placesOf(text, '隱接了看')[0]
    expect(excerptOf(text, start, end)).toEqual({ excerpt: '取出遞与士隱．士隱接了看時，原來是“通靈寶玉”， 兩邊又有一幅對聯', matchIndex: 8, matchLength: 4 })
    const [from, to] = placesOf(text, '士隱接')[0]
    expect(excerptOf(text, from, to)).toMatchObject({ matchIndex: 7, matchLength: 3 })
  })
})

describe('what is quoted around words that were found', () => {
  it('is the whole of a short text, or some of a long one on each side', () => {
    expect(excerptOf('  From my\n grandfather Verus ', 5, 5 + 'm my\n grandfather'.length)).toEqual({ excerpt: 'From my grandfather Verus', matchIndex: 3, matchLength: 16 })
    const long = `${'before '.repeat(40)}HERE${' after'.repeat(40)}`
    const at = long.indexOf('HERE')
    const { excerpt, matchIndex, matchLength } = excerptOf(long, at, at + 4)
    expect(excerpt.slice(matchIndex, matchIndex + matchLength)).toBe('HERE')
    expect(excerpt).toMatch(/^….*before HERE after.*…$/)
    expect(excerpt.length).toBeLessThan(160)
    // (at either end there is nothing more)
    expect(excerptOf(long, 0, 6).excerpt).toMatch(/^before /)
  })

  it('keeps what joins letters, and pictures', () => {
    expect(excerptOf('او می\u200cخواهد 👨\u200d👩\u200d👧 so\u00adft', 0, 2).excerpt).toBe('او می\u200cخواهد 👨\u200d👩\u200d👧 soft')
  })

  it('halves no character, and no word', () => {
    const long = '𠮷'.repeat(200)
    const { excerpt } = excerptOf(long, 200, 202)
    expect(excerpt.replace(/𠮷/gu, '')).toBe('……')
    const words = 'extraordinary '.repeat(40)
    const quoted = excerptOf(words, 14 * 20, 14 * 20 + 13).excerpt
    expect(quoted).toMatch(/^…(extraordinary )+extraordinary…$/)
  })

  it('has the words in the three lines shown of it, in Chinese too', () => {
    const chinese = '話說天下大勢分久必合合久必分'.repeat(30)
    const at = chinese.indexOf('合久必分', 200)
    const { excerpt, matchIndex, matchLength } = excerptOf(chinese, at, at + 4)
    expect(excerpt.slice(matchIndex, matchIndex + matchLength)).toBe('合久必分')
    // (23 to a line)
    expect(matchIndex).toBeLessThan(2 * 23)
    expect(excerpt.length).toBeGreaterThan(3 * 23)
  })
})
