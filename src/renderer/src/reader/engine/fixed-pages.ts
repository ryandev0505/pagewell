/**
 * Books of fixed pages (rendition:layout pre-paginated: comics, picture books).
 *
 * epub.js draws such a page scaled to the window, but leaves it at the left of its place,
 * pairs pages by rules made for books that turn left to right, and cannot turn the pages
 * of one that turns right to left (a manga) at all: next() moved the view by a page's
 * width inside the spread instead of going on. This manager shows one spread at a time:
 * the pages the book puts side by side, each scaled to its half and meeting the other at
 * the fold, or one page in the middle of the window.
 */
import Contents from 'epubjs/src/contents'
import DefaultViewManager from 'epubjs/src/managers/default'
import { PICTURES } from './chapter-starts'

export type PageSide = 'left' | 'right' | 'center'

/** The pages shown together, by their index in the list of pages. */
export interface PageSpread {
  left?: number
  right?: number
  /** a page shown alone in the middle (every page, when pages are shown one at a time) */
  center?: number
}

/**
 * The spreads of a book. `sides`: where each page says it belongs (page-spread-left,
 * page-spread-right, rendition:page-spread-center), in reading order. A page that doesn't
 * say takes the next place: the book's first page stands alone as a cover does, on the
 * side its second page will face. `rightToLeft`: the book turns right to left, so a spread
 * is read from its right page. `double` false: one page at a time.
 */
export function pageSpreads(sides: (PageSide | undefined)[], rightToLeft: boolean, double: boolean): PageSpread[] {
  if (!double) return sides.map((_, index) => ({ center: index }))
  const first = rightToLeft ? 'right' : 'left'
  const second = rightToLeft ? 'left' : 'right'
  const spreads: PageSpread[] = []
  // the spread whose first page is in, waiting for the page that faces it
  let open: PageSpread | null = null
  sides.forEach((said, index) => {
    const side = said ?? (index === 0 || open ? second : first)
    if (side === 'center') {
      open = null
      spreads.push({ center: index })
    } else if (side === first) {
      open = { [first]: index }
      spreads.push(open)
    } else if (open) {
      open[second] = index
      open = null
    } else {
      spreads.push({ [second]: index })
    }
  })
  return spreads
}

/** The spread a page is on. */
export function spreadOf(spreads: PageSpread[], page: number): number {
  return spreads.findIndex((s) => s.left === page || s.right === page || s.center === page)
}

/* eslint-disable @typescript-eslint/no-explicit-any */

interface PageSection {
  index: number
  linear: boolean
  properties: string[]
  next(): PageSection | undefined
  prev(): PageSection | undefined
}

function sideOf(section: PageSection): PageSide | undefined {
  const properties = section.properties ?? []
  if (properties.includes('page-spread-left')) return 'left'
  if (properties.includes('page-spread-right')) return 'right'
  if (properties.includes('rendition:page-spread-center') || properties.includes('page-spread-center')) return 'center'
  return undefined
}

interface FittedContents {
  document: Document
  fit(width: number, height: number, section?: unknown): void
}

/**
 * epub.js scales a fixed page to its room (Contents.fit), and each time it does, after the page
 * is in its place too, takes the ground its book gives it away and stretches a picture there
 * over the whole page (which is scaled with it already). The page keeps both as they are.
 */
const contentsProto = (Contents as unknown as { prototype: FittedContents }).prototype
const fitPage = contentsProto.fit
contentsProto.fit = function (this: FittedContents, width, height, section) {
  const { style } = this.document.body
  const ground = ['background-color', 'background-size'].map((name) => [name, style.getPropertyValue(name), style.getPropertyPriority(name)])
  fitPage.call(this, width, height, section)
  for (const [name, value, priority] of ground) {
    style.removeProperty(name)
    if (value) style.setProperty(name, value, priority)
  }
}

const scrollerOf = (view: any): Element | undefined => view.contents?.document?.scrollingElement ?? undefined

/** How much of its room's height a picture may be cut by and still be shown whole, as near as matters. */
const CUT_OF_A_PICTURE = 0.05

/**
 * Whether a page laid out in its room is longer than that by something to see. A picture made to
 * fit the window has a few pixels more under it, the room its line leaves for letters that go
 * below the line: nothing to turn to.
 */
function isLonger(page: Element): boolean {
  const { clientHeight, scrollHeight, scrollTop, ownerDocument: doc } = page
  if (scrollHeight - clientHeight <= 1) return false
  if (scrollHeight - clientHeight > clientHeight * 0.1) return true
  const foot = clientHeight - scrollTop
  const range = doc.createRange()
  const nodes = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!/\S/.test(node.nodeValue ?? '')) continue
      range.selectNodeContents(node)
      if (range.getBoundingClientRect().bottom > foot + 2) return true
    } else if (PICTURES.has((node as Element).localName) && (node as Element).getBoundingClientRect().bottom > foot + clientHeight * CUT_OF_A_PICTURE) return true
  }
  return false
}

/**
 * Scrolls a page longer than its room; false when it didn't move. (The book's style sheet can keep
 * it from scrolling at all: it is as long as its room then, or no turn would ever get past it.)
 */
function scrollPage(view: any, top: number): boolean {
  const page = scrollerOf(view)!
  const from = page.scrollTop
  // (at once, also where the book asks for smooth scrolling)
  page.scrollTo({ top, behavior: 'instant' })
  // (its marks are drawn over it, in the window)
  view.pane?.render()
  if (page.scrollTop !== from) return true
  view.unsized = false
  return false
}

const Base = DefaultViewManager as unknown as new (options: unknown) => any

export class FixedPageManager extends Base {
  /** the book's pages in reading order, and their spreads for one page or two across */
  private pages: PageSection[] | null = null
  private spreadsFor: { double: boolean; spreads: PageSpread[] } | null = null

  private bookPages(from: PageSection): PageSection[] {
    if (this.pages) return this.pages
    let first = from
    for (let before = first.prev(); before; before = before.prev()) first = before
    const pages: PageSection[] = []
    for (let page: PageSection | undefined = first; page; page = page.next()) pages.push(page)
    // a page outside the reading order (linear="no") that a link leads to
    if (!pages.includes(from)) pages.push(from)
    this.pages = pages
    return pages
  }

  private bookSpreads(from: PageSection): PageSpread[] {
    const double = this.layout.divisor > 1
    if (this.spreadsFor?.double !== double) {
      const rightToLeft = this.settings.direction === 'rtl'
      this.spreadsFor = { double, spreads: pageSpreads(this.bookPages(from).map(sideOf), rightToLeft, double) }
    }
    return this.spreadsFor.spreads
  }

  /** Shows the spread a page is on, and of a page longer than its room the part that `target` is in. */
  async display(section: PageSection, target?: string): Promise<void> {
    const pages = this.bookPages(section)
    const spreads = this.bookSpreads(section)
    const at = spreadOf(spreads, pages.indexOf(section))
    await this.show(spreads[at] ?? { center: pages.indexOf(section) }, pages)
    const view = this.views.find(section)
    const page = view?.unsized && target ? scrollerOf(view) : undefined
    if (!page) return
    const { top } = view.contents.locationOf(target)
    if (top > page.clientHeight * 0.88) scrollPage(view, top - page.clientHeight / 3)
  }

  /** Shows a spread: its pages in place, each scaled to its room. */
  private async show(spread: PageSpread, pages: PageSection[]): Promise<void> {
    this.clear()
    const rightToLeft = this.settings.direction === 'rtl'
    // the container lays views out from its start: the left, or the right in a right-to-left book
    const start = rightToLeft ? spread.right : spread.left
    const end = rightToLeft ? spread.left : spread.right
    const views: any[] = []
    const add = async (page: number | undefined, how: 'add' | 'append'): Promise<void> => {
      if (page !== undefined) views.push(await this[how](pages[page], false))
    }
    await add(spread.center ?? start, 'add')
    // (taken away meanwhile, by a new size of the window or a page turned: there is no spread to go on with)
    if (views.some((view) => view.takenAway)) return
    await add(spread.center === undefined ? end : undefined, start === undefined ? 'add' : 'append')
    if (views.some((view) => view.takenAway)) return
    const double = this.layout.divisor > 1
    const room = this.layout.columnWidth as number
    for (const view of views) {
      const page = pages.indexOf(view.section)
      const alone = views.length === 1 && double
      // a page alone on a spread keeps to its side, the other half empty; a centred one sits across the fold
      const skip = !alone ? 0 : spread.center === page ? room / 2 : page === end ? room : 0
      view.element.style.marginLeft = ''
      view.element.style.marginRight = ''
      if (skip) view.element.style[rightToLeft ? 'marginRight' : 'marginLeft'] = `${skip}px`
      this.place(view, double && spread.center !== page ? (page === spread.left ? 'left' : 'right') : 'center')
    }
    this.views.show()
  }

  /**
   * Puts a page in its room: in the middle of its height, and at the fold of a spread
   * (a left page at its right edge, a right page at its left) or in the middle when alone.
   * (epub.js scales the page from its top left corner.)
   */
  private place(view: any, side: PageSide): void {
    const contents = view.contents
    if (!contents?.document) return
    const body = contents.document.body as HTMLElement | null
    const viewport = contents.viewport()
    const width = parseInt(viewport.width)
    const height = parseInt(viewport.height)
    const roomWidth = this.layout.columnWidth as number
    const roomHeight = this.layout.height as number
    // A page that doesn't say its size (no viewport, or width=device-width) is laid out in the
    // whole of its room, and so is one with no <body>: so is the white under it.
    view.unsized = !body || !(width > 0 && height > 0)
    if (view.unsized) {
      this.layGround(view, { left: 0, top: 0, right: roomWidth, bottom: roomHeight })
      return
    }
    const scale = Math.min(roomWidth / width, roomHeight / height)
    const free = roomWidth - width * scale
    const left = side === 'left' ? free : side === 'right' ? 0 : free / 2
    const top = Math.max(0, (roomHeight - height * scale) / 2)
    body!.style.marginLeft = `${left}px`
    body!.style.marginTop = `${top}px`
    this.layGround(view, { left, top, right: left + width * scale, bottom: top + height * scale })
  }

  /**
   * The white of the paper a page was drawn for, under its frame and no larger than the page:
   * whatever the book gives its page lies over it, and a page given nothing, or a clear
   * ground, or a picture that doesn't cover it, has its black text on white on a dark paper
   * too. A colour given to <html> is the page's as well: it filled the whole of the room.
   */
  private layGround(view: any, page: { left: number; top: number; right: number; bottom: number }): void {
    const root = view.contents.document.documentElement as HTMLElement
    const style = root.ownerDocument.defaultView!.getComputedStyle(root)
    const own = style.backgroundColor
    root.style.setProperty('background-color', 'transparent', 'important')
    // (a root without a ground of its own takes <body>'s, over the whole of the room: <body>'s
    // stays on the page, as with a book that gives both theirs, html, body { background: #fff })
    if (style.backgroundImage === 'none') root.style.setProperty('background-image', 'linear-gradient(transparent, transparent)', 'important')
    // (whole pixels inside the page: a hair more would show beside it)
    const [left, top] = [Math.ceil(page.left), Math.ceil(page.top)]
    const box = `${left}px ${top}px / ${Math.floor(page.right) - left}px ${Math.floor(page.bottom) - top}px no-repeat`
    view.iframe.style.background = [own, '#fff'].map((colour) => `linear-gradient(${colour}, ${colour}) ${box}`).join(', ')
  }

  /**
   * The pages shown whose text goes on that way past the edge of their room, in the order they are
   * read in: a page that gives no size, as an afterword in a comic may not, is laid out in its
   * room, and can be longer.
   */
  private longPages(by: 1 | -1): any[] {
    const views: any[] = this.views.all().filter((view: any) => {
      const page = view.unsized && scrollerOf(view)
      return page && isLonger(page) && (by > 0 ? page.scrollHeight - page.clientHeight - page.scrollTop > 1 : page.scrollTop > 0)
    })
    return by < 0 ? views.reverse() : views
  }

  /** Whether a page shown has more of its text that way: it is turned through before the next page. */
  goesOn(by: 1 | -1): boolean {
    return this.longPages(by).length > 0
  }

  private async turn(by: 1 | -1): Promise<void> {
    const shown = this.views.first()?.section as PageSection | undefined
    if (!shown) return
    // (its last lines are shown again: one of them may have been cut by the edge)
    if (this.longPages(by).some((view) => scrollPage(view, scrollerOf(view)!.scrollTop + by * scrollerOf(view)!.clientHeight * 0.88))) return
    const pages = this.bookPages(shown)
    const spreads = this.bookSpreads(shown)
    const next = spreads[spreadOf(spreads, pages.indexOf(shown)) + by]
    if (!next) return
    await this.show(next, pages)
    // back to a long page: to its end
    if (by < 0) for (const view of this.longPages(1)) scrollPage(view, scrollerOf(view)!.scrollHeight)
  }

  next(): Promise<void> {
    return this.turn(1)
  }

  prev(): Promise<void> {
    return this.turn(-1)
  }
}
