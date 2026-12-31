/**
 * On a dark paper a PDF's page is turned over, its white to black (reader.css), and the photographs
 * on it with it: they were negatives. Each is turned back, and dimmed as an EPUB's pictures are.
 * A picture that is mostly the white of the paper (a chart, a drawing, a line of a scan) reads as
 * the text does and stays turned over; so does one that is the page itself, as in a scanned book.
 */

/** Where a picture is on its page: its sides, as shares of the page's width and height. */
export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

/** How far apart two strips of one picture can be (a hair of the page). */
const HAIR = 0.003
/** A picture smaller than this each way is an icon, or a mark in a line of text. */
const LEAST = 0.04
/** One as large as this share of the page is the page. */
const WHOLE_PAGE = 0.6
/** A page of more pictures than this is a drawing made of them, a map or a pattern. */
const MOST = 500

const near = (a: number, b: number): boolean => Math.abs(a - b) <= HAIR
const apart = (a: Box, b: Box): boolean => a.right < b.left - HAIR || b.right < a.left - HAIR || a.bottom < b.top - HAIR || b.bottom < a.top - HAIR

/** Two parts of one picture: strips of it one after another, or one within the other. */
function together(a: Box, b: Box): boolean {
  if (apart(a, b)) return false
  const across = near(a.left, b.left) && near(a.right, b.right)
  const down = near(a.top, b.top) && near(a.bottom, b.bottom)
  const within = (x: Box, y: Box): boolean => x.left >= y.left - HAIR && x.right <= y.right + HAIR && x.top >= y.top - HAIR && x.bottom <= y.bottom + HAIR
  return across || down || within(a, b) || within(b, a)
}

/**
 * The pictures of a page that can be photographs, by where pdf.js drew each: three of its corners
 * (top left, bottom left, top right), as shares of the page. A picture cut into strips is one.
 */
export function picturesOf(corners: ArrayLike<number>): Box[] {
  let boxes: Box[] = []
  if (corners.length > 6 * MOST) return boxes
  for (let i = 0; i + 5 < corners.length; i += 6) {
    const [x1, y1, x2, y2, x3, y3] = Array.from({ length: 6 }, (_, k) => corners[i + k])
    // (one at an angle has the page in the corners round it)
    if (!(near(x1, x2) && near(y1, y3)) && !(near(y1, y2) && near(x1, x3))) continue
    const [left, right] = [Math.max(0, Math.min(x1, x2, x3)), Math.min(1, Math.max(x1, x2, x3))]
    const [top, bottom] = [Math.max(0, Math.min(y1, y2, y3)), Math.min(1, Math.max(y1, y2, y3))]
    let box = { left, top, right, bottom }
    for (;;) {
      const parts = boxes.filter((other) => together(box, other))
      if (!parts.length) break
      boxes = boxes.filter((other) => !parts.includes(other))
      box = parts.reduce((a, b) => ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) }), box)
    }
    boxes.push(box)
  }
  return boxes.filter(({ left, top, right, bottom }) => right - left > LEAST && bottom - top > LEAST && (right - left) * (bottom - top) < WHOLE_PAGE)
}

/** How many points of a picture are looked at each way, and which share of them the paper's white can be. */
const POINTS = 48
const PAPER = 0.35

/** Whether a picture's points (red, green, blue, alpha) are those of a photograph, not of a drawing on paper. */
export function isPhoto(points: ArrayLike<number>): boolean {
  let paper = 0
  for (let i = 0; i < points.length; i += 4) if (Math.min(points[i], points[i + 1], points[i + 2]) >= 236) paper++
  return paper < (points.length / 4) * PAPER
}

/** How many lines of points are looked at on each side of where a picture is said to end. */
const BESIDE = 3

/**
 * Which of the lines of points across a picture's edge, from outside it to within, is the first
 * that is all the picture's: one partly over the edge has some of the paper's white in it, and
 * would be a bright line round the photograph. The middle one where that can't be told.
 */
export function firstWithin(lines: ArrayLike<number>[]): number {
  const [outside] = lines
  const unlike = (line: ArrayLike<number>): number => Array.from(line).reduce((sum, value, i) => sum + Math.abs(value - outside[i]), 0) / line.length
  for (let i = 1; i < lines.length - 1; i++) {
    const here = unlike(lines[i])
    if (here > 8 && here >= 0.85 * unlike(lines[i + 1])) return i
  }
  return BESIDE
}

/** The photographs of a page as it was drawn, to the point. */
export function photosOn(canvas: HTMLCanvasElement, corners: ArrayLike<number>): Box[] {
  const boxes = picturesOf(corners)
  if (!boxes.length) return []
  const look = document.createElement('canvas')
  look.width = look.height = POINTS
  const ctx = look.getContext('2d', { willReadFrequently: true })
  if (!ctx) return []
  ctx.imageSmoothingEnabled = false
  const { width, height } = canvas
  const photos: Box[] = []
  for (const box of boxes) {
    const [left, top, right, bottom] = [Math.round(box.left * width), Math.round(box.top * height), Math.round(box.right * width), Math.round(box.bottom * height)]
    ctx.drawImage(canvas, left, top, right - left, bottom - top, 0, 0, POINTS, POINTS)
    if (!isPhoto(ctx.getImageData(0, 0, POINTS, POINTS).data)) continue
    /** a side, moved to where the picture is seen to end; `inwards`: which way that is */
    const seen = (side: number, inwards: 1 | -1, upright: boolean): number => {
      const count = 2 * BESIDE + 2
      const lines = Array.from({ length: count }, (_, i) => {
        const at = side + inwards * (i - BESIDE) + (inwards < 0 ? -1 : 0)
        ctx.clearRect(0, 0, POINTS, 1)
        if (upright) ctx.drawImage(canvas, at, top, 1, bottom - top, 0, 0, 1, POINTS)
        else ctx.drawImage(canvas, left, at, right - left, 1, 0, 0, POINTS, 1)
        return ctx.getImageData(0, 0, upright ? 1 : POINTS, upright ? POINTS : 1).data
      })
      return side + inwards * (firstWithin(lines) - BESIDE)
    }
    photos.push({ left: seen(left, 1, true) / width, top: seen(top, 1, false) / height, right: seen(right, -1, true) / width, bottom: seen(bottom, -1, false) / height })
  }
  return photos
}
