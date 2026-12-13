import type { ImportRejectReason } from '@shared/data-safety'
import type { ImportResult } from '@shared/types'
import type { I18nKey } from '../lib/i18n'

type Translate = (key: I18nKey, vars?: Record<string, string | number>) => string

const REASON_LABELS: Record<ImportRejectReason, I18nKey> = {
  unsupported: 'reasonUnsupported',
  unreadable: 'reasonUnreadable',
  diskFull: 'reasonDiskFull',
  noPermission: 'reasonNoPermission',
  noBooks: 'reasonNoBooks'
}

/** How many failed files are named; the rest are counted. */
const NAMED = 3

/**
 * What an import says when it is done: "已加入 287 本書；3 本已在書櫃；2 個檔案無法加入：
 * a.docx（不支援的格式）、b.epub（磁碟已滿）". Null when there is nothing to say (one book
 * added: it shows up in the library).
 */
export function importSummary(result: ImportResult, t: Translate): string | null {
  const added = result.added.length
  const duplicates = result.duplicates.length
  const rejected = result.rejected.length
  const parts: string[] = []
  if (added > 1 || (added === 1 && (duplicates || rejected))) {
    parts.push(added === 1 ? t('importAddedOne') : t('importAddedMany', { n: added }))
  }
  if (duplicates === 1 && !added && !rejected) parts.push(t('alreadyInLibrary', { title: result.duplicates[0].title }))
  else if (duplicates) parts.push(duplicates === 1 ? t('importDuplicatesOne') : t('importDuplicatesMany', { n: duplicates }))
  if (rejected) {
    const items = result.rejected.slice(0, NAMED).map((path) =>
      t('importFailedItem', {
        name: path.split(/[\\/]/).filter(Boolean).pop() ?? path,
        reason: t(REASON_LABELS[result.reasons?.[path] ?? 'unsupported'])
      })
    )
    if (rejected > NAMED) items.push(t('importAndMore', { n: rejected - NAMED }))
    const list = items.join(t('importListSeparator'))
    parts.push(rejected === 1 ? t('importFailedOne', { list }) : t('importFailedMany', { n: rejected, list }))
  }
  return parts.length ? parts.join(t('importPartsSeparator')) : null
}
