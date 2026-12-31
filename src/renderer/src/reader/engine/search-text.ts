// What a search looks through: the text a chapter shows. epub.js looked through the whole
// file, its <title>, its styles and its scripts too, and offered places no page has; and in one
// text node at a time, so that words with a tag among them (<i>, a gloss, a drop cap) weren't found.

import { excerptOf, placesOf } from '../../lib/search-match'
import { markNoteLinks, NOTE_MARK_ATTR } from './notes'
import { pictureInitial } from './picture-initials'

/** A chapter to look through, in a document of its own. */
export interface SearchedChapter {
  document: Document
  /** its address in the book */
  url: string
  cfiFromRange(range: Range): string
}

export interface Found {
  cfi: string
  /** the words around it, and where in that it is */
  excerpt: string
  matchIndex: number
  matchLength: number
}

/** The elements whose text is read on its own: words don't run from one into the next. */
const BLOCK =
  'p, div, li, dd, dt, td, th, blockquote, figure, figcaption, caption, summary, details, pre, address, center, section, article, header, footer, aside, nav, main, h1, h2, h3, h4, h5, h6, body, html'
/** Text that is no page's. (What stands in <noscript> is: no script of a book is run.) */
const NEVER_SHOWN = 'script, style, template'

/** The text of a paragraph, and the nodes it is in. */
interface Run {
  text: string
  nodes: Text[]
  /** where the text of each node starts */
  starts: number[]
  /** which text of the chapter each node is, in its order */
  order: number[]
}

const empty = (): Run => ({ text: '', nodes: [], starts: [], order: [] })

/** Puts one more text of the chapter in a run. */
function add(run: Run, node: Text, order: number): Run {
  run.starts.push(run.text.length)
  run.nodes.push(node)
  run.order.push(order)
  run.text += node.data
  return run
}

/**
 * The text of a chapter, a paragraph at a time. The glosses of ruby are left out of the words
 * they stand beside, and are each a text of their own. A paragraph with marks of notes in it
 * (markNoteLinks) comes with them and without: nobody types the 12 in 其實[12]並不, but a number
 * that is a link may be of the text.
 */
function* runsOf(root: Node): Generator<Run> {
  const walker = (root.ownerDocument ?? (root as Document)).createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  const glosses: Run[] = []
  let count = 0
  let block: Element | null | undefined
  let run = empty()
  let unmarked = empty()
  const ended = function* (): Generator<Run> {
    if (run.nodes.length) yield run
    if (unmarked.nodes.length && unmarked.nodes.length < run.nodes.length) yield unmarked
    run = empty()
    unmarked = empty()
  }
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeType === 1) {
      const name = (node as Element).localName
      // (a line of a poem ends, but the words go on)
      if (name === 'br') for (const r of [run, unmarked]) r.text += '\n'
      // (a rule stands between two paragraphs, though neither is marked as one)
      if (name === 'hr') block = undefined
      if (name === 'img') {
        // (the first letter of a chapter, drawn as a picture: in the text, but in no node of it)
        const own = (node as Element).closest(BLOCK)
        const letter = pictureInitial(node as Element, (text) => text.parentElement?.closest(BLOCK) === own, () => (own === block ? run.text : ''))
        if (letter) {
          if (own !== block) yield* ended()
          block = own
          for (const r of [run, unmarked]) r.text += letter
        }
      }
      continue
    }
    const el = node.parentElement
    if (el?.closest(NEVER_SHOWN)) continue
    if (el?.closest('rt, rp')) {
      glosses.push(add(empty(), node as Text, count++))
      continue
    }
    const own = el?.closest(BLOCK)
    if (own !== block) yield* ended()
    block = own
    add(run, node as Text, count)
    if (!el?.closest(`[${NOTE_MARK_ATTR}]`)) add(unmarked, node as Text, count)
    count++
  }
  yield* ended()
  yield* glosses
}

/** Marks the elements that hold what was found, in the copy they are asked about in. */
const MARK = 'data-folio-found'

/**
 * Finds text in the chapters of a book, and leaves out what they don't show. Only the browser
 * knows that (the book's styles, their weights, the media they are for), so a chapter in which
 * something was found is copied into a hidden frame with its styles, and asked there. What
 * can't be told is taken as shown: a place too many is a nuisance, one left out is a lie.
 */
export class ShownText {
  private readonly sheets = new Map<string, Promise<string>>()
  private frame: Promise<HTMLIFrameElement> | null = null

  /**
   * @param read reads a file of the book by its address
   * @param room how wide the book's pages are
   */
  constructor(
    private readonly read: (url: string) => Promise<string>,
    private readonly room: number
  ) {}

  /**
   * Each place a chapter shows words at, as a reader types them (search-match.ts).
   * @param oneForm given to find Chinese in either set of characters
   * @param asShown the characters the page shows for the book's, as many as those
   */
  async find(chapter: SearchedChapter, query: string, oneForm?: (text: string) => string, asShown?: (text: string) => string): Promise<Found[]> {
    const doc = chapter.document
    markNoteLinks(doc)
    const holding: { run: Run; start: number; end: number; first: number; last: number }[] = []
    for (const run of runsOf(doc.body ?? doc.documentElement)) {
      const places = new Map(placesOf(run.text, query, oneForm))
      if (asShown) for (const [start, end] of placesOf(asShown(run.text), query, oneForm)) places.set(start, end)
      for (const [start, end] of [...places].sort(([a], [b]) => a - b)) {
        // the nodes its first and its last letter are in, but for a letter that is a picture
        let last = run.nodes.length - 1
        while (last > 0 && run.starts[last] >= end) last--
        let first = last
        while (first > 0 && run.starts[first] > start) first--
        const after = (i: number): number => run.starts[i] + run.nodes[i].length
        if (first < last && start >= after(first)) first++
        if (end > run.starts[first] && start < after(last)) holding.push({ run, start, end, first, last })
      }
    }
    if (!holding.length) return []
    const within = ({ run, first, last }: (typeof holding)[number]): Element[] => run.nodes.slice(first, last + 1).map((node) => node.parentElement!)
    const shown = await this.shown(chapter, [...new Set(holding.flatMap(within))])
    // (as they stand in the text: a paragraph without its notes' marks comes after it with them)
    const inText = ({ run, start, first }: (typeof holding)[number]): [number, number] => [run.order[first], start - run.starts[first]]
    holding.sort((a, b) => {
      const [x, y] = [inText(a), inText(b)]
      return x[0] - y[0] || x[1] - y[1]
    })
    const found = new Map<string, Found>()
    for (const place of holding) {
      if (!within(place).every((el) => shown.has(el))) continue
      const { run, start, end, first, last } = place
      const range = doc.createRange()
      range.setStart(run.nodes[first], Math.max(0, start - run.starts[first]))
      range.setEnd(run.nodes[last], Math.min(run.nodes[last].length, end - run.starts[last]))
      const cfi = chapter.cfiFromRange(range)
      // (one paragraph, with its notes' marks and without: quoted without)
      found.set(cfi, { cfi, ...excerptOf(run.text, start, end) })
    }
    return [...found.values()]
  }

  /** Those of a chapter's elements that its pages show. */
  private async shown(chapter: SearchedChapter, elements: Element[]): Promise<Set<Element>> {
    try {
      const page = (await (this.frame ??= this.openFrame())).contentDocument!
      elements.forEach((el, i) => el.setAttribute(MARK, String(i)))
      const copy = page.importNode(chapter.document.documentElement, true)
      for (const el of elements) el.removeAttribute(MARK)
      await this.dress(copy, chapter.url)
      page.replaceChild(copy, page.documentElement)
      const marked = [...copy.querySelectorAll(`[${MARK}]`)]
      return new Set(marked.filter(isShown).map((el) => elements[Number(el.getAttribute(MARK))]))
    } catch (err) {
      console.warn('could not tell what a chapter shows', chapter.url, err)
      return new Set(elements)
    }
  }

  /** Gives a copy of a chapter its style sheets, as the frame can't load them, and takes away what it would load. */
  private async dress(copy: Element, url: string): Promise<void> {
    const base = new URL(url, 'http://book/')
    for (const link of copy.querySelectorAll('link')) {
      const rel = link.getAttribute('rel') ?? ''
      const href = link.getAttribute('href')
      // (an alternate sheet is one a reader could choose, and nobody has)
      if (!href || !/\bstylesheet\b/i.test(rel) || /\balternate\b/i.test(rel)) {
        link.remove()
        continue
      }
      const style = copy.ownerDocument.createElement('style')
      style.textContent = await this.sheet(new URL(href, base).pathname)
      const media = link.getAttribute('media')
      if (media) style.setAttribute('media', media)
      link.replaceWith(style)
    }
    for (const style of copy.querySelectorAll('style')) style.textContent = withoutFiles(style.textContent ?? '')
    for (const el of copy.querySelectorAll('meta, base')) el.remove()
    for (const el of copy.querySelectorAll('[src], [srcset], [srcdoc], [poster], object[data]')) for (const name of ['src', 'srcset', 'srcdoc', 'poster', 'data']) el.removeAttribute(name)
    // (a closed one opens with a click)
    for (const details of copy.querySelectorAll('details')) details.setAttribute('open', 'open')
  }

  private sheet(url: string): Promise<string> {
    let text = this.sheets.get(url)
    // (one the book names and doesn't hold has no styles)
    if (!text) this.sheets.set(url, (text = this.read(url).catch(() => '')))
    return text
  }

  private openFrame(): Promise<HTMLIFrameElement> {
    return new Promise((resolve) => {
      const frame = document.createElement('iframe')
      // no script runs in it, and nothing is loaded
      frame.setAttribute('sandbox', 'allow-same-origin')
      frame.srcdoc = `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`
      frame.tabIndex = -1
      frame.setAttribute('aria-hidden', 'true')
      // (a chapter's frame is as wide as all its pages side by side)
      frame.style.cssText = `position: fixed; left: -100000px; top: 0; width: ${this.room * 10}px; height: 800px; border: 0; visibility: hidden; pointer-events: none`
      frame.onload = () => resolve(frame)
      document.body.append(frame)
    })
  }

  /** Done: the frame is taken away. */
  close(): void {
    void this.frame?.then((frame) => frame.remove())
    this.frame = null
  }
}

/** A style sheet without the pictures and fonts it names, which the frame would only refuse to load. */
const withoutFiles = (css: string): string => css.replace(/url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)/gi, 'none')

function isShown(el: Element): boolean {
  const style = (of: Element): CSSStyleDeclaration => of.ownerDocument.defaultView!.getComputedStyle(of)
  // (an element with display: contents is drawn as what is in it, and has no box of its own)
  let box: Element | null = el
  while (box && style(box).display === 'contents') box = box.parentElement
  return !box || (box.checkVisibility() && style(el).visibility === 'visible')
}
