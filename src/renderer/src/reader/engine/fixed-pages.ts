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
 * epub.js scales a fixed page to its room (Contents.fit), and takes its ground away each time
 * it does, after the page is in its place too: black text then stood on whatever paper the
 * reader has, a dark one among them. The page keeps the ground its book gives it, or takes
 * the white of the reader's style (themes.ts buildFixedCss).
 */
const contentsProto = (Contents as unknown as { prototype: FittedContents }).prototype
const fitPage = contentsProto.fit
contentsProto.fit = function (this: FittedContents, width, height, section) {
  const { style } = this.document.body
  const ground = style.getPropertyValue('background-color')
  const priority = style.getPropertyPriority('background-color')
  fitPage.call(this, width, height, section)
  if (ground) style.setProperty('background-color', ground, priority)
  else style.removeProperty('background-color')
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

  display(section: PageSection): Promise<void> {
    const pages = this.bookPages(section)
    const spreads = this.bookSpreads(section)
    const at = spreadOf(spreads, pages.indexOf(section))
    return this.show(spreads[at] ?? { center: pages.indexOf(section) }, pages)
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
    const body = contents?.document?.body as HTMLElement | undefined
    if (!body) return
    const viewport = contents.viewport()
    const width = parseInt(viewport.width)
    const height = parseInt(viewport.height)
    if (!(width > 0 && height > 0)) return
    const roomWidth = this.layout.columnWidth as number
    const roomHeight = this.layout.height as number
    const scale = Math.min(roomWidth / width, roomHeight / height)
    const free = roomWidth - width * scale
    body.style.marginLeft = `${side === 'left' ? free : side === 'right' ? 0 : free / 2}px`
    body.style.marginTop = `${Math.max(0, (roomHeight - height * scale) / 2)}px`
  }

  private turn(by: 1 | -1): Promise<void> | undefined {
    const shown = this.views.first()?.section as PageSection | undefined
    if (!shown) return undefined
    const pages = this.bookPages(shown)
    const spreads = this.bookSpreads(shown)
    const next = spreads[spreadOf(spreads, pages.indexOf(shown)) + by]
    return next ? this.show(next, pages) : undefined
  }

  next(): Promise<void> | undefined {
    return this.turn(1)
  }

  prev(): Promise<void> | undefined {
    return this.turn(-1)
  }
}
