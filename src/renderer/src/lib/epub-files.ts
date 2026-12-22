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
  zip: JSZip
  open(input: unknown, isBase64?: boolean): Promise<JSZip>
  urlCache: Record<string, string>
  request(url: string, type?: string): Promise<unknown>
  createUrl(url: string, options?: { base64?: boolean }): Promise<string>
  getText(url: string): Promise<string> | undefined
  getBlob(url: string): Promise<Blob> | undefined
  handleResponse(response: unknown, type: string): unknown
}

/** The start of a file that is XHTML, whatever its name says. */
const XHTML = /^\s*<\?xml|\bxmlns\s*=\s*["']http:\/\/www\.w3\.org\/1999\/xhtml["']/

const isFaulty = (doc: unknown): boolean => doc instanceof Document && doc.getElementsByTagName('parsererror').length > 0

function patchArchive(): void {
  const proto = (Archive as unknown as { prototype: ArchiveProto }).prototype
  const { open, request, createUrl, handleResponse } = proto
  proto.open = async function (this: ArchiveProto, input, isBase64) {
    const opened = await open.call(this, input, isBase64)
    this.zip = forgivingZip(this.zip)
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
    return (this.urlCache[url] = URL.createObjectURL(await file))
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

/** A book whose contents file is missing has the older kind of contents (the NCX), or none; it never opened. */
function patchContents(): void {
  const proto = (EpubBook as unknown as { prototype: { loadNavigation(packaging: Partial<Packaging>): Promise<unknown> } }).prototype
  const load = proto.loadNavigation
  proto.loadNavigation = function (packaging) {
    return load
      .call(this, packaging)
      .catch(() => load.call(this, { ncxPath: packaging.ncxPath }))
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
  const { createCssFile } = proto
  // A file that the book lists and doesn't have, or a damaged one, has no address, and keeps its
  // place in the list: left out of it, each file after it was shown as the next one.
  proto.replacements = async function (this: ResourcesProto) {
    const address = (url: string): Promise<string | undefined> =>
      this.createUrl(this.settings.resolver(url)).catch((err: unknown) => {
        console.warn('a file of the book could not be read', url, err)
        return undefined
      })
    return (this.replacementUrls = await Promise.all(this.urls.map(address)))
  }
  const from = (resources: ResourcesProto, url: string): Readdress => readdress(resources.relativeTo(url), resources.replacementUrls)
  proto.substitute = function (this: ResourcesProto, markup, url) {
    return readdressMarkup(markup, from(this, url))
  }
  proto.createCssFile = async function (this: ResourcesProto, href) {
    // (a sheet from the web is epub.js's to pass over)
    if (/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(href) || !this.settings.archive) return createCssFile.call(this, href)
    const absolute = this.settings.resolver(href)
    const css = await this.settings.archive.getText(absolute)?.catch(() => undefined)
    if (css === undefined) return undefined
    return URL.createObjectURL(new Blob([readdressStyles(css, from(this, absolute))], { type: 'text/css' }))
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
