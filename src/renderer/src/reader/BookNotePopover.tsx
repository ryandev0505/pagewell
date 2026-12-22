import { createElement, ReactNode, useCallback } from 'react'
import { bookSettings } from '@shared/reader-themes'
import { Popover } from '../components/Popover'
import { useAppStore, useT } from '../lib/app-store'
import { apostropheFont, copyBookText, shownNote } from './apostrophes'
import { NOTE_TAGS, NoteNode } from './engine/notes'
import { getEngine, isChineseStyled, recordJump, usePageScript, useReader } from './reader-store'
import { placeSlip, usePutAway } from './slip'
import { BOOK_FONT, fontChoice, fontCss, textStyle } from './themes'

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
  const chineseStyled = useReader(isChineseStyled)
  const place = useCallback((el: HTMLElement) => placeSlip(el, note), [note])
  usePutAway(!!note, close)
  if (!note) return null
  // the type the page is set in (a book in its publisher's fonts: the book face)
  const key = textStyle(bookSettings(reader, chineseStyled)).fontFamily
  const fonts = fontCss(key, script) || fontCss(BOOK_FONT, script)
  // an English apostrophe that a Chinese font would draw as a quotation mark
  const wide = chineseStyled && !!fontChoice(key).wideApostrophe
  const content = wide ? shownNote(note.content) : note.content
  const changed = content !== note.content
  const fontFamily = changed ? apostropheFont(fonts) : fonts
  return (
    // opened from the keyboard, the slip takes the focus, on Go to note (Tab keeps to the slip,
    // Esc gives the focus back to the page); opened with the mouse, the keys stay with the page
    <Popover anchorRect={note.rect} onClose={close} className="book-note" place={place} label={t('bookNote')} takeFocus={!!note.byKeyboard}>
      <div className="book-note-text" aria-label={t('bookNote')} style={{ fontFamily }} onCopy={(e) => changed && copyBookText(e.nativeEvent, document)}>
        {pieces(content)}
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
