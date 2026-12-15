/**
 * What the slips laid on the page share, a note of the book's and a word looked up: where they
 * go, beside a line of the page and never over it, and when they are put away.
 */
import { useEffect, useRef } from 'react'
import type { BookNote } from './engine/types'
import { Box, placeNoteSlip, SlipPlace } from './note-place'
import { getEngine, isEpub } from './reader-store'

/** What a slip opens beside, in the window's coordinates: a mark (or words), and its line. */
export type SlipAnchor = Pick<BookNote, 'rect' | 'line' | 'flow'>

/** The window's room kept clear around a slip. */
const MARGIN = 8

const edges = (r: DOMRect): Box => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })

/**
 * Where a slip goes (note-place.ts): beside the line of its mark, on the page the mark is on,
 * clear of the facing page. `roomFor`: the height it may come to, when it grows as it is used.
 */
export function placeSlip(el: HTMLElement, anchor: SlipAnchor | null, roomFor?: number): SlipPlace {
  const win = { left: MARGIN, top: MARGIN, right: window.innerWidth - MARGIN, bottom: window.innerHeight - MARGIN }
  if (!anchor) return { left: win.left, top: win.top }
  const stage = document.querySelector('.reader-viewport')?.getBoundingClientRect()
  const engine = getEngine()
  const across = isEpub(engine) ? engine.pagesAcross : 1
  let page = win
  if (stage && across >= 2) {
    const middle = stage.left + stage.width / 2
    page = anchor.rect.left + anchor.rect.width / 2 < middle ? { ...win, right: Math.min(win.right, middle) } : { ...win, left: Math.max(win.left, middle) }
  }
  return placeNoteSlip({
    mark: edges(anchor.rect),
    line: edges(anchor.line),
    flow: anchor.flow,
    page,
    window: win,
    size: { width: el.offsetWidth, height: el.offsetHeight },
    roomFor
  })
}

/**
 * Puts an open slip away when the page changes size (the window resized or maximized, a pane
 * opened beside it): its text is set again and the mark moves, so it can't stay where it was.
 */
export function usePutAway(open: boolean, close: () => void): void {
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    const stage = open && document.querySelector('.reader-viewport')
    if (!stage) return
    const opened = `${stage.clientWidth}×${stage.clientHeight}`
    const watch = new ResizeObserver(() => {
      if (`${stage.clientWidth}×${stage.clientHeight}` !== opened) closeRef.current()
    })
    watch.observe(stage)
    return () => watch.disconnect()
  }, [open])
}
