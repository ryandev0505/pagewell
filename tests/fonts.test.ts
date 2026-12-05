import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { buildEpubCss, engineSettings, fontCss, FONT_CHOICES, fontLabel, normalizeFontKey, paperColors } from '../src/renderer/src/reader/themes'
import { DEFAULT_READER_SETTINGS } from '../src/shared/types'

describe('reading fonts', () => {
  it('lists Windows fonts and the open-licensed fonts that come with Pagewell, by their own names', () => {
    expect(FONT_CHOICES.map((f) => fontLabel(f, 'en', 'hant'))).toEqual([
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
      'Noto Serif TC',
      'PMingLiU',
      'DFKai-SB',
      'Noto Sans TC',
      'jf open Huninn'
    ])
  })

  it('builds font stacks with a CJK fallback', () => {
    // Chinese in a Latin serif falls back to the bundled 思源宋體 first
    expect(fontCss('charis')).toBe("'Folio Charis', 'Folio Noto Serif TC', PMingLiU, MingLiU, serif")
    expect(fontCss('notoserif')).toBe("'Folio Noto Serif TC', PMingLiU, MingLiU, serif")
    expect(fontCss('mingliu')).toBe('PMingLiU, MingLiU, serif')
    expect(fontCss('inter')).toBe("'Folio Inter', 'Microsoft JhengHei', 'Microsoft JhengHei UI', sans-serif")
    expect(fontCss('kai')).toBe('DFKai-SB, KaiTi, serif')
    expect(fontCss('original')).toBe('')
  })

  it('sets Chinese in Palatino (典雅) in 楷書 where Windows has it, else in 思源宋體', () => {
    expect(fontCss('palatino')).toBe("'Palatino Linotype', 'Book Antiqua', DFKai-SB, 'Folio Noto Serif TC', PMingLiU, MingLiU, serif")
    // 標楷體 has hardly any Simplified characters: Simplified text goes to 楷体, then 思源宋体
    expect(fontCss('palatino', 'hans')).toBe("'Palatino Linotype', 'Book Antiqua', KaiTi, STKaiti, 'Folio Noto Serif SC', SimSun, serif")
  })

  it("gives a Chinese book in a Latin font a Chinese face's ellipsis, in the middle of the line", () => {
    expect(fontCss('charis', 'hant', true)).toBe("'Folio Ellipsis Serif TC', 'Folio Charis', 'Folio Noto Serif TC', PMingLiU, MingLiU, serif")
    expect(fontCss('georgia', 'hans', true)).toBe("'Folio Ellipsis Serif SC', Georgia, 'Folio Noto Serif SC', SimSun, serif")
    // 標楷體's own; 楷体 puts it on the baseline, so Simplified 楷书 takes 思源宋体's
    expect(fontCss('palatino', 'hant', true)).toMatch(/^'Folio Ellipsis Kai TC', 'Palatino Linotype'/)
    expect(fontCss('palatino', 'hans', true)).toMatch(/^'Folio Ellipsis Serif SC', 'Palatino Linotype'/)
    // 微軟正黑體 and 微軟雅黑 put it on the baseline too: 思源黑體's
    expect(fontCss('inter', 'hant', true)).toMatch(/^'Folio Ellipsis Sans TC', 'Folio Inter'/)
    expect(fontCss('segoe', 'hans', true)).toMatch(/^'Folio Ellipsis Sans SC', 'Segoe UI'/)
    // an English book keeps the Latin font's; a Chinese font already has its own
    expect(fontCss('charis', 'hant', false)).toBe("'Folio Charis', 'Folio Noto Serif TC', PMingLiU, MingLiU, serif")
    for (const key of ['original', 'notoserif', 'notosans', 'mingliu', 'kai', 'jhenghei', 'huninn']) {
      expect(fontCss(key, 'hant', true)).toBe(fontCss(key, 'hant'))
    }
  })

  it('defines every ellipsis face it names, for U+2026 alone', () => {
    const script = readFileSync(join(__dirname, '..', 'scripts', 'copy-fonts.mjs'), 'utf8')
    const named = new Set(
      FONT_CHOICES.flatMap((f) => [f.hant.chineseCss, f.hans.chineseCss]).flatMap((css) => (css ? [css.split(', ')[0]] : []))
    )
    expect([...named].sort()).toEqual([
      "'Folio Ellipsis Kai TC'",
      "'Folio Ellipsis Sans SC'",
      "'Folio Ellipsis Sans TC'",
      "'Folio Ellipsis Serif SC'",
      "'Folio Ellipsis Serif TC'"
    ])
    for (const family of named) expect(script).toContain(`[${family}, `)
    expect(script).toContain('unicode-range: U+2026; }')
  })

  it('sets Simplified text in the Simplified faces, and names the face it uses', () => {
    expect(fontCss('notoserif', 'hans')).toBe("'Folio Noto Serif SC', SimSun, serif")
    expect(fontCss('charis', 'hans')).toBe("'Folio Charis', 'Folio Noto Serif SC', SimSun, serif")
    expect(fontCss('jhenghei', 'hans')).toBe("'Microsoft YaHei', 'Microsoft YaHei UI', sans-serif")
    expect(fontCss('notosans', 'hans')).toBe("'Folio Noto Sans SC', 'Microsoft YaHei', 'Microsoft YaHei UI', sans-serif")
    expect(fontCss('mingliu', 'hans')).toBe('SimSun, NSimSun, serif')
    // 標楷體 has hardly any Simplified characters
    expect(fontCss('kai', 'hans')).toBe('KaiTi, STKaiti, DFKai-SB, serif')
    const label = (key: string, language: 'zh-TW' | 'zh-CN' | 'en', script: 'hans' | 'hant'): string =>
      fontLabel(FONT_CHOICES.find((f) => f.key === key)!, language, script)
    expect(label('mingliu', 'zh-TW', 'hant')).toBe('新細明體')
    expect(label('mingliu', 'zh-CN', 'hans')).toBe('宋体')
    expect(label('jhenghei', 'zh-CN', 'hans')).toBe('微软雅黑')
    expect(label('jhenghei', 'zh-CN', 'hant')).toBe('微软正黑体')
    expect(label('notoserif', 'en', 'hans')).toBe('Noto Serif SC')
    expect(label('georgia', 'zh-CN', 'hans')).toBe('Georgia')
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

describe('As published', () => {
  const theme = paperColors('white', false)
  const settings = engineSettings(DEFAULT_READER_SETTINGS, 'epub', undefined, 'hant')

  it("keeps the publisher's fonts, and gives a book that names none a book face instead of Times", () => {
    expect(settings.fontFamily).toBe('original')
    const css = buildEpubCss(settings, theme, false)
    // no font forced on the text...
    expect(css).not.toMatch(/font-family:[^;]*!important/)
    // ...only a default with no weight, which any font the book's CSS names overrides
    expect(css).toContain(`:where(html) { font-family: ${fontCss('charis', 'hant')}; }`)
    expect(fontCss('charis', 'hans')).toContain('Folio Noto Serif SC')
  })

  it('leaves the default out when a font is chosen', () => {
    const css = buildEpubCss({ ...settings, fontFamily: 'georgia' }, theme, false)
    expect(css).not.toContain(':where(html)')
    expect(css).toContain('Georgia')
  })

  it("sets a Chinese book's ellipsis in a Chinese face, with the publisher's fonts or a chosen one", () => {
    expect(buildEpubCss(settings, theme, false, false, true)).toContain(`:where(html) { font-family: 'Folio Ellipsis Serif TC', 'Folio Charis',`)
    expect(buildEpubCss({ ...settings, fontFamily: 'georgia' }, theme, false, false, true)).toContain(
      "font-family: 'Folio Ellipsis Serif TC', Georgia, 'Folio Noto Serif TC'"
    )
    expect(buildEpubCss({ ...settings, fontFamily: 'georgia' }, theme, false, false, false)).not.toContain('Ellipsis')
  })
})
