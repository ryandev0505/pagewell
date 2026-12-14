import { createElement, ReactNode, useCallback, useEffect } from 'react'
import { Popover } from '../components/Popover'
import { useAppStore, useT } from '../lib/app-store'
import { NOTE_TAGS, NoteNode } from './engine/notes'
import type { BookNote } from './engine/types'
import { Box, placeNoteSlip, SlipPlace } from './note-place'
import { getEngine, isEpub, recordJump, usePageScript, useReader } from './reader-store'
import { BOOK_FONT, fontCss, textStyle } from './themes'

function close(): void {
  useReader.setState({ bookNote: null })
}

/**
 * A note's pieces as elements of the app's own: text, and the few elements a note keeps.
 * Anything else (the engine gives none) is shown as the text in it.
 */
function pieces(nodes: NoteNode[]): ReactNode[] {
  return nodes.flatMap((node, i) => {
    if (typeof node === 'string') return [node]
    if (!NOTE_TAGS.has(node.tag)) return pieces(node.children)
    return [createElement(node.tag, { key: i }, ...(node.tag === 'br' ? [] : pieces(node.children)))]
  })
}

/** The window's room kept clear around a slip. */
const MARGIN = 8

const edges = (r: DOMRect): Box => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })

/**
 * Where a note's slip goes (note-place.ts): beside the line of its mark, on the page the
 * mark is on, clear of the facing page.
 */
function placeSlip(el: HTMLElement, note: BookNote | null): SlipPlace {
  const win = { left: MARGIN, top: MARGIN, right: window.innerWidth - MARGIN, bottom: window.innerHeight - MARGIN }
  if (!note) return { left: win.left, top: win.top }
  const stage = document.querySelector('.reader-viewport')?.getBoundingClientRect()
  const engine = getEngine()
  const across = isEpub(engine) ? engine.pagesAcross : 1
  let page = win
  if (stage && across >= 2) {
    const middle = stage.left + stage.width / 2
    page = note.rect.left + note.rect.width / 2 < middle ? { ...win, right: Math.min(win.right, middle) } : { ...win, left: Math.max(win.left, middle) }
  }
  return placeNoteSlip({
    mark: edges(note.rect),
    line: edges(note.line),
    flow: note.flow,
    page,
    window: win,
    size: { width: el.offsetWidth, height: el.offsetHeight }
  })
}

/**
 * A footnote or an endnote of the book, shown at the link that points at it, so reading
 * goes on from the same page. "Go to note" opens the note where the book has it.
 */
export function BookNotePopover(): React.JSX.Element | null {
  const t = useT()
  const note = useReader((s) => s.bookNote)
  const reader = useAppStore((s) => s.settings.reader)
  const script = usePageScript()
  const place = useCallback((el: HTMLElement) => placeSlip(el, note), [note])
  // the page changes size (the window resized or maximized, a pane opened beside it): its text
  // is set again and the mark moves, so the slip is put away rather than left where it was
  useEffect(() => {
    const stage = note && document.querySelector('.reader-viewport')
    if (!stage) return
    const opened = `${stage.clientWidth}×${stage.clientHeight}`
    const watch = new ResizeObserver(() => {
      if (`${stage.clientWidth}×${stage.clientHeight}` !== opened) close()
    })
    watch.observe(stage)
    return () => watch.disconnect()
  }, [note])
  if (!note) return null
  // the type the page is set in (a book in its publisher's fonts: the book face)
  const fontFamily = fontCss(textStyle(reader).fontFamily, script) || fontCss(BOOK_FONT, script)
  return (
    // opened from the keyboard, the slip takes the focus, on Go to note (Tab keeps to the slip,
    // Esc gives the focus back to the page); opened with the mouse, the keys stay with the page
    <Popover anchorRect={note.rect} onClose={close} className="book-note" place={place} label={t('bookNote')} takeFocus={!!note.byKeyboard}>
      <div className="book-note-text" aria-label={t('bookNote')} style={{ fontFamily }}>
        {pieces(note.content)}
      </div>
      <div className="book-note-actions">
        <button
          className="book-note-go"
          onClick={() => {
            close()
            recordJump()
            void getEngine()?.goTo(note.target)
          }}
        >
          {t('goToNote')}
        </button>
      </div>
    </Popover>
  )
}
