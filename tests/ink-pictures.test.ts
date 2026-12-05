import { describe, expect, it } from 'vitest'
import { inkPaper, type Pixels, toInk } from '../src/renderer/src/reader/engine/ink-pictures'
import { buildEpubCss, engineSettings, paperColors } from '../src/renderer/src/reader/themes'
import { DEFAULT_READER_SETTINGS } from '../src/shared/types'

type Rgba = [number, number, number, number?]

/** A w × h picture of one colour, with `draw` painting over it. */
function picture(w: number, h: number, ground: Rgba, draw: (x: number, y: number) => Rgba | null = () => null): Pixels {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a = 255] = draw(x, y) ?? ground
      data.set([r, g, b, a], (y * w + x) * 4)
    }
  }
  return { data, width: w, height: h }
}

// a drawing in the middle: strokes every few pixels, and a grey wash
const strokes = (ink: Rgba, wash: Rgba) => (x: number, y: number): Rgba | null =>
  x < 8 || y < 8 || x >= 56 || y >= 56 ? null : x % 4 === 0 ? ink : y > 40 ? wash : null

describe('pictures printed in one ink', () => {
  it('are line drawings on white or yellowed paper', () => {
    expect(inkPaper(picture(64, 64, [255, 255, 255], strokes([20, 20, 20], [150, 150, 150])))).toBeCloseTo(1, 2)
    // an old scan: cream paper, brownish-black ink
    const cream = inkPaper(picture(64, 64, [243, 236, 214], strokes([45, 38, 30], [160, 152, 136])))
    expect(cream).toBeGreaterThan(0.9)
    expect(cream).toBeLessThan(0.95)
  })

  it('are not pictures in colour, on a dark or coloured ground, running off the edge, or transparent', () => {
    expect(inkPaper(picture(64, 64, [255, 255, 255], strokes([200, 30, 30], [40, 90, 200])))).toBeNull()
    expect(inkPaper(picture(64, 64, [200, 222, 248], strokes([20, 20, 20], [150, 150, 150])))).toBeNull()
    expect(inkPaper(picture(64, 64, [30, 30, 30], strokes([240, 240, 240], [120, 120, 120])))).toBeNull()
    // a photograph to its edges: light sky above, dark ground below
    expect(inkPaper(picture(64, 64, [230, 230, 230], (_x, y) => (y > 30 ? [50, 50, 50] : null)))).toBeNull()
    expect(inkPaper(picture(64, 64, [255, 255, 255, 0], strokes([20, 20, 20], [150, 150, 150])))).toBeNull()
  })

  it('become a mask of their ink: the paper clear, a scan\'s dark grey solid, the greys between', () => {
    const shades: Rgba[] = [
      [243, 236, 214],
      [0, 0, 0],
      [122, 118, 107],
      [240, 233, 211],
      [24, 22, 20]
    ]
    const p = picture(5, 1, [243, 236, 214], (x) => shades[x])
    const paper = 0.92
    toInk(p, paper)
    const alpha = (x: number): number => p.data[x * 4 + 3]
    // the paper, and its grain, are clear
    expect(alpha(0)).toBe(0)
    expect(alpha(3)).toBe(0)
    // black, and a scan's near-black, are solid ink
    expect(alpha(1)).toBe(255)
    expect(alpha(4)).toBe(255)
    // half as light as the paper: a little over half covering
    expect(alpha(2)).toBeGreaterThan(130)
    expect(alpha(2)).toBeLessThan(150)
    // a mask only: no colour of its own
    expect(Array.from(p.data).filter((_, i) => i % 4 !== 3)).toEqual(new Array(15).fill(0))
  })

  it("are printed in the text's colour on light papers only", () => {
    const settings = engineSettings(DEFAULT_READER_SETTINGS, 'epub', undefined, 'hant')
    const kraft = paperColors('kraft', false)
    const css = buildEpubCss(settings, kraft, false)
    expect(css).toContain(`img[data-folio-ink] { object-position: -100000px 0 !important; background-color: ${kraft.text} !important;`)
    expect(css).toContain('mask: var(--folio-ink) 0 0 / 100% 100% no-repeat;')
    expect(buildEpubCss(settings, paperColors('kraft', true), false)).not.toContain('data-folio-ink')
  })
})
