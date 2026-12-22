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
    expect(found('İstanbul and İzmir', 'izmir')).toEqual([])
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

  it('halves no character', () => {
    const long = '𠮷'.repeat(200)
    const { excerpt } = excerptOf(long, 200, 202)
    expect(excerpt.replace(/𠮷/gu, '')).toBe('……')
  })
})
