/**
 * Where the slip of a book's note opens: beside the line its mark is on, never over it, so
 * the line being read stays in view with the mark. It covers what was read before the line,
 * where there is room for it (above the line; in vertical lines, on the side they are read
 * from: their right in Chinese and Japanese, their left in Mongolian), and what comes after
 * it otherwise. It keeps to the page the mark
 * is on, and where neither side has room for it, it is made smaller (its text scrolls).
 */

import type { LineFlow } from './engine/notes'

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface SlipPlace {
  left: number
  top: number
  /** the slip is made this narrow (vertical lines) or this short, to keep clear of the line and in the window */
  maxWidth?: number
  maxHeight?: number
}

/**
 * Room between the line and the slip. The line comes with its share of the spacing between
 * lines, so the slip's edge lies between two lines and covers the other one whole: further
 * off, it cut through the letters of the line beside it.
 */
export const SLIP_GAP = 0
/** The least a slip is made: a line or two of its note and its button. */
export const SLIP_MIN_HEIGHT = 96
export const SLIP_MIN_WIDTH = 240

const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(value, high))

export function placeNoteSlip({
  mark,
  line,
  flow,
  page,
  window: win,
  size,
  roomFor
}: {
  /** the note's mark and the line it is on, in the window's coordinates */
  mark: Box
  line: Box
  /** how the lines run: across the page, or down it read right to left or left to right */
  flow: LineFlow
  /** the page the mark is on (one of a spread's two), inside the window's margins */
  page: Box
  /** the window inside its margins: the slip leaves the page for it only when the page has no room */
  window: Box
  /** the slip as it is drawn now */
  size: { width: number; height: number }
  /** across the page: the side is chosen for a slip this high, so that one that grows stays on it */
  roomFor?: number
}): SlipPlace {
  const { width: w, height: h } = size
  if (flow === 'horizontal') {
    // across the page: centred on the mark, on its page when it fits there
    const across = page.right - page.left >= w ? page : win
    const left = clamp(Math.round((mark.left + mark.right) / 2 - w / 2), across.left, across.right - w)
    // (whole pixels away from the line, never into it)
    const edgeAbove = Math.floor(line.top - SLIP_GAP)
    const edgeBelow = Math.ceil(line.bottom + SLIP_GAP)
    const above = edgeAbove - page.top
    const below = page.bottom - edgeBelow
    const need = Math.max(h, roomFor ?? 0)
    const side = above >= need ? 'above' : below >= need ? 'below' : above >= below ? 'above' : 'below'
    // (always the room it has: a slip made shorter to fit then still fits, and stays where it is)
    const maxHeight = Math.max(side === 'above' ? above : below, Math.min(h, SLIP_MIN_HEIGHT))
    const shown = Math.min(h, maxHeight)
    const top = clamp(side === 'above' ? edgeAbove - shown : edgeBelow, page.top, page.bottom - shown)
    return { left, top, maxHeight: Math.floor(maxHeight) }
  }
  // vertical lines: beside the line, level with the mark; on its page when there is room there
  const edgeRight = Math.ceil(line.right + SLIP_GAP)
  const edgeLeft = Math.floor(line.left - SLIP_GAP)
  const roomIn = (box: Box): { right: number; left: number } => ({ right: box.right - edgeRight, left: edgeLeft - box.left })
  let bounds = page
  let room = roomIn(page)
  if (Math.max(room.right, room.left) < Math.min(w, SLIP_MIN_WIDTH)) {
    bounds = win
    room = roomIn(win)
  }
  // the side the lines were read from first, then the other; else the roomier, made narrower
  const [read, ahead] = flow === 'vertical-rl' ? (['right', 'left'] as const) : (['left', 'right'] as const)
  const side = room[read] >= w ? read : room[ahead] >= w ? ahead : room[read] >= room[ahead] ? read : ahead
  const maxWidth = Math.max(side === 'right' ? room.right : room.left, Math.min(w, SLIP_MIN_WIDTH))
  const shown = Math.min(w, maxWidth)
  const left = clamp(side === 'right' ? edgeRight : edgeLeft - shown, bounds.left, bounds.right - shown)
  // (one longer than the page is made as short as that, and its text scrolls)
  const maxHeight = Math.floor(page.bottom - page.top)
  const high = Math.min(h, maxHeight)
  const top = clamp(Math.round((mark.top + mark.bottom) / 2 - high / 2), page.top, page.bottom - high)
  return { left, top, maxWidth: Math.floor(maxWidth), maxHeight }
}
