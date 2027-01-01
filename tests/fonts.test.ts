import { readFileSync } from 'fs'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  bitmapNudge,
  BLANK_FAMILIES,
  buildEpubCss,
  BUNDLED_FAMILIES,
  bundledFamilyCssUrl,
  bundledFamilySlug,
  bundledFontImports,
  LENT_FAMILIES,
  lentFamilies,
  engineSettings,
  fontChoice,
  fontCss,
  FONT_CHOICES,
  FONT_SIZES,
  fontLabel,
  installedChoices,
  normalizeFontKey,
  paperColors,
  screenFit,
  ScreenSize,
  screenPx,
  TEXT_SCALE,
  textStyle,
  withBlanks
} from '../src/renderer/src/reader/themes'
import { chosenFamilies, cssFamily, installedFamily, installedKey, oddSizes, type PageFont, useInstalledFonts } from '../src/renderer/src/reader/installed-fonts'
import { DEFAULT_READER_SETTINGS, type ReaderSettings, type TypeStyleId } from '../src/shared/types'
import { LATIN } from '../scripts/latin-faces.mjs'
import { notoSerifScFaces } from '../scripts/noto-serif-sc-faces.mjs'

/** The code points of a CSS unicode-range ("U+00B7, U+2014-2015"). */
function codePoints(ranges: string): Set<number> {
  const codes = new Set<number>()
  for (const part of ranges.split(', ')) {
    const [lo, hi = lo] = part.slice(2).split('-').map((hex) => parseInt(hex, 16))
    for (let code = lo; code <= hi; code++) codes.add(code)
  }
  return codes
}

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
    // Chinese in a Latin serif falls back to the bundled 思源宋體, after Windows' face for the signs
    expect(fontCss('charis')).toBe("'Folio Charis', Cambria, 'Folio Noto Serif TC', PMingLiU, MingLiU, serif")
    expect(fontCss('notoserif')).toBe("'Folio Noto Serif TC', PMingLiU, MingLiU, serif")
    expect(fontCss('mingliu')).toBe('PMingLiU, MingLiU, serif')
    expect(fontCss('inter')).toBe("'Folio Inter', 'Segoe UI', 'Microsoft JhengHei', 'Microsoft JhengHei UI', sans-serif")
    expect(fontCss('kai')).toBe('DFKai-SB, KaiTi, serif')
    expect(fontCss('original')).toBe('')
  })

  it('takes the signs the bundled Latin fonts lack (‡ ≤ ≥ ≠ √ ∞ → ⅓ ‰) from Windows, not from the Chinese face', () => {
    // (Cambria and Segoe UI have them all; the bundled fonts none: scripts/copy-fonts.mjs)
    for (const [key, signs] of [['charis', 'Cambria'], ['crimson', 'Cambria'], ['sourceserif', 'Cambria'], ['inter', "'Segoe UI'"], ['fira', "'Segoe UI'"]]) {
      for (const script of ['hant', 'hans'] as const) {
        const stack = fontCss(key, script).split(', ')
        expect(stack.indexOf(signs), `${key} ${script}`).toBeGreaterThan(0)
        expect(stack.indexOf(signs), `${key} ${script}`).toBeLessThan(stack.findIndex((family) => /Noto|Microsoft/.test(family)))
        // a Chinese book keeps its Chinese face's, which are its own
        expect(fontCss(key, script, true).split(', '), `${key} ${script}, a Chinese book`).not.toContain(signs)
      }
    }
    // Windows' fonts keep their stacks
    expect(fontCss('georgia')).toBe("Georgia, PMingLiU, MingLiU, 'Folio Noto Serif TC', serif")
  })

  it('sets Chinese in Palatino (典雅) in 楷書 where Windows has it, else in 思源宋體', () => {
    expect(fontCss('palatino')).toBe("'Palatino Linotype', 'Book Antiqua', DFKai-SB, 'Folio Noto Serif TC', PMingLiU, MingLiU, serif")
    // 標楷體 has hardly any Simplified characters: Simplified text goes to 楷体, then 思源宋体
    expect(fontCss('palatino', 'hans')).toBe("'Palatino Linotype', 'Book Antiqua', KaiTi, STKaiti, 'Folio Noto Serif SC', SimSun, serif")
  })

  it("sets Chinese in Georgia (書卷) in Windows' 明體, else 思源宋體, so it reads apart from 明體", () => {
    expect(fontCss('georgia')).toBe("Georgia, PMingLiU, MingLiU, 'Folio Noto Serif TC', serif")
    expect(fontCss('georgia', 'hans')).toBe("Georgia, SimSun, NSimSun, 'Folio Noto Serif SC', serif")
    expect(fontCss('notoserif')).not.toContain('PMingLiU, MingLiU, \'Folio')
  })

  it("keeps 書卷's 新細明體 and 宋体 off the sizes Windows draws them from bitmaps", () => {
    const at = (fontSize: number, pixelRatio = 1): ScreenSize => ({ fontSize, pixelRatio })
    expect(screenPx(at(100))).toBeCloseTo(19.2)
    // on a 1× screen 70% is 13.44 px and 80% 15.36 px, 新細明體's bitmap sizes: set at 14 and
    // 17 px, and 90% (17.28 px) at 18, so each size is larger than the one below
    expect(screenFit('georgia', 'hant', at(70))).toEqual({ px: 14, bitmapFree: false })
    expect(screenFit('georgia', 'hant', at(80)).px).toBeCloseTo(17, 9)
    expect(screenFit('georgia', 'hant', at(90)).px).toBeCloseTo(18, 9)
    // on a 1.5× screen 70% is 20.16 px: 21
    expect(screenFit('georgia', 'hant', at(70, 1.5)).px).toBeCloseTo(21, 9)
    // drawn from outlines as it is
    for (const size of [at(100), at(110), at(80, 1.5), at(70, 2), { px: 17 }]) {
      expect(screenFit('georgia', 'hant', size)).toEqual({ px: screenPx(size), bitmapFree: false })
    }
    // 宋体's bitmaps run from 12 to 17 px: 90% is set at 18; 70% and 80% would be 17% or more
    // larger, so their Chinese is 思源宋体
    expect(screenFit('georgia', 'hans', at(90)).px).toBeCloseTo(18, 9)
    expect(screenFit('georgia', 'hans', at(80))).toEqual({ px: 15.36, bitmapFree: true })
    expect(fontCss('georgia', 'hans', false, true)).toBe("Georgia, 'Folio Noto Serif SC', SimSun, serif")
    expect(fontCss('georgia', 'hant', true, true)).toBe("'Folio Punctuation Serif TC', Georgia, 'Folio Noto Serif TC', PMingLiU, MingLiU, serif")
    // the type-style samples (17 px): 宋体 at 18
    expect(screenFit('georgia', 'hans', { px: 17 }).px).toBe(18)
    // the other fonts have no bitmaps to keep away from; 新細明體 chosen by name stays itself
    expect(screenFit('palatino', 'hant', at(70))).toEqual({ px: 13.44, bitmapFree: false })
    expect(screenFit('mingliu', 'hant', at(70))).toEqual({ px: 13.44, bitmapFree: false })
    expect(fontCss('mingliu', 'hant', false, true)).toBe(fontCss('mingliu'))
  })

  it('sets the page at the size its Chinese is drawn at, spacing and all', () => {
    const settings = (fontSize: number, typeStyle: 'classic' | 'elegant' = 'classic') => ({ ...DEFAULT_READER_SETTINGS, fontSize, typeStyle })
    // 80% on a 1× screen: 17 px, so the lines, the indent and the columns are spaced for 17 px
    const at80 = engineSettings(settings(80), 'epub', undefined, 'hant', 1)
    expect(at80.fontSize * TEXT_SCALE).toBeCloseTo(106.25, 9)
    expect(at80.bitmapFree).toBe(false)
    expect(buildEpubCss(at80, paperColors('white', false), false)).toContain('html { font-size: 106.25% !important;')
    expect(engineSettings(settings(80), 'epub', undefined, 'hant', 1.5).fontSize).toBe(80)
    expect(engineSettings(settings(100), 'epub', undefined, 'hant', 1).fontSize).toBe(100)
    expect(engineSettings(settings(80, 'elegant'), 'epub', undefined, 'hant', 1).fontSize).toBe(80)
    // 宋体 at 80%: 思源宋体, at the reader's size
    const hans = engineSettings(settings(80), 'epub', undefined, 'hans', 1)
    expect(hans).toMatchObject({ fontSize: 80, bitmapFree: true })
    expect(buildEpubCss(hans, paperColors('white', false), false)).toContain("font-family: Georgia, 'Folio Noto Serif SC', SimSun, serif !important")
  })

  it('sets each text size at its own whole size drawn from outlines, larger than the one below', () => {
    for (const [script, bitmaps] of [
      ['hant', [12, 13, 15, 16, 20]],
      ['hans', [12, 13, 14, 15, 16, 17]]
    ] as const) {
      for (const pixelRatio of [1, 1.25, 1.5, 1.75, 2]) {
        let below = 0
        for (const fontSize of FONT_SIZES) {
          const px = screenPx({ fontSize, pixelRatio })
          const nudge = bitmapNudge({ fontSize, pixelRatio }, [...bitmaps])
          if (nudge === null) continue
          const drawn = Math.round(px * nudge)
          expect(bitmaps, `${script} ${fontSize}% at ${pixelRatio}×`).not.toContain(drawn)
          expect(drawn, `${script} ${fontSize}% at ${pixelRatio}×`).toBeGreaterThan(below)
          expect(Math.abs(drawn / px - 1)).toBeLessThanOrEqual(0.12)
          below = drawn
        }
      }
    }
    // a size off the steps (an earlier version's) takes the nearest
    expect(bitmapNudge({ px: 16.32 }, [12, 13, 15, 16, 20])! * 16.32).toBeCloseTo(17)
    // never down to the sizes below 12 px
    expect(bitmapNudge({ px: 12.4 }, [12, 13, 15, 16, 20])).toBeNull()
  })

  it("gives a Chinese book in a Latin font a Chinese face's punctuation (…——·), in the middle of the line", () => {
    expect(fontCss('charis', 'hant', true)).toBe("'Folio Punctuation Serif TC', 'Folio Charis', 'Folio Noto Serif TC', PMingLiU, MingLiU, serif")
    // 新細明體's and 宋体's own
    expect(fontCss('georgia', 'hant', true)).toBe("'Folio Punctuation Ming TC', Georgia, PMingLiU, MingLiU, 'Folio Noto Serif TC', serif")
    expect(fontCss('georgia', 'hans', true)).toBe("'Folio Punctuation Song SC', Georgia, SimSun, NSimSun, 'Folio Noto Serif SC', serif")
    // 標楷體's own; 楷体 puts it on the baseline, so Simplified 楷书 takes 思源宋体's
    expect(fontCss('palatino', 'hant', true)).toMatch(/^'Folio Punctuation Kai TC', 'Palatino Linotype'/)
    expect(fontCss('palatino', 'hans', true)).toMatch(/^'Folio Punctuation Serif SC', 'Palatino Linotype'/)
    // 微軟正黑體 and 微軟雅黑 put it on the baseline too: 思源黑體's
    expect(fontCss('inter', 'hant', true)).toMatch(/^'Folio Punctuation Sans TC', 'Folio Inter'/)
    expect(fontCss('segoe', 'hans', true)).toMatch(/^'Folio Punctuation Sans SC', 'Segoe UI'/)
    // an English book keeps the Latin font's; a Chinese font already has its own
    expect(fontCss('charis', 'hant', false)).toBe("'Folio Charis', Cambria, 'Folio Noto Serif TC', PMingLiU, MingLiU, serif")
    for (const key of ['original', 'notoserif', 'notosans', 'mingliu', 'kai', 'jhenghei', 'huninn']) {
      expect(fontCss(key, 'hant', true)).toBe(fontCss(key, 'hant'))
    }
  })

  it('defines every punctuation face it names, for the marks Chinese text shares with Latin text alone', () => {
    const script = readFileSync(join(__dirname, '..', 'scripts', 'copy-fonts.mjs'), 'utf8')
    const named = new Set(
      FONT_CHOICES.flatMap((f) => [f.hant.chineseCss, f.hans.chineseCss]).flatMap((css) => (css ? [css.split(', ')[0]] : []))
    )
    expect([...named].sort()).toEqual([
      "'Folio Punctuation Kai TC'",
      "'Folio Punctuation Ming TC'",
      "'Folio Punctuation Sans SC'",
      "'Folio Punctuation Sans TC'",
      "'Folio Punctuation Serif SC'",
      "'Folio Punctuation Serif TC'",
      "'Folio Punctuation Song SC'"
    ])
    for (const family of named) expect(script).toContain(`[${family}, `)
    // not ’ and ‘ (an English apostrophe), and “” only in the Simplified faces: a Traditional
    // book quotes with 「」, and its “” are in its English
    expect(script).toContain("const CJK_PUNCTUATION = 'U+00B7, U+2014-2015, U+2025-2027'")
    expect(script).toContain('const SIMPLIFIED_PUNCTUATION = `${CJK_PUNCTUATION}, U+201C-201D`')
    expect(script).toContain("const range = family.endsWith(' SC') ? SIMPLIFIED_PUNCTUATION : CJK_PUNCTUATION")
    expect(script).toContain('unicode-range: ${range}; }')
    expect(script).not.toContain('U+2018')
  })

  it('gives horizontal Simplified text in 思源宋体 every punctuation mark from one face, so marks in a row close up', () => {
    // As published (Charis), 明體 (思源宋体), and Georgia where 宋体 would be drawn from bitmaps
    expect(fontCss('charis', 'hans', true, false, true)).toBe("'Folio Noto Serif SC Punctuation', 'Folio Charis', 'Folio Noto Serif SC', SimSun, serif")
    expect(fontCss('notoserif', 'hans', true, false, true)).toBe("'Folio Noto Serif SC Punctuation', 'Folio Noto Serif SC', SimSun, serif")
    expect(fontCss('georgia', 'hans', true, true, true)).toBe("'Folio Noto Serif SC Punctuation', Georgia, 'Folio Noto Serif SC', SimSun, serif")
    // vertical lines keep the marks they had
    expect(fontCss('charis', 'hans', true)).toBe("'Folio Punctuation Serif SC', 'Folio Charis', 'Folio Noto Serif SC', SimSun, serif")
    expect(fontCss('notoserif', 'hans', true)).toBe("'Folio Noto Serif SC', SimSun, serif")
    // as do Traditional text, an English book, and Simplified text in any other Chinese face
    for (const { key } of FONT_CHOICES) {
      expect(fontCss(key, 'hant', true, false, true)).toBe(fontCss(key, 'hant', true))
      expect(fontCss(key, 'hans', false, false, true)).toBe(fontCss(key, 'hans'))
    }
    for (const key of ['original', 'georgia', 'palatino', 'segoe', 'inter', 'fira', 'jhenghei', 'mingliu', 'kai', 'notosans', 'huninn']) {
      expect(fontCss(key, 'hans', true, false, true)).toBe(fontCss(key, 'hans', true))
    }
    // ...in a chapter's style, As published
    const page = engineSettings(DEFAULT_READER_SETTINGS, 'epub', undefined, 'hans')
    const theme = paperColors('white', false)
    expect(buildEpubCss(page, theme, false, false, true)).toContain(`:where(html) { font-family: ${fontCss('charis', 'hans', true, false, true)}; }`)
    expect(buildEpubCss({ ...page, vertical: true }, theme, false, false, true)).toContain(`:where(html) { font-family: ${fontCss('charis', 'hans', true)}; }`)
  })

  it('keeps the marks it had where English quotation marks are, whose ’ that face would set a character wide', () => {
    const theme = paperColors('white', false)
    const page = engineSettings(DEFAULT_READER_SETTINGS, 'epub', undefined, 'hans')
    // As published, on a page whose publisher names no font (page-marks.ts), and in 明體
    expect(buildEpubCss(page, theme, false, false, true)).toContain(
      `:where(html[data-folio-plain] [data-folio-latin-quotes]) { font-family: ${fontCss('charis', 'hans', true)}; }`
    )
    expect(buildEpubCss({ ...page, fontFamily: 'notoserif' }, theme, false, false, true)).toContain(
      "[data-folio-latin-quotes] { font-family: 'Folio Noto Serif SC', SimSun, serif !important; }"
    )
    // nothing to keep in vertical lines, Traditional text, an English book or another Chinese face
    for (const css of [
      buildEpubCss({ ...page, vertical: true }, theme, false, false, true),
      buildEpubCss(engineSettings(DEFAULT_READER_SETTINGS, 'epub', undefined, 'hant'), theme, false, false, true),
      buildEpubCss(page, theme, false, false, false),
      buildEpubCss({ ...page, fontFamily: 'notosans' }, theme, false, false, true)
    ]) {
      expect(css).not.toContain('data-folio-latin-quotes')
    }
  })

  it('cuts that face from the font the slices come from, with every mark of Simplified text', () => {
    const fonts = join(__dirname, '..', 'build', 'fonts')
    const made = JSON.parse(readFileSync(join(fonts, 'noto-serif-sc.json'), 'utf8'))
    const marks = codePoints(made.punctuation.unicodeRange)
    for (const mark of '，。、；：？！“”‘’（）《》〈〉「」『』【】〔〕—…·') expect(marks.has(mark.codePointAt(0)!), mark).toBe(true)
    // nothing a Chinese character or a Latin letter is set in
    expect([...marks].every((code) => code === 0xb7 || code >= 0x2000)).toBe(true)
    expect(readFileSync(join(fonts, made.punctuation.file)).length).toBe(made.punctuation.bytes)
    // the version of 思源宋体 the package's slices are cut from (copy-fonts.mjs stops the build otherwise)
    const slices = JSON.parse(readFileSync(join(__dirname, '..', 'node_modules', '@fontsource-variable', 'noto-serif-sc', 'metadata.json'), 'utf8'))
    expect(made.package).toBe(slices.version)
    // ...declared as a face of its own, for the marks alone
    const [face] = notoSerifScFaces(made, slices.version)
    expect(face).toMatchObject({ family: 'Folio Noto Serif SC Punctuation', file: made.punctuation.file })
    expect(face.rule).toContain(`src: url(${made.punctuation.file}) format('woff2-variations'); unicode-range: ${made.punctuation.unicodeRange}; }`)
  })

  it("sets a Simplified page's rarer characters in 思源宋体 too, from the font the slices come from", () => {
    const fonts = join(__dirname, '..', 'build', 'fonts')
    const made = JSON.parse(readFileSync(join(fonts, 'noto-serif-sc.json'), 'utf8'))
    const rare = new Set(made.rare.flatMap((part: { unicodeRange: string }) => [...codePoints(part.unicodeRange)]))
    const css = readFileSync(join(__dirname, '..', 'node_modules', '@fontsource-variable', 'noto-serif-sc', 'wght.css'), 'utf8')
    const slices = codePoints(Array.from(css.matchAll(/unicode-range:\s*([^;]+);/g), (m) => m[1].replace(/,\s*/g, ', ').toUpperCase()).join(', '))
    // 西遊記 第四回's horses, shown in Simplified (騄駬, 駃騠): 駬 and 騠 are in no slice
    for (const c of '騄駬駃騠') expect(rare.has(c.codePointAt(0)!) || slices.has(c.codePointAt(0)!), c).toBe(true)
    expect(slices.has('駬'.codePointAt(0)!) || slices.has('騠'.codePointAt(0)!)).toBe(false)
    // ...and the characters of GBK and Big5 the font has; none a slice has: common text keeps its face
    expect(rare.size).toBeGreaterThan(8000)
    expect([...rare].filter((c) => slices.has(c))).toEqual([])
    for (const part of made.rare) expect(readFileSync(join(fonts, part.file)).length).toBe(part.bytes)
    // ...declared as more faces of the family itself
    const faces = notoSerifScFaces(made, made.package).filter((face) => face.family === 'Folio Noto Serif SC')
    expect(faces.map((face) => face.file)).toEqual(made.rare.map((part: { file: string }) => part.file))
    faces.forEach((face, i) => expect(face.rule).toContain(`unicode-range: ${made.rare[i].unicodeRange}; }`))
  })

  it('stops the build on files cut for other slices, or named in a way unsafe to write into a rule', () => {
    const made = JSON.parse(readFileSync(join(__dirname, '..', 'build', 'fonts', 'noto-serif-sc.json'), 'utf8'))
    expect(() => notoSerifScFaces(made, 'v37')).toThrow(/run scripts\/make-noto-serif-sc\.py/)
    const broken = (change: (copy: any) => void): (() => unknown) => {
      const copy = JSON.parse(JSON.stringify(made))
      change(copy)
      return () => notoSerifScFaces(copy, made.package)
    }
    expect(broken((m) => (m.punctuation.file = '../../secrets.woff2'))).toThrow(/unexpected entry/)
    expect(broken((m) => (m.rare[0].file = 'x.woff2) format("woff2"); } body { background: red'))).toThrow(/unexpected entry/)
    expect(broken((m) => (m.rare[1].unicodeRange = 'U+4E00; } body { background: red'))).toThrow(/unexpected entry/)
    expect(broken((m) => delete m.rare)).toThrow(/no list of rare characters/)
    expect(broken(() => {})).not.toThrow()
  })

  it('sets Simplified text in the Simplified faces, and names the face it uses', () => {
    expect(fontCss('notoserif', 'hans')).toBe("'Folio Noto Serif SC', SimSun, serif")
    expect(fontCss('charis', 'hans')).toBe("'Folio Charis', Cambria, 'Folio Noto Serif SC', SimSun, serif")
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

  it("sets a Chinese book's punctuation in a Chinese face, with the publisher's fonts or a chosen one", () => {
    expect(buildEpubCss(settings, theme, false, false, true)).toContain(`:where(html) { font-family: 'Folio Punctuation Serif TC', 'Folio Charis',`)
    expect(buildEpubCss({ ...settings, fontFamily: 'georgia' }, theme, false, false, true)).toContain(
      "font-family: 'Folio Punctuation Ming TC', Georgia, PMingLiU"
    )
    expect(buildEpubCss({ ...settings, fontFamily: 'georgia' }, theme, false, false, false)).not.toContain('Punctuation')
  })

  it('sets a Chinese book as one: pages run to their last line, prose runs on, a chapter starts a page', () => {
    const css = buildEpubCss(settings, theme, false, false, true)
    expect(css).toContain('html { orphans: 1; widows: 1; }')
    expect(css).toContain('br[data-folio-soft] { display: none; }')
    // (a page of its own only in a book wrapped at a fixed width, whose headings are paragraphs)
    expect(css).toMatch(/p\[data-folio-heading\] \{ break-after: avoid;/)
    expect(css).toContain('html[data-folio-wrapped] p[data-folio-heading] { break-before: column; }')
    // a page whose publisher names no font: justified, its lines at least 1.75 apart, in whole characters
    expect(css).toContain(':where(html[data-folio-plain]) :where(p:not(:lang(en), [data-folio-aligned])) { text-align: justify; }')
    expect(css).toContain('html[data-folio-leading]')
    // (only the paragraphs whose publisher sets no margins beside them: a quotation keeps its own)
    expect(css).toContain('html[data-folio-plain] p[data-folio-measure]:not(:is(table, li, figure, aside) p) { box-sizing: border-box; width: min(100%, round(down, 100%, 1em) + 0.5px);')
    expect(css).not.toMatch(/html\[data-folio-plain\] p:not[^{]*\{[^}]*margin-inline/)
    // a Chinese type style sets its own leading; its lines are whole characters too (with its letter spacing)
    const ming = buildEpubCss(engineSettings({ ...DEFAULT_READER_SETTINGS, typeStyle: 'ming' }, 'epub', undefined, 'hant'), theme, false, true, true)
    expect(ming).not.toContain('data-folio-leading')
    expect(ming).toContain('html p[data-folio-measure]:not(:is(table, li, figure, aside) p) { box-sizing: border-box; width: min(100%, round(down, 100%, 1.02em) + 0.5px);')
    // a book in Latin letters gets none of it
    expect(buildEpubCss(settings, theme, false, false, false)).not.toContain('data-folio-soft')
  })

  it('sets a large first letter two lines high, and keeps headings and pictures with what follows them', () => {
    const css = buildEpubCss(settings, theme, false)
    expect(css).toContain('p[data-folio-initial]::first-letter { initial-letter: 2;')
    expect(css).toContain('h1, h2, h3, h4, h5, h6 { break-after: avoid; }')
    expect(css).toMatch(/:has\(> figcaption, > \.caption[^{]*\{ break-inside: avoid; \}/)
  })
})

describe("a chapter's bundled fonts", () => {
  const theme = paperColors('white', false)
  const settings = engineSettings(DEFAULT_READER_SETTINGS, 'epub', undefined, 'hant')
  const imports = (css: string): string[] => css.split('\n').filter((line) => line.startsWith('@import'))

  it('are imported family by family, only those its style names, before its other rules', () => {
    // all 556 faces in every chapter left about 2 MB in the reader for each chapter laid out
    const css = buildEpubCss(settings, theme, false, false, true)
    expect(imports(css)).toEqual([
      '@import url("fonts/folio-fonts-charis.css");',
      '@import url("fonts/folio-fonts-punctuation-serif-tc.css");'
    ])
    expect(css.split('\n').slice(0, 2)).toEqual(imports(css))
    // the Chinese ones, a hundred files each, are the window's, lent to the chapter
    expect(lentFamilies(css)).toEqual(['Folio Noto Serif TC'])
    // a long chapter is laid out in a blank first (stand-in.ts): it goes before the font, where it is asked for
    const roomy = withBlanks(css)
    expect(roomy).toContain("var(--folio-blank-tc,) 'Folio Noto Serif TC'")
    expect(roomy).not.toContain("Blank'")
    expect(lentFamilies(roomy)).toEqual(['Folio Noto Serif TC', 'Folio Noto Serif TC Blank'])
    expect(withBlanks("a { font-family: 'Folio Noto Serif SC Punctuation', SimSun; }")).toBe("a { font-family: 'Folio Noto Serif SC Punctuation', SimSun; }")
    const huninn = buildEpubCss({ ...settings, fontFamily: 'huninn' }, theme, false, false, true)
    expect(lentFamilies(huninn)).toEqual(['Folio Huninn'])
    expect(imports(huninn).join()).not.toContain('huninn')
    // a Windows font needs none of them
    expect(imports(buildEpubCss({ ...settings, fontFamily: 'mingliu' }, theme, false, false, true))).toEqual([])
    // every family the style names comes with Pagewell, and is imported or lent, whatever the font and the characters
    for (const choice of FONT_CHOICES) {
      for (const script of ['hant', 'hans'] as const) {
        for (const chinese of [false, true]) {
          const reading = engineSettings({ ...DEFAULT_READER_SETTINGS, fontFamily: choice.key }, 'epub', undefined, script)
          const style = buildEpubCss(reading, theme, false, chinese, chinese)
          const named = [...new Set(Array.from(style.matchAll(/'(Folio [^']+)'/g), (m) => m[1]))]
          for (const family of named) expect(BUNDLED_FAMILIES).toContain(family)
          const own = named.filter((family) => !LENT_FAMILIES.includes(family))
          expect(imports(style).sort()).toEqual(own.map((family) => `@import url("${bundledFamilyCssUrl(family)}");`).sort())
          expect(lentFamilies(style).sort()).toEqual(named.filter((family) => LENT_FAMILIES.includes(family)).sort())
        }
      }
    }
  })

  it('are only the families that come with Pagewell, by names that are safe as file names', () => {
    expect(bundledFamilyCssUrl('Folio Noto Serif TC')).toBe('fonts/folio-fonts-noto-serif-tc.css')
    expect(bundledFamilyCssUrl('Folio Punctuation Song SC')).toBe('fonts/folio-fonts-punctuation-song-sc.css')
    for (const family of BUNDLED_FAMILIES) expect(bundledFamilySlug(family)).toMatch(/^[a-z0-9-]+$/)
    // a name that would leave the fonts folder, or the url() or the rule it is set in
    expect(bundledFamilySlug('Folio ../../secrets')).toBeNull()
    expect(bundledFamilySlug('Folio x"); @import url("https://example.com/x.css')).toBeNull()
    expect(bundledFamilySlug("Folio x') ; } body { background: red")).toBeNull()
    expect(bundledFamilyCssUrl('Folio ../../secrets')).toBeNull()
    // a well-formed name of a family that doesn't come with Pagewell
    expect(bundledFamilyCssUrl('Folio Comic Sans')).toBeNull()
    // only the families that come with Pagewell are imported, whatever the text names
    expect(bundledFontImports(`a { font-family: 'Folio ../../x', 'Folio Comic Sans', 'Folio x"); @import url("evil'; }`)).toEqual([])
    expect(bundledFontImports(`a { font-family: 'Folio ../x', 'Folio Charis'; }`)).toEqual(['@import url("fonts/folio-fonts-charis.css");'])
  })

  it('are each in a file of their own, for every family copy-fonts.mjs writes', () => {
    const script = readFileSync(join(__dirname, '..', 'scripts', 'copy-fonts.mjs'), 'utf8')
    expect(script).toContain("const slug = family.replace(/^Folio /, '').toLowerCase().replace(/ /g, '-')")
    expect(script).toContain('`folio-fonts-${slug}${suffix}.css`')
    // a name it can't safely make a file name of stops the build, as does a file outside the folder
    expect(script).toContain("if (!/^[a-z0-9-]+$/.test(slug)) throw new Error(")
    expect(script).toContain('if (!file.startsWith(resolve(dest) + sep)) throw new Error(')
    // the families it writes: the Latin ones and 粉圓 by name, 思源 by their package's name, and
    // the faces cut from 思源宋体 for Pagewell
    const made = JSON.parse(readFileSync(join(__dirname, '..', 'build', 'fonts', 'noto-serif-sc.json'), 'utf8'))
    const cut = [...notoSerifScFaces(made, made.package).map((face) => face.family), ...Object.values(LATIN), ...BLANK_FAMILIES.map(({ blank }) => blank)]
    expect(script).toContain("writeFamily(family, [blank], '-blank')")
    for (const family of BUNDLED_FAMILIES) {
      expect(script.includes(`'${family}'`) || script.includes(`'${family.replace(/^Folio /, '')}'`) || cut.includes(family), family).toBe(true)
    }
  })
})

describe("a chapter's spacing", () => {
  const theme = paperColors('white', false)
  const settings = engineSettings(DEFAULT_READER_SETTINGS, 'epub', undefined, 'hant')

  it('is set into its style as numbers', () => {
    const css = buildEpubCss({ ...settings, lineSpacing: 1.6, characterSpacing: 0.05, wordSpacing: 0.1 }, theme, false, true, true)
    expect(css).toContain('p, li, blockquote, dd, div { line-height: 1.6 !important; }')
    expect(css).toContain('body { letter-spacing: 0.05em !important; }')
    expect(css).toContain('body { word-spacing: 0.1em !important; }')
    expect(css).toContain('round(down, 100%, 1.05em)')
  })

  it('lets the word spaces of a justified paragraph in Latin letters close up a little, unless the reader sets them', () => {
    expect(buildEpubCss(settings, theme, false)).toContain(':where([data-folio-justified]) { word-spacing: -0.04em; }')
    // the reader's own word spacing is the word spacing
    expect(buildEpubCss({ ...settings, wordSpacing: 0.1 }, theme, false)).not.toContain('data-folio-justified')
    // a Chinese page is set as it was
    expect(buildEpubCss(settings, theme, false, false, true)).not.toContain('data-folio-justified')
    expect(buildEpubCss(settings, theme, false, true, true)).not.toContain('data-folio-justified')
  })

  it("is none when a setting isn't a number: settings can come from another PC, with the library", () => {
    const injected = '1; } body { background: url("https://example.com/x.png") } p {' as unknown as number
    for (const value of [injected, NaN, Infinity, null as unknown as number, '0.3' as unknown as number]) {
      const css = buildEpubCss({ ...settings, lineSpacing: value, characterSpacing: value, wordSpacing: value }, theme, false, true, true)
      expect(css).not.toContain('example.com')
      expect(css).not.toMatch(/NaN|Infinity|null/)
      expect(css).not.toContain('line-height: 1.6')
      expect(css).not.toMatch(/letter-spacing|word-spacing/)
      // (the measure of a Chinese paragraph, in whole characters without spacing)
      expect(css).toContain('round(down, 100%, 1em)')
    }
  })
})

describe('an installed font', () => {
  const font = (family: string, facts: Partial<PageFont> = {}): PageFont => ({
    family,
    names: {},
    hant: false,
    hans: false,
    han: false,
    vertical: false,
    bitmaps: [],
    ownMarks: { hant: false, hans: false },
    wideApostrophe: false,
    avoid: facts.bitmaps ?? [],
    ...facts
  })
  const chinese = { han: true, hant: true, vertical: true, ownMarks: { hant: true, hans: true }, wideApostrophe: true }
  const FONTS = [
    font('Courier New'),
    font('DFLiSong', chinese),
    font('DFLiHei', { ...chinese, ownMarks: { hant: false, hans: false } }),
    font('MingLiU', { ...chinese, bitmaps: [11, 12, 13, 15, 16, 20] }),
    font('No Vertical', { ...chinese, vertical: false })
  ]
  beforeAll(() => useInstalledFonts.setState({ looked: new Map([...FONTS.map((f) => [f.family, f] as const), ['Not Here', null] as const]) }))
  afterAll(() => useInstalledFonts.setState({ looked: new Map(), complete: false }))

  const choose = (family: string, typeStyle: TypeStyleId): ReaderSettings => ({
    ...DEFAULT_READER_SETTINGS,
    typeStyle,
    customizations: { [typeStyle]: { fontFamily: installedKey(family) } }
  })
  const shown = (family: string, style: TypeStyleId): string => textStyle(choose(family, style), style).fontFamily

  it("is kept by its name, and stands before the type style's own font", () => {
    expect(installedKey('標楷體')).toBe('local:標楷體')
    expect(installedFamily('local:標楷體')).toBe('標楷體')
    for (const key of ['notoserif', 'local:', '', undefined, 7]) expect(installedFamily(key)).toBeNull()
    expect(chosenFamilies({ customizations: { ming: { fontFamily: 'local:DFLiSong' }, hei: { bold: true }, clear: { fontFamily: 'inter' } } })).toEqual(['DFLiSong'])

    expect(fontCss(shown('DFLiSong', 'ming'))).toBe(`"DFLiSong", ${fontCss('notoserif')}`)
    expect(fontCss(shown('DFLiSong', 'hei'), 'hans')).toBe(`"DFLiSong", ${fontCss('notosans', 'hans')}`)
    expect(fontCss(shown('Courier New', 'classic'))).toBe(`"Courier New", ${fontCss('georgia')}`)
    // As published names no font of its own: the book face
    expect(fontCss(shown('Courier New', 'book'))).toBe(`"Courier New", ${fontCss('charis')}`)
  })

  it("takes a Chinese book's … and —— from a Chinese face, unless its own are drawn as Chinese ones", () => {
    expect(fontCss(shown('Courier New', 'ming'), 'hant', true)).toBe(`'Folio Punctuation Serif TC', "Courier New", ${fontCss('notoserif')}`)
    expect(fontCss(shown('Courier New', 'hei'), 'hans', true)).toBe(`'Folio Punctuation Sans SC', "Courier New", ${fontCss('notosans', 'hans')}`)
    expect(fontCss(shown('DFLiHei', 'hei'), 'hant', true)).toBe(`'Folio Punctuation Sans TC', "DFLiHei", ${fontCss('notosans')}`)
    // its punctuation all from one font: marks close up only within one
    expect(fontCss(shown('DFLiSong', 'ming'), 'hant', true)).toBe(`"DFLiSong", ${fontCss('notoserif')}`)
    // Simplified text in 思源宋体 behind a Latin font keeps the face of every mark; a Chinese font its own
    expect(fontCss(shown('Courier New', 'ming'), 'hans', true, false, true)).toMatch(/^'Folio Noto Serif SC Punctuation', "Courier New", /)
    expect(fontCss(shown('DFLiSong', 'ming'), 'hans', true, false, true)).toMatch(/^"DFLiSong", /)
  })

  it('is set off its bitmap sizes where a size near is drawn from outlines, and stays itself where none is', () => {
    const at = (fontSize: number): ScreenSize => ({ fontSize, pixelRatio: 1 })
    const ming = shown('MingLiU', 'ming')
    expect(screenFit(ming, 'hant', at(70))).toEqual({ px: 14, bitmapFree: false })
    expect(screenFit(ming, 'hant', at(80)).px).toBeCloseTo(17, 9)
    expect(engineSettings(choose('MingLiU', 'ming'), 'epub').fontSize).toBe(100)
    useInstalledFonts.setState((s) => ({ looked: new Map([...s.looked, ['SimSun', font('SimSun', { ...chinese, bitmaps: [12, 13, 14, 15, 16, 17] })]]) }))
    expect(screenFit(shown('SimSun', 'ming'), 'hant', at(80))).toEqual({ px: 15.36, bitmapFree: false })
    // 細明體 sets 17 px text as wide as 18: 80% keeps its own size, and lines of its own
    const even = [14, 16, 18, 20, 22, 24, 26]
    const odd = oddSizes((px) => (px % 2 ? px + 1 : px))
    useInstalledFonts.setState((s) => ({ looked: new Map([...s.looked, ['MingLiU', font('MingLiU', { ...chinese, avoid: [...[12, 13, 15, 16, 20], ...odd] })]]) }))
    const drawn = [70, 80, 90, 100, 110, 120, 135].map((size) => {
      const px = Math.round(screenFit(ming, 'hant', at(size)).px)
      return px % 2 ? px + 1 : px
    })
    expect(drawn).toEqual(even)
    expect(oddSizes((px) => px)).toEqual([])
    // a Latin font before 書卷's 新細明體: the Chinese is kept off its bitmaps, as with Georgia
    expect(screenFit(shown('Courier New', 'classic'), 'hans', at(80))).toEqual(screenFit('georgia', 'hans', at(80)))
    expect(fontCss(shown('Courier New', 'classic'), 'hans', false, true)).toBe(`"Courier New", ${fontCss('georgia', 'hans', false, true)}`)
  })

  it('sets vertical lines only with the shapes punctuation takes there', () => {
    const page = (family: string, vertical: boolean): string => engineSettings(choose(family, 'ming'), 'epub', { vertical }).fontFamily
    expect(page('No Vertical', false)).toBe('ming/local:No Vertical')
    expect(page('No Vertical', true)).toBe('notoserif')
    expect(page('DFLiSong', true)).toBe('ming/local:DFLiSong')
    // a Latin font's Chinese is the type style's
    expect(page('Courier New', true)).toBe('ming/local:Courier New')
  })

  it("shows the type style's own where this PC hasn't got it, and keeps the choice", () => {
    for (const family of ['Not Here', 'Not Looked For Yet']) {
      const settings = choose(family, 'hei')
      expect(textStyle(settings, 'hei').fontFamily).toBe('notosans')
      expect(engineSettings(settings, 'epub').fontFamily).toBe('notosans')
      expect(settings.customizations.hei).toEqual({ fontFamily: installedKey(family) })
      expect(textStyle(choose(family, 'book'), 'book').fontFamily).toBe('original')
    }
    // a key as the settings keep it, given for a font as it is, is no font
    expect(fontChoice('local:Not Here').key).toBe('original')
  })

  it("is listed after our own by its name, a Chinese book's fonts first, and not twice", () => {
    const fonts = [
      font('Verdana'),
      font('Georgia'),
      font('Arial'),
      font('MS Gothic', { han: true }),
      font('DFKai-SB', { ...chinese, names: { 'zh-TW': '標楷體' } }),
      font('MingLiU', { ...chinese, names: { 'zh-TW': '細明體' } }),
      font('SimSun', { ...chinese, hant: false, hans: true, names: { 'zh-CN': '宋体' } })
    ]
    const looked = new Map([...fonts.map((f) => [f.family, f] as const), ['Not Here', null] as const])
    const list = (patch: Partial<Parameters<typeof installedChoices>[1]>): string[] =>
      installedChoices(looked, { chinese: false, script: 'hant', language: 'zh-TW', chosen: null, ...patch }).map((f) => f.label)
    // 標楷體 and Georgia are in our own list
    expect(list({ language: 'en' })).toEqual(['Arial', 'MingLiU', 'MS Gothic', 'SimSun', 'Verdana'])
    expect(list({ chinese: true })[0]).toBe('細明體')
    expect(list({ chinese: true })).toHaveLength(5)
    // ...where a Simplified book is offered 宋体 and 楷体, not 標楷體
    expect(list({ chinese: true, script: 'hans', language: 'zh-CN' })).toEqual(expect.arrayContaining(['細明體', '標楷體']))
    expect(list({ chinese: true, script: 'hans', language: 'zh-CN' })).not.toContain('宋体')
    // the reader's choice is there whatever book it was made for
    expect(list({ chinese: true, script: 'hans', language: 'zh-CN', chosen: 'SimSun' })[0]).toBe('宋体')
  })

  it('is not listed under a name another row has', () => {
    const list = (fonts: PageFont[], language: 'zh-TW' | 'zh-CN' | 'en', script: 'hant' | 'hans' = 'hant'): string[] =>
      installedChoices(new Map(fonts.map((f) => [f.family, f])), { chinese: true, script, language, chosen: null }).map((f) => f.label)
    // our own list has 微軟正黑體 and Georgia, whatever else the font is called and in whichever language
    const named = [
      font('Some Hei', { ...chinese, names: { 'zh-TW': '微軟正黑體' } }),
      font('Other Hei', { ...chinese, names: { 'zh-CN': '微软正黑体' } }),
      font('標楷體', chinese),
      font('GEORGIA'),
      font('Ｇｅｏｒｇｉａ')
    ]
    for (const language of ['zh-TW', 'zh-CN', 'en'] as const) expect(list(named, language)).toEqual([])
    // a Simplified book is offered 微软雅黑 in its place
    expect(list(named.slice(0, 1), 'zh-TW', 'hans')).toEqual(['微軟正黑體'])
    // two fonts of the same Chinese name: their English names tell them apart
    const twins = [font('MingLiU', { ...chinese, names: { 'zh-TW': '細明體' } }), font('Old Ming', { ...chinese, names: { 'zh-TW': '細明體' } }), font('Lone', { ...chinese, names: { 'zh-TW': '獨' } })]
    expect(list(twins, 'zh-TW').sort()).toEqual(['MingLiU', 'Old Ming', '獨'])
    expect(list(twins.slice(1), 'zh-TW').sort()).toEqual(['獨', '細明體'].sort())
  })

  it("writes a font's name into the page's CSS as a name, whatever is in it", () => {
    expect(cssFamily('標楷體')).toBe('"標楷體"')
    expect(cssFamily('AniMe Vision - MB_EN')).toBe('"AniMe Vision - MB_EN"')
    const name = `x"; } </style><script>\\`
    expect(cssFamily(name)).not.toMatch(/[<>;{}/]|[^\\]"./)
    expect(cssFamily('A&B')).toBe('"A\\26 B"')
  })
})
