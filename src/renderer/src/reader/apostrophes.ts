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

/** A Latin letter (café) or its accent, but not a full-width letter of Chinese text (ＯＫ). */
const isLetter = (char: string | undefined): boolean => !!char && /^[\p{Script=Latin}\p{M}]$/u.test(char) && !/[Ａ-Ｚａ-ｚ]/.test(char)
const isDigit = (char: string | undefined): boolean => !!char && /^[0-9]$/.test(char)
const isLatin = (char: string | undefined): boolean => isLetter(char) || isDigit(char)

/** What a ’ starts that is always an apostrophe: the ’90s, rock ’n’ roll, ’tis. */
const CLIPPED = /^(?:\d0s|n(?=[’\s])|tis|twas|til|em)(?![\p{Script=Latin}\d])/iu
/** …and a year, ’68, where no closing mark can stand: at the start, after a space or an opening mark, and in ’78–’79. */
const YEAR = /^\d\d(?![\p{Script=Latin}\d])/u
const BEFORE_YEAR = /(?:^|[\s“「『（《〈([]|[\p{Script=Latin}\d][–-])$/u
const OPENING = /^[\s“「『（《〈([—–-]?$/

/**
 * Whether a chapter quotes with 「」 and shows no sign of quoting with ‘’: no ‘ (or what is typed
 * for it), and no ’ after Chinese text or a mark. Then a ’ at the end of a word is its own.
 */
export function quotesWithCorners(chapter: string): boolean {
  return chapter.includes('「') && !SINGLE_QUOTES.test(chapter)
}
const SINGLE_QUOTES = /[‘‛`´‵＇]|(?<![\p{Script=Latin}\p{M}\d])['′](?=[\p{L}\d])|[\p{Script=Han}\p{P}…]’(?!\d0s|\d\d(?!\d)|tis|twas|n’)/iu

/**
 * Where a paragraph's text has a ’ that is an apostrophe. A quotation mark must not be taken
 * for one, so a ’ that could be either is left as it is:
 * - between two Latin letters (It’s, O’Brien) it is one, but not before a digit, where it
 *   closes a quotation with a note's number after it (‘…world’1), but for 5’10”. Inside ‘…’
 *   only where a ’ or 』 that is plainly the closing mark comes before the next ‘ (‘It’s late’,
 *   not ‘OK’then);
 * - at the end of a word (the boys’ book) only outside quotations, in a chapter that has none
 *   in ‘’ (`endings`, quotesWithCorners): one opened paragraphs before looks the same where it
 *   ends;
 * - at the start of a word only in CLIPPED and YEAR.
 */
export function apostrophesIn(text: string, endings = false): number[] {
  const found: number[] = []
  const closed = closings(text)
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    // (vertical lines, and a book in Traditional characters, have 『』 for ‘’)
    if (text[i] === '‘' || text[i] === '『') quoted = true
    else if (text[i] === '』') quoted = false
    if (text[i] !== APOSTROPHE) continue
    const kind = kindOf(text, i)
    if (kind === 'inside') {
      if (!quoted || closed[i + 1]) found.push(i)
    } else if (kind === 'start') {
      if (!quoted && isClipped(text, i)) found.push(i)
      // (’Big Apple’: typed for ‘)
      else quoted = true
    } else if (kind === 'end' && !quoted) {
      // (the second one of ’n’ ends what the first has started)
      if (endings || (found.at(-1) === i - 2 && /n/i.test(text[i - 1]))) found.push(i)
    } else if (isPlainlyClosing(text, i, kind)) quoted = false
  }
  return found
}

/** What a ’ can be by the characters beside it; 'end' is a closing mark as often as an apostrophe. */
function kindOf(text: string, i: number): 'inside' | 'start' | 'end' | 'closing' {
  const before = text[i - 1]
  const after = text[i + 1]
  if (isDigit(after) && (isLetter(before) || (isDigit(before) && !/^\d\d? ?[”"″]/.test(text.slice(i + 1, i + 5))))) return 'closing'
  if (isLatin(before)) return isLatin(after) ? 'inside' : 'end'
  return isLatin(after) && (OPENING.test(before ?? '') || isClipped(text, i)) ? 'start' : 'closing'
}

const isClipped = (text: string, i: number): boolean => {
  const word = text.slice(i + 1, i + 6)
  return CLIPPED.test(word) || (YEAR.test(word) && BEFORE_YEAR.test(text.slice(Math.max(0, i - 2), i)))
}

/** (Descartes’ Meditations could be either; ‘OK’, could not.) */
const isPlainlyClosing = (text: string, i: number, kind: ReturnType<typeof kindOf>): boolean =>
  kind === 'closing' || (kind === 'end' && !/^\s+[\p{Script=Latin}\d]/u.test(text.slice(i + 1, i + 9)))

/** For each place in a text, whether a mark that is plainly the closing one comes before the next opening one. */
function closings(text: string): Uint8Array {
  const closed = new Uint8Array(text.length + 1)
  for (let i = text.length - 1; i >= 0; i--) {
    const c = text[i]
    if (c === '‘' || c === '『') continue
    closed[i] = c === '』' || (c === APOSTROPHE && isPlainlyClosing(text, i, kindOf(text, i))) ? 1 : closed[i + 1]
  }
  return closed
}

/** Pieces of one paragraph's text (its text nodes), and where each has an apostrophe. */
function placesIn(pieces: readonly string[], endings = false): number[][] {
  const text = pieces.join('')
  const at = text.includes(APOSTROPHE) ? apostrophesIn(text, endings) : []
  let start = 0
  let next = 0
  return pieces.map((piece) => {
    const places: number[] = []
    for (; next < at.length && at[next] < start + piece.length; next++) places.push(at[next] - start)
    start += piece.length
    return places
  })
}

/** The same for all the paragraphs of a chapter, whose own text tells how it quotes. */
function placesInChapter(paragraphs: readonly (readonly string[])[]): number[][][] {
  const endings = quotesWithCorners(paragraphs.map((pieces) => pieces.join('')).join('\n'))
  return paragraphs.map((pieces) => placesIn(pieces, endings))
}

/** A text with `char` at each of the places. */
function put(text: string, places: readonly number[], char: string): string {
  if (!places.length) return text
  let out = ''
  let from = 0
  for (const at of places) {
    out += text.slice(from, at) + char
    from = at + 1
  }
  return out + text.slice(from)
}

/** Pieces of one paragraph's text, each with its apostrophes shown as ʼ. */
export function shownPieces(pieces: readonly string[]): string[] {
  const places = placesIn(pieces)
  return pieces.map((piece, i) => put(piece, places[i], SHOWN))
}

/** A paragraph's text with its apostrophes shown as ʼ. */
export const shownApostrophes = (text: string): string => shownPieces([text])[0]

/** What stands for a line break or a picture in a paragraph's text: a quotation runs on over it. */
const BREAK = '\n'
/** …and for a word that is left as it is typed (<code>foo</code>’s). */
const WORD = 'x'

/**
 * A note's pieces, for the slip it is shown in, with the apostrophes of each of its paragraphs
 * shown as ʼ. The same pieces when there is nothing to change, or when the note has a ʼ of its
 * own, which could not be told from ours when it is copied.
 */
export function shownNote(nodes: NoteNode[]): NoteNode[] {
  let changed = false
  let own = false
  // the texts of a paragraph, and where in its copy each goes
  let paragraph: { text: string; put?: (text: string) => void }[] = []
  const flush = (): void => {
    shownPieces(paragraph.map((piece) => piece.text)).forEach((text, i) => {
      if (text === paragraph[i].text) return
      paragraph[i].put?.(text)
      changed = true
    })
    paragraph = []
  }
  const copy = (list: readonly NoteNode[]): NoteNode[] => {
    const out: NoteNode[] = []
    list.forEach((node, i) => {
      if (typeof node === 'string') {
        out[i] = node
        own ||= node.includes(SHOWN)
        paragraph.push({ text: node, put: (text) => (out[i] = text) })
        return
      }
      if (node.tag === 'br') paragraph.push({ text: BREAK })
      const parts = BLOCK_NAMES.has(node.tag)
      if (parts) flush()
      out[i] = { ...node, children: copy(node.children) }
      if (parts) flush()
    })
    return out
  }
  const out = copy(nodes)
  flush()
  return changed && !own ? out : nodes
}

/** The elements whose text is one paragraph's, and those a line of it runs on over. */
const BLOCK = 'p, div, li, dd, dt, td, th, blockquote, figcaption, caption, section, h1, h2, h3, h4, h5, h6, body'
const BLOCK_NAMES = new Set([...BLOCK.split(', '), 'hr'])
const BREAKS = new Set(['br', 'img', 'svg'])
const HEAD = new Set(['style', 'script', 'title'])

/** The chapters whose apostrophes are shown as ʼ: every ʼ in them is one. */
const showing = new WeakSet<Document>()
export const showsApostrophes = (doc: Document): boolean => showing.has(doc)

/** Text taken from a chapter's page (bookApostrophes); a ʼ of the book's own stays. */
export const takenText = (doc: Document, text: string): string => (showsApostrophes(doc) ? bookApostrophes(text) : text)

/**
 * Shows the apostrophes of a content document, and gives the text nodes that have some. They are
 * found in each paragraph's whole text (Don<i>’</i>t); code is left as it is typed, and so is a
 * chapter with a ʼ of its own (Hawaiʼi), which could not be told from ours in what is copied.
 */
export function showApostrophes(doc: Document): Text[] {
  const root = doc.body
  const text = root?.textContent ?? ''
  if (!text.includes(APOSTROPHE) || text.includes(SHOWN)) return []
  const paragraphs: (Text | string)[][] = []
  let block: Element | null | undefined
  const add = (piece: Text | string, parent: Element | null): void => {
    const own = parent?.closest(BLOCK)
    if (own !== block || !paragraphs.length) paragraphs.push([])
    block = own
    paragraphs.at(-1)!.push(piece)
  }
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType !== 1) {
      add(node as Text, node.parentElement)
      continue
    }
    const name = (node as Element).localName.toLowerCase()
    const skipped = SKIP_TAGS.has(name.toUpperCase())
    if (BREAKS.has(name)) add(BREAK, node.parentElement)
    else if (skipped) add(WORD, node.parentElement)
    else if (name === 'hr') block = undefined
    // (on from the end of what is in it)
    if (skipped) while (walker.lastChild());
  }
  const data = (piece: Text | string): string => (typeof piece === 'string' ? piece : piece.data)
  const places = placesInChapter(paragraphs.map((pieces) => pieces.map(data)))
  const changed: Text[] = []
  paragraphs.forEach((pieces, p) =>
    pieces.forEach((piece, i) => {
      if (typeof piece === 'string' || !places[p][i].length) return
      piece.data = put(piece.data, places[p][i], SHOWN)
      changed.push(piece)
    })
  )
  if (changed.length) showing.add(doc)
  return changed
}

/** A chapter's markup with `change`, which keeps every length, made to its text, but for its apostrophes, which stay ’. */
export function changeMarkupText(xhtml: string, change: (text: string) => string): string {
  // the text is at the even places, the tags between them
  const parts = xhtml.split(/(<[^>]*>)/)
  // the places of each paragraph's text among the parts; a line break or a picture has -1
  const paragraphs: number[][] = [[]]
  for (let i = 0; i < parts.length; i++) {
    const tag = /^<\/?([\w-]+)/.exec(i % 2 ? parts[i] : (parts[i - 1] ?? ''))?.[1].toLowerCase() ?? ''
    // (a style's or a title's text is a paragraph of its own)
    if (i % 2 === 0) paragraphs.at(-1)!.push(i)
    else if (BLOCK_NAMES.has(tag) || HEAD.has(tag)) paragraphs.push([])
    else if (BREAKS.has(tag)) paragraphs.at(-1)!.push(-1)
  }
  const isRead = (i: number): boolean => !/^<(?:style|script|title)\b/i.test(parts[i - 1] ?? '')
  const places = placesInChapter(paragraphs.map((at) => at.map((i) => (i < 0 ? BREAK : isRead(i) ? parts[i] : ''))))
  paragraphs.forEach((at, p) =>
    at.forEach((i, k) => {
      if (i >= 0) parts[i] = put(change(parts[i]), places[p][k], APOSTROPHE)
    })
  )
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
export function copyBookText(e: ClipboardEvent, doc: Document): void {
  const selection = doc.getSelection()
  const text = selection?.toString() ?? ''
  if (!selection?.rangeCount || !e.clipboardData || bookApostrophes(text) === text) return
  const copy = document.createElement('div')
  copy.append(document.importNode(selection.getRangeAt(0).cloneContents(), true))
  e.clipboardData.setData('text/plain', bookApostrophes(text))
  e.clipboardData.setData('text/html', bookApostrophes(copy.innerHTML))
  e.preventDefault()
}
