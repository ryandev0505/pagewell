import { describe, expect, it } from 'vitest'
import { typedOption } from '../src/renderer/src/reader/list-nav'

describe('typing in a list of fonts', () => {
  const options = [['原書字型', ''], ['Georgia'], ['標楷體', 'DFKai-SB'], ['MS Gothic'], ['Meiryo'], ['細明體', 'MingLiU'], ['ＭＳ 明朝', 'MS Mincho'], ['Gabriola']]
  const at = (here: number, typed: string): string | undefined => options[typedOption(options, here, typed) ?? -1]?.[0]

  it('goes to the next name that begins with a letter, round to the top', () => {
    expect(at(0, 'g')).toBe('Georgia')
    expect(at(1, 'g')).toBe('Gabriola')
    expect(at(7, 'G')).toBe('Georgia')
    // the same letter again and again: one after another
    expect(at(3, 'mm')).toBe('Meiryo')
    expect(at(4, 'mmm')).toBe('細明體')
    // the only one there is
    expect(at(2, 'd')).toBe('標楷體')
    expect(at(0, 'z')).toBeUndefined()
    expect(at(0, ' ')).toBeUndefined()
  })

  it('goes on with a word, spaces and all, from the option it has led to', () => {
    expect(at(3, 'ms')).toBe('MS Gothic')
    expect(at(3, 'ms ')).toBe('MS Gothic')
    expect(at(3, 'ms m')).toBe('ＭＳ 明朝')
    expect(at(3, 'min')).toBe('細明體')
    expect(at(1, 'ge ')).toBeUndefined()
  })

  it("knows a font by its Chinese name and by its English one", () => {
    expect(at(0, '標')).toBe('標楷體')
    expect(at(0, '細明')).toBe('細明體')
    expect(at(0, 'df')).toBe('標楷體')
  })

  it('takes an empty list as it is', () => {
    expect(typedOption([], -1, 'a')).toBeUndefined()
  })
})
