// Order matters: lib/pdfjs installs globalThis.pdfjsLib before the viewer loads.
import { openPdfDocument, pdfImages, pdfjsLib } from '../../lib/pdfjs'
import {
  EventBus,
  LinkTarget,
  PDFLinkService,
  PDFViewer,
  ScrollMode,
  SpreadMode
} from 'pdfjs-dist/legacy/web/pdf_viewer.mjs'
import 'pdfjs-dist/legacy/web/pdf_viewer.css'
import type { Annotation, Bookmark } from '@shared/types'
import { EngineSettings, HIGHLIGHT_COLORS, ThemeColors } from '../themes'
import type {
  BookMetadata,
  BookmarkSnapshot,
  EngineEvents,
  ReaderEngine,
  Relocation,
  SearchResult,
  SelectionInfo,
  TocItem
} from './types'
import { formForSearch } from '../chinese'
import { FoundInPdf, type FoundPlace, inOneLine, type PageText, pageTextOf, placesInPage, placesInPieces } from './pdf-found'
import { photosOn } from './pdf-photos'
import { PDF_PASSWORD_REFUSED } from './types'

/* eslint-disable @typescript-eslint/no-explicit-any */
type PDFDocumentProxy = pdfjsLib.PDFDocumentProxy

export interface PdfEngineOptions {
  data: ArrayBuffer
  container: HTMLElement
  events: EngineEvents
  settings: EngineSettings
  theme: ThemeColors
  initialLocation?: string
  initialScale?: string
  onScaleChange?(scale: string): void
  /**
   * The password of a PDF locked by one, asked of the reader (again, when the one given
   * was wrong); null when the reader would rather not open it.
   */
  askPassword?(wrong: boolean): Promise<string | null>
}

/** A page's text to read: in one line, its ligatures and such as letters. */
const readable = (page?: PageText): string => inOneLine(pdfjsLib.normalizeUnicode(page?.text ?? ''))

/** A place in the scrolling view: its page, and how far down that the window begins (12@0.35). Turned, only the page counts. */
const PLACE = /^(\d+)(?:@(0?\.\d+))?/
const placeAt = (location: string): number => {
  const [, page, down] = PLACE.exec(location) ?? []
  return Number(page) + Number(down ?? 0)
}
/** A place moved by less than this share of a page is where it was: laid out anew, a page isn't at the same point again. */
const SAME_PLACE = 0.01

interface OutlineNode {
  title: string
  dest: string | any[] | null
  url?: string | null
  items: OutlineNode[]
}

const MIN_SCALE = 0.25
const MAX_SCALE = 5

export class PdfEngine implements ReaderEngine {
  readonly kind = 'pdf' as const
  private readonly opts: PdfEngineOptions
  private settings: EngineSettings
  private theme: ThemeColors
  private task: ReturnType<typeof openPdfDocument> | null = null
  pdf: PDFDocumentProxy | null = null
  private scroller!: HTMLDivElement
  private viewerEl!: HTMLDivElement
  private eventBus!: EventBus
  private linkService!: PDFLinkService
  private found!: FoundInPdf
  private viewer!: PDFViewer
  private toc: TocItem[] = []
  private flatToc: TocItem[] = []
  private metadata: BookMetadata = {}
  private annotations: Annotation[] = []
  private page = 1
  /** the page the reader last turned or went to: theirs still when pages are shown two at a time, and then one again */
  private place = 1
  /** the pages are being laid out another way: those pdf.js shows on the way are none the reader went to */
  private layingOut = false
  private destroyed = false
  private resizeObserver: ResizeObserver | null = null
  private sizeObserver: ResizeObserver | null = null
  private scaleValue: string
  /** the pages are being drawn at the scale worked out here for 'page-fit' */
  private fitting = false
  /** the display's scale that the pages were last drawn for */
  private drawnFor = window.devicePixelRatio
  private texts = new Map<number, PageText>()
  /** where the entries of the contents go, by their ids: a place on their page */
  private destinations = new Map<string, OutlineNode['dest']>()

  constructor(opts: PdfEngineOptions) {
    this.opts = opts
    this.settings = opts.settings
    this.theme = opts.theme
    this.scaleValue = scaleToOpen(opts.initialScale, opts.settings)
    this.scrolledTo = opts.initialLocation
  }

  // ------------------------------------------------------------------ setup

  async open(): Promise<void> {
    const container = this.opts.container
    this.scroller = document.createElement('div')
    this.scroller.className = 'pdf-scroller'
    this.viewerEl = document.createElement('div')
    this.viewerEl.className = 'pdfViewer'
    this.scroller.appendChild(this.viewerEl)
    container.appendChild(this.scroller)

    this.eventBus = new EventBus()
    // (a link goes to its place, and leaves the pages as large as the reader has them)
    this.linkService = new PDFLinkService({ eventBus: this.eventBus, externalLinkTarget: LinkTarget.BLANK, ignoreDestinationZoom: true })
    const follow = this.linkService.goToDestination.bind(this.linkService)
    this.linkService.goToDestination = async (dest) => {
      // (the reader can go back from there, as from a link in any book)
      this.opts.events.onLinkJump?.()
      await follow(dest)
    }
    this.goToDestination = follow
    this.found = new FoundInPdf(this.eventBus)
    this.viewer = new PDFViewer({
      container: this.scroller,
      viewer: this.viewerEl,
      eventBus: this.eventBus,
      linkService: this.linkService,
      findController: this.found,
      textLayerMode: 1,
      removePageBorders: false,
      annotationMode: pdfjsLib.AnnotationMode.ENABLE,
      imageResourcesPath: pdfImages,
      // (told where the pictures of a page are, and adding none of its own over them)
      imagesRightClickMinSize: Number.MAX_SAFE_INTEGER,
      enableAutoLinking: true
    } as any)
    this.linkService.setViewer(this.viewer)

    const task = openPdfDocument(this.opts.data)
    this.task = task
    // A PDF locked by a password asks for it; without one it does not open.
    let refused = false
    task.onPassword = (update: (password: string) => void, reason: number) => {
      const ask = this.opts.askPassword
      const answer = ask ? ask(reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD) : Promise.resolve(null)
      void answer.then((password) => {
        if (password !== null && !this.destroyed) return update(password)
        refused = true
        void task.destroy()
      })
    }
    let pdf: PDFDocumentProxy
    try {
      pdf = await task.promise
    } catch (err) {
      throw refused ? new Error(PDF_PASSWORD_REFUSED) : err
    }
    if (this.destroyed) return
    this.pdf = pdf

    // (without a first page that can be read, pdf.js never says that it is ready)
    await pdf.getPage(1)
    const [, initial, down] = PLACE.exec(this.opts.initialLocation ?? '') ?? []
    const initPage = Math.min(pdf.numPages, Math.max(1, Number(initial) || 1))
    const pagesInit = new Promise<void>((resolve) => {
      this.eventBus.on('pagesinit', () => resolve(), { once: true })
    })
    this.eventBus.on('pagechanging', (e: { pageNumber: number }) => {
      this.page = e.pageNumber
      if (!this.layingOut && this.scaleValue === 'page-fit') this.fitAgain(e.pageNumber)
      this.emitRelocation()
    })
    this.eventBus.on('pagerendered', (e: { pageNumber: number }) => {
      this.drawPageAnnotations(e.pageNumber)
      this.turnPhotosBack(e.pageNumber)
      this.keepStill(e.pageNumber)
      // (its size is known now: until then it was taken for the first page's)
      if (this.scaleValue === 'page-fit' && this.pagesInView().includes(e.pageNumber)) this.fitAgain(this.viewer.currentPageNumber)
    })
    // (the size of every page is known: the place is where it was left once more)
    this.eventBus.on('pagesloaded', () => {
      // (scrolled a moment ago, which hasn't been told of: it stays as it is seen)
      if (Math.abs(this.scroller.scrollTop - this.topSeen) > 1) this.scrolledTo = this.placeInView()
      else this.showKeptPlace()
    })
    this.eventBus.on('textlayerrendered', (e: { pageNumber: number }) => {
      this.drawPageAnnotations(e.pageNumber)
      // (pdf.js puts the text below what is there already: its marks are to be over the photographs)
      const { div } = this.viewer.getPageView(e.pageNumber - 1) as { div: HTMLElement }
      const photos = div.querySelector(':scope > .pdf-photos')
      if (photos) div.querySelector(':scope > .canvasWrapper')?.after(photos)
    })
    this.eventBus.on('scalechanging', () => {
      const value = this.fitting ? 'page-fit' : String(this.viewer.currentScaleValue)
      this.scaleValue = value
      this.opts.onScaleChange?.(value)
    })

    this.viewer.setDocument(pdf)
    this.linkService.setDocument(pdf, null)
    await pagesInit
    this.applyModes()
    this.viewer.currentPageNumber = initPage
    for (const n of this.pagesInView()) {
      const view = this.viewer.getPageView(n - 1) as { pdfPage?: unknown; setPdfPage(page: unknown): void }
      const page = await pdf.getPage(n).catch(() => null)
      if (page && !view.pdfPage) view.setPdfPage(page)
    }
    if (this.destroyed) return
    this.applyScale()
    this.viewer.currentPageNumber = initPage
    this.page = initPage
    this.place = initPage
    this.showPlace(initPage, Number(down ?? 0))
    this.applyTheme()

    this.installInteractions()
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    // (larger than the window, it is moved about under a finger, not turned: reader.css)
    this.sizeObserver = new ResizeObserver(() => this.scroller.classList.toggle('larger', this.larger))
    this.sizeObserver.observe(this.viewerEl)
    this.sizeObserver.observe(this.scroller)

    void this.loadMetadata(pdf)
    await this.loadOutline(pdf)
    this.emitRelocation()
  }

  private async loadMetadata(pdf: PDFDocumentProxy): Promise<void> {
    try {
      const { info } = (await pdf.getMetadata()) as unknown as { info: Record<string, string> }
      this.metadata = { title: info?.Title, author: info?.Author }
    } catch {
      this.metadata = {}
    }
  }

  /** pdf.js gives the text of a page that a link leads to the focus, and the browser moved the page for it a second time. */
  private keepStill(page: number): void {
    const text = (this.viewer.getPageView(page - 1) as { textLayer?: { div?: HTMLElement } | null } | undefined)?.textLayer?.div
    if (text) text.focus = () => HTMLElement.prototype.focus.call(text, { preventScroll: true })
  }

  /** Goes to a place that a link or an entry of the contents names (pdf.js's own way there). */
  private goToDestination: (dest: any) => Promise<void> = async () => undefined

  private async resolveDestPage(dest: OutlineNode['dest']): Promise<number | undefined> {
    const pdf = this.pdf
    if (!pdf || !dest) return undefined
    try {
      const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : dest
      if (!Array.isArray(explicit) || !explicit.length) return undefined
      const ref = explicit[0]
      if (typeof ref === 'number') return ref + 1
      return (await pdf.getPageIndex(ref)) + 1
    } catch {
      return undefined
    }
  }

  private async loadOutline(pdf: PDFDocumentProxy): Promise<void> {
    let outline: OutlineNode[] | null = null
    try {
      outline = (await pdf.getOutline()) as OutlineNode[] | null
    } catch {
      outline = null
    }
    let counter = 0
    const convert = async (nodes: OutlineNode[], level: number): Promise<TocItem[]> => {
      const out: TocItem[] = []
      for (const node of nodes) {
        const page = await this.resolveDestPage(node.dest)
        const item: TocItem = {
          id: `pdf-toc-${counter++}`,
          label: (node.title ?? '').trim(),
          target: page ? String(page) : '',
          level,
          page,
          children: await convert(node.items ?? [], level + 1)
        }
        if (page) this.destinations.set(item.id, node.dest)
        out.push(item)
      }
      return out
    }
    this.toc = outline?.length ? await convert(outline, 0) : []
    const flat: TocItem[] = []
    const walk = (items: TocItem[]): void => {
      for (const it of items) {
        if (it.page) flat.push(it)
        walk(it.children)
      }
    }
    walk(this.toc)
    this.flatToc = flat.sort((a, b) => (a.page ?? 0) - (b.page ?? 0))
  }

  /** Two pages side by side, where the reader wants them and the window is wide enough. */
  private spreadThatFits(): number {
    if (this.settings.scrolled || !this.settings.multipleColumns) return SpreadMode.NONE
    const el = this.opts.container
    const first = this.viewer.getPageView(0) as any
    const ratio = first?.viewport ? first.viewport.width / first.viewport.height : 0.75
    return ratio < 1 && el.clientWidth / Math.max(1, el.clientHeight) > 1.25 ? SpreadMode.ODD : SpreadMode.NONE
  }

  private applyModes(): void {
    const scrolled = this.settings.scrolled
    this.viewer.scrollMode = !scrolled
      ? ScrollMode.PAGE
      : this.settings.scrollMode === 'horizontal'
        ? ScrollMode.HORIZONTAL
        : ScrollMode.VERTICAL
    const spread = this.spreadThatFits()
    if (this.viewer.spreadMode !== spread) this.viewer.spreadMode = spread
    this.scroller.classList.toggle('paginated', !scrolled)
  }

  private applyTheme(): void {
    const el = this.opts.container
    const tint = `pdf-tint-${this.theme.pdfTint}`
    if (el.classList.contains(tint)) return
    for (const cls of [...el.classList]) if (cls.startsWith('pdf-tint-')) el.classList.remove(cls)
    el.classList.add(tint)
    for (let n = 1; n <= this.pageCount; n++) this.turnPhotosBack(n)
  }

  /** On a dark paper, where a page is turned over, its photographs are as they were printed (pdf-photos.ts). */
  private turnPhotosBack(page: number): void {
    const view = this.viewer.getPageView(page - 1) as { div: HTMLElement; canvas?: HTMLCanvasElement | null; imageCoordinates?: ArrayLike<number> | null } | undefined
    view?.div.querySelector(':scope > .pdf-photos')?.remove()
    if (this.theme.pdfTint !== 'dark' || !view?.canvas?.width || !view.imageCoordinates) return
    const photos = photosOn(view.canvas, view.imageCoordinates)
    if (!photos.length) return
    const layer = document.createElement('div')
    layer.className = 'pdf-photos'
    for (const { left, top, right, bottom } of photos) {
      const photo = document.createElement('div')
      Object.assign(photo.style, { left: `${left * 100}%`, top: `${top * 100}%`, width: `${(right - left) * 100}%`, height: `${(bottom - top) * 100}%` })
      layer.append(photo)
    }
    view.div.querySelector(':scope > .canvasWrapper')?.after(layer)
  }

  // ----------------------------------------------------------- interaction

  private installInteractions(): void {
    const scroller = this.scroller
    scroller.addEventListener(
      'wheel',
      (e) => {
        // Horizontal scrolling: a normal mouse wheel moves sideways.
        if (this.settings.scrollMode === 'horizontal' && !e.ctrlKey && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          e.preventDefault()
          scroller.scrollLeft += e.deltaY
          return
        }
        this.opts.events.onWheel(e)
      },
      { passive: false }
    )
    // (pdf.js tells only of another page)
    scroller.addEventListener('scroll', () => {
      if (!this.settings.scrolled) return
      this.topSeen = this.scroller.scrollTop
      if (this.settings.scrollMode === 'vertical') {
        const place = this.placeInView()
        if (this.scrolledTo === undefined || Math.abs(placeAt(place) - placeAt(this.scrolledTo)) > SAME_PLACE) this.scrolledTo = place
      }
      if (this.scrollTimer) clearTimeout(this.scrollTimer)
      this.scrollTimer = setTimeout(() => this.emitRelocation(), 250)
    })
    scroller.addEventListener('mousedown', () => this.opts.events.onContentMouseDown())
    scroller.addEventListener('mousemove', (e) => this.opts.events.onActivity(e))
    scroller.addEventListener('contextmenu', (e) => this.handleContextMenu(e))
    scroller.addEventListener('mouseup', (e) => {
      // right-clicks are handled by the context menu
      if (e.button !== 0) return
      // let the browser finish updating the selection first
      setTimeout(() => this.handleMouseUp(e), 10)
    })
  }

  private pageElementAt(x: number, y: number): HTMLElement | null {
    for (const el of document.elementsFromPoint(x, y)) {
      const page = (el as HTMLElement).closest?.('.page[data-page-number]') as HTMLElement | null
      if (page && this.viewerEl.contains(page)) return page
    }
    return null
  }

  private handleMouseUp(e: MouseEvent): void {
    const selection = window.getSelection()
    if (selection && !selection.isCollapsed && selection.rangeCount) {
      const range = selection.getRangeAt(0)
      if (!this.viewerEl.contains(range.commonAncestorContainer)) return
      const text = inOneLine(selection.toString()).trim()
      if (!text) return
      const info = this.rectsForRange(range)
      if (!info) return
      const bounds = range.getBoundingClientRect()
      this.opts.events.onSelection({
        text,
        page: info.page,
        rects: info.rects,
        clientRect: bounds,
        chapter: this.chapterFor(info.page)?.label,
        progress: this.progressFor(info.page)
      })
      return
    }
    // A click (no selection) on an existing highlight opens its menu.
    const hit = this.annotationAtPoint(e.clientX, e.clientY)
    if (hit) this.opts.events.onAnnotationClick(hit.id, hit.rect)
  }

  private currentSelectionInfo(): SelectionInfo | null {
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null
    const range = selection.getRangeAt(0)
    if (!this.viewerEl.contains(range.commonAncestorContainer)) return null
    const text = inOneLine(selection.toString()).trim()
    const info = text ? this.rectsForRange(range) : null
    if (!info) return null
    return {
      text,
      page: info.page,
      rects: info.rects,
      clientRect: range.getBoundingClientRect(),
      chapter: this.chapterFor(info.page)?.label,
      progress: this.progressFor(info.page)
    }
  }

  private annotationAtPoint(x: number, y: number): { id: string; rect: DOMRect } | null {
    const pageEl = this.pageElementAt(x, y)
    if (!pageEl) return null
    const pageNumber = Number(pageEl.dataset.pageNumber)
    const box = pageEl.getBoundingClientRect()
    const px = (x - box.left) / box.width
    const py = (y - box.top) / box.height
    for (const a of this.annotations) {
      for (const r of a.rects ?? []) {
        if ((r[4] ?? a.page) !== pageNumber) continue
        if (px >= r[0] && px <= r[0] + r[2] && py >= r[1] - 0.004 && py <= r[1] + r[3] + 0.004) {
          const el = pageEl.querySelector(`[data-annotation-id="${a.id}"]`)
          return { id: a.id, rect: el?.getBoundingClientRect() ?? new DOMRect(x, y, 1, 1) }
        }
      }
    }
    return null
  }

  private handleContextMenu(e: MouseEvent): void {
    e.preventDefault()
    const selection = this.currentSelectionInfo()
    this.opts.events.onContextMenu({
      x: e.clientX,
      y: e.clientY,
      selection,
      annotationId: selection ? null : (this.annotationAtPoint(e.clientX, e.clientY)?.id ?? null)
    })
  }

  /** Convert a DOM range over the text layer into page-normalised rectangles. */
  private rectsForRange(range: Range): { page: number; rects: number[][] } | null {
    const pages = [...this.viewerEl.querySelectorAll<HTMLElement>('.page[data-page-number]')]
    const pageBoxes = pages.map((el) => ({ el, box: el.getBoundingClientRect(), n: Number(el.dataset.pageNumber) }))
    const raw = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5)
    if (!raw.length) return null
    const heights = raw.map((r) => r.height).sort((a, b) => a - b)
    const median = heights[Math.floor(heights.length / 2)]
    const rects: number[][] = []
    let firstPage = 0
    for (const r of raw) {
      if (r.height > median * 2.6) continue // .endOfContent / large container boxes
      const cx = r.left + r.width / 2
      const cy = r.top + r.height / 2
      const owner = pageBoxes.find((p) => cx >= p.box.left && cx <= p.box.right && cy >= p.box.top && cy <= p.box.bottom)
      if (!owner) continue
      if (!firstPage) firstPage = owner.n
      rects.push([
        (r.left - owner.box.left) / owner.box.width,
        (r.top - owner.box.top) / owner.box.height,
        r.width / owner.box.width,
        r.height / owner.box.height,
        owner.n
      ])
    }
    if (!rects.length) return null
    return { page: firstPage, rects: mergeRects(rects) }
  }

  clearSelection(): void {
    window.getSelection()?.removeAllRanges()
  }

  // ------------------------------------------------------------ annotations

  setAnnotations(list: Annotation[]): void {
    this.annotations = list.filter((a) => a.page && a.rects?.length)
    const pages = new Set<number>()
    for (const el of this.viewerEl.querySelectorAll<HTMLElement>('.page[data-page-number]')) {
      pages.add(Number(el.dataset.pageNumber))
    }
    for (const p of pages) this.drawPageAnnotations(p)
  }

  private drawPageAnnotations(pageNumber: number): void {
    const view = this.viewer?.getPageView(pageNumber - 1) as { div?: HTMLElement } | undefined
    const div = view?.div
    if (!div) return
    let layer = div.querySelector<HTMLElement>(':scope > .folio-hl-layer')
    if (!layer) {
      layer = document.createElement('div')
      layer.className = 'folio-hl-layer'
      const canvasWrapper = div.querySelector(':scope > .canvasWrapper')
      if (canvasWrapper) canvasWrapper.after(layer)
      else div.prepend(layer)
    }
    layer.replaceChildren()
    for (const a of this.annotations) {
      for (const r of a.rects ?? []) {
        if ((r[4] ?? a.page) !== pageNumber) continue
        const el = document.createElement('div')
        el.className = a.color === 'underline' ? 'folio-hl underline' : 'folio-hl'
        el.dataset.annotationId = a.id
        el.style.left = `${r[0] * 100}%`
        el.style.top = `${r[1] * 100}%`
        el.style.width = `${r[2] * 100}%`
        el.style.height = `${r[3] * 100}%`
        el.style.setProperty('--hl', HIGHLIGHT_COLORS[a.color])
        layer.appendChild(el)
      }
    }
  }

  // --------------------------------------------------------------- location

  private scrollTimer: ReturnType<typeof setTimeout> | null = null
  /**
   * The place in the scrolling view as it was last scrolled, or gone to: it is there still when
   * pages above it change height, as those of another size than the first do when pdf.js has read
   * them. Where pages are turned, it is kept for as long as its page is shown: opened so, or laid
   * out so, the reader went nowhere.
   */
  private scrolledTo: string | undefined
  /** where the scrolling view was when it was last told of, or shown at */
  private topSeen = 0

  /** The place to keep: in the scrolling view with how far down its page the window begins. */
  private placeToKeep(): string {
    if (this.settings.scrollMode !== 'vertical' && Math.floor(placeAt(this.scrolledTo ?? '')) !== this.place) this.scrolledTo = undefined
    return this.scrolledTo ?? String(this.place)
  }

  /** Shows the place in the scrolling view again, after what is above it has changed. */
  private showKeptPlace(): void {
    const [, page, down] = PLACE.exec(this.scrolledTo ?? '') ?? []
    if (page) this.showPlace(Number(page), Number(down ?? 0))
  }

  /** The page that the top of the scrolling view is on, and how far down it that is. */
  private placeInView(): string {
    const top = this.scroller.scrollTop
    const page = (n: number): HTMLElement => (this.viewer.getPageView(n - 1) as { div: HTMLElement }).div
    // (pdf.js knows which page it is on only after this scroll has been told of)
    let first = 1
    let last = this.viewer.pagesCount
    while (first < last) {
      const middle = Math.ceil((first + last) / 2)
      if (page(middle).offsetTop <= top + 1) first = middle
      else last = middle - 1
    }
    const { offsetTop, offsetHeight } = page(first)
    const down = Math.min(0.999, Math.max(0, (top - offsetTop) / offsetHeight))
    return down > 0.002 ? `${first}@${down.toFixed(3)}` : String(first)
  }

  /** Shows a place in the scrolling view: a page, from so far down it. */
  private showPlace(page: number, down: number): void {
    const div = (this.viewer.getPageView(page - 1) as { div?: HTMLElement } | undefined)?.div
    if (!div || this.settings.scrollMode !== 'vertical') return
    this.scroller.scrollTop = div.offsetTop + down * div.offsetHeight
    this.topSeen = this.scroller.scrollTop
  }

  private progressFor(page: number): number {
    const total = this.pdf?.numPages ?? 1
    return total <= 1 ? 1 : (page - 1) / (total - 1)
  }

  private chapterFor(page: number): TocItem | undefined {
    let found: TocItem | undefined
    for (const item of this.flatToc) {
      if ((item.page ?? Infinity) <= page) found = item
      else break
    }
    return found
  }

  private emitRelocation(): void {
    if (!this.pdf || this.destroyed || this.layingOut) return
    const total = this.pdf.numPages
    const current = this.viewer.currentPageNumber || this.page
    let page = current
    let right: number | undefined
    if (!this.settings.scrolled && this.viewer.spreadMode === SpreadMode.ODD) {
      // odd spreads pair pages as (1,2) (3,4) ...
      page = current % 2 === 1 ? current : current - 1
      if (page + 1 <= total) right = page + 1
    }
    const lastVisible = right ?? page
    // (turned to: the spread's first page. pdf.js tells of a page on the way first, turning
    // back the second page of the spread, which would then be kept)
    if (this.place < page || this.place > lastVisible) this.place = page
    const chapter = this.chapterFor(page)
    const r: Relocation = {
      location: String(current),
      place: this.placeToKeep(),
      progress: lastVisible >= total ? 1 : this.progressFor(page),
      chapterId: chapter?.id,
      chapterLabel: chapter?.label,
      pageLeft: page,
      pageRight: right,
      totalPages: total,
      atStart: page <= 1,
      atEnd: lastVisible >= total
    }
    this.opts.events.onRelocate(r)
  }

  getToc(): TocItem[] {
    return this.toc
  }

  getMetadata(): BookMetadata {
    return this.metadata
  }

  get pageCount(): number {
    return this.pdf?.numPages ?? 0
  }

  get currentPage(): number {
    return this.viewer?.currentPageNumber ?? this.page
  }

  next(): void {
    if (this.settings.scrollMode === 'horizontal') {
      this.scroller.scrollBy({ left: this.scroller.clientWidth * 0.9, behavior: 'smooth' })
    } else if (this.settings.scrolled) {
      this.scroller.scrollBy({ top: this.scroller.clientHeight * 0.9, behavior: 'smooth' })
    } else {
      this.viewer.nextPage()
    }
  }

  prev(): void {
    if (this.settings.scrollMode === 'horizontal') {
      this.scroller.scrollBy({ left: -this.scroller.clientWidth * 0.9, behavior: 'smooth' })
    } else if (this.settings.scrolled) {
      this.scroller.scrollBy({ top: -this.scroller.clientHeight * 0.9, behavior: 'smooth' })
    } else {
      this.viewer.previousPage()
    }
  }

  /** Scroll by a pixel amount (keyboard arrows in scrolling view). */
  scrollBy(dy: number): void {
    this.scroller.scrollBy({ top: dy })
  }

  get scrollElement(): HTMLElement {
    return this.scroller
  }

  async goTo(location: string): Promise<void> {
    const [, number, down] = PLACE.exec(location) ?? []
    const page = Number(number)
    if (page >= 1 && this.pdf && page <= this.pdf.numPages) {
      this.place = page
      this.viewer.currentPageNumber = page
      if (this.settings.scrolled) this.viewer.scrollPageIntoView({ pageNumber: page })
      this.showPlace(page, Number(down ?? 0))
      this.scrolledTo = location
    }
  }

  async goToToc(item: TocItem): Promise<void> {
    if (!item.target) return
    const dest = this.destinations.get(item.id)
    // (a heading can be far down its page: a page seen whole is gone to as one)
    if (!dest || !(this.settings.scrolled || this.larger)) return this.goTo(item.target)
    this.place = Number(item.target)
    await this.goToDestination(dest)
  }

  async goToPage(page: number): Promise<void> {
    await this.goTo(String(page))
  }

  visibleText(): string {
    const pages = [this.currentPage]
    if (!this.settings.scrolled && this.viewer.spreadMode === SpreadMode.ODD) pages.push(this.currentPage + 1)
    return pages.map((n) => readable(this.texts.get(n))).join(' ').trim()
  }

  /** Make sure the text of the visible pages is cached (for visibleText). */
  async prepareVisibleText(): Promise<void> {
    if (!this.pdf) return
    const n = this.currentPage
    for (const p of [n, n + 1]) if (p <= this.pdf.numPages) await this.pageText(p).catch(() => null)
  }

  async goToProgress(progress: number): Promise<void> {
    const total = this.pdf?.numPages ?? 1
    await this.goTo(String(Math.round(progress * (total - 1)) + 1))
  }

  // --------------------------------------------------------------- settings

  async applySettings(settings: EngineSettings, theme: ThemeColors): Promise<void> {
    const prev = this.settings
    this.settings = settings
    this.theme = theme
    if (!this.viewer || !this.pdf) return
    this.applyTheme()
    // (the window has gone to a display of another scale, or that was changed: pdf.js draws for the one it began on)
    if (this.drawnFor !== window.devicePixelRatio) {
      this.drawnFor = window.devicePixelRatio
      this.viewer.refresh()
    }
    if (prev.scrollMode !== settings.scrollMode || prev.multipleColumns !== settings.multipleColumns) {
      this.layOut(() => {
        this.applyModes()
        if (prev.scrollMode !== settings.scrollMode) {
          this.setScale(defaultScale(settings))
        } else if (!settings.scrolled) {
          this.setScale(this.scaleValue)
        }
      })
    }
  }

  /** Lays the pages out another way: the reader stays at the page they were at. */
  private layOut(change: () => void): void {
    this.layingOut = true
    // (in the scrolling view pdf.js is at the page that has most of the window)
    if (this.scrolledTo) this.place = Math.floor(placeAt(this.scrolledTo))
    try {
      change()
      this.viewer.currentPageNumber = this.place
      this.showKeptPlace()
    } finally {
      this.layingOut = false
    }
    this.emitRelocation()
  }

  setScale(value: string): void {
    if (!this.viewer) return
    this.scaleValue = value
    this.applyScale()
  }

  private applyScale(): void {
    const fit = this.scaleValue === 'page-fit' ? this.scaleToFit() : undefined
    const [page, before] = [this.viewer.currentPageNumber, this.layingOut]
    this.fitting = fit !== undefined
    // (pdf.js tells of another page on the way, the other of the two shown: none to fit, or to tell of)
    this.layingOut = true
    try {
      this.viewer.currentScaleValue = fit === undefined ? this.scaleValue : String(fit)
      // (given a scale, it shows the page it was at)
      if (fit !== undefined) this.viewer.currentPageNumber = page
      this.showKeptPlace()
    } finally {
      this.fitting = false
      this.layingOut = before
    }
  }

  /** The page in view, or the two side by side, where pages are turned. */
  private pagesInView(): number[] {
    const current = this.viewer.currentPageNumber || 1
    if (this.viewer.spreadMode !== SpreadMode.ODD) return [current]
    const first = current % 2 === 0 ? current - 1 : current
    return first < this.pageCount ? [first, first + 1] : [first]
  }

  /** Fits the pages turned to, which can have another size than those before them. */
  private fitAgain(page: number): void {
    const fit = this.scaleToFit()
    if (fit === undefined || Math.abs(fit / this.viewer.currentScale - 1) < 0.001) return
    this.layingOut = true
    try {
      this.applyScale()
      this.viewer.currentPageNumber = page
    } finally {
      this.layingOut = false
    }
  }

  /**
   * The scale at which the pages in view fit the window, all of them whole. pdf.js fits the first
   * of two pages alone, and only when it is told to: in a PDF whose pages have several sizes, the
   * next could be cut off. (With the room it leaves round them, so that nothing else changes.)
   */
  private scaleToFit(): number | undefined {
    if (this.settings.scrolled) return undefined
    // (the whole of it: scroll bars there now are gone once the pages fit)
    const { offsetWidth: windowWidth, offsetHeight: windowHeight } = this.scroller
    const double = this.viewer.spreadMode === SpreadMode.ODD
    const sizes = this.pagesInView()
      .map((n) => this.viewer.getPageView(n - 1) as { width: number; height: number; scale: number } | undefined)
      .filter((view) => !!view)
      .map(({ width, height, scale }) => ({ width: width / scale, height: height / scale }))
    if (!sizes.length) return undefined
    // (the last page, alone on its side, is as large as it would be beside another)
    const width = sizes.reduce((sum, size) => sum + size.width, 0) * (double && sizes.length === 1 ? 2 : 1)
    return Math.min((windowWidth - 40) / width, (windowHeight - 5) / Math.max(...sizes.map((size) => size.height)))
  }

  zoom(direction: 1 | -1): void {
    if (!this.viewer) return
    const current = this.viewer.currentScale
    const next = Math.max(MIN_SCALE, Math.min(MAX_SCALE, direction > 0 ? current * 1.15 : current / 1.15))
    this.setScale(String(Math.round(next * 100) / 100))
  }

  get scale(): string {
    return this.scaleValue
  }

  readonly zooms = true

  zoomToFit(): void {
    this.setScale(defaultScale(this.settings))
  }

  get zoomPercent(): number {
    return Math.round((this.viewer?.currentScale ?? 1) * 100)
  }

  get scrolled(): boolean {
    return this.settings.scrolled
  }

  get larger(): boolean {
    const s = this.scroller
    return s.scrollHeight > s.clientHeight + 4 || s.scrollWidth > s.clientWidth + 4
  }

  /**
   * Moves a page larger than the window up or down by the window's height; false when there is no
   * more of it that way, but for a hair. Up from its head is the foot of the one before.
   */
  scrollOn(direction: 1 | -1): boolean {
    if (this.settings.scrolled || !this.larger) return false
    const { scrollTop, scrollHeight, clientHeight } = this.scroller
    if ((direction > 0 ? scrollHeight - clientHeight - scrollTop : scrollTop) > 8) {
      // (its last lines stay in view)
      this.scroller.scrollBy({ top: direction * clientHeight * 0.88 })
      return true
    }
    if (direction > 0 || !this.viewer.previousPage()) return false
    this.scroller.scrollTop = this.scroller.scrollHeight
    return true
  }

  canScrollFurther(direction: 1 | -1): boolean {
    const s = this.scroller
    return direction > 0 ? s.scrollTop + s.clientHeight < s.scrollHeight - 2 : s.scrollTop > 2
  }

  resize(): void {
    if (!this.viewer || !this.pdf) return
    if (this.viewer.spreadMode !== this.spreadThatFits()) this.layOut(() => this.applyModes())
    if (['auto', 'page-fit', 'page-width', 'page-actual'].includes(this.scaleValue)) this.applyScale()
    this.viewer.update()
  }

  // ----------------------------------------------------------------- search

  private async pageText(n: number): Promise<PageText> {
    let text = this.texts.get(n)
    if (!text) {
      const page = await this.pdf!.getPage(n)
      // (letter for letter as they are drawn, for the places found to be marked)
      const { items } = await page.getTextContent({ disableNormalization: true })
      this.texts.set(n, (text = pageTextOf(items as { str?: string; hasEOL?: boolean }[])))
    }
    return text
  }

  async search(query: string, onResults: (results: SearchResult[]) => void, signal: AbortSignal): Promise<number> {
    let unread = 0
    if (!query.trim() || !this.pdf) return unread
    const results: SearchResult[] = []
    const oneForm = await formForSearch(query)
    if (signal.aborted || this.destroyed) return unread
    this.found.begin()
    for (let n = 1; n <= this.pdf.numPages; n++) {
      if (signal.aborted || this.destroyed) return unread
      let page: PageText
      try {
        page = await this.pageText(n)
      } catch (err) {
        console.warn('search: could not read page', n, err)
        unread++
        continue
      }
      if (signal.aborted || this.destroyed) return unread
      const places: FoundPlace[] = []
      // (one within another could not be marked beside it)
      for (const found of placesInPage(page.text, query, oneForm)) if (found.place[0] >= (places.at(-1)?.place[1] ?? 0)) places.push(found)
      if (places.length) this.found.add(n, placesInPieces(page, places.map(({ place }) => place)))
      places.forEach(({ shown }, nth) =>
        results.push({
          id: `${n}:${nth}`,
          location: String(n),
          ...shown,
          chapter: this.chapterFor(n)?.label,
          page: n
        })
      )
      if (n % 10 === 0 || n === this.pdf.numPages) onResults([...results])
      if (results.length >= 1000) break
    }
    onResults([...results])
    return unread
  }

  /** Whether none of its pages has any text, once all have been read for a search: it is pictures of pages. */
  get textless(): boolean {
    return !!this.pdf && this.texts.size >= this.pdf.numPages && [...this.texts.values()].every(({ text }) => !text.trim())
  }

  async showSearchResult(result: SearchResult): Promise<void> {
    const [page, nth] = result.id.split(':').map(Number)
    await this.goTo(result.location)
    this.found.show(page, nth)
  }

  foundWords(): DOMRect | null {
    return this.scroller.querySelector('.textLayer .highlight.selected')?.getBoundingClientRect() ?? null
  }

  clearSearchHighlight(): void {
    this.found?.clear()
  }

  // -------------------------------------------------------------- bookmarks

  async currentBookmark(): Promise<BookmarkSnapshot | null> {
    if (!this.pdf) return null
    const page = this.place
    let excerpt = ''
    try {
      excerpt = readable(await this.pageText(page)).trim().slice(0, 140)
    } catch {
      excerpt = ''
    }
    return { page, excerpt, chapter: this.chapterFor(page)?.label, progress: this.progressFor(page) }
  }

  isBookmarkVisible(bookmark: Bookmark): boolean {
    if (!bookmark.page) return false
    const page = this.currentPage
    if (bookmark.page === page) return true
    return !this.settings.scrolled && this.viewer.spreadMode === SpreadMode.ODD && page % 2 === 1 && bookmark.page === page + 1
  }

  // ------------------------------------------------------------- thumbnails

  async renderThumbnail(pageNumber: number, canvas: HTMLCanvasElement, width: number): Promise<void> {
    if (!this.pdf) return
    const page = await this.pdf.getPage(pageNumber)
    const base = page.getViewport({ scale: 1 })
    const ratio = window.devicePixelRatio || 1
    const viewport = page.getViewport({ scale: (width / base.width) * ratio })
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    canvas.style.width = `${width}px`
    canvas.style.height = `${Math.round(viewport.height / ratio)}px`
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    await page.render({ canvas, canvasContext: ctx, viewport }).promise
  }

  // ---------------------------------------------------------------- cleanup

  destroy(): void {
    this.destroyed = true
    if (this.scrollTimer) clearTimeout(this.scrollTimer)
    this.resizeObserver?.disconnect()
    this.sizeObserver?.disconnect()
    try {
      this.viewer?.cleanup()
    } catch {
      // ignore
    }
    void this.task?.destroy()
    this.opts.container.replaceChildren()
  }
}

function defaultScale(settings: EngineSettings): string {
  return settings.scrollMode === 'vertical' ? 'auto' : 'page-fit'
}

/**
 * The scale a PDF was left at, unless that is how pages are fitted in the other way of reading:
 * one left scrolling, as wide as the window, was opened so where pages are turned, and cut off.
 */
function scaleToOpen(left: string | undefined, settings: EngineSettings): string {
  const chosen = left && (Number(left) || (settings.scrollMode === 'vertical' ? left !== 'page-fit' : left === 'page-fit'))
  return chosen ? left : defaultScale(settings)
}

/** Merge rectangles that sit on the same text line and touch/overlap. */
export function mergeRects(rects: number[][]): number[][] {
  const sorted = [...rects].sort((a, b) => (a[4] ?? 0) - (b[4] ?? 0) || a[1] - b[1] || a[0] - b[0])
  const out: number[][] = []
  for (const r of sorted) {
    const last = out[out.length - 1]
    if (
      last &&
      (last[4] ?? 0) === (r[4] ?? 0) &&
      Math.abs(last[1] - r[1]) < Math.min(last[3], r[3]) * 0.5 &&
      r[0] <= last[0] + last[2] + 0.01
    ) {
      const left = Math.min(last[0], r[0])
      const right = Math.max(last[0] + last[2], r[0] + r[2])
      const top = Math.min(last[1], r[1])
      const bottom = Math.max(last[1] + last[3], r[1] + r[3])
      last[0] = left
      last[1] = top
      last[2] = right - left
      last[3] = bottom - top
    } else {
      out.push([...r])
    }
  }
  return out
}
