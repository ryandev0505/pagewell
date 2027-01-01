import { createElement, ReactNode, useCallback, useEffect, useState } from 'react'
import { bookSettings } from '@shared/reader-themes'
import { IconCopy, IconDictionary } from '../components/Icons'
import { isMenuOpen, openMenu } from '../components/Menu'
import { Popover } from '../components/Popover'
import { useAppStore, useT } from '../lib/app-store'
import { apostropheFont, copyBookText, shownNote } from './apostrophes'
import { NOTE_TAGS, NoteNode } from './engine/notes'
import { selectWholeWords } from './engine/text-ranges'
import type { SelectionInfo } from './engine/types'
import { wordsInNote } from './note-words'
import { copyText } from './reader-actions'
import { canLookUp, getEngine, isChineseStyled, openLookup, recordJump, usePageScript, useReader } from './reader-store'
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

/** How long a selection rests before its menu opens, in ms: as long as one on the page (epub.js). */
const RESTS = 250

/** The words selected in the note while it is open, once the selection rests; and a way to put their menu away. */
function useSelectedWords(open: boolean): [SelectionInfo | null, () => void] {
  const [words, setWords] = useState<SelectionInfo | null>(null)
  const forget = useCallback(() => setWords(null), [])
  useEffect(() => {
    if (!open) return
    let pressed = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const rest = (): void => {
      clearTimeout(timer)
      timer = setTimeout(() => !pressed && !isMenuOpen() && setWords(wordsInNote()), RESTS)
    }
    const changed = (): void => {
      forget()
      rest()
    }
    const down = (): void => void (pressed = true)
    const up = (): void => {
      pressed = false
      rest()
    }
    const heard = [
      ['selectionchange', changed],
      ['pointerdown', down],
      ['pointerup', up],
      ['pointercancel', up]
    ] as const
    for (const [type, hear] of heard) document.addEventListener(type, hear, true)
    return () => {
      for (const [type, hear] of heard) document.removeEventListener(type, hear, true)
      clearTimeout(timer)
      forget()
    }
  }, [open, forget])
  return [words, forget]
}

/** The menu over words selected in a note. (No highlights: they are kept on the book's pages.) */
function NoteWordsMenu({ words, onClose }: { words: SelectionInfo; onClose(): void }): React.JSX.Element {
  const t = useT()
  return (
    <Popover anchorRect={words.clientRect} onClose={onClose} placement="top" className="selection-menu note-words" offset={4} label={t('bookNote')}>
      {/* (pressed, a button leaves the words selected) */}
      <div className="sel-actions" onMouseDown={(e) => e.preventDefault()}>
        {canLookUp(words) && (
          <button onClick={() => openLookup(words, true)}>
            <IconDictionary />
            {t('lookUp')}
          </button>
        )}
        <button
          onClick={() => {
            void copyText(words.text, t)
            document.getSelection()?.removeAllRanges()
            onClose()
          }}
        >
          <IconCopy />
          {t('copy')}
        </button>
      </div>
    </Popover>
  )
}

const wholeWords = (note: HTMLElement | null): void => {
  if (note) selectWholeWords(note)
}

/**
 * A footnote or an endnote of the book, shown at the link that points at it, so reading
 * goes on from the same page. "Go to note" opens the note where the book has it. A word of it
 * looked up has its entry in the note's place, and the note waits behind it as it was.
 */
export function BookNotePopover(): React.JSX.Element | null {
  const t = useT()
  const note = useReader((s) => s.bookNote)
  const reader = useAppStore((s) => s.settings.reader)
  const script = usePageScript()
  const chineseStyled = useReader(isChineseStyled)
  const place = useCallback((el: HTMLElement) => placeSlip(el, note), [note])
  const covered = useReader((s) => !!s.lookup)
  const [words, forgetWords] = useSelectedWords(!!note && !covered)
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
    <>
      {/* opened from the keyboard, the slip takes the focus, on Go to note (Tab keeps to the slip,
          Esc gives the focus back to the page); opened with the mouse, the keys stay with the page */}
      <Popover
        anchorRect={note.rect}
        onClose={() => covered || close()}
        onEscape={() => covered || (words ? forgetWords() : close())}
        className="book-note"
        place={place}
        label={t('bookNote')}
        takeFocus={!!note.byKeyboard}
        style={covered ? { visibility: 'hidden' } : undefined}
      >
        <div
          ref={wholeWords}
          className="book-note-text"
          aria-label={t('bookNote')}
          data-apostrophes={changed || undefined}
          style={{ fontFamily }}
          onCopy={(e) => changed && copyBookText(e.nativeEvent, document)}
          onScroll={forgetWords}
          onContextMenu={(e) => {
            const found = wordsInNote()
            if (!found) return
            e.preventDefault()
            forgetWords()
            openMenu(e.clientX, e.clientY, [
              ...(canLookUp(found) ? [{ label: t('lookUp'), onSelect: () => openLookup(found, true) }] : []),
              { label: t('copy'), onSelect: () => void copyText(found.text, t) }
            ])
          }}
        >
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
      {words && !covered && <NoteWordsMenu words={words} onClose={forgetWords} />}
    </>
  )
}
