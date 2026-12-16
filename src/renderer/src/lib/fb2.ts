/**
 * FB2 (FictionBook 2): one XML file with the text, the notes and, in base64, the pictures.
 * The reader opens one as an EPUB made from it when it is opened, as it opens a TXT or a
 * Kindle book; the file itself is never changed.
 *
 * Everything in the EPUB is written here from the elements FB2 has: text is escaped, an
 * element FB2 doesn't have gives only its text, and no attribute is copied as it is. So a
 * crafted file can bring in no script, style, or address to load.
 */

import JSZip from 'jszip'
import { sniff } from './mobi'
import { escapeXml } from './txt'
import { browserParse, child, childElements, nameOf, nestsDeeper, parseUntrustedXml, textOf, type ParseXml } from './xml'

export interface Fb2Metadata {
  title?: string
  authors: string[]
  language?: string
  publisher?: string
  description?: string
}

export interface Fb2File {
  metadata: Fb2Metadata
  /** the cover picture, as the file holds it */
  cover?: Uint8Array
}

/**
 * The text of an FB2 file, in the encoding its first line names (windows-1251 for many
 * Russian books), or its byte order mark. A file that names none and isn't UTF-8 is
 * windows-1251, the one such files are in.
 */
export function decodeFb2(bytes: Uint8Array): string {
  const mark = String.fromCharCode(...bytes.subarray(0, 3))
  if (mark === '\xef\xbb\xbf') return new TextDecoder('utf-8').decode(bytes)
  if (mark.startsWith('\xff\xfe') || mark.startsWith('<\x00')) return new TextDecoder('utf-16le').decode(bytes)
  if (mark.startsWith('\xfe\xff') || mark.startsWith('\x00<')) return new TextDecoder('utf-16be').decode(bytes)
  const head = String.fromCharCode(...bytes.subarray(0, 300))
  const named = /^\s*<\?xml\b[^>]*\bencoding\s*=\s*["']\s*([\w.:-]+)\s*["']/i.exec(head)?.[1]
  // (a file whose bytes were read as a name of UTF-16 says so in UTF-16, which is told above)
  if (named && !/^utf-?16/i.test(named)) {
    try {
      return new TextDecoder(named).decode(bytes)
    } catch {
      // an encoding no browser knows: told from the bytes
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1251').decode(bytes)
  }
}

/** An attribute by its name without its prefix: FB2's links are l:href, xlink:href or href. */
function attribute(el: Element, name: string): string | undefined {
  for (let i = 0; i < el.attributes.length; i++) {
    const a = el.attributes[i]
    if (a.name.toLowerCase().replace(/^.*:/, '') === name) return a.value.trim()
  }
  return undefined
}

/**
 * The deepest a book may nest its elements: a few thousand would leave the functions below,
 * which call themselves for what an element holds, no room. Real books go some ten deep;
 * one whose paragraphs are never closed, each inside the last, up to the 512 the parser of
 * HTML stops at, and that one can be read.
 */
const DEEPEST = 600

function fictionBook(bytes: Uint8Array, parse: ParseXml): Element {
  const root = parseUntrustedXml(decodeFb2(bytes), parse).documentElement
  // (read by an HTML parser, when it has faults, the book is in its body)
  const book = nameOf(root) === 'fictionbook' ? root : child(child(root, 'body'), 'fictionbook')
  if (!book) throw new Error('Not an FB2 book')
  if (nestsDeeper(book, DEEPEST)) throw new Error('An FB2 book nested too deep')
  return book
}

/** "First Middle Last", or a nickname. */
function person(el: Element): string {
  const name = ['first-name', 'middle-name', 'last-name'].map((part) => textOf(child(el, part))).filter(Boolean)
  return name.join(' ') || textOf(child(el, 'nickname'))
}

function metadataOf(book: Element): Fb2Metadata {
  const description = child(book, 'description')
  const info = child(description, 'title-info')
  return {
    title: textOf(child(info, 'book-title')) || undefined,
    authors: info ? childElements(info).filter((el) => nameOf(el) === 'author').map(person).filter(Boolean) : [],
    language: /^[A-Za-z]{2,3}(-[A-Za-z0-9]+)*/.exec(textOf(child(info, 'lang')))?.[0],
    publisher: textOf(child(child(description, 'publish-info'), 'publisher')) || undefined,
    description: textOf(child(info, 'annotation')).slice(0, 2000) || undefined
  }
}

interface Picture {
  name: string
  type: string
  data: Uint8Array
}

/** The kinds of picture a book may hold: none that is text (SVG). */
const PICTURES = new Set(['jpg', 'png', 'gif', 'webp', 'bmp'])

/** The book's pictures by their ids, each read from its base64 the first time it is used. */
class Pictures {
  readonly used = new Map<string, Picture | null>()
  private readonly binaries = new Map<string, Element>()

  constructor(book: Element) {
    for (const el of childElements(book)) {
      const id = nameOf(el) === 'binary' ? attribute(el, 'id') : undefined
      if (id && !this.binaries.has(id)) this.binaries.set(id, el)
    }
  }

  /** The picture an <image> names, or null when the book doesn't hold it (or it is no picture). */
  of(image: Element | undefined): Picture | null {
    const id = image && attribute(image, 'href')?.replace(/^#/, '')
    const binary = id && this.binaries.get(id)
    if (!binary) return null
    const read = this.used.get(id)
    if (read !== undefined) return read
    const picture = this.read(binary)
    this.used.set(id, picture)
    return picture
  }

  private read(binary: Element): Picture | null {
    let text: string
    try {
      text = atob((binary.textContent ?? '').replace(/[^A-Za-z0-9+/=]/g, ''))
    } catch {
      return null
    }
    const data = new Uint8Array(text.length)
    for (let i = 0; i < text.length; i++) data[i] = text.charCodeAt(i)
    const kind = sniff(data)
    if (!kind || !PICTURES.has(kind.ext)) return null
    return { name: `images/image${String(this.used.size + 1).padStart(4, '0')}.${kind.ext}`, type: kind.type, data }
  }
}

const coverImage = (book: Element): Element | undefined =>
  child(child(child(child(book, 'description'), 'title-info'), 'coverpage'), 'image')

/** An FB2 book's title, authors and cover, for the library. */
export function readFb2(bytes: Uint8Array, parse: ParseXml = browserParse): Fb2File {
  const book = fictionBook(bytes, parse)
  return { metadata: metadataOf(book), cover: new Pictures(book).of(coverImage(book))?.data }
}

/** A section with more text than this is cut: epub.js takes seconds to lay out a whole novel in one file. */
const LARGE_PART = 120_000
/** About as much text as a piece of one holds. */
const PIECE = 60_000
/** Sections with this much text each, on average, are chapters, and start on a page of their own; shorter ones run on. */
const CHAPTER = 3_000

/**
 * How much text each node of a book holds, counted once from the innermost out: asked again
 * at every depth, a book of sections one in another took its text as many times over.
 */
class TextLengths {
  private readonly known = new Map<Node, number>()

  of(nodes: Node[]): number {
    return nodes.reduce((n, node) => n + this.count(node), 0)
  }

  private count(node: Node): number {
    if (node.nodeType === 3 || node.nodeType === 4) return node.nodeValue?.length ?? 0
    const known = this.known.get(node)
    if (known !== undefined) return known
    let length = 0
    for (let c = node.firstChild; c; c = c.nextSibling) if (c.nodeType !== 8) length += this.count(c)
    this.known.set(node, length)
    return length
  }
}
/** The elements that are not taken apart to cut a long text: they hold lines, not blocks, or are cut as sections are. */
const WHOLE = new Set(['p', 'v', 'title', 'subtitle', 'text-author', 'date', 'table', 'section'])
const isSection = (node: Node): boolean => node.nodeType === 1 && nameOf(node as Element) === 'section'
const isNotes = (body: Element): boolean => /^(notes|comments|footnotes)$/i.test(attribute(body, 'name') ?? '')

/** A file of the EPUB: a run of nodes of the book, and the sections that start with it. */
interface Part {
  name: string
  nodes: Node[]
  /** how deep its nodes are: 0 in the book's body, 1 in a section of it… */
  depth: number
  /** the sections it is the start of, outermost first: links to them lead to its top */
  opens: Element[]
  notes: boolean
}

interface NavEntry {
  label: string
  href: string
  children: NavEntry[]
}

/** The book as files: a chapter each, or pieces of a very long one. */
function partsOf(book: Element): Part[] {
  const parts: Part[] = []
  const lengths = new TextLengths()
  const add = (nodes: Node[], depth: number, opens: Element[], notes = false): void => {
    parts.push({ name: `part${String(parts.length + 1).padStart(4, '0')}.xhtml`, nodes, depth, opens, notes })
  }
  /** A quotation (or whatever holds blocks) too long for a file gives way to the blocks in it. */
  const opened = (node: Node): Node[] =>
    node.nodeType === 1 && !WHOLE.has(nameOf(node as Element)) && lengths.of([node]) > LARGE_PART
      ? Array.from(node.childNodes).flatMap(opened)
      : [node]
  /** Nodes in one file, or in several when their text is long. */
  const addCut = (uncut: Node[], depth: number, opens: Element[], notes = false): void => {
    if (lengths.of(uncut) <= LARGE_PART) return add(uncut, depth, opens, notes)
    const nodes = uncut.flatMap(opened)
    let piece: Node[] = []
    let size = 0
    let first = true
    const flush = (): void => {
      add(piece, depth, first ? opens : [], notes)
      first = false
      piece = []
      size = 0
    }
    for (const node of nodes) {
      const text = lengths.of([node])
      if (size && size + text > PIECE) flush()
      piece.push(node)
      size += text
    }
    if (piece.length) flush()
  }
  const holdsSomething = (nodes: Node[]): boolean => nodes.some((n) => n.nodeType === 1 || (n.nodeType !== 8 && !!n.textContent?.trim()))

  const addSection = (section: Element, depth: number, opens: Element[]): void => {
    const nodes = Array.from(section.childNodes)
    const inner = nodes.filter(isSection) as Element[]
    const own = [...opens, section]
    if (!inner.length || (lengths.of(nodes) <= LARGE_PART && lengths.of(inner) / inner.length < CHAPTER)) return addCut(nodes, depth + 1, own)
    // a part of the book: its title on a page of its own, then its chapters
    const lead = nodes.slice(0, nodes.indexOf(inner[0]))
    const rest = nodes.slice(nodes.indexOf(inner[0]))
    let waiting = own
    if (holdsSomething(lead)) {
      addCut(lead, depth + 1, own)
      waiting = []
    }
    for (const node of rest) {
      if (isSection(node)) {
        addSection(node as Element, depth + 1, waiting)
        waiting = []
      } else if (holdsSomething([node])) addCut([node], depth + 1, [])
    }
  }

  const bodies = childElements(book).filter((el) => nameOf(el) === 'body')
  // (the first body is the book, whatever its name)
  const texts = bodies.filter((body, i) => i === 0 || !isNotes(body))
  for (const body of texts) {
    let loose: Node[] = []
    const flush = (): void => {
      if (holdsSomething(loose)) addCut(loose, 0, [])
      loose = []
    }
    for (const node of Array.from(body.childNodes)) {
      if (!isSection(node)) loose.push(node)
      else {
        flush()
        addSection(node as Element, 0, [])
      }
    }
    flush()
  }
  for (const body of bodies) if (!texts.includes(body)) addCut(Array.from(body.childNodes), 0, [], true)
  return parts
}

const ALIGN = /^(left|center|right)$/
const VALIGN = /^(top|middle|bottom)$/
const INLINE: Record<string, string> = { strong: 'strong', emphasis: 'em', strikethrough: 's', sub: 'sub', sup: 'sup', code: 'code' }

/** Writes the parts as XHTML. */
class Writer {
  /** FB2's ids, and the sections without one that the contents lead to: the file and the id in it */
  private readonly places = new Map<string | Element, { part: Part; id: string }>()
  /** the first mark in the text of each note, which the note's label leads back to */
  private readonly marks = new Map<string, { part: Part; id: string }>()
  /** the id of every mark */
  private readonly markIds = new Map<Element, string>()
  private made = 0
  /** the quotations and poems the block being written is in */
  private quoted = 0

  constructor(
    parts: Part[],
    private readonly pictures: Pictures
  ) {
    for (const part of parts) {
      for (const el of part.opens) this.place(el, part)
      for (const node of part.nodes) if (node.nodeType === 1) this.placeAll(node as Element, part)
    }
    for (const part of parts) if (!part.notes) for (const node of part.nodes) this.findMarks(node, part)
  }

  private place(el: Element, part: Part): void {
    // (of two elements with one id, the first has it)
    const id = attribute(el, 'id')
    const own = id && !this.places.has(id) ? id : undefined
    if (!own && nameOf(el) !== 'section') return
    // (FB2's ids can be anything; ours are names XML and a URL take as they are)
    const place = { part, id: own && /^[A-Za-z_][\w.-]*$/.test(own) && !/^fb2-/.test(own) ? own : `fb2-${++this.made}` }
    if (own) this.places.set(own, place)
    this.places.set(el, place)
  }

  private placeAll(el: Element, part: Part): void {
    this.place(el, part)
    for (const c of childElements(el)) this.placeAll(c, part)
  }

  /** The note a link refers to: what FB2 marks as a note, or what is in the book's notes. */
  private noteOf(a: Element): string | undefined {
    const href = attribute(a, 'href')
    const id = href?.startsWith('#') ? href.slice(1) : undefined
    const place = id ? this.places.get(id) : undefined
    return place && (place.part.notes || attribute(a, 'type')?.toLowerCase() === 'note') ? id : undefined
  }

  private findMarks(node: Node, part: Part): void {
    if (node.nodeType !== 1) return
    const el = node as Element
    const note = nameOf(el) === 'a' ? this.noteOf(el) : undefined
    if (note) {
      const mark = { part, id: `fb2-${++this.made}` }
      this.markIds.set(el, mark.id)
      if (!this.marks.has(note)) this.marks.set(note, mark)
    }
    for (const c of childElements(el)) this.findMarks(c, part)
  }

  /** Where a section starts, for the contents. */
  href(section: Element): string | undefined {
    const place = this.places.get(section)
    if (!place) return undefined
    return place.part.opens.includes(section) ? place.part.name : `${place.part.name}#${place.id}`
  }

  private id(el: Element): string {
    const place = this.places.get(el)
    return place ? ` id="${place.id}"` : ''
  }

  private image(el: Element): string {
    const picture = this.pictures.of(el)
    return picture ? `<img src="${picture.name}" alt="${escapeXml(attribute(el, 'alt') ?? '')}"${this.id(el)}/>` : ''
  }

  private link(el: Element, text: string): string {
    const href = attribute(el, 'href') ?? ''
    if (href.startsWith('#')) {
      const place = this.places.get(href.slice(1))
      if (!place) return text
      const to = `${place.part.name}#${place.id}`
      const mark = this.markIds.get(el)
      if (!mark) return `<a href="${to}"${this.id(el)}>${text}</a>`
      const raised = `<a epub:type="noteref" href="${to}" id="${mark}">${text}</a>`
      return nameOf(el.parentNode as Element) === 'sup' ? raised : `<sup>${raised}</sup>`
    }
    // an address on the web, which the reader opens in the browser; nothing else (javascript:, file:)
    return /^(https?:\/\/|mailto:)/i.test(href) ? `<a href="${escapeXml(href)}"${this.id(el)}>${text}</a>` : text
  }

  /** Text with its emphasis, links and pictures. */
  private inline(node: Node): string {
    let out = ''
    for (let n = node.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3 || n.nodeType === 4) out += escapeXml(n.nodeValue ?? '')
      if (n.nodeType !== 1) continue
      const el = n as Element
      const name = nameOf(el)
      if (name === 'image') out += this.image(el)
      else if (name === 'a') out += this.link(el, this.inline(el))
      else {
        const tag = Object.hasOwn(INLINE, name) ? INLINE[name] : undefined
        out += tag ? `<${tag}${this.id(el)}>${this.inline(el)}</${tag}>` : this.inline(el)
      }
    }
    return out
  }

  /** A title's lines in one heading. */
  private heading(title: Element, depth: number): string {
    const lines = childElements(title).filter((el) => nameOf(el) === 'p').map((p) => this.inline(p)).filter((line) => line.trim())
    const tag = `h${Math.min(6, depth + 1)}`
    return lines.length ? `<${tag}${this.id(title)}>${lines.join('<br/>')}</${tag}>\n` : ''
  }

  private table(el: Element): string {
    const rows = childElements(el).filter((row) => nameOf(row) === 'tr')
    const cells = (row: Element): string =>
      childElements(row)
        .filter((cell) => /^t[hd]$/.test(nameOf(cell)))
        .map((cell) => {
          const spans = ['colspan', 'rowspan'].map((name) => {
            const n = attribute(cell, name)
            return n && /^[1-9]\d?$/.test(n) ? ` ${name}="${n}"` : ''
          })
          const align = attribute(cell, 'align')?.toLowerCase() ?? ''
          const valign = attribute(cell, 'valign')?.toLowerCase() ?? ''
          const style = [ALIGN.test(align) ? `text-align:${align}` : '', VALIGN.test(valign) ? `vertical-align:${valign}` : ''].filter(Boolean)
          const tag = nameOf(cell)
          return `<${tag}${spans.join('')}${style.length ? ` style="${style.join(';')}"` : ''}>${this.inline(cell)}</${tag}>`
        })
        .join('')
    return `<table${this.id(el)}>${rows.map((row) => `<tr>${cells(row)}</tr>`).join('')}</table>\n`
  }

  /** What a file of the book holds. */
  body(part: Part): string {
    const text = part.notes ? this.notes(part.nodes) : this.blocks(part.nodes, part.depth)
    return part.opens.reduceRight((inner, section) => `<section${this.id(section)}>\n${inner}</section>\n`, text)
  }

  /** A run of blocks, at a depth of sections. */
  private blocks(nodes: Node[], depth: number): string {
    return nodes.map((node) => this.block(node, depth)).join('')
  }

  /**
   * A quotation or a poem, set in from the text around it. In a third one it is set in no
   * further: FB2 has no such thing, and a page has no room for hundreds (each line of them
   * came down to a letter, and the reader ran out of memory).
   */
  private setIn(tag: string, el: Element, write: () => string): string {
    if (this.quoted >= 2) return write()
    this.quoted++
    const text = write()
    this.quoted--
    return `<${tag} class="${nameOf(el)}"${this.id(el)}>\n${text}</${tag}>\n`
  }

  private block(node: Node, depth: number): string {
    // text outside any paragraph, which FB2 doesn't allow: kept, as a paragraph
    if (node.nodeType === 3 || node.nodeType === 4) return node.nodeValue?.trim() ? `<p>${escapeXml(node.nodeValue)}</p>\n` : ''
    if (node.nodeType !== 1) return ''
    const el = node as Element
    const inner = (): string => this.blocks(Array.from(el.childNodes), depth)
    const name = nameOf(el)
    switch (name) {
      case 'title':
        return this.heading(el, depth)
      case 'section':
        return `<section${this.id(el)}>\n${this.blocks(Array.from(el.childNodes), depth + 1)}</section>\n`
      case 'p':
        return `<p${this.id(el)}>${this.inline(el)}</p>\n`
      case 'subtitle':
      case 'text-author':
      case 'v':
      case 'date':
        return `<p class="${name}"${this.id(el)}>${this.inline(el)}</p>\n`
      case 'epigraph':
      case 'cite':
        return this.setIn('blockquote', el, inner)
      case 'annotation':
      case 'stanza':
        return `<div class="${name}"${this.id(el)}>\n${inner()}</div>\n`
      case 'poem':
        // (its title is no chapter's: a line above it, not a heading)
        return this.setIn('div', el, () =>
          childElements(el)
            .map((c) => (nameOf(c) === 'title' ? childElements(c).map((p) => `<p class="subtitle">${this.inline(p)}</p>\n`).join('') : this.block(c, depth)))
            .join('')
        )
      case 'empty-line':
        return '<div class="empty-line"></div>\n'
      case 'image': {
        const image = this.image(el)
        return image ? `<div class="image">${image}</div>\n` : ''
      }
      case 'table':
        return this.table(el)
      default:
        // not an element of FB2: what it holds
        return childElements(el).length ? inner() : textOf(el) ? `<p>${this.inline(el)}</p>\n` : ''
    }
  }

  /**
   * The book's notes: each as a footnote the reader shows over the page, its number in front
   * leading back to the text.
   */
  private notes(nodes: Node[]): string {
    return nodes
      .map((node) => {
        if (!isSection(node)) return this.block(node, 1)
        const section = node as Element
        const inner = childElements(section)
        // a group of notes
        if (inner.some(isSection)) return this.notes(Array.from(section.childNodes))
        const title = inner.find((el) => nameOf(el) === 'title')
        const label = escapeXml(textOf(title))
        const mark = this.marks.get(attribute(section, 'id') ?? '')
        const back = label && mark ? `<a epub:type="backlink" href="${mark.part.name}#${mark.id}">${label}</a> ` : label ? `<b>${label}</b> ` : ''
        const rest = inner.filter((el) => el !== title)
        const first = rest[0]
        const text =
          first && nameOf(first) === 'p'
            ? `<p${this.id(first)}>${back}${this.inline(first)}</p>\n${this.blocks(rest.slice(1), 2)}`
            : `${back ? `<p>${back}</p>\n` : ''}${this.blocks(rest, 2)}`
        return `<aside epub:type="footnote"${this.id(section)}>\n${text}</aside>\n`
      })
      .join('')
  }
}

/** How deep the contents go: parts, chapters, and what is in a chapter. */
const CONTENTS_DEPTH = 3

/** The contents: the sections that have titles, one in another, and the notes. */
function contents(book: Element, parts: Part[], writer: Writer): NavEntry[] {
  const entries = (parent: Element, depth: number): NavEntry[] =>
    childElements(parent)
      .filter(isSection)
      .flatMap((section) => {
        const title = child(section, 'title')
        const label = title ? childElements(title).map(textOf).filter(Boolean).join(' ') : ''
        const href = writer.href(section)
        const inner = depth < CONTENTS_DEPTH ? entries(section, depth + 1) : []
        return label && href ? [{ label, href, children: inner }] : inner
      })
  const bodies = childElements(book).filter((el) => nameOf(el) === 'body')
  const out: NavEntry[] = []
  for (const [i, body] of bodies.entries()) {
    if (i === 0 || !isNotes(body)) out.push(...entries(body, 1))
    else {
      const label = textOf(child(body, 'title'))
      const part = parts.find((p) => p.notes && p.nodes.some((node) => node.parentNode === body))
      if (label && part) out.push({ label, href: part.name, children: [] })
    }
  }
  return out
}

function navList(entries: NavEntry[]): string {
  if (!entries.length) return ''
  return `<ol>${entries.map((e) => `<li><a href="${e.href}">${escapeXml(e.label)}</a>${navList(e.children)}</li>`).join('')}</ol>`
}

/** A page set as a printed novel's: first lines indented, no space between paragraphs. */
function styleSheet(cjk: boolean): string {
  return [
    'body{margin:0;padding:0}',
    `p{margin:0;text-indent:${cjk ? '2em' : '1.5em'}}`,
    'h1,h2,h3,h4,h5,h6{text-align:center;text-indent:0;font-weight:bold;line-height:1.35;margin:1.6em 0 1.2em;break-after:avoid}',
    'h1{font-size:1.6em}h2{font-size:1.4em}h3{font-size:1.2em}h4,h5,h6{font-size:1em}',
    '.subtitle{text-align:center;text-indent:0;margin:1em 0;break-after:avoid}',
    '.empty-line{height:1em}',
    'blockquote{margin:1em 2em}',
    '.epigraph{margin:1em 0 1.5em 35%;font-size:.95em}.epigraph p{text-indent:0}',
    '.text-author,.date{text-align:right;text-indent:0;margin-top:.3em}',
    '.poem{margin:1em 0 1em 2em}.stanza{margin:0 0 1em}.v{text-indent:0}',
    'sup a{text-decoration:none}',
    '.image{text-align:center;margin:1em 0}img{max-width:100%}',
    'table{border-collapse:collapse;margin:1em auto}td,th{border:1px solid;padding:.25em .5em}',
    'aside{margin:0 0 .8em}aside p{text-indent:0}'
  ].join('\n')
}

/**
 * The FB2 book as an EPUB: its cover, its chapters, its notes, and its contents. The same
 * file always makes the same EPUB, so places and highlights in it stay where they were: a
 * change to what this makes moves the places readers saved in their books.
 */
export async function fb2ToEpub(bytes: Uint8Array, fileTitle: string, parse: ParseXml = browserParse): Promise<ArrayBuffer> {
  const book = fictionBook(bytes, parse)
  const { title = fileTitle, authors, language = 'und', publisher, description } = metadataOf(book)
  const pictures = new Pictures(book)
  const cover = pictures.of(coverImage(book))
  const parts = partsOf(book)
  if (!parts.length) throw new Error('No text in this FB2 book')
  const writer = new Writer(parts, pictures)
  const lang = language === 'und' ? '' : ` lang="${language}" xml:lang="${language}"`
  const page = (body: string): string => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"${lang}>
<head><meta charset="utf-8"/><title>${escapeXml(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
${body}</body>
</html>`

  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  )
  zip.file('OEBPS/style.css', styleSheet(/^(zh|ja|ko)/i.test(language)))
  if (cover) zip.file('OEBPS/cover.xhtml', page(`<div class="image"><img src="${cover.name}" alt=""/></div>\n`))
  for (const part of parts) zip.file(`OEBPS/${part.name}`, page(writer.body(part)))
  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${escapeXml(title)}</title></head><body><nav epub:type="toc">${navList(contents(book, parts, writer)) || '<ol></ol>'}</nav></body></html>`
  )
  const files = [...pictures.used.values()].filter((p): p is Picture => !!p)
  for (const file of files) zip.file(`OEBPS/${file.name}`, file.data)
  const dc = (tag: string, value: string | undefined): string => (value ? `<dc:${tag}>${escapeXml(value)}</dc:${tag}>` : '')
  zip.file(
    'OEBPS/content.opf',
    [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="book-id">',
      '<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">',
      `<dc:identifier id="book-id">${escapeXml(`urn:pagewell:fb2:${title}`)}</dc:identifier>`,
      dc('title', title),
      ...authors.map((author) => dc('creator', author)),
      dc('language', language),
      dc('publisher', publisher),
      dc('description', description),
      '<meta property="dcterms:modified">2000-01-01T00:00:00Z</meta>',
      '</metadata>',
      '<manifest>',
      '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
      '<item id="css" href="style.css" media-type="text/css"/>',
      cover ? '<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>' : '',
      ...parts.map((p, i) => `<item id="p${i + 1}" href="${p.name}" media-type="application/xhtml+xml"/>`),
      ...files.map((f, i) => `<item id="i${i + 1}" href="${f.name}" media-type="${f.type}"${f === cover ? ' properties="cover-image"' : ''}/>`),
      '</manifest>',
      '<spine>',
      cover ? '<itemref idref="cover"/>' : '',
      ...parts.map((_, i) => `<itemref idref="p${i + 1}"/>`),
      '</spine>',
      '</package>'
    ].join('\n')
  )
  return zip.generateAsync({ type: 'arraybuffer', compression: 'STORE' })
}
