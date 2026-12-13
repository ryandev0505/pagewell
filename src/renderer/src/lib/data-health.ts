import { useEffect } from 'react'
import { create } from 'zustand'
import { languageLocale } from '@shared/language'
import type { LibraryHealth, SaveFailure } from '@shared/data-safety'
import type { Language } from '@shared/types'
import type { I18nKey } from './i18n'
import type { Translate } from './app-store'

const useHealthStore = create<{ health: LibraryHealth }>(() => ({ health: {} }))
let subscribed = false

/** What went wrong with the library's files, kept up to date by the main process. */
export function useLibraryHealth(): LibraryHealth {
  useEffect(() => {
    if (subscribed) return
    subscribed = true
    void window.folio.getLibraryHealth().then((health) => useHealthStore.setState({ health }))
    window.folio.onLibraryHealth((health) => useHealthStore.setState({ health }))
  }, [])
  return useHealthStore((s) => s.health)
}

/** A moment, as a reader would say it: 2026年12月13日 下午3:05, Dec 13, 2026, 3:05 PM. */
export function formatDateTime(ts: number, lang: Language): string {
  return new Date(ts).toLocaleString(languageLocale(lang), { dateStyle: 'medium', timeStyle: 'short' })
}

/** "1 book", "3 books". */
export function booksText(n: number, t: Translate): string {
  return n === 1 ? t('nBooksOne') : t('nBooksMany', { n })
}

/** A size in bytes the way File Explorer shows it. */
export function formatBytes(bytes: number): string {
  const units = ['bytes', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return unit === 0 ? `${bytes} bytes` : `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

export const SAVE_FAILURE_LABELS: Record<SaveFailure, I18nKey> = {
  diskFull: 'saveFailedDiskFull',
  noPermission: 'saveFailedNoPermission',
  other: 'saveFailedOther'
}

/** Why a file the reader chose couldn't be written, short enough to follow "couldn't export:". */
export const FILE_FAILURE_REASONS: Record<SaveFailure, I18nKey> = {
  diskFull: 'reasonDiskFull',
  noPermission: 'reasonNoPermission',
  other: 'backupErrorOther'
}
