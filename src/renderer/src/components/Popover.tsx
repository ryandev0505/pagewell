import { ReactNode, RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDialogFocus } from './dialog-focus'
import { isMenuOpen } from './Menu'

interface PopoverProps {
  /** Element the popover points at (usually the toolbar button). */
  anchorRef?: RefObject<HTMLElement | null>
  /** Alternatively an explicit rectangle in viewport coordinates. */
  anchorRect?: DOMRect | null
  onClose(): void
  /** Escape, when it puts away less than a press elsewhere does (what was opened from it first) */
  onEscape?(): void
  children: ReactNode
  width?: number
  className?: string
  /** Preferred side; flips automatically when there is not enough room. */
  placement?: 'bottom' | 'top'
  /** Distance between anchor and arrow tip. */
  offset?: number
  /**
   * Places it instead of the anchor's side (a book's note, clear of its line): where its top
   * left corner goes, and how large it may be, from the popover as it is drawn
   */
  place?: (el: HTMLElement) => { left: number; top: number; maxWidth?: number; maxHeight?: number }
  style?: React.CSSProperties
  /** its accessible name: what it is (Contents, Search) */
  label?: string
  /**
   * A panel opened from a toolbar button or its key (Contents, Search) takes the focus when it
   * is opened from the keyboard; a popup over the book's text leaves it with the book.
   */
  takeFocus?: boolean
  /** where the focus starts, if not at its first control */
  initialFocus?: string
  id?: string
}

interface Position {
  left: number
  top: number
  arrowLeft: number
  side: 'bottom' | 'top'
  maxWidth?: number
  maxHeight?: number
}

const samePosition = (a: Position | null, b: Position): boolean =>
  !!a && a.left === b.left && a.top === b.top && a.arrowLeft === b.arrowLeft && a.side === b.side && a.maxWidth === b.maxWidth && a.maxHeight === b.maxHeight

const MARGIN = 8

/**
 * A Windows flyout anchored to a control. Closes on Escape and on any mousedown
 * outside of it (except on the anchor, whose own click handler toggles it).
 */
export function Popover({
  anchorRef,
  anchorRect,
  onClose,
  onEscape = onClose,
  children,
  width,
  className,
  placement = 'bottom',
  offset = 6,
  place,
  style,
  label,
  takeFocus = false,
  initialFocus,
  id
}: PopoverProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useDialogFocus(ref, { take: takeFocus ? 'keyboard' : 'never', initial: initialFocus })
  const [pos, setPos] = useState<Position | null>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const onEscapeRef = useRef(onEscape)
  onEscapeRef.current = onEscape

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const compute = (): void => {
      if (place) {
        const p = { ...place(el), arrowLeft: 0, side: 'bottom' as const }
        // (only when it moves: the size it is let be changes its size, which calls this again)
        setPos((last) => (samePosition(last, p) ? last : p))
        return
      }
      const rect = anchorRect ?? anchorRef?.current?.getBoundingClientRect()
      if (!rect) return
      const w = el.offsetWidth
      const h = el.offsetHeight
      const vw = window.innerWidth
      const vh = window.innerHeight
      const cx = rect.left + rect.width / 2
      let left = Math.round(cx - w / 2)
      left = Math.max(MARGIN, Math.min(left, vw - w - MARGIN))
      let side = placement
      const below = rect.bottom + offset + 8
      const above = rect.top - offset - 8 - h
      if (side === 'bottom' && below + h > vh - MARGIN && above > MARGIN) side = 'top'
      if (side === 'top' && above < MARGIN && below + h <= vh - MARGIN) side = 'bottom'
      let top = side === 'bottom' ? below : above
      top = Math.max(MARGIN, Math.min(top, vh - h - MARGIN))
      const arrowLeft = Math.max(14, Math.min(cx - left - 8, w - 30))
      setPos({ left, top, arrowLeft, side })
    }
    compute()
    const ro = new ResizeObserver(compute)
    ro.observe(el)
    window.addEventListener('resize', compute)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', compute)
    }
  }, [anchorRef, anchorRect, placement, offset, place])

  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (ref.current?.contains(target)) return
      if (anchorRef?.current?.contains(target)) return
      // Menus/dialogs opened from inside the popover are rendered elsewhere.
      if ((target as HTMLElement).closest?.('.menu, .selection-menu, .dialog-backdrop')) return
      onCloseRef.current()
    }
    const onKey = (e: KeyboardEvent): void => {
      // (a menu open over it is put away first)
      if (e.key === 'Escape' && !e.defaultPrevented && !isMenuOpen()) {
        e.stopPropagation()
        onEscapeRef.current()
      }
    }
    const openedAt = performance.now()
    const onBlur = (): void => {
      // Clicking into an iframe (EPUB content) blurs the window's document.
      // The click that opened this popover (e.g. on a highlight inside the
      // iframe) can deliver its blur just after mounting — ignore that one.
      if (performance.now() - openedAt < 300) return
      setTimeout(() => {
        if (document.activeElement?.tagName === 'IFRAME') onCloseRef.current()
      }, 0)
    }
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [anchorRef])

  return (
    <div
      ref={ref}
      className={`popover ${className ?? ''}`}
      style={{
        width,
        left: pos?.left ?? -9999,
        top: pos?.top ?? -9999,
        maxWidth: pos?.maxWidth,
        maxHeight: pos?.maxHeight,
        // opacity (not visibility) so autofocus works before the first measurement
        opacity: pos ? undefined : 0,
        pointerEvents: pos ? undefined : 'none',
        ...style
      }}
      id={id}
      role="dialog"
      aria-label={label}
    >
      {pos && !place && <div className={`popover-arrow ${pos.side === 'bottom' ? 'top' : 'bottom'}`} style={{ left: pos.arrowLeft }} />}
      {children}
    </div>
  )
}
