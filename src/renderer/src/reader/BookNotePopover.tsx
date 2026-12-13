import { createElement, ReactNode } from 'react'
import { Popover } from '../components/Popover'
import { useAppStore, useT } from '../lib/app-store'
import { EpubEngine } from './engine/epub-engine'
import { NOTE_TAGS, NoteNode } from './engine/notes'
import { getEngine, recordJump, usePageScript, useReader } from './reader-store'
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

/**
 * A footnote or an endnote of the book, shown at the link that points at it, so reading
 * goes on from the same page. "Go to note" opens the note where the book has it.
 */
export function BookNotePopover(): React.JSX.Element | null {
  const t = useT()
  const note = useReader((s) => s.bookNote)
  const reader = useAppStore((s) => s.settings.reader)
  const script = usePageScript()
  if (!note) return null
  // the slip keeps to the page its mark is on, clear of the facing page
  const stage = document.querySelector('.reader-viewport')?.getBoundingClientRect()
  const engine = getEngine()
  const across = engine instanceof EpubEngine ? engine.pagesAcross : 1
  const middle = stage ? stage.left + stage.width / 2 : 0
  const onLeft = note.rect.left + note.rect.width / 2 < middle
  const within = !stage
    ? undefined
    : across < 2
      ? { left: stage.left, right: stage.right }
      : onLeft
        ? { left: stage.left, right: middle }
        : { left: middle, right: stage.right }
  // the type the page is set in (a book in its publisher's fonts: the book face)
  const fontFamily = fontCss(textStyle(reader).fontFamily, script) || fontCss(BOOK_FONT, script)
  return (
    <Popover anchorRect={note.rect} onClose={close} placement="bottom" className="book-note" offset={2} within={within} label={t('bookNote')}>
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
