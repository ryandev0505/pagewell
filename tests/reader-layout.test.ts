import { describe, expect, it } from 'vitest'
import { sampleTitle } from '../src/renderer/src/reader/themes'

describe('type-style samples', () => {
  it('keep a short title whole', () => {
    expect(sampleTitle('Pride and Prejudice')).toBe('Pride and Prejudice')
    expect(sampleTitle('紅樓夢')).toBe('紅樓夢')
  })

  it('cut a long title at a word, without an ellipsis or a dangling small word', () => {
    expect(sampleTitle("Alice's Adventures in Wonderland")).toBe("Alice's Adventures")
    expect(sampleTitle('The Adventures of Sherlock Holmes')).toBe('The Adventures')
    expect(sampleTitle('Frankenstein; Or, The Modern Prometheus')).toBe('Frankenstein')
    expect(sampleTitle('Moby Dick: Or, the Whale')).toBe('Moby Dick')
    expect(sampleTitle('Supercalifragilisticexpialidocious Tales')).toBe('Supercalifragilisticexpialidocious')
  })

  it('cut CJK titles after eight characters', () => {
    expect(sampleTitle('三國演義：第一回至第一百二十回')).toBe('三國演義')
    expect(sampleTitle('一二三四五六七八九十')).toBe('一二三四五六七八')
  })
})
