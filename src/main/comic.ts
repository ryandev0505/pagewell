// Comics (a CBZ, or a ZIP of pictures) and zipped FB2 books, read from files anyone could
// have made. A comic's pages are read from its file one at a time, when the reader shows
// them (folio://comic/<id>/<index>): a comic of 300 MB never sits in memory whole.
//
// What a zip can do to the reader, and what stops it here:
// - a zip bomb: at most COMIC_LIMITS.entries entries; pictures that say they hold more
//   than COMIC_LIMITS.page each, or COMIC_LIMITS.total together, are refused; and no entry
//   is ever inflated past the size it gives, or past the few bytes of it that are wanted
//   (zip.ts), nor all of them together past COMIC_LIMITS.headers for their sizes;
// - names that climb out of the folder (../, C:\, /etc): no entry's name is ever used as a
//   path, only to sort the pages, and an entry so named is no page;
// - many entries pointing at one picture's bytes: zip.ts refuses entries that overlap.
import { stat } from 'fs/promises'
import { imageSize, imageType, isOversized, type ImageSize } from '../shared/image-size'
import { compareNumbered, type NumberedName, numberedName } from '../shared/natural-order'
import type { ComicContents, ComicPage } from '../shared/types'
import { BACKUP_MANIFEST } from './backup'
import { ENCRYPTED, ZipError, ZipReader, type ZipEntry } from './zip'

export const COMIC_LIMITS = {
  /** entries in the zip */
  entries: 10_000,
  /** bytes of its central directory */
  directory: 16 * 1024 * 1024,
  /** bytes one picture holds */
  page: 64 * 1024 * 1024,
  /** bytes the pictures hold together */
  total: 4 * 1024 * 1024 * 1024,
  /** bytes inflated to read the sizes of all the pictures */
  headers: 64 * 1024 * 1024,
  /** bytes of ComicInfo.xml */
  comicInfo: 1024 * 1024,
  /** bytes of the FB2 book in a .fb2.zip */
  fb2: 64 * 1024 * 1024
}

/**
 * How much of a picture is read for its size, more at a time until it is found: most say it
 * in their first few hundred bytes, a JPEG after its preview and colour profile, if any.
 */
const HEADS = [1024, 4096, 16 * 1024, 64 * 1024, 256 * 1024, 1024 * 1024]

/** The pictures pages are made of. Not AVIF: how large one is can't be told from its header (image-size.ts). */
const PICTURE = /\.(jpe?g|png|gif|webp|bmp)$/i

/** A name's folders and file. A "/" or "./" in front, which some tools write, is the zip's own folder. */
const splitName = (name: string): string[] => name.split(/[\\/]+/).filter((part) => part && part !== '.')

/** An entry's name in parts, or null for one that names a place outside the zip's folder. */
export function nameParts(name: string): string[] | null {
  const parts = splitName(name)
  return /^[a-z]:/i.test(parts[0] ?? '') || parts.includes('..') ? null : parts
}

/**
 * Whether an entry is a page: a picture by its name, in no hidden folder nor macOS's
 * __MACOSX (whose ._ files are no pictures), and with a name that stays in the zip.
 */
export function isPageName(name: string): boolean {
  const parts = nameParts(name)
  if (!parts?.length || !PICTURE.test(name)) return false
  return parts[0] !== '__MACOSX' && parts.every((part) => !part.startsWith('.'))
}

const isCover = (file: string): boolean => /^cover\.[^.]+$/i.test(file)

const withoutExtension = (file: string): string => file.replace(/\.[^.]+$/, '')

/** A page's name as it is compared: its folders, then the file without its extension, and with it. */
interface PageName {
  folders: NumberedName[]
  cover: boolean
  file: NumberedName[]
}

/** No file has a longer name, with its folders: one made to take long to sort is compared by its beginning. */
const LONGEST_NAME = 1000

function pageName(name: string): PageName {
  const parts = splitName(name.slice(0, LONGEST_NAME))
  const file = parts.pop() ?? ''
  return { folders: parts.map(numberedName), cover: isCover(file), file: [numberedName(withoutExtension(file)), numberedName(file)] }
}

function comparePages(a: PageName, b: PageName): number {
  for (let i = 0; i < Math.min(a.folders.length, b.folders.length); i++) {
    const order = compareNumbered(a.folders[i], b.folders[i])
    if (order) return order
  }
  if (a.folders.length !== b.folders.length) return a.folders.length - b.folders.length
  if (a.cover !== b.cover) return a.cover ? -1 : 1
  return compareNumbered(a.file[0], b.file[0]) || compareNumbered(a.file[1], b.file[1])
}

/**
 * Pages in order by their names, as people number them: page2 before page10, 第二頁 before
 * 第十頁, scan.jpg before "scan (2).jpg"; folder by folder (第2話/ before 第10話/), the pictures
 * beside a folder before those in it. In a folder, a picture named cover comes first.
 */
export function inPageOrder<T>(items: T[], nameOf: (item: T) => string): T[] {
  const named = items.map((item) => ({ item, name: pageName(nameOf(item)) }))
  return named.sort((a, b) => comparePages(a.name, b.name)).map(({ item }) => item)
}

/** The pages of a comic among its entries, in reading order. Throws when they are too large together. */
export function comicPages(entries: ZipEntry[]): ZipEntry[] {
  const pages = entries.filter(
    (e) =>
      isPageName(e.name) &&
      !(e.flags & ENCRYPTED) &&
      (e.method === 0 || e.method === 8) &&
      e.size > 0 &&
      e.size <= COMIC_LIMITS.page
  )
  const total = pages.reduce((sum, e) => sum + e.size, 0)
  if (total > COMIC_LIMITS.total) throw new ZipError('The pictures in this zip are too large')
  return inPageOrder(pages, (e) => e.name)
}

interface OpenComic {
  reader: ZipReader
  pages: ZipEntry[]
  /** the file as it was when opened: another file in its place is opened again */
  stamp: string
  contents?: Promise<ComicContents>
  timer?: ReturnType<typeof setTimeout>
}

/** A comic is closed when no page of it has been asked for in this long. */
const IDLE_MS = 60_000

const opened = new Map<string, Promise<OpenComic>>()

async function stampOf(path: string): Promise<string> {
  const info = await stat(path)
  return `${info.size}:${info.mtimeMs}`
}

export function openZip(path: string): Promise<ZipReader> {
  return ZipReader.open(path, { maxEntries: COMIC_LIMITS.entries, maxDirectory: COMIC_LIMITS.directory, sameNames: true })
}

/** The comic at a path, opened once and kept open while its pages are being read. */
async function comicAt(path: string): Promise<OpenComic> {
  const stamp = await stampOf(path)
  let pending = opened.get(path)
  const current = pending && (await pending.catch(() => null))
  if (!current || current.stamp !== stamp) {
    if (current) void closeComic(path)
    pending = (async () => {
      const reader = await openZip(path)
      try {
        return { reader, pages: comicPages(reader.entries), stamp }
      } catch (err) {
        await reader.close()
        throw err
      }
    })()
    const opening = pending
    opened.set(path, opening)
    opening.catch(() => {
      if (opened.get(path) === opening) opened.delete(path)
    })
  }
  const comic = await pending!
  if (comic.timer) clearTimeout(comic.timer)
  comic.timer = setTimeout(() => void closeComic(path), IDLE_MS)
  comic.timer.unref?.()
  return comic
}

/** Closes a comic's file (before it is removed or replaced, or when the app quits). */
export async function closeComic(path: string): Promise<void> {
  const pending = opened.get(path)
  if (!pending) return
  opened.delete(path)
  const comic = await pending.catch(() => null)
  if (comic?.timer) clearTimeout(comic.timer)
  await comic?.reader.close().catch(() => undefined)
}

/** Closes every comic's file: an open one keeps the library's folder from being renamed. */
export async function closeAllComics(): Promise<void> {
  await Promise.all([...opened.keys()].map(closeComic))
}

/**
 * Whether what is asked of a zip is so; not for a file that is no zip, or a crafted one. A
 * file that can't be read (no permission, a cloud copy that isn't here) is an error.
 */
export async function zipHolds(opening: Promise<ZipReader>, holds: (reader: ZipReader) => boolean | Promise<boolean>): Promise<boolean> {
  try {
    const reader = await opening
    try {
      return await holds(reader)
    } finally {
      await reader.close()
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).syscall) throw err
    return false
  }
}

/** Whether a file is a zip that can be read, whatever is in it. A file that can't be reached is an error. */
export function opensAsZip(path: string): Promise<boolean> {
  return zipHolds(openZip(path), () => true)
}

/** A backup's manifest in a folder of the zip. */
export const isFolderedManifest = (entry: ZipEntry): boolean => entry.name.split(/[\\/]/).slice(1).pop() === BACKUP_MANIFEST

/**
 * Whether a zip is a comic the reader can open: one with at least one picture in it, within
 * the limits. Not a Pagewell backup unpacked and zipped again with its folder, whose covers
 * are pictures too; a restore doesn't take that one either, as its manifest isn't at the top.
 */
export function isComic(path: string): Promise<boolean> {
  return zipHolds(openZip(path), async (reader) => {
    if (reader.entries.some(isFolderedManifest)) return false
    const pages = comicPages(reader.entries)
    await pageSizes(reader, pages)
    return pages.length > 0
  })
}

/** The folder an entry is in ('' at the top), or undefined when its name is not text. */
function folderOf(entry: ZipEntry): string | undefined {
  if (!entry.utf8Name) return undefined
  return splitName(entry.name).slice(0, -1).join('/')
}

/** A picture's size from its header. `spend` is told how much was inflated for it. */
async function sizeOf(reader: ZipReader, entry: ZipEntry, spend: (bytes: number) => void): Promise<ImageSize | undefined> {
  for (const bytes of HEADS) {
    const head = await reader.head(entry, bytes)
    if (entry.method === 8) spend(head.length)
    const size = imageSize(head)
    // only a JPEG or a GIF may say it later on, and only if there is more of it
    if (size || !/^image\/(jpeg|gif)$/.test(imageType(head) ?? '') || head.length < bytes) return size
  }
  return undefined
}

/**
 * The pages' sizes. Throws for a zip whose pictures take more inflating for that than any
 * comic's do: one made to keep the reader busy.
 */
async function pageSizes(reader: ZipReader, entries: ZipEntry[]): Promise<ComicPage[]> {
  let left = COMIC_LIMITS.headers
  const spend = (bytes: number): void => {
    left -= bytes
    if (left < 0) throw new ZipError('The pictures in this zip take too much reading')
  }
  const pages: ComicPage[] = []
  for (const entry of entries) {
    const size = await sizeOf(reader, entry, spend)
    // (one that claims too large a size is laid out as one of no known size, and not shown: comicPage)
    pages.push({ ...(size && !isOversized(size) ? size : {}), folder: folderOf(entry) })
  }
  return pages
}

async function readContents(comic: OpenComic): Promise<ComicContents> {
  const pages = await pageSizes(comic.reader, comic.pages)
  // ComicInfo.xml at the top, or else in a folder (a comic zipped with its folder)
  const infos = comic.reader.entries.filter((e) => /(^|[\\/])ComicInfo\.xml$/i.test(e.name) && nameParts(e.name) && splitName(e.name)[0] !== '__MACOSX')
  const info = infos.find((e) => splitName(e.name).length === 1) ?? infos[0]
  let comicInfo: string | undefined
  if (info && info.size <= COMIC_LIMITS.comicInfo) {
    comicInfo = await comic.reader
      .read(info, COMIC_LIMITS.comicInfo)
      .then((bytes) => bytes.toString('utf8'))
      .catch(() => undefined)
  }
  return { pages, comicInfo }
}

/** A comic's pages (with their sizes, read from their headers) and its ComicInfo.xml. */
export async function comicContents(path: string): Promise<ComicContents> {
  const comic = await comicAt(path)
  comic.contents ??= readContents(comic)
  return comic.contents
}

/**
 * A page of a comic: its bytes and media type. Only a picture whose size is known goes to the
 * windows, and none with more pixels than a page has (a few kilobytes can stand for
 * gigabytes): the whole file is here, so one that doesn't say its size is no picture to show.
 */
export async function comicPage(path: string, index: number): Promise<{ bytes: Buffer; type: string }> {
  const comic = await comicAt(path)
  const entry = comic.pages[index]
  if (!entry) throw new ZipError(`No page ${index}`)
  const bytes = await comic.reader.read(entry, COMIC_LIMITS.page)
  const type = imageType(bytes)
  if (!type) throw new ZipError(`${entry.name} is not a picture`)
  const size = imageSize(bytes)
  if (!size) throw new ZipError(`${entry.name} does not say how large it is`)
  if (isOversized(size)) throw new ZipError(`${entry.name} is too large a picture: ${size.width} × ${size.height}`)
  return { bytes, type }
}

/** The FB2 books among the entries of a zip, by name. */
function fb2Entries(entries: ZipEntry[]): ZipEntry[] {
  const books = entries.filter((e) => {
    const parts = /\.fb2$/i.test(e.name) ? nameParts(e.name) : null
    return !!parts && parts[0] !== '__MACOSX' && !(e.flags & ENCRYPTED) && e.size <= COMIC_LIMITS.fb2
  })
  return inPageOrder(books, (e) => e.name)
}

/** Whether a zip is one FB2 book: the only one in it, whatever else is there. */
export function isZippedFb2(path: string): Promise<boolean> {
  return zipHolds(openZip(path), (reader) => fb2Entries(reader.entries).length === 1)
}

/** The FB2 book inside a .fb2.zip. */
export async function zippedFb2(path: string): Promise<Buffer> {
  const reader = await openZip(path)
  try {
    const [book] = fb2Entries(reader.entries)
    if (!book) throw new ZipError('No FB2 book in this zip')
    return await reader.read(book, COMIC_LIMITS.fb2)
  } finally {
    await reader.close()
  }
}
