import { LANGUAGES, type ChineseScript } from '@shared/language'
import type { ChineseDisplay, HighlightColor, Language, PaperId, ReaderSettings, ScrollMode, Typography, TypeStyleId } from '@shared/types'
import { isDarkPage, PageColors, PAPER_COLORS, PAPERS, scrollModeOf, TYPE_STYLE_TYPOGRAPHY, TYPE_STYLES } from '@shared/reader-themes'
import type { I18nKey } from '../lib/i18n'
import { chineseHeadingCss, chineseParagraphCss, CREDIT_ATTR, HEADING_ATTR, SOFT_BREAK_ATTR } from './chinese-paragraphs'
import { ALIGNED_ATTR, ALIGNMENTS_KNOWN_ATTR, CHINESE_LEADING, INITIAL_ATTR, JUSTIFIED_ATTR, LATIN_QUOTES_ATTR, LEADING_ATTR, MEASURE_ATTR, PLAIN_ATTR } from './page-marks'
import { cssFamily, installedFamily, installedFont, installedKey, type PageFont } from './installed-fonts'
import { INK_ATTR, INK_VAR } from './engine/ink-pictures'
import { NOTE_MARK_ATTR } from './engine/notes'
import { TYPE_SCALE_VAR } from './engine/type-sizes'

/**
 * A page is a paper (its colours, light or dark) and a type style (a font with its
 * own text layout, which the reader can adjust per style).
 */

/** Resolved page colours of the reader. */
export interface ThemeColors {
  /** paper + variant, e.g. "kraft-dark" — used for CSS hooks */
  id: string
  paper: PaperId
  bg: string
  text: string
  secondary: string
  link: string
  dark: boolean
  /** override the publisher's text colours (every paper except light White) */
  forceColors: boolean
  /** the rice paper's fibre texture behind the page */
  texture: boolean
  /** how PDF pages are tinted */
  pdfTint: PageColors['pdfTint']
  titlebar: { color: string; symbolColor: string; idleSymbolColor: string }
}

export const PAPER_ORDER: PaperId[] = PAPERS
export const TYPE_STYLE_ORDER: TypeStyleId[] = TYPE_STYLES

export const PAPER_LABELS: Record<PaperId, I18nKey> = {
  white: 'paperWhite',
  rice: 'paperRice',
  mist: 'paperMist',
  kraft: 'paperKraft',
  celadon: 'paperCeladon',
  contrast: 'paperContrast'
}

export const TYPE_STYLE_LABELS: Record<TypeStyleId, I18nKey> = {
  book: 'typeBook',
  classic: 'typeClassic',
  elegant: 'typeElegant',
  clear: 'typeClear',
  ming: 'typeMing',
  hei: 'typeHei'
}

export function paperColors(paper: PaperId, dark: boolean): ThemeColors {
  const preset = PAPER_COLORS[paper] ?? PAPER_COLORS.white
  const c = dark ? preset.dark : preset.light
  return {
    id: `${paper}-${dark ? 'dark' : 'light'}`,
    paper,
    bg: c.bg,
    text: c.text,
    secondary: c.secondary,
    link: c.link,
    dark,
    forceColors: c.forceColors,
    texture: c.texture,
    pdfTint: c.pdfTint,
    titlebar: { color: c.bg, symbolColor: c.symbol, idleSymbolColor: c.idleSymbol }
  }
}

/** The page colours in use (the dark page while Pagewell is dark, with the Automatic background). */
export function readerThemeColors(settings: ReaderSettings, systemDark: boolean): ThemeColors {
  return paperColors(settings.paper, isDarkPage(settings, systemDark))
}

/** A type style's default text layout merged with the reader's changes to it. */
export function textStyle(settings: ReaderSettings, style: TypeStyleId = settings.typeStyle): Required<Typography> {
  const out = { ...(TYPE_STYLE_TYPOGRAPHY[style] ?? TYPE_STYLE_TYPOGRAPHY.book) }
  for (const [k, v] of Object.entries(settings.customizations?.[style] ?? {})) {
    if (v !== undefined) (out as Record<string, unknown>)[k] = v
  }
  out.fontFamily = shownFontKey(out.fontFamily, style)
  return out
}

export function isCustomized(settings: ReaderSettings, style: TypeStyleId): boolean {
  return Object.values(settings.customizations?.[style] ?? {}).some((v) => v !== undefined)
}

/** Everything the reading engines need, resolved from the persisted settings. */
export interface EngineSettings {
  /**
   * the text size (% of the default) the page is set at: the reader's, or near it where the
   * font's Chinese face would be drawn from bitmaps (see MING_BITMAPS)
   */
  fontSize: number
  /** the key of the font the page is set in on this PC: the type style's own where the reader's choice isn't installed */
  fontFamily: string
  bold: boolean
  lineSpacing: number
  characterSpacing: number
  wordSpacing: number
  justify: boolean
  hyphenate: boolean
  scrollMode: ScrollMode
  /** true for vertical or horizontal scrolling */
  scrolled: boolean
  /** two pages side by side when the window is wide enough */
  multipleColumns: boolean
  /** a narrow space between Chinese and Latin text */
  cjkSpacing: boolean
  /** this book's Simplified text shown in Traditional characters (EPUB) */
  traditional: boolean
  /** ...with Taiwan terms */
  taiwanTerms: boolean
  /** this book's Traditional text shown in Simplified characters (EPUB) */
  simplified: boolean
  /** ...with mainland terms */
  mainlandTerms: boolean
  /** the characters the page shows, which pick the face of a Chinese font */
  script: ChineseScript
  /** this book set in vertical lines, pages turning right to left (EPUB) */
  vertical: boolean
  /** a type style made for Chinese text (明體, 黑體): a Chinese book gets a book's paragraphs */
  chineseStyle: boolean
  /** the font's Chinese face left out: drawn from bitmaps at this size and every size near it */
  bitmapFree: boolean
}

/** Vertical lines need room between them: at least this line spacing. */
export const VERTICAL_LINE_SPACING = 1.85

export function engineSettings(
  settings: ReaderSettings,
  kind: 'epub' | 'pdf' | null,
  chinese?: ChineseDisplay,
  script: ChineseScript = 'hant',
  pixelRatio = 1,
  /** a book of fixed pages: they turn, and nothing of the type applies */
  fixedLayout = false
): EngineSettings {
  const style = textStyle(settings)
  const vertical = kind === 'epub' && !fixedLayout && !!chinese?.vertical
  // one conversion at a time: a book is Simplified or Traditional
  const traditional = kind === 'epub' && !!chinese?.traditional
  const simplified = kind === 'epub' && !traditional && !!chinese?.simplified
  // (vertical text always turns pages)
  const scrollMode: ScrollMode = vertical || fixedLayout ? 'paged' : scrollModeOf(settings, kind === 'pdf')
  const size: ScreenSize = { fontSize: settings.fontSize, pixelRatio }
  const fontFamily = vertical && !setsVerticalLines(style.fontFamily) ? defaultFontKey(settings.typeStyle) : style.fontFamily
  const fit = screenFit(fontFamily, script, size)
  return {
    fontSize: fit.px === screenPx(size) ? settings.fontSize : (100 * fit.px) / (16 * TEXT_SCALE * pixelRatio),
    fontFamily,
    bold: style.bold,
    lineSpacing: vertical ? Math.max(style.lineSpacing || 0, VERTICAL_LINE_SPACING) : style.lineSpacing,
    characterSpacing: style.characterSpacing,
    wordSpacing: style.wordSpacing,
    justify: style.justify,
    hyphenate: settings.autoHyphenation,
    scrollMode,
    scrolled: scrollMode !== 'paged',
    // (of pages that have no columns, whether two are shown side by side)
    multipleColumns: (kind === 'pdf' ? settings.pdfTwoPages : fixedLayout ? settings.fixedTwoPages : undefined) ?? style.multipleColumns,
    cjkSpacing: settings.cjkSpacing,
    traditional,
    taiwanTerms: traditional && !!chinese?.taiwanTerms,
    simplified,
    mainlandTerms: simplified && !!chinese?.mainlandTerms,
    script,
    vertical,
    chineseStyle: settings.typeStyle === 'ming' || settings.typeStyle === 'hei',
    bitmapFree: fit.bitmapFree
  }
}

/** Horizontal page margins in px for the margins slider (0..4). */
export const MARGIN_STEPS = [6, 16, 28, 56, 100]

export function marginPx(level: number): number {
  return MARGIN_STEPS[Math.max(0, Math.min(MARGIN_STEPS.length - 1, Math.round(level)))]
}

type Names = Record<Language, string>

/** A font as it is set for text in one script: its name and its CSS font-family stack. */
export interface FontFace {
  /** one name for a Latin font; a Chinese font's name in each interface language */
  label: string | Names
  /** CSS font-family stack; empty = the publisher's fonts */
  css: string
  /** a Latin font's stack for a Chinese book, which takes its punctuation (…——·, and a Simplified book its “”) from a Chinese face */
  chineseCss?: string
  /** the stack for a Chinese book's horizontal lines, where it differs: Simplified text in 思源宋体 takes all its punctuation from one face (SERIF_PUNCTUATION_SC) */
  horizontalCss?: string
  /** the Chinese face's bitmap sizes, and what is set at them (see MING_BITMAPS) */
  bitmaps?: Bitmaps
}

type Stacks = { css: string; chineseCss: string; horizontalCss?: string }

interface Bitmaps {
  /** sizes in whole screen pixels at which the Chinese face is drawn from bitmaps (an installed font's: PageFont.avoid) */
  px: number[]
  /** the stacks without the face, where no size close enough is drawn from outlines; a font the reader chose by name is kept, bitmaps and all */
  without?: Stacks
}

/**
 * A reading font, in the face for Traditional characters (and Latin text) and the face for
 * Simplified ones. A Chinese font is drawn for one region's characters, so Simplified text
 * gets the Simplified face: 思源宋體 TC becomes 思源宋体 SC, 新細明體 becomes 宋体.
 */
export interface FontChoice {
  key: string
  /** a Chinese font: it draws ’ as a quotation mark, a character wide, in an English word too (apostrophes.ts) */
  wideApostrophe?: boolean
  hant: FontFace
  hans: FontFace
}

// Chinese text in a Latin font falls back to 思源宋體 (bundled), in the face for the characters shown
const SERIF: Record<ChineseScript, string> = {
  hant: "'Folio Noto Serif TC', PMingLiU, MingLiU, serif",
  hans: "'Folio Noto Serif SC', SimSun, serif"
}
const SANS: Record<ChineseScript, string> = {
  hant: "'Microsoft JhengHei', 'Microsoft JhengHei UI', sans-serif",
  hans: "'Microsoft YaHei', 'Microsoft YaHei UI', sans-serif"
}
// 楷書 where Windows has it (標楷體 comes with Traditional Chinese Windows, 楷体 with
// Simplified), else 思源宋體; 標楷體 has hardly any Simplified characters
const KAI: Record<ChineseScript, string> = {
  hant: `DFKai-SB, ${SERIF.hant}`,
  hans: `KaiTi, STKaiti, ${SERIF.hans}`
}
// Windows' own 明體, the type of Taiwan's printed books (新細明體 comes with Traditional
// Chinese Windows, 宋体 with Simplified), else 思源宋體: Georgia's Chinese (書卷), so that
// it reads apart from 明體's 思源宋體
const MING: Record<ChineseScript, string> = {
  hant: "PMingLiU, MingLiU, 'Folio Noto Serif TC', serif",
  hans: "SimSun, NSimSun, 'Folio Noto Serif SC', serif"
}
const CHINESE = { serif: SERIF, sans: SANS, kai: KAI, ming: MING }
// 新細明體 and 宋体 hold bitmaps for small text, which Windows draws at these sizes (screen
// pixels, rounded) instead of their outlines: hard-edged characters beside smoothed Latin
// ones; below 12 px, too. Their outlines are drawn at whole pixels. So a text size that falls
// on a bitmap is set, spacing and all, at the nearest whole size drawn from outlines, each
// larger than the size below: on a 1× screen 70% (13.44 px) at 14 px, 80% at 17, 90% at 18.
// Where none is within 12% (宋体's bitmaps run from 12 to 17 px), the Chinese is 思源宋體.
const MING_BITMAPS: Record<ChineseScript, number[]> = {
  hant: [12, 13, 15, 16, 20],
  hans: [12, 13, 14, 15, 16, 17]
}
const MAX_NUDGE = 0.12

/** The size of text on the screen: the reading text at a text size (FONT_SIZES) on a screen of this scale, or `px` screen pixels. */
export type ScreenSize = { fontSize: number; pixelRatio: number } | { px: number }

/** Text of this size in screen pixels: the reading text is the browser's 16px at the reading size. */
export function screenPx(size: ScreenSize): number {
  return 'px' in size ? size.px : (16 * textPercent(size.fontSize) * size.pixelRatio) / 100
}

/** The reading text's size, % of the browser's 16px. */
function textPercent(fontSize: number): number {
  return Math.round(fontSize * TEXT_SCALE * 1000) / 1000
}

/** The whole size nearest `px` at which a face with these bitmaps is drawn from outlines, `floor` or larger; null when none is within 12%. */
function outlineSize(px: number, bitmaps: number[], floor = 12): number | null {
  let best: number | null = null
  for (let n = Math.max(floor, Math.ceil(px * (1 - MAX_NUDGE))); n <= px * (1 + MAX_NUDGE); n++) {
    if (!bitmaps.includes(n) && (best === null || Math.abs(n - px) < Math.abs(best - px))) best = n
  }
  return best
}

/**
 * How much to scale a face with these bitmaps for text of this size: 1 where it is drawn
 * from outlines as it is; null where no size close enough is. Each of the reading text's
 * sizes gets a size larger than the one below.
 */
export function bitmapNudge(size: ScreenSize, bitmaps: number[]): number | null {
  const px = screenPx(size)
  let target: number | null = null
  if ('px' in size || !FONT_SIZES.includes(size.fontSize)) target = outlineSize(px, bitmaps)
  else {
    let floor = 12
    for (const step of FONT_SIZES) {
      const n = outlineSize(screenPx({ fontSize: step, pixelRatio: size.pixelRatio }), bitmaps, floor)
      if (step === size.fontSize) {
        target = n
        break
      }
      if (n !== null) floor = n + 1
    }
  }
  return target === null ? null : target === Math.round(px) ? 1 : target / px
}

/**
 * How a font is set for text of a size on the screen: at `px` screen pixels, nudged where
 * its Chinese face would be drawn from bitmaps; or without that face (`bitmapFree`).
 */
export function screenFit(key: string | undefined, script: ChineseScript, size: ScreenSize): { px: number; bitmapFree: boolean } {
  const px = screenPx(size)
  const bitmaps = fontChoice(key)[script].bitmaps
  const nudge = bitmaps ? bitmapNudge(size, bitmaps.px) : 1
  return nudge === null ? { px, bitmapFree: !!bitmaps?.without } : { px: px * nudge, bitmapFree: false }
}

// A Latin font sets the punctuation Chinese text shares with Latin text as Latin: the
// ellipsis (……) on the baseline, dashes narrow. A Chinese book takes them from a Chinese face
// instead, in the middle of the line and a character wide: these families hold those marks
// alone (folio-fonts.css), and the Simplified ones its quotation marks (“”) as well; ’ stays
// an English apostrophe. 標楷體, 新細明體 and 宋体 have their own;
// 微軟正黑體, 微軟雅黑 and 楷体 put the ellipsis on the baseline as well, so sans text takes
// 思源黑體's and Simplified 楷书 思源宋体's.
const PUNCTUATION: Record<keyof typeof CHINESE, Record<ChineseScript, string>> = {
  serif: { hant: "'Folio Punctuation Serif TC'", hans: "'Folio Punctuation Serif SC'" },
  sans: { hant: "'Folio Punctuation Sans TC'", hans: "'Folio Punctuation Sans SC'" },
  kai: { hant: "'Folio Punctuation Kai TC'", hans: "'Folio Punctuation Serif SC'" },
  ming: { hant: "'Folio Punctuation Ming TC'", hans: "'Folio Punctuation Song SC'" }
}

// Horizontal lines of Simplified text set in 思源宋体 take every punctuation mark from one face
// that holds them all (copy-fonts.mjs), as a mainland book sets them: a pair of marks closes
// up (？” ：“ 。’), by the font's own rules, only where one font file draws both, and the
// font's slices spread the marks over a dozen files (？” stood a character apart). It holds ‘’
// as well, which quote inside “” there, a character wide as “” are (an element with English
// apostrophes keeps the fonts it had: buildEpubCss). Vertical lines keep their marks.
const SERIF_PUNCTUATION_SC = "'Folio Noto Serif SC Punctuation'"

/**
 * Windows' fonts for the signs the bundled Latin fonts don't have (‡ ≤ ≥ ≠ √ ∞ → ⅓ ‰): without
 * them a page in Latin letters took them from its Chinese face, thin and a character wide.
 * (A Chinese book keeps that face's: they are its own.)
 */
const SIGNS = { serif: 'Cambria', sans: "'Segoe UI'" }

const latin = (key: string, name: string, family: string, chinese: keyof typeof CHINESE, signs?: keyof typeof SIGNS): FontChoice => {
  const stacks = (group: keyof typeof CHINESE, script: ChineseScript): Stacks => ({
    css: `${family}, ${signs ? `${SIGNS[signs]}, ` : ''}${CHINESE[group][script]}`,
    chineseCss: `${PUNCTUATION[group][script]}, ${family}, ${CHINESE[group][script]}`,
    ...(group === 'serif' && script === 'hans' && { horizontalCss: `${SERIF_PUNCTUATION_SC}, ${family}, ${CHINESE[group][script]}` })
  })
  const face = (script: ChineseScript): FontFace => ({
    label: name,
    ...stacks(chinese, script),
    ...(chinese === 'ming' && { bitmaps: { px: MING_BITMAPS[script], without: stacks('serif', script) } })
  })
  return { key, hant: face('hant'), hans: face('hans') }
}
const names = (zhTW: string, zhCN: string, en: string): Names => ({ 'zh-TW': zhTW, 'zh-CN': zhCN, en })

/** Reading fonts: Windows fonts and the open-licensed (SIL OFL) fonts that come with Pagewell ('Folio …' family names are internal, from the app's earlier name). */
export const FONT_CHOICES: FontChoice[] = [
  { key: 'original', hant: { label: '', css: '' }, hans: { label: '', css: '' } },
  latin('georgia', 'Georgia', 'Georgia', 'ming'),
  // Palatino is drawn from pen lettering; its Chinese is 楷書, the brush hand (典雅)
  latin('palatino', 'Palatino Linotype', "'Palatino Linotype', 'Book Antiqua'", 'kai'),
  latin('times', 'Times New Roman', "'Times New Roman'", 'serif'),
  latin('segoe', 'Segoe UI', "'Segoe UI'", 'sans'),
  latin('charis', 'Charis SIL', "'Folio Charis'", 'serif', 'serif'),
  latin('crimson', 'Crimson Pro', "'Folio Crimson'", 'serif', 'serif'),
  latin('sourceserif', 'Source Serif 4', "'Folio Source Serif'", 'serif', 'serif'),
  latin('inter', 'Inter', "'Folio Inter'", 'sans', 'sans'),
  latin('fira', 'Fira Sans', "'Folio Fira Sans'", 'sans', 'sans'),
  {
    key: 'jhenghei',
    wideApostrophe: true,
    hant: { label: names('微軟正黑體', '微软正黑体', 'Microsoft JhengHei'), css: SANS.hant },
    hans: { label: names('微軟雅黑', '微软雅黑', 'Microsoft YaHei'), css: SANS.hans }
  },
  {
    key: 'notoserif',
    wideApostrophe: true,
    hant: { label: names('思源宋體', '思源宋体', 'Noto Serif TC'), css: SERIF.hant },
    hans: { label: names('思源宋體', '思源宋体', 'Noto Serif SC'), css: SERIF.hans, horizontalCss: `${SERIF_PUNCTUATION_SC}, ${SERIF.hans}` }
  },
  {
    key: 'mingliu',
    wideApostrophe: true,
    hant: { label: names('新細明體', '新细明体', 'PMingLiU'), css: 'PMingLiU, MingLiU, serif' },
    hans: { label: names('宋體', '宋体', 'SimSun'), css: 'SimSun, NSimSun, serif' }
  },
  {
    key: 'kai',
    wideApostrophe: true,
    hant: { label: names('標楷體', '标楷体', 'DFKai-SB'), css: 'DFKai-SB, KaiTi, serif' },
    hans: { label: names('楷體', '楷体', 'KaiTi'), css: 'KaiTi, STKaiti, DFKai-SB, serif' }
  },
  {
    key: 'notosans',
    wideApostrophe: true,
    hant: { label: names('思源黑體', '思源黑体', 'Noto Sans TC'), css: `'Folio Noto Sans TC', ${SANS.hant}` },
    hans: { label: names('思源黑體', '思源黑体', 'Noto Sans SC'), css: `'Folio Noto Sans SC', ${SANS.hans}` }
  },
  // drawn for Traditional characters, with the Simplified ones too
  {
    key: 'huninn',
    hant: { label: names('jf open 粉圓', 'jf open 粉圆', 'jf open Huninn'), css: `'Folio Huninn', ${SANS.hant}` },
    hans: { label: names('jf open 粉圓', 'jf open 粉圆', 'jf open Huninn'), css: `'Folio Huninn', ${SANS.hans}` }
  }
]

/** Font keys saved by earlier versions (other retired keys fall back to the publisher's font). */
const LEGACY_FONTS: Record<string, string> = {
  charter: 'charis',
  songti: 'mingliu',
  kaiti: 'kai',
  yuanti: 'huninn',
  cambria: 'charis',
  yahei: 'jhenghei'
}

export function normalizeFontKey(key: string | undefined): string {
  if (!key) return 'original'
  const k = LEGACY_FONTS[key] ?? key
  return FONT_CHOICES.some((f) => f.key === k) ? k : 'original'
}

/** The font a type style is set in unless the reader chooses another. */
export function defaultFontKey(style: TypeStyleId): string {
  return (TYPE_STYLE_TYPOGRAPHY[style] ?? TYPE_STYLE_TYPOGRAPHY.book).fontFamily
}

/**
 * The key of the font a type style is shown in, for the one the settings keep. An installed
 * font's (local:標楷體) is shown as ming/local:標楷體: what it can't draw comes from the type
 * style's own font, so the style is part of what the page is set in. Where this PC hasn't got
 * the font, or hasn't looked yet, it is the style's own; the settings keep the choice.
 */
function shownFontKey(key: string | undefined, style: TypeStyleId): string {
  const family = installedFamily(key)
  if (family === null) return normalizeFontKey(key)
  return installedFont(family) ? `${style}/${key}` : defaultFontKey(style)
}

/** The installed font and the type style of a key shownFontKey gave, if it is one. */
function shownInstalledFont(key: string | undefined): { font: PageFont; style: TypeStyleId } | null {
  const slash = key?.indexOf('/') ?? -1
  const style = key?.slice(0, slash) as TypeStyleId
  const family = slash > 0 && TYPE_STYLES.includes(style) ? installedFamily(key!.slice(slash + 1)) : null
  const font = family !== null && installedFont(family)
  return font ? { font, style } : null
}

/** Whether vertical lines can be set in a font: not in an installed Chinese one without the shapes punctuation takes there. */
export function setsVerticalLines(key: string | undefined): boolean {
  const font = shownInstalledFont(key)?.font
  return !font || !font.han || font.vertical
}

/** The Chinese fonts behind each type style's own font. */
const BEHIND: Record<TypeStyleId, keyof typeof CHINESE> = { book: 'serif', classic: 'ming', elegant: 'kai', clear: 'sans', ming: 'serif', hei: 'sans' }

/** An installed font as a reading font of a type style: before the style's own, which draws what it hasn't got. */
function installedChoice(font: PageFont, style: TypeStyleId): FontChoice {
  const family = cssFamily(font.family)
  const own = fontChoice(style === 'book' ? BOOK_FONT : defaultFontKey(style))
  const face = (script: ChineseScript): FontFace => {
    const stacks = (css: string, group: keyof typeof CHINESE): Stacks => ({
      css: `${family}, ${css}`,
      // the marks Chinese text shares with Latin text, as for a font of our own; a Chinese font
      // that draws them as Chinese ones keeps all its punctuation: marks close up, and sit
      // right, only within one font
      chineseCss: font.ownMarks[script] ? `${family}, ${css}` : `${PUNCTUATION[group][script]}, ${family}, ${css}`,
      ...(!font.han && group === 'serif' && script === 'hans' && { horizontalCss: `${SERIF_PUNCTUATION_SC}, ${family}, ${css}` })
    })
    const { css, bitmaps } = own[script]
    return {
      label: font.family,
      ...stacks(css, BEHIND[style]),
      ...(font.han
        ? font.avoid.length && { bitmaps: { px: font.avoid } }
        : bitmaps?.without && { bitmaps: { px: bitmaps.px, without: stacks(bitmaps.without.css, 'serif') } })
    }
  }
  return { key: installedKey(font.family), wideApostrophe: font.wideApostrophe, hant: face('hant'), hans: face('hans') }
}

export function fontChoice(key: string | undefined): FontChoice {
  const installed = shownInstalledFont(key)
  if (installed) return installedChoice(installed.font, installed.style)
  const k = normalizeFontKey(key)
  return FONT_CHOICES.find((f) => f.key === k) ?? FONT_CHOICES[0]
}

/**
 * CSS font-family stack for a reading font, for text in a script; empty = the publisher's
 * fonts. `chinese`: for a Chinese book (or passage). `bitmapFree`: without its Chinese face,
 * where Windows would draw it from bitmaps (screenFit). `horizontal`: for a Chinese book's
 * horizontal lines (FontFace.horizontalCss).
 */
export function fontCss(key: string | undefined, script: ChineseScript = 'hant', chinese = false, bitmapFree = false, horizontal = false): string {
  const choice = fontChoice(key)[script]
  const face = (bitmapFree && choice.bitmaps?.without) || choice
  return (chinese && ((horizontal && face.horizontalCss) || face.chineseCss)) || face.css
}

/** A reading font's name as the font list shows it: the face that sets text in this script. */
export function fontLabel(choice: FontChoice, language: Language, script: ChineseScript): string {
  const label = choice[script].label
  return typeof label === 'string' ? label : label[language]
}

/** An installed font's name in the font list. */
export function installedLabel(font: PageFont, language: Language): string {
  if (language === 'en') return font.family
  return font.names[language] ?? font.names[language === 'zh-TW' ? 'zh-CN' : 'zh-TW'] ?? font.family
}

/**
 * The installed fonts the font list offers after our own, by name: those for the book's
 * characters first, for a Chinese book. Not the ones in the list already (新細明體, Georgia),
 * by any of their names, unless one of them is the reader's choice, made for a book in the
 * other characters. A name that two of them have is no help: those go by their English names.
 */
export function installedChoices(
  looked: ReadonlyMap<string, PageFont | null>,
  { chinese, script, language, chosen }: { chinese: boolean; script: ChineseScript; language: Language; chosen: string | null }
): { family: string; label: string }[] {
  // (CSS finds a font whatever the case of its name)
  const plain = (name: string): string => name.normalize('NFKC').toLowerCase()
  const listed = new Set(FONT_CHOICES.flatMap((f) => LANGUAGES.map((l) => plain(fontLabel(f, l, script)))))
  const offered = [...looked.values()]
    .filter((f) => f !== null)
    .filter((f) => f.family === chosen || ![f.family, ...Object.values(f.names)].some((name) => listed.has(plain(name))))
    .map((f) => ({ family: f.family, label: installedLabel(f, language), first: chinese && f[script] }))
  const having = new Map<string, number>()
  for (const { label } of offered) having.set(plain(label), (having.get(plain(label)) ?? 0) + 1)
  const collator = new Intl.Collator(language)
  return offered
    .map((f) => (having.get(plain(f.label))! > 1 ? { ...f, label: f.family } : f))
    .sort((a, b) => Number(b.first) - Number(a.first) || collator.compare(a.label, b.label))
    .map(({ family, label }) => ({ family, label }))
}

/** The font families that come with Pagewell: scripts/copy-fonts.mjs writes a stylesheet for each. */
export const BUNDLED_FAMILIES: readonly string[] = [
  'Folio Charis',
  'Folio Crimson',
  'Folio Source Serif',
  'Folio Inter',
  'Folio Fira Sans',
  'Folio Huninn',
  'Folio Noto Sans TC',
  'Folio Noto Serif TC',
  'Folio Noto Sans SC',
  'Folio Noto Serif SC',
  'Folio Noto Serif SC Punctuation',
  'Folio Noto Serif TC Blank',
  'Folio Noto Serif SC Blank',
  'Folio Punctuation Serif TC',
  'Folio Punctuation Serif SC',
  'Folio Punctuation Sans TC',
  'Folio Punctuation Sans SC',
  'Folio Punctuation Kai TC',
  'Folio Punctuation Ming TC',
  'Folio Punctuation Song SC',
  'Folio Apostrophe Serif',
  'Folio Apostrophe Sans'
]

/** A family's part of its stylesheet's name (folio-fonts-<slug>.css): letters, digits and dashes, or null. */
export function bundledFamilySlug(family: string): string | null {
  const slug = family.replace(/^Folio /, '').toLowerCase().replace(/ /g, '-')
  return /^[a-z0-9-]+$/.test(slug) ? slug : null
}

/**
 * URL of a bundled family's @font-face rules, absolute, so EPUB content documents can @import
 * it; null for a family that doesn't come with Pagewell. `part`: its other letters
 * (withMoreLetters).
 */
export function bundledFamilyCssUrl(family: string, part: '' | '-more' = ''): string | null {
  const slug = BUNDLED_FAMILIES.includes(family) ? bundledFamilySlug(family) : null
  if (!slug) return null
  const file = `fonts/folio-fonts-${slug}${part}.css`
  return typeof document === 'undefined' ? file : new URL(file, document.baseURI).href
}

/** The large ones, a hundred files each: lent to each chapter (lent-fonts.ts) and not imported by it. */
export const LENT_FAMILIES: readonly string[] = ['Folio Huninn', 'Folio Noto Sans TC', 'Folio Noto Serif TC', 'Folio Noto Sans SC', 'Folio Noto Serif SC']

/**
 * Those of them that have a font with one blank for every Chinese character, as wide and as high
 * (scripts/make-regular-serif.py), and the variable that names it where a chapter is laid out in
 * it before its characters are read (engine/stand-in.ts).
 */
export const BLANK_FAMILIES: readonly { family: string; blank: string; variable: string }[] = [
  { family: 'Folio Noto Serif TC', blank: 'Folio Noto Serif TC Blank', variable: '--folio-blank-tc' },
  { family: 'Folio Noto Serif SC', blank: 'Folio Noto Serif SC Blank', variable: '--folio-blank-sc' }
]

/** A style with room for the blank before the font it stands in for: none is named until the variable is set. */
export const withBlanks = (css: string): string =>
  BLANK_FAMILIES.reduce((text, { family, variable }) => text.replaceAll(`'${family}'`, `var(${variable},) '${family}'`), css)

/** Those that a style names, and the blanks it has room for. */
export const lentFamilies = (css: string): string[] => [
  ...LENT_FAMILIES.filter((family) => css.includes(`'${family}'`)),
  ...BLANK_FAMILIES.filter(({ variable }) => css.includes(variable)).map(({ blank }) => blank)
]

/**
 * The @imports of the bundled fonts the reader's style for a chapter names (never a book's
 * own CSS), and of no others, the lent ones apart: only families from BUNDLED_FAMILIES, by their names. Every
 * family's faces in every chapter (556 of them, most slices of the Chinese fonts) left about
 * 2 MB in the reader for each chapter laid out, which no garbage collection gave back.
 */
export function bundledFontImports(css: string): string[] {
  return BUNDLED_FAMILIES.filter((family) => css.includes(`'${family}'`) && !LENT_FAMILIES.includes(family)).flatMap((family) => {
    const url = bundledFamilyCssUrl(family)
    return url ? [`@import url("${url}");`] : []
  })
}

/**
 * The bundled Latin families whose faces for other letters are in a stylesheet of their own
 * (folio-fonts-<family>-more.css, scripts/latin-faces.mjs).
 */
export const MORE_LETTERS_FAMILIES: readonly string[] = ['Folio Charis', 'Folio Crimson', 'Folio Source Serif', 'Folio Inter', 'Folio Fira Sans']

/**
 * A letter or a mark that those faces hold: the accented letters of central Europe (ł, š), the
 * phonetic alphabet, Greek, Cyrillic, Vietnamese, † and №. Not the few that a page in English
 * or French has in the main faces (œ, ı, ʻ).
 */
const MORE_LETTERS =
  /[\u0100-\u0130\u0132-\u0151\u0154-\u02ba\u02bd-\u02c5\u02c8\u02cc\u02ce-\u02d7\u02dd-\u052f\u1c80-\u1c8a\u1d00-\u1fff\u2020\u20a0-\u20ab\u20ad-\u20c4\u2113\u2116\u2c60-\u2c7f\u2de0-\u2dff\ua640-\ua69f\ua720-\ua7ff\ufe2e\ufe2f]/

/**
 * The reader's style for a chapter with this text: the other letters of its Latin font are
 * imported only for a chapter that has some. (20 to 24 faces a family, which a chapter in
 * English or Chinese would keep in memory for nothing.) They go first: a browser looks for a
 * letter in the face declared last, so the main faces still draw all that they have.
 */
export function withMoreLetters(css: string, text: string): string {
  if (!MORE_LETTERS.test(text)) return css
  const imports = MORE_LETTERS_FAMILIES.filter((family) => css.includes(`'${family}'`)).map(
    (family) => `@import url("${bundledFamilyCssUrl(family, '-more')}");`
  )
  return [...imports, css].join('\n')
}

export const FONT_SIZES = [70, 80, 90, 100, 110, 120, 135, 150, 170, 190, 215, 240]

export function stepFontSize(current: number, dir: 1 | -1): number {
  const idx = FONT_SIZES.findIndex((s) => s >= current)
  const base = idx < 0 ? FONT_SIZES.length - 1 : idx
  return FONT_SIZES[Math.max(0, Math.min(FONT_SIZES.length - 1, base + dir))]
}

/** The highlighter inks offered, in the order of a pen case; underlining is its own command. */
export const HIGHLIGHT_ORDER: HighlightColor[] = ['yellow', 'orange', 'green', 'blue', 'pink']
/** Every way to mark text, for menus: the inks, then underline. */
export const MARK_STYLES: HighlightColor[] = [...HIGHLIGHT_ORDER, 'underline']

export const HIGHLIGHT_COLORS: Record<HighlightColor, string> = {
  yellow: '#ffd43b',
  orange: '#ffa94d',
  green: '#8ce06b',
  blue: '#74b6ff',
  pink: '#ff8fbd',
  purple: '#c9a0ff',
  underline: '#d8483b'
}

/**
 * Each ink as it lies on a light paper: a pastel of it, multiplied with the page, so it
 * darkens a tinted paper (rice, kraft) as it does white, and the text under it keeps its
 * black. (The ink itself at two fifths, as before, was all but lost on white: #fff7da.)
 */
export const HIGHLIGHT_FILLS: Record<HighlightColor, string> = {
  yellow: '#ffe98f',
  orange: '#ffcf9e',
  green: '#cdebb0',
  blue: '#c7ddf7',
  pink: '#f8c8d8',
  purple: '#e0cffb',
  underline: '#d8483b'
}

/**
 * On a dark paper, how much of the ink itself lies over the page and its light text: a
 * quarter shows on every dark paper and leaves the text readable through it (4.5:1 and
 * more; at two fifths, as before, the text on mist paper under yellow fell to 3.4:1).
 */
const DARK_INK_OPACITY = 0.25

/** How a highlight or an underline is drawn over a light or a dark page (SVG attributes). */
export function markStyle(color: HighlightColor, dark: boolean): Record<string, string> {
  if (color === 'underline') return { stroke: HIGHLIGHT_COLORS.underline, 'stroke-opacity': '0.95', 'stroke-width': '2' }
  return dark
    ? { fill: HIGHLIGHT_COLORS[color], 'fill-opacity': String(DARK_INK_OPACITY), 'mix-blend-mode': 'normal' }
    : { fill: HIGHLIGHT_FILLS[color], 'fill-opacity': '1', 'mix-blend-mode': 'multiply' }
}

export const HIGHLIGHT_LABELS: Record<HighlightColor, I18nKey> = {
  yellow: 'colorYellow',
  orange: 'colorOrange',
  green: 'colorGreen',
  blue: 'colorBlue',
  pink: 'colorPink',
  purple: 'colorPurple',
  underline: 'colorUnderline'
}

/**
 * A comfortable default reading size: the text-size setting (100% = default)
 * is scaled up from the browser's 16px.
 */
export const TEXT_SCALE = 1.2

/**
 * The word spacing of a justified paragraph in Latin letters, in ems: its spaces close up
 * to about 85% of the font's own (Charis's space is 0.29em, Georgia's 0.24em), the least a
 * typesetter lets them take; justifying the line opens them from there.
 */
export const JUSTIFIED_WORD_SPACING = -0.04

/** EPUB pages sit side by side once the viewport is this wide (and columns are allowed). */
export const MIN_SPREAD_WIDTH = 880

/**
 * The widest a single paged column gets, in px: 36em at the reading size. After
 * the column gap that leaves about 70 characters a line, close to the scrolling
 * view (38em less its padding).
 */
export function maxMeasurePx(fontSize: number): number {
  return Math.round(36 * 16 * TEXT_SCALE * (fontSize / 100))
}

/** The longest vertical line: a printed book's column holds about 40 characters. */
export const VERTICAL_LINE_CHARS = 40

/** epub.js's gap between columns for a viewport this wide (layout.js): a twelfth of it, made even. */
export function epubColumnGap(width: number): number {
  const section = Math.floor(width / 12)
  return section % 2 === 0 ? section : section - 1
}

/**
 * Where a page of vertical text sits in the stage: lines that run the height of the window
 * up to 40 characters (a printed column), in whole characters, centred; across the window
 * with margins at the sides, up to about 32 lines (an open book's two pages). A whole
 * window of vertical lines is a wall of text.
 */
export function verticalPageBox(
  stageWidth: number,
  stageHeight: number,
  fontSize: number,
  lineSpacing: number
): { top: number; bottom: number; side: number } {
  const em = 16 * TEXT_SCALE * (fontSize / 100)
  const pitch = em * Math.max(lineSpacing, VERTICAL_LINE_SPACING)
  // epub.js pads a vertical page by 20px at its sides; between them, a whole number of lines
  // (vertical lines fill a page from the right, so room for part of a line was left blank at
  // the left and the text stood off centre)
  const across = stageWidth - 2 * Math.max(72, Math.round(stageWidth * 0.07)) - 40
  const lines = Math.max(1, Math.min(32, Math.floor(across / pitch)))
  const side = Math.max(24, Math.floor((stageWidth - Math.ceil(lines * pitch) - 40) / 2))
  // ...and by half its column gap at each end of its lines
  const pad = epubColumnGap(stageWidth - 2 * side) / 2
  const room = stageHeight - 64 - 88 - 2 * pad
  const chars = Math.max(1, Math.floor(Math.min(VERTICAL_LINE_CHARS * em, room) / em))
  const height = Math.ceil(chars * em) + 2 * pad
  const top = Math.max(56, Math.round((stageHeight - height) / 2) - 12)
  return { top, bottom: Math.max(0, stageHeight - top - height), side }
}

/**
 * The side margin of the paged EPUB viewport. When the text runs in one column (a
 * narrow window, the notes pane open, or columns turned off), the margin grows so
 * the column keeps to maxMeasurePx instead of running the full width.
 */
export function readingMarginPx(stageWidth: number, baseMargin: number, fontSize: number, multipleColumns: boolean): number {
  const inner = stageWidth - 2 * baseMargin
  const viewport = inner - (((inner % 4) + 4) % 4)
  const oneColumn = !multipleColumns || viewport < MIN_SPREAD_WIDTH
  if (!oneColumn) return baseMargin
  return Math.max(baseMargin, Math.ceil((stageWidth - maxMeasurePx(fontSize)) / 2))
}

/** The margin at the sides of a fixed page: the page fills the window, clear of its edges. */
export const FIXED_PAGE_MARGIN = 16

/** Marks a chapter whose Project Gutenberg notice is followed by a blank page (see buildEpubCss). */
export const NOTICE_PAD_CLASS = 'folio-notice-pad'

/** The height of a page, given to each chapter (its frame is taller than that in vertical lines). */
export const PAGE_HEIGHT_VAR = '--folio-page-height'

/** Marks an EPUB document that is a single picture with little or no text. */
export const IMAGE_PAGE_CLASS = 'folio-image-page'

/** Marks such a document when its text shows: a caption, which the picture leaves room for. */
export const PICTURE_CAPTION_CLASS = 'folio-picture-caption'

/**
 * Whether a page that is one picture has text to show beside it. The heading many covers have
 * for screen readers alone is none, however it is hidden: not displayed, clear, of no size,
 * clipped to a dot, or moved off the page. Nor is the name inside an <svg>.
 */
export function hasCaption(doc: Document): boolean {
  const win = doc.defaultView!
  const texts = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const el = node.parentElement
    if (node.nodeValue?.trim() && el && !el.closest('svg, script, style') && isSeen(node, el, win)) return true
  }
  return false
}

function isSeen(text: Node, el: Element, win: Window): boolean {
  if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false
  const range = el.ownerDocument.createRange()
  range.selectNodeContents(text)
  const box = range.getBoundingClientRect()
  if (box.width < 1 || box.height < 1) return false
  // Off the page: before its start, or far past it. (Vertical lines run on to the left of the
  // page, where a caption may stand until the picture has its size.)
  const far = 2 * Math.max(win.innerWidth, win.innerHeight)
  const before = win.getComputedStyle(el.ownerDocument.body).writingMode === 'horizontal-tb' ? 0 : -far
  if (box.right <= before || box.bottom <= 0 || box.left > far || box.top > far) return false
  for (let at: Element | null = el; at; at = at.parentElement) {
    const style = win.getComputedStyle(at)
    const size = at.getBoundingClientRect()
    if (style.overflow !== 'visible' && (size.width <= 2 || size.height <= 2)) return false
    // (clip works on nothing else, and hides a heading wherever it is found)
    if (/^(absolute|fixed)$/.test(style.position) && style.clip !== 'auto') return false
    if (/inset\((?:50|100)%/.test(style.clipPath)) return false
  }
  return true
}

/** Whether a content document is one picture: a cover or a full-page plate. */
export function isImagePage(doc: Document): boolean {
  const body = doc.body
  if (!body) return false
  const pictures = [...body.querySelectorAll('img, svg')].filter((el) => !el.parentElement?.closest('svg'))
  return pictures.length === 1 && (body.textContent ?? '').replace(/\s+/g, '').length <= 40
}

/** A label shown on one line: runs of whitespace (line breaks in a contents entry) become one space. */
export function singleLine(text: string | undefined): string | undefined {
  return text?.replace(/\s+/g, ' ').trim()
}

/** The reader's style for a chapter of a Chinese book with this text: with the faces of ʼ if it may show one (apostrophes.ts). */
export function withApostrophes(css: string, text: string): string {
  if (!/[’ʼ]/.test(text)) return css
  const faces = ['Folio Apostrophe Serif', 'Folio Apostrophe Sans'].map((family) => `@import url("${bundledFamilyCssUrl(family)}");`)
  return [...faces, css].join('\n')
}

/**
 * The face for a book whose publisher names no font, under As published: a book face
 * instead of the browser's Times New Roman, with the bundled 思源宋體 for Chinese text.
 */
export const BOOK_FONT = 'charis'

/** A block that holds a picture and its caption. */
const CAPTIONED =
  ':is(figure, div, p, h1, h2, h3, h4):has(> img, > a > img, > span > img):has(> figcaption, > .caption, > p.caption, > div.caption)'

/** The fonts of a book whose publisher names none, under As published (BOOK_FONT). */
export function bookFontCss(settings: Pick<EngineSettings, 'script' | 'vertical'>, chinese: boolean): string {
  return fontCss(BOOK_FONT, settings.script, chinese, false, !settings.vertical)
}

/**
 * A Chinese book set as one, in any type style:
 * - a page runs to its last line, as a printed book's does (orphans and widows of one: the
 *   default of two left a line's room at the foot of a third of the pages);
 * - a <br> that only wraps prose is not shown, and the prose runs on (chinese-paragraphs.ts);
 * - headings keep to their text, and each chapter starts a page;
 * - Project Gutenberg's credit lines (Produced by …) are a small colophon on the notice's last
 *   page: the text starts on a page of its own, with its first chapter.
 * Under As published, a book whose publisher names no font (Project Gutenberg's, plain text,
 * many made at home: `plain`, page-marks.ts) is set as a Chinese book besides: justified, its
 * lines at least a Chinese book's leading apart, and as long as a whole number of characters,
 * so that they end together at the right margin. So is any book whose paragraphs are set as
 * a Chinese book's (`chineseParagraphs`).
 */
function chineseBookCss(settings: EngineSettings, theme: ThemeColors, asPublished: boolean, chineseParagraphs: boolean): string[] {
  const rules = [
    `html { orphans: 1; widows: 1; }`,
    `br[${SOFT_BREAK_ATTR}] { display: none; }`,
    ...chineseHeadingCss(),
    `#pg-header + [${CREDIT_ATTR}] { break-before: auto !important; }`,
    `[${CREDIT_ATTR}] + :not([${CREDIT_ATTR}]) { break-before: column !important; }`,
    `html body [${CREDIT_ATTR}] { font-size: 0.8em !important; line-height: 1.5 !important; text-align: center !important; text-indent: 0 !important; margin: 0.5em 0 0 !important; color: ${theme.secondary} !important; }`
  ]
  if (asPublished) {
    // (not a paragraph in English, such as Project Gutenberg's notice: a web address there
    // leaves the words of the line before it far apart; nor one that a box round it centres)
    rules.push(`:where(html[${PLAIN_ATTR}]) :where(p:not(:lang(en), [${ALIGNED_ATTR}])) { text-align: justify; }`)
    if (!settings.lineSpacing) {
      rules.push(`html[${LEADING_ATTR}] :is(p, li, blockquote, dd, div):not([${HEADING_ATTR}]) { line-height: ${CHINESE_LEADING} !important; }`)
    }
  }
  if (!settings.vertical && (asPublished || chineseParagraphs)) {
    // (only a paragraph its publisher sets no margins beside, page-marks.ts: a quotation or a
    // signature keeps its own; not one in a table, a list or a figure, as wide as its box allows)
    // A box laid out in 64ths of a pixel can come out a hair short of n characters (24 × 19.2px
    // is 460.797px): half a pixel more, never past the column, keeps the n-th on its line.
    const page = chineseParagraphs ? 'html' : `html[${PLAIN_ATTR}]`
    const step = `${1 + settings.characterSpacing}em`
    rules.push(
      `${page} p[${MEASURE_ATTR}]:not(:is(table, li, figure, aside) p) { box-sizing: border-box; width: min(100%, round(down, 100%, ${step}) + 0.5px); margin-inline: auto !important; }`
    )
  }
  return rules
}

/** A setting's number, finite, or 0 (none) for anything else. */
function cssNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

/** A picture pressed and pulled stays on its page: the browser would drag a copy of it, to drop in another window. */
const NO_DRAG = `img { -webkit-user-drag: none; }`

/**
 * CSS injected into every EPUB content document. `chineseParagraphs`: set this Chinese
 * book's paragraphs as a printed book does (see chinese-paragraphs.ts). `chinese`: the
 * book is in Chinese.
 */
export function buildEpubCss(
  given: EngineSettings,
  theme: ThemeColors,
  scrolled: boolean,
  chineseParagraphs = false,
  chinese = false
): string {
  // the spacing is set into the CSS as it is: a number, or none (the settings can come from
  // another PC, with the library)
  const settings: EngineSettings = {
    ...given,
    lineSpacing: cssNumber(given.lineSpacing),
    characterSpacing: cssNumber(given.characterSpacing),
    wordSpacing: cssNumber(given.wordSpacing)
  }
  const font = fontCss(settings.fontFamily, settings.script, chinese, settings.bitmapFree, !settings.vertical)
  const rules: string[] = [
    `@namespace epub url("http://www.idpf.org/2007/ops");`,
    `html { font-size: ${textPercent(settings.fontSize)}% !important; ${TYPE_SCALE_VAR}: ${textPercent(settings.fontSize) / 100}; color-scheme: ${theme.dark ? 'dark' : 'light'}; }`,
    // (the words of a drawing are of the drawing's size)
    `svg { ${TYPE_SCALE_VAR}: 1; }`,
    // A raised note number or other superscript takes no room of its own above its line: set
    // with the line's spacing at its smaller size and raised, it stood above the line and
    // pushed that line 3px further from the one before (Standard Ebooks raise a note's number
    // with vertical-align, without <sup>). Where it is drawn does not change. (epub:type is an
    // attribute in the EPUB namespace in a document read as XHTML, and one named "epub:type"
    // in a document read as HTML, as epub.js reads them.)
    `sup, sub, a[epub|type~="noteref"], a[epub\\:type~="noteref"], a[role~="doc-noteref"], a[${NOTE_MARK_ATTR}] { line-height: 0 !important; }`,
    `html, body { background: transparent !important; }`,
    // The page is epub.js's to lay out, on <body>. A book that boxes <html> in (a vertical
    // book: margin: auto 1em; max-height: 28em) set its text off every page.
    `html { margin: 0 !important; padding: 0 !important; max-width: none !important; max-height: none !important; }`,
    `body { color: ${theme.text} !important; -webkit-font-smoothing: antialiased; overflow-wrap: break-word; }`,
    `a, a:link, a:visited { color: ${theme.link} !important; }`,
    // A link that opens a note (notes.ts marks it) is a book's note mark, not a link on a web
    // page: a raised figure in the paper's ink, never underlined, and close to the word it
    // follows (no space for Latin after Chinese). A mark set on the line (Project Gutenberg's
    // "101") is raised; one its publisher raises keeps its own size and place (:where weighs
    // nothing); in vertical lines one or two figures stand upright, as a Chinese book sets
    // them. Pointed at, it shows it opens something; the focus ring the keyboard brings it
    // is the text's ink, and no book can take it away.
    `a[${NOTE_MARK_ATTR}] { text-decoration: none !important; text-autospace: no-autospace; cursor: pointer; border-radius: 2px; }`,
    `:where(a[${NOTE_MARK_ATTR}]:not(:is(sup, sub) a, :has(sup, sub))) { vertical-align: super; font-size: smaller; }`,
    `a[${NOTE_MARK_ATTR}="digits"] { text-combine-upright: all; }`,
    `a[${NOTE_MARK_ATTR}]:hover { background-color: color-mix(in srgb, currentColor 14%, transparent) !important; }`,
    `a[${NOTE_MARK_ATTR}]:focus-visible { outline: 2px solid ${theme.text} !important; outline-offset: 1px !important; }`,
    `::selection { background: ${theme.dark ? 'rgba(120,160,255,0.45)' : 'rgba(0,110,255,0.22)'}; }`,
    `img, svg, video { max-width: 100%; }`,
    NO_DRAG,
    // A listing keeps its lines, and a line longer than the column is carried over: it ran
    // into the next column, or off the page, where it could not be read. Its lines are
    // set from the start, never spread to the measure of a book that justifies its text;
    // and the space a line is broken at, which hangs past the end of the line, stays out
    // of sight (<code> inside, with a ground of its own, drew it beside the listing).
    `pre { white-space: pre-wrap !important; overflow-wrap: anywhere !important; text-align: start !important; overflow: clip !important; }`,
    // Project Gutenberg's notice keeps to pages of its own, and the text starts on a new
    // one. (Its stylesheet says as much for <section class="pgheader">; its files now have
    // <header id="pg-header">.) The notice's last line, "*** START OF THE PROJECT GUTENBERG
    // EBOOK ... ***", takes a page too: with two pages side by side the notice then fills
    // the first two, and the text starts on a left page. The break is asked of what follows
    // the notice, not of the notice: its stylesheet has every part of it inherit the
    // notice's breaks (#pg-header div { all: initial; ... inherit }), and wins unless told.
    `#pg-header + * { break-before: column !important; }`,
    `#pg-start-separator { break-before: column !important; }`
  ]
  if (theme.forceColors) {
    rules.push(
      `body *:not(a) { color: inherit !important; background-color: transparent !important; border-color: ${theme.secondary} !important; }`
    )
  }
  if (theme.dark) rules.push(`img { filter: brightness(0.85) contrast(1.05); }`)
  // On a light paper a picture printed in one ink is printed on the page, not a white box: its
  // ink mask (ink-pictures.ts) lets the text's colour through, so the picture's paper is the
  // page's and its black the text's ink. The picture itself moves out of its box (img clips
  // it), keeping its size. A dark paper keeps every picture as it is.
  else {
    rules.push(
      `img[${INK_ATTR}] { object-position: -100000px 0 !important; background-color: ${theme.text} !important; ` +
        `mask: var(${INK_VAR}) 0 0 / 100% 100% no-repeat; }`
    )
  }
  // A large first letter (Project Gutenberg: <span class="letra"> floated at 250%, letter or
  // picture) is as tall as a line of its size, a line taller than the letter, and the text
  // beside it ran one line too far: end its box at its baseline.
  if (!settings.vertical) {
    rules.push(
      `p > span:first-child { text-box: trim-end text alphabetic; }`,
      // A letter of text (not a picture of one) is set two lines high instead, its top at the
      // first line's capitals and its foot on the second line's baseline: at the book's 250%
      // its top sank below the first line's capitals by 7–10px (page-marks.ts finds it).
      `p[${INITIAL_ATTR}] > span:first-child { float: none !important; font-size: inherit !important; line-height: inherit !important; margin: 0 !important; padding: 0 !important; text-box: normal !important; }`,
      `p[${INITIAL_ATTR}]::first-letter { initial-letter: 2; margin-inline-end: 0.1em; }`
    )
  }
  // A heading stays with the text it heads (it ended pages, its text on the next one); a
  // paragraph ends without a word alone on its last line, where the browser can help it.
  rules.push(`h1, h2, h3, h4, h5, h6 { break-after: avoid; }`, `:where(p) { text-wrap-style: pretty; }`)
  const textSelectors = 'body, p, div, span, li, dd, dt, td, th, blockquote, h1, h2, h3, h4, h5, h6, em, i, b, strong, cite'
  if (font) rules.push(`${textSelectors} { font-family: ${font} !important; }`)
  // :where() adds no weight: any font the publisher's CSS names still wins
  else rules.push(`:where(html) { font-family: ${bookFontCss(settings, chinese)}; }`)
  // An element with an English apostrophe or single quotation mark in its own text (It’s,
  // page-marks.ts) keeps the fonts it had without the face of every mark (SERIF_PUNCTUATION_SC):
  // ’ is the same character as the Chinese quotation mark it sets a character wide (It’ s).
  // (Under As published, on a page whose publisher names no font: the fonts it names stay.)
  const shown = font || bookFontCss(settings, chinese)
  const latinQuotes = font ? fontCss(settings.fontFamily, settings.script, chinese, settings.bitmapFree) : fontCss(BOOK_FONT, settings.script, chinese)
  if (latinQuotes !== shown) {
    rules.push(
      font
        ? `[${LATIN_QUOTES_ATTR}] { font-family: ${latinQuotes} !important; }`
        : `:where(html[${PLAIN_ATTR}] [${LATIN_QUOTES_ATTR}]) { font-family: ${latinQuotes}; }`
    )
  }
  if (chineseParagraphs) rules.push(...chineseParagraphCss())
  if (chinese) rules.push(...chineseBookCss(settings, theme, !font, chineseParagraphs))
  if (settings.bold) rules.push(`body, p, div, span, li, dd, dt, td, th, blockquote { font-weight: 700 !important; }`)
  if (settings.lineSpacing) rules.push(`p, li, blockquote, dd, div { line-height: ${settings.lineSpacing} !important; }`)
  if (settings.characterSpacing) rules.push(`body { letter-spacing: ${settings.characterSpacing}em !important; }`)
  if (settings.wordSpacing) rules.push(`body { word-spacing: ${settings.wordSpacing}em !important; }`)
  // A justified paragraph in Latin letters (page-marks.ts) lets its word spaces close up a
  // little, as a typesetter's do (to about 85% of the font's space): a browser only widens
  // them, so a line one short word too long for the measure opened its other spaces to
  // twice their width. Not where the reader sets the word spacing, nor where the book does.
  else if (!chinese) rules.push(`:where([${JUSTIFIED_ATTR}]) { word-spacing: ${JUSTIFIED_WORD_SPACING}em; }`)
  if (settings.justify) rules.push(`:where(html[${ALIGNMENTS_KNOWN_ATTR}]) p:where(:not([${ALIGNED_ATTR}])) { text-align: justify !important; }`)
  if (settings.hyphenate) rules.push(`p, li, blockquote { hyphens: auto !important; -webkit-hyphens: auto !important; }`)
  if (settings.cjkSpacing) rules.push(`html { text-autospace: normal; }`)
  if (!scrolled && !settings.vertical) {
    // A page that is one picture (a cover, a plate) spans the whole spread and sits in its
    // middle, instead of filling the left page and leaving the right one blank. epub.js sets
    // the columns on <html> and pads it 20px top and bottom.
    // the picture keeps 20px clear of the top and the bottom of the page
    const h = 'calc(100vh - 40px)'
    rules.push(
      // A figure the book gives a width (Project Gutenberg: <div class="figcenter" style="width:
      // 550px">) keeps to the column, and its picture to the figure: epub.js caps pictures at
      // the column's width, so the picture in a narrower, centred figure ran into the next page.
      `body div, body figure { max-width: 100%; }`,
      `body img { max-width: 100% !important; }`,
      `html.${IMAGE_PAGE_CLASS} body { column-span: all !important; height: 100vh !important; margin: 0 !important; padding: 0 !important; display: flex !important; flex-direction: column !important; justify-content: center !important; text-align: center !important; overflow: hidden !important; }`,
      `html.${IMAGE_PAGE_CLASS} body > * { width: 100% !important; margin: 0 auto !important; }`,
      `html.${IMAGE_PAGE_CLASS} img { width: auto !important; height: auto !important; max-width: 100% !important; max-height: ${h} !important; object-fit: contain; }`,
      // (the whole height, less 20px at each end: Project Gutenberg caps a cover at 95% of its
      // box and sets it at the top, which left it above the middle)
      `html.${IMAGE_PAGE_CLASS} svg { width: 100% !important; height: 100vh !important; max-height: none !important; padding: 20px 0 !important; box-sizing: border-box !important; }`,
      // A short caption under the picture was cut off at the foot of the page: as tall as the
      // page, the picture left it no room. It leaves a few lines, as CAPTIONED does.
      `html.${PICTURE_CAPTION_CLASS} img { max-height: calc(${h} - 7em) !important; }`,
      `html.${PICTURE_CAPTION_CLASS} svg { height: calc(100vh - 7em) !important; }`,
      // "*** START OF ... ***" stands in the upper middle of its page, as a half-title does
      `#pg-start-separator { margin-top: 30vh !important; text-align: center !important; }`,
      // ...and is followed by a blank page when the text would otherwise start on a right
      // page (a notice that runs to two pages in a short window): the reader marks the
      // chapter once it is set in its type
      `html.${NOTICE_PAD_CLASS} #pg-start-separator::after { content: ''; display: block; height: 1px; break-before: column; }`,
      // the picture lies on the page's paper: Project Gutenberg sets its covers on a grey slab
      // (.x-ebookmaker-cover { background-color: grey }) as wide as the two pages
      `html.${IMAGE_PAGE_CLASS} body :not(img, svg, image, picture) { background-color: transparent !important; }`,
      // A picture keeps its caption on its page (a figure, or a chapter's heading picture:
      // Pride and Prejudice has <h2><img/><span class="caption">He rode a black horse.</span>
      // … CHAPTER III.</h2>): the caption stood at the top of the next page. The picture
      // leaves room for a few lines below it.
      `${CAPTIONED} { break-inside: avoid; }`,
      `${CAPTIONED} > :is(img, a > img, span > img) { max-height: calc(${h} - 7em) !important; object-fit: contain; }`
    )
  }
  if (!scrolled && settings.vertical) {
    // In vertical lines too, a page that is one picture shows it whole in the middle of the
    // page. The cover and the plates of a book made from the template publishers in Japan
    // and Taiwan share are an <svg> as large as its page (width="100%" height="100%"):
    // among vertical lines it took the picture's own width at the right of the page when
    // the book opened there. epub.js pads a vertical page 20px at its sides, and half its
    // column gap (at most a 24th of the width) at the top and the bottom. (The frame is as
    // tall as all the chapter's pages: a tall picture measured against it, 100vh, made it two
    // pages tall, and was twice as tall itself. The engine gives the height of a page.)
    const w = 'calc(100vw - 40px)'
    const h = `calc(var(${PAGE_HEIGHT_VAR}, 100vh) - 100vw / 12)`
    rules.push(
      `html.${IMAGE_PAGE_CLASS} body { display: flex !important; align-items: center !important; justify-content: center !important; }`,
      `html.${IMAGE_PAGE_CLASS} body > * { flex: none !important; margin: 0 !important; }`,
      `html.${IMAGE_PAGE_CLASS} svg { width: ${w} !important; height: ${h} !important; max-width: none !important; max-height: none !important; }`,
      `html.${IMAGE_PAGE_CLASS} img { width: auto !important; height: auto !important; max-width: ${w} !important; max-height: ${h} !important; object-fit: contain; }`,
      // Its caption is a vertical line beside it, which has the page's whole height (below the
      // picture it had a few letters' room, less the column gap, and both ran off the page).
      `html.${PICTURE_CAPTION_CLASS} body { flex-direction: column !important; }`,
      `html.${PICTURE_CAPTION_CLASS} :is(img, svg) { max-width: calc(${w} - 7em) !important; }`
    )
  }
  if (scrolled) {
    rules.push(
      `body { box-sizing: border-box !important; max-width: 38em !important; margin-left: auto !important; margin-right: auto !important; padding-left: 40px !important; padding-right: 40px !important; }`
    )
  }
  // (@imports come first in a stylesheet)
  return [...bundledFontImports(rules.join('\n')), ...rules].join('\n')
}

/**
 * CSS for a page of a fixed-layout book. The page is the publisher's, drawn as made, on the
 * white of the paper it was drawn for, which lies under its frame (fixed-pages.ts). <html>
 * gets a background of its own (a clear one), or <body>'s would be drawn over the whole of
 * the page's room, as CSS has it for a root without one.
 */
export function buildFixedCss(theme: ThemeColors): string {
  return [
    NO_DRAG,
    `:where(html) { background-image: linear-gradient(transparent, transparent); color-scheme: light; }`,
    `::selection { background: ${theme.dark ? 'rgba(120,160,255,0.45)' : 'rgba(0,110,255,0.22)'}; }`
  ].join('\n')
}

const SMALL_WORDS = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'from', 'in', 'of', 'on', 'or', 'the', 'to', 'with', '&'])

/**
 * The book's title, short enough to set whole in a type-style row: the main title
 * without its subtitle, cut at a word (Latin) or after eight characters (CJK),
 * never with an ellipsis.
 */
export function sampleTitle(title: string): string {
  const main = title.split(/\s*[:：;；(（]\s*|\s+[-–—]\s+/)[0].trim() || title.trim()
  if (/[\u3040-\u30ff\u3400-\u9fff]/.test(main)) return [...main.replace(/\s+/g, '')].slice(0, 8).join('')
  const words = main.split(/\s+/)
  const kept: string[] = []
  for (const w of words) {
    if (kept.length && [...kept, w].join(' ').length > 20) break
    kept.push(w)
  }
  while (kept.length > 1 && SMALL_WORDS.has(kept[kept.length - 1].toLowerCase())) kept.pop()
  return kept.join(' ')
}
