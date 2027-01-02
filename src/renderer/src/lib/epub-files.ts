// Opening an EPUB file with epub.js 0.3.93, which is made for books without faults.
// Home-made ones have some: these patches read what is there (see epub-repair.ts).
import ePub, { Book } from 'epubjs'
import Archive from 'epubjs/src/archive'
import EpubBook from 'epubjs/src/book'
import Resources from 'epubjs/src/resources'
import Path from 'epubjs/src/utils/path'
import type JSZip from 'jszip'
import { type Readdress, readdress, readdressMarkup, readdressStyles } from './epub-addresses'
import { closeEmptyElements, escapeAmpersands, forgivingZip } from './epub-repair'
import { keepDom } from './keep-dom'
import { svgAsPage } from './svg-page'

/**
 * Opens an EPUB. `ready` fails when epub.js cannot open the file (no zip, no package
 * document): that it tells of only by an event, and its own promise never settles.
 */
export function openEpub(data: ArrayBuffer): { book: Book; ready: Promise<unknown> } {
  applyFilePatches()
  const book = ePub(data)
  const failed = new Promise<never>((_, reject) => (book as unknown as { on(event: string, f: (err: Error) => void): void }).on('openFailed', reject))
  return { book, ready: Promise.race([book.ready, failed]) }
}

interface ArchiveProto {
  /** (none once the book is closed) */
  zip?: JSZip
  open(input: unknown, isBase64?: boolean): Promise<JSZip>
  urlCache: Record<string, string>
  request(url: string, type?: string): Promise<unknown>
  createUrl(url: string, options?: { base64?: boolean }): Promise<string>
  destroy(): void
  getText(url: string): Promise<string> | undefined
  getBlob(url: string): Promise<Blob> | undefined
  handleResponse(response: unknown, type: string): unknown
}

/** The start of a file that is XHTML, whatever its name says. */
const XHTML = /^\s*<\?xml|\bxmlns\s*=\s*["']http:\/\/www\.w3\.org\/1999\/xhtml["']/

const isFaulty = (doc: unknown): boolean => doc instanceof Document && doc.getElementsByTagName('parsererror').length > 0

function patchArchive(): void {
  const proto = (Archive as unknown as { prototype: ArchiveProto }).prototype
  const { open, request, createUrl, destroy } = proto
  const { handleResponse: read } = proto
  const handleResponse = function (this: ArchiveProto, response: unknown, type: string): unknown {
    const file = read.call(this, response, type)
    return file instanceof Document ? keepDom(file) : file
  }
  proto.open = async function (this: ArchiveProto, input, isBase64) {
    const opened = await open.call(this, input, isBase64)
    if (this.zip) this.zip = forgivingZip(this.zip)
    return opened
  }
  // epub.js waits for ever for a file that can't be read: it only hears of one that was. (Its own
  // error for one the book doesn't have is as it was: such a chapter is passed over.)
  proto.request = async function (this: ArchiveProto, url, type) {
    const file = type === 'blob' ? this.getBlob(url) : this.getText(url)
    if (!file) return request.call(this, url, type)
    return this.handleResponse(await file, type || new Path(url).extension)
  }
  // (nor did the others of a book's pictures ever come, when one was damaged)
  proto.createUrl = async function (this: ArchiveProto, url, options) {
    const file = !options?.base64 && !(url in this.urlCache) && this.getBlob(url)
    if (!file) return createUrl.call(this, url, options)
    const blob = await file
    // (read when the book was closed already)
    if (!this.zip) throw new Error(`The book was closed: ${url}`)
    // (a cover is asked for twice at once)
    return (this.urlCache[url] ??= URL.createObjectURL(blob))
  }
  // epub.js lets go of the files' names, not of their addresses: the library held every file of
  // every book added to it, until it was closed
  proto.destroy = function (this: ArchiveProto) {
    for (const address of Object.values(this.urlCache)) URL.revokeObjectURL(address)
    destroy.call(this)
  }
  proto.handleResponse = function (this: ArchiveProto, response, extension) {
    // (a path's extension, as its file has it: CH1.XHTML)
    const type = extension?.toLowerCase()
    if (typeof response !== 'string') return handleResponse.call(this, response, type)
    // a page that is an SVG document: read as the page of XHTML that holds it, as epub.js reads only those
    if (type === 'svg') {
      const page = svgAsPage(response)
      if (page) return proto.handleResponse.call(this, page, 'xhtml')
    }
    // epub.js reads a chapter named .html as HTML; as a rule it is XHTML
    if (type === 'html' || type === 'htm') {
      return handleResponse.call(this, XHTML.test(response.slice(0, 1000)) ? closeEmptyElements(response) : response, type)
    }
    const doc = handleResponse.call(this, response, type)
    if (!isFaulty(doc)) return doc
    // A parser of XML stops at the first fault, and the rest of the chapter is not shown.
    // One of HTML reads on; what is no chapter (the package document, the NCX) has names
    // only XML keeps, and its usual fault is an & of its own.
    return type === 'xhtml' ? handleResponse.call(this, closeEmptyElements(response), 'html') : handleResponse.call(this, escapeAmpersands(response), type)
  }
}

interface Packaging {
  toc?: unknown
  navPath?: string
  ncxPath?: string
  spine: { idref?: string; href?: string }[]
  manifest: Record<string, { href?: string } | undefined>
}

interface PlacedBook {
  path: { relative(path: string): string }
  spine: { get(target: string): { href: string } | null }
}

/**
 * Where a link in one of a book's files leads, as the book's chapters are known: the file's path
 * from the package document, and the name of the place in it. (A chapter's address is given as
 * the book lists it: epub.js takes another spelling of it for a place in the chapter.)
 *
 * @param from the file the link is in, its path in the book
 */
export function linkTarget(book: unknown, from: string, href: string): string | null {
  try {
    const { path, spine } = book as PlacedBook
    const url = new URL(href, new URL(from, 'http://book/'))
    const file = path.relative(decodeURIComponent(url.pathname))
    return (spine.get(file)?.href ?? file) + url.hash
  } catch {
    return null
  }
}

interface ContentsEntry {
  href: string
  subitems?: ContentsEntry[]
}

interface ContentsBook extends PlacedBook {
  resolve(path: string): string
  loadNavigation(packaging: Partial<Packaging>): Promise<{ toc: ContentsEntry[] }>
}

/**
 * A book whose contents file is missing has the older kind of contents (the NCX), or none; it
 * never opened.
 *
 * The addresses in the contents are from the folder these are in, and epub.js took them to be
 * from the package document's: with the contents in a folder (as Sigil has them), an entry for a
 * place in a chapter led to the chapter's start, and one of two chapters named alike to the first.
 */
function patchContents(): void {
  const proto = (EpubBook as unknown as { prototype: ContentsBook }).prototype
  const load = proto.loadNavigation
  proto.loadNavigation = function (packaging) {
    const from = async (files: Partial<Packaging>): ReturnType<typeof load> => {
      const contents = await load.call(this, files)
      const file = files.navPath || files.ncxPath
      const place = (entry: ContentsEntry): void => {
        const target = file && entry.href ? linkTarget(this, this.resolve(file), entry.href) : null
        // (some books have them from the package document all the same)
        if (target && this.spine.get(target)) entry.href = target
        entry.subitems?.forEach(place)
      }
      contents.toc.forEach(place)
      return contents
    }
    return from(packaging)
      .catch(() => from({ ncxPath: packaging.ncxPath }))
      .catch(() => load.call(this, {}))
  }
}

interface BookProto {
  archive?: { zip: JSZip }
  resolve(path: string): string
  unpack(packaging: Packaging): unknown
}

/** Whether a book's file holds what its package document lists under a path. */
function holds(book: BookProto, href: string | undefined): boolean {
  if (!href || !book.archive) return !!href
  try {
    return book.archive.zip.file(decodeURIComponent(book.resolve(href).slice(1))) !== null
  } catch {
    return true // no path that can be looked up here: epub.js has its own way
  }
}

/**
 * A reading order without what the book does not hold: a chapter whose file is missing was
 * a blank page, and pages could not be turned past an entry that names no file at all.
 */
function patchReadingOrder(): void {
  const proto = (EpubBook as unknown as { prototype: BookProto }).prototype
  const unpack = proto.unpack
  proto.unpack = function (this: BookProto, packaging) {
    packaging.spine = packaging.spine.filter((item) => holds(this, packaging.manifest[item.idref ?? '']?.href ?? item.href))
    return unpack.call(this, packaging)
  }
}

interface ResourcesProto {
  settings: { archive?: ArchiveProto; resolver(href: string): string }
  urls: string[]
  replacements(): Promise<(string | undefined)[]>
  createUrl(url: string): Promise<string>
  replacementUrls: (string | undefined)[]
  relativeTo(absolute: string): string[]
  substitute(markup: string, url: string): string
  createCssFile(href: string): Promise<string | undefined>
}

/** Each file of a book in its own place (epub-addresses.ts), in the chapters and in the style sheets. */
function patchAddresses(): void {
  const proto = (Resources as unknown as { prototype: ResourcesProto }).prototype
  const { createCssFile, substitute } = proto
  // A file that the book lists and doesn't have, or a damaged one, has no address, and keeps its
  // place in the list: left out of it, each file after it was shown as the next one.
  proto.replacements = async function (this: ResourcesProto) {
    const { archive, resolver } = this.settings
    const address = async (url: string): Promise<string | undefined> => {
      try {
        return await this.createUrl(resolver(url))
      } catch (err) {
        // (none is missed in a book that was closed meanwhile)
        if (!archive || archive.zip) console.warn('a file of the book could not be read', url, err)
        return undefined
      }
    }
    return (this.replacementUrls = await Promise.all(this.urls.map(address)))
  }
  // (an entry can name no file, or one with a % that is only a %)
  const { relativeTo } = proto
  proto.relativeTo = function (this: ResourcesProto, absolute) {
    try {
      return relativeTo.call(this, absolute)
    } catch {
      const base = new Path(absolute)
      return this.urls.map((href) => {
        try {
          return base.relative(this.settings.resolver(href))
        } catch {
          return ''
        }
      })
    }
  }
  const from = (resources: ResourcesProto, url: string): Readdress => readdress(resources.relativeTo(url), resources.replacementUrls)
  proto.substitute = function (this: ResourcesProto, markup, url) {
    try {
      return readdressMarkup(markup, from(this, url))
    } catch (err) {
      // (a chapter in some way too much for it: shown as epub.js has it)
      console.warn('the addresses of a chapter could not be replaced', url, err)
      return substitute.call(this, markup, url)
    }
  }
  proto.createCssFile = async function (this: ResourcesProto, href) {
    const { archive, resolver } = this.settings
    // (a sheet from the web is epub.js's to pass over)
    if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(href) || !archive) return createCssFile.call(this, href)
    let absolute: string
    let css: string | undefined
    try {
      absolute = resolver(href)
      css = await archive.getText(absolute)
      if (css !== undefined) css = readdressStyles(css, from(this, absolute))
    } catch {
      return undefined
    }
    if (css === undefined || !archive.zip) return undefined
    const address = URL.createObjectURL(new Blob([css], { type: 'text/css' }))
    // (let go with the others, under a name that none of them has)
    archive.urlCache[`${absolute}?`] = address
    return address
  }
}

let applied = false

function applyFilePatches(): void {
  if (applied) return
  applied = true
  patchArchive()
  patchContents()
  patchReadingOrder()
  patchAddresses()
}
