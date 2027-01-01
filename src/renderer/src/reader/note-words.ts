import { bookApostrophes } from './apostrophes'
import { stripSoftHyphens } from './engine/hyphenation'
import { aroundRange, selectedText } from './engine/text-ranges'
import type { SelectionInfo } from './engine/types'
import { useReader } from './reader-store'

/**
 * The words selected in the slip of a note of the book's (BookNotePopover.tsx), to copy them or
 * look them up: as a selection on the page is told of, but with no place in the book. Their entry
 * goes where the note is, beside the line of its mark. Null while another slip is open over it.
 */
export function wordsInNote(): SelectionInfo | null {
  const { bookNote, lookup } = useReader.getState()
  const note = document.querySelector<HTMLElement>('.book-note-text')
  const selection = document.getSelection()
  if (!bookNote || lookup || !note || !selection?.rangeCount || selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  if (!note.contains(range.commonAncestorContainer)) return null
  // (the page shows an apostrophe in a letter of its own; the book's text has ’)
  const bookText = (shown: string): string => stripSoftHyphens(note.dataset.apostrophes ? bookApostrophes(shown) : shown)
  const text = bookText(selectedText(selection)).trim()
  if (!text) return null
  const { before, after } = aroundRange(range, () => true)
  const { rect, line, flow } = bookNote
  return { text, clientRect: range.getBoundingClientRect(), around: { before: bookText(before), after: bookText(after), rect, line, flow } }
}
