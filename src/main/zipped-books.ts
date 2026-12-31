// Books zipped together, as novels are often handed out: each is taken out of the zip and added
// as any other. The zip may come from anyone. What it can do, and what stops it:
// - names that climb out of the folder (../, C:\) or that Windows doesn't allow: an entry so
//   named is no book, and a file is written under a name made for it, in a folder of its own;
// - a zip bomb: at most LIMITS.books files, of LIMITS.book each and LIMITS.all together, no text
//   longer than LIMITS.text, nor all of them LIMITS.times as large as the zip; and none is
//   written past the size it gives (zip.ts, which refuses entries that overlap as well).
import { mkdtemp, readdir, rm, stat } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { errorCode, type ImportRejectReason } from '../shared/data-safety'
import { type BookFormat, bookExtension, formatOfFile } from '../shared/types'
import { isBackup } from './backup'
import { inPageOrder, isFolderedManifest, isPageName, nameParts, openZip } from './comic'
import { ENCRYPTED, type ZipEntry, ZipError, type ZipReader } from './zip'

export const LIMITS = { books: 500, book: 1024 ** 3, text: 64 * 1024 ** 2, all: 4 * 1024 ** 3, times: 50 }

/** A text as long as this is what its zip is for, whatever comes with it; one shorter than the other may be a word about it. */
const NOVEL = 50 * 1024
export const SHORT = 4 * 1024
const NUMBERED = /\d|^第/
// (digits are taken all at once: a name with many would otherwise be tried in every way they can be split)
export const ABOUT = /^((read[ _-]?me|licen[cs]e|copying|change[ _-]?log|notice|install(ation)?)([ _.-]?(zh|cn|tw|hk|en|eng|first|1st|\d+(?!\d)))*|讀我|读我|.{0,4}(說明|说明|須知|须知|必讀|必读|聲明|声明))$/i
const PROGRAM = /\.(exe|dll|msi|bat|cmd|ps1|js|jar|py|apk|so|dylib)$/i
const hasProgram = (files: { name: string }[]): boolean => files.some((f) => PROGRAM.test(f.name))
export const COVER = /^(cover|folder|封面)\.[^.]+$/i
/** A whole book by itself; a PDF, a sound or a text can also be what comes with a comic, or with a program. */
const WHOLE: (BookFormat | null)[] = ['epub', 'mobi', 'fb2', 'comic']
/** Pictures beside books that are more than their covers: a few drawings, what else their giver has. */
const FEW_PICTURES = 10
/** How many times as large as a few pictures a PDF or a recording is, that they come with. */
const FAR_LARGER = 10
/** The text there is for each drawing in a novel, at least. A comic has less, with a translation of every page. */
const TEXT_PER_PICTURE = 10 * 1024

export interface ZippedBook {
  entry: ZipEntry
  /** the file's own name, to be known by */
  name: string
  /** its name in the zip, with its folders */
  at: string
}

type CodePage = 'big5' | 'gbk'

/** Whether these bytes read as Chinese in an encoding, by how many of its everyday characters they are. */
function likeness(bytes: Buffer, encoding: CodePage): number {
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
 * `likely`: which, where a name or two can be read as either.
 */
export function namesOf(entries: Pick<ZipEntry, 'name' | 'utf8Name'>[], likely: CodePage = 'big5'): string[] {
  const old = Buffer.from(entries.map((e) => (e.utf8Name ? '' : e.name)).join('\n'), 'latin1')
  const [big5, gbk] = [likeness(old, 'big5'), likeness(old, 'gbk')]
  if (Math.max(big5, gbk) < 0) return entries.map((e) => e.name)
  const decoder = new TextDecoder(big5 === gbk ? likely : big5 > gbk ? 'big5' : 'gbk')
  return entries.map((e) => (e.utf8Name ? e.name : decoder.decode(Buffer.from(e.name, 'latin1'))))
}

/** Everyday characters written otherwise in the two. */
const SIMPLIFIED = new Set('这们个来为国说时会过发没动样开经对后门问间见长车东马语书')
const TRADITIONAL = new Set('這們個來為國說時會過發沒動樣開經對後門問間見長車東馬語書')

/** The code page of the PC a text was written on, as far as its first words tell. */
export function codePageOf(head: Buffer): CodePage | undefined {
  // (Notepad once saved Unicode so)
  const mark = head.length > 1 ? head.readUInt16BE(0) : 0
  let text: string
  try {
    // (the last character may be cut)
    text = new TextDecoder(mark === 0xfffe ? 'utf-16le' : mark === 0xfeff ? 'utf-16be' : 'utf-8', { fatal: true }).decode(head, { stream: true })
  } catch {
    const [big5, gbk] = [likeness(head, 'big5'), likeness(head, 'gbk')]
    return big5 === gbk ? undefined : big5 > gbk ? 'big5' : 'gbk'
  }
  const count = (of: Set<string>): number => [...text].filter((c) => of.has(c)).length
  const [simplified, traditional] = [count(SIMPLIFIED), count(TRADITIONAL)]
  return simplified === traditional ? undefined : simplified > traditional ? 'gbk' : 'big5'
}

/** An EPUB that someone unzipped, and zipped again: its files, or the folder they are in. */
export function isUnpackedEpub(entries: ZipEntry[]): boolean {
  const [found, other] = entries.filter((e) => /^([^/]+\/)?META-INF\/container\.xml$/.test(e.name))
  if (!found || other || found.flags & ENCRYPTED) return false
  const folder = found.name.slice(0, -'META-INF/container.xml'.length)
  return entries.every((e) => e.name.startsWith(folder) || /^(__MACOSX\/|\.)/.test(e.name))
}

/**
 * The books a zip holds, if those are what it is for. Pictures make it a comic, whatever comes
 * with them, unless the books outweigh them; a program comes with texts as well; and one FB2
 * book is kept in its zip.
 */
export function booksAmong(entries: ZipEntry[], likely?: CodePage): ZippedBook[] {
  if (isUnpackedEpub(entries)) return []
  const names = namesOf(entries, likely)
  const files = entries.flatMap((entry, i) => {
    const parts = nameParts(names[i])
    if (!parts?.length || parts[0] === '__MACOSX' || parts.some((part) => part.startsWith('.')) || /[\\/]$/.test(names[i])) return []
    return { entry, name: parts[parts.length - 1], at: names[i] }
  })
  const program = hasProgram(files)
  const books = files.filter(({ entry, name }) => entry.size > 0 && formatOfFile(name) && bookExtension(name) !== '.zip')
  const others = books.filter(({ name }) => formatOfFile(name) !== 'txt' && (!program || WHOLE.includes(formatOfFile(name))))
  let texts = books.filter(({ entry, name }) => formatOfFile(name) === 'txt' && !ABOUT.test(name.slice(0, -4)) && (!program || entry.size >= NOVEL))
  // (a few lines beside the books, not the short chapters of one)
  const short = texts.filter((b) => b.entry.size < SHORT && !NUMBERED.test(b.name))
  if (short.length <= 2 && (others.length || short.length < texts.length)) texts = texts.filter((b) => !short.includes(b))
  if (others.length === 1 && !texts.length && formatOfFile(others[0].name) === 'fb2') return []
  return areBooks(others, texts, files.filter(({ name }) => isPageName(name))) ? [...others, ...texts] : []
}

/** Whether the books in a zip outweigh the pictures in it. */
function areBooks(others: ZippedBook[], texts: ZippedBook[], drawn: ZippedBook[]): boolean {
  const sizeOf = (some: ZippedBook[]): number => some.reduce((sum, { entry }) => sum + entry.size, 0)
  const countOf = (...formats: (BookFormat | null)[]): number => others.filter(({ name }) => formats.includes(formatOfFile(name))).length
  // (a cover is a book's, if there is one: not that of a few words)
  const pictures = others.length || texts.some((b) => b.entry.size >= SHORT) ? drawn.filter(({ name }) => !COVER.test(name)) : drawn
  const whole = countOf(...WHOLE)
  return (
    // a cover for each. (Not for each recording: a picture book may have one for every page.)
    pictures.length <= whole + countOf('pdf') ||
    (whole > 0 && pictures.length <= whole + FEW_PICTURES) ||
    (pictures.length <= FEW_PICTURES && sizeOf(others) >= FAR_LARGER * sizeOf(pictures)) ||
    sizeOf(texts) >= TEXT_PER_PICTURE * pictures.length
  )
}

/** Whether a zip holds a program and what may be books, which are not added: its manual, its sounds. */
export function hasBooksOfProgram(entries: ZipEntry[]): boolean {
  const mayBeBook = ({ name, size }: ZipEntry): boolean => {
    const format = formatOfFile(name)
    return format === 'txt' ? size >= SHORT && !ABOUT.test(name.slice(0, -4)) : !!format && size > 0 && bookExtension(name) !== '.zip'
  }
  return hasProgram(entries) && entries.some(mayBeBook)
}

/** A name Windows takes for a file, with the book's extension as it was. */
export function fileNameFor(name: string): string {
  const extension = bookExtension(name)
  const stem = name
    .slice(0, name.length - extension.length)
    // (marks that turn the direction of a line could make one extension look like another)
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
    .replace(/[. \ud800-\udbff]+$/, '')
  return `${/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(stem) || !stem ? `_${stem}` : stem}${extension}`
}

/** How the folders for books on their way into the library are called: the app they belong to is in the name. */
const UNZIP_FOLDER = 'pagewell-unzip-'
export const newUnzipFolder = (): Promise<string> => mkdtemp(join(tmpdir(), `${UNZIP_FOLDER}${process.pid}-`))
/** Whether a book is compressed in one of the two ways that are read. */
export const isReadable = ({ entry }: ZippedBook): boolean => entry.method === 0 || entry.method === 8

/** A zip of books, taken out one at a time: no more than one of them is there twice. */
export class ZippedBooks {
  private folder: string | null = null

  private constructor(
    private readonly path: string,
    private readonly zip: ZipReader,
    readonly books: ZippedBook[]
  ) {}

  /**
   * A zip of books; null when it isn't one (a comic, a backup, one FB2 book), or why none of them
   * can be added. `simplified`: the reader reads Simplified Chinese (see namesOf).
   */
  static async open(path: string, simplified: boolean): Promise<ZippedBooks | { refused: ImportRejectReason } | null> {
    if (await isBackup(path)) return null
    let zip: ZipReader
    try {
      zip = await openZip(path)
    } catch (err) {
      if (err instanceof ZipError) return null
      throw err
    }
    let opened: ZippedBooks | null = null
    try {
      if (zip.entries.some(isFolderedManifest)) return null
      const text = zip.entries.find((e) => /\.txt$/i.test(e.name) && e.size >= SHORT && !(e.flags & ENCRYPTED))
      const books = booksAmong(zip.entries, (text && codePageOf(await zip.head(text, SHORT))) ?? (simplified ? 'gbk' : 'big5'))
      if (!books.length) return null
      if (books.some((b) => b.entry.flags & ENCRYPTED)) return { refused: 'zipLocked' }
      if (!books.some(isReadable)) return { refused: 'zipMethod' }
      const total = books.reduce((sum, b) => sum + b.entry.size, 0)
      const large = books.some(({ entry, name }) => entry.size > (formatOfFile(name) === 'txt' ? LIMITS.text : LIMITS.book))
      if (large || books.length > LIMITS.books || total > LIMITS.all || total > Math.max(LIMITS.text, LIMITS.times * (await stat(path)).size)) return { refused: 'zipTooLarge' }
      return (opened = new ZippedBooks(path, zip, inPageOrder(books, (b) => b.at)))
    } finally {
      if (!opened) await zip.close()
    }
  }

  /** Where a book is, for the reader: in its zip. */
  from({ name }: ZippedBook): string {
    return join(this.path, fileNameFor(name))
  }

  /** Takes a book out, in the place of the one before. */
  async take(book: ZippedBook): Promise<string> {
    await this.drop()
    this.folder = await newUnzipFolder()
    const to = join(this.folder, fileNameFor(book.name))
    await this.zip.extract(book.entry, to)
    return to
  }

  private async drop(): Promise<void> {
    const { folder } = this
    this.folder = null
    if (folder) await rm(folder, { recursive: true, force: true, maxRetries: 3 }).catch((err) => console.warn('Could not remove', folder, err))
  }

  async close(): Promise<void> {
    await this.drop()
    await this.zip.close()
  }
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (err) {
    return errorCode(err) === 'EPERM'
  }
}

/** Removes what an app that ended in the middle has left; not what another one may be busy with (or, after a day, any). */
export async function sweepUnzipped(olderThan = Date.now() - 24 * 60 * 60_000): Promise<void> {
  for (const name of await readdir(tmpdir()).catch(() => [])) {
    if (!name.startsWith(UNZIP_FOLDER)) continue
    const folder = join(tmpdir(), name)
    const info = await stat(folder).catch(() => null)
    const pid = Number(name.slice(UNZIP_FOLDER.length).split('-')[0])
    if (info?.isDirectory() && (info.mtimeMs < olderThan || (pid > 0 && !isRunning(pid)))) await rm(folder, { recursive: true, force: true }).catch(() => undefined)
  }
}
