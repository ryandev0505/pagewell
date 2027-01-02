// XML from files anyone could have made (FB2 books, a comic's ComicInfo.xml), made safe to
// parse: no DOCTYPE, so no entity can be declared, and so none can be expanded (the
// "billion laughs", where a few hundred bytes of entities grow to gigabytes of text).

import { closeEmptyElements, escapeAmpersands } from './epub-repair'
import { keepDom } from './keep-dom'

/** Parses text as a document: DOMParser in the app, @xmldom/xmldom in the unit tests. */
export type ParseXml = (text: string, type: 'application/xml' | 'text/html') => Document

export const browserParse: ParseXml = (text, type) => keepDom(new DOMParser().parseFromString(text, type))

/**
 * The named entities of HTML that books written by hand use; XML's own five stay as they
 * are. (A Map: a book can name an entity after anything an object has, constructor or toString.)
 */
const HTML_ENTITIES: ReadonlyMap<string, number> = new Map([
  ['nbsp', 0xa0],
  ['shy', 0xad],
  ['ensp', 0x2002],
  ['emsp', 0x2003],
  ['thinsp', 0x2009],
  ['ndash', 0x2013],
  ['mdash', 0x2014],
  ['lsquo', 0x2018],
  ['rsquo', 0x2019],
  ['sbquo', 0x201a],
  ['ldquo', 0x201c],
  ['rdquo', 0x201d],
  ['bdquo', 0x201e],
  ['laquo', 0xab],
  ['raquo', 0xbb],
  ['lsaquo', 0x2039],
  ['rsaquo', 0x203a],
  ['hellip', 0x2026],
  ['bull', 0x2022],
  ['middot', 0xb7],
  ['copy', 0xa9],
  ['reg', 0xae],
  ['trade', 0x2122],
  ['deg', 0xb0],
  ['plusmn', 0xb1],
  ['times', 0xd7],
  ['divide', 0xf7],
  ['sect', 0xa7],
  ['para', 0xb6],
  ['euro', 0x20ac],
  ['pound', 0xa3],
  ['yen', 0xa5],
  ['cent', 0xa2],
  ['numero', 0x2116],
  ['iexcl', 0xa1],
  ['iquest', 0xbf],
  ['prime', 0x2032],
  ['Prime', 0x2033],
  ['dagger', 0x2020],
  ['Dagger', 0x2021],
  ['larr', 0x2190],
  ['rarr', 0x2192],
  ['frac12', 0xbd],
  ['frac14', 0xbc],
  ['frac34', 0xbe]
])

const XML_ENTITIES = new Set(['amp', 'lt', 'gt', 'quot', 'apos'])

/**
 * Where a DOCTYPE that starts at `from` ends (past its closing >), reading over its quoted
 * strings and its internal subset in [ ]; -1 if it never ends.
 */
function doctypeEnd(text: string, from: number): number {
  let depth = 0
  for (let i = from + 9; i < text.length; i++) {
    const c = text[i]
    if (c === '"' || c === "'") {
      const close = text.indexOf(c, i + 1)
      if (close < 0) return -1
      i = close
    } else if (c === '[') depth++
    else if (c === ']') depth = Math.max(0, depth - 1)
    else if (c === '>' && depth === 0) return i + 1
  }
  return -1
}

/** XML with a declaration safeXml can't take away: it is refused, not guessed at. */
export class UnsafeXmlError extends Error {}

/**
 * XML a parser can read without expanding anything: the DOCTYPE removed (with any entity
 * it declares), the named entities of HTML written as their characters (an undeclared one
 * would stop a parser of XML), any other name and any stray & written as text. Throws
 * UnsafeXmlError when a declaration is left (a DOCTYPE written to hide its end).
 */
export function safeXml(text: string): string {
  let out = text
  for (let at = out.search(/<!DOCTYPE/i); at >= 0; at = out.search(/<!DOCTYPE/i)) {
    const end = doctypeEnd(out, at)
    if (end < 0) throw new UnsafeXmlError('A DOCTYPE without an end')
    out = out.slice(0, at) + out.slice(end)
  }
  if (/<!ENTITY/i.test(out)) throw new UnsafeXmlError('An entity declared outside a DOCTYPE')
  out = out.replace(/&([A-Za-z][A-Za-z0-9]{0,31});/g, (whole, name: string) => {
    if (XML_ENTITIES.has(name)) return whole
    const code = HTML_ENTITIES.get(name)
    return code === undefined ? `&amp;${name};` : String.fromCharCode(code)
  })
  return escapeAmpersands(out)
}

const isFaulty = (doc: Document): boolean => doc.getElementsByTagName('parsererror').length > 0

/** What the elements are called for an HTML parser, which has rules of its own for <title>, <body> or <image>. */
const UNKNOWN = 'x-'

/**
 * A document from untrusted XML (see safeXml). Markup with faults an XML parser stops at
 * (a tag left open) is read by an HTML parser instead, which reads on to the end. nameOf
 * gives the elements' names either way; the root is in the <body> of an <html> then, and a
 * prefixed attribute keeps its prefix in its name.
 */
export function parseUntrustedXml(text: string, parse: ParseXml = browserParse): Document {
  const xml = safeXml(text)
  let doc: Document | undefined
  try {
    doc = parse(xml, 'application/xml')
  } catch {
    doc = undefined
  }
  if (doc?.documentElement && !isFaulty(doc)) return doc
  return parse(closeEmptyElements(xml.replace(/<(\/?)(?=[A-Za-z])/g, `<$1${UNKNOWN}`)), 'text/html')
}

/** An element's children that are elements (the DOM of the unit tests has no .children). */
export function childElements(el: Element | Document): Element[] {
  const out: Element[] = []
  for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1) out.push(n as Element)
  return out
}

/** An element's name in lower case, without a prefix (see parseUntrustedXml). */
export function nameOf(el: Element): string {
  const name = (el.localName ?? el.nodeName).toLowerCase()
  return (name.startsWith(UNKNOWN) ? name.slice(UNKNOWN.length) : name).replace(/^.*:/, '')
}

/** The first child element of a name, or undefined. */
export function child(el: Element | undefined, name: string): Element | undefined {
  return el ? childElements(el).find((c) => nameOf(c) === name) : undefined
}

/**
 * Whether what an element holds is nested deeper than a limit. Told step by step, not by a
 * function that calls itself: such a one is what runs out of room in a file nested so.
 */
export function nestsDeeper(root: Element, limit: number): boolean {
  let depth = 0
  let node: Node = root
  for (;;) {
    if (node.firstChild) {
      if (++depth > limit) return true
      node = node.firstChild
      continue
    }
    while (node !== root && !node.nextSibling) {
      node = node.parentNode!
      depth--
    }
    if (node === root) return false
    node = node.nextSibling!
  }
}

/** An element's text with its white space run together. */
export const textOf = (el: Element | undefined): string => (el?.textContent ?? '').replace(/\s+/g, ' ').trim()
