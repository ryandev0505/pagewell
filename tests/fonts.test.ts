import { describe, expect, it } from 'vitest'
import { fontCss, FONT_CHOICES, normalizeFontKey } from '../src/renderer/src/reader/themes'

describe('reading fonts', () => {
  it('lists Windows fonts and the open-licensed fonts that come with Pagewell, by their own names', () => {
    expect(FONT_CHOICES.map((f) => f.labelEn ?? f.label)).toEqual([
      '',
      'Georgia',
      'Palatino Linotype',
      'Times New Roman',
      'Segoe UI',
      'Charis SIL',
      'Crimson Pro',
      'Source Serif 4',
      'Inter',
      'Fira Sans',
      'Microsoft JhengHei',
      'PMingLiU',
      'DFKai-SB',
      'Noto Sans TC',
      'jf open Huninn'
    ])
  })

  it('builds font stacks with a CJK fallback', () => {
    expect(fontCss('charis')).toBe("'Folio Charis', PMingLiU, MingLiU, serif")
    expect(fontCss('inter')).toBe("'Folio Inter', 'Microsoft JhengHei', 'Microsoft JhengHei UI', sans-serif")
    expect(fontCss('kai')).toBe('DFKai-SB, KaiTi, serif')
    expect(fontCss('original')).toBe('')
  })

  it('maps font keys saved by earlier versions', () => {
    expect(normalizeFontKey('charter')).toBe('charis')
    expect(normalizeFontKey('kaiti')).toBe('kai')
    expect(normalizeFontKey('yahei')).toBe('jhenghei')
    expect(normalizeFontKey('yuanti')).toBe('huninn')
    expect(normalizeFontKey('segoe')).toBe('segoe')
    expect(normalizeFontKey('nonsense')).toBe('original')
    expect(normalizeFontKey(undefined)).toBe('original')
  })
})
