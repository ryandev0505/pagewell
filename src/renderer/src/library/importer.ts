import { imageSize, isOversized } from '@shared/image-size'
import type { BookRecord } from '@shared/types'
import { albumTitles } from '../lib/albums'
import { chineseAuthorName, classicByGutenberg, gutenbergNumber } from '../lib/classics'
import { isGeneratedGutenbergCover } from '../lib/covers'

// epub.js, pdf.js and the TXT, Kindle, FB2 and comic readers load when a book of theirs is
// imported, not with the library window: they are most of the window's code (about 2 MB).

/** The longest an import waits for epub.js to finish opening a book before closing it. */
const OPEN_WAIT_MS = 5000

const COVER_MAX_W = 480
const COVER_MAX_H = 720

/**
 * A cover from the bytes of a picture in a book, or none when they are no picture, or one so
 * large that its pixels would fill the memory: a few KB of file can hold it.
 */
async function coverFrom(data: Uint8Array<ArrayBuffer>, square = false): Promise<Uint8Array | undefined> {
  const size = imageSize(data)
  if (!size || isOversized(size)) return undefined
  const url = URL.createObjectURL(new Blob([data]))
  try {
    return await imageUrlToJpeg(url, square)
  } catch (err) {
    console.warn('Cover extraction failed', err)
    return undefined
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86))
  if (!blob) throw new Error('Failed to encode cover')
  return new Uint8Array(await blob.arrayBuffer())
}

export async function imageUrlToJpeg(url: string, square = false): Promise<Uint8Array> {
  const img = new Image()
  img.decoding = 'async'
  img.src = url
  await img.decode()
  const maxH = square ? COVER_MAX_W : COVER_MAX_H
  const scale = Math.min(1, COVER_MAX_W / img.naturalWidth, maxH / img.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvasToJpeg(canvas)
}

function cleanText(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.replace(/\s+/g, ' ').trim()
}

/** PDF producers often store junk like "Microsoft Word - foo.docx" as the title. */
function usablePdfTitle(title: string): boolean {
  if (!title || title.length < 2) return false
  if (/^(untitled|microsoft word|document\d*$|\.?pdf$)/i.test(title)) return false
  if (/\.(docx?|pdf|indd|tex|dvi)$/i.test(title)) return false
  return true
}

interface ExtractedMetadata {
  patch: Partial<BookRecord>
  cover?: Uint8Array
  /** the book has no cover of its own: drop any picture saved for it (a catalogue's placeholder) */
  noCover?: boolean
}

async function extractEpub(data: ArrayBuffer): Promise<ExtractedMetadata> {
  const { openEpub } = await import('../lib/epub-files')
  const { book, ready } = openEpub(data)
  try {
    await ready
    const md = await book.loaded.metadata
    const patch: Partial<BookRecord> = {}
    const title = cleanText(md.title)
    if (title) patch.title = title
    patch.author = cleanText(md.creator)
    if (md.publisher) patch.publisher = cleanText(md.publisher)
    if (md.language) patch.language = cleanText(md.language)
    if (md.description) patch.description = cleanText(md.description.replace(/<[^>]+>/g, ' ')).slice(0, 2000)
    const identifier = (md as { identifier?: string }).identifier
    Object.assign(patch, chineseNames(patch, identifier))
    // Project Gutenberg's placeholder (the title over coloured shapes) is no cover: Pagewell draws one
    const coverPath = (book as unknown as { packaging?: { coverPath?: string } }).packaging?.coverPath
    if (isGeneratedGutenbergCover(identifier, coverPath)) {
      // Let epub.js finish replacing its resources (book.opened): destroying it sooner throws.
      // book.opened never settles when that fails, so wait a few seconds at most: one broken
      // file must not hold up the books queued after it.
      const opened = (book as unknown as { opened: Promise<unknown> }).opened.catch(() => undefined)
      await Promise.race([opened, new Promise((resolve) => setTimeout(resolve, OPEN_WAIT_MS))])
      return { patch, noCover: true }
    }
    let cover: Uint8Array | undefined
    try {
      const url = await book.coverUrl()
      if (url) cover = await imageUrlToJpeg(url)
    } catch (err) {
      console.warn('EPUB cover extraction failed', err)
    }
    return { patch, cover }
  } finally {
    book.destroy()
  }
}

async function extractPdf(data: ArrayBuffer): Promise<ExtractedMetadata> {
  const { openPdfDocument } = await import('../lib/pdfjs')
  const task = openPdfDocument(data)
  const pdf = await task.promise
  try {
    const patch: Partial<BookRecord> = { pageCount: pdf.numPages }
    try {
      const { info } = (await pdf.getMetadata()) as unknown as { info: Record<string, unknown> }
      const title = cleanText(info?.Title)
      if (usablePdfTitle(title)) patch.title = title
      patch.author = cleanText(info?.Author)
    } catch {
      // metadata is optional
    }
    let cover: Uint8Array | undefined
    try {
      const page = await pdf.getPage(1)
      const base = page.getViewport({ scale: 1 })
      const scale = Math.min(COVER_MAX_W / base.width, COVER_MAX_H / base.height)
      const viewport = page.getViewport({ scale })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas, canvasContext: ctx, viewport }).promise
      cover = await canvasToJpeg(canvas)
    } catch (err) {
      console.warn('PDF cover rendering failed', err)
    }
    return { patch, cover }
  } finally {
    void task.destroy()
  }
}

function audioDuration(url: string): Promise<number | undefined> {
  return new Promise((resolve) => {
    const audio = new Audio()
    const done = (v: number | undefined): void => {
      audio.removeAttribute('src')
      audio.load()
      resolve(v)
    }
    const timer = setTimeout(() => done(undefined), 15000)
    audio.preload = 'metadata'
    audio.onloadedmetadata = () => {
      clearTimeout(timer)
      done(Number.isFinite(audio.duration) ? audio.duration : undefined)
    }
    audio.onerror = () => {
      clearTimeout(timer)
      done(undefined)
    }
    audio.src = url
  })
}

/** How much of an audiobook is read for its tags at first: nearly always all of them. */
const TAGS_BYTES = 1024 * 1024

/**
 * Audiobooks: the title (or the album's), artist and cover of an ID3 tag (MP3), and the length, without
 * loading the whole file. The tags of M4B and M4A, FLAC, Ogg and Opus files are of other
 * kinds, and are not read: those books keep their file's name.
 */
async function extractAudio(book: BookRecord): Promise<ExtractedMetadata> {
  const url = window.folio.bookFileUrl(book.id)
  const patch: Partial<BookRecord> = {}
  let cover: Uint8Array | undefined
  try {
    const { id3Length, readId3 } = await import('../lib/id3')
    let head = await window.folio.readBookHead(book.id, TAGS_BYTES)
    // (a large cover makes a longer tag)
    if (id3Length(head) > head.length) head = await window.folio.readBookHead(book.id, id3Length(head))
    const tags = readId3(head)
    const author = cleanText(tags?.artist)
    if (author) patch.author = author
    const tag = { title: cleanText(tags?.title), author: author || book.author, album: cleanText(tags?.album) }
    const { own, others } = albumTitles(tag, book.id, (await window.folio.getLibrary()).books)
    Object.assign(patch, own)
    // (with what is read from their files, which is no change of the reader's)
    for (const other of others) await window.folio.updateBook(other.id, { title: other.title, metadataReady: true })
    if (tags?.picture?.data.length) cover = await coverFrom(tags.picture.data.slice(), true)
  } catch (err) {
    console.warn('Audio tag extraction failed', err)
  }
  patch.duration = await audioDuration(url)
  return { patch, cover }
}

/**
 * A Chinese classic from Project Gutenberg carries its title and author in Chinese; any
 * other Chinese book gets the Chinese name of a classic author given in pinyin.
 */
function chineseNames(patch: Partial<BookRecord>, identifier?: string): Partial<BookRecord> {
  if (!/^zh/i.test(patch.language ?? '')) return patch
  const classic = classicByGutenberg(gutenbergNumber(identifier))
  const script = classic && patch.title === classic.title.hans && classic.title.hans !== classic.title.hant ? 'hans' : 'hant'
  if (classic) return { ...patch, author: classic.author[script] }
  const author = chineseAuthorName(patch.author, script) ?? patch.author
  // (a web novel often names no author: the book has none, not an unknown one)
  return author ? { ...patch, author } : patch
}

async function extractTxt(data: ArrayBuffer, fileTitle: string): Promise<ExtractedMetadata> {
  const { decodeText, isCjkText, plainText, txtMetadata } = await import('../lib/txt')
  const text = plainText(decodeText(new Uint8Array(data.slice(0, 64 * 1024))).text)
  const language = isCjkText(text) ? 'zh' : 'en'
  const { title, author } = txtMetadata(text, fileTitle)
  return { patch: chineseNames({ language, ...(title ? { title } : {}), ...(author ? { author } : {}) }) }
}

/** A Kindle book's title, authors and cover, from its headers (a book locked by DRM has them too). */
async function extractMobi(data: ArrayBuffer): Promise<ExtractedMetadata> {
  const { readKindleFile } = await import('../lib/mobi')
  const book = readKindleFile(new Uint8Array(data))
  if (book.kind !== 'mobi') return { patch: {} }
  const patch: Partial<BookRecord> = {}
  const title = cleanText(book.title)
  if (title) patch.title = title
  if (book.authors.length) patch.author = cleanText(book.authors.join(', '))
  if (book.publisher) patch.publisher = cleanText(book.publisher)
  if (book.language) patch.language = cleanText(book.language)
  if (book.description) patch.description = cleanText(book.description.replace(/<[^>]+>/g, ' ')).slice(0, 2000)
  return { patch: chineseNames(patch), cover: book.cover && (await coverFrom(book.cover.slice())) }
}

/** An FB2 book's title, authors and cover, from its description. */
async function extractFb2(data: ArrayBuffer): Promise<ExtractedMetadata> {
  const { readFb2 } = await import('../lib/fb2')
  const { metadata, cover } = readFb2(new Uint8Array(data))
  const { title, authors, publisher, language, description } = metadata
  const patch: Partial<BookRecord> = { publisher, language, description }
  if (title) patch.title = title
  if (authors.length) patch.author = authors.join(', ')
  return { patch: chineseNames(patch), cover: cover && (await coverFrom(cover.slice())) }
}

/** A comic's title and writer (ComicInfo.xml, or its file's name), and its first page as its cover. */
async function extractComic(book: BookRecord): Promise<ExtractedMetadata> {
  const { comicMetadata } = await import('../lib/comic')
  const { comicInfo } = await window.folio.comicContents(book.id)
  const { title, author, publisher, language, description } = comicMetadata(book.title, comicInfo)
  const cover = await window.folio
    .comicPage(book.id, 0)
    .then((bytes) => coverFrom(bytes as Uint8Array<ArrayBuffer>))
    .catch(() => undefined)
  return { patch: { title, ...(author ? { author } : {}), publisher, language, description }, cover }
}

/** Read title/author/cover from the book file and store them in the library. */
export async function extractMetadata(book: BookRecord): Promise<void> {
  let result: ExtractedMetadata = { patch: {} }
  try {
    if (book.format === 'audio') {
      result = await extractAudio(book)
      if (result.cover) await window.folio.saveCover(book.id, result.cover)
      await window.folio.updateBook(book.id, { ...result.patch, metadataReady: true })
      return
    }
    if (book.format === 'comic') result = await extractComic(book)
    else {
      const data = await window.folio.readBookFile(book.id)
      if (book.format === 'epub') result = await extractEpub(data)
      else if (book.format === 'pdf') result = await extractPdf(data)
      else if (book.format === 'mobi') result = await extractMobi(data)
      else if (book.format === 'fb2') result = await extractFb2(data)
      else result = await extractTxt(data, book.title)
    }
  } catch (err) {
    console.error('Metadata extraction failed for', book.title, err)
    // a PDF locked by a password: opening it, with the password, fills in its title and author
    if ((err as Error | undefined)?.name === 'PasswordException') return
  }
  if (result.cover) await window.folio.saveCover(book.id, result.cover)
  // a book from Free books may have been saved with the catalogue's placeholder cover
  else if (result.noCover) await window.folio.clearCover(book.id)
  await window.folio.updateBook(book.id, { ...result.patch, metadataReady: true })
}

// Sequential queue so a big import doesn't open dozens of books at once.
const queued = new Set<string>()
let chain: Promise<void> = Promise.resolve()

/**
 * The longest one book holds up the queue: a broken file can leave epub.js or pdf.js
 * waiting forever. A book that takes longer is left as it is (opening it fills in its
 * title and author) and the next one starts.
 */
const EXTRACT_TIMEOUT_MS = 60_000

function oneAtATime(book: BookRecord): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      console.warn('Metadata extraction is taking too long; moving on from', book.title)
      resolve()
    }, EXTRACT_TIMEOUT_MS)
  })
  return Promise.race([extractMetadata(book), timeout]).finally(() => clearTimeout(timer))
}

export function queueMetadataExtraction(books: BookRecord[]): void {
  for (const book of books) {
    if (book.metadataReady || queued.has(book.id)) continue
    queued.add(book.id)
    chain = chain.then(() => oneAtATime(book)).catch((err) => console.error(err))
  }
}
