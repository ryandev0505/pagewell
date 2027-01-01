/**
 * A long Chinese chapter laid out before its characters are read.
 *
 * To lay a text out the browser asks how wide each character is, and Windows draws its outline to
 * say so: a tenth of a millisecond, but for 3,000 different ones in a chapter of a novel, of which
 * a few hundred are on the page that is opened. Every Chinese character of 思源宋體 is an em wide
 * and high, though. So the chapter is laid out in a font that has one blank of that size for all of
 * them (scripts/make-regular-serif.py), each line and page where it is going to be; what is on the
 * page in view has its own font before it is painted, and the rest gets it a few paragraphs at a
 * time, while the reader is idle. Then the blank is gone.
 *
 * No blank may ever be seen. So the fonts of the whole chapter have loaded before, as they have
 * without it; only text that is known to be plain stands in the blank, and what can't be told has
 * its own font from the start; and the page is looked at in every frame, just before it is painted.
 *
 * (Only in pages: nothing is moved there but by turning to another page, and what is on it is known.)
 */
import { BLANK_FAMILIES } from '../themes'
import { facesOf } from './lent-fonts'

/** With less text than this, most of a chapter is on its first pages; with more, to lay it out a second time in parts takes too long. */
const WORTHWHILE = [1500, 200_000]
/** With more paragraphs than this, to look through them in every frame and lay them all out again in parts does. */
const MOST_ELEMENTS = 1000
/** How long what is done at a time while the reader is idle should take, ms: about a frame. */
const SLICE_MS = 16
/** ...and how many letters it is: at least as many, and as much of the chapter, as all of it is laid out again each time. */
const SLICE_LETTERS = [500, 4000]
const LEAST_PART = 1 / 40
/** How long a chapter whose own fonts are in waits for the blanks, ms: they are small, and asked for first. */
const BLANK_LIMIT_MS = 500

/** On an element that stands in the blank, or has its own fonts within one that does: by which rule of ours (standIn). */
const SET_ATTR = 'data-folio-set'
const XHTML = 'http://www.w3.org/1999/xhtml'
/** Elements that show words their text doesn't have, or show it in a box of the browser's. */
const NOT_PLAIN = /^(q|button|input|meter|optgroup|option|progress|select|textarea)$/i
/** What a style sheet puts before or after an element, where that is nothing, or no Chinese. */
const NOTHING_CHINESE = /^(none|normal|"[^"\\\u2e80-\uffff]*")$/

interface Shown {
  /** the chapter's frame, in the room that shows a page of it */
  iframe?: HTMLIFrameElement
  element: HTMLElement
  document?: Document
}

interface Standing {
  /** the elements with text still in the blank, in the order of the text */
  left: Set<Element>
  /** what has an element set in its own fonts within one that stands in the blank */
  own: Map<Element, string>
  sheet: CSSStyleSheet
  /** the last element on the page in view */
  last?: Element
  /** ends the looking at each frame, once it has begun */
  stop?: () => void
}
const standing = new Map<Document, Standing>()
const unseen = new WeakSet<Document>()

/** Notes that no page of a chapter will be seen: its pages are counted. */
export function neverSeen(doc: Document): void {
  unseen.add(doc)
}

/** The blanks asked for, by the fonts they stand in for: none for one that hasn't come. */
const blanks = new Map<string, FontFace | undefined>()
let arriving: Promise<unknown> = Promise.resolve()

/** Has the blanks loaded for the fonts that a style names. */
export function loadBlanks(css: string): void {
  for (const { family, blank } of BLANK_FAMILIES) {
    if (blanks.has(family) || !css.includes(`'${family}'`)) continue
    blanks.set(family, undefined)
    const come = facesOf(blank)
      .then(async ([face]) => blanks.set(family, await face?.load()))
      .catch(() => undefined)
    arriving = Promise.all([arriving, come])
  }
}

/** Resolves once the blanks asked for have come, or not in time. */
export const blanksCome = (): Promise<unknown> => Promise.race([arriving, new Promise((late) => setTimeout(late, BLANK_LIMIT_MS))])

/** A list of fonts, as the browser gives it, with each blank before the font it stands in for. */
const withBlanks = (fonts: string): string =>
  BLANK_FAMILIES.reduce((list, { family, blank }) => list.replace(`"${family}"`, `"${blank}", "${family}"`), fonts)

/**
 * Whether a chapter has a box that can be scrolled by itself. The browser moves one without a frame of
 * the page's: what comes into view in it is painted before it can be looked at, and where the page is
 * busy drawing the rest of the chapter, not painted in time. (The body's own scrolling is its frame's,
 * which has none, unless the root has some too.)
 */
function hasScroller({ body, documentElement }: Document, view: Window): boolean {
  const scrolls = (el: Element): boolean => /auto|scroll/.test(view.getComputedStyle(el).overflow)
  return Array.from(body.querySelectorAll('*')).some(scrolls) || (scrolls(body) && view.getComputedStyle(documentElement).overflow !== 'visible')
}

/**
 * Whether the first letter and line of an element are set as the rest of it is, and it isn't moved by
 * an animation, for which the browser takes no frame of the page's; and so for all that it is in, whose
 * first letter can be its own. (A first letter some lines high has the room of what is drawn of it, and
 * of a blank that is nothing.)
 */
function isPlain(view: Window, el: Element | null, known: Map<Element, boolean>): boolean {
  if (!el) return true
  let plain = known.get(el)
  if (plain === undefined) {
    const { fontWeight, animationName } = view.getComputedStyle(el)
    const parts = [view.getComputedStyle(el, '::first-letter'), view.getComputedStyle(el, '::first-line')]
    plain =
      parts.every((part) => part.fontWeight === fontWeight) &&
      !/\d/.test(parts[0].getPropertyValue('initial-letter')) &&
      animationName === 'none' &&
      isPlain(view, el.parentElement, known)
    known.set(el, plain)
  }
  return plain
}

/**
 * Picks the elements of a chapter that can stand in the blank, by the styles of those with Chinese
 * text of their own. What begins it, once all the chapter's fonts have loaded and before it is laid
 * out; nothing, where it isn't worth while.
 */
export function standIn(doc: Document, styles: Map<Element, CSSStyleDeclaration>): (() => void) | undefined {
  const view = doc.defaultView
  const length = doc.body?.textContent?.length ?? 0
  if (!view || standing.has(doc) || length < WORTHWHILE[0] || length > WORTHWHILE[1] || styles.size > MOST_ELEMENTS) return undefined
  const plain = new Map<Element, boolean>()
  const inBlank = new Map<Element, string>()
  for (const [el, style] of styles) {
    // (of the other weights nothing stands in the blank: each of their characters is in one of a hundred files)
    if (style.fontWeight !== '400' || el.namespaceURI !== XHTML || NOT_PLAIN.test(el.localName)) continue
    // (a list's item has its number, and one without a box of its own can't be looked for on the page)
    if (/list-item|contents/.test(style.display)) continue
    const { fontFamily } = style
    const fonts = withBlanks(fontFamily)
    if (fonts === fontFamily) continue
    if (['::before', '::after'].some((part) => !NOTHING_CHINESE.test(view.getComputedStyle(el, part).content))) continue
    if (!isPlain(view, el, plain)) continue
    inBlank.set(el, fonts)
  }
  if (!inBlank.size || hasScroller(doc, view)) return undefined
  // (all else in those elements would inherit the blank: words in bold, a picture's description)
  const own = new Map<Element, string>()
  for (const el of inBlank.keys()) {
    own.set(el, (styles.get(el) as CSSStyleDeclaration).fontFamily)
    for (const child of el.children) if (!inBlank.has(child) && child.localName !== 'br') own.set(child, view.getComputedStyle(child).fontFamily)
  }
  return () => {
    const faces = [...blanks].filter(([family]) => Array.from(inBlank.values()).some((fonts) => fonts.includes(`"${family}"`))).map(([, face]) => face)
    if (!doc.defaultView || !faces.length || faces.includes(undefined)) return
    const names = new Map<string, string>()
    const nameOf = (fonts: string): string => {
      if (!names.has(fonts)) names.set(fonts, String(names.size))
      return names.get(fonts)!
    }
    const marks = Array.from(new Map([...own, ...inBlank]), ([el, fonts]): [Element, string] => [el, nameOf(fonts)])
    const ownNames = new Map(Array.from(own, ([el, fonts]) => [el, nameOf(fonts)]))
    const rules = Array.from(names, ([fonts, name]) => `[${SET_ATTR}="${name}"] { font-family: ${fonts} !important; }`)
    try {
      const sheet = new doc.defaultView.CSSStyleSheet()
      standing.set(doc, { left: new Set(inBlank.keys()), own: ownNames, sheet })
      // (they stay there, named by nothing: to take one away has the chapter laid out again)
      for (const face of faces as FontFace[]) doc.fonts.add(face)
      // (in a layer, which for what is !important goes before all that is in none)
      sheet.replaceSync(`@layer folio-set { ${rules.join(' ')} }`)
      doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet]
      for (const [el, name] of marks) el.setAttribute(SET_ATTR, name)
    } catch (err) {
      console.warn('a chapter could not be laid out in the blank', err)
      endBlank(doc)
    }
  }
}

/** Gives elements the font the blank stands in for. */
function giveOwn(state: Standing, elements: Element[]): void {
  for (const el of elements) state.left.delete(el)
  for (const el of elements) {
    // (within one that is still in the blank it would inherit that)
    if (el.parentElement && state.left.has(el.parentElement)) el.setAttribute(SET_ATTR, state.own.get(el)!)
    else el.removeAttribute(SET_ATTR)
    for (const child of el.children) if (!state.left.has(child)) child.removeAttribute(SET_ATTR)
  }
}

/** Whether any of an element's text may be in the room that shows a page of its chapter. */
function isIn(room: DOMRect, el: Element): boolean {
  // (text that runs out of its element, one of a set height, can be anywhere)
  if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) return true
  const touches = ({ left, right, top, bottom }: DOMRect): boolean => left <= room.right && right >= room.left && top <= room.bottom && bottom >= room.top
  // (one that runs on over pages is in all of its boxes, and the box round them in other pages too)
  return touches(el.getBoundingClientRect()) && Array.from(el.getClientRects()).some(touches)
}

/** Gives what is on the page in view its own font. */
function drawPage({ iframe, element }: Shown, state: Standing): void {
  const room = element.parentElement?.getBoundingClientRect()
  const frame = iframe?.getBoundingClientRect()
  if (!room || !frame) return
  const over = new DOMRect(room.left - frame.left, room.top - frame.top, room.width, room.height)
  for (;;) {
    const page = Array.from(state.left).filter((el) => isIn(over, el))
    if (!page.length) return
    state.last = page[page.length - 1]
    giveOwn(state, page)
    // (and again: another font than expected, its file damaged, may have moved something into view)
  }
}

/**
 * Calls `look` in every frame between all that can move a page in it and its painting: that is when
 * the browser tells of sizes that have changed (a ResizeObserver), so an element has another in each.
 * What ends it.
 */
function beforeEachPaint(look: () => void): () => void {
  const pulse = document.createElement('div')
  pulse.style.cssText = 'position: fixed; top: 0; left: 0; width: 1px; height: 1px; visibility: hidden; contain: strict; pointer-events: none;'
  pulse.setAttribute('aria-hidden', 'true')
  document.body.append(pulse)
  const observer = new ResizeObserver(look)
  observer.observe(pulse)
  let beats = 0
  const beat = (): void => {
    pulse.style.height = `${(++beats % 2) + 1}px`
    frame = requestAnimationFrame(beat)
  }
  let frame = requestAnimationFrame(beat)
  return () => {
    cancelAnimationFrame(frame)
    observer.disconnect()
    pulse.remove()
  }
}

/**
 * Draws a chapter that stands in the blank, as it is shown: each page that comes into view before it
 * is painted, and the rest from there on, then what is before it, while the reader is idle.
 */
export function drawStanding(view: Shown): void {
  const doc = view.document
  const state = doc && standing.get(doc)
  if (!doc || !state || state.stop || unseen.has(doc)) return
  /** Does something for the chapter, while it stands in the blank; if that fails, the blank goes at once. */
  const safely = (act: () => void): void => {
    if (standing.get(doc) !== state) return
    try {
      act()
    } catch (err) {
      console.warn('a chapter could not be drawn in parts', err)
      endBlank(doc)
    }
  }
  state.stop = beforeEachPaint(() => safely(() => drawPage(view, state)))
  const least = Math.max(SLICE_LETTERS[0], (doc.body.textContent?.length ?? 0) * LEAST_PART)
  let letters = least
  const next = (): void =>
    safely(() => {
      const rest = Array.from(state.left)
      const { last } = state
      const after = last ? rest.findIndex((el) => last.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) : 0
      const inOrder = after < 0 ? rest.reverse() : [...rest.slice(after), ...rest.slice(0, after).reverse()]
      const some: Element[] = []
      for (let n = 0; some.length < inOrder.length && n < letters; n += inOrder[some.length - 1].textContent?.length ?? 0) some.push(inOrder[some.length])
      if (!some.length) return endBlank(doc)
      const began = performance.now()
      giveOwn(state, some)
      void doc.body.offsetHeight
      // (as many as fit: the first ones have the most characters not met before)
      letters = Math.max(least, Math.min(SLICE_LETTERS[1], (letters * SLICE_MS) / Math.max(1, performance.now() - began)))
      requestIdleCallback(next, { timeout: 500 })
    })
  // (not before the page itself has been drawn: a frame or two on)
  setTimeout(() => requestIdleCallback(next, { timeout: 500 }), 100)
}

/** Takes the blank out of a chapter: all of it is in its own font. */
function endBlank(doc: Document): void {
  const state = standing.get(doc)
  if (!state) return
  leaveBlank(doc)
  for (const el of doc.querySelectorAll(`[${SET_ATTR}]`)) el.removeAttribute(SET_ATTR)
  doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((sheet) => sheet !== state.sheet)
}

/** Whether a chapter on the page is still being given its own font: what else waits for the reader to be idle waits for that. */
export const drawing = (): boolean => Array.from(standing.keys()).some((doc) => !unseen.has(doc))

/** Forgets a chapter that is taken away. */
export function leaveBlank(doc: Document | undefined): void {
  if (!doc) return
  standing.get(doc)?.stop?.()
  standing.delete(doc)
}
