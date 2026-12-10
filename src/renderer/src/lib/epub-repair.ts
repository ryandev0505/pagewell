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
    return find(path) ?? (other === undefined ? null : find(other))
  }) as JSZip['file']
  return book
}
