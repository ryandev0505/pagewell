import type { ImportRejectReason } from '@shared/data-safety'
import type { ImportResult } from '@shared/types'
import type { I18nKey } from '../lib/i18n'

type Translate = (key: I18nKey, vars?: Record<string, string | number>) => string

const REASON_LABELS: Record<ImportRejectReason, I18nKey> = {
  unsupported: 'reasonUnsupported',
  unreadable: 'reasonUnreadable',
  diskFull: 'reasonDiskFull',
  noPermission: 'reasonNoPermission',
  noBooks: 'reasonNoBooks',
  backup: 'reasonBackup',
  comicArchive: 'reasonComicArchive',
  noPictures: 'reasonNoPictures',
  archive: 'reasonArchive',
  pictureFolder: 'reasonPictureFolder',
  comicBeside: 'reasonComicBeside',
  picturesTooLarge: 'reasonPicturesTooLarge',
  ticket: 'reasonTicket',
  empty: 'reasonEmpty',
  zipNoBooks: 'reasonZipNoBooks',
  zipOfArchives: 'reasonZipOfArchives',
  zipOfProgram: 'reasonZipOfProgram',
  zipMethod: 'reasonZipMethod',
  zipLocked: 'reasonZipLocked',
  zipTooLarge: 'reasonZipTooLarge'
}

/** Why a file wasn't added, in words. (A RAR called .cbz isn't told to become a CBZ, which it seems to be.) */
function reasonOf(path: string, reason: ImportRejectReason, t: Translate): string {
  const kind = path.slice(path.lastIndexOf('.') + 1).toUpperCase()
  return reason === 'comicArchive' && kind === 'CBZ' ? t('reasonArchiveAsCbz') : t(REASON_LABELS[reason], { kind })
}

/** How many failed files are named; the rest are counted. */
const NAMED = 3

/** Several imports as one, to be told together: a book or a file that was in two counts once. */
export function togetherImported(results: ImportResult[]): ImportResult {
  const books = (of: 'added' | 'duplicates'): ImportResult['added'] => [...new Map(results.flatMap((r) => r[of]).map((b) => [b.id, b])).values()]
  const limited = Math.max(0, ...results.map((r) => r.limited ?? 0))
  return {
    added: books('added'),
    duplicates: books('duplicates'),
    rejected: [...new Set(results.flatMap((r) => r.rejected))],
    reasons: Object.assign({}, ...results.map((r) => r.reasons)),
    ...(limited ? { limited } : {})
  }
}

/** 10,000 rather than 10000, in every language, so counts in one message match. */
function count(n: number): string {
  return n.toLocaleString('en-US')
}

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
    parts.push(added === 1 ? t('importAddedOne') : t('importAddedMany', { n: count(added) }))
  }
  if (duplicates === 1 && !added && !rejected) parts.push(t('alreadyInLibrary', { title: result.duplicates[0].title }))
  else if (duplicates) parts.push(duplicates === 1 ? t('importDuplicatesOne') : t('importDuplicatesMany', { n: count(duplicates) }))
  // (they are in the library, and can't be opened: said now, not when one is)
  const locked = result.added.filter((b) => b.locked)
  if (locked.length) parts.push(locked.length === 1 ? t('importLockedOne', { title: locked[0].title }) : t('importLockedMany', { n: count(locked.length) }))
  if (rejected) {
    const items = result.rejected.slice(0, NAMED).map((path) =>
      t('importFailedItem', {
        name: path.split(/[\\/]/).filter(Boolean).pop() ?? path,
        reason: reasonOf(path, result.reasons?.[path] ?? 'unsupported', t)
      })
    )
    if (rejected > NAMED) items.push(t('importAndMore', { n: count(rejected - NAMED) }))
    const list = items.join(t('importListSeparator'))
    parts.push(rejected === 1 ? t('importFailedOne', { list }) : t('importFailedMany', { n: count(rejected), list }))
  }
  if (result.limited) parts.push(t('importCapped', { n: count(result.limited) }))
  return parts.length ? parts.join(t('importPartsSeparator')) : null
}
