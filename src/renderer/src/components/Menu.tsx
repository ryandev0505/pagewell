import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { IconCheck, IconChevronRight } from './Icons'

export interface MenuItem {
  label?: string
  onSelect?: () => void
  checked?: boolean
  disabled?: boolean
  danger?: boolean
  submenu?: MenuItem[]
  separator?: boolean
  header?: string
  /** colour dot shown before the label (highlight colours) */
  swatch?: string
  /** draw the swatch as an underline sample instead of a dot */
  swatchUnderline?: boolean
}

interface MenuState {
  /** above: the menu's foot is at y (a menu opened from a bar at the foot of the window) */
  menu: { x: number; y: number; items: MenuItem[]; minWidth?: number; above?: boolean } | null
  open(x: number, y: number, items: MenuItem[], minWidth?: number, above?: boolean): void
  close(): void
}

/** What had the focus as the menu opened. The arrow keys take it into the menu, and it goes back as the menu closes. */
let opener: Element | null = null
/** The menu closes and gives the focus back to the page itself: nobody has pressed on the page. */
let givingBack = false
/** The button it opened from, when it is one: it says that its menu is open. */
let button: HTMLElement | null = null

/** Whether the menu is one of a book's page, and no arrow key has gone into it. */
const fromPage = (): boolean => opener instanceof HTMLIFrameElement && document.activeElement === document.body

function openedFrom(el: HTMLElement): void {
  button = el.getAttribute('aria-haspopup') === 'menu' ? el : null
  button?.setAttribute('aria-expanded', 'true')
}

const useMenuStore = create<MenuState>((set) => ({
  menu: null,
  open: (x, y, items, minWidth, above) => {
    opener = document.activeElement
    // (the keys go to the frame of a book's page otherwise, and turn it behind the menu)
    if (opener instanceof HTMLIFrameElement) opener.blur()
    set({ menu: { x, y, items, minWidth, above } })
  },
  close: () => {
    // (at once: a dialog that the item chosen opens gives the focus back to what has it now)
    const focused = document.activeElement
    const inMenu = focused instanceof HTMLElement && !!focused.closest('.menu')
    // (the frame of a page gave it up as the menu opened)
    if (inMenu || (opener instanceof HTMLIFrameElement && focused === document.body)) {
      givingBack = true
      if (opener instanceof HTMLElement && opener !== document.body) opener.focus({ preventScroll: true })
      else if (inMenu) focused.blur()
      givingBack = false
    }
    opener = null
    button?.setAttribute('aria-expanded', 'false')
    button = null
    set({ menu: null })
  }
}))

/** Open a context menu at viewport coordinates. */
export function openMenu(x: number, y: number, items: MenuItem[]): void {
  useMenuStore.getState().open(x, y, items)
}

/** Open a pull-down menu below an element (e.g. a toolbar button). */
export function openMenuBelow(el: HTMLElement, items: MenuItem[], alignRight = false): void {
  const r = el.getBoundingClientRect()
  useMenuStore.getState().open(alignRight ? r.right : r.left, r.bottom + 4, items, alignRight ? -1 : undefined)
  openedFrom(el)
}

/** Open a pull-up menu above an element (a button in a bar at the foot of the window). */
export function openMenuAbove(el: HTMLElement, items: MenuItem[]): void {
  const r = el.getBoundingClientRect()
  useMenuStore.getState().open(r.left, r.top - 4, items, undefined, true)
  openedFrom(el)
}

export function closeMenu(): void {
  useMenuStore.getState().close()
}

/** Whether a menu is open: its keys (the arrows, Enter) are then the menu's. */
export function isMenuOpen(): boolean {
  return useMenuStore.getState().menu !== null
}

const MODIFIERS = ['Control', 'Alt', 'AltGraph', 'Shift', 'Meta']

/** How near a menu comes to the window's edges. */
const EDGE = 6

const choosable = (item: MenuItem | undefined): boolean => !!item && !item.separator && !item.header && !item.disabled

function MenuList({
  items,
  x,
  y,
  alignRight,
  above,
  parent,
  onDone
}: {
  items: MenuItem[]
  x: number
  y: number
  alignRight?: boolean
  above?: boolean
  /** a submenu's: the menu it opens from */
  parent?: {
    label?: string
    /** where the submenu ends when it has no room on the right */
    left: number
    /** whether the keys are the submenu's: it was opened with one, or the pointer went into it */
    entered: boolean
    onEnter(): void
    onBack(): void
  }
  onDone(): void
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const [active, setActive] = useState(-1)
  const [sub, setSub] = useState<{ index: number; x: number; y: number; left: number; entered: boolean } | null>(null)
  /** whether a key moved the highlight last: an item that then scrolls under the resting pointer isn't pointed at */
  const byKey = useRef(false)
  /** the keys are the innermost menu's that was entered */
  const hasKeys = (!parent || parent.entered) && !sub?.entered

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const w = el.offsetWidth
    const h = el.offsetHeight
    // no higher than max-height leaves room for: over the title bar Windows takes the pointer,
    // to move the window, and draws its buttons
    const lowest = window.innerHeight - EDGE - h
    const highest = window.innerHeight - EDGE - parseFloat(getComputedStyle(el).maxHeight)
    const top = above ? Math.max(y - h, highest) : Math.min(y, lowest)
    let left = alignRight ? x - w : x
    if (left + w > window.innerWidth - EDGE) {
      left = parent && parent.left - w >= EDGE ? parent.left - w : window.innerWidth - w - EDGE
    }
    if (left < EDGE) left = EDGE
    setPos({ left, top })
  }, [x, y, alignRight, above, parent?.left])

  // a submenu entered with a key begins at its first item
  useLayoutEffect(() => {
    if (!parent?.entered || active >= 0) return
    byKey.current = true
    setActive(items.findIndex(choosable))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parent?.entered])

  // the focus goes where a key moves the highlight, for a screen reader to say it, and that is
  // kept in view. Pointed at with the mouse, a menu leaves the focus where it is.
  useLayoutEffect(() => {
    const row = active >= 0 ? rowAt(active) : null
    if (!row || !hasKeys || !byKey.current) return
    row.tabIndex = -1
    row.focus({ preventScroll: true })
    row.scrollIntoView({ block: 'nearest' })
  }, [active, hasKeys])

  function rowAt(index: number): HTMLElement | null {
    return ref.current?.querySelector<HTMLElement>(`:scope > [data-index="${index}"]`) ?? null
  }

  const openSub = (index: number, entered: boolean): void => {
    const r = rowAt(index)?.getBoundingClientRect()
    if (r) setSub({ index, x: r.right + 2, y: r.top - 5, left: r.left - 2, entered })
  }

  const point = (index: number): void => {
    byKey.current = false
    setActive(index)
    parent?.onEnter()
    if (items[index].submenu && !items[index].disabled) openSub(index, false)
    else setSub(null)
  }

  const move = (way: 1 | -1): void => {
    const all = items.flatMap((item, i) => (choosable(item) ? [i] : []))
    const at = all.indexOf(active)
    byKey.current = true
    setSub(null)
    setActive(all.at(at < 0 ? (way > 0 ? 0 : -1) : (at + way) % all.length) ?? -1)
  }

  const activate = (index: number, key: boolean): void => {
    const item = items[index]
    if (!choosable(item)) return
    if (item.submenu) return openSub(index, key)
    onDone()
    item.onSelect?.()
  }

  useEffect(() => {
    if (!hasKeys) return
    const onKey = (e: KeyboardEvent): void => {
      // Ctrl, for Ctrl+C: what is selected is on the page, which must have the focus before the C
      if (e.key === 'Control' && !e.repeat && fromPage()) return onDone()
      // (with Ctrl or Alt it is a shortcut of the window's, which leaves no menu open over what it opens)
      if (e.ctrlKey || e.altKey || e.metaKey) {
        if (!MODIFIERS.includes(e.key)) onDone()
        return
      }
      switch (e.key) {
        case 'ArrowDown':
          move(1)
          break
        case 'ArrowUp':
          move(-1)
          break
        case 'ArrowRight':
          if (items[active]?.submenu) activate(active, true)
          break
        case 'ArrowLeft':
          parent?.onBack()
          break
        case 'Escape':
          if (parent) parent.onBack()
          else onDone()
          break
        case 'Enter':
          // (held down on a submenu, it doesn't go on to choose the first item in it)
          if (!e.repeat) activate(active, true)
          break
        case 'Tab':
          // the focus goes on from what opened the menu
          onDone()
          return
        default:
          return
      }
      e.preventDefault()
      e.stopPropagation()
    }
    // (before the page under the menu, whose keys these are too)
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  })

  const shownSub = sub && items[sub.index]?.submenu
  return (
    <>
      <div
        ref={ref}
        className="menu"
        role="menu"
        aria-label={parent?.label}
        style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
        onContextMenu={(e) => e.preventDefault()}
        onWheel={() => (byKey.current = false)}
      >
        {items.map((item, i) => {
          if (item.separator) return <div key={i} className="menu-sep" />
          if (item.header) return <div key={i} className="menu-header">{item.header}</div>
          return (
            <div
              key={i}
              data-index={i}
              role="menuitem"
              aria-disabled={item.disabled}
              aria-haspopup={item.submenu ? 'menu' : undefined}
              aria-expanded={item.submenu ? sub?.index === i : undefined}
              className={`menu-item${item.disabled ? ' disabled' : ''}${item.danger ? ' danger' : ''}${
                active === i || sub?.index === i ? ' active' : ''
              }`}
              onMouseEnter={() => !byKey.current && point(i)}
              onMouseMove={() => byKey.current && point(i)}
              onMouseLeave={() => !byKey.current && !item.submenu && setActive(-1)}
              onClick={() => activate(i, false)}
            >
              <span className="check">{item.checked ? <IconCheck /> : null}</span>
              {item.swatch && (
                <span
                  className={`menu-swatch${item.swatchUnderline ? ' underline' : ''}`}
                  style={{ '--swatch': item.swatch } as React.CSSProperties}
                />
              )}
              <span className="label">{item.label}</span>
              {item.submenu ? <IconChevronRight className="chev" /> : null}
            </div>
          )
        })}
      </div>
      {shownSub && (
        <MenuList
          key={sub.index}
          items={shownSub}
          x={sub.x}
          y={sub.y}
          parent={{
            label: items[sub.index].label,
            left: sub.left,
            entered: sub.entered,
            onEnter: () => !sub.entered && setSub({ ...sub, entered: true }),
            onBack: () => {
              byKey.current = true
              setActive(sub.index)
              setSub(null)
            }
          }}
          onDone={onDone}
        />
      )}
    </>
  )
}

/**
 * The click that puts a menu away does only that, as in Windows: it doesn't go on to open the
 * book under it, or to follow the link.
 */
function swallowClick(on: Window): void {
  const swallow = (click: MouseEvent): void => {
    click.stopPropagation()
    click.preventDefault()
  }
  on.addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(() => on.removeEventListener('click', swallow, true), 600)
}

export function MenuHost(): React.JSX.Element | null {
  const menu = useMenuStore((s) => s.menu)
  const close = useMenuStore((s) => s.close)

  useEffect(() => {
    if (!menu) return
    const onDown = (e: MouseEvent): void => {
      if ((e.target as HTMLElement).closest?.('.menu')) return
      close()
      if (e.button === 0) swallowClick(window)
    }
    const onBlur = (): void => {
      // (a press on a book's page, which is a frame: all that is seen of it here)
      const page = document.activeElement
      if (!givingBack && page instanceof HTMLIFrameElement && page.contentWindow) swallowClick(page.contentWindow)
      close()
    }
    document.addEventListener('mousedown', onDown, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener('resize', onBlur)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('resize', onBlur)
    }
  }, [menu, close])

  if (!menu) return null
  return (
    <MenuList
      key={`${menu.x},${menu.y}`}
      items={menu.items}
      x={menu.x}
      y={menu.y}
      alignRight={menu.minWidth === -1}
      above={menu.above}
      onDone={close}
    />
  )
}
