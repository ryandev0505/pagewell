// What a file is to the library: by its name, and for a zip by what is in it.
import { open, stat } from 'fs/promises'
import { basename } from 'path'
import type { ImportRejectReason } from '../shared/data-safety'
import { bookExtension, formatOfFile, isOtherComic, type BookFormat } from '../shared/types'
import { isBackup } from './backup'
import { isComic, isFolderedManifest, isZippedFb2, opensAsZip, openZip, zipHolds } from './comic'
import { hasBooksOfProgram, isUnpackedEpub } from './zipped-books'
import { ENCRYPTED, ZipError } from './zip'

/** A book's format and the extension the library keeps its file under, or why it is none. */
export type BookKind = { format: BookFormat; extension: string } | { refused: ImportRejectReason }

/** How a RAR and a 7-Zip archive start. */
const OTHER_ARCHIVES = [Buffer.from('Rar!'), Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])]
/** How a zip starts: its first file, or the end of an empty one. */
const ZIPS = [Buffer.from('PK\x03\x04', 'latin1'), Buffer.from('PK\x05\x06', 'latin1')]

/** Whether a file starts as one of these. */
async function startsAs(path: string, starts: Buffer[]): Promise<boolean> {
  const handle = await open(path, 'r')
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(6), 0, 6, 0)
    return starts.some((start) => buffer.subarray(0, bytesRead).indexOf(start) === 0)
  } finally {
    await handle.close()
  }
}

const isOtherArchive = (path: string): Promise<boolean> => startsAs(path, OTHER_ARCHIVES)

/**
 * Why a CBZ is no comic. Pagewell reads the format, so it is what is in this one: another
 * archive under that name (many are), nothing that can be opened, or no pictures.
 */
async function cbzRefusal(path: string): Promise<ImportRejectReason> {
  if (await isOtherArchive(path)) return 'comicArchive'
  return (await opensAsZip(path)) ? 'noPictures' : 'unreadable'
}

const isZippedEpub = (path: string): Promise<boolean> => zipHolds(openZip(path), (zip) => isUnpackedEpub(zip.entries))

/** Why a zip that is no comic, and no FB2 book, can't be added. */
async function zipRefusal(path: string): Promise<ImportRejectReason> {
  try {
    const zip = await openZip(path)
    await zip.close()
    // (a backup zipped again with its folder)
    if (zip.entries.some(isFolderedManifest)) return 'unsupported'
    if (zip.entries.some((e) => e.flags & ENCRYPTED)) return 'zipLocked'
    if (zip.entries.some((e) => e.method !== 0 && e.method !== 8)) return 'zipMethod'
    if (zip.entries.some((e) => /\.(zip|rar|7z|cbr|cb7)$/i.test(e.name))) return 'zipOfArchives'
    return hasBooksOfProgram(zip.entries) ? 'zipOfProgram' : 'zipNoBooks'
  } catch (err) {
    if (err instanceof ZipError) return 'unreadable'
    throw err
  }
}

/**
 * What a file is as a book. A zip with one FB2 in it is that book, whatever the zip is
 * called, and is kept as a .fb2.zip; one with the files of an EPUB is that EPUB, which someone
 * unpacked and zipped again; one with pictures is a comic; any other is no book
 * (it may hold some: zipped-books.ts).
 * Other files are taken as they are named, and a damaged one says so when it is opened. A
 * zip that can't be read (no permission, a cloud copy that isn't here) is an error.
 */
export async function bookKind(path: string): Promise<BookKind> {
  const name = basename(path)
  const format = formatOfFile(name)
  const extension = bookExtension(name)
  if (!format) {
    if (!isOtherComic(name)) return { refused: 'unsupported' }
    // a CBR (or CB7...) that is a zip, as many are: the comic it is; a real RAR must be converted
    if (!(await startsAs(path, ZIPS))) return { refused: (await stat(path)).size ? 'comicArchive' : 'unreadable' }
    return (await isComic(path)) ? { format: 'comic', extension: '.cbz' } : { refused: await cbzRefusal(path) }
  }
  const zipped = format === 'comic' || extension === '.fb2.zip'
  if (!zipped) return { format, extension }
  if (await isBackup(path)) return { refused: 'backup' }
  if (extension === '.zip' && (await isZippedEpub(path))) return { format: 'epub', extension: '.epub' }
  if (await isZippedFb2(path)) return { format: 'fb2', extension: '.fb2.zip' }
  if (format === 'comic' && (await isComic(path))) return { format, extension }
  return { refused: extension === '.cbz' ? await cbzRefusal(path) : await zipRefusal(path) }
}
