// Whether a book that is being added is locked by DRM: it can stand in the library, but not be read.
import { open } from 'fs/promises'
import { ENCRYPTION_XML, isLockedEpub, LOCK_FILES } from '../shared/drm'
import type { BookFormat } from '../shared/types'
import { openZip, zipHolds } from './comic'

/** How much of an EPUB's end is looked at for the names of its files: those of some 2,500. */
const NAMES_BYTES = 256 * 1024
/**
 * The largest encryption.xml that is read. It has an entry of some 450 bytes for each file that is
 * encrypted: 9,000 of them, about as many files as a zip may have here (COMIC_LIMITS). A larger one
 * is no book's. It isn't looked into, and its book isn't said to be locked; opening it tells.
 */
export const MAX_ENCRYPTION_XML = 4 * 1024 * 1024

async function readAt(path: string, bytes: number, at: number | 'end'): Promise<Buffer> {
  const handle = await open(path, 'r')
  try {
    const from = at === 'end' ? Math.max(0, (await handle.stat()).size - bytes) : at
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(bytes), 0, bytes, from)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

/** A Kindle book says so at the start of its first record (mobi.ts), and one in KFX in its first bytes. */
async function isLockedKindle(path: string): Promise<boolean> {
  const head = await readAt(path, 82, 0)
  if (head[0] === 0xea && head.toString('latin1', 1, 7) === 'DRMION') return true
  if (head.length < 82 || head.toString('latin1', 60, 68) !== 'BOOKMOBI') return false
  const record = await readAt(path, 14, head.readUInt32BE(78))
  return record.length === 14 && record.readUInt16BE(12) !== 0
}

/**
 * An EPUB has files that say so. Few have any of them, and the names of a zip's files are at its
 * end: of most books that is all that is read, and a folder of hundreds is added as fast.
 */
async function isLockedZip(path: string): Promise<boolean> {
  const names = await readAt(path, NAMES_BYTES, 'end')
  if (![ENCRYPTION_XML, ...LOCK_FILES].some((name) => names.includes(name))) return false
  return zipHolds(openZip(path), async (zip) => {
    const files = zip.entries.map((e) => e.name)
    if (isLockedEpub(files, null)) return true
    const xml = zip.find(ENCRYPTION_XML)
    return !!xml && isLockedEpub(files, (await zip.read(xml, MAX_ENCRYPTION_XML)).toString('utf8'))
  })
}

/** Whether a book's text is encrypted. One that can't be looked into isn't said to be. */
export async function isLocked(path: string, format: BookFormat): Promise<boolean> {
  try {
    if (format === 'mobi') return await isLockedKindle(path)
    return format === 'epub' && (await isLockedZip(path))
  } catch (err) {
    console.warn('Could not see whether a book is locked', path, err)
    return false
  }
}
