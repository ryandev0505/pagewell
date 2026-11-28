import type { ReaderSettings, ReaderTheme } from './types'

/** Page colours of one theme variant (light or dark page). */
export interface PageColors {
  bg: string
  text: string
  secondary: string
  link: string
  /** override the publisher's text colours (every variant except the light Standard page) */
  forceColors: boolean
  /** subtle paper texture behind the page */
  texture: boolean
  /** how PDF pages are tinted */
  pdfTint: 'none' | 'soft' | 'paper' | 'warm' | 'airy' | 'dark'
  /** caption-button symbols in the title bar, normal / while the toolbar is hidden */
  symbol: string
  idleSymbol: string
}

export const READER_THEMES: ReaderTheme[] = ['standard', 'soft', 'paper', 'strong', 'warm', 'airy']

export const READER_THEME_COLORS: Record<ReaderTheme, { light: PageColors; dark: PageColors }> = {
  standard: {
    light: { bg: '#ffffff', text: '#1d1d1f', secondary: '#8e8e93', link: '#0a64d8', forceColors: false, texture: false, pdfTint: 'none', symbol: '#333333', idleSymbol: '#c7c7cc' },
    dark: { bg: '#1c1c1e', text: '#e5e5e7', secondary: '#8e8e93', link: '#7fb4ff', forceColors: true, texture: false, pdfTint: 'dark', symbol: '#d0d0d0', idleSymbol: '#48484a' }
  },
  soft: {
    light: { bg: '#ebebeb', text: '#4a4a4c', secondary: '#8a8a8e', link: '#3a6fb5', forceColors: true, texture: false, pdfTint: 'soft', symbol: '#444444', idleSymbol: '#bdbdc1' },
    dark: { bg: '#3a3a3c', text: '#c9c9cc', secondary: '#8e8e93', link: '#9ec5ff', forceColors: true, texture: false, pdfTint: 'dark', symbol: '#d0d0d0', idleSymbol: '#5a5a5d' }
  },
  paper: {
    light: { bg: '#f6f3ea', text: '#2c2a26', secondary: '#8f8a7e', link: '#2f5f9e', forceColors: true, texture: true, pdfTint: 'paper', symbol: '#3a3732', idleSymbol: '#ccc6b8' },
    dark: { bg: '#262523', text: '#d6d2c8', secondary: '#8a857a', link: '#9cc2f0', forceColors: true, texture: true, pdfTint: 'dark', symbol: '#d6d2c8', idleSymbol: '#4a4843' }
  },
  strong: {
    light: { bg: '#ffffff', text: '#000000', secondary: '#6e6e73', link: '#0050c8', forceColors: true, texture: false, pdfTint: 'none', symbol: '#111111', idleSymbol: '#bdbdc1' },
    dark: { bg: '#000000', text: '#ffffff', secondary: '#9a9aa0', link: '#8cc0ff', forceColors: true, texture: false, pdfTint: 'dark', symbol: '#f0f0f0', idleSymbol: '#3a3a3c' }
  },
  warm: {
    light: { bg: '#eee2cc', text: '#4b3a26', secondary: '#9a8668', link: '#8a4f1c', forceColors: true, texture: false, pdfTint: 'warm', symbol: '#4b3a26', idleSymbol: '#d0c0a2' },
    dark: { bg: '#352d23', text: '#e0cfb2', secondary: '#9c8a6e', link: '#e3b27a', forceColors: true, texture: false, pdfTint: 'dark', symbol: '#e0cfb2', idleSymbol: '#584b3b' }
  },
  airy: {
    light: { bg: '#fff7df', text: '#232323', secondary: '#8f8a78', link: '#2d5ea8', forceColors: true, texture: false, pdfTint: 'airy', symbol: '#2b2b2b', idleSymbol: '#d8cfb2' },
    dark: { bg: '#2b281f', text: '#ece2c6', secondary: '#98907a', link: '#f0c46a', forceColors: true, texture: false, pdfTint: 'dark', symbol: '#ece2c6', idleSymbol: '#4d4839' }
  }
}

/** Whether the page is dark: the Dark background, or Automatic while Pagewell is in dark mode. */
export function isDarkPage(settings: Pick<ReaderSettings, 'background'>, systemDark: boolean): boolean {
  return settings.background === 'dark' || (settings.background === 'auto' && systemDark)
}

/** The page colours in use. */
export function pageColors(settings: Pick<ReaderSettings, 'theme' | 'background'>, systemDark: boolean): PageColors {
  const theme = READER_THEME_COLORS[settings.theme] ?? READER_THEME_COLORS.standard
  return isDarkPage(settings, systemDark) ? theme.dark : theme.light
}
