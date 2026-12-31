import { useState } from 'react'
import type { BookRecord } from '@shared/types'
import { isMenuOpen, openMenuBelow } from '../components/Menu'
import type { Translate } from '../lib/app-store'
import { bookMenuItems, openBook, removeBooksWithConfirm, targetBooks } from './actions'
import { gridNeighbour, rangeFrom } from './grid-nav'
import { useLibrary } from './library-store'

/**
 * Books as the library shows them: tiles in a grid, rows in a list, covers along a shelf.
 * Each set is one stop for Tab, as Windows lists are; the arrow keys move between its books.
 */
export type BookLayout = 'grid' | 'list' | 'shelf'

/** The most books Enter opens at once (each opens a window). */
const OPEN_AT_ONCE = 5

/**
 * Which book of a set takes Tab: the one last focused while it is still shown, else the
 * first selected one, else the first.
 */
export function useBookTabStop(ids: string[]): { tabStop: string | undefined; focused(id: string): void } {
  const selection = useLibrary((s) => s.selection)
  const [current, setCurrent] = useState<string | null>(null)
  const tabStop = current && ids.includes(current) ? current : (ids.find((id) => selection.includes(id)) ?? ids[0])
  return { tabStop, focused: setCurrent }
}

/** The books of the set an element belongs to, in the order they are shown. */
function siblings(el: HTMLElement): HTMLElement[] {
  return [...(el.parentElement?.children ?? [])].filter((child): child is HTMLElement => child instanceof HTMLElement && !!child.dataset.bookId)
}

/**
 * A click on a book opens it; Ctrl+click adds it to the selection or takes it out, and
 * Shift+click selects the books from the anchor (the book last chosen with Ctrl+click or
 * Space) to it, as in File Explorer set to open items with one click. Shift+clicks one after
 * another stretch the range from the same anchor.
 */
export function clickBook(e: React.MouseEvent, book: BookRecord, shown: BookRecord[]): void {
  const { selection, anchor, toggleSelection, setSelection, setAnchor } = useLibrary.getState()
  if (e.ctrlKey || e.metaKey) {
    toggleSelection(book.id)
    setAnchor(book.id)
    return
  }
  if (e.shiftKey) {
    setSelection(rangeFrom(shown.map((b) => b.id), anchor, book.id))
    if (!anchor || !shown.some((b) => b.id === anchor)) setAnchor(book.id)
    return
  }
  if (selection.length) setSelection([])
  setAnchor(null)
  openBook(book.id)
}

/**
 * The keys on a focused book: the arrows (and Home, End) move between the books of its set,
 * Enter opens it (or the books selected with it), Space selects it, Ctrl+Space adds it to the
 * selection or takes it out, Delete removes, and the Menu key or Shift+F10 opens its menu.
 */
export function bookKeyDown(e: React.KeyboardEvent<HTMLElement>, book: BookRecord, layout: BookLayout, t: Translate): void {
  // keys pressed on the book's own buttons are theirs, and an open menu's are the menu's
  if (e.target !== e.currentTarget || e.altKey || isMenuOpen()) return
  const el = e.currentTarget
  const ctrl = e.ctrlKey || e.metaKey
  const move = (to: number): void => {
    const all = siblings(el)
    all[Math.max(0, Math.min(all.length - 1, to))]?.focus()
  }
  const index = (): number => siblings(el).indexOf(el)
  const across = layout !== 'list'
  // a shelf of Home shows no selection, so its keys act on the book they are pressed on
  const targets = layout === 'shelf' ? [book] : targetBooks(book)
  switch (e.key) {
    case 'ArrowRight':
    case 'ArrowLeft':
      if (!across) return
      move(index() + (e.key === 'ArrowRight' ? 1 : -1))
      break
    case 'ArrowDown':
    case 'ArrowUp': {
      const down = e.key === 'ArrowDown'
      if (layout === 'shelf') return
      if (layout === 'list') {
        move(index() + (down ? 1 : -1))
        break
      }
      const next = gridNeighbour(
        siblings(el).map((x) => x.getBoundingClientRect()),
        index(),
        down
      )
      if (next >= 0) move(next)
      // (over the first row of what a search found is the box it was typed in)
      else if (!down && el.closest('.search-view')) document.getElementById('library-search')?.focus()
      break
    }
    case 'Home':
      move(0)
      break
    case 'End':
      move(Infinity)
      break
    case 'Enter':
      // (held down since it was pressed in the search box or a menu, it opens nothing here)
      if (e.repeat) break
      for (const b of targets.slice(0, OPEN_AT_ONCE)) openBook(b.id)
      break
    case ' ':
      if (layout === 'shelf') openBook(book.id)
      else if (ctrl) useLibrary.getState().toggleSelection(book.id)
      else useLibrary.getState().setSelection([book.id])
      if (layout !== 'shelf') useLibrary.getState().setAnchor(book.id)
      break
    case 'Delete':
      void removeBooksWithConfirm(targets, t)
      break
    case 'ContextMenu':
      openMenuBelow(el, bookMenuItems(targets, t))
      break
    case 'F10':
      if (!e.shiftKey) return
      openMenuBelow(el, bookMenuItems(targets, t))
      break
    default:
      return
  }
  e.preventDefault()
  e.stopPropagation()
}
