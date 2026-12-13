/**
 * The book of a wrapping grid above or below one, by where the tiles are drawn: the
 * nearest row in that direction, and in it the tile nearest across. -1 when there is none.
 */
export function gridNeighbour(rects: { left: number; top: number; width: number }[], index: number, down: boolean): number {
  const here = rects[index]
  if (!here) return -1
  const centre = here.left + here.width / 2
  // tiles of one row share their top, give or take a pixel
  const rows = [...new Set(rects.map((r) => Math.round(r.top)))].sort((a, b) => a - b)
  const row = rows.indexOf(Math.round(here.top))
  const target = rows[row + (down ? 1 : -1)]
  if (target === undefined) return -1
  let best = -1
  let distance = Infinity
  rects.forEach((r, i) => {
    if (Math.round(r.top) !== target) return
    const d = Math.abs(r.left + r.width / 2 - centre)
    if (d < distance) {
      distance = d
      best = i
    }
  })
  return best
}

/**
 * The ids from the anchor to the one Shift+clicked, both included, in the order shown; the
 * one clicked alone when there is no anchor among them.
 */
export function rangeFrom(ids: string[], anchor: string | null, to: string): string[] {
  const end = ids.indexOf(to)
  const start = anchor ? ids.indexOf(anchor) : -1
  if (end < 0) return []
  if (start < 0) return [to]
  return ids.slice(Math.min(start, end), Math.max(start, end) + 1)
}
