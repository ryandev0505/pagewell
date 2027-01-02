import { describe, expect, it } from 'vitest'
import { migrateReaderSettings } from '../src/main/library-store'
import { bookSettings, bookTypeStyle, cardTypeStyle, PAPER_COLORS, scrollModeChoice, scrollModeOf, TYPE_STYLE_TYPOGRAPHY, typeStyleChoice } from '../src/shared/reader-themes'
import { DEFAULT_READER_SETTINGS, ReaderSettings } from '../src/shared/types'
import { engineSettings, HIGHLIGHT_ORDER, markStyle, textStyle } from '../src/renderer/src/reader/themes'

/** WCAG contrast ratio of two #rrggbb colours. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string): number => {
    const n = parseInt(hex.slice(1), 16)
    const [r, g, bl] = [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
      const s = v / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl
  }
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('papers', () => {
  it('keep body text readable (WCAG AAA) and links and notes legible on every paper', () => {
    for (const [paper, variants] of Object.entries(PAPER_COLORS)) {
      for (const [mode, c] of Object.entries(variants)) {
        expect(contrast(c.text, c.bg), `${paper} ${mode} text`).toBeGreaterThanOrEqual(7)
        expect(contrast(c.link, c.bg), `${paper} ${mode} link`).toBeGreaterThanOrEqual(4.5)
        expect(contrast(c.secondary, c.bg), `${paper} ${mode} secondary`).toBeGreaterThanOrEqual(3)
      }
    }
  })
})

/** The text layouts of the six themes in 1.0. */
const LAYOUTS_1_0 = {
  standard: TYPE_STYLE_TYPOGRAPHY.book,
  soft: { ...TYPE_STYLE_TYPOGRAPHY.book, fontFamily: 'charis', lineSpacing: 1.6 },
  paper: { ...TYPE_STYLE_TYPOGRAPHY.book, fontFamily: 'georgia', lineSpacing: 1.55, justify: true },
  strong: { ...TYPE_STYLE_TYPOGRAPHY.book, fontFamily: 'inter', bold: true, lineSpacing: 1.5 },
  warm: { ...TYPE_STYLE_TYPOGRAPHY.book, fontFamily: 'palatino', lineSpacing: 1.6 },
  airy: {
    ...TYPE_STYLE_TYPOGRAPHY.book,
    fontFamily: 'georgia',
    lineSpacing: 1.75,
    characterSpacing: 0.01,
    wordSpacing: 0.05,
    margins: 3,
    multipleColumns: false
  }
}

describe('settings from 1.0', () => {
  it('become a paper and a type style', () => {
    expect(migrateReaderSettings({ theme: 'paper' } as never)).toMatchObject({ paper: 'rice', typeStyle: 'classic', customizations: {} })
    expect(migrateReaderSettings({ theme: 'warm' } as never)).toMatchObject({ paper: 'kraft', typeStyle: 'elegant', customizations: {} })
    // 1.0's Strong was bold, which Clear is no longer by default
    expect(migrateReaderSettings({ theme: 'strong' } as never)).toMatchObject({ paper: 'contrast', typeStyle: 'clear', customizations: { clear: { bold: true } } })
    expect(migrateReaderSettings({ theme: 'standard' } as never)).toMatchObject({ paper: 'white', typeStyle: 'book', customizations: {} })
    const migrated = migrateReaderSettings({ theme: 'warm', background: 'auto', fontSize: 120, scrollMode: 'vertical' } as never)
    expect(migrated).toMatchObject({ background: 'auto', fontSize: 120, scrollMode: 'vertical' })
    expect((migrated as unknown as Record<string, unknown>).theme).toBeUndefined()
  })

  it('keep every page looking exactly as before', () => {
    for (const [theme, layout] of Object.entries(LAYOUTS_1_0)) {
      const migrated = migrateReaderSettings({ theme } as never)
      expect(textStyle(migrated), theme).toEqual(layout)
    }
  })

  it('keep the reader’s own adjustments to the theme in use', () => {
    const migrated = migrateReaderSettings({
      theme: 'paper',
      customizations: { paper: { fontFamily: 'charis', justify: false }, warm: { bold: true } }
    } as never)
    expect(migrated.customizations).toEqual({ classic: { fontFamily: 'charis', justify: false } })
    expect(textStyle(migrated)).toEqual({ ...LAYOUTS_1_0.paper, fontFamily: 'charis', justify: false })
  })
})

describe('current settings', () => {
  it('fill in defaults', () => {
    expect(migrateReaderSettings(undefined)).toEqual(DEFAULT_READER_SETTINGS)
  })

  it('are kept as they are', () => {
    const current = {
      paper: 'celadon',
      typeStyle: 'ming',
      background: 'dark',
      customizations: { ming: { lineSpacing: 2 }, hei: { bold: true } },
      fontSize: 135,
      scrollMode: 'vertical'
    }
    expect(migrateReaderSettings(current as never)).toMatchObject(current)
  })

  it('drop values they do not know', () => {
    const migrated = migrateReaderSettings({
      paper: 'papyrus',
      typeStyle: 'gothic',
      background: 'purple',
      scrollMode: 'sideways',
      fontSize: -3,
      customizations: { gothic: { bold: true }, ming: 'not an object', hei: { margins: 3 } }
    } as never)
    expect(migrated).toMatchObject({
      paper: 'white',
      typeStyle: 'book',
      background: 'auto',
      scrollMode: 'paged',
      fontSize: 100,
      customizations: { hei: { margins: 3 } }
    })
  })
})

describe('type styles by script', () => {
  const reader = (patch: Partial<ReaderSettings>): ReaderSettings => ({ ...DEFAULT_READER_SETTINGS, ...patch })

  it('set the year’s review in the choice for the script it is written in', () => {
    // English books in Elegant, Chinese books in 黑體: a Chinese review in 黑體, an English one in Elegant
    const chosen = reader({ typeStyle: 'elegant', chineseTypeStyle: 'hei' })
    expect(cardTypeStyle(chosen, true)).toBe('hei')
    expect(cardTypeStyle(chosen, false)).toBe('elegant')
    // As published names no font: 明體 and Classic
    expect(cardTypeStyle(reader({ typeStyle: 'book' }), true)).toBe('ming')
    expect(cardTypeStyle(reader({ typeStyle: 'book' }), false)).toBe('classic')
    expect(cardTypeStyle(reader({ typeStyle: 'classic', chineseTypeStyle: 'book' }), true)).toBe('ming')
  })

  it('offer a Chinese book the styles made for Chinese text, and other books the others', () => {
    // a choice of one style for every book, from before: each book takes the nearest it is offered
    expect(bookTypeStyle(reader({ typeStyle: 'ming' }), true)).toBe('ming')
    expect(bookTypeStyle(reader({ typeStyle: 'ming' }), false)).toBe('classic')
    expect(bookTypeStyle(reader({ typeStyle: 'hei' }), false)).toBe('clear')
    expect(bookTypeStyle(reader({ typeStyle: 'elegant' }), true)).toBe('ming')
    expect(bookTypeStyle(reader({ typeStyle: 'clear' }), true)).toBe('hei')
    expect(bookTypeStyle(reader({ typeStyle: 'book' }), true)).toBe('book')
    // a choice for Chinese books
    expect(bookTypeStyle(reader({ typeStyle: 'elegant', chineseTypeStyle: 'hei' }), true)).toBe('hei')
    expect(bookSettings(reader({ typeStyle: 'elegant', chineseTypeStyle: 'hei' }), false).typeStyle).toBe('elegant')
  })

  it('keep a reader’s choice for one script when they choose for the other', () => {
    // choosing for an English book keeps the style Chinese books were set in
    const before = reader({ typeStyle: 'hei' })
    const after = reader({ ...before, ...typeStyleChoice(before, 'elegant', false) })
    expect(bookTypeStyle(after, false)).toBe('elegant')
    expect(bookTypeStyle(after, true)).toBe('hei')
    // ...and the other way
    const chinese = reader({ ...after, ...typeStyleChoice(after, 'ming', true) })
    expect(bookTypeStyle(chinese, false)).toBe('elegant')
    expect(bookTypeStyle(chinese, true)).toBe('ming')
  })

  it('are stored, and a style that is not one is dropped', () => {
    expect(migrateReaderSettings({ typeStyle: 'classic', chineseTypeStyle: 'hei' } as never)).toMatchObject({ typeStyle: 'classic', chineseTypeStyle: 'hei' })
    expect(migrateReaderSettings({ typeStyle: 'classic', chineseTypeStyle: 'gothic' } as never).chineseTypeStyle).toBeUndefined()
  })

  it('set Clear in its regular weight', () => {
    expect(TYPE_STYLE_TYPOGRAPHY.clear.bold).toBe(false)
  })
})

describe('a fresh profile', () => {
  it('follows Windows in dark mode', () => {
    expect(DEFAULT_READER_SETTINGS.background).toBe('auto')
    expect(migrateReaderSettings({}).background).toBe('auto')
    // a reader who chose stays with it
    expect(migrateReaderSettings({ background: 'light' }).background).toBe('light')
  })
})

/** Multiplies two #rrggbb colours, as mix-blend-mode: multiply does. */
function multiply(a: string, b: string): string {
  const ch = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const [x, y] = [ch(a), ch(b)]
  return '#' + x.map((v, i) => Math.round((v * y[i]) / 255).toString(16).padStart(2, '0')).join('')
}

/** Lays a colour over another at an opacity. */
function over(top: string, bottom: string, alpha: number): string {
  const ch = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const [t, b] = [ch(top), ch(bottom)]
  return '#' + t.map((v, i) => Math.round(v * alpha + b[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('')
}

/** The largest difference in one channel between two colours. */
function apart(a: string, b: string): number {
  const ch = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const [x, y] = [ch(a), ch(b)]
  return Math.max(...x.map((v, i) => Math.abs(v - y[i])))
}

describe('highlights', () => {
  it('show clearly on every paper, light and dark, and the text stays readable through them', () => {
    for (const [paper, variants] of Object.entries(PAPER_COLORS)) {
      for (const color of HIGHLIGHT_ORDER) {
        const light = markStyle(color, false)
        expect(light['mix-blend-mode']).toBe('multiply')
        const lightGround = multiply(variants.light.bg, light.fill)
        expect(apart(lightGround, variants.light.bg), `${paper} light ${color}`).toBeGreaterThanOrEqual(40)
        // (WCAG AA for body text, under the ink)
        expect(contrast(multiply(variants.light.text, light.fill), lightGround), `${paper} light ${color} text`).toBeGreaterThanOrEqual(4.5)
        const dark = markStyle(color, true)
        const alpha = Number(dark['fill-opacity'])
        const darkGround = over(dark.fill, variants.dark.bg, alpha)
        expect(apart(darkGround, variants.dark.bg), `${paper} dark ${color}`).toBeGreaterThanOrEqual(40)
        expect(contrast(over(dark.fill, variants.dark.text, alpha), darkGround), `${paper} dark ${color} text`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
})

describe('scrolling', () => {
  const reader = (patch: Partial<ReaderSettings>): ReaderSettings => ({ ...DEFAULT_READER_SETTINGS, ...patch })
  const modes = (settings: ReaderSettings): string[] => (['pdf', 'epub'] as const).map((kind) => engineSettings(settings, kind).scrollMode)

  it('is chosen for PDFs and for books apart, whichever was first', () => {
    // as an earlier version saved it, for both
    const both = reader({ scrollMode: 'vertical' })
    expect(modes(both)).toEqual(['vertical', 'vertical'])
    const books = reader({ ...both, ...scrollModeChoice(both, 'paged', false) })
    expect(modes(books)).toEqual(['vertical', 'paged'])
    const pdfs = reader(scrollModeChoice(reader({}), 'horizontal', true))
    expect(modes(pdfs)).toEqual(['horizontal', 'paged'])
  })

  it('goes down only in a book, and not at all in vertical lines and fixed pages', () => {
    expect(scrollModeOf(reader({ scrollMode: 'horizontal' }), false)).toBe('vertical')
    expect(engineSettings(reader({ scrollMode: 'vertical' }), 'epub', { vertical: true }).scrollMode).toBe('paged')
    expect(engineSettings(reader({ scrollMode: 'vertical' }), 'epub', undefined, 'hant', 1, true).scrollMode).toBe('paged')
  })

  it('is apart from how many pages are shown, which PDFs, comics and books each have their own of', () => {
    const two = (settings: ReaderSettings): boolean[] => [engineSettings(settings, 'pdf'), engineSettings(settings, 'epub', undefined, 'hant', 1, true), engineSettings(settings, 'epub')].map((s) => s.multipleColumns)
    expect(two(reader({}))).toEqual([true, true, true])
    expect(two(reader({ pdfTwoPages: false }))).toEqual([false, true, true])
    expect(two(reader({ fixedTwoPages: false }))).toEqual([true, false, true])
    // (until the reader has said, as the type style has its columns)
    expect(two(reader({ typeStyle: 'classic', customizations: { classic: { multipleColumns: false } } }))).toEqual([false, false, false])
    expect(migrateReaderSettings({ pdfTwoPages: 'yes', fixedTwoPages: false } as never)).toMatchObject({ fixedTwoPages: false })
    expect('pdfTwoPages' in migrateReaderSettings({ pdfTwoPages: 'yes' } as never)).toBe(false)
  })

  it('is stored, and one that is none is dropped', () => {
    expect(migrateReaderSettings({ scrollMode: 'paged', pdfScrollMode: 'vertical' })).toMatchObject({ scrollMode: 'paged', pdfScrollMode: 'vertical' })
    expect('pdfScrollMode' in migrateReaderSettings({ pdfScrollMode: 'sideways' } as never)).toBe(false)
  })
})

it('whether a name pressed tells who it is, is as the reader said, and else as the defaults have it then', () => {
  for (const said of [true, false]) expect(migrateReaderSettings({ whoIsThis: said }).whoIsThis).toBe(said)
  for (const odd of [undefined, 'yes', 1, null]) expect(migrateReaderSettings({ whoIsThis: odd } as never).whoIsThis).toBe(DEFAULT_READER_SETTINGS.whoIsThis)
})
