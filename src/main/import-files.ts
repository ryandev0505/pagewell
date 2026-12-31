// Adding books: copies that never look whole when they aren't, and the books in a folder.
import { closeSync, openSync, readSync, type Dirent } from 'fs'
import { copyFile, readdir, rename, rm, stat } from 'fs/promises'
import { join, relative } from 'path'
import { errorCode } from '../shared/data-safety'
import type { ImportRejectReason } from '../shared/data-safety'
import { formatOfFile, isOtherComic } from '../shared/types'
import { isPageName } from './comic'

/** A long import saves the library after this many books, so a crash loses at most these. */
export const SAVE_EVERY_FILES = 20
/** The most book files one import looks for in a folder and its subfolders. */
export const MAX_FOLDER_FILES = 10_000
/** How deep an import looks into subfolders. */
const MAX_FOLDER_DEPTH = 16

/** A file named as a book: a CBR is one too, which can't be added, to be told of. */
function isBookFile(name: string): boolean {
  return !!formatOfFile(name) || isOtherComic(name)
}

/** Why a file that isn't named as a book can't be added, as far as its name tells. */
export function refusalOf(name: string): ImportRejectReason {
  if (/\.(rar|7z|tar|gz|tgz|bz2|xz|lzh|iso)$/i.test(name)) return 'archive'
  return /\.acsm$/i.test(name) ? 'ticket' : 'unsupported'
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

/** What is left in a folder by Windows, macOS and those who scan comics. */
const CLUTTER = /^(\..*|thumbs\.db|desktop\.ini|.*\.(nfo|sfv|md5|url|lnk|json))$/i

/** The books found in a folder, and what else is there. */
export interface FolderBooks {
  files: string[]
  /** subfolders that couldn't be read, with the error's code */
  unreadable: { path: string; code: string }[]
  /** the folder holds more books than one import takes: the rest were left */
  capped: boolean
  /** the pictures in it, by their names with the folders they are in */
  pictures: string[]
  /** the paths of ComicInfo.xml files, which say what a comic is */
  infos: string[]
  /** files that are no books, no pictures, nor clutter */
  others: number
}

/**
 * The book files in a folder and its subfolders, in name order (第2部 before 第10部), at
 * most `max` of them. Other files are passed over: a folder of novels holds covers and notes
 * too. A subfolder that can't be read is noted and the rest is still searched; the folder
 * itself not being readable is an error.
 */
export async function booksInFolder(dir: string, max = MAX_FOLDER_FILES): Promise<FolderBooks> {
  const found: FolderBooks = { files: [], unreadable: [], capped: false, pictures: [], infos: [], others: 0 }
  const walk = async (folder: string, depth: number): Promise<void> => {
    let entries: Dirent[]
    try {
      entries = await readdir(folder, { withFileTypes: true })
    } catch (err) {
      if (depth === 0) throw err
      found.unreadable.push({ path: folder, code: errorCode(err) })
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
    for (const entry of entries) {
      if (found.capped) return
      if (entry.isSymbolicLink()) continue
      const path = join(folder, entry.name)
      if (entry.isDirectory()) {
        if (depth < MAX_FOLDER_DEPTH && !skippedFolder(entry.name)) await walk(path, depth + 1)
      } else if (entry.isFile() && isBookFile(entry.name)) {
        if (found.files.length >= max) found.capped = true
        else found.files.push(path)
      } else if (isPageName(entry.name)) found.pictures.push(relative(dir, path).replaceAll('\\', '/'))
      else if (/^ComicInfo\.xml$/i.test(entry.name)) found.infos.push(path)
      else if (!CLUTTER.test(entry.name)) found.others++
    }
  }
  await walk(dir, 0)
  return found
}

/** Files in a folder with their sizes, looked up a few at a time. */
export async function sizesOf(dir: string, names: string[]): Promise<{ name: string; size: number }[]> {
  const sized: { name: string; size: number }[] = []
  for (let i = 0; i < names.length; i += 32) {
    sized.push(...(await Promise.all(names.slice(i, i + 32).map(async (name) => ({ name, size: (await stat(join(dir, name))).size })))))
  }
  return sized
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
