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
const LINES = 2 * BESIDE + 2

/**
 * Which of the lines of points across a picture's edge, from outside it to within, is the first
 * that is all the picture's: one partly over the edge has some of the paper's white in it, and
 * would be a bright line round the photograph. Undefined where nothing is seen to end.
 */
export function firstWithin(lines: ArrayLike<number>[]): number | undefined {
  const [outside] = lines
  const unlike = (line: ArrayLike<number>): number => Array.from(line).reduce((sum, value, i) => sum + Math.abs(value - outside[i]), 0) / line.length
  for (let i = 1; i < lines.length - 1; i++) {
    const here = unlike(lines[i])
    if (here > 8 && here >= 0.85 * unlike(lines[i + 1])) return i
  }
  return undefined
}

/** Small pictures of parts of a page, side by side on one canvas that is read once: each reading waits for the graphics card. */
class Samples {
  private readonly across = 16
  private points: ImageData | undefined
  private readonly ctx: CanvasRenderingContext2D | null

  constructor(
    private readonly page: HTMLCanvasElement,
    private readonly width: number,
    private readonly height: number,
    count: number
  ) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.min(count, this.across) * width
    canvas.height = Math.ceil(count / this.across) * height
    this.ctx = canvas.getContext('2d')
    if (this.ctx) this.ctx.imageSmoothingEnabled = false
  }

  private corner(n: number): [x: number, y: number] {
    return [(n % this.across) * this.width, Math.floor(n / this.across) * this.height]
  }

  /** Takes a part of the page into the `n`th sample: all of it, or from `x`, `y` in it. */
  take(n: number, [left, top, width, height]: number[], [x, y, w, h]: number[] = [0, 0, this.width, this.height]): void {
    const [atX, atY] = this.corner(n)
    this.ctx?.drawImage(this.page, left, top, width, height, atX + x, atY + y, w, h)
  }

  /** The points of a part of the `n`th sample. */
  read(n: number, [x, y, w, h]: number[] = [0, 0, this.width, this.height]): number[] {
    if (!this.ctx) return []
    this.points ??= this.ctx.getImageData(0, 0, this.ctx.canvas.width, this.ctx.canvas.height)
    const { data, width } = this.points
    const [atX, atY] = this.corner(n)
    const out: number[] = []
    for (let row = atY + y; row < atY + y + h; row++) for (let i = 4 * (row * width + atX + x); i < 4 * (row * width + atX + x + w); i++) out.push(data[i])
    return out
  }
}

/** The photographs of a page as it was drawn, to the point. */
export function photosOn(canvas: HTMLCanvasElement, corners: ArrayLike<number>): Box[] {
  const { width, height } = canvas
  const boxes = picturesOf(corners).map((box) => ({ left: Math.round(box.left * width), top: Math.round(box.top * height), right: Math.round(box.right * width), bottom: Math.round(box.bottom * height) }))
  if (!boxes.length) return []
  const looks = new Samples(canvas, POINTS, POINTS, boxes.length)
  boxes.forEach(({ left, top, right, bottom }, n) => looks.take(n, [left, top, right - left, bottom - top]))
  const photos = boxes.filter((_, n) => isPhoto(looks.read(n)))
  if (!photos.length) return []

  // the points across each side: the left and the right one upright, the top and the bottom one flat
  const sides = new Samples(canvas, 2 * LINES + POINTS, POINTS, photos.length)
  photos.forEach(({ left, top, right, bottom }, n) => {
    const [w, h] = [right - left, bottom - top]
    sides.take(n, [left - BESIDE, top, LINES, h], [0, 0, LINES, POINTS])
    sides.take(n, [right + BESIDE - LINES, top, LINES, h], [LINES, 0, LINES, POINTS])
    sides.take(n, [left, top - BESIDE, w, LINES], [2 * LINES, 0, POINTS, LINES])
    sides.take(n, [left, bottom + BESIDE - LINES, w, LINES], [2 * LINES, LINES, POINTS, LINES])
  })
  const found: Box[] = []
  photos.forEach((box, n) => {
    const upright = (x: number): number[][] => Array.from({ length: LINES }, (_, i) => sides.read(n, [x + i, 0, 1, POINTS]))
    const flat = (y: number): number[][] => Array.from({ length: LINES }, (_, i) => sides.read(n, [2 * LINES, y + i, POINTS, 1]))
    const ends = {
      left: firstWithin(upright(0)),
      right: firstWithin(upright(LINES).reverse()),
      top: firstWithin(flat(0)),
      bottom: firstWithin(flat(LINES).reverse())
    }
    // (a picture in a group of things drawn see-through is told of in another place than it is, at
    // the corner of the page: nothing ends there. One side of a real one can be the paper's white)
    const atEdge = { left: box.left <= BESIDE, right: box.right >= width - BESIDE, top: box.top <= BESIDE, bottom: box.bottom >= height - BESIDE }
    const within = (['left', 'right', 'top', 'bottom'] as const).filter((side) => !atEdge[side])
    const seen = within.filter((side) => ends[side] !== undefined)
    if (seen.length < Math.max(within.length - 1, Math.min(2, within.length))) return
    const by = (side: keyof typeof ends): number => (ends[side] ?? BESIDE) - BESIDE
    found.push({ left: (box.left + by('left')) / width, right: (box.right - by('right')) / width, top: (box.top + by('top')) / height, bottom: (box.bottom - by('bottom')) / height })
  })
  return found
}
