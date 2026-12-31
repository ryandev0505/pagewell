import type { PaperId, ReaderSettings, ScrollMode, TypeStyleId, Typography } from './types'

/**
 * How a page looks is chosen on two axes: the paper (page colours, light and dark)
 * and the type style (font and text layout, which the reader can adjust).
 */

/** Page colours of one paper, on a light or a dark page. */
export interface PageColors {
  bg: string
  text: string
  secondary: string
  link: string
  /** override the publisher's text colours (every paper except light White) */
  forceColors: boolean
  /** the rice paper's fibre texture behind the page */
  texture: boolean
  /** how PDF pages are tinted */
  pdfTint: 'none' | 'mist' | 'rice' | 'kraft' | 'celadon' | 'dark'
  /** caption-button symbols in the title bar, normal / while the toolbar is hidden */
  symbol: string
  idleSymbol: string
}

export const PAPERS: PaperId[] = ['white', 'rice', 'mist', 'kraft', 'celadon', 'contrast']

export const PAPER_COLORS: Record<PaperId, { light: PageColors; dark: PageColors }> = {
  white: {
    light: { bg: '#ffffff', text: '#1b1b1b', secondary: '#6f6f6f', link: '#0b5cad', forceColors: false, texture: false, pdfTint: 'none', symbol: '#2b2b2b', idleSymbol: '#c6c6c6' },
    dark: { bg: '#1d1d1d', text: '#e3e3e3', secondary: '#9b9b9b', link: '#78b6f0', forceColors: true, texture: false, pdfTint: 'dark', symbol: '#d8d8d8', idleSymbol: '#4b4b4b' }
  },
  rice: {
    light: { bg: '#f6f3ea', text: '#2c2a26', secondary: '#6c685f', link: '#2f5f9e', forceColors: true, texture: true, pdfTint: 'rice', symbol: '#3a3732', idleSymbol: '#ccc6b8' },
    dark: { bg: '#262523', text: '#d6d2c8', secondary: '#99948a', link: '#9cc2f0', forceColors: true, texture: true, pdfTint: 'dark', symbol: '#d6d2c8', idleSymbol: '#4a4843' }
  },
  mist: {
    light: { bg: '#e7eaee', text: '#31353b', secondary: '#5e646c', link: '#2b5c9b', forceColors: true, texture: false, pdfTint: 'mist', symbol: '#3a3f46', idleSymbol: '#bcc2ca' },
    dark: { bg: '#2b2f35', text: '#cdd2d9', secondary: '#99a0a8', link: '#9cc1f2', forceColors: true, texture: false, pdfTint: 'dark', symbol: '#d0d5dc', idleSymbol: '#4a5058' }
  },
  kraft: {
    light: { bg: '#e8d9bd', text: '#43352a', secondary: '#6b5740', link: '#83481a', forceColors: true, texture: false, pdfTint: 'kraft', symbol: '#43352a', idleSymbol: '#cab796' },
    dark: { bg: '#312820', text: '#dccaad', secondary: '#aa9679', link: '#e0ad74', forceColors: true, texture: false, pdfTint: 'dark', symbol: '#dccaad', idleSymbol: '#534637' }
  },
  celadon: {
    light: { bg: '#e1e9da', text: '#2c372a', secondary: '#586554', link: '#276650', forceColors: true, texture: false, pdfTint: 'celadon', symbol: '#33402f', idleSymbol: '#b8c5b0' },
    dark: { bg: '#1f261e', text: '#cad6c3', secondary: '#899782', link: '#8ccfb0', forceColors: true, texture: false, pdfTint: 'dark', symbol: '#cad6c3', idleSymbol: '#3c4939' }
  },
  contrast: {
    light: { bg: '#ffffff', text: '#000000', secondary: '#575757', link: '#0041a8', forceColors: true, texture: false, pdfTint: 'none', symbol: '#000000', idleSymbol: '#b3b3b3' },
    dark: { bg: '#000000', text: '#ffffff', secondary: '#a8a8a8', link: '#8cc4ff', forceColors: true, texture: false, pdfTint: 'dark', symbol: '#ffffff', idleSymbol: '#3a3a3a' }
  }
}

export const TYPE_STYLES: TypeStyleId[] = ['book', 'classic', 'elegant', 'clear', 'ming', 'hei']

/** Each type style's default text layout; the reader's changes are kept per style. */
export const TYPE_STYLE_TYPOGRAPHY: Record<TypeStyleId, Required<Typography>> = {
  // the publisher's own fonts and spacing
  book: { fontFamily: 'original', bold: false, lineSpacing: 0, characterSpacing: 0, wordSpacing: 0, margins: 2, justify: false, multipleColumns: true },
  classic: { fontFamily: 'georgia', bold: false, lineSpacing: 1.55, characterSpacing: 0, wordSpacing: 0, margins: 2, justify: true, multipleColumns: true },
  elegant: { fontFamily: 'palatino', bold: false, lineSpacing: 1.6, characterSpacing: 0, wordSpacing: 0, margins: 2, justify: false, multipleColumns: true },
  // (regular weight: a page set bold throughout tires the eye; Bold text is there to turn on)
  clear: { fontFamily: 'inter', bold: false, lineSpacing: 1.5, characterSpacing: 0, wordSpacing: 0, margins: 2, justify: false, multipleColumns: true },
  // Chinese text reads better with more leading and justified lines
  ming: { fontFamily: 'notoserif', bold: false, lineSpacing: 1.8, characterSpacing: 0.02, wordSpacing: 0, margins: 2, justify: true, multipleColumns: true },
  hei: { fontFamily: 'notosans', bold: false, lineSpacing: 1.75, characterSpacing: 0.02, wordSpacing: 0, margins: 2, justify: true, multipleColumns: true }
}

/**
 * The type styles offered for a book, by its script. A Chinese book is offered the styles
 * made for Chinese text: Classic, Elegant and Clear fall back to 新細明體, 標楷體 and
 * 微軟正黑體 for it, and set it badly. A book in Latin letters is offered the others.
 */
export const CHINESE_TYPE_STYLES: TypeStyleId[] = ['book', 'ming', 'hei']
export const LATIN_TYPE_STYLES: TypeStyleId[] = ['book', 'classic', 'elegant', 'clear']

/**
 * The type style a book is set in: the reader's choice for books in its script, or the
 * nearest of the styles offered for it, so that a choice made in an earlier version (one
 * style for every book) still holds for the books it suits.
 */
export function bookTypeStyle(settings: Pick<ReaderSettings, 'typeStyle' | 'chineseTypeStyle'>, chinese: boolean): TypeStyleId {
  if (chinese) {
    const style = settings.chineseTypeStyle ?? settings.typeStyle
    return CHINESE_TYPE_STYLES.includes(style) ? style : style === 'clear' ? 'hei' : 'ming'
  }
  const style = settings.typeStyle
  return LATIN_TYPE_STYLES.includes(style) ? style : style === 'hei' ? 'clear' : 'classic'
}

/**
 * The type style a card of reading (the year's review) is set in: the reader's choice for
 * the script it is written in, Chinese or Latin, and for As published, which names no font
 * of its own, 明體 or Classic.
 */
export function cardTypeStyle(settings: Pick<ReaderSettings, 'typeStyle' | 'chineseTypeStyle'>, chinese: boolean): TypeStyleId {
  const style = bookTypeStyle(settings, chinese)
  return style === 'book' ? (chinese ? 'ming' : 'classic') : style
}

/** The reader's settings as they apply to a book: its type style is the one for its script. */
export function bookSettings(settings: ReaderSettings, chinese: boolean): ReaderSettings {
  const typeStyle = bookTypeStyle(settings, chinese)
  return typeStyle === settings.typeStyle ? settings : { ...settings, typeStyle }
}

/**
 * The settings that choose a type style for a book in its script. Choosing one for a book in
 * Latin letters keeps the one Chinese books are set in as it was.
 */
export function typeStyleChoice(settings: Pick<ReaderSettings, 'typeStyle' | 'chineseTypeStyle'>, style: TypeStyleId, chinese: boolean): Partial<ReaderSettings> {
  return chinese ? { chineseTypeStyle: style } : { typeStyle: style, chineseTypeStyle: bookTypeStyle(settings, true) }
}

/** Whether the page is dark: the Dark background, or Automatic while Pagewell is in dark mode. */
export function isDarkPage(settings: Pick<ReaderSettings, 'background'>, systemDark: boolean): boolean {
  return settings.background === 'dark' || (settings.background === 'auto' && systemDark)
}

/** The page colours in use. */
export function pageColors(settings: Pick<ReaderSettings, 'paper' | 'background'>, systemDark: boolean): PageColors {
  const paper = PAPER_COLORS[settings.paper] ?? PAPER_COLORS.white
  return isDarkPage(settings, systemDark) ? paper.dark : paper.light
}

/**
 * How a PDF's pages go on, or another book's: PDFs are often scrolled by readers who turn the
 * pages of their books, so each has what was chosen in it. (Books scroll downwards only.)
 */
export function scrollModeOf(settings: Pick<ReaderSettings, 'scrollMode' | 'pdfScrollMode'>, pdf: boolean): ScrollMode {
  if (pdf) return settings.pdfScrollMode ?? settings.scrollMode
  return settings.scrollMode === 'horizontal' ? 'vertical' : settings.scrollMode
}

/** What to save when one is chosen: the other stays as it is, also where it had only followed this one. */
export function scrollModeChoice(settings: Pick<ReaderSettings, 'scrollMode' | 'pdfScrollMode'>, mode: ScrollMode, pdf: boolean): Partial<ReaderSettings> {
  return pdf ? { pdfScrollMode: mode } : { scrollMode: mode, pdfScrollMode: scrollModeOf(settings, true) }
}
