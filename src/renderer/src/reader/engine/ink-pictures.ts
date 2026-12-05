/**
 * A picture printed in one ink — Project Gutenberg's line drawings and engravings, on white
 * or yellowed paper — is a white box on a tinted page. On a light paper Pagewell prints such
 * a picture on the page instead: its ink, as a mask, lets the text's colour through, so the
 * picture's paper becomes the page's (rice paper's fibres included), its black the text's
 * ink and its greys the shades between. A colour picture is left as it is, since that would
 * tint it; a dark paper keeps every picture.
 */

/** An image's pixels, RGBA, as ImageData holds them. */
export interface Pixels {
  data: Uint8ClampedArray
  width: number
  height: number
}

/** Marks a picture that has an ink mask; its style holds the mask in INK_VAR. */
export const INK_ATTR = 'data-folio-ink'
export const INK_VAR = '--folio-ink'

/** The most colour (max − min channel, 0..255) one ink and its paper may have: yellowed paper has about 30. */
const MAX_CHROMA = 40
/** The ink lighter than this (0..1) is the grain of the picture's paper, and goes. */
const GRAIN = 0.04
/** Ink this dark (0..1) or darker is solid: a scan's black is a dark grey, the text's ink is full. */
const SOLID = 0.88
/** Pictures larger than this many pixels are left alone: converting them would hold up the page. */
const MAX_PIXELS = 16_000_000

function lightness(d: Uint8ClampedArray, i: number): number {
  return (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255
}

/**
 * The lightness (0..1) of a picture's paper when it is printed in one ink on light paper:
 * no colour anywhere and an even, light border. Null for any other picture: one in colour,
 * on a dark or coloured ground, running off its edges, or already transparent.
 */
export function inkPaper({ data, width, height }: Pixels): number | null {
  const n = width * height
  if (n < 16) return null
  let transparent = 0
  const chroma: number[] = []
  const border: number[] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      if (data[i + 3] < 250) transparent++
      chroma.push(Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]))
      if (x < 2 || y < 2 || x >= width - 2 || y >= height - 2) border.push(lightness(data, i))
    }
  }
  if (transparent > n * 0.01) return null
  chroma.sort((a, b) => a - b)
  if (chroma[Math.floor((n - 1) * 0.95)] > MAX_CHROMA) return null
  border.sort((a, b) => a - b)
  const paper = border[Math.floor(border.length / 2)]
  if (paper < 0.75) return null
  const even = border.filter((l) => Math.abs(l - paper) <= 0.1).length
  return even >= border.length * 0.8 ? paper : null
}

/**
 * Turns a one-ink picture into its ink on a transparent ground, the mask it is printed
 * through: each pixel as opaque as it is darker than the picture's paper, its paper's grain
 * clear and its darkest ink solid.
 */
export function toInk({ data }: Pixels, paper: number): void {
  for (let i = 0; i < data.length; i += 4) {
    const ink = 1 - Math.min(1, lightness(data, i) / paper)
    const alpha = Math.min(1, Math.max(0, (ink - GRAIN) / (SOLID - GRAIN)))
    data[i] = data[i + 1] = data[i + 2] = 0
    data[i + 3] = Math.round(alpha * data[i + 3])
  }
}

/** The ink version of a picture as a blob URL, or null when it isn't printed in one ink. */
async function inkVersion(img: HTMLImageElement): Promise<string | null> {
  await img.decode()
  const w = img.naturalWidth
  const h = img.naturalHeight
  if (!w || !h || w * h > MAX_PIXELS) return null
  // judge a small copy, then convert the picture at its own size (the page keeps its layout)
  const scale = Math.min(1, 128 / Math.max(w, h))
  const small = new OffscreenCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)))
  const smallCtx = small.getContext('2d', { willReadFrequently: true })!
  smallCtx.drawImage(img, 0, 0, small.width, small.height)
  const paper = inkPaper(smallCtx.getImageData(0, 0, small.width, small.height))
  if (paper === null) return null
  const full = new OffscreenCanvas(w, h)
  const ctx = full.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0)
  const pixels = ctx.getImageData(0, 0, w, h)
  toInk(pixels, paper)
  ctx.putImageData(pixels, 0, 0)
  return URL.createObjectURL(await full.convertToBlob({ type: 'image/png' }))
}

/** The ink versions of a book's pictures, made once per picture. */
export class InkPictures {
  private versions = new Map<string, Promise<string | null>>()

  /**
   * Gives each one-ink picture in a chapter its ink version. Only an attribute and a custom
   * property change, so positions in the text (CFIs) stay; the reader's style shows the
   * version on light papers.
   */
  apply(doc: Document): void {
    for (const img of Array.from(doc.querySelectorAll('img'))) {
      const src = img.src
      if (!src || img.hasAttribute(INK_ATTR)) continue
      let version = this.versions.get(src)
      if (!version) {
        version = inkVersion(img).catch(() => null)
        this.versions.set(src, version)
      }
      void version.then((url) => {
        if (!url || !img.isConnected) return
        img.style.setProperty(INK_VAR, `url("${url}")`)
        img.setAttribute(INK_ATTR, '')
      })
    }
  }

  dispose(): void {
    for (const version of this.versions.values()) void version.then((url) => url && URL.revokeObjectURL(url))
    this.versions.clear()
  }
}
