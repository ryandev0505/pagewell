import { describe, expect, it } from 'vitest'
import { loadHyphenator, rawOffset, SHY, stripSoftHyphens, tameHyphens, visibleOffset } from '../src/renderer/src/reader/engine/hyphenation'

describe('auto-hyphenation', () => {
  it('hyphenates English with the TeX patterns', async () => {
    const hyphenate = (await loadHyphenator('en'))!
    const out = hyphenate('I feared I had seriously compromised my own safety on the innumerable mountains')
    // (no break leaves fewer than three letters after it: se-ri-ously, safety)
    expect(out.split(SHY).join('-')).toBe('I feared I had se-ri-ously com-pro-mised my own safety on the in-nu-mer-able moun-tains')
    expect(stripSoftHyphens(out)).toBe('I feared I had seriously compromised my own safety on the innumerable mountains')
  })

  it('breaks words only where a careful compositor would', () => {
    // ~ stands for a soft hyphen the patterns put in
    const shy = (s: string): string => s.replaceAll('~', SHY)
    const shown = (s: string): string => tameHyphens(shy(s)).split(SHY).join('~')
    // two letters before a break, three after
    expect(shown('peri~od sud~den~ly in~nu~mer~able')).toBe('period sud~denly in~nu~mer~able')
    // no names, no compounds, no addresses
    expect(shown('Eliz~abeth Ben~net')).toBe('Elizabeth Bennet')
    expect(shown('draw~ing-room')).toBe('drawing-room')
    expect(shown('www.guten~berg.org')).toBe('www.gutenberg.org')
    // the text is otherwise as it was
    expect(stripSoftHyphens(tameHyphens(shy('a com~pro~mised, well-known Eliz~abeth.')))).toBe('a compromised, well-known Elizabeth.')
  })

  it('reads a word of any length in time in proportion to it, and breaks none longer than a word is', async () => {
    const hyphenate = (await loadHyphenator('en'))!
    const start = performance.now()
    // a broken or hostile book: one "word" of 100,000 characters, soft hyphens all through it...
    const shy = `ab${SHY}`.repeat(33_334)
    expect(tameHyphens(shy)).toBe('ab'.repeat(33_334))
    expect(hyphenate(shy)).toBe('ab'.repeat(33_334))
    // ...or of 100,000 letters, which the patterns take seconds over
    const letters = 'abcdefghij'.repeat(10_000)
    expect(hyphenate(letters)).toBe(letters)
    expect(performance.now() - start).toBeLessThan(1000)
    // the words around one are broken as before
    expect(hyphenate(`seriously ${letters} innumerable`).split(SHY).join('-')).toBe(`se-ri-ously ${letters} in-nu-mer-able`)
  })

  it('does not hyphenate Chinese', async () => {
    expect(await loadHyphenator('zh-Hant')).toBeNull()
  })

  it('maps CFI offsets across soft hyphens both ways', () => {
    const data = `com${SHY}pro${SHY}mised safety`
    // "mised" starts at visible offset 6, raw offset 8
    expect(visibleOffset(data, 8)).toBe(6)
    expect(rawOffset(data, 6)).toBe(8)
    for (let v = 0; v <= 'compromised safety'.length; v++) {
      expect(visibleOffset(data, rawOffset(data, v))).toBe(v)
    }
    // text without soft hyphens is unchanged
    expect(rawOffset('plain', 3)).toBe(3)
    expect(visibleOffset('plain', 3)).toBe(3)
  })
})
