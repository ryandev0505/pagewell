/**
 * Runtime fixes for epub.js 0.3.93.
 *
 * Mapping.splitTextNodeIntoRanges trims the text before computing word offsets
 * but applies those offsets to the untrimmed node, so page-start CFIs point a
 * few characters too early (often onto the previous page). It also treats a
 * whole CJK paragraph — which has no spaces — as a single word, so the start
 * of a page in a Chinese book resolves to the start of the paragraph on the
 * previous page. Restoring a saved position then shows the wrong page.
 *
 * The replacement splits on real offsets and yields one range per CJK char.
 */
import Contents from 'epubjs/src/contents'
import EpubCFI from 'epubjs/src/epubcfi'
import ContinuousViewManager from 'epubjs/src/managers/continuous'
import DefaultViewManager from 'epubjs/src/managers/default'
import Views from 'epubjs/src/managers/helpers/views'
import IframeView from 'epubjs/src/managers/views/iframe'
import Locations from 'epubjs/src/locations'
import Mapping from 'epubjs/src/mapping'
import { Highlight, Underline } from 'marks-pane'
import { keepDom, takenFrom } from '../../lib/keep-dom'
import { setInHorizontalLines } from '../chinese'
import { firstDrawn, targetIn } from './chapter-starts'
import { insertedIn } from './dashes'
import { type HeldLine, holdLine, isWhereLeft, noteLine, type ScrolledChapter } from './held-line'
import { rawOffset, SHY, visibleOffset } from './hyphenation'
import { askFor, drawInLoaded, fontsLent, loadMissed, returnFonts } from './lent-fonts'
import { blanksCome, drawStanding, leaveBlank, standIn } from './stand-in'
import { tokenOffsets } from './text-ranges'

function splitTextNodeIntoRanges(node: Node): Range[] {
  const doc = node.ownerDocument!
  if (node.nodeType !== Node.TEXT_NODE) {
    const range = doc.createRange()
    range.selectNodeContents(node)
    return [range]
  }
  const ranges = tokenOffsets(node.textContent ?? '').map(([start, end]) => {
    const range = doc.createRange()
    range.setStart(node, start)
    range.setEnd(node, end)
    return range
  })
  if (!ranges.length) {
    const range = doc.createRange()
    range.selectNodeContents(node)
    return [range]
  }
  return ranges
}

/**
 * DefaultViewManager.next only scrolls to the next spread when
 * `scrollLeft + offsetWidth + delta <= scrollWidth`. The spread width (delta)
 * is fractional at many window sizes / display scalings, so on the last spread
 * of a section that test can fail by less than a pixel and the final pages are
 * unreachable (next() silently does nothing). The same test with 2px of slack
 * for that rounding (offsetWidth is an integer, delta and scrollWidth are not).
 */
interface PagedManager {
  views: { length: number }
  isPaginated: boolean
  settings: { axis?: string; direction?: string }
  container: HTMLElement
  layout: { delta: number }
  scrollLeft: number
  scrollBy(x: number, y: number, silent: boolean): void
  next(): Promise<void> | undefined
}

export function nextSpreadAvailable(scrollLeft: number, offsetWidth: number, delta: number, scrollWidth: number): boolean {
  return delta > 0 && scrollLeft + offsetWidth + delta <= scrollWidth + 2
}

function patchNextSpread(): void {
  const proto = (DefaultViewManager as unknown as { prototype: PagedManager }).prototype
  const original = proto.next
  proto.next = function (this: PagedManager) {
    const dir = this.settings.direction
    const c = this.container
    if (this.views.length && this.isPaginated && this.settings.axis === 'horizontal' && (!dir || dir === 'ltr')) {
      if (nextSpreadAvailable(c.scrollLeft, c.offsetWidth, this.layout.delta, c.scrollWidth)) {
        this.scrollLeft = c.scrollLeft
        this.scrollBy(this.layout.delta, 0, true)
        return undefined
      }
    }
    return original.call(this)
  }
}

/**
 * In vertical lines a page is as tall as the layout, and next() and prev() step by
 * `layout.height`; DefaultViewManager.moveTo lines a page up by `layout.delta` instead. A
 * vertical view sets delta to the height when it renders, but the next layout calculation (a
 * resize) puts the width back, so after that a jump within the file shown stopped across two
 * pages: the end of one and the top of the next.
 */
export function verticalPageTop(top: number, pageHeight: number, scrollHeight: number): number {
  if (pageHeight <= 0) return 0
  const page = Math.floor(top / pageHeight) * pageHeight
  return Math.max(0, Math.min(page, scrollHeight - pageHeight))
}

interface MovingManager extends PagedManager {
  layout: { delta: number; height: number }
  moveTo(offset: { left: number; top: number }, width: number): void
  scrollTo(x: number, y: number, silent: boolean): void
}

function patchVerticalMoveTo(): void {
  const proto = (DefaultViewManager as unknown as { prototype: MovingManager }).prototype
  const original = proto.moveTo
  proto.moveTo = function (this: MovingManager, offset, width) {
    original.call(this, offset, width)
    if (!this.isPaginated || this.settings.axis !== 'vertical') return
    // the horizontal position as epub.js set it; the page by its height
    this.scrollTo(this.container.scrollLeft, verticalPageTop(offset.top, this.layout.height, this.container.scrollHeight), true)
  }
}

/**
 * Auto-hyphenation inserts soft hyphens into rendered text (hyphenation.ts), and a word
 * joiner goes in before a dash set close to a word, a zero-width space after it before a
 * quotation (dashes.ts). CFI text offsets are counted without them and mapped back when
 * resolved, so a CFI is the same whether or not the page was hyphenated, and as it was
 * before dashes were held.
 */
interface CfiProto {
  pathTo(node: Node, offset: number | null | undefined, ignoreClass?: string): unknown
  toRange(doc?: Document, ignoreClass?: string): Range | null
  findNode(steps: { id?: string }[], doc: Document, ignoreClass?: string): Node | null
}

/** A place is found by the way to it where an id on it was taken from its element (keep-dom.ts). */
function patchTakenIds(): void {
  const proto = (EpubCFI as unknown as { prototype: CfiProto }).prototype
  const { findNode } = proto
  proto.findNode = function (this: CfiProto, steps, doc, ignoreClass) {
    const known = steps.map((step) => (takenFrom(doc, step.id) ? { ...step, id: undefined } : step))
    return findNode.call(this, known, doc, ignoreClass)
  }
}

function patchSoftHyphenOffsets(): void {
  const proto = (EpubCFI as unknown as { prototype: CfiProto }).prototype
  const pathTo = proto.pathTo
  proto.pathTo = function (this: CfiProto, node, offset, ignoreClass) {
    if (node && node.nodeType === Node.TEXT_NODE && offset != null && offset >= 0) {
      const data = (node as Text).data
      const inserted = insertedIn(node)
      if (inserted || data.includes(SHY)) offset = visibleOffset(data, offset, inserted)
    }
    return pathTo.call(this, node, offset, ignoreClass)
  }
  const toRange = proto.toRange
  proto.toRange = function (this: CfiProto, doc, ignoreClass) {
    const range = toRange.call(this, doc, ignoreClass)
    if (!range) return range
    const fix = (node: Node, offset: number): number => {
      if (node.nodeType !== Node.TEXT_NODE) return offset
      const inserted = insertedIn(node)
      return inserted || (node as Text).data.includes(SHY) ? rawOffset((node as Text).data, offset, inserted) : offset
    }
    const { startContainer, startOffset, endContainer, endOffset } = range
    const start = fix(startContainer, startOffset)
    const end = fix(endContainer, endOffset)
    if (start !== startOffset || end !== endOffset) {
      range.setEnd(endContainer, end)
      range.setStart(startContainer, start)
    }
    return range
  }
}

/**
 * A chapter's web fonts start loading with its first frame, which comes after epub.js has
 * measured the chapter and placed the page: once they arrive the text reflows and the page
 * shown is no longer the one asked for (a jump into Pride and Prejudice landed five spreads
 * early). So a newly shown chapter is placed only once its text is set in its fonts.
 */
export interface FontsLike {
  readonly status: string
  /** (undefined once the chapter's frame is gone) */
  readonly ready?: Promise<unknown>
}

/**
 * Resolves once a chapter's fonts have loaded: when the faces asked for (`loading`) have
 * arrived, then after two frames and once the fonts are ready, and again if a font that
 * arrived brought in another. (Chromium starts a document's own loads at a frame of its
 * choosing, up to 150 ms on, and reports them only then, so the faces the text needs are
 * asked for outright.) Never waits longer than `limit` ms, for fonts that never arrive.
 */
export function fontsSettled(
  fonts: FontsLike | undefined,
  nextFrame: (done: () => void) => void,
  loading: Promise<unknown> = Promise.resolve(),
  limit = 5000
): Promise<void> {
  if (!fonts) return Promise.resolve()
  const settled = loading.catch(() => undefined).then(
    () =>
      new Promise<void>((resolve) => {
        let rounds = 0
        const check = (): void => {
          if (fonts.status === 'loaded' || !fonts.ready || ++rounds > 3) resolve()
          else void fonts.ready.then(() => nextFrame(check))
        }
        nextFrame(() => nextFrame(check))
      })
  )
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      console.warn(`fonts not loaded after ${limit} ms (${fonts.status}); placing the page anyway`)
      resolve()
    }, limit)
  })
  return Promise.race([settled, timeout]).finally(() => clearTimeout(timer))
}

/**
 * A mark is drawn over its words, line by line. Of a paragraph wholly in it, marks-pane took the
 * paragraph's own box for that of its lines, and drew a block as wide as the page.
 */
function patchMarkedWords(): void {
  Highlight.prototype.filteredRanges = function () {
    return this.range ? wordBoxes(this.range).map(({ box }) => box) : []
  }
}

/** The boxes of the words in a range, line by line, and whether they are a reading beside the text (ruby). */
function wordBoxes(range: Range): { box: DOMRect; reading: boolean }[] {
  const first = range.startContainer
  const doc = first.ownerDocument
  if (!doc) return []
  const found: { box: DOMRect; reading: boolean }[] = []
  const words = doc.createRange()
  const texts = doc.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT)
  // (from its first words to its last, and no others: a chapter can be a whole book, with many marks)
  texts.currentNode = first
  for (let text = first.nodeType === Node.TEXT_NODE ? first : texts.nextNode(); text; text = texts.nextNode()) {
    if (range.comparePoint(text, 0) > 0) break
    if (!range.intersectsNode(text)) continue
    words.selectNodeContents(text)
    if (text === first) words.setStart(text, range.startOffset)
    if (text === range.endContainer) words.setEnd(text, range.endOffset)
    const reading = !!text.parentElement?.closest('rt, rp')
    for (const box of words.getClientRects()) if (box.width > 0 && box.height > 0) found.push({ box, reading })
  }
  return found
}

/**
 * An underline is a line under each line of its words, in its own ink; in vertical lines at their
 * right, where a reader's marks go in print. marks-pane draws a thin black one, not to be seen on
 * a dark paper, and a box round the words for a press on them: given the ink, the box had it too.
 */
function patchUnderline(): void {
  const { prototype } = Underline
  prototype.render = function () {
    const { element, container, range } = this
    const doc = range?.startContainer.ownerDocument
    if (!element || !container || !range || !doc?.defaultView) return
    const vertical = doc.body && doc.defaultView.getComputedStyle(doc.body).writingMode.startsWith('vertical')
    element.replaceChildren()
    const from = element.getBoundingClientRect()
    const to = container.getBoundingClientRect()
    const draw = (name: string, attributes: Record<string, number | string>): void => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', name)
      for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, String(value))
      element.append(el)
    }
    for (const { box, reading } of wordBoxes(range)) {
      const [x, y] = [box.left - from.left + to.left, box.top - from.top + to.top]
      draw('rect', { x, y, width: box.width, height: box.height, fill: 'none', stroke: 'none' })
      // (the line is under the words, not between them and their readings)
      if (reading) continue
      if (vertical) draw('line', { x1: x + box.width - 1, x2: x + box.width - 1, y1: y, y2: y + box.height })
      else draw('line', { x1: x, x2: x + box.width, y1: y + box.height - 1, y2: y + box.height - 1 })
    }
  }
}

/** The id of the <style> the reader puts in every chapter (its type, colours and fonts). */
export const READER_STYLE_ID = 'folio-reader-style'

/** CSSRule.IMPORT_RULE (a chapter's rules come from its own window, so no instanceof). */
const IMPORT_RULE = 3

interface SheetLike {
  readonly cssRules: ArrayLike<{ readonly type: number; readonly styleSheet?: SheetLike | null }>
}

/**
 * Whether the stylesheets the reader's style @imports are in. It imports the bundled
 * @font-face rules; until they arrive the chapter knows none of its faces, so
 * `fonts.load()` finds nothing to wait for and `fonts.status` says loaded. (On a slow PC
 * that is after the text is first laid out.) Only the reader's own style is looked at:
 * a book's stylesheets have loaded with the chapter, and one that never would must not
 * hold up every page.
 */
export function importsArrived(sheet: SheetLike | null | undefined): boolean {
  if (!sheet) return true
  let rules: SheetLike['cssRules']
  try {
    rules = sheet.cssRules
  } catch {
    return true // a sheet whose rules may not be read has arrived
  }
  return Array.from(rules).every((rule) => rule.type !== IMPORT_RULE || (!!rule.styleSheet && importsArrived(rule.styleSheet)))
}

/** Resolves once the reader style's imports are in, looking each frame; gives up after `limit` ms. */
export function whenImportsArrive(
  sheet: () => SheetLike | null | undefined,
  nextFrame: (done: () => void) => void,
  limit = 5000
): Promise<void> {
  const started = Date.now()
  return new Promise((resolve) => {
    const check = (): void => {
      if (importsArrived(sheet()) || Date.now() - started > limit) resolve()
      else nextFrame(check)
    }
    check()
  })
}

/** The numerals of lists and counters in Chinese and Japanese (cjk-ideographic, trad-chinese-informal, cjk-earthly-branch…). */
const CJK_NUMERALS = '〇一二三四五六七八九十百千萬万零壹貳參肆伍陸柒捌玖拾佰仟贰叁陆甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥、'

/**
 * The characters a chapter's style sheets put in, beside those of its text: words before and
 * after its parts, quotation marks, the marks and numbers of lists. Those beyond Latin only.
 */
export function lettersOfStyles(rules: Iterable<CSSRule>): string {
  let letters = ''
  for (const rule of rules) {
    const { style, cssRules, styleSheet } = rule as Partial<CSSStyleRule & CSSImportRule>
    if (style) {
      for (const name of ['content', 'quotes', 'list-style-type', 'text-emphasis-style']) {
        const value = style.getPropertyValue(name)
        letters += value.replace(/[\0-\u2000]/g, '')
        // (named by the counter too: an English book's numbered headings need none)
        if (/cjk|chinese|japanese|korean|hiragana|katakana/.test(value)) letters += CJK_NUMERALS
        if (/sesame/.test(value)) letters += '﹅﹆'
      }
    }
    try {
      const inner = cssRules ?? styleSheet?.cssRules
      if (inner?.length) letters += lettersOfStyles(Array.from(inner))
    } catch {
      // (a sheet whose rules may not be read)
    }
  }
  return letters
}

/** Text of a weight that no element has: the first letter or line of one, what is put before or after it, a link pointed at. */
export interface WeightedPart {
  /** the elements it is of */
  selector: string
  weight: string
  /** how much of their text it is, at most: none of what is put in, whose letters the style sheets have (lettersOfStyles) */
  letters: number
}

/** How much of an element's text is its first line, in the widest window, or a link's. */
const LINE_LETTERS = 120
const PARTS: [RegExp, number][] = [
  [/::?(before|after)\b|::marker\b/, 0],
  [/::?first-letter\b/, 4],
  [/::?first-line\b|:(hover|focus(-visible|-within)?|active|target)\b/, LINE_LETTERS]
]

/**
 * The parts to which a chapter's style sheets give a weight of their own, which the weights of its
 * elements don't tell of: the usual ones. (What these leave out is found once the chapter is laid
 * out (loadMissed), but it is laid out again for it then, which takes a long one half a second.)
 */
export function weightedParts(rules: Iterable<CSSRule>, inScheme = false): WeightedPart[] {
  const parts: WeightedPart[] = []
  for (const rule of rules) {
    const { style, selectorText, cssRules, styleSheet } = rule as Partial<CSSStyleRule & CSSImportRule>
    const said = style?.getPropertyValue('font-weight') ?? ''
    // (of regular text, which is what nearly all of it is)
    const weight = { bolder: '700', lighter: '100' }[said] ?? said
    if (selectorText && /^(normal|bold|\d+)$/.test(weight)) {
      for (const one of selectorText.split(/,(?![^()]*\))/)) {
        const [, letters] = PARTS.find(([is]) => is.test(one)) ?? []
        const selector = PARTS.reduce((rest, [is]) => rest.replace(new RegExp(is, 'g'), ''), one).trim()
        if (letters !== undefined || inScheme) parts.push({ selector: selector || '*', weight, letters: letters ?? Infinity })
      }
    }
    try {
      const inner = cssRules ?? styleSheet?.cssRules
      // (what the light or the dark makes lighter or bolder: the app can change to it with the chapter open)
      if (inner?.length) parts.push(...weightedParts(Array.from(inner), inScheme || /prefers-color-scheme/.test((rule as Partial<CSSMediaRule>).media?.mediaText ?? '')))
    } catch {
      // (a sheet whose rules may not be read)
    }
  }
  return parts
}

/**
 * Loads the faces a chapter's text is set in, every part of it in its own; resolves once they
 * are in. A Chinese chapter needs 70–100 slices of a CJK face: asked for together they arrive
 * in one wave before the page is laid out, instead of in waves while it is, each laying the
 * whole chapter out again (seconds on a long chapter). What it leaves out is seen to by loadMissed.
 */
async function loadTextFonts(doc: Document | undefined): Promise<void> {
  const win = doc?.defaultView
  if (!doc?.fonts || !doc.body || !win) return
  const wanted = new Map<string, string[]>()
  const want = (style: CSSStyleDeclaration, text: string, weight = style.fontWeight): void => {
    const font = `${style.fontStyle} ${weight} ${style.fontSize} ${style.fontFamily}`
    const texts = wanted.get(font)
    if (texts) texts.push(text)
    else wanted.set(font, [text])
  }
  const texts = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  const chinese = new Map<Element, CSSStyleDeclaration>()
  let within: Element | null = null
  let style: CSSStyleDeclaration | undefined
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const text = node.textContent ?? ''
    if (!node.parentElement || !/\S/.test(text)) continue
    if (node.parentElement !== within) style = win.getComputedStyle((within = node.parentElement))
    want(style!, text)
    if (/\p{Script=Han}/u.test(text)) chinese.set(within!, style!)
  }
  const sheets = Array.from(doc.styleSheets, (sheet) => ({ styleSheet: sheet }) as unknown as CSSRule)
  for (const { selector, weight, letters } of weightedParts(sheets)) {
    try {
      for (const el of doc.body.parentElement!.querySelectorAll(selector)) want(win.getComputedStyle(el), (el.textContent ?? '').trimStart().slice(0, letters), weight)
    } catch {
      // (a selector that is none without its part)
    }
  }
  // and the ellipsis: a Chinese book in a Latin font takes it from a face of its own, 1 em wide,
  // which must not arrive after the page is placed (themes.ts)
  const added = '…' + lettersOfStyles(sheets)
  // (a long chapter in pages is laid out in a blank, its own fonts having loaded: stand-in.ts)
  const begin = isHeld(doc) ? standIn(doc, chinese) : undefined
  await askFor(doc, Array.from(wanted, ([font, letters]) => [font, [...new Set(letters.join(''))].join('') + added]))
  if (begin) await blanksCome()
  // (not one that is shown already, for which they took too long)
  if (isHeld(doc)) begin?.()
}

/**
 * A chapter's text is laid out once, when its type is in. It was laid out as it loaded, again in
 * the reader's style, and a third time in its own fonts: of the 2.3 s that a Chinese novel took to
 * open, 1.9 went to a chapter of 70,000 characters laid out three times. Its styles can be read
 * meanwhile (a margin of a share of the page's width has the text laid out to be known, as ever);
 * whether it can be seen can't, it is all hidden. (Only a chapter in pages: scrolled, its height is
 * that of its text, and epub.js sets how high a picture may be by it.)
 */
function holdText(doc: Document | undefined): void {
  doc?.body?.style.setProperty('content-visibility', 'hidden', 'important')
  doc?.getElementById(HELD_ID)?.remove()
}

/**
 * The same, in the chapter's markup, till its load event: that waits for its style sheets and
 * pictures, and a frame drawn meanwhile, as on a busy PC, laid all of it out for nothing.
 */
const HELD_ID = 'folio-held'
const heldFromTheStart = (markup: string): string =>
  // (the one before the body: a style sheet's comment can have one)
  markup.replace(/<\/head\s*>(?=\s*<body)/i, (end) => `<style id="${HELD_ID}">body { content-visibility: hidden !important; }</style>${end}`)

export function layOutText(doc: Document | undefined): void {
  doc?.body?.style.removeProperty('content-visibility')
}

const isHeld = (doc: Document): boolean => doc.body?.style.getPropertyValue('content-visibility') === 'hidden'

/** The next frame, or 100 ms on, whichever comes first: a hidden or minimised window draws no frames. */
export function nextFrameOrSoon(done: () => void): void {
  let called = false
  const once = (): void => {
    if (called) return
    called = true
    done()
  }
  requestAnimationFrame(once)
  setTimeout(once, 100)
}

interface ViewProto {
  displayed: boolean
  element: HTMLElement
  document?: Document
  iframe: HTMLIFrameElement
  /** the chapter's contents; the reader may ask to be told when its type is set (epub-engine.ts) */
  contents?: { onTypeSet?: () => void }
  display(request: unknown): Promise<ViewProto>
  destroy(): void
  expand(): void
  /** taken out of the page before it was shown, or after */
  takenAway?: boolean
  takeAway?: () => void
  /** the showing on its way, while it is */
  showing?: Promise<ViewProto>
  layout: PageLayout
  /** the size of page its text was last set for, once it has been */
  setFor?: string
  settings: { flow?: string }
  /** the marks drawn over the chapter, if it has any */
  pane?: { render(): void }
  show(): void
  load(contents: string): Promise<unknown>
  onLoad(event: unknown, promise: unknown): void
  setLayout(layout: PageLayout): void
}

/** epub.js's layout: the columns a chapter is set in. */
interface PageLayout {
  name: string
  columnWidth?: number
  gap?: number
  height?: number
  divisor?: number
}
const sizeOf = ({ columnWidth, gap, height, divisor }: PageLayout): string => [columnWidth, gap, height, divisor].join()

/**
 * A chapter is shown once its text is set in its fonts. One that is taken away before that
 * (the window changed size, the reader went elsewhere) is no longer waited for: epub.js waited
 * for the frame it had removed to load, or for its fonts, and what asked for it never heard.
 *
 * A chapter asked for again while it is on its way is the same showing: the scrolling view
 * asks for each chapter it finds in view and not shown yet, as it looks while the page
 * scrolls. epub.js loaded the chapter's frame once more, the first showing, which the reader
 * waited for, never ended, and nothing else was shown after it: the page stayed blank.
 *
 * A chapter epub.js lets go of itself (the scrolling view does so with one far out of view,
 * and keeps the view to show it again when it comes back) is taken away as well, and is
 * shown afresh the next time.
 */
function patchPlaceAfterFonts(): void {
  const proto = (IframeView as unknown as { prototype: ViewProto }).prototype
  const { display, load, onLoad, setLayout, show } = proto
  // A chapter in place can be laid out for another size of page, as when the page's margins
  // follow the window: what depends on where its text falls is done again for it.
  proto.setLayout = function (this: ViewProto, layout) {
    setLayout.call(this, layout)
    // (epub.js sets the layout anew at every turn of a page, too)
    if (!this.setFor || this.setFor === sizeOf(layout)) return
    this.setFor = sizeOf(layout)
    this.contents?.onTypeSet?.()
    this.expand()
  }
  // (one laid out in a blank is drawn from now on: each page of it before it is painted)
  proto.show = function (this: ViewProto) {
    show.call(this)
    drawStanding(this)
  }
  // (its marks are put on before that, and drawn after: where they are isn't known till then)
  for (const { prototype } of [Highlight, Underline]) {
    const { render } = prototype
    prototype.render = function () {
      const doc = this.range?.startContainer.ownerDocument
      if (!doc || !isHeld(doc)) render.call(this)
    }
  }
  const waits = (view: ViewProto): boolean => view.layout.name !== 'pre-paginated' && view.settings.flow === 'paginated'
  proto.load = function (this: ViewProto, contents) {
    return load.call(this, waits(this) ? heldFromTheStart(contents) : contents)
  }
  proto.onLoad = function (this: ViewProto, event, promise) {
    // (the page is HTML made of the chapter's markup, and can have fields which that had as text)
    if (this.iframe.contentDocument) keepDom(this.iframe.contentDocument)
    onLoad.call(this, event, promise)
    if (waits(this)) holdText(this.document)
  }
  proto.display = function (this: ViewProto, request) {
    if (this.displayed) return display.call(this, request)
    if (this.showing) return this.showing
    this.takenAway = false
    const gone = new Promise<void>((resolve) => {
      this.takeAway = () => {
        this.takenAway = true
        resolve()
      }
    })
    const set = display.call(this, request).then(async () => {
      const doc = this.document
      // the faces are known only once the stylesheet that declares them is in
      const style = (): CSSStyleSheet | null | undefined => (doc?.getElementById(READER_STYLE_ID) as HTMLStyleElement | null)?.sheet
      const loading = Promise.all([whenImportsArrive(style, nextFrameOrSoon), doc && fontsLent(doc)])
        .then(() => loadTextFonts(doc))
        // (scrolled, its text has been drawn meanwhile)
        .then(() => doc && !isHeld(doc) && drawInLoaded(doc))
        .finally(() => layOutText(doc))
        .then(() => doc && loadMissed(doc))
      await fontsSettled(doc?.fonts, nextFrameOrSoon, Promise.race([loading, gone]))
      if (this.takenAway) return this
      // (fonts that never came were given up)
      layOutText(doc)
      // the chapter is set in its type: what depends on where its text falls is done now
      this.contents?.onTypeSet?.()
      this.setFor = sizeOf(this.layout)
      // the chapter is wider now; size its frame before the page is placed in it
      this.expand()
      this.pane?.render()
      return this
    })
    const showing = Promise.race([set, gone.then(() => this)])
    this.showing = showing
    const shown = (): void => {
      if (this.showing === showing) this.showing = undefined
    }
    showing.then(shown, shown)
    return showing
  }
  const destroyView = proto.destroy
  proto.destroy = function (this: ViewProto) {
    const doc = this.document
    destroyView.call(this)
    returnFonts(doc)
    leaveBlank(doc)
    this.takeAway?.()
    this.showing = undefined
  }
  const views = (Views as unknown as { prototype: { destroy(view: ViewProto): void } }).prototype
  const destroy = views.destroy
  views.destroy = function (view) {
    const doc = view.document
    destroy.call(this, view)
    returnFonts(doc)
    leaveBlank(doc)
    view.takeAway?.()
  }
}

interface DisplayingManager {
  isPaginated: boolean
  add(...args: unknown[]): Promise<ViewProto>
  display(section: unknown, target?: string): Promise<unknown>
  visible(): ViewProto[]
  currentLocation(): unknown
}

/**
 * Showing a chapter that is taken away meanwhile ends there: epub.js went on to look for the
 * place asked for in it, and threw, or uncovered the chapter that had taken its place before
 * that one was set. Whoever asked sees that nothing is shown, and shows the place again
 * (createRendition, ensureDisplayed in epub-engine.ts). And a page not uncovered yet tells
 * no place: it isn't at the one asked for so far.
 */
function patchTakenAwayChapter(): void {
  const proto = (DefaultViewManager as unknown as { prototype: DisplayingManager }).prototype
  const display = proto.display
  proto.display = function (this: DisplayingManager, section, target) {
    const add = this.add
    let end!: () => void
    const takenAway = new Promise<void>((resolve) => (end = resolve))
    this.add = (...args) =>
      add.apply(this, args).then((view) => {
        if (!view.takenAway) return view
        end()
        return new Promise<never>(() => undefined)
      })
    try {
      return Promise.race([display.call(this, section, target), takenAway])
    } finally {
      // (display adds the chapter before it returns; the manager's own add is on its prototype)
      delete (this as Partial<DisplayingManager>).add
    }
  }
  const currentLocation = proto.currentLocation
  proto.currentLocation = function (this: DisplayingManager) {
    if (this.isPaginated && this.visible().some((view) => view.element.style.visibility === 'hidden')) return []
    return currentLocation.call(this)
  }
}

interface ScrolledView extends ScrolledChapter {
  displayed: boolean
  section: { index: number; next(): unknown }
  display(request: unknown): Promise<unknown>
  show(): void
  destroy(): void
  expand(): void
  hide(): void
  /** gives a chapter shown the height of what is in it now */
  fit?(): void
  /** it waits to be let go of */
  leaving?: boolean
  bounds(measure: boolean): { height: number }
  locationOf(target: unknown): { top: number }
  on(event: 'resized', listener: () => void): void
}

interface ScrollingManager {
  views: { last(): ScrolledView | undefined; indexOf(view: ScrolledView): number; all(): ScrolledView[] }
  settings: { axis?: string; direction?: string; offset?: number }
  container: HTMLElement
  request?: unknown
  /** what is done for the chapters, one thing a frame */
  q: { enqueue(task: () => unknown): unknown }
  trimTimeout?: ReturnType<typeof setTimeout>
  /** where the book was last taken to, until the reader scrolls on */
  goneTo?: GoneTo
  /** ...and from then on the line at the top of the view */
  line?: HeldLine
  scrollTop: number
  scrollLeft: number
  createView(section: unknown, forceRight?: boolean): ScrolledView
  counter(size: unknown): void
  onScroll(): void
  display(section: { index: number }, target?: unknown): Promise<unknown>
  /** called once the chapter asked for is laid out, before it is seen */
  handleNextPrePaginated(): Promise<unknown>
  append(section: unknown): ScrolledView
  check(...around: unknown[]): Promise<unknown>
  update(around?: number): Promise<unknown>
  trim(): Promise<unknown>
  bounds(): unknown
  isVisible(view: ScrolledView, before: number, after: number, container?: unknown): boolean
  erase(view: ScrolledView, above?: unknown): void
  fill(): Promise<unknown>
  scrollBy(x: number, y: number, silent: boolean): void
  emit(event: 'scrolled', to: { top: number; left: number }): void
}

/** A place gone to in the scrolling view: what in which chapter, and where the view was left. */
interface GoneTo {
  chapter: number
  /** (none: the chapter's top) */
  target?: unknown
  /** (none while it is on its way: there is nothing to scroll yet) */
  scrollTop?: number
}

/** Whether the scrolling view is where it was left at a place gone to. */
const atRest = ({ container }: ScrollingManager, { scrollTop }: GoneTo): boolean => scrollTop === undefined || isWhereLeft(container, scrollTop)

/**
 * A book whose pages turn right to left is scrolled down all the same. ContinuousViewManager took
 * how far down the page is for how far to the left, and so for above the book's top: each time it
 * looked it put the chapter before in, up to the first, and never the one after, and nobody could
 * scroll past the end of the chapter they had opened.
 */
function patchScrolledRightToLeft(): void {
  const proto = (ContinuousViewManager as unknown as { prototype: ScrollingManager }).prototype
  const { check } = proto
  proto.check = function (this: ScrollingManager, ...around) {
    const { settings } = this
    if (settings.axis !== 'vertical' || settings.direction !== 'rtl') return check.apply(this, around)
    // (which way the book turns is looked at before this returns)
    settings.direction = 'ltr'
    try {
      return check.apply(this, around)
    } finally {
      settings.direction = 'rtl'
    }
  }
}

/**
 * A scrolled book runs down, all of it. One chapter that its publisher's style sets in vertical
 * lines (a poem, a letter, in a book of horizontal ones) had epub.js turn the whole view sideways
 * when it came into memory: chapters after it came in at the side, the height of those above was
 * taken off the page's place at every scroll, and its own lines ran off the right edge. It is set
 * in horizontal lines there, as a whole book in vertical ones is when it is scrolled.
 */
function patchVerticalChapterScrolled(): void {
  const proto = (IframeView as unknown as { prototype: ViewProto }).prototype
  const { onLoad } = proto
  proto.onLoad = function (this: ViewProto, event, promise) {
    onLoad.call(this, event, promise)
    // (before epub.js, which waits for the promise, asks which way its lines run)
    if (this.settings.flow === 'scrolled' && this.layout.name !== 'pre-paginated' && this.document) setInHorizontalLines(this.document)
  }
}

/**
 * In a scrolled book the words the reader sees stay where they are, whatever changes height above
 * them. ContinuousViewManager scrolls on by the change only for a chapter it has put in above, and
 * leaves the rest to the browser's scroll anchoring. But that moves the page for both kinds, so a
 * chapter put in above moved it twice: a jump to the start of a chapter landed as far into it as
 * the chapter before is long. And it knows a chapter as one box: a picture that came in late, in
 * the chapter being read or scrolled back into, pushed the words down by its height. The anchoring
 * is now off (reader.css), and the line at the top of the view is held (held-line.ts): what has
 * moved it is scrolled by, before the page is drawn.
 *
 * A chapter read past lets go of its text and leaves its space; laid out again on the way
 * back, it keeps that space until it is set in its type.
 *
 * What the reader has just gone to stays where it is until they scroll, whatever changes its
 * height. A chapter shorter than the view can't be at its top until the next one has come in
 * below; the one put in above it reached into the view for that moment, and as its pictures
 * came it pushed the chapter gone to out of view, thousands of pixels at times. A place in a
 * chapter is where its words are by then: pictures above them come in late as well.
 */
function patchChaptersAbove(): void {
  const proto = (ContinuousViewManager as unknown as { prototype: ScrollingManager }).prototype
  const { createView, counter, erase, onScroll } = proto
  proto.counter = function (this: ScrollingManager, size) {
    if (this.settings.axis !== 'vertical') counter.call(this, size)
  }
  // (as epub.js: shown, then filled with the chapters around it)
  const show = (DefaultViewManager as unknown as { prototype: ScrollingManager }).prototype.display
  proto.display = async function (this: ScrollingManager, section, target) {
    const place: GoneTo = (this.goneTo = { chapter: section.index })
    try {
      await show.call(this, section, target)
    } finally {
      place.scrollTop = this.container.scrollTop
    }
    // (chapters can have come in around it meanwhile, asked for by the place before)
    keepPlace(this)
    return this.fill()
  }
  // A place near the end of its chapter can't be at the top of the view until the next chapter is in
  // below: that one is waited for too. The place was seen lower down first, and then moved up.
  proto.handleNextPrePaginated = async function (this: ScrollingManager) {
    const place = this.goneTo
    while (place && place === this.goneTo && offBy(this, place) >= 1) {
      const next = this.views.last()?.section.next()
      if (!next) return
      await this.append(next).display(this.request).catch(() => undefined)
      keepPlace(this)
    }
  }
  // What the reader has scrolled away from is left for good. (Only looked at when a chapter came
  // in, the view could be as far down again by then, among other chapters, and went back to it.)
  proto.onScroll = function (this: ScrollingManager) {
    if (this.goneTo && !atRest(this, this.goneTo)) this.goneTo = undefined
    if (!this.goneTo && this.settings.axis === 'vertical') {
      // (what changed above since the page was last drawn came before this scroll)
      const scrolled = !this.line || this.line.passed || !isWhereLeft(this.container, this.line.scrollTop)
      fit(this)
      hold(this)
      if (scrolled) note(this)
    }
    onScroll.call(this)
  }
  // (a chapter let go of above the view takes its height along)
  proto.erase = function (this: ScrollingManager, view, above) {
    const place = this.goneTo && atRest(this, this.goneTo) ? this.goneTo : undefined
    // (epub.js goes by the height it had when it was last laid out)
    const { height } = view.bounds(true)
    erase.call(this, view, above)
    if (place?.scrollTop !== undefined) place.scrollTop = this.container.scrollTop
    if (!this.line || !above) return
    this.line.at -= height
    this.line.scrollTop -= height
  }
  /** (until a chapter that has grown has its height, the next one lies over the end of it) */
  const fit = ({ views }: ScrollingManager): void => views.all().forEach((view) => view.fit?.())
  /** Scrolls by so much, as far as the view goes. */
  const scrollBy = (manager: ScrollingManager, by: number): void => {
    const { scrollTop, scrollHeight, clientHeight } = manager.container
    const to = Math.min(Math.max(by, -scrollTop), scrollHeight - clientHeight - scrollTop)
    // (a silent scroll that goes nowhere would have epub.js pass over the reader's next one)
    if (Math.abs(to) >= 1) manager.scrollBy(0, to, true)
  }
  const note = (manager: ScrollingManager): void => {
    manager.line = noteLine(manager.container, manager.views.all())
  }
  const hold = (manager: ScrollingManager): void => {
    if (!manager.line || !holdLine(manager.line, manager.container, (by) => scrollBy(manager, by))) note(manager)
  }
  /** How far down the view what was gone to is; 0 when its chapter is gone. */
  const offBy = ({ views, container }: ScrollingManager, place: GoneTo): number => {
    const chapter = views.all().find((view) => view.section.index === place.chapter)
    if (!chapter) return 0
    const into = place.target !== undefined && chapter.contents ? Math.max(chapter.locationOf(place.target).top, 0) : 0
    return chapter.element.getBoundingClientRect().top - container.getBoundingClientRect().top + into
  }
  /** Puts what was gone to back where it was. False once the reader has scrolled, or it is gone. */
  const backTo = (manager: ScrollingManager): boolean => {
    const { goneTo: place, container, views } = manager
    if (!place || !atRest(manager, place) || !views.all().some((view) => view.section.index === place.chapter)) return false
    scrollBy(manager, offBy(manager, place))
    if (place.scrollTop !== undefined) place.scrollTop = container.scrollTop
    return true
  }
  const keepPlace = (manager: ScrollingManager): void => {
    if (manager.settings.axis !== 'vertical') return
    if (backTo(manager)) note(manager)
    else hold(manager)
  }
  proto.createView = function (this: ScrollingManager, section, forceRight) {
    const view = createView.call(this, section, forceRight)
    const { element, display, show, destroy } = view
    let height = 0
    let watching: ResizeObserver | undefined
    const resized = (): void => {
      if (this.views.indexOf(view) < 0) return
      height = element.getBoundingClientRect().height
      keepPlace(this)
    }
    view.on('resized', resized)
    // (epub.js can ask a view that is on its way to show itself again: the first showing stands)
    let showing: Promise<unknown> | null = null
    view.display = (request) => {
      if (view.displayed) return display.call(view, request)
      if (showing) return showing
      element.style.minHeight = `${height}px`
      showing = display.call(view, request).finally(() => {
        showing = null
        element.style.minHeight = ''
        view.bounds(true)
        resized()
        // What changes in it later (a picture that comes in) is made good before the page is
        // painted. (epub.js would give the chapter its new height in the next frame.)
        const page = view.contents?.document.documentElement
        if (!page) return
        let tall = page.getBoundingClientRect().height
        view.fit = () => {
          const now = page.getBoundingClientRect().height
          if (!view.displayed || now === tall) return
          tall = now
          view.expand()
        }
        watching = new ResizeObserver(() => {
          fit(this)
          resized()
        })
        watching.observe(page)
      })
      return showing
    }
    // (watched on, a chapter let go of had the window draw sixty frames a second, and was kept in memory)
    view.destroy = () => {
      watching?.disconnect()
      view.fit = undefined
      destroy.call(view)
    }
    // Blank until now, where the reader had scrolled into it: what they see first is held from here
    // on, and where they are is told again (the first line in view was the next chapter's).
    view.show = () => {
      const blank = element.style.visibility === 'hidden'
      show.call(view)
      if (!blank || !this.line || this.settings.axis !== 'vertical') return
      note(this)
      if (!this.goneTo) this.emit('scrolled', { top: this.scrollTop, left: this.scrollLeft })
    }
    return view
  }
}

interface PlacingView {
  offset(): { top: number; left: number }
  locationOf(target: unknown): Spot
}

/** Where a place lies in its chapter, and (patchLastPlace) the chapter and what was asked for. */
type Spot = { left: number; top: number; view?: PlacingView; target?: unknown }

interface ScrollToManager {
  isPaginated: boolean
  settings: { axis?: string }
  container: HTMLElement
  goneTo?: GoneTo
  moveTo(offset: Spot, width?: number): void
  scrollTo(x: number, y: number, silent: boolean): void
}

interface PlacingManager {
  /** the place in a chapter last asked for (undefined: a whole chapter) */
  asked?: { target: unknown }
  views: { all(): { section: unknown; showing?: Promise<unknown> }[] }
  display(section: { href: string }, target?: unknown): Promise<unknown>
  moveTo(offset: Spot, width?: number): void
}

/**
 * Of two places gone to one soon after the other (results of a search clicked through), the
 * second is where the book rests. The first can take longer, its chapter still being set when
 * the second is found in it, and moved the page to where it was itself once it was done: of
 * pairs in the same file within 0.6 s, nearly half ended at the first. And a place in a chapter
 * that is still being set isn't where it will be: it is looked for when the chapter is done.
 */
function patchLastPlace(): void {
  const view = (IframeView as unknown as { prototype: PlacingView }).prototype
  const locationOf = view.locationOf
  view.locationOf = function (this: PlacingView, target) {
    return Object.defineProperties(locationOf.call(this, target), { view: { value: this }, target: { value: target } })
  }
  const base = (DefaultViewManager as unknown as { prototype: PlacingManager }).prototype
  const display = base.display
  base.display = async function (this: PlacingManager, section, target) {
    // (as epub.js: a chapter's own address, or its number, is no place in it)
    const asked = (this.asked = { target: target === section.href || typeof target === 'number' ? undefined : target })
    const setting = this.views.all().find((view) => view.section === section)?.showing
    if (setting) {
      await setting.catch(() => undefined)
      if (this.asked !== asked) return undefined
    }
    return display.call(this, section, target)
  }
  for (const proto of [base, (ContinuousViewManager as unknown as { prototype: PlacingManager }).prototype]) {
    const moveTo = proto.moveTo
    proto.moveTo = function (this: PlacingManager, offset, width) {
      if (offset.target === undefined || offset.target === this.asked?.target) moveTo.call(this, offset, width)
    }
  }
}

/**
 * The scrolling view went to a place in a chapter by scrolling on, from where the page was, as
 * far as the place lies into the chapter: the page was taken to be at the chapter's top, where
 * the showing had put it when it set out. Shown twice at once (the window changed size twice as
 * a book opened, and the place was shown again each time), a showing that ended after the other
 * had gone to the place moved the page on as far again: the book opened pages past it. The page
 * now goes to where the place lies.
 */
function patchScrollToPlace(): void {
  const manager = (ContinuousViewManager as unknown as { prototype: ScrollToManager }).prototype
  const moveTo = manager.moveTo
  manager.moveTo = function (this: ScrollToManager, offset, width) {
    if (this.isPaginated || this.settings.axis !== 'vertical' || !offset.view) return moveTo.call(this, offset, width)
    // (as epub.js: a place above the chapter's top is at its top)
    const into = Math.max(offset.top, 0)
    if (this.goneTo) this.goneTo.target = offset.target
    this.scrollTo(this.container.scrollLeft, offset.view.offset().top + into, true)
  }
}

/**
 * Contents.textWidth measures a chapter by the box round everything in it. A heading a
 * publisher keeps for screen readers and moves off the page (Standard Ebooks: position:
 * absolute; left: -999em) made the chapter as wide as that distance, so its last page was
 * followed by dozens of blank ones. A chapter's pages start at its left edge: what lies
 * before it is on no page. (A right-to-left book's pages run the other way, from the right
 * edge; it is measured as before.)
 */
export function pagedTextWidth(left: number, right: number, rtl: boolean): number {
  return rtl ? right - left : right - Math.max(0, left)
}

const SIDE_WIDTHS = ['paddingRight', 'paddingLeft', 'marginRight', 'marginLeft', 'borderRightWidth', 'borderLeftWidth'] as const

interface ContentsProto {
  document: Document
  content?: HTMLElement
  textWidth(): number
  textHeight(): number
}

function patchTextWidth(): void {
  const proto = (Contents as unknown as { prototype: ContentsProto }).prototype
  const { textHeight } = proto
  // (one page, of a chapter whose text waits for its type: to measure it would lay it out)
  proto.textHeight = function (this: ContentsProto) {
    return isHeld(this.document) ? Math.round(this.document.body.getBoundingClientRect().height) : textHeight.call(this)
  }
  proto.textWidth = function (this: ContentsProto) {
    if (isHeld(this.document)) return Math.round(this.document.body.getBoundingClientRect().width)
    const content = this.content || this.document.body
    const range = this.document.createRange()
    range.selectNodeContents(content)
    const rect = range.getBoundingClientRect()
    const style = this.document.defaultView?.getComputedStyle(content)
    // as epub.js: the text's box, and the padding, margins and borders at its sides
    const sides = style ? SIDE_WIDTHS.reduce((sum, prop) => sum + (parseFloat(style[prop]) || 0), 0) : 0
    return Math.round(pagedTextWidth(rect.left, rect.right, style?.direction === 'rtl') + sides)
  }
}

/**
 * A place past the end of its text (one saved in another edition of the book) points at nothing:
 * epub.js threw looking for where on the chapter it is, the chapter shown at it was never shown,
 * and the book stayed at "opening". It is at the chapter's start instead, as is a place whose path
 * leads nowhere, or a link to a name the chapter doesn't have or doesn't draw. Only where a place
 * is shown: a mark on such text is not drawn, as before.
 *
 * The chapter's start is where its first letter or picture is: epub.js gave the left edge of
 * the chapter for all three, which is its end in a book read from right to left.
 */
function patchPlaceNowhere(): void {
  type Position = { left: number; top: number }
  const proto = (Contents as unknown as { prototype: { document?: Document; locationOf(target: string, ignoreClass?: string): Position } })
    .prototype
  const locationOf = proto.locationOf
  const Cfi = EpubCFI as unknown as new (cfi?: string) => { isCfiString(s: unknown): boolean; toRange(doc: Document, ignoreClass?: string): Range | null }
  const cfi = new Cfi()
  const found = (doc: Document, target: string, ignoreClass?: string): boolean => {
    if (cfi.isCfiString(target)) return !!new Cfi(target).toRange(doc, ignoreClass)
    return target.indexOf('#') < 0
  }
  // An empty anchor can be left at the foot of the page before the heading it is for: where that
  // is, if it is on that page or the next. (A page number, or a heading for screen readers, can be
  // set anywhere. A scrolled chapter has no pages: there the anchor is where the heading's
  // own space begins.)
  const nextPageOf = (anchor: Element, own: DOMRect): Position | undefined => {
    const { columnWidth, columnGap, writingMode, direction } = anchor.ownerDocument.defaultView!.getComputedStyle(anchor.ownerDocument.body)
    const first = columnWidth !== 'auto' && firstDrawn(anchor)
    if (!first || anchor.contains(first.node)) return undefined
    const along = writingMode.startsWith('vertical') ? 'top' : 'left'
    const page = parseFloat(columnWidth) + (parseFloat(columnGap) || 0)
    const pageOf = (box: Position): number => Math.floor((box[along] + 1) / page)
    const on = (pageOf(first.box) - pageOf(own)) * (along === 'left' && direction === 'rtl' ? -1 : 1)
    return on === 0 || on === 1 ? first.box : undefined
  }
  proto.locationOf = function (target, ignoreClass) {
    const doc = this.document
    try {
      if (!doc || found(doc, target, ignoreClass)) return locationOf.call(this, target, ignoreClass)
      // epub.js knew an id only letter by letter: a link to #第二節, which an address has as
      // #%E7…, or to an <a name>, led to the chapter's start.
      const named = cfi.isCfiString(target) ? null : targetIn(doc, target)
      // (one that isn't drawn, as with display: none, has no place either)
      if (named?.getClientRects().length) {
        const own = named.getBoundingClientRect()
        const { left, top } = (own.width && own.height ? undefined : nextPageOf(named, own)) ?? own
        return { left, top }
      }
    } catch {
      // (past the end of its text)
    }
    const first = doc?.body && firstDrawn(doc.body)
    return { left: first ? first.box.left : 0, top: 0 }
  }
}

/**
 * Locations.generate reads a book a section at a time, and after each it waits 100 ms, then
 * for the next frame: 85 of the 93 seconds a web novel of 847 chapters (12 MB) took, and
 * nothing at all while the window is minimised. It now reads on for up to LOCATIONS_SLICE_MS
 * at a time and then lets the page have its turn (input, a frame). Each section is read,
 * parsed and let go as before, in the same order, so the locations are the same.
 */
export const LOCATIONS_SLICE_MS = 16

interface LocationsSection {
  linear: boolean
  cfiBase: string
  load(request: unknown): Promise<Element>
  unload(): void
}

interface LocationsProto {
  /** unset once the book is destroyed */
  spine?: { each(fn: (section: LocationsSection) => void): void }
  request?: unknown
  break: number
  total: number
  currentLocation: string
  _currentCfi: string
  _locations?: string[]
  parse(contents: Element, cfiBase: string): string[]
  generate(chars?: number): Promise<string[]>
}

function nextTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

function patchLocationsGenerate(): void {
  const proto = (Locations as unknown as { prototype: LocationsProto }).prototype
  proto.generate = async function (this: LocationsProto, chars) {
    if (chars) this.break = chars
    const sections: LocationsSection[] = []
    this.spine?.each((section) => {
      if (section.linear) sections.push(section)
    })
    let sliceStart = performance.now()
    for (const section of sections) {
      if (performance.now() - sliceStart >= LOCATIONS_SLICE_MS) {
        await nextTask()
        sliceStart = performance.now()
      }
      // the book was closed meanwhile
      if (!this.request || !this._locations) return []
      try {
        const contents = await section.load(this.request)
        if (!this._locations) return []
        this._locations = this._locations.concat(this.parse(contents, section.cfiBase))
        section.unload()
      } catch {
        // a section that doesn't load is passed over, as epub.js's queue passes it over
      }
    }
    if (!this._locations) return []
    this.total = this._locations.length - 1
    if (this._currentCfi) this.currentLocation = this._currentCfi
    return this._locations
  }
}

/**
 * The scrolling view lets go of each chapter once. ContinuousViewManager asked for it again each
 * time it looked at the chapters, those let go of long since as well, and does one thing a frame:
 * under a held key hundreds waited. Chapters came in late, the page moved on for seconds after the
 * key was let go of, and a place gone to then was told of after all of them.
 */
function patchChaptersLetGo(): void {
  const proto = (ContinuousViewManager as unknown as { prototype: ScrollingManager }).prototype
  proto.update = async function (this: ScrollingManager, around = this.settings.offset ?? 0) {
    const container = this.bounds()
    const coming: Promise<void>[] = []
    for (const view of this.views.all()) {
      if (this.isVisible(view, around, around, container)) {
        if (view.displayed) view.show()
        else coming.push(view.display(this.request).then(() => view.show(), () => view.hide()))
        continue
      }
      clearTimeout(this.trimTimeout)
      this.trimTimeout = setTimeout(() => this.q.enqueue(() => this.trim()), 250)
      if (!view.displayed || view.leaving) continue
      view.leaving = true
      this.q.enqueue(() => {
        view.leaving = false
        // (the reader can have scrolled back to it by then)
        if (!this.isVisible(view, around, around)) view.destroy()
      })
    }
    return coming.length ? Promise.all(coming).catch(() => undefined) : undefined
  }
}

interface ScrolledPages {
  isPaginated: boolean
  settings: { axis?: string }
  views: { length: number }
  container: HTMLElement
  q: { enqueue(task: () => unknown): unknown }
  check(): unknown
  /** a look at which chapters are to come in waits */
  looking?: boolean
  scrollBy(x: number, y: number, silent: boolean): void
  next(): unknown
  prev(): unknown
}

/**
 * A page key in a scrolled book goes on by what the page shows. ContinuousViewManager goes on by
 * the height the book was laid out for, which is more while something stands below the page
 * (LostNotice.tsx): the lines it had made room for were passed over unread. And the chapters to
 * come in are looked for once, however often the key was pressed meanwhile.
 */
function patchScrolledPage(): void {
  const proto = (ContinuousViewManager as unknown as { prototype: ScrolledPages }).prototype
  for (const [way, sign] of [['next', 1], ['prev', -1]] as const) {
    const original = proto[way]
    proto[way] = function (this: ScrolledPages) {
      if (this.isPaginated || this.settings.axis !== 'vertical' || !this.views.length) return original.call(this)
      this.scrollBy(0, sign * this.container.getBoundingClientRect().height, true)
      if (this.looking) return
      this.looking = true
      this.q.enqueue(() => {
        this.looking = false
        return this.check()
      })
    }
  }
}

let applied = false

export function applyEpubPatches(): void {
  if (applied) return
  applied = true
  patchLocationsGenerate()
  patchPlaceNowhere()
  patchTextWidth()
  patchNextSpread()
  patchVerticalMoveTo()
  patchSoftHyphenOffsets()
  patchTakenIds()
  patchMarkedWords()
  patchUnderline()
  patchPlaceAfterFonts()
  patchTakenAwayChapter()
  patchScrollToPlace()
  // (after those that change how the page is moved, before the scrolling view's own showing)
  patchLastPlace()
  patchChaptersAbove()
  patchChaptersLetGo()
  patchScrolledRightToLeft()
  patchVerticalChapterScrolled()
  patchScrolledPage()
  ;(Mapping as unknown as { prototype: { splitTextNodeIntoRanges: typeof splitTextNodeIntoRanges } }).prototype.splitTextNodeIntoRanges =
    splitTextNodeIntoRanges
}
