/**
 * Books of fixed pages (rendition:layout pre-paginated: comics, picture books).
 *
 * epub.js draws such a page scaled to the window, but leaves it at the left of its place,
 * pairs pages by rules made for books that turn left to right, and cannot turn the pages
 * of one that turns right to left (a manga) at all: next() moved the view by a page's
 * width inside the spread instead of going on. This manager shows one spread at a time:
 * the pages the book puts side by side, each scaled to its half and meeting the other at
 * the fold, or one page in the middle of the window. Drawn larger than that (zoomTo), they are
 * scrolled about in the window, and turned through before the next pages.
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

/** What of the width of enlarged pages can be out of the window without being turned to: a page's margin, no more. */
const CUT_OF_THE_WIDTH = 0.03

const Base = DefaultViewManager as unknown as new (options: unknown) => any

export class FixedPageManager extends Base {
  /** the book's pages in reading order, and their spreads for one page or two across */
  private pages: PageSection[] | null = null
  private spreadsFor: { double: boolean; spreads: PageSpread[] } | null = null
  /** the spread shown */
  private spread: PageSpread = {}
  /** the pages have larger rooms than the window gives them */
  private enlarged = false

  /** How much larger the pages are drawn than the window holds whole. */
  get zoom(): number {
    return this.settings.zoom ?? 1
  }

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

  /** Shows the spread a page is on, and of pages longer than their room, or larger than the window, the part that `target` is in. */
  async display(section: PageSection, target?: string): Promise<void> {
    const pages = this.bookPages(section)
    const spreads = this.bookSpreads(section)
    const at = spreadOf(spreads, pages.indexOf(section))
    await this.show(spreads[at] ?? { center: pages.indexOf(section) }, pages)
    const view = this.views.find(section)
    if (view?.contents?.document && target) this.bringIntoView(view, () => view.contents.locationOf(target))
  }

  /** Brings a place on a page shown into view, if it isn't; false when that page isn't shown. */
  showRange(range: Range): boolean {
    const view = this.views.all().find((view: any) => view.contents?.document === range.startContainer.ownerDocument)
    if (view) this.bringIntoView(view, () => range.getBoundingClientRect())
    return !!view
  }

  /** `at`: where the place is in the page's own frame. */
  private bringIntoView(view: any, at: () => { left: number; top: number }): void {
    const page = view.unsized ? scrollerOf(view) : undefined
    if (page) {
      const { top } = at()
      if (top < 0 || top > page.clientHeight * 0.88) scrollPage(view, page.scrollTop + top - page.clientHeight / 3)
    }
    if (!this.enlarged) return
    const [{ left, top }, frame] = [at(), view.iframe.getBoundingClientRect()]
    const window = (this.container as HTMLElement).getBoundingClientRect()
    const { clientWidth, clientHeight } = this.container as HTMLElement
    // (what follows the place is to be seen with it)
    const by = (from: number, size: number): number => (from < 0 || from > size * 0.75 ? from - size / 3 : 0)
    this.container.scrollBy({ left: by(frame.left + left - window.left, clientWidth), top: by(frame.top + top - window.top, clientHeight), behavior: 'instant' })
  }

  /** Shows a spread: its pages in place, each scaled to its room. */
  private async show(spread: PageSpread, pages: PageSection[]): Promise<void> {
    this.clear()
    if (this.enlarged) this.roomsOfTheWindow()
    this.spread = spread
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
    this.layOut()
    this.views.show()
  }

  /** Gives the pages shown their rooms, and puts them in place there. */
  private layOut(): void {
    const { spread } = this
    const views: any[] = this.views.all()
    const rightToLeft = this.settings.direction === 'rtl'
    const end = rightToLeft ? spread.left : spread.right
    const double = this.layout.divisor > 1
    const alone = views.length === 1 && double
    const room = this.layout.columnWidth as number
    this.enlarged = this.enlarge(views, alone)
    this.container.classList.toggle('larger', this.enlarged)
    this.container.style.overflow = this.enlarged ? 'auto' : 'hidden'
    for (const view of views) {
      const page = this.pages!.indexOf(view.section)
      // a page alone on a spread keeps to its side, the other half empty; a centred one sits across
      // the fold (and an enlarged one has the window to itself)
      const skip = !alone || this.enlarged ? 0 : spread.center === page ? room / 2 : page === end ? room : 0
      view.element.style.marginLeft = ''
      view.element.style.marginRight = ''
      if (skip) view.element.style[rightToLeft ? 'marginRight' : 'marginLeft'] = `${skip}px`
      const centred = !double || spread.center === page || (alone && this.enlarged)
      this.place(view, centred ? 'center' : page === spread.left ? 'left' : 'right')
      // (a finger moves an enlarged page; one that fits is turned: epub-engine.ts readerCss)
      const root = view.contents?.document?.documentElement as HTMLElement | undefined
      if (this.enlarged) root?.style.setProperty('touch-action', 'auto', 'important')
      else root?.style.removeProperty('touch-action')
      // (its marks were drawn before it was put there)
      view.pane?.render()
    }
  }

  /** The size a page says it is, if it does. */
  private sizeOf(view: any): { width: number; height: number } | undefined {
    const viewport = view.contents?.document?.body ? view.contents.viewport() : undefined
    const [width, height] = [parseInt(viewport?.width), parseInt(viewport?.height)]
    return width > 0 && height > 0 ? { width, height } : undefined
  }

  /** The rooms are what the window gives again: it whole, or a half for each of two pages. */
  private roomsOfTheWindow(): void {
    this.enlarged = false
    // (measured without the bars that enlarged pages are moved by)
    this.container.style.overflow = 'hidden'
    this.updateLayout()
  }

  /** epub.js does this each time it tells the place, too: the pages shown keep their rooms. */
  updateLayout(): void {
    if (this.enlarged && this.views.length) return
    this.enlarged = false
    super.updateLayout()
  }

  resize(width?: number, height?: number, place?: string): void {
    const { overflow } = this.container.style
    this.container.style.overflow = 'hidden'
    super.resize(width, height, place)
    this.container.style.overflow = overflow
  }

  /** Makes the rooms as large as the pages are to be drawn, and no smaller than fill the window; false when they stay as they are. */
  private enlarge(views: any[], alone: boolean): boolean {
    const { layout } = this
    const sizes = views.map((view) => this.sizeOf(view)).filter((size) => !!size)
    if (this.zoom <= 1 || !sizes.length) return false
    let [width, height] = [0, 0]
    for (const page of sizes) {
      const scale = this.zoom * Math.min(layout.columnWidth / page.width, layout.height / page.height)
      width = Math.max(width, Math.ceil(page.width * scale))
      height = Math.max(height, Math.ceil(page.height * scale))
    }
    // (the bar that moves them down takes some of the window's width, and the one across of its height)
    const window = { width: alone ? 2 * layout.columnWidth : layout.columnWidth * views.length, height: layout.height }
    const bars = this.barSize()
    let across = width * views.length > window.width
    const down = height > window.height - (across ? bars.height : 0)
    across = width * views.length > window.width - (down ? bars.width : 0)
    width = Math.max(width, Math.floor((window.width - (down ? bars.width : 0)) / views.length))
    height = Math.max(height, window.height - (across ? bars.height : 0))
    const room = { width, height, columnWidth: width, pageWidth: width, delta: width, spreadWidth: width * views.length }
    Object.assign(layout, room)
    Object.assign(layout.props, room)
    this.setLayout(layout)
    return true
  }

  /** The room that scroll bars take in the window. */
  private barSize(): { width: number; height: number } {
    const page = this.container as HTMLElement
    const { overflow } = page.style
    page.style.overflow = 'scroll'
    const size = { width: page.offsetWidth - page.clientWidth, height: page.offsetHeight - page.clientHeight }
    page.style.overflow = overflow
    return size
  }

  /** Where a page shown is drawn, in the window. */
  private drawnAt(view: any): { left: number; top: number; width: number; height: number } {
    const frame = view.iframe.getBoundingClientRect()
    const { left, top, right, bottom } = view.page
    return { left: frame.left + left, top: frame.top + top, width: right - left, height: bottom - top }
  }

  /**
   * Draws the pages shown at another size, without loading them again. What is at `at` in the
   * window (its middle, if nothing is said) stays there, as far as the page's edges let it.
   */
  zoomTo(zoom: number, at?: { x: number; y: number }): void {
    this.settings.zoom = zoom
    // (none yet while the book opens)
    const views: any[] = (this.views?.all() ?? []).filter((view: any) => view.page)
    if (!views.length) return
    const window = this.container.getBoundingClientRect()
    const { x, y } = at ?? { x: window.left + window.width / 2, y: window.top + window.height / 2 }
    const aside = (view: any): number => {
      const { left, width } = this.drawnAt(view)
      return Math.max(left - x, x - left - width, 0)
    }
    const held = views.reduce((nearest, view) => (aside(view) < aside(nearest) ? view : nearest))
    const before = this.drawnAt(held)
    const share = (point: number, from: number, size: number): number => Math.min(1, Math.max(0, (point - from) / size))
    const [across, down] = [share(x, before.left, before.width), share(y, before.top, before.height)]
    this.roomsOfTheWindow()
    this.layOut()
    const after = this.drawnAt(held)
    this.container.scrollBy({ left: after.left + across * after.width - x, top: after.top + down * after.height - y, behavior: 'instant' })
  }

  /**
   * How much of the enlarged pages is still out of the window that way: down (or up), and along as
   * the book is read (or back).
   */
  private roomBeyond(by: 1 | -1): { down: number; along: number } {
    if (!this.enlarged) return { down: 0, along: 0 }
    const { scrollTop, scrollHeight, clientHeight, clientWidth } = this.container as HTMLElement
    const { left } = this.container.getBoundingClientRect()
    const pages: { left: number; width: number }[] = this.views.all().filter((view: any) => view.page).map((view: any) => this.drawnAt(view))
    // (read to the right, or to the left; the pages themselves: beside a narrow one its room is empty)
    const along =
      by > 0 === (this.settings.direction !== 'rtl')
        ? Math.max(...pages.map((page) => page.left + page.width)) - left - clientWidth
        : left - Math.min(...pages.map((page) => page.left))
    return { down: by > 0 ? scrollHeight - clientHeight - scrollTop : scrollTop, along: along > clientWidth * CUT_OF_THE_WIDTH ? along : 0 }
  }

  /** Moves enlarged pages on by a window's height, or along to what is beside that; false at their end. */
  private moveOn(by: 1 | -1): boolean {
    const page = this.container as HTMLElement
    const beyond = this.roomBeyond(by)
    const sideways = this.settings.direction === 'rtl' ? -by : by
    if (beyond.down > 1) page.scrollBy({ top: by * page.clientHeight * 0.88, behavior: 'instant' })
    else if (beyond.along) page.scrollBy({ left: sideways * page.clientWidth * 0.88, top: -by * page.scrollHeight, behavior: 'instant' })
    else return false
    return true
  }

  /** Whether the wheel still moves the page shown, before it turns it. */
  canScrollFurther(by: 1 | -1): boolean {
    return this.roomBeyond(by).down > 1
  }

  /** Whether the pages shown are larger than the window: they are moved about in it, and not turned by a finger. */
  get larger(): boolean {
    const { scrollHeight, scrollWidth, clientHeight, clientWidth } = this.container as HTMLElement
    return this.enlarged && (scrollHeight - clientHeight > 1 || scrollWidth - clientWidth > 1)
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
    const size = this.sizeOf(view)
    const roomWidth = this.layout.columnWidth as number
    const roomHeight = this.layout.height as number
    // A page that doesn't say its size (no viewport, or width=device-width) is laid out in the
    // whole of its room, and so is one with no <body>: so is the white under it.
    view.unsized = !size
    if (!body || !size) {
      this.layGround(view, { left: 0, top: 0, right: roomWidth, bottom: roomHeight })
      return
    }
    const { width, height } = size
    const scale = Math.min(roomWidth / width, roomHeight / height)
    const free = roomWidth - width * scale
    const left = side === 'left' ? free : side === 'right' ? 0 : free / 2
    const top = Math.max(0, (roomHeight - height * scale) / 2)
    body.style.marginLeft = `${left}px`
    body.style.marginTop = `${top}px`
    this.layGround(view, { left, top, right: left + width * scale, bottom: top + height * scale })
  }

  /**
   * The white of the paper a page was drawn for, under its frame and no larger than the page:
   * whatever the book gives its page lies over it, and a page given nothing, or a clear
   * ground, or a picture that doesn't cover it, has its black text on white on a dark paper
   * too. A colour given to <html> is the page's as well: it filled the whole of the room.
   */
  private layGround(view: any, page: { left: number; top: number; right: number; bottom: number }): void {
    view.page = page
    const root = view.contents.document.documentElement as HTMLElement
    const style = root.ownerDocument.defaultView!.getComputedStyle(root)
    // (its own, before it was taken away: the page can be put in its place again)
    const own = (view.ownGround ??= style.backgroundColor)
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
    const { down, along } = this.roomBeyond(by)
    return this.longPages(by).length > 0 || down > 1 || along > 0
  }

  private async turn(by: 1 | -1): Promise<void> {
    const shown = this.views.first()?.section as PageSection | undefined
    if (!shown) return
    // (its last lines are shown again: one of them may have been cut by the edge)
    if (this.longPages(by).some((view) => scrollPage(view, scrollerOf(view)!.scrollTop + by * scrollerOf(view)!.clientHeight * 0.88))) return
    if (this.moveOn(by)) return
    const pages = this.bookPages(shown)
    const spreads = this.bookSpreads(shown)
    const next = spreads[spreadOf(spreads, pages.indexOf(shown)) + by]
    if (!next) return
    await this.show(next, pages)
    if (by > 0) return
    // back to a long page, or one larger than the window: to its end
    for (const view of this.longPages(1)) scrollPage(view, scrollerOf(view)!.scrollHeight)
    const end = this.settings.direction === 'rtl' ? -this.container.scrollWidth : this.container.scrollWidth
    if (this.enlarged) this.container.scrollTo({ top: this.container.scrollHeight, left: end, behavior: 'instant' })
  }

  next(): Promise<void> {
    return this.turn(1)
  }

  prev(): Promise<void> {
    return this.turn(-1)
  }
}
