// Adding books: copies that never look whole when they aren't.
import { closeSync, openSync, readSync } from 'fs'
import { copyFile, rename, rm } from 'fs/promises'

/** A long import saves the library after this many books, so a crash loses at most these. */
export const SAVE_EVERY_FILES = 20
/**
 * Copies a file through a `.part` file, so a copy cut short (a crash, a power cut) never
 * looks like a whole book.
 */
export async function copyWhole(from: string, to: string): Promise<void> {
  const part = `${to}.part`
  try {
    await copyFile(from, part)
    await rename(part, to)
  } catch (err) {
    await rm(part, { force: true }).catch(() => undefined)
    throw err
  }
}

const BYTE_ORDER_MARK = new RegExp(`^${String.fromCharCode(0xfeff)}`)
/** what a decoder puts in place of bytes that aren't UTF-8 */
const NOT_UTF8 = String.fromCharCode(0xfffd)

/** The first line of a text file, when it is UTF-8 and short enough to be a title. */
export function firstLine(path: string): string {
  let fd: number | null = null
  try {
    fd = openSync(path, 'r')
    const head = Buffer.alloc(4096)
    const n = readSync(fd, head, 0, head.length, 0)
    const text = new TextDecoder('utf-8').decode(head.subarray(0, n))
    const line =
      text
        .replace(BYTE_ORDER_MARK, '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find(Boolean) ?? ''
    // not UTF-8 (Big5, GBK): the book's own title is read when the library opens it
    return line.includes(NOT_UTF8) || [...line].length > 40 ? '' : line
  } catch {
    return ''
  } finally {
    if (fd !== null) closeSync(fd)
  }
}
