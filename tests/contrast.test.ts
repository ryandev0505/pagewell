import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { PAPER_COLORS, PAPERS } from '../src/shared/reader-themes'

// Secondary text (the running footer, hints, captions, badges) is 11-12 px: WCAG AA asks
// 4.5:1 for it, on every paper and in both themes. The colours are read from where the app
// takes them, so a colour change that falls below AA fails here.

const AA = 4.5
const STYLES = join(__dirname, '../src/renderer/src/styles')

type Rgba = [number, number, number, number]

function parseColor(css: string): Rgba {
  const value = css.trim()
  const hex = /^#([0-9a-f]{6})$/i.exec(value)
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).concat(1) as Rgba
  const rgba = /^rgba?\(([^)]+)\)$/.exec(value)
  if (rgba) {
    const [r, g, b, a = 1] = rgba[1].split(',').map(Number)
    return [r, g, b, a]
  }
  throw new Error(`not a colour: ${css}`)
}

/** `top` painted over an opaque `under`. */
function over(top: Rgba, under: Rgba): Rgba {
  const a = top[3]
  return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1) as Rgba
}

/** color-mix(in srgb, a p%, b) of two opaque colours. */
function mix(a: Rgba, b: Rgba, p: number): Rgba {
  return [0, 1, 2].map((i) => a[i] * p + b[i] * (1 - p)).concat(1) as Rgba
}

function luminance([r, g, b]: Rgba): number {
  const lin = (c: number): number => {
    const s = c / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

function contrast(text: Rgba, surface: Rgba): number {
  const shown = over(text, surface)
  const [hi, lo] = [luminance(shown), luminance(surface)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/** The custom properties set in a rule of a stylesheet, by its exact selector. */
function tokens(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`no rule ${selector}`)
  const body = css.slice(start, css.indexOf('}', start))
  const out: Record<string, string> = {}
  for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim()
  return out
}

describe('secondary text contrast (WCAG AA)', () => {
  describe('reader: the page and the panels over it, on every paper', () => {
    const readerCss = readFileSync(join(STYLES, 'reader.css'), 'utf8')
    // panels and bars over the page are the page mixed with a little of its ink; the most
    // ink is the darkest (or, at night, lightest) surface the secondary text sits on
    const panelMixes = [...readerCss.matchAll(/color-mix\(in srgb, var\(--r-text\) (\d+)%, var\(--r-bg\)\)/g)]
      .map((m) => Number(m[1]))
      .filter((p) => p <= 10)
    const panelInk = Math.max(...panelMixes) / 100

    it('finds the panel surfaces in reader.css', () => {
      expect(panelMixes.length).toBeGreaterThan(2)
      expect(panelInk).toBeGreaterThan(0)
    })

    // text set in the ink at part strength (the window title in the toolbar)
    const fadedInks = [...readerCss.matchAll(/^\s*color: color-mix\(in srgb, var\(--r-text\) (\d+)%, transparent\)/gm)].map((m) => Number(m[1]) / 100)

    it('finds the text set in faded ink', () => {
      expect(fadedInks.length).toBeGreaterThan(0)
    })

    // a looked-up word's slip tints the sense that quotes the line being read
    const slipInk = Number(/\.reader-root \.popover,\s*\.reader-root \.menu \{\s*--flyout-bg: color-mix\(in srgb, var\(--r-text\) (\d+)%/.exec(readerCss)![1]) / 100
    const tint = Number(/--dict-tint: color-mix\(in srgb, var\(--text\) (\d+)%, transparent\)/.exec(readerCss)![1]) / 100
    const quietInk = Number(/--dict-quiet: color-mix\(in srgb, var\(--text\) (\d+)%, var\(--text-secondary\)\)/.exec(readerCss)![1]) / 100

    for (const paper of PAPERS) {
      for (const variant of ['light', 'dark'] as const) {
        const c = PAPER_COLORS[paper][variant]
        it(`${paper}, ${variant}: a looked-up word's tinted sense`, () => {
          const text = parseColor(c.text)
          const tinted = mix(text, mix(text, parseColor(c.bg), slipInk), tint)
          expect(contrast(mix(text, parseColor(c.secondary), quietInk), tinted)).toBeGreaterThanOrEqual(AA)
        })
        it(`${paper}, ${variant}`, () => {
          const bg = parseColor(c.bg)
          const text = parseColor(c.text)
          const panel = mix(text, bg, panelInk)
          const secondary = parseColor(c.secondary)
          expect(contrast(secondary, bg)).toBeGreaterThanOrEqual(AA)
          expect(contrast(secondary, panel)).toBeGreaterThanOrEqual(AA)
          for (const strength of fadedInks) {
            const faded: Rgba = [text[0], text[1], text[2], strength]
            expect(contrast(faded, bg)).toBeGreaterThanOrEqual(AA)
          }
        })
      }
    }
  })

  describe('library and dialogs: the shared tokens, light and dark', () => {
    const baseCss = readFileSync(join(STYLES, 'base.css'), 'utf8')
    const light = tokens(baseCss, ':root')
    const themes = { light, dark: { ...light, ...tokens(baseCss, ":root[data-appearance='dark']") } }

    for (const [name, t] of Object.entries(themes)) {
      const windowBg = parseColor(t['--window-bg'])
      const surfaces: Record<string, Rgba> = {
        window: windowBg,
        layer: parseColor(t['--layer-solid']),
        card: over(parseColor(t['--card']), windowBg),
        'solid card': parseColor(t['--card-solid']),
        flyout: parseColor(t['--flyout-solid']),
        // a row under the pointer or chosen
        selected: over(parseColor(t['--subtle-hover']), windowBg)
      }
      for (const [surface, colour] of Object.entries(surfaces)) {
        it(`${name}: secondary text on the ${surface}`, () => {
          expect(contrast(parseColor(t['--text-secondary']), colour)).toBeGreaterThanOrEqual(AA)
        })
      }

      it(`${name}: the Finished badge`, () => {
        // the badge's ink on its own tint of that ink, on the window
        const rule = baseCss.slice(baseCss.indexOf('.badge.finished {'))
        const tint = /background: color-mix\(in srgb, var\((--[\w-]+)\) (\d+)%, transparent\)/.exec(rule)!
        const ink = /\bcolor: var\((--[\w-]+)\)/.exec(rule)!
        const badge = mix(parseColor(t[tint[1]]), windowBg, Number(tint[2]) / 100)
        expect(contrast(parseColor(t[ink[1]]), badge)).toBeGreaterThanOrEqual(AA)
      })
    }
  })
})
