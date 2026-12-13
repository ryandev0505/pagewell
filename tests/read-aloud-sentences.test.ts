import { describe, expect, it } from 'vitest'
import { joinPieces, LONGEST_SENTENCE, splitSentences } from '../src/renderer/src/reader/read-aloud/sentences'

/** The sentences of a text, as strings. */
function sentences(text: string): string[] {
  return splitSentences(text).map((s) => text.slice(s.start, s.end))
}

describe('read aloud: sentences', () => {
  it('ends Chinese sentences after 。！？；… and keeps closing marks with them', () => {
    expect(sentences('混沌未分天地亂，茫茫渺渺無人見。自從盤古破鴻濛，開闢從茲清濁辨。')).toEqual([
      '混沌未分天地亂，茫茫渺渺無人見。',
      '自從盤古破鴻濛，開闢從茲清濁辨。'
    ])
    expect(sentences('行者道：「師父，你看！」三藏道：「是甚麼？」')).toEqual(['行者道：「師父，你看！」', '三藏道：「是甚麼？」'])
    expect(sentences('他說『好啊。』（真的嗎？）然後走了；天黑了')).toEqual(['他說『好啊。』', '（真的嗎？）', '然後走了；', '天黑了'])
    expect(sentences('我……我不知道。')).toEqual(['我……', '我不知道。'])
    expect(sentences('真的嗎？！他問。')).toEqual(['真的嗎？！', '他問。'])
    // the small semicolon of Project Gutenberg's older Chinese texts
    expect(sentences('寅不通光，而卯則日出﹔辰時食後，而巳則挨排。')).toEqual(['寅不通光，而卯則日出﹔', '辰時食後，而巳則挨排。'])
  })

  it('keeps a sentence whole when a comma follows the mark', () => {
    expect(sentences('「好。」，他說。')).toEqual(['「好。」，他說。'])
  })

  it('ends a Chinese sentence at a half-width ! or ? that Chinese text follows', () => {
    expect(sentences('什麼?他問。')).toEqual(['什麼?', '他問。'])
    expect(sentences('第3.5章結束。')).toEqual(['第3.5章結束。'])
  })

  it('ends English sentences after . ! ? and a space', () => {
    expect(sentences('Alice was beginning to get very tired. She had peeped into the book! Was it any use? No.')).toEqual([
      'Alice was beginning to get very tired.',
      'She had peeped into the book!',
      'Was it any use?',
      'No.'
    ])
    expect(sentences('“Oh dear! Oh dear! I shall be late!” said the Rabbit. Then it ran.')).toEqual([
      '“Oh dear!',
      'Oh dear!',
      'I shall be late!” said the Rabbit.',
      'Then it ran.'
    ])
    expect(sentences('He said "Stop." "Why?" she asked.')).toEqual(['He said "Stop."', '"Why?" she asked.'])
  })

  it('does not end a sentence after Mr. Mrs. Dr. St. e.g. i.e. or an initial', () => {
    expect(sentences('Mr. and Mrs. Dursley met Dr. Watson at St. Paul’s. They left.')).toEqual([
      'Mr. and Mrs. Dursley met Dr. Watson at St. Paul’s.',
      'They left.'
    ])
    expect(sentences('Some fruit, e.g. apples, i.e. the red ones. Fine.')).toEqual(['Some fruit, e.g. apples, i.e. the red ones.', 'Fine.'])
    expect(sentences('The Hobbit is by J. R. R. Tolkien. It is long.')).toEqual(['The Hobbit is by J. R. R. Tolkien.', 'It is long.'])
    expect(sentences('He came from the U.S. Army camp.')).toEqual(['He came from the U.S. Army camp.'])
  })

  it('ends a sentence after "I." that follows a word in small letters', () => {
    expect(sentences('She was taller than I. Then she left.')).toEqual(['She was taller than I.', 'Then she left.'])
  })

  it('reads numbers, web addresses and ellipses inside a sentence as one', () => {
    expect(sentences('It cost 3.50 dollars at www.example.com today.')).toEqual(['It cost 3.50 dollars at www.example.com today.'])
    expect(sentences('Wait... what was that? Well... Then go.')).toEqual(['Wait... what was that?', 'Well...', 'Then go.'])
  })

  it('leaves out white space and stretches with nothing to read', () => {
    expect(splitSentences('  Hello there.  ')).toEqual([{ start: 2, end: 14 }])
    expect(sentences('* * *')).toEqual([])
    expect(sentences('——')).toEqual([])
    expect(sentences('')).toEqual([])
    expect(sentences('第一回')).toEqual(['第一回'])
  })
})

describe('read aloud: sentences too long to speak at once', () => {
  /** Every piece is at most the longest, and together they hold all the text but white space. */
  function check(text: string): string[] {
    const pieces = sentences(text)
    for (const piece of pieces) expect(piece.length).toBeLessThanOrEqual(LONGEST_SENTENCE)
    expect(pieces.join('').replace(/\s/g, '')).toBe(text.replace(/\s/g, ''))
    return pieces
  }

  it('cuts classical Chinese with no stops where it must', () => {
    // longer than Chromium speaks at once
    const text = '天地玄黃宇宙洪荒日月盈昃辰宿列張'.repeat(2100)
    expect(text.length).toBeGreaterThan(32767)
    const pieces = check(text)
    expect(pieces.length).toBeGreaterThanOrEqual(text.length / LONGEST_SENTENCE)
  })

  it('cuts after a comma when there is one', () => {
    const clause = '話說天下大勢分久必合合久必分周末七國分爭，'
    const pieces = check(clause.repeat(60))
    for (const piece of pieces.slice(0, -1)) expect(piece.endsWith('，')).toBe(true)
  })

  it('cuts English at a space, never inside a word', () => {
    const text = Array.from({ length: 200 }, (_, i) => `word${i}`).join(' ')
    const pieces = check(text)
    expect(pieces.length).toBeGreaterThan(1)
    for (const piece of pieces) expect(piece).toMatch(/^word\d+( word\d+)*$/)
  })

  it('keeps a character beyond the first 65,536 whole', () => {
    const pieces = check('𠀀'.repeat(500))
    for (const piece of pieces) expect(piece).not.toMatch(/^[\udc00-\udfff]|[\ud800-\udbff]$/)
  })

  it('leaves a sentence of a usual length alone', () => {
    const long = `${'Alice was beginning to get very tired of sitting by her sister on the bank, '.repeat(4)}and so on.`
    expect(long.length).toBeLessThan(LONGEST_SENTENCE)
    expect(sentences(long)).toEqual([long])
  })
})

describe('read aloud: the text of a block', () => {
  it('collapses white space and keeps where each character came from', () => {
    const joined = joinPieces(['  Alice\n   was ', 'beginning­ to', ' get'])
    expect(joined.text).toBe('Alice was beginning to get')
    // "b" of "beginning" is the first character of the second piece
    const b = joined.text.indexOf('beginning')
    expect([joined.piece[b], joined.offset[b]]).toEqual([1, 0])
    // the soft hyphen is skipped: "t" of "to" is at offset 11 of the second piece
    const t = joined.text.indexOf(' to') + 1
    expect([joined.piece[t], joined.offset[t]]).toEqual([1, 11])
    expect(joined.text.length).toBe(joined.piece.length)
  })

  it('leaves out what the page puts in to hold a dash to the word before it', () => {
    const WJ = String.fromCharCode(0x2060)
    const ZWSP = String.fromCharCode(0x200b)
    const joined = joinPieces([`barely twenty${WJ}—and he said${WJ}—${ZWSP}“no”`])
    expect(joined.text).toBe('barely twenty—and he said—“no”')
    // the dash is where it is on the page, after the joiner
    const dash = joined.text.indexOf('—')
    expect([joined.piece[dash], joined.offset[dash]]).toEqual([0, 14])
  })

  it('reads no space between Chinese characters, as a line break in the source leaves', () => {
    expect(joinPieces(['第一回\n  靈根育孕源流出', ' ', '心性修持大道生']).text).toBe('第一回靈根育孕源流出心性修持大道生')
    expect(joinPieces(['Chapter', ' ', '一']).text).toBe('Chapter 一')
  })
})
