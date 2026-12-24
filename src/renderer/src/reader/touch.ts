/**
 * A finger on the page: swiped sideways it turns the page, put down and lifted it is a tap.
 * (The mouse and the pen are left as they are: they select.)
 */

export type Side = 'left' | 'right'

/** How far sideways a finger goes, in pixels, to turn the page. */
const SWIPED = 36
/** How far up or down it goes before it is no swipe, whatever it does next. */
const STRAYED = 36
/** How far it goes before it has moved at all. */
const STIRRED = 10
/** Held for longer before it moves, or is lifted, it is no swipe and no tap (Windows opens a menu, or selects). */
const HELD_MS = 500

/** What a finger moves, or plays, itself. */
const CONTROLS = 'input, select, textarea, audio, video'

const TOUCHES = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click'] as const

/** Tells of a finger on a page, or beside it. The function returned stops it. */
export function followFinger(on: Document | HTMLElement, tell: (e: PointerEvent) => void): () => void {
  const told = tell as (e: Event) => void
  for (const type of TOUCHES) on.addEventListener(type, told)
  on.addEventListener('touchmove', noFling as (e: Event) => void, { passive: false })
  return () => {
    for (const type of TOUCHES) on.removeEventListener(type, told)
    on.removeEventListener('touchmove', noFling as (e: Event) => void)
  }
}

/**
 * Where nothing scrolls (touch-action: none), Chromium still takes a flick for one that sends a
 * page scrolling, and drops the next tap as the one that stops it. A move put to use is no flick.
 */
function noFling(e: TouchEvent): void {
  const el = e.target as Element
  if (el.closest(CONTROLS) || scrollsItself(el)) return
  // (what has the rule: a PDF's page, the stage around it, a chapter)
  const ruled = el.closest('.pdf-scroller, .reader-stage') ?? el.ownerDocument.documentElement
  if (e.cancelable && getComputedStyle(ruled).touchAction === 'none') e.preventDefault()
}

/** Whether something is in a box of the page that scrolls by itself, as a wide table can be: a finger moves that. */
function scrollsItself(el: Element): boolean {
  const { body, documentElement } = el.ownerDocument
  for (let box: Element | null = el; box && box !== body && box !== documentElement && !box.matches('.pdf-scroller, .reader-stage'); box = box.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(box)
    if (/auto|scroll/.test(overflowX) && box.scrollWidth > box.clientWidth) return true
    if (/auto|scroll/.test(overflowY) && box.scrollHeight > box.clientHeight) return true
  }
  return false
}

/** One press of a finger, from when it is put down. */
export class Finger {
  /** `spent`: it has turned a page, strayed, or been joined by another finger, and asks for nothing more */
  private press: { x: number; y: number; at: number; stirred: boolean; spent: boolean } | null = null

  down(e: PointerEvent): void {
    if (e.pointerType !== 'touch') return
    if (!e.isPrimary || (e.target as Element | null)?.closest?.(CONTROLS)) this.cancel()
    else this.press = { x: e.screenX, y: e.screenY, at: e.timeStamp, stirred: false, spent: false }
  }

  move(e: PointerEvent): void {
    const { press } = this
    if (!press || e.pointerType !== 'touch') return
    const across = Math.abs(e.screenX - press.x)
    const down = Math.abs(e.screenY - press.y)
    if (down >= STRAYED && down > across) press.spent = true
    if (!press.stirred && Math.max(across, down) >= STIRRED) {
      press.stirred = true
      if (e.timeStamp - press.at >= HELD_MS) press.spent = true
    }
  }

  /**
   * The side whose page a swipe asks for, told as the finger is lifted: the page comes from where
   * the finger did. (Turned under it, a page can go away with the finger still on it, its frame
   * too, and Chromium then tells of no other press there. And one slid back turns nothing.)
   */
  lift(e: PointerEvent): Side | null {
    this.move(e)
    const { press } = this
    if (!press || press.spent || e.pointerType !== 'touch') return null
    const across = e.screenX - press.x
    if (Math.abs(across) < SWIPED) return null
    press.spent = true
    return across < 0 ? 'right' : 'left'
  }

  /** The browser took it over, to scroll or to select. */
  cancel(): void {
    if (this.press) this.press.spent = true
  }

  /** Whether a click is a tap of this finger. */
  tapped(click: PointerEvent): boolean {
    const { press } = this
    if (click.pointerType !== 'touch') return false
    this.press = null
    return !!press && !press.spent && click.timeStamp - press.at < HELD_MS
  }
}

/** The side a tap falls on, a quarter of the width each; none in the middle. */
export function sideOf(x: number, width: number): Side | null {
  if (x < width / 4) return 'left'
  return x > (width * 3) / 4 ? 'right' : null
}

/** Whether a mouse event is one the browser makes up for a finger, for pages that know only the mouse. */
export function madeForTouch(e: UIEvent): boolean {
  return !!(e as UIEvent & { sourceCapabilities?: { firesTouchEvents: boolean } | null }).sourceCapabilities?.firesTouchEvents
}
