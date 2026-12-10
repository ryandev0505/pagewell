// Opening an EPUB file with epub.js 0.3.93, which is made for books without faults.
// Home-made ones have some: these patches read what is there (see epub-repair.ts).
import ePub, { Book } from 'epubjs'
import Archive from 'epubjs/src/archive'
import { closeEmptyElements, escapeAmpersands } from './epub-repair'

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
  handleResponse(response: unknown, type: string): unknown
}

/** The start of a file that is XHTML, whatever its name says. */
const XHTML = /^\s*<\?xml|\bxmlns\s*=\s*["']http:\/\/www\.w3\.org\/1999\/xhtml["']/

const isFaulty = (doc: unknown): boolean => doc instanceof Document && doc.getElementsByTagName('parsererror').length > 0

function patchArchive(): void {
  const proto = (Archive as unknown as { prototype: ArchiveProto }).prototype
  const { handleResponse } = proto
  proto.handleResponse = function (this: ArchiveProto, response, extension) {
    // (a path's extension, as its file has it: CH1.XHTML)
    const type = extension?.toLowerCase()
    if (typeof response !== 'string') return handleResponse.call(this, response, type)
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

let applied = false

function applyFilePatches(): void {
  if (applied) return
  applied = true
  patchArchive()
}
