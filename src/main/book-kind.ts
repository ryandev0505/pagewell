// What a file is to the library: by its name, and for a zip by what is in it.
import { basename } from 'path'
import type { ImportRejectReason } from '../shared/data-safety'
import { bookExtension, formatOfFile, type BookFormat } from '../shared/types'
import { isBackup } from './backup'
import { isComic, isZippedFb2 } from './comic'

/** A book's format and the extension the library keeps its file under, or why it is none. */
export type BookKind = { format: BookFormat; extension: string } | { refused: ImportRejectReason }

/**
 * What a file is as a book. A zip has to hold what its name says (a comic, a picture; a
 * .fb2.zip, an FB2 book); other files are taken as they are named, and a damaged one says
 * so when it is opened. A zip that can't be read (no permission, a cloud copy that isn't
 * here) is an error.
 */
export async function bookKind(path: string): Promise<BookKind> {
  const name = basename(path)
  const format = formatOfFile(name)
  const extension = bookExtension(name)
  if (!format) return { refused: 'unsupported' }
  const zipped = format === 'comic' || extension === '.fb2.zip'
  if (!zipped) return { format, extension }
  if (await isBackup(path)) return { refused: 'backup' }
  const holds = format === 'comic' ? await isComic(path) : await isZippedFb2(path)
  return holds ? { format, extension } : { refused: 'unsupported' }
}
