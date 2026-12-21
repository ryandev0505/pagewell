/**
 * The apostrophe of an English word in Chinese text (It’s, the boys’ book, ’90s).
 *
 * ’ (U+2019) is also a Chinese closing quotation mark, and a Chinese font draws it as one: a
 * character wide, so that the word comes apart (It’ s). In vertical lines a browser stands it
 * upright in any font, and 宋体 turns it into a bracket (It」s). No font can tell the two apart;
 * the text around it can. So the page shows an apostrophe as ʼ (U+02BC, the letter apostrophe),
 * one character for one, in a face that holds nothing else (apostropheFont). It turns with its
 * word in vertical lines, and no quotation mark is touched.
 *
 * Only what is shown changes: places and highlights count the same characters, search and the
 * quotes of highlights read the book's own text, and text that leaves the page (a selection, a
 * copy, a highlight, read aloud) has ’ again: bookApostrophes.
 */
import { SKIP_TAGS } from './engine/hyphenation'
import type { NoteNode } from './engine/notes'

const APOSTROPHE = '’'
const SHOWN = 'ʼ'

/** Text taken from a page, with the book's ’ again where the page shows ʼ. */
export function bookApostrophes(text: string): string {
  return text.includes(SHOWN) ? text.replaceAll(SHOWN, APOSTROPHE) : text
}

/** A Latin letter (café), the accent of one or a digit ('90s), but not a full-width letter of Chinese text (ＯＫ). */
const isLatin = (char: string | undefined): boolean => !!char && /^[\p{Script=Latin}\p{M}0-9]$/u.test(char) && !/[Ａ-Ｚａ-ｚ]/.test(char)

/**
 * Where a paragraph's text has a ’ that is an apostrophe. A quotation mark is never taken for
 * one; a ’ that could be either is left as it is:
 * - between two Latin letters (It’s, O’Brien) it is one; inside ‘…’ only where a ’ that is
 *   plainly the closing mark comes later (‘It’s late’, not ‘OK’then);
 * - at the end of a word (the boys’ book) or the start (’tis, rock ’n’ roll) only among English,
 *   a space and a letter on the other side, in a paragraph with no ‘ before it; and in ’90s.
 */
export function apostrophesIn(text: string): number[] {
  const found: number[] = []
  let quoted = false
  let quotes = false
  for (let i = 0; i < text.length; i++) {
    // (vertical lines, and a book in Traditional characters, have 『』 for ‘’)
    if (text[i] === '‘' || text[i] === '『') quoted = quotes = true
    else if (text[i] === '』') quoted = false
    if (text[i] !== APOSTROPHE) continue
    const before = isLatin(text[i - 1])
    const after = isLatin(text[i + 1])
    if (before && after) {
      if (!quoted || closesLater(text, i + 1)) found.push(i)
      else quoted = false
      continue
    }
    const english =
      !quotes &&
      (before
        ? /^\s+[\p{Script=Latin}0-9]/u.test(text.slice(i + 1, i + 9))
        : after && (/^[\s“"(（「《—–-]?$/.test(text[i - 1] ?? '') || /^\d0s(?![\p{Script=Latin}\d])/u.test(text.slice(i + 1, i + 5))))
    if (english) found.push(i)
    else quoted = false
  }
  return found
}

/** Whether a quotation open at `from` has a closing mark that can't be an apostrophe. */
function closesLater(text: string, from: number): boolean {
  for (let i = from; i < text.length && text[i] !== '‘' && text[i] !== '『'; i++) {
    if (text[i] === '』' || (text[i] === APOSTROPHE && !(isLatin(text[i - 1]) && isLatin(text[i + 1])))) return true
  }
  return false
}

/** Pieces of one paragraph's text (its text nodes), each with its apostrophes shown as ʼ. */
export function shownPieces(pieces: readonly string[]): string[] {
  const text = pieces.join('')
  const at = text.includes(APOSTROPHE) ? apostrophesIn(text) : []
  if (!at.length) return [...pieces]
  let start = 0
  let next = 0
  return pieces.map((piece) => {
    let out = piece
    for (; next < at.length && at[next] < start + piece.length; next++) {
      const i = at[next] - start
      out = out.slice(0, i) + SHOWN + out.slice(i + 1)
    }
    start += piece.length
    return out
  })
}

/** A paragraph's text with its apostrophes shown as ʼ. */
export const shownApostrophes = (text: string): string => shownPieces([text])[0]

/** A note's pieces, for the slip it is shown in, with the apostrophes of each of its paragraphs shown as ʼ. */
export function shownNote(nodes: readonly NoteNode[]): NoteNode[] {
  // the texts of a paragraph, and where in its copy each goes
  let paragraph: { text: string; put: (text: string) => void }[] = []
  const flush = (): void => {
    shownPieces(paragraph.map((piece) => piece.text)).forEach((text, i) => paragraph[i].put(text))
    paragraph = []
  }
  const copy = (list: readonly NoteNode[]): NoteNode[] => {
    const out: NoteNode[] = []
    list.forEach((node, i) => {
      if (typeof node === 'string') {
        out[i] = node
        paragraph.push({ text: node, put: (text) => (out[i] = text) })
        return
      }
      const parts = BLOCK_NAMES.has(node.tag)
      if (parts) flush()
      out[i] = { ...node, children: copy(node.children) }
      if (parts) flush()
    })
    return out
  }
  const out = copy(nodes)
  flush()
  return out
}

/** The elements whose text is one paragraph's, and those that part it. */
const BLOCK = 'p, div, li, dd, dt, td, th, blockquote, figcaption, caption, section, h1, h2, h3, h4, h5, h6, body'
const BREAKS = new Set(['br', 'hr', 'img', 'svg'])
const BLOCK_NAMES = new Set([...BLOCK.split(', '), ...BREAKS])

/**
 * Shows the apostrophes of a content document, and gives the text nodes that have some. They are
 * found in each paragraph's whole text (Don<i>’</i>t); code is left as it is typed.
 */
export function showApostrophes(doc: Document): Text[] {
  const root = doc.body
  if (!root?.textContent?.includes(APOSTROPHE)) return []
  const changed: Text[] = []
  let paragraph: Text[] = []
  let block: Element | null | undefined
  const flush = (): void => {
    shownPieces(paragraph.map((node) => node.data)).forEach((text, i) => {
      if (text === paragraph[i].data) return
      paragraph[i].data = text
      changed.push(paragraph[i])
    })
    paragraph = []
  }
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (node) => (node.nodeType === 1 && SKIP_TAGS.has((node as Element).localName.toUpperCase()) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT)
  })
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === 1) {
      if (BREAKS.has((node as Element).localName.toLowerCase())) flush()
      continue
    }
    const own = node.parentElement?.closest(BLOCK)
    if (own !== block) flush()
    block = own
    paragraph.push(node as Text)
  }
  flush()
  return changed
}

/** A chapter's markup with `change` made to its text, but for its apostrophes, which stay ’. */
export function changeMarkupText(xhtml: string, change: (text: string) => string): string {
  const parts = xhtml.split(/(<[^>]*>)/)
  // (the text is at the even places, the tags between them)
  let paragraph: number[] = []
  const flush = (): void => {
    const shown = shownPieces(paragraph.map((i) => parts[i]))
    paragraph.forEach((i, k) => (parts[i] = bookApostrophes(change(shown[k]))))
    paragraph = []
  }
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 0) paragraph.push(i)
    else if (BLOCK_NAMES.has(/^<\/?([\w-]+)/.exec(parts[i])?.[1].toLowerCase() ?? '')) flush()
  }
  flush()
  return parts.join('')
}

/** The fonts of a text with those faces for its ʼ: they hold nothing else, so the rest of it is set as it was. */
export function apostropheFont(fonts: string): string {
  return `'Folio Apostrophe ${/sans-serif\s*$/.test(fonts) ? 'Sans' : 'Serif'}', ${fonts}`
}

/**
 * Whether the fonts a publisher names draw ’ a character wide, measured on the page, once for
 * each list of them. Fonts that come with the book, which may not have loaded yet, are not
 * asked, and ours that stand in for a publisher's are Latin ones: their ’ stays.
 */
export function wideInPublishedFonts(doc: Document): (fonts: string) => boolean {
  const known = new Map<string, boolean>()
  const embedded = new Set([...doc.fonts].map((face) => familyName(face.family)))
  return (fonts) => {
    let wide = known.get(fonts)
    if (wide === undefined) {
      const names = fonts.split(',').map(familyName)
      wide = !names.some((name) => embedded.has(name) || name.startsWith('folio ')) && markWidth(doc, fonts) > 0.75
      known.set(fonts, wide)
    }
    return wide
  }
}

const familyName = (name: string): string => name.trim().replace(/^["']|["']$/g, '').toLowerCase()

/** The room ’ takes in these fonts, in ems. */
function markWidth(doc: Document, fonts: string): number {
  const probe = doc.createElement('span')
  probe.textContent = APOSTROPHE
  probe.style.cssText = 'position: absolute !important; visibility: hidden !important; font-size: 100px !important; letter-spacing: 0 !important;'
  probe.style.setProperty('font-family', fonts, 'important')
  doc.body.appendChild(probe)
  const { width } = probe.getBoundingClientRect()
  probe.remove()
  return width / 100
}

/**
 * Copying from a page that shows apostrophes as ʼ: what is copied has the book's ’. (Any other
 * selection is the browser's to copy.)
 */
export function copyBookText(e: ClipboardEvent, within = e.currentTarget as Node | null): void {
  const selection = (within?.ownerDocument ?? (within as Document | null))?.getSelection()
  const text = selection?.toString() ?? ''
  if (!selection?.rangeCount || !e.clipboardData || bookApostrophes(text) === text) return
  const copy = document.createElement('div')
  copy.append(document.importNode(selection.getRangeAt(0).cloneContents(), true))
  e.clipboardData.setData('text/plain', bookApostrophes(text))
  e.clipboardData.setData('text/html', bookApostrophes(copy.innerHTML))
  e.preventDefault()
}
