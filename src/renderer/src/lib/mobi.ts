/**
 * Kindle books: MOBI (Mobipocket, the older Kindle format) and AZW3 (KF8, the newer one,
 * which a .mobi often carries too). The library reads a book's title, author and cover from
 * its headers. The reader opens it as an EPUB made from it when it is opened, as it opens a
 * TXT, so whatever the reader does with an EPUB it does with a Kindle book; the file itself
 * is never changed.
 *
 * foliate-js's mobi.js reads the book. Each part is loaded as Foliate loads it, and the
 * blob: URLs it gives pictures, style sheets and fonts become files of the EPUB again.
 */

import JSZip from 'jszip'
import type { MobiBook, MobiTocItem } from 'foliate-js/mobi.js'
import { LOCKED_BOOK } from '@shared/drm'
import { keepDom } from './keep-dom'
import { escapeXml } from './txt'

/** What the reader is told when a Kindle book is in a format Pagewell can't open (KFX, Topaz). */
export const OTHER_KINDLE = 'other-kindle-format'

export interface MobiFile {
  kind: 'mobi'
  /** its text is encrypted (DRM): only the store's app can open it */
  encrypted: boolean
  title?: string
  authors: string[]
  language?: string
  publisher?: string
  description?: string
  /** the cover picture, as the file stores it (JPEG, PNG or GIF) */
  cover?: Uint8Array
}

export type KindleFile = MobiFile | { kind: 'other-kindle' } | { kind: 'unknown' }

const NONE = 0xffffffff

/** MOBI's text encodings. */
const ENCODINGS: Record<number, string> = { 1252: 'windows-1252', 65001: 'utf-8' }

/** Windows language ids (the low byte of a locale), for a book whose EXTH names no language. */
const LANGUAGES: Record<number, string[]> = {
  4: ['zh', 'zh-TW', 'zh-CN', 'zh-HK', 'zh-SG'],
  7: ['de'],
  9: ['en', 'en-US', 'en-GB'],
  10: ['es'],
  12: ['fr'],
  16: ['it'],
  17: ['ja'],
  18: ['ko'],
  19: ['nl'],
  22: ['pt'],
  25: ['ru']
}

function unescapeHtml(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&(lt|gt|quot|apos|nbsp);/g, (_, name: string) => ({ lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' })[name] ?? '')
    .replace(/&amp;/g, '&')
}

/** The EXTH records of a MOBI header, by type (a type can repeat: several authors). */
function exthRecords(bytes: Uint8Array): Map<number, Uint8Array[]> {
  const records = new Map<number, Uint8Array[]>()
  if (bytes.length < 12 || String.fromCharCode(...bytes.subarray(0, 4)) !== 'EXTH') return records
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = 12
  for (let i = 0, count = view.getUint32(8); i < count && at + 8 <= bytes.length; i++) {
    const type = view.getUint32(at)
    const length = view.getUint32(at + 4)
    if (length < 8 || at + length > bytes.length) break
    records.set(type, [...(records.get(type) ?? []), bytes.subarray(at + 8, at + length)])
    at += length
  }
  return records
}

/**
 * What kind of Kindle file this is and, for a MOBI or AZW3, its title, authors, language and
 * cover, read from its headers alone (as they are in a book locked by DRM too). KFX and
 * Topaz, Amazon's other formats, are told apart so the reader can say why they don't open.
 */
export function readKindleFile(bytes: Uint8Array): KindleFile {
  const ascii = (at: number, length: number): string => String.fromCharCode(...bytes.subarray(at, at + length))
  if (['CONT', 'TPZ0'].includes(ascii(0, 4)) || (bytes[0] === 0xea && ascii(1, 6) === 'DRMION')) return { kind: 'other-kindle' }
  if (bytes.length < 86 || ascii(60, 8) !== 'BOOKMOBI') return { kind: 'unknown' }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const records = view.getUint16(76)
  const recordStart = (i: number): number => (i < records ? view.getUint32(78 + i * 8) : bytes.length)
  const start = recordStart(0)
  const end = Math.min(recordStart(1), bytes.length)
  if (end - start < 132 || ascii(start + 16, 4) !== 'MOBI') return { kind: 'unknown' }
  const header = bytes.subarray(start, end)
  const at = new DataView(header.buffer, header.byteOffset, header.byteLength)
  const decoder = new TextDecoder(ENCODINGS[at.getUint32(28)] ?? 'utf-8')
  const exth = at.getUint32(128) & 0x40 ? exthRecords(header.subarray(16 + at.getUint32(20))) : new Map<number, Uint8Array[]>()
  const texts = (type: number): string[] => (exth.get(type) ?? []).map((b) => unescapeHtml(decoder.decode(b)).trim()).filter(Boolean)
  const number = (type: number): number | undefined => {
    const b = exth.get(type)?.[0]
    return b && b.length >= 4 ? new DataView(b.buffer, b.byteOffset, 4).getUint32(0) : undefined
  }

  const titleOffset = at.getUint32(84)
  const titleLength = at.getUint32(88)
  const fullName = titleOffset + titleLength <= header.length ? decoder.decode(header.subarray(titleOffset, titleOffset + titleLength)) : ''
  const locale = LANGUAGES[header[95]]
  const coverOffset = [number(201), number(202)].find((n) => n !== undefined && n !== NONE)
  const coverRecord = coverOffset === undefined ? undefined : at.getUint32(108) + coverOffset
  const cover =
    coverRecord !== undefined && coverRecord < records ? bytes.subarray(recordStart(coverRecord), Math.min(recordStart(coverRecord + 1), bytes.length)) : undefined
  return {
    kind: 'mobi',
    encrypted: at.getUint16(12) !== 0,
    title: texts(503)[0] ?? (unescapeHtml(fullName).trim() || undefined),
    authors: texts(100),
    language: texts(524)[0] ?? (locale ? (locale[header[94] >> 2] ?? locale[0]) : undefined),
    publisher: texts(101)[0],
    description: texts(103)[0],
    cover: cover?.length ? cover : undefined
  }
}

/** The kind of a picture or font from its first bytes, as an extension and a media type. */
export function sniff(bytes: Uint8Array): { ext: string; type: string } | undefined {
  const head = String.fromCharCode(...bytes.subarray(0, 12))
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { ext: 'jpg', type: 'image/jpeg' }
  if (head.startsWith('\x89PNG')) return { ext: 'png', type: 'image/png' }
  if (head.startsWith('GIF8')) return { ext: 'gif', type: 'image/gif' }
  if (head.startsWith('BM')) return { ext: 'bmp', type: 'image/bmp' }
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return { ext: 'webp', type: 'image/webp' }
  if (head.startsWith('wOFF')) return { ext: 'woff', type: 'font/woff' }
  if (head.startsWith('wOF2')) return { ext: 'woff2', type: 'font/woff2' }
  if (head.startsWith('OTTO')) return { ext: 'otf', type: 'font/otf' }
  if (head.startsWith('\x00\x01\x00\x00') || head.startsWith('true')) return { ext: 'ttf', type: 'font/ttf' }
  if (/^\s*(<\?xml|<svg)/.test(head)) return { ext: 'svg', type: 'image/svg+xml' }
  return undefined
}

const MEDIA_EXTENSIONS: Record<string, string> = {
  'text/css': 'css',
  'image/svg+xml': 'svg',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'application/xhtml+xml': 'xhtml'
}

/** zlib's inflate, for the fonts a KF8 book compresses. */
async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data.slice()]).stream().pipeThrough(new DecompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Resources that are text, and name pictures and fonts of their own. */
const TEXT_TYPES = ['text/css', 'image/svg+xml', 'application/xhtml+xml']

const BLOB_URL = /blob:[^\s"'()<>,]+/g
const XHTML_NS = 'http://www.w3.org/1999/xhtml'

interface Part {
  name: string
  doc: Document
  spread?: string
}

interface PackedFile {
  name: string
  type: string
  data: Uint8Array | string
}

/**
 * Markup the HTML parser took that XML can't hold: Mobipocket's own elements (mbp:nu) are
 * unwrapped, attributes with names XML doesn't allow are dropped, and the old charset
 * declaration goes (the chapter is UTF-8 now).
 */
function makeXmlSafe(doc: Document): void {
  for (const meta of doc.querySelectorAll('meta[http-equiv]')) meta.remove()
  for (const el of [...doc.querySelectorAll('*')]) {
    if (el.namespaceURI === XHTML_NS && el.localName.includes(':')) {
      el.replaceWith(...el.childNodes)
      continue
    }
    for (const attr of [...el.attributes]) {
      if (!/^(?:[A-Za-z_][\w.-]*|xml:lang|xmlns(?::\w+)?|xlink:href|epub:type)$/.test(attr.name)) el.removeAttribute(attr.name)
    }
  }
}

function serialize(doc: Document): string {
  makeXmlSafe(doc)
  // (an XHTML part keeps the declaration and doctype it came with: they make way for these)
  const xml = new XMLSerializer().serializeToString(doc).replace(/^\s*(?:<\?xml[^>]*\?>\s*|<!DOCTYPE[^>]*>\s*)*/i, '')
  return `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n${xml}`
}

/** The book's parts as documents, with the pictures and style sheets they use. */
async function loadParts(book: MobiBook): Promise<{ parts: Part[]; indexToPart: Map<number, Part>; files: PackedFile[] }> {
  // what each blob: URL foliate made stands for (a record index, or a kindle: URL)
  const sources = new Map<string, number | string>()
  const loadResource = book.loadResource.bind(book)
  book.loadResource = async (key) => {
    const url = await loadResource(key)
    sources.set(url, key)
    return url
  }

  const parts: Part[] = []
  const indexToPart = new Map<number, Part>()
  for (const [index, section] of book.sections.entries()) {
    if (!section.load) continue
    const response = await fetch(await section.load())
    const text = await response.text()
    const xhtml = (response.headers.get('content-type') ?? '').includes('xhtml')
    let doc = new DOMParser().parseFromString(text, xhtml ? 'application/xhtml+xml' : 'text/html')
    if (doc.querySelector('parsererror')) doc = new DOMParser().parseFromString(text, 'text/html')
    keepDom(doc)
    const part: Part = { name: `part${String(parts.length + 1).padStart(4, '0')}.xhtml`, doc, spread: section.pageSpread }
    parts.push(part)
    indexToPart.set(index, part)
  }

  // the files the blob: URLs stand for, named after what they were in the book
  const files: PackedFile[] = []
  const names = new Map<string, Promise<string>>()
  const fileFor = (url: string): Promise<string> => {
    let name = names.get(url)
    if (!name) {
      name = packResource(url)
      names.set(url, name)
    }
    return name
  }
  const replaceUrls = async (text: string): Promise<string> => {
    const urls = [...new Set(text.match(BLOB_URL) ?? [])]
    const found = await Promise.all(urls.map(fileFor))
    return urls.reduce((t, url, i) => t.replaceAll(url, found[i]), text)
  }
  let unnamed = 0
  const packResource = async (url: string): Promise<string> => {
    const source = sources.get(url)
    const kindle = typeof source === 'string' ? /kindle:(flow|embed):(\w+)(?:\?mime=([\w/+.-]+))?/.exec(source) : null
    // (named before the first await: the name of a file can't depend on which loads first)
    const stem = kindle ? `${kindle[1]}${kindle[2]}` : typeof source === 'number' ? `image${String(source + 1).padStart(4, '0')}` : `file${++unnamed}`
    const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer())
    const declared = kindle?.[3]
    // a style sheet is what it says it is (its first bytes say nothing); a picture or font, what its bytes say
    const said = declared ? { ext: MEDIA_EXTENSIONS[declared] ?? 'bin', type: declared } : undefined
    const kind = (declared && TEXT_TYPES.includes(declared) ? said : undefined) ?? sniff(bytes) ?? said ?? { ext: 'bin', type: 'application/octet-stream' }
    const file: PackedFile = { name: `${stem}.${kind.ext}`, type: kind.type, data: bytes }
    files.push(file)
    // a style sheet or a drawing uses pictures and fonts of its own
    if (TEXT_TYPES.includes(kind.type)) file.data = await replaceUrls(new TextDecoder().decode(bytes))
    return file.name
  }

  for (const { doc } of parts) {
    for (const el of doc.querySelectorAll('*')) {
      for (const attr of [...el.attributes]) if (attr.value.includes('blob:')) attr.value = await replaceUrls(attr.value)
    }
    for (const style of doc.querySelectorAll('style')) {
      if (style.textContent?.includes('blob:')) style.textContent = await replaceUrls(style.textContent)
    }
  }
  files.sort((a, b) => a.name.localeCompare(b.name))
  return { parts, indexToPart, files }
}

/** filepos:… and kindle:pos:… as a part and an id in it, giving the element an id when it has none. */
function linker(book: MobiBook, indexToPart: Map<number, Part>): (href: string) => Promise<string | undefined> {
  let made = 0
  return async (href) => {
    const target = await book.resolveHref(href)
    const part = target ? indexToPart.get(target.index) : undefined
    if (!target || !part) return undefined
    const el = target.anchor(part.doc)
    if (!el) return part.name
    if (!el.id) {
      const aid = el.getAttribute('aid')
      el.id = aid && !part.doc.getElementById(`aid-${aid}`) ? `aid-${aid}` : `pagewell-${++made}`
    }
    return `${part.name}#${el.id}`
  }
}

interface NavEntry {
  label: string
  href: string
  children: NavEntry[]
}

/** The book's contents, or, when it has none, its parts by their first headings. */
async function contents(book: MobiBook, parts: Part[], link: (href: string) => Promise<string | undefined>): Promise<NavEntry[]> {
  // one at a time: an element given an id is numbered in the order of the contents
  const entries = async (items: MobiTocItem[]): Promise<NavEntry[]> => {
    const out: NavEntry[] = []
    for (const item of items) {
      const href = await link(item.href).catch(() => undefined)
      const children = await entries(item.subitems ?? [])
      if (href) out.push({ label: item.label.trim() || href, href, children })
      else if (children.length) out.push({ label: item.label, href: children[0].href, children })
    }
    return out
  }
  const listed = await entries(book.toc ?? [])
  if (listed.length) return listed
  let made = 0
  return parts.flatMap((part) => {
    const heading = part.doc.querySelector('h1, h2, h3')
    const label = heading?.textContent?.replace(/\s+/g, ' ').trim()
    if (!heading || !label) return []
    heading.id ||= `pagewell-heading-${++made}`
    return [{ label, href: `${part.name}#${heading.id}`, children: [] }]
  })
}

/** A part with more text than this takes epub.js seconds to lay out: it is cut into pieces. */
const LARGE_PART = 120_000
/** About as much text as a piece of a large part holds, cut where a chapter starts if one does. */
const PIECE = 60_000
/** Less text than a piece cut at a chapter's start keeps; a shorter one runs on into the next. */
const SHORT_PIECE = 2_000

const textLength = (node: Node): number => node.textContent?.length ?? 0

/**
 * A large part cut into pieces, as a book made from one long text file (a whole novel in one
 * part) is: where the contents or a link point, or else every PIECE characters, between the
 * elements that hold the text. Each piece keeps the part's head and the elements around the
 * text. The first piece keeps the part's name; the others are named after it.
 */
function cutLargePart(part: Part, pointedAt: Set<string>): Part[] {
  const { doc } = part
  if (!doc.body || textLength(doc.body) <= LARGE_PART) return [part]
  // the element that holds the text, below wrappers that hold all of it
  let holder: Element = doc.body
  while (holder.children.length === 1 && textLength(holder) - textLength(holder.children[0]) < 100) holder = holder.children[0]
  const pieces: Node[][] = [[]]
  let size = 0
  for (const node of [...holder.childNodes]) {
    const length = textLength(node)
    const starts =
      node instanceof Element && (pointedAt.has(node.id) || [...node.querySelectorAll('[id]')].some((el) => pointedAt.has(el.id)))
    if (size > 0 && ((starts && size >= SHORT_PIECE) || size + length > PIECE)) {
      pieces.push([])
      size = 0
    }
    pieces[pieces.length - 1].push(node)
    size += length
  }
  if (pieces.length === 1) return [part]
  const wrappers: Element[] = []
  for (let el: Element | null = holder; el && el !== doc.documentElement; el = el.parentElement) wrappers.unshift(el)
  const stem = part.name.replace(/\.xhtml$/, '')
  return pieces.map((nodes, i) => {
    if (i === 0) return part
    const piece = doc.cloneNode(false) as Document
    const root = piece.appendChild(piece.importNode(doc.documentElement, false))
    if (doc.head) root.appendChild(piece.importNode(doc.head, true))
    let into: Node = root
    for (const wrapper of wrappers) {
      if (wrapper === doc.head) continue
      const copy = piece.importNode(wrapper, false) as Element
      copy.removeAttribute('id')
      into = into.appendChild(copy)
    }
    for (const node of nodes) into.appendChild(piece.adoptNode(node))
    return { name: `${stem}-${i + 1}.xhtml`, doc: piece, spread: part.spread }
  })
}

/** A part with nothing to show: no text, no picture. A blank page is all it would make. */
const isEmpty = (doc: Document): boolean =>
  !doc.body?.textContent?.trim() && !doc.body?.querySelector('img, svg, image, video, audio, object, iframe, hr, table')

/**
 * The parts as the EPUB holds them: large ones cut into pieces, empty ones left out, and the
 * links and contents that pointed into them pointed where their text now is.
 */
function settleParts(parts: Part[], nav: NavEntry[]): Part[] {
  const links = parts.flatMap(({ doc }) => [...doc.querySelectorAll('[href]')])
  const navEntries = (entries: NavEntry[]): NavEntry[] => entries.flatMap((e) => [e, ...navEntries(e.children)])
  const hrefs = [...links.map((el) => el.getAttribute('href') ?? ''), ...navEntries(nav).map((e) => e.href)]
  const pointedAt = new Map<string, Set<string>>()
  for (const href of hrefs) {
    const [file, id] = href.split('#')
    if (id) pointedAt.set(file, (pointedAt.get(file) ?? new Set()).add(id))
  }

  // where an id went: "part0003.xhtml#x" → "part0003-2.xhtml#x"
  const moved = new Map<string, string>()
  const cut = parts.flatMap((part) => {
    const pieces = cutLargePart(part, pointedAt.get(part.name) ?? new Set())
    for (const piece of pieces.slice(1)) {
      for (const el of piece.doc.querySelectorAll('[id]')) moved.set(`${part.name}#${el.id}`, `${piece.name}#${el.id}`)
    }
    return pieces
  })
  // an empty part's links go to the next part that has something in it (the last one's, to the one before)
  const full = cut.map((part) => !isEmpty(part.doc))
  const kept = full.some(Boolean) ? cut.filter((_, i) => full[i]) : cut
  const gone = new Map<string, string>()
  cut.forEach((part, i) => {
    if (kept.includes(part)) return
    const to = cut.slice(i + 1).find((_, j) => full[i + 1 + j]) ?? [...cut.slice(0, i)].reverse().find((p) => kept.includes(p))
    if (to) gone.set(part.name, to.name)
  })
  if (!moved.size && !gone.size) return cut
  const relink = (href: string): string => moved.get(href) ?? gone.get(href.split('#')[0]) ?? href
  for (const part of kept) {
    for (const el of part.doc.querySelectorAll('[href]')) {
      const href = el.getAttribute('href') ?? ''
      const to = relink(href)
      if (to !== href) el.setAttribute('href', to)
    }
  }
  for (const entry of navEntries(nav)) entry.href = relink(entry.href)
  return kept
}

function navList(entries: NavEntry[]): string {
  if (!entries.length) return ''
  const items = entries.map((e) => `<li><a href="${escapeXml(e.href)}">${escapeXml(e.label)}</a>${navList(e.children)}</li>`)
  return `<ol>${items.join('')}</ol>`
}

/**
 * The Kindle book as an EPUB: its parts in order, its pictures, style sheets and fonts, its
 * links and contents, its cover, and the way its pages turn. The same file always makes the
 * same EPUB, so places and highlights in it stay where they were: a change to what this makes
 * (a part cut elsewhere, an element added) moves the places readers saved in their books.
 */
export async function mobiToEpub(data: ArrayBuffer): Promise<ArrayBuffer> {
  const file = readKindleFile(new Uint8Array(data))
  if (file.kind === 'other-kindle') throw new Error(OTHER_KINDLE)
  if (file.kind !== 'mobi') throw new Error('Not a MOBI or AZW3 book')
  if (file.encrypted) throw new Error(LOCKED_BOOK)
  const { MOBI } = await import('foliate-js/mobi.js')
  const book = await new MOBI({ unzlib: inflate }).open(new Blob([data]))
  try {
    const { parts: loaded, indexToPart, files } = await loadParts(book)
    const link = linker(book, indexToPart)
    for (const { doc } of loaded) {
      for (const el of doc.querySelectorAll('[href]')) {
        const href = el.getAttribute('href') ?? ''
        if (!/^(filepos|kindle:pos):/i.test(href)) continue
        const to = await link(href).catch(() => undefined)
        if (to) el.setAttribute('href', to)
        else el.removeAttribute('href')
      }
    }
    const nav = await contents(book, loaded, link)
    const fixed = book.rendition?.layout === 'pre-paginated'
    // (a page of a comic is a page, whatever it holds)
    const parts = fixed ? loaded : settleParts(loaded, nav)

    const viewport = book.rendition?.viewport
    if (fixed && viewport?.width && viewport.height) {
      for (const { doc } of parts) {
        if (doc.querySelector('meta[name="viewport"]')) continue
        const meta = doc.createElementNS(XHTML_NS, 'meta')
        meta.setAttribute('name', 'viewport')
        meta.setAttribute('content', `width=${viewport.width}, height=${viewport.height}`)
        doc.head?.prepend(meta)
      }
    }

    const cover = file.cover && sniff(file.cover)
    const title = file.title ?? 'Untitled'
    const zip = new JSZip()
    zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
    zip.file(
      'META-INF/container.xml',
      '<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
    )
    for (const part of parts) zip.file(`OEBPS/${part.name}`, serialize(part.doc))
    for (const f of files) zip.file(`OEBPS/${f.name}`, f.data)
    if (cover && file.cover) zip.file(`OEBPS/cover.${cover.ext}`, file.cover)
    zip.file(
      'OEBPS/nav.xhtml',
      `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${escapeXml(title)}</title></head><body><nav epub:type="toc">${navList(nav) || '<ol></ol>'}</nav></body></html>`
    )
    const dc = (tag: string, value: string | undefined): string => (value ? `<dc:${tag}>${escapeXml(value)}</dc:${tag}>` : '')
    const spread = (s?: string): string => (s === 'left' || s === 'right' ? ` properties="page-spread-${s}"` : s === 'center' ? ' properties="rendition:page-spread-center"' : '')
    const opf = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">',
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">',
      `<dc:identifier id="book-id">${escapeXml(`urn:pagewell:mobi:${title}`)}</dc:identifier>`,
      dc('title', title),
      ...file.authors.map((a) => dc('creator', a)),
      dc('language', file.language ?? 'und'),
      dc('publisher', file.publisher),
      dc('description', file.description),
      '<meta property="dcterms:modified">2000-01-01T00:00:00Z</meta>',
      cover ? '<meta name="cover" content="cover"/>' : '',
      fixed ? '<meta property="rendition:layout">pre-paginated</meta>' : '',
      '</metadata>',
      '<manifest>',
      '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
      ...parts.map((p, i) => `<item id="p${i + 1}" href="${p.name}" media-type="application/xhtml+xml"/>`),
      ...files.map((f, i) => `<item id="r${i + 1}" href="${escapeXml(f.name)}" media-type="${f.type}"/>`),
      cover ? `<item id="cover" href="cover.${cover.ext}" media-type="${cover.type}" properties="cover-image"/>` : '',
      '</manifest>',
      `<spine${book.dir === 'rtl' ? ' page-progression-direction="rtl"' : ''}>`,
      ...parts.map((p, i) => `<itemref idref="p${i + 1}"${spread(p.spread)}/>`),
      '</spine>',
      '</package>'
    ].join('\n')
    zip.file('OEBPS/content.opf', opf)
    return await zip.generateAsync({ type: 'arraybuffer', compression: 'STORE' })
  } finally {
    book.destroy()
  }
}
