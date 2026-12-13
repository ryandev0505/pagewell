import type { NotesFormat } from '@shared/data-safety'
import { showToast } from '../components/Dialogs'
import type { MenuItem } from '../components/Menu'
import { useAppStore, type Translate } from '../lib/app-store'
import { bookNotes } from '../lib/notes-export'
import { useReader } from './reader-store'

/** Saves this book's highlights and notes to a file the reader names, or copies them. */
async function exportBookNotes(format: NotesFormat, to: 'file' | 'clipboard', t: Translate): Promise<void> {
  const { book, shownTitle, data } = useReader.getState()
  if (!book) return
  if (!data.annotations.length) {
    showToast(t('exportNothing'))
    return
  }
  // the title as shown (in Traditional when the book is shown so), like its quotes
  const title = shownTitle || book.title
  const text = bookNotes({ title, author: book.author, annotations: data.annotations }, useAppStore.getState().settings.language, format)
  if (to === 'clipboard') {
    await window.folio.copyText(text)
    const n = data.annotations.length
    showToast(n === 1 ? t('copiedNotesOne') : t('copiedNotesMany', { n }))
    return
  }
  const path = await window.folio.saveTextFile(t('notesFileName', { title }), text, format)
  if (path) showToast(t('exportedTo', { name: path.split(/[\\/]/).pop() ?? path }), 3200)
}

/** "Export highlights and notes": to a Markdown or plain text file, or to the clipboard. */
export function exportMenuItems(t: Translate, withHeader = false): MenuItem[] {
  return [
    ...(withHeader ? [{ header: t('exportNotes') }] : []),
    { label: t('exportMarkdownFile'), onSelect: () => void exportBookNotes('md', 'file', t) },
    { label: t('exportTextFile'), onSelect: () => void exportBookNotes('txt', 'file', t) },
    { separator: true },
    { label: t('copyAsMarkdown'), onSelect: () => void exportBookNotes('md', 'clipboard', t) },
    { label: t('copyAsText'), onSelect: () => void exportBookNotes('txt', 'clipboard', t) }
  ]
}
