/**
 * Where a chapter that starts inside a section (Project Gutenberg's longer books put several
 * in one file) begins there, measured where the section is laid out: the page of the section
 * its first picture or letter is set on. Worked out from its share of the section's text
 * instead, it could be pages off.
 */
import { takenFrom } from '../../lib/keep-dom'

/** A box on the laid-out section, in its own coordinates. */
export interface Drawn {
  left: number
  top: number
  width: number
  height: number
}

/** The box a node is drawn in: an element's, or a text's letter at `letter`. */
export type DrawnAt = (node: Node, letter?: number) => Drawn | undefined

/** Elements that are drawn, not written: a chapter can open with one (an illustrated heading). */
export const PICTURES: ReadonlySet<string> = new Set(['img', 'svg', 'image', 'video', 'canvas'])

/**
 * How many pieces of markup a chapter's start is looked for past its anchor: the heading
 * follows it closely, and the book sets what is there, so the search is bounded.
 */
export const MOST_START_PIECES = 256

/** As a page draws it: a letter's box, from a range over it; an element's own box. */
export function drawnOnPage(node: Node, letter?: number): Drawn | undefined {
  if (letter === undefined) return (node as Element).getBoundingClientRect?.()
  const range = node.ownerDocument!.createRange()
  range.setStart(node, letter)
  range.setEnd(node, letter + 1)
  return range.getClientRects()[0]
}

const isDrawn = (box: Drawn | undefined): box is Drawn => !!box && (box.width > 0 || box.height > 0)

/** The node after `node` in document order, within `root`. */
function following(node: Node, root: Node): Node | null {
  if (node.firstChild) return node.firstChild
  for (let at: Node | null = node; at && at !== root; at = at.parentNode) {
    if (at.nextSibling) return at.nextSibling
  }
  return null
}

/**
 * The element a link's or a contents entry's target names in a chapter: by its id, or by its name
 * as old web pages have it. As it is written, or else with its %E7… read as the letters they are.
 */
export function targetIn(doc: Document, target: string): Element | null {
  const hash = target.indexOf('#')
  if (hash < 0) return null
  const names = [target.slice(hash + 1)]
  try {
    names.push(decodeURIComponent(names[0]))
  } catch {
    // (a % that is only a %)
  }
  for (const name of names) {
    if (!name) continue
    // (what a page says of itself, <meta name="author">, is no place in it)
    const found = doc.getElementById(name) ?? Array.from(doc.getElementsByName?.(name) ?? []).find((el) => el.localName !== 'meta') ?? takenFrom(doc, name)
    if (found) return found
  }
  return null
}

/** Something a page draws: a picture, or the letter of a text at `letter`. */
export interface DrawnThing {
  node: Node
  letter?: number
  box: Drawn
}

/**
 * The first thing drawn at or after a node (in a text, from its letter `from`): a picture or a
 * letter. Looked for within MOST_START_PIECES pieces of markup.
 */
export function firstDrawn(start: Node, from = 0, drawnAt: DrawnAt = drawnOnPage): DrawnThing | undefined {
  const root = start.ownerDocument!.documentElement
  let node: Node | null = start
  for (let i = 0; node && i < MOST_START_PIECES; i++, node = following(node, root)) {
    if (node.nodeType === 1) {
      if (!PICTURES.has((node as Element).localName)) continue
      const box = drawnAt(node)
      if (isDrawn(box)) return { node, box }
    } else if (node.nodeType === 3) {
      const skipped = node === start ? from : 0
      const letter = (node.nodeValue ?? '').slice(skipped).search(/[^\s­]/)
      if (letter < 0) continue
      // (a letter not drawn, as in a hidden heading: what follows it may be)
      const box = drawnAt(node, skipped + letter)
      if (isDrawn(box)) return { node, letter: skipped + letter, box }
    }
  }
  return undefined
}

/** Elements that are something to go to by themselves, with no words in them. */
const THINGS: ReadonlySet<string> = new Set([...PICTURES, 'audio', 'object', 'iframe', 'table', 'hr', 'math', 'input', 'button'])

/**
 * Whether an anchor was left at the end of its file, on a line of its own with nothing in it or
 * after it, as where Project Gutenberg cuts a long book into files: the heading it is for starts
 * the next file. (One in a paragraph of text is for that, as the way back to a note's mark is.)
 */
export function leftAtTheEnd(anchor: Element): boolean {
  const root = anchor.ownerDocument!.documentElement
  const around = anchor.parentNode as Element | null
  if (around && around.localName !== 'body' && /[^\s\u00ad]/.test(around.textContent ?? '')) return false
  for (let node: Node | null = anchor; node; node = following(node, root)) {
    if (node.nodeType === 1 ? THINGS.has((node as Element).localName) : node.nodeType === 3 && /[^\s\u00ad]/.test(node.nodeValue ?? '')) return false
  }
  return true
}

/**
 * Where a chapter starts in its laid-out section, across it (down it, in vertical lines): the
 * first thing drawn at or after the element its contents entry points at, a picture or a
 * letter. (An empty anchor can be left at the foot of the page before its heading.) Nothing
 * drawn there (the target missing, or hidden, its text not shown): undefined, not measured.
 */
export function chapterStartAt(doc: Document, target: string, vertical: boolean, drawnAt: DrawnAt = drawnOnPage): number | undefined {
  const el = targetIn(doc, target)
  return el ? chapterStartFrom(el, 0, vertical, drawnAt) : undefined
}

/**
 * Where a chapter starts that starts at a node (in a text, at its letter `from`: a heading
 * found in the text, text-headings.ts), as chapterStartAt measures it.
 */
export function chapterStartFrom(node: Node, from: number, vertical: boolean, drawnAt: DrawnAt = drawnOnPage): number | undefined {
  const across = (box: Drawn): number => (vertical ? box.top : box.left)
  const first = firstDrawn(node, from, drawnAt)
  if (first) return across(first.box)
  if (node.nodeType !== 1) return undefined
  const own = drawnAt(node)
  return isDrawn(own) ? across(own) : undefined
}

/** The page of its section (1, its first) a place `at` across (or down) the section is on. */
export function sectionPage(at: number, pageSize: number): number {
  return Math.floor((at + 1) / pageSize) + 1
}
