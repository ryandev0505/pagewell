/**
 * The line at the top of the scrolling view stays where the reader sees it while what is above it
 * changes height: a chapter put in, or a picture that comes in after its chapter is laid out. (The
 * browser's own anchoring takes each chapter for one box, a frame, and holds none of its lines.)
 */

/** A chapter in the scrolling view. One scrolled far away from has let go of its frame, and leaves its space. */
export interface ScrolledChapter {
  element: HTMLElement
  iframe?: HTMLIFrameElement | null
  contents?: { document: Document } | null
}

/** Where something is drawn in the window; undefined once it isn't. */
type Top = () => number | undefined

export interface HeldLine {
  top: Top
  /** how far down the scroll it was when last looked at */
  at: number
  /** how far down the view was scrolled then, by the reader or to hold the line */
  scrollTop: number
  /** the reader has scrolled on since it was noted */
  passed?: boolean
}

/** How far apart the points of the view are that a line is looked for at: less than a line is high. */
const STEP = 12

/** The letter drawn nearest to a point of a chapter, in the chapter's own coordinates. */
function letterNear(doc: Document, x: number, y: number): Range | undefined {
  const caret = doc.caretPositionFromPoint(x, y)
  const node = caret?.offsetNode
  const length = node?.nodeType === Node.TEXT_NODE ? (node as Text).length : 0
  if (!caret || !node || !length) return undefined
  const at = Math.min(caret.offset, length - 1)
  const range = doc.createRange()
  range.setStart(node, at)
  range.setEnd(node, at + 1)
  return range
}

/**
 * What the reader has at the top of the view: the first line that begins in it; or one cut off at
 * the top with none below, or the first chapter there (a page that is all picture).
 */
function topOfView(container: HTMLElement, chapters: ScrolledChapter[]): Top | undefined {
  const page = container.getBoundingClientRect()
  let other: Top | undefined
  for (const { element, iframe, contents } of chapters) {
    const box = element.getBoundingClientRect()
    if (box.bottom <= page.top + 1) continue
    if (box.top >= page.bottom) break
    // (laid out, and not seen yet, it is as blank)
    const doc = element.style.visibility === 'hidden' ? undefined : contents?.document
    if (iframe && doc) {
      const frame = iframe.getBoundingClientRect()
      for (let y = Math.max(page.top, frame.top) + 1; y < Math.min(page.bottom, frame.bottom); y += STEP) {
        const letter = letterNear(doc, page.left + page.width / 2 - frame.left, y - frame.top)
        const drawn = letter?.getBoundingClientRect()
        if (!letter || !drawn?.height || frame.top + drawn.bottom <= page.top + 1) continue
        const top: Top = () => {
          const now = iframe.isConnected && letter.startContainer.isConnected ? letter.getBoundingClientRect() : undefined
          // (by its middle, that of its line: a font that comes in late can have taller letters)
          return now?.height ? iframe.getBoundingClientRect().top + now.top + now.height / 2 : undefined
        }
        if (frame.top + drawn.top >= page.top - 1) return top
        other ??= top
        y = Math.max(y, frame.top + drawn.bottom - STEP + 1)
      }
    }
    // (the end of a chapter that is blank yet: it was read past, and is scrolled back into)
    other ??= () => (element.isConnected ? element.getBoundingClientRect()[doc ? 'top' : 'bottom'] : undefined)
  }
  return other
}

/** Notes the line at the top of the view, to hold it from now on. */
export function noteLine(container: HTMLElement, chapters: ScrolledChapter[]): HeldLine | undefined {
  const top = topOfView(container, chapters)
  const now = top?.()
  if (!top || now === undefined) return undefined
  const { scrollTop } = container
  return { top, at: now - container.getBoundingClientRect().top + scrollTop, scrollTop }
}

/**
 * Whether the view is where it was left: the reader hasn't scrolled it. (The browser scrolls back
 * by itself when what is below becomes too short for the view to stay.)
 */
export function isWhereLeft(container: HTMLElement, left: number): boolean {
  const now = container.scrollTop
  return Math.abs(now - left) < 1 || (now < left && now >= container.scrollHeight - container.clientHeight - 1)
}

/**
 * Scrolls the view on by as much as the line has been moved by what changed above it, through
 * `scrollBy`. False when the line is no longer drawn.
 */
export function holdLine(line: HeldLine, container: HTMLElement, scrollBy: (by: number) => void): boolean {
  const top = line.top()
  if (top === undefined) return false
  const now = container.scrollTop
  const at = top - container.getBoundingClientRect().top + now
  // (what the reader has scrolled meanwhile stands)
  const left = isWhereLeft(container, line.scrollTop)
  if (!left) line.passed = true
  const by = (left ? line.scrollTop : now) + at - line.at - now
  // (less than a pixel isn't scrolled by, and waits until it has come to one)
  if (Math.abs(by) >= 1) {
    scrollBy(by)
    line.at = at
  }
  line.scrollTop = container.scrollTop
  return true
}
