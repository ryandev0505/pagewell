/**
 * www.gutenberg.org goes down for maintenance now and then, which leaves Free Books
 * without covers or downloads. The Project Gutenberg Literary Archive Foundation serves
 * the same files at gutenberg.pglaf.org, so the app falls back to it.
 */
export const GUTENBERG_MIRROR = 'https://gutenberg.pglaf.org'

/**
 * How long www.gutenberg.org gets to start answering before the mirror is asked instead.
 * A site that is down doesn't always say so: it can take the request and never answer.
 */
export const GUTENBERG_WAIT_MS = 10_000

/** The EPUB links Gutendex lists, and the cached file each one redirects to. */
const EPUB_FILES: Record<string, (id: string) => string> = {
  'epub3.images': (id) => `pg${id}-images-3.epub`,
  'epub.images': (id) => `pg${id}-images.epub`,
  'epub.noimages': (id) => `pg${id}.epub`
}

/**
 * The mirror's copy of a www.gutenberg.org book file or cover, or null when the link
 * isn't one the mirror has.
 */
export function gutenbergMirror(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  const host = url.hostname.toLowerCase()
  if (!/^https?:$/.test(url.protocol) || (host !== 'www.gutenberg.org' && host !== 'gutenberg.org')) return null
  const cached = /^\/cache\/epub\/(\d+)\/([\w-]+(?:\.[\w-]+)*)$/.exec(url.pathname)
  if (cached) return `${GUTENBERG_MIRROR}/cache/epub/${cached[1]}/${cached[2]}`
  const ebook = /^\/ebooks\/(\d+)\.(epub3\.images|epub\.images|epub\.noimages)$/.exec(url.pathname)
  if (ebook) return `${GUTENBERG_MIRROR}/cache/epub/${ebook[1]}/${EPUB_FILES[ebook[2]](ebook[1])}`
  return null
}
