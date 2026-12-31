import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildFixture } from '../e2e/dictionary-fixture'
import { type Dictionary, isDamaged, openDictionary } from '../src/main/dictionary-lookup'
import type { LookupResult } from '../src/shared/dictionary'

let dir: string
let zh: Dictionary
let en: Dictionary

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-dict-'))
  buildFixture(dir)
  zh = openDictionary(join(dir, 'zh.db'), 'zh')
  en = openDictionary(join(dir, 'en.db'), 'en')
})
afterAll(() => {
  zh.close()
  en.close()
  rmSync(dir, { recursive: true, force: true })
})

function found(result: LookupResult): Extract<LookupResult, { kind: 'found' }> {
  if (result.kind !== 'found') throw new Error(`not found: ${JSON.stringify(result)}`)
  return result
}
const pieces = (result: LookupResult): string[] => (result.kind === 'none' ? result.pieces : [`(${result.kind})`])

describe('a Chinese word', () => {
  it('has every reading, whole and in the dictionary’s order', () => {
    const { chinese, credit } = found(zh.lookUp(['說']))
    expect(chinese!.map((e) => e.title)).toEqual(['說'])
    expect(chinese![0]).toMatchObject({ radical: '言', strokes: 14 })
    expect(chinese![0].readings.map((r) => r.pinyin)).toEqual(['shuō', 'shuì', 'yuè'])
    expect(chinese![0].readings[2].text).toBe('[動]\n高興。通「悅」。《論語．學而》：「學而時習之，不亦說乎！」')
    expect(credit.text).toContain('測試用的國語字典')
  })

  it('that is only another way to write one brings that one’s entry', () => {
    expect(found(zh.lookUp(['鉢'])).chinese!.map((e) => e.title)).toEqual(['鉢', '缽'])
  })

  it('comes with the characters its entry draws as pictures', () => {
    const { pictures } = found(zh.lookUp(['圖字']))
    expect(pictures!['f0001_.png']).toMatch(/^data:image\/png;base64,iVBOR/)
    expect(found(zh.lookUp(['說'])).pictures).toBeUndefined()
  })

  it('is looked for in each way it may be written, the likeliest first, and the others are named', () => {
    expect(found(zh.lookUp(['雲', '云']))).toMatchObject({ word: '雲', others: ['云'] })
    expect(found(zh.lookUp(['沒有的字', '云']))).toMatchObject({ word: '云', others: [] })
  })
})

describe('a Chinese phrase with no entry', () => {
  it('is offered as the longest words in it, then their single characters', () => {
    expect(pieces(zh.lookUp(['不亦說乎']))).toEqual(['不亦', '說', '乎', '不', '亦'])
  })

  it('leaves out what has no entry, punctuation and repeats', () => {
    expect(pieces(zh.lookUp(['猴王笑，猴王笑']))).toEqual(['猴王', '猴', '王'])
    expect(pieces(zh.lookUp(['笑']))).toEqual([])
  })
})

describe('an English word', () => {
  it('is found whatever its capitals', () => {
    expect(found(en.lookUp(['Rabbit'])).english!.map((e) => e.word)).toEqual(['rabbit'])
  })

  it('that is only a form leads straight to its word, and says what form', () => {
    const { english } = found(en.lookUp(['countenances']))
    expect(english).toEqual([
      expect.objectContaining({ word: 'countenance', phonetic: 'ˈkauntənəns', formOf: { form: 'countenances', kinds: '3s' } })
    ])
  })

  it('that is a word of its own too shows its own entry first', () => {
    const { english } = found(en.lookUp(['saw']))
    expect(english!.map((e) => [e.word, e.formOf?.kinds])).toEqual([
      ['saw', undefined],
      ['see', 'p']
    ])
  })

  it('that is a form of two words leads to both', () => {
    expect(found(en.lookUp(['leaves'])).english!.map((e) => e.word)).toEqual(['leaf', 'leave'])
  })

  it('in a phrase is offered by itself', () => {
    expect(pieces(en.lookUp(['the White Rabbits ran']))).toEqual(['White', 'Rabbits'])
    expect(pieces(en.lookUp(['Netherfield']))).toEqual([])
    // so are the halves of a word that a hyphen joins, when it has no entry
    expect(pieces(en.lookUp(['rabbit-leaves']))).toEqual(['rabbit', 'leaves'])
  })
})

describe('a file that is not a dictionary of ours', () => {
  it.each([
    ['not a database', Buffer.from('Not a database, but long enough to be looked at as one. '.repeat(100))],
    ['empty', Buffer.alloc(0)]
  ])('is reported as damaged: %s', (name, data) => {
    const path = join(dir, `${name}.bin`)
    writeFileSync(path, data)
    let error: unknown
    try {
      openDictionary(path, 'zh').close()
    } catch (err) {
      error = err
    }
    expect(isDamaged(error)).toBe(true)
    // ...and let go of, so it can be removed
    rmSync(path)
  })

  it('is refused under the other one’s name', () => {
    expect(() => openDictionary(join(dir, 'en.db'), 'zh')).toThrow()
  })
})
