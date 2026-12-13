// Adding books: copies that never look whole when they aren't, and the books in a folder.
import { closeSync, openSync, readSync } from 'fs'
import { copyFile, readdir, rename, rm } from 'fs/promises'
import { extname, join } from 'path'
import { EXTENSION_FORMATS } from '../shared/types'

/** A long import saves the library after this many books, so a crash loses at most these. */
export const SAVE_EVERY_FILES = 20
/** The most book files one import looks for in a folder and its subfolders. */
const MAX_FOLDER_FILES = 10_000
/** How deep an import looks into subfolders. */
const MAX_FOLDER_DEPTH = 16

function isBookFile(name: string): boolean {
  return !!EXTENSION_FORMATS[extname(name).slice(1).toLowerCase()]
}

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

/** Folders an import never looks in. */
function skippedFolder(name: string): boolean {
  return name.startsWith('.') || name.startsWith('$') || name === 'System Volume Information' || name === 'node_modules'
}

/**
 * The book files in a folder and its subfolders, in name order (第2部 before 第10部).
 * Other files are passed over: a folder of novels holds covers and notes too.
 */
export async function booksInFolder(dir: string, depth = 0, found: string[] = []): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  for (const entry of entries) {
    if (found.length >= MAX_FOLDER_FILES) break
    if (entry.isSymbolicLink()) continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (depth < MAX_FOLDER_DEPTH && !skippedFolder(entry.name)) await booksInFolder(path, depth + 1, found)
    } else if (entry.isFile() && isBookFile(entry.name)) {
      found.push(path)
    }
  }
  return found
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
