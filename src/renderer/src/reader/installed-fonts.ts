import { create } from 'zustand'
import { INSTALLED_PREFIX } from '@shared/font-name'
import type { ChineseScript } from '@shared/language'
import type { InstalledFont, InstalledFontList, ReaderSettings } from '@shared/types'

/**
 * The fonts installed on this PC that a page can be set in. The main process reads them from
 * Windows' font folders; whether CSS finds one by its name is asked here, which drops the
 * files Windows hasn't registered. A chosen font is kept in the settings by its name
 * (installedKey), and a PC that hasn't got it shows the type style's own (themes.ts).
 */

/** An installed font that CSS finds. */
export interface PageFont extends InstalledFont {
  /** for text in each script, its own ellipsis and dash (and “ in Simplified) are a Chinese font's: a character wide, the dots in the middle */
  ownMarks: Record<ChineseScript, boolean>
  /** a Chinese font that draws ’ as a quotation mark, a character wide, in an English word too (apostrophes.ts) */
  wideApostrophe: boolean
  /** a Chinese font's whole sizes, in screen pixels, to keep off where another is near: those drawn from bitmaps, or a character wider than the size (oddSizes) */
  avoid: number[]
}

/** The font key the settings keep for an installed font. */
export const installedKey = (family: string): string => INSTALLED_PREFIX + family

/** The family a font key names, for an installed font's; null for any other key. */
export function installedFamily(key: unknown): string | null {
  return typeof key === 'string' && key.startsWith(INSTALLED_PREFIX) && key.length > INSTALLED_PREFIX.length ? key.slice(INSTALLED_PREFIX.length) : null
}

interface InstalledFonts {
  /** the families looked for so far: null for one this PC hasn't got */
  looked: ReadonlyMap<string, PageFont | null>
  /** every font of the folders has been looked for */
  complete: boolean
}

export const useInstalledFonts = create<InstalledFonts>(() => ({ looked: new Map(), complete: false }))

/** An installed font by its family; null when this PC hasn't got it, undefined until that is known. */
export function installedFont(family: string): PageFont | null | undefined {
  return useInstalledFonts.getState().looked.get(family)
}

/** A font family's name as CSS writes it: anything but letters, digits, spaces, - and _ escaped. */
export function cssFamily(family: string): string {
  return `"${family.replace(/[^\p{L}\p{N} _-]/gu, (c) => `\\${c.codePointAt(0)!.toString(16)} `)}"`
}

/** Text is measured at this size, in px, large enough that hinting doesn't matter. */
const MEASURED = 100
const LATIN = 'mmmmmwwwiil 0123 WAVE'
/**
 * Three, not two: a font that is itself the browser's default for one of them (Times New Roman,
 * Consolas) measures the same as that one whether it is found or not.
 */
const GENERIC = ['monospace', 'serif', 'sans-serif']

/**
 * The sizes at which a Chinese font draws a character wider than its size. One made to a fixed
 * pitch, two Latin letters to a Chinese character, has whole pixels for each letter: 細明體 draws
 * 17 px text 18 px wide, as it does 18 px text, so two text sizes had the same lines.
 */
export function oddSizes(widthAt: (px: number) => number): number[] {
  const odd = (px: number): boolean => widthAt(px) !== px
  // (two sizes tell: a font that isn't so made is the usual one)
  if (!odd(17) && !odd(21)) return []
  return Array.from({ length: 53 }, (_, i) => 12 + i).filter(odd)
}

let canvas: CanvasRenderingContext2D | null = null

/** Asks CSS for a font, and how it draws the marks Chinese text shares with Latin text; null if it isn't found. */
function measured(font: InstalledFont): PageFont | null {
  canvas ??= document.createElement('canvas').getContext('2d')
  const context = canvas
  if (!context) return null
  const name = cssFamily(font.family)
  const widths = GENERIC.map((generic) => {
    context.font = `${MEASURED}px ${name}, ${generic}`
    return context.measureText(LATIN).width
  })
  if (widths.some((w) => w !== widths[0])) return null
  // (a character wide: 思源宋體's dash is 0.89, a Latin font's or a Japanese one's two thirds at most)
  const wide = (mark: string): boolean => context.measureText(mark).width >= 0.85 * MEASURED
  // (dots on the baseline rise to about a tenth of the size; in the middle of the line, to 0.38 or more)
  const hant = font.han && wide('…') && wide('—') && context.measureText('…').actualBoundingBoxAscent > 0.25 * MEASURED
  const ownMarks = { hant, hans: hant && wide('“') }
  const wideApostrophe = font.han && context.measureText('’').width > 0.75 * MEASURED
  const odd = !font.han
    ? []
    : oddSizes((px) => {
        context.font = `${px}px ${name}`
        return Math.round(context.measureText('國').width * 100) / 100
      })
  return { ...font, ownMarks, wideApostrophe, avoid: [...new Set([...font.bitmaps, ...odd])].sort((a, b) => a - b) }
}

let listed: Promise<InstalledFontList> | null = null

/** How long fonts are measured at a stretch, in ms, while the window goes on answering. */
const STRETCH = 8

/**
 * Looks for installed fonts by their families, or for every one there is, and keeps what is
 * found (useInstalledFonts). No error reaches the page: a list that can't be read, or not all
 * of it, says nothing of the fonts it hasn't got, and is asked for again the next time.
 */
export async function lookForFonts(families?: readonly string[]): Promise<void> {
  const { looked, complete } = useInstalledFonts.getState()
  const wanted = families?.filter((f) => !looked.has(f))
  if (wanted ? !wanted.length : complete && listed) return
  const asked = (listed ??= window.folio.installedFonts())
  const list = await asked.catch(() => null)
  if (!list?.whole && listed === asked) listed = null
  if (!list) return
  const fonts = new Map(list.fonts.map((f) => [f.family, f]))
  const found = new Map<string, PageFont | null>()
  let since = performance.now()
  for (const family of wanted ?? fonts.keys()) {
    if (looked.has(family)) continue
    const font = fonts.get(family)
    if (font || list.whole) found.set(family, font ? measured(font) : null)
    if (performance.now() - since > STRETCH) {
      await new Promise((resolve) => setTimeout(resolve))
      since = performance.now()
    }
  }
  useInstalledFonts.setState((s) => ({ looked: new Map([...s.looked, ...found]), complete: s.complete || !families }))
}

/** The installed fonts the reader has chosen for any type style. */
export function chosenFamilies(settings: Pick<ReaderSettings, 'customizations'>): string[] {
  return Object.values(settings.customizations ?? {}).flatMap((typography) => installedFamily(typography?.fontFamily) ?? [])
}
