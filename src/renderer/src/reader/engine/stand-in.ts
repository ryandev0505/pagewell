/**
 * A long Chinese chapter laid out before its characters are read.
 *
 * To lay a text out the browser asks how wide each character is, and Windows draws its outline to
 * say so: a tenth of a millisecond, but for 3,000 different ones in a chapter of a novel, of which
 * a few hundred are on the page that is opened. Every Chinese character of 思源宋體 is an em wide
 * and high, though. So the chapter is laid out in a font that has one blank of that size for all of
 * them (scripts/make-regular-serif.py), each line and page where it is going to be; what is on the
 * page in view has its own font before it is seen, and the rest gets it a few paragraphs at a time,
 * while the reader is idle. Then the blank is gone.
 *
 * (Only in pages: nothing is moved there but by turning to another page, and what is on it is known.)
 */
import { BLANK_FAMILIES } from '../themes'
import { askFor, drawInLoaded, loadMissed, missed } from './lent-fonts'

/** The blanks in a list of fonts, as the browser gives it, and the fonts they stand in for. */
const BLANKS = new RegExp(BLANK_FAMILIES.map(({ blank }) => `"${blank}", `).join('|'), 'g')
const OWN = new RegExp(BLANK_FAMILIES.map(({ family }) => `"${family}"(, )?`).join('|'), 'g')
/** With less text than this, most of a chapter is on its first pages. */
const WORTHWHILE = 1500
/** How long what is done at a time while the reader is idle should take, ms: about a frame. */
const SLICE_MS = 16
/** ...and how many letters it is at least: to lay the chapter out again for a few takes nearly as long. */
const LEAST_LETTERS = 500

/** A text's font, as FontFaceSet takes it, and its letters. */
export type Text = [font: string, letters: string]

interface Shown {
  /** the chapter's frame, in the room that shows a page of it */
  iframe?: HTMLIFrameElement
  element: HTMLElement
  document?: Document
}

interface Standing {
  /** whether the blank stands in for a character */
  for: (letter: string) => boolean
  /** all of its texts, and whether their fonts have come */
  texts: Text[]
  come: boolean
  /** the elements with text of their own still in the blank, in the order of the text (read when first needed) */
  left?: Set<HTMLElement>
  /** those whose fonts have been asked for by themselves, and have come, or never will */
  asked: Set<HTMLElement>
  /** whether bold text, say, has been given its font before all of that had come: what comes later isn't seen in it until the chapter is given it anew */
  early: boolean
  /** those given their own font, and the font-family their style attribute had */
  own: Map<HTMLElement, [value: string, priority: string]>
  /** the first and the last on the page in view, and where that was when it was last looked at */
  ends: HTMLElement[]
  seen?: string
}
const standing = new Map<Document, Standing>()
const unseen = new WeakSet<Document>()

/** Notes that no page of a chapter will be seen: its pages are counted. */
export function neverSeen(doc: Document): void {
  unseen.add(doc)
}

/** The characters each blank has, by its family. */
const covered = new Map<string, Set<number>>()
function charactersOf(family: string, face: FontFace): Set<number> {
  let codes = covered.get(family)
  if (codes) return codes
  covered.set(family, (codes = new Set()))
  for (const [, from, to] of face.unicodeRange.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/gi)) {
    for (let code = parseInt(from, 16); code <= parseInt(to ?? from, 16); code++) codes.add(code)
  }
  return codes
}

/**
 * Has a chapter laid out in the blank, if that is worth while, before it is laid out at all: loads
 * that and what of its texts' fonts it doesn't stand in for (`whole`: all of them). Whether it does.
 */
export async function beginInBlank(doc: Document, texts: Text[], whole = false): Promise<boolean> {
  if (standing.has(doc) || (doc.body?.textContent?.length ?? 0) < WORTHWHILE) return false
  const lent = Array.from(doc.fonts)
  const blanks = BLANK_FAMILIES.flatMap(({ blank, variable }) => {
    // (the browser gives a family's name in quotation marks)
    const face = lent.find(({ family }) => family.replace(/"/g, '') === blank)
    return face ? [{ blank, variable, face }] : []
  })
  if (!blanks.length || withParts(doc, setsInitial).length) return false
  const sets = blanks.map(({ blank, face }) => charactersOf(blank, face))
  const standsFor = (letter: string): boolean => sets.some((codes) => codes.has(letter.codePointAt(0)!))
  const all = whole && !unseen.has(doc)
  const now = texts.flatMap(([font, letters]): Text[] => {
    const others = font.replace(OWN, '')
    if (all || others === font) return [[font, letters]]
    const stoodFor = [...letters].filter(standsFor).join('')
    return [
      [font, [...letters].filter((letter) => !standsFor(letter)).join('')],
      // (a font of the book's own may have them too)
      [others, stoodFor],
      // (the characters of the regular weight are all in one font, which the page in view is going to need)
      [font, stoodFor && !unseen.has(doc) && / (400|normal) /.test(font) ? '一' : '']
    ]
  })
  await askFor(doc, [...blanks.map(({ blank }): Text => [`16px '${blank}'`, '一']), ...now])
  if (!doc.defaultView || blanks.some(({ face }) => face.status !== 'loaded')) return false
  for (const { blank, variable } of blanks) doc.documentElement.style.setProperty(variable, `'${blank}',`)
  standing.set(doc, { for: standsFor, texts, come: all, asked: new Set(), early: false, own: new Map(), ends: [] })
  return true
}

const PART = /::?(?:before|after|first-letter)\b|::marker\b/g
/** The elements for parts of which a chapter's style sheets say something: no element of their own tells of them. */
function withParts(doc: Document, says: (style: CSSStyleDeclaration) => boolean): HTMLElement[] {
  const selectors: string[] = []
  const read = (rules: Iterable<CSSRule>): void => {
    for (const rule of rules) {
      const { selectorText, style, cssRules, styleSheet } = rule as Partial<CSSStyleRule & CSSImportRule>
      if (selectorText && style && says(style)) {
        for (const one of selectorText.split(/,(?![^()]*\))/)) selectors.push(one.replace(PART, '').trim() || '*')
      }
      try {
        const inner = cssRules ?? styleSheet?.cssRules
        if (inner?.length) read(Array.from(inner))
      } catch {
        // (a sheet whose rules may not be read)
      }
    }
  }
  read(Array.from(doc.styleSheets, (sheet) => ({ styleSheet: sheet }) as unknown as CSSRule))
  return selectors.flatMap((selector) => {
    try {
      return Array.from(doc.documentElement.querySelectorAll<HTMLElement>(selector))
    } catch {
      return [] // (a selector that is none without its part)
    }
  })
}

/** A letter set some lines high: its room is what is drawn of it, and of a blank that is nothing. */
const setsInitial = (style: CSSStyleDeclaration): boolean => /^[\d.]/.test(style.getPropertyValue('initial-letter'))
/** Words put before or after an element. */
const putsWords = (style: CSSStyleDeclaration): boolean => /attr\(|counters?\(|[\u2e80-\uffff]/.test(style.getPropertyValue('content'))

/** The elements with text of their own that the blank stands in for, in the order of the text. */
function withText(doc: Document, state: Standing): Set<HTMLElement> {
  const found = new Set<HTMLElement>()
  const texts = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const { parentElement } = node
    if (!parentElement || found.has(parentElement)) continue
    for (const letter of node.nodeValue ?? '') {
      if (!state.for(letter)) continue
      found.add(parentElement)
      break
    }
  }
  // (and the number of a list's item, the words for a picture that isn't there, those in a form)
  for (const el of doc.body.querySelectorAll<HTMLElement>('li, img, input, textarea, select')) found.add(el)
  for (const el of withParts(doc, putsWords)) found.add(el)
  return found
}

/** An element's text, in the fonts the blank stands in for; none when those have been asked for already. */
function toAskFor(state: Standing, el: HTMLElement): Text | undefined {
  const style = state.come || state.asked.has(el) ? undefined : el.ownerDocument.defaultView?.getComputedStyle(el)
  if (!style || style.fontWeight === '400') return undefined
  const text: Text = [`${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily.replace(BLANKS, '')}`, el.textContent ?? '']
  return el.ownerDocument.fonts.check(...text) ? undefined : text
}

/** Asks for the fonts of elements on the page in view (a bold heading): a promise while some have to come. */
function ask(doc: Document, state: Standing, elements: HTMLElement[]): Promise<unknown> | undefined {
  const lacking = elements.flatMap((el) => {
    const text = toAskFor(state, el)
    return text ? [{ el, text }] : []
  })
  if (!lacking.length) return undefined
  return askFor(doc, lacking.map(({ text }) => text)).then(() => {
    if (state.early) drawInLoaded(doc)
    for (const { el } of lacking) state.asked.add(el)
  })
}

/** Gives elements the font the blank stands in for. */
function giveOwn(doc: Document, state: Standing, elements: HTMLElement[]): void {
  const view = doc.defaultView
  // (all are read before any is set: an element inherits its parent's)
  const fonts = view ? elements.map((el) => view.getComputedStyle(el)).map(({ fontFamily, fontWeight }) => ({ family: fontFamily, regular: fontWeight === '400' })) : []
  fonts.forEach(({ family, regular }, i) => {
    const el = elements[i]
    state.left?.delete(el)
    if (!regular && !state.come) state.early = true
    const own = family.replace(BLANKS, '')
    if (own === family || !el.style) return
    state.own.set(el, [el.style.getPropertyValue('font-family'), el.style.getPropertyPriority('font-family')])
    el.style.setProperty('font-family', own, 'important')
  })
}

/** Where the room that shows a page of a chapter lies over it, in the chapter's own measures. */
function roomOver({ iframe, element }: Shown): DOMRect | undefined {
  const room = element.parentElement?.getBoundingClientRect()
  const frame = iframe?.getBoundingClientRect()
  return room && frame && new DOMRect(room.left - frame.left, room.top - frame.top, room.width, room.height)
}

const touches = (room: DOMRect, box: DOMRect): boolean =>
  box.left <= room.right && box.right >= room.left && box.top <= room.bottom && box.bottom >= room.top

/**
 * Gives what is on the page in view its own font, before it is seen; a promise when some of that
 * font is still to come, and it can't all be seen before.
 */
export function drawPage(view: Shown): Promise<unknown> | undefined {
  const doc = view.document
  const state = doc && standing.get(doc)
  const room = state && !unseen.has(doc) && roomOver(view)
  if (!doc || !room) return undefined
  state.left ??= withText(doc, state)
  const page: HTMLElement[] = []
  const inView: HTMLElement[] = []
  for (const el of state.left) {
    const boxes = Array.from(el.getClientRects())
    if (boxes.some((box) => touches(room, box))) inView.push(el)
    // (one without a box of its own, display: contents, can be anywhere)
    else if (boxes.length) continue
    page.push(el)
  }
  if (inView.length) state.ends = [inView[0], inView[inView.length - 1]]
  const coming = ask(doc, state, page)
  giveOwn(doc, state, coming ? page.filter((el) => !toAskFor(state, el)) : page)
  // (and the fonts of what a style sheet makes of the text, which nothing tells of but that: lent-fonts.ts)
  const late = page.length && !coming ? missed(doc, true) : []
  state.seen = whereabouts(view, state)
  return coming ? coming.then(() => drawPage(view)) : late.length ? loadMissed(doc, late) : undefined
}

/** Where the page is, and what is at its ends: another, and there may be something else on it. */
const whereabouts = (view: Shown, { ends }: Standing): string => {
  const { left, top, width, height } = roomOver(view) ?? new DOMRect()
  const boxes = ends.flatMap((el) => Array.from(el.getClientRects(), (box) => [box.left, box.top, box.width, box.height]))
  return [left, top, width, height, ...boxes].join()
}

/**
 * Gives the rest of a chapter its own font, from the page in view on and then what is before it.
 * Until that is done, a page that comes into view has it first.
 */
export function drawTheRest(view: Shown): void {
  const doc = view.document
  const state = doc && standing.get(doc)
  if (!doc || !state || unseen.has(doc)) return
  const over = (): boolean => standing.get(doc) !== state
  const watch = (): void => {
    if (over()) return
    if (whereabouts(view, state) !== state.seen) void drawPage(view)
    requestAnimationFrame(watch)
  }
  requestAnimationFrame(watch)
  let letters = LEAST_LETTERS
  const next = (): void => {
    if (over()) return
    const rest = Array.from(state.left ?? [])
    const last = state.ends[1]
    const after = last ? rest.findIndex((el) => last.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) : 0
    const inOrder = after < 0 ? rest.reverse() : [...rest.slice(after), ...rest.slice(0, after).reverse()]
    const some: HTMLElement[] = []
    for (let n = 0; some.length < inOrder.length && n < letters; n += inOrder[some.length - 1].textContent?.length ?? 0) some.push(inOrder[some.length])
    if (!some.length) return endBlank(doc)
    const began = performance.now()
    giveOwn(doc, state, some)
    void doc.body.offsetHeight
    // (as many as fit: the first ones have the most characters not met before)
    letters = Math.min(8 * LEAST_LETTERS, Math.max(LEAST_LETTERS, (letters * SLICE_MS) / Math.max(1, performance.now() - began)))
    requestIdleCallback(next, { timeout: 500 })
  }
  const begin = async (): Promise<void> => {
    if (over()) return
    if (!state.come) await askFor(doc, state.texts)
    if (state.early) drawInLoaded(doc)
    state.early = false
    state.come = true
    requestIdleCallback(next, { timeout: 500 })
  }
  // (not before the page itself has been drawn: a frame or two on)
  setTimeout(() => requestIdleCallback(() => void begin(), { timeout: 500 }), 100)
}

/** Takes the blank out of a chapter: all of it is in its own font. */
export function endBlank(doc: Document | undefined): void {
  const state = doc && standing.get(doc)
  if (!doc || !state) return
  standing.delete(doc)
  for (const { variable } of BLANK_FAMILIES) doc.documentElement.style.removeProperty(variable)
  for (const [el, [value, priority]] of state.own) {
    if (value) el.style.setProperty('font-family', value, priority)
    else el.style.removeProperty('font-family')
    if (!el.getAttribute('style')) el.removeAttribute('style')
  }
}

/** Whether a chapter on the page is still being given its own font: what else waits for the reader to be idle waits for that. */
export const drawing = (): boolean => Array.from(standing.keys()).some((doc) => !unseen.has(doc))

/** Forgets a chapter that is taken away. */
export function leaveBlank(doc: Document | undefined): void {
  if (doc) standing.delete(doc)
}
