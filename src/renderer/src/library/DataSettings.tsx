import { useEffect, useRef, useState } from 'react'
import { sortLocale } from '@shared/language'
import type { BackupError, LibraryInfo, NotesFormat, SaveFailure } from '@shared/data-safety'
import { useDialogFocus } from '../components/dialog-focus'
import { confirmDialog, showToast } from '../components/Dialogs'
import { IconBackup, IconExport, IconFolderOpen, IconRestore } from '../components/Icons'
import { openMenuBelow } from '../components/Menu'
import { ToggleSwitch } from '../components/ToggleSwitch'
import { useAppStore, useT, type Translate } from '../lib/app-store'
import { booksText, FILE_FAILURE_REASONS, formatBytes, formatDateTime } from '../lib/data-health'
import type { I18nKey } from '../lib/i18n'
import { allNotes } from '../lib/notes-export'
import { useLibrary } from './library-store'
import { SettingsCard } from './SettingsPage'

const BACKUP_ERRORS: Record<BackupError, I18nKey> = {
  notBackup: 'backupErrorNotBackup',
  damaged: 'backupErrorDamaged',
  busy: 'backupErrorBusy',
  diskFull: 'reasonDiskFull',
  noPermission: 'reasonNoPermission',
  other: 'backupErrorOther',
  stuck: 'restoreStuckTitle'
}

function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path
}

/** Every book's highlights and notes in one file, a section for each book. */
async function exportAllNotes(format: NotesFormat, t: Translate): Promise<void> {
  const lang = useAppStore.getState().settings.language
  let failure: SaveFailure = 'other'
  try {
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
    const saved = await window.folio.saveTextFile(t('allNotesFileName', { date: day }), allNotes(books, lang, format), format)
    if (!saved) return
    if (saved.path) {
      showToast(t('exportedTo', { name: fileName(saved.path) }), 3200)
      return
    }
    failure = saved.error ?? 'other'
  } catch {
    // the main process failed: said like a file that couldn't be written
  }
  showToast(t('exportFailed', { reason: t(FILE_FAILURE_REASONS[failure]) }), 6000)
}

/** Nothing in the library can be changed or opened while it is being replaced. */
function Restoring(): React.JSX.Element {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  useDialogFocus(ref)
  return (
    <div className="dialog-backdrop restoring">
      <div ref={ref} className="dialog" role="alertdialog" aria-modal="true" aria-busy="true" aria-label={t('restoring')}>
        <div className="dialog-body restoring">
          <div className="spinner" />
          <h3>{t('restoring')}</h3>
        </div>
      </div>
    </div>
  )
}

/**
 * Settings > Your data: where the library is (and that a Store uninstall deletes it), a
 * backup to a folder the reader picks, restoring one, and every highlight and note at once.
 */
export function DataSettings(): React.JSX.Element {
  const t = useT()
  const lang = useAppStore((s) => s.settings.language)
  const [info, setInfo] = useState<LibraryInfo | null>(null)
  const [includeBooks, setIncludeBooks] = useState(true)
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null)
  const bookCount = useLibrary((s) => s.books.length)

  useEffect(() => {
    void window.folio.getLibraryInfo().then(setInfo)
  }, [bookCount])

  const backup = async (): Promise<void> => {
    setBusy('backup')
    try {
      const result = await window.folio.backupLibrary(includeBooks)
      if (!result) return
      if (result.error || !result.path) showToast(t('backupFailed', { reason: t(BACKUP_ERRORS[result.error ?? 'other']) }), 6000)
      else {
        // notes that couldn't be read this session are left out, and the reader is told
        const n = result.notesLeftOut ?? 0
        const leftOut = n ? t(n === 1 ? 'backupNotesLeftOutOne' : 'backupNotesLeftOutMany', { n }) : ''
        showToast(t('backupDone', { name: fileName(result.path) }) + leftOut, n ? 8000 : 4000)
      }
    } finally {
      setBusy(null)
    }
  }

  const restore = async (): Promise<void> => {
    const picked = await window.folio.chooseBackup()
    if (!picked) return
    if ('error' in picked) {
      showToast(t('restoreFailed', { reason: t(BACKUP_ERRORS[picked.error ?? 'other']) }), 6000)
      return
    }
    // a library in a sync folder: Pagewell open on another PC could save the old library back
    const synced = (await window.folio.getSyncInfo()).enabled
    const body = t('restoreConfirmBody', { books: booksText(picked.books, t), files: t(picked.includesBooks ? 'restoreWithFiles' : 'restoreWithoutFiles') })
    const ok = await confirmDialog({
      title: t('restoreConfirmTitle', { date: formatDateTime(picked.createdAt, lang) }),
      body: synced ? `${body}\n\n${t('restoreSyncedWarning')}` : body,
      okLabel: t('restoreOk')
    })
    if (!ok) return
    setBusy('restore')
    const result = await window.folio.restoreBackup(picked.token)
    // done: the window starts again on the restored library
    if (result.error) {
      setBusy(null)
      // a restore that could neither finish nor go back has its own lasting banner
      if (result.error !== 'stuck') showToast(t('restoreFailed', { reason: t(BACKUP_ERRORS[result.error]) }), 6000)
    }
  }

  return (
    <>
      {busy === 'restore' && <Restoring />}
      <h2 className="settings-group">{t('yourData')}</h2>
      <SettingsCard
        icon={<IconFolderOpen />}
        title={t('libraryLocation')}
        description={info ? `${info.path}\n${t(info.removedWithApp ? 'libraryLocationStore' : 'libraryLocationKept')}` : ''}
      >
        <button className="btn" onClick={() => void window.folio.openLibraryFolder()}>
          {t('openFolder')}
        </button>
      </SettingsCard>
      <SettingsCard icon={<IconBackup />} title={t('backupLibrary')} description={t('backupLibraryDesc')}>
        <button className="btn" disabled={!!busy} onClick={() => void backup()}>
          {busy === 'backup' ? t('backingUp') : t('backupAction')}
        </button>
      </SettingsCard>
      <SettingsCard icon={null} title={t('includeBookFiles')} description={t('includeBookFilesDesc', { size: formatBytes(info?.booksBytes ?? 0) })}>
        <ToggleSwitch on={includeBooks} label={t('includeBookFiles')} onChange={setIncludeBooks} />
      </SettingsCard>
      <SettingsCard icon={<IconRestore />} title={t('restoreLibrary')} description={t('restoreLibraryDesc')}>
        <button className="btn" disabled={!!busy} onClick={() => void restore()}>
          {t('restoreAction')}
        </button>
      </SettingsCard>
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
