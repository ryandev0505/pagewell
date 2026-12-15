/**
 * Comics: a CBZ, or a ZIP of pictures. The reader opens one as a book of fixed pages made
 * from it when it is opened, as it opens a Kindle book, so whatever it does with a comic in
 * EPUB (two pages meeting at the fold, the place read, bookmarks) it does with this.
 *
 * The book made holds no pictures: each page names one by its address (folio://comic/…),
 * and the main process reads it from the comic's file when the page is shown (main/comic.ts).
 */

import JSZip from 'jszip'
import type { ComicContents, ComicPage } from '@shared/types'
import { turnsRightToLeft } from '../reader/published-layout'
import { escapeXml } from './txt'
import { browserParse, child, childElements, nameOf, parseUntrustedXml, textOf, type ParseXml } from './xml'

/** Where the main process serves a page of a comic. */
export const comicPageUrl = (id: string, page: number): string => `folio://comic/${encodeURIComponent(id)}/${page}`

/** What a comic says of itself, from its ComicInfo.xml or its file's name. */
export interface ComicMetadata {
  title: string
  author?: string
  publisher?: string
  language?: string
  description?: string
  /** its pages turn right to left, unless the reader says otherwise */
  rightToLeft: boolean
}

/**
 * A comic's file name as a title: underscores as spaces, without the tags that releases
 * carry: [groups] at either end, and at the end a (year) or a (word), as in "[Group]
 * Akira_v01 (1984) (Digital)". What is in brackets and tells books apart stays: (Vol. 1),
 * (第1卷), (上).
 */
export function cleanComicName(name: string): string {
  const spaced = name.replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  let title = spaced.replace(/^(?:\[[^\]]*\]\s*)+/, '')
  for (;;) {
    const shorter = title.replace(/\s*(?:\[[^\]]*\]|\((?:\d{4}(?:-\d{4})?|[A-Za-z][A-Za-z .,&+-]*)\))\s*$/, '')
    if (shorter === title) break
    title = shorter
  }
  return title.trim() || spaced
}

/** A comic's title, writer and reading direction: what its ComicInfo.xml says, or its file's name. */
export function comicMetadata(fileTitle: string, comicInfo: string | undefined, parse: ParseXml = browserParse): ComicMetadata {
  const said = new Map<string, string>()
  if (comicInfo) {
    try {
      const root = parseUntrustedXml(comicInfo, parse).documentElement
      // (read by an HTML parser, when it has faults, the elements are in its body)
      const info = nameOf(root) === 'comicinfo' ? root : child(child(root, 'body'), 'comicinfo')
      for (const el of info ? childElements(info) : []) {
        const text = textOf(el)
        if (text && !said.has(nameOf(el))) said.set(nameOf(el), text)
      }
    } catch (err) {
      console.warn('ComicInfo.xml could not be read', err)
    }
  }
  const series = said.get('series')
  const number = said.get('number') ?? said.get('volume')
  const language = said.get('languageiso')
  return {
    title: (series ? (number ? `${series} ${number}` : series) : said.get('title')) ?? cleanComicName(fileTitle),
    author: said.get('writer') ?? said.get('penciller'),
    publisher: said.get('publisher'),
    language,
    description: said.get('summary')?.slice(0, 2000),
    rightToLeft: said.get('manga')?.toLowerCase() === 'yesandrighttoleft' || turnsRightToLeft(language)
  }
}

/** The size a page is given when its picture's isn't known and no other page's is. */
const USUAL_PAGE = { width: 1000, height: 1500 }

const isWide = (page: ComicPage): boolean => !!page.width && !!page.height && page.width > page.height

interface MadePage {
  name: string
  /** the picture, by its index in the comic */
  picture: number
  width: number
  height: number
  side?: 'left' | 'right'
}

/**
 * The pages of the book. A drawing across two pages, scanned as one wide picture, is cut at
 * the fold into two pages that face each other, so it is shown across the whole spread and
 * not shrunk into half of it. The half read first comes first whichever way the pages turn,
 * so a saved place means the same page after the direction is changed. In a comic whose
 * pages are all wide (a collection of strips), a wide picture is a page.
 */
export function madePages(pages: ComicPage[], rightToLeft: boolean): { pages: MadePage[]; wide: boolean } {
  const known = pages.filter((p) => p.width && p.height)
  const wide = known.filter(isWide).length * 2 > known.length
  // a page whose size isn't known is as large as most of the others: the one in the middle
  const middle = [...known].sort((a, b) => a.height! / a.width! - b.height! / b.width!)[known.length >> 1]
  const usual = middle ? { width: middle.width!, height: middle.height! } : USUAL_PAGE
  const made = pages.flatMap((page, picture): MadePage[] => {
    const name = `page${String(picture + 1).padStart(4, '0')}`
    const { width, height } = page.width && page.height ? { width: page.width, height: page.height } : usual
    if (wide || !isWide(page)) return [{ name, picture, width, height }]
    const sides = rightToLeft ? (['right', 'left'] as const) : (['left', 'right'] as const)
    return sides.map((side, i) => ({ name: `${name}-${i + 1}`, picture, width: width / 2, height, side }))
  })
  return { pages: made, wide }
}

/** The chapters of a comic: the folders its pages are in, when there are several with names. */
function chapters(contents: ComicContents, made: MadePage[]): { label: string; href: string }[] {
  const out: { label: string; href: string }[] = []
  let last: string | undefined
  contents.pages.forEach(({ folder }, picture) => {
    if (!folder || folder === last) return
    last = folder
    const page = made.find((p) => p.picture === picture)
    if (page) out.push({ label: folder.split('/').pop()!, href: `${page.name}.xhtml` })
  })
  return out.length > 1 ? out : []
}

function pageMarkup(id: string, page: MadePage): string {
  const { width, height, side } = page
  // (epub.js reads the size as whole pixels)
  const w = Math.round(width)
  // A half shows its side of the whole picture, which is twice as wide as the page. The left
  // one goes on for a pixel past the fold, under the edge of its place: a page scaled to the
  // window ends between two pixels, which left a pale line down the middle of the drawing.
  const box = !side
    ? `left:0;width:${w}px;object-fit:contain`
    : side === 'left'
      ? `left:0;width:${w * 2}px;clip-path:inset(0 ${w - 1}px 0 0)`
      : `left:${-w}px;width:${w * 2}px;clip-path:inset(0 0 0 ${w}px)`
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><meta charset="utf-8"/><title>${page.picture + 1}</title><meta name="viewport" content="width=${w}, height=${height}"/>
<style>html,body{margin:0;padding:0}body{position:relative;width:${w}px;height:${height}px}img{position:absolute;top:0;height:${height}px;${box}}</style></head>
<body><img src="${escapeXml(comicPageUrl(id, page.picture))}" alt=""/></body>
</html>`
}

/**
 * The comic as an EPUB of fixed pages. The same file always makes the same pages, so places
 * in it stay where they were: a change to what this makes moves the places readers saved.
 */
export async function comicToEpub(id: string, contents: ComicContents, metadata: ComicMetadata): Promise<ArrayBuffer> {
  if (!contents.pages.length) throw new Error('No pictures in this comic')
  const { pages, wide } = madePages(contents.pages, metadata.rightToLeft)
  const dc = (tag: string, value: string | undefined): string => (value ? `<dc:${tag}>${escapeXml(value)}</dc:${tag}>` : '')
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  )
  for (const page of pages) zip.file(`OEBPS/${page.name}.xhtml`, pageMarkup(id, page))
  const toc = chapters(contents, pages).map((c) => `<li><a href="${c.href}">${escapeXml(c.label)}</a></li>`)
  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${escapeXml(metadata.title)}</title></head><body><nav epub:type="toc"><ol>${toc.join('')}</ol></nav></body></html>`
  )
  zip.file(
    'OEBPS/content.opf',
    [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">',
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">',
      `<dc:identifier id="book-id">${escapeXml(`urn:pagewell:comic:${id}`)}</dc:identifier>`,
      dc('title', metadata.title),
      dc('creator', metadata.author),
      dc('language', metadata.language ?? 'und'),
      '<meta property="dcterms:modified">2000-01-01T00:00:00Z</meta>',
      '<meta property="rendition:layout">pre-paginated</meta>',
      // pages wider than they are tall are read one at a time
      `<meta property="rendition:spread">${wide ? 'none' : 'auto'}</meta>`,
      '</metadata>',
      '<manifest>',
      '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
      ...pages.map((p) => `<item id="${p.name}" href="${p.name}.xhtml" media-type="application/xhtml+xml"/>`),
      '</manifest>',
      `<spine page-progression-direction="${metadata.rightToLeft ? 'rtl' : 'ltr'}">`,
      ...pages.map((p) => `<itemref idref="${p.name}"${p.side ? ` properties="page-spread-${p.side}"` : ''}/>`),
      '</spine>',
      '</package>'
    ].join('\n')
  )
  return zip.generateAsync({ type: 'arraybuffer', compression: 'STORE' })
}
