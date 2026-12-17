// What a search looks through: the text a chapter shows. epub.js looked through the whole
// file, its <title>, its styles and its scripts too, and offered places no page has.

/** A chapter to look through, in a document of its own. */
export interface SearchedChapter {
  document: Document
  /** its address in the book */
  url: string
  cfiFromRange(range: Range): string
}

export interface Found {
  cfi: string
  /** the words around it */
  excerpt: string
}

/** How much of a long paragraph is quoted around what was found in it. */
const EXCERPT = 150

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

  /** Each place a chapter shows a text at, in any case. */
  async find(chapter: SearchedChapter, query: string): Promise<Found[]> {
    const doc = chapter.document
    const wanted = query.toLowerCase()
    const holding: Text[] = []
    const texts = doc.createTreeWalker(doc.body ?? doc.documentElement, NodeFilter.SHOW_TEXT)
    for (let node = texts.nextNode(); node; node = texts.nextNode()) if (node.nodeValue!.toLowerCase().includes(wanted)) holding.push(node as Text)
    if (!holding.length) return []
    const shown = await this.shown(chapter, [...new Set(holding.map((node) => node.parentElement!))])
    return holding.filter((node) => shown.has(node.parentElement!)).flatMap((node) => {
      const text = node.data
      const lower = text.toLowerCase()
      const found: Found[] = []
      for (let at = lower.indexOf(wanted); at >= 0; at = lower.indexOf(wanted, at + 1)) {
        const range = doc.createRange()
        range.setStart(node, at)
        range.setEnd(node, at + query.length)
        const excerpt = text.length < EXCERPT ? text : `...${text.substring(at - EXCERPT / 2, at + EXCERPT / 2)}...`
        found.push({ cfi: chapter.cfiFromRange(range), excerpt })
      }
      return found
    })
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
