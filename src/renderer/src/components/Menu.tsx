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

const useMenuStore = create<MenuState>((set) => ({
  menu: null,
  open: (x, y, items, minWidth, above) => set({ menu: { x, y, items, minWidth, above } }),
  close: () => set({ menu: null })
}))

/** Open a context menu at viewport coordinates. */
export function openMenu(x: number, y: number, items: MenuItem[]): void {
  useMenuStore.getState().open(x, y, items)
}

/** Open a pull-down menu below an element (e.g. a toolbar button). */
export function openMenuBelow(el: HTMLElement, items: MenuItem[], alignRight = false): void {
  const r = el.getBoundingClientRect()
  useMenuStore.getState().open(alignRight ? r.right : r.left, r.bottom + 4, items, alignRight ? -1 : undefined)
}

/** Open a pull-up menu above an element (a button in a bar at the foot of the window). */
export function openMenuAbove(el: HTMLElement, items: MenuItem[]): void {
  const r = el.getBoundingClientRect()
  useMenuStore.getState().open(r.left, r.top - 4, items, undefined, true)
}

export function closeMenu(): void {
  useMenuStore.getState().close()
}

/** Whether a menu is open: its keys (the arrows, Enter) are then the menu's. */
export function isMenuOpen(): boolean {
  return useMenuStore.getState().menu !== null
}

/** How near a menu comes to the window's edges. */
const EDGE = 6

function MenuList({
  items,
  x,
  y,
  alignRight,
  above,
  beside,
  onDone,
  depth
}: {
  items: MenuItem[]
  x: number
  y: number
  alignRight?: boolean
  above?: boolean
  /** a submenu's: where it ends when it has no room on the right */
  beside?: number
  onDone(): void
  depth: number
}): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const [active, setActive] = useState(-1)
  const [sub, setSub] = useState<{ index: number; x: number; y: number; left: number } | null>(null)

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
      left = beside !== undefined && beside - w >= EDGE ? beside - w : window.innerWidth - w - EDGE
    }
    if (left < EDGE) left = EDGE
    setPos({ left, top })
  }, [x, y, alignRight, above, beside, depth])

  const activate = (index: number): void => {
    const item = items[index]
    if (!item || item.disabled || item.separator || item.header) return
    if (item.submenu) {
      const row = ref.current?.querySelectorAll<HTMLElement>('[data-index]')[index]
      if (row) {
        const r = row.getBoundingClientRect()
        setSub({ index, x: r.right + 2, y: r.top - 5, left: r.left - 2 })
      }
      return
    }
    onDone()
    item.onSelect?.()
  }

  useEffect(() => {
    if (depth > 0) return
    const onKey = (e: KeyboardEvent): void => {
      const selectable = items
        .map((it, i) => (!it.separator && !it.header && !it.disabled ? i : -1))
        .filter((i) => i >= 0)
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const cur = selectable.indexOf(active)
        const next =
          e.key === 'ArrowDown'
            ? selectable[(cur + 1) % selectable.length]
            : selectable[(cur - 1 + selectable.length) % selectable.length]
        setActive(next ?? -1)
      } else if (e.key === 'Enter') {
        e.preventDefault()
        if (active >= 0) activate(active)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <>
      <div
        ref={ref}
        className="menu"
        role="menu"
        style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
        onContextMenu={(e) => e.preventDefault()}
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
              className={`menu-item${item.disabled ? ' disabled' : ''}${item.danger ? ' danger' : ''}${
                active === i || sub?.index === i ? ' active' : ''
              }`}
              onMouseEnter={(e) => {
                setActive(i)
                if (item.submenu && !item.disabled) {
                  const r = e.currentTarget.getBoundingClientRect()
                  setSub({ index: i, x: r.right + 2, y: r.top - 5, left: r.left - 2 })
                } else {
                  setSub(null)
                }
              }}
              onMouseLeave={() => !item.submenu && setActive(-1)}
              onClick={() => activate(i)}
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
      {sub && items[sub.index]?.submenu && (
        <MenuList
          items={items[sub.index].submenu!}
          x={sub.x}
          y={sub.y}
          beside={sub.left}
          onDone={onDone}
          depth={depth + 1}
        />
      )}
    </>
  )
}

export function MenuHost(): React.JSX.Element | null {
  const menu = useMenuStore((s) => s.menu)
  const close = useMenuStore((s) => s.close)

  useEffect(() => {
    if (!menu) return
    const onDown = (e: MouseEvent): void => {
      if ((e.target as HTMLElement).closest?.('.menu')) return
      close()
      // the click that puts a menu away does only that, as in Windows: it doesn't go on to
      // open the book under it
      if (e.button !== 0) return
      const swallow = (click: MouseEvent): void => {
        click.stopPropagation()
        click.preventDefault()
      }
      document.addEventListener('click', swallow, { capture: true, once: true })
      setTimeout(() => document.removeEventListener('click', swallow, true), 600)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    const onBlur = (): void => close()
    document.addEventListener('mousedown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onBlur)
    window.addEventListener('resize', onBlur)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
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
      depth={0}
    />
  )
}
