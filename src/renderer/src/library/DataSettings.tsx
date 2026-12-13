import { sortLocale } from '@shared/language'
import type { NotesFormat } from '@shared/data-safety'
import { showToast } from '../components/Dialogs'
import { IconExport } from '../components/Icons'
import { openMenuBelow } from '../components/Menu'
import { useAppStore, useT, type Translate } from '../lib/app-store'
import { allNotes } from '../lib/notes-export'
import { useLibrary } from './library-store'
import { SettingsCard } from './SettingsPage'

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

/** Every book's highlights and notes in one file, a section for each book. */
async function exportAllNotes(format: NotesFormat, t: Translate): Promise<void> {
  const lang = useAppStore.getState().settings.language
  const notes = await window.folio.getAllAnnotations()
  const books = useLibrary
    .getState()
    .books.filter((b) => notes[b.id]?.length)
    .sort((a, b) => a.title.localeCompare(b.title, sortLocale(lang)))
    .map((b) => ({ title: b.title, author: b.author, annotations: notes[b.id] }))
  if (!books.length) {
    showToast(t('exportNothingAll'))
    return
  }
  const now = new Date()
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const path = await window.folio.saveTextFile(t('allNotesFileName', { date: day }), allNotes(books, lang, format), format)
  if (path) showToast(t('exportedTo', { name: fileName(path) }), 3200)
}

/** Settings > Your data: every highlight and note at once. */
export function DataSettings(): React.JSX.Element {
  const t = useT()
  return (
    <>
      <h2 className="settings-group">{t('yourData')}</h2>
      <SettingsCard icon={<IconExport />} title={t('exportAllNotes')} description={t('exportAllNotesDesc')}>
        <button
          className="btn"
          aria-haspopup="menu"
          onClick={(e) =>
            openMenuBelow(
              e.currentTarget,
              [
                { label: t('exportMarkdownFile'), onSelect: () => void exportAllNotes('md', t) },
                { label: t('exportTextFile'), onSelect: () => void exportAllNotes('txt', t) }
              ],
              true
            )
          }
        >
          {t('exportAction')}
        </button>
      </SettingsCard>
    </>
  )
}
