import { describe, expect, it } from 'vitest'
import { loadHyphenator, rawOffset, SHY, stripSoftHyphens, visibleOffset } from '../src/renderer/src/reader/engine/hyphenation'

describe('auto-hyphenation', () => {
  it('hyphenates English with the TeX patterns', async () => {
    const hyphenate = (await loadHyphenator('en'))!
    const out = hyphenate('I feared I had seriously compromised my own safety on the innumerable mountains')
    expect(out.split(SHY).join('-')).toBe('I feared I had se-ri-ous-ly com-pro-mised my own safe-ty on the in-nu-mer-able moun-tains')
    expect(stripSoftHyphens(out)).toBe('I feared I had seriously compromised my own safety on the innumerable mountains')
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
