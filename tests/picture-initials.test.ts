import { describe, expect, it } from 'vitest'
import { initialBefore } from '../src/renderer/src/reader/engine/picture-initials'

describe('the first letter of a chapter, drawn as a picture', () => {
  it('goes with the rest of its word', () => {
    expect(initialBefore('N', 'OT all that Mrs. Bennet, however')).toBe('N')
    expect(initialBefore('M', 'R. BENNET was among the earliest')).toBe('M')
    expect(initialBefore(' “W ', 'ELL, my dear')).toBe('“W')
    expect(initialBefore('I', '’ve seen it')).toBe('I')
    expect(initialBefore('É', 'lisabeth')).toBe('É')
  })

  it('is a word by itself where the paragraph begins', () => {
    expect(initialBefore('“I', ' hope, my dear,” said Mr. Bennet')).toBe('“I')
    expect(initialBefore('A', ' FEW days after this visit')).toBe('A')
    expect(initialBefore('I', ' HAVE been thinking it over', '\n“')).toBe('I')
    expect(initialBefore('A', ' few days', 'He came ')).toBe('')
    expect(initialBefore('B', ' is shown here')).toBe('')
  })

  it('is no other picture', () => {
    expect(initialBefore('', 'OT all')).toBe('')
    expect(initialBefore('A rabbit', 'lice')).toBe('')
    expect(initialBefore('MR', 'S. Bennet')).toBe('')
    // a letter that nothing goes on from, a number, the picture of a note's mark
    expect(initialBefore('T', '. S. Eliot')).toBe('')
    expect(initialBefore('1', 'st')).toBe('')
    expect(initialBefore('注', '其實並不')).toBe('')
    expect(initialBefore('Q', '什麼是電子書？')).toBe('')
  })
})
