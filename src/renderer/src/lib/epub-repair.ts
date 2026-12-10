// What home-made EPUBs get wrong, put right as a book is read (see epub-files.ts). The
// book's file is left as it is.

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
