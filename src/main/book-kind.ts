// What a file is to the library: by its name, and for a zip by what is in it.
import { open } from 'fs/promises'
import { basename } from 'path'
import type { ImportRejectReason } from '../shared/data-safety'
import { bookExtension, formatOfFile, isOtherComic, type BookFormat } from '../shared/types'
import { isBackup } from './backup'
import { isComic, isZippedFb2, opensAsZip } from './comic'

/** A book's format and the extension the library keeps its file under, or why it is none. */
export type BookKind = { format: BookFormat; extension: string } | { refused: ImportRejectReason }

/** How a RAR and a 7-Zip archive start. */
const OTHER_ARCHIVES = [Buffer.from('Rar!'), Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])]

async function isOtherArchive(path: string): Promise<boolean> {
  const handle = await open(path, 'r')
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(6), 0, 6, 0)
    return OTHER_ARCHIVES.some((start) => buffer.subarray(0, bytesRead).indexOf(start) === 0)
  } finally {
    await handle.close()
  }
}

/**
 * Why a CBZ is no comic. Pagewell reads the format, so it is what is in this one: another
 * archive under that name (many are), nothing that can be opened, or no pictures.
 */
async function cbzRefusal(path: string): Promise<ImportRejectReason> {
  if (await isOtherArchive(path)) return 'comicArchive'
  return (await opensAsZip(path)) ? 'noPictures' : 'unreadable'
}

/**
 * What a file is as a book. A zip with one FB2 in it is that book, whatever the zip is
 * called, and is kept as a .fb2.zip; one with pictures is a comic; any other is no book.
 * Other files are taken as they are named, and a damaged one says so when it is opened. A
 * zip that can't be read (no permission, a cloud copy that isn't here) is an error.
 */
export async function bookKind(path: string): Promise<BookKind> {
  const name = basename(path)
  const format = formatOfFile(name)
  const extension = bookExtension(name)
  if (!format) return { refused: isOtherComic(name) ? 'comicArchive' : 'unsupported' }
  const zipped = format === 'comic' || extension === '.fb2.zip'
  if (!zipped) return { format, extension }
  if (await isBackup(path)) return { refused: 'backup' }
  if (await isZippedFb2(path)) return { format: 'fb2', extension: '.fb2.zip' }
  if (format === 'comic' && (await isComic(path))) return { format, extension }
  return { refused: extension === '.cbz' ? await cbzRefusal(path) : 'unsupported' }
}
