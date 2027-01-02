import { RefObject, useLayoutEffect, useState } from 'react'

/*
 * The keyboard side of dialogs and of the panels over the page, as in the WAI-ARIA dialog
 * pattern: focus starts inside, Tab and Shift+Tab go round inside, and on closing, focus goes
 * back to the control that opened it. Escape stays each dialog's own: it knows what closing
 * means (Cancel, or put the pane away).
 *
 * The dialogs keep their place in the page rather than becoming a native <dialog>: shown with
 * showModal() a dialog moves to the top layer, over the toast and the menus that open from
 * inside it (Copied, a card's sizes), which would then be hidden behind it.
 */

/** Whether the last input was a key rather than the pointer (a panel opened from the keyboard takes the focus). */
let keyboardLast = false
/** goes up with each key and each press; not with one held down, nor with Ctrl, Shift or Alt alone */
let inputs = 0
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', noteKeyboardInput, true)
  window.addEventListener('pointerdown', () => (keyboardLast = false), true)
  window.addEventListener('pointerdown', notePress, true)
}

/** For keys that reach the app another way (the reader hands on the book frame's keys). */
export function noteKeyboardInput(e: KeyboardEvent): void {
  keyboardLast = true
  if (!e.repeat && !['Control', 'Shift', 'Alt', 'AltGraph', 'Meta'].includes(e.key)) inputs++
}

/** For presses that do (in the book's frames). */
export function notePress(): void {
  inputs++
}

/**
 * For the focus to go to something that isn't there yet: tells later whether somebody has gone on
 * to something else meanwhile, and the keys are to stay there. They have with a key or a press, or
 * with the focus anywhere but where it was left just after this.
 */
export function goneOnSince(): () => boolean {
  const since = inputs
  let left: Element | null = null
  // (once what this is part of is drawn, and before any other key: a timer could be later than that)
  queueMicrotask(() => (left = document.activeElement))
  return () => inputs !== since || (!!left && ![left, document.body].includes(document.activeElement ?? left))
}

/** Whether the button being pressed is with a key: what it leads to takes the focus. */
export const pressedWithKey = (): boolean => keyboardLast

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]'

function focusables(box: HTMLElement): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0
  )
}

/** The dialogs open now, the last on top: only the top one keeps Tab. */
const open: HTMLElement[] = []

const isModalOpen = (): boolean => open.some((box) => box.dataset.focusTrap === 'modal')
let waiting: (() => void)[] = []
/** What goes as a modal dialog opens (onDialogOpen). */
const givingWay = new Set<() => void>()

/**
 * Waits until no modal dialog is open. For a question that comes by itself, some time after what
 * it is about was asked for: over a dialog in use, or behind it, it would take the keys meant for
 * that one.
 */
export function noDialogOpen(): Promise<void> {
  return isModalOpen() ? new Promise((resolve) => waiting.push(resolve)) : Promise.resolve()
}

/** Calls back as a modal dialog opens, for what would lie over its buttons; the way to stop. */
export function onDialogOpen(cb: () => void): () => void {
  givingWay.add(cb)
  return () => givingWay.delete(cb)
}

/**
 * Gives the focus to the first of these that is still there, as what had it goes. If none is, and
 * a key was pressed last, to the library's page in the sidebar: it would be lost to the keys.
 * (After the pointer it is left to the page, whose keys act on the books selected.)
 */
export function focusFirst(...elements: (Element | null | undefined)[]): void {
  const found = elements.find((el) => el?.isConnected && el !== document.body) ?? (keyboardLast ? document.querySelector('.nav-item.selected') : null)
  if (found instanceof HTMLElement) found.focus({ preventScroll: true })
}

function onTab(e: KeyboardEvent): void {
  const box = open[open.length - 1]
  if (e.key !== 'Tab' || !box || e.defaultPrevented) return
  const trapping = box.dataset.focusTrap === 'modal' || box.contains(document.activeElement)
  if (!trapping) return
  const list = focusables(box)
  e.preventDefault()
  if (!list.length) return
  const at = list.indexOf(document.activeElement as HTMLElement)
  const next = at < 0 ? (e.shiftKey ? list.length - 1 : 0) : (at + (e.shiftKey ? list.length - 1 : 1)) % list.length
  list[next].focus()
}

export interface DialogFocusOptions {
  /**
   * When it takes the focus as it opens:
   * - always: a modal dialog;
   * - keyboard: a panel beside the page, only when opened from the keyboard. Opened with the
   *   mouse, it leaves the arrows and Space with the page (ReaderApp's onPointerDown);
   * - never: a popup over a selection in the book, whose keys (Ctrl+C) stay with the book.
   */
  take?: 'always' | 'keyboard' | 'never'
  /** Tab goes round inside (dialogs, flyouts). A pane that stays open while you read lets Tab out. */
  trap?: boolean
  /** Where focus starts, if not at the first control (a selector inside the dialog). */
  initial?: string
}

export function useDialogFocus(ref: RefObject<HTMLElement | null>, options: DialogFocusOptions = {}): void {
  const { take: when = 'always', trap = true, initial } = options
  // what had focus as the dialog first rendered, before any effect moved it
  const [opener] = useState(() => document.activeElement as HTMLElement | null)
  const [take] = useState(() => when === 'always' || (when === 'keyboard' && keyboardLast))

  // layout effects: their clean-up runs before the dialog leaves the page, while it can
  // still tell whether it holds the focus
  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    if (trap) {
      // a modal dialog keeps Tab wherever the focus is; a panel, once the focus is in it
      box.dataset.focusTrap = when === 'always' ? 'modal' : 'panel'
      open.push(box)
      if (open.length === 1) document.addEventListener('keydown', onTab, true)
      if (when === 'always') for (const giveWay of givingWay) giveWay()
    }
    if (take && !box.contains(document.activeElement)) {
      const first = (initial && box.querySelector<HTMLElement>(initial)) || focusables(box)[0] || box
      // (a dialog with nothing to press, such as Restoring, holds the focus itself)
      if (first === box && !box.hasAttribute('tabindex')) box.tabIndex = -1
      first.focus({ preventScroll: true })
    }
    return () => {
      if (trap) {
        open.splice(open.indexOf(box), 1)
        if (waiting.length && !isModalOpen()) {
          for (const resolve of waiting) resolve()
          waiting = []
        }
        if (!open.length) document.removeEventListener('keydown', onTab, true)
      }
      // back to the opener, unless focus has moved on elsewhere (a click on the page)
      const active = document.activeElement
      const lost = !active || active === document.body || box.contains(active)
      if (lost && opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true })
    }
    // the options are the dialog's own and don't change while it is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
