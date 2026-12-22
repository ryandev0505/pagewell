// What home-made EPUBs get wrong, put right as a book is read (see epub-files.ts). The
// book's file is left as it is.
import type JSZip from 'jszip'

/** HTML's elements without content: the ones for which <x/> means the same as in XHTML. */
const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '))

/**
 * XHTML's empty elements (<title/>, <a id="p1"/>) with an end tag, for a parser of HTML:
 * that takes them for start tags, and an empty <title/> swallows the chapter.
 */
export function closeEmptyElements(markup: string): string {
  // (the lookahead keeps a long name from being tried at every length)
  return markup.replace(/<([a-z][^\s/<>]*)(?=[\s/])([^<>]*)\/>/gi, (tag, name: string, rest: string) =>
    VOID.has(name.toLowerCase()) ? tag : `<${name}${rest}></${name}>`
  )
}

/** XML with every & that starts no entity XML knows written as &amp;. */
export function escapeAmpersands(xml: string): string {
  return xml.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);)/gi, '&amp;')
}

const CONTAINER = 'META-INF/container.xml'

/** What JSZip keeps of a file in a zip, as far as tellOfDamage has to know it. */
interface Packed {
  uncompressedSize: number
  getContentWorker?(): Unpacking
}
interface Unpacking {
  streamInfo: { data_length?: number }
  previous: unknown
  end(): boolean
  error(err: Error): boolean
}

/**
 * Has a file whose data is damaged fail when it is read. JSZip finds out when what it unpacked
 * isn't as long as it should be, and throws that where nobody hears it: whoever asked for the file
 * waits for ever, and a search, or the count of the pages, with them.
 */
function tellOfDamage(entry: JSZip.JSZipObject): JSZip.JSZipObject {
  const packed = (entry as unknown as { _data?: Packed })._data
  if (!packed?.getContentWorker || Object.hasOwn(packed, 'getContentWorker')) return entry
  const start = packed.getContentWorker
  packed.getContentWorker = function () {
    const worker = start.call(this)
    const { end } = worker
    worker.end = function () {
      if (this.streamInfo.data_length === packed.uncompressedSize) return end.call(this)
      // (the error is for whoever reads: what comes before has come to its end)
      this.previous = null
      return this.error(new Error(`${entry.name} is damaged`))
    }
    return worker
  }
  return entry
}

/**
 * An EPUB's zip that also finds a file under a name in another case (Ch1.xhtml for
 * ch1.xhtml, the same file on Windows, where such books are made), and a book zipped along
 * with the folder it was in.
 */
export function forgivingZip(zip: JSZip): JSZip {
  const paths = Object.keys(zip.files)
  const container = zip.file(CONTAINER) ? CONTAINER : paths.find((path) => path.endsWith(`/${CONTAINER}`))
  const folder = container?.slice(0, -CONTAINER.length) ?? ''
  const book = folder ? (zip.folder(folder.slice(0, -1)) ?? zip) : zip
  const inAnyCase = new Map(paths.filter((path) => path.startsWith(folder)).map((path) => [path.slice(folder.length).toLowerCase(), path.slice(folder.length)]))
  const find = book.file.bind(book) as (path: string) => JSZip.JSZipObject | null
  book.file = ((path: string, ...rest: unknown[]) => {
    if (typeof path !== 'string' || rest.length) return (find as (...args: unknown[]) => unknown)(path, ...rest)
    const other = inAnyCase.get(path.toLowerCase())
    const entry = find(path) ?? (other === undefined ? null : find(other))
    return entry && tellOfDamage(entry)
  }) as JSZip['file']
  return book
}
