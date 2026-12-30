// Books zipped together, as novels are often handed out: each is taken out of the zip and added
// as any other. The zip may come from anyone. What it can do, and what stops it:
// - names that climb out of the folder (../, C:\) or that Windows doesn't allow: an entry so
//   named is no book, and a file is written under a name made for it, in a folder of its own;
// - a zip bomb: at most LIMITS.books files, of LIMITS.book each and LIMITS.all together, and none
//   is written past the size it gives (zip.ts, which refuses entries that overlap as well).
import { mkdir, mkdtemp, rm } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import type { ImportRejectReason } from '../shared/data-safety'
import { bookExtension, formatOfFile } from '../shared/types'
import { isBackup } from './backup'
import { isFolderedManifest, isPageName, nameParts, openZip } from './comic'
import { ENCRYPTED, type ZipEntry, ZipError } from './zip'

export const LIMITS = { books: 500, book: 1024 ** 3, all: 4 * 1024 ** 3 }

/** A text shorter than this, or so named, comes with something else: it isn't what the zip is for. */
const SHORTEST_TEXT = 4 * 1024
const ABOUT = /^(read[ _-]?me|licen[cs]e|copying|change[ _-]?log|notice|install|讀我|读我|說明|说明|使用說明|使用说明|安裝|安装|注意)/i
const PROGRAM = /\.(exe|dll|msi|bat|cmd|ps1|js|jar|py|apk|so|dylib)$/i

interface ZippedBook {
  entry: ZipEntry
  /** the file's own name, to be known by */
  name: string
}

/** Whether these bytes read as Chinese in an encoding, by how many of its everyday characters they are. */
function likeness(bytes: Buffer, encoding: 'big5' | 'gbk'): number {
  let score = 0
  for (let i = 0; i < bytes.length; i++) {
    const lead = bytes[i]
    if (lead < 0x80) continue
    const trail = bytes[++i] ?? 0
    const valid = trail >= 0x40 && trail !== 0x7f && trail !== 0xff && (encoding === 'gbk' ? lead > 0x80 : lead > 0xa0 && (trail < 0x7f || trail > 0xa0))
    if (!valid) score -= 10
    else if (encoding === 'big5') score += lead >= 0xa4 && lead <= 0xc6 ? 2 : lead < 0xa4 ? 1 : -1
    else score += trail < 0xa1 ? -1 : lead >= 0xb0 && lead <= 0xd7 ? 2 : lead <= 0xa3 ? 1 : -1
  }
  return score
}

/**
 * The names of a zip's entries. One made on Windows without saying that its names are UTF-8 has
 * them in the code page of that PC: Big5 in Taiwan, GBK in China. All of them are in one.
 */
export function namesOf(entries: Pick<ZipEntry, 'name' | 'utf8Name'>[]): string[] {
  const old = Buffer.from(entries.map((e) => (e.utf8Name ? '' : e.name)).join('\n'), 'latin1')
  const [big5, gbk] = [likeness(old, 'big5'), likeness(old, 'gbk')]
  if (Math.max(big5, gbk) <= 0) return entries.map((e) => e.name)
  const decoder = new TextDecoder(big5 >= gbk ? 'big5' : 'gbk')
  return entries.map((e) => (e.utf8Name ? e.name : decoder.decode(Buffer.from(e.name, 'latin1'))))
}

/**
 * The books a zip holds, if those are what it is for. Pictures make it a comic, with a word about
 * it in a text perhaps; a program's zip has texts too; and one FB2 book is kept in its zip.
 */
export function booksAmong(entries: ZipEntry[]): ZippedBook[] {
  const names = namesOf(entries)
  const files = entries.flatMap((entry, i) => {
    const parts = nameParts(names[i])
    if (!parts?.length || parts[0] === '__MACOSX' || parts.some((part) => part.startsWith('.')) || /[\\/]$/.test(names[i])) return []
    return { entry, name: parts[parts.length - 1] }
  })
  const books = files.filter(({ entry, name }) => entry.size > 0 && formatOfFile(name) && !/\.zip$/i.test(name))
  const isText = ({ name }: ZippedBook): boolean => formatOfFile(name) === 'txt'
  const texts = books.filter((b) => isText(b) && b.entry.size >= SHORTEST_TEXT && !ABOUT.test(b.name))
  const others = books.filter((b) => !isText(b))
  if (others.length === 1 && !texts.length && formatOfFile(others[0].name) === 'fb2') return []
  if (!others.length && (files.some((f) => PROGRAM.test(f.name)) || entries.filter((e) => isPageName(e.name)).length > texts.length)) return []
  return books.filter((b) => others.includes(b) || texts.includes(b))
}

/** A name Windows takes for a file, with the book's extension as it was. */
export function fileNameFor(name: string): string {
  const extension = bookExtension(name)
  const stem = name
    .slice(0, name.length - extension.length)
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
    .replace(/[. \ud800-\udbff]+$/, '')
  return `${/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(stem) || !stem ? `_${stem}` : stem}${extension}`
}

/** Books being taken out of zips, in a folder that is gone once they are added. */
export class Unzipped {
  private folder: string | null = null
  private count = 0

  /**
   * Takes the books out of a zip; null when it is no zip of books (a comic, a backup, one FB2
   * book). `from`: where each was, to be remembered.
   */
  async books(path: string): Promise<{ path: string; from: string }[] | { refused: ImportRejectReason } | null> {
    if (await isBackup(path)) return null
    let zip: Awaited<ReturnType<typeof openZip>>
    try {
      zip = await openZip(path)
    } catch (err) {
      if (err instanceof ZipError) return null
      throw err
    }
    try {
      const books = zip.entries.some(isFolderedManifest) ? [] : booksAmong(zip.entries)
      const total = books.reduce((sum, b) => sum + b.entry.size, 0)
      if (!books.length) return null
      if (books.some((b) => b.entry.flags & ENCRYPTED)) return { refused: 'zipLocked' }
      if (books.length > LIMITS.books || total > LIMITS.all || books.some((b) => b.entry.size > LIMITS.book)) return { refused: 'zipTooLarge' }
      this.folder ??= await mkdtemp(join(tmpdir(), 'pagewell-unzip-'))
      const out: { path: string; from: string }[] = []
      for (const { entry, name } of books) {
        // (a folder each: two may have one name)
        const folder = join(this.folder, String(++this.count))
        await mkdir(folder)
        const to = join(folder, fileNameFor(name))
        await zip.extract(entry, to)
        out.push({ path: to, from: join(path, fileNameFor(name)) })
      }
      return out
    } finally {
      await zip.close()
    }
  }

  async remove(): Promise<void> {
    const { folder } = this
    this.folder = null
    if (folder) await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch((err) => console.warn('Could not remove', folder, err))
  }
}
