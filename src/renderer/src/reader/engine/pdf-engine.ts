// Order matters: lib/pdfjs installs globalThis.pdfjsLib before the viewer loads.
import { openPdfDocument, pdfjsLib } from '../../lib/pdfjs'
import {
  EventBus,
  FindState,
  LinkTarget,
  PDFFindController,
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
import { excerptOf, placesOf } from '../../lib/search-match'
import { bothSpellings } from '../chinese'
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
  private findController!: PDFFindController
  private viewer!: PDFViewer
  private toc: TocItem[] = []
  private flatToc: TocItem[] = []
  private metadata: BookMetadata = {}
  private annotations: Annotation[] = []
  private page = 1
  /** the page the reader last turned or went to: theirs still when pages are shown two at a time, and then one again */
  private place = 1
  private destroyed = false
  private resizeObserver: ResizeObserver | null = null
  private scaleValue: string
  private textCache = new Map<number, string>()

  constructor(opts: PdfEngineOptions) {
    this.opts = opts
    this.settings = opts.settings
    this.theme = opts.theme
    this.scaleValue = opts.initialScale || defaultScale(opts.settings)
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
    this.linkService = new PDFLinkService({ eventBus: this.eventBus, externalLinkTarget: LinkTarget.BLANK })
    this.findController = new PDFFindController({ eventBus: this.eventBus, linkService: this.linkService })
    this.viewer = new PDFViewer({
      container: this.scroller,
      viewer: this.viewerEl,
      eventBus: this.eventBus,
      linkService: this.linkService,
      findController: this.findController,
      textLayerMode: 1,
      removePageBorders: false,
      annotationMode: pdfjsLib.AnnotationMode.ENABLE,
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

    const initPage = Math.min(pdf.numPages, Math.max(1, parseInt(this.opts.initialLocation ?? '1', 10) || 1))
    const pagesInit = new Promise<void>((resolve) => {
      this.eventBus.on('pagesinit', () => resolve(), { once: true })
    })
    this.eventBus.on('pagechanging', (e: { pageNumber: number }) => {
      this.page = e.pageNumber
      this.emitRelocation()
    })
    this.eventBus.on('pagerendered', (e: { pageNumber: number }) => this.drawPageAnnotations(e.pageNumber))
    this.eventBus.on('textlayerrendered', (e: { pageNumber: number }) => this.drawPageAnnotations(e.pageNumber))
    this.eventBus.on('scalechanging', () => {
      const value = String(this.viewer.currentScaleValue)
      this.scaleValue = value
      this.opts.onScaleChange?.(value)
    })

    this.viewer.setDocument(pdf)
    this.linkService.setDocument(pdf, null)
    await pagesInit
    this.applyModes()
    this.viewer.currentScaleValue = this.scaleValue
    this.viewer.currentPageNumber = initPage
    this.page = initPage
    this.place = initPage
    this.applyTheme()

    this.installInteractions()
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)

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

  private applyModes(): void {
    const scrolled = this.settings.scrolled
    this.viewer.scrollMode = !scrolled
      ? ScrollMode.PAGE
      : this.settings.scrollMode === 'horizontal'
        ? ScrollMode.HORIZONTAL
        : ScrollMode.VERTICAL
    let spread: number = SpreadMode.NONE
    if (!scrolled) {
      if (this.settings.multipleColumns) {
        const el = this.opts.container
        const first = this.viewer.getPageView(0) as any
        const ratio = first?.viewport ? first.viewport.width / first.viewport.height : 0.75
        if (ratio < 1 && el.clientWidth / Math.max(1, el.clientHeight) > 1.25) spread = SpreadMode.ODD
      }
    }
    if (this.viewer.spreadMode !== spread) this.viewer.spreadMode = spread
    this.scroller.classList.toggle('paginated', !scrolled)
  }

  private applyTheme(): void {
    const el = this.opts.container
    for (const cls of [...el.classList]) if (cls.startsWith('pdf-tint-')) el.classList.remove(cls)
    el.classList.add(`pdf-tint-${this.theme.pdfTint}`)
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
      const text = selection.toString().replace(/\s+/g, ' ').trim()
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
    const text = selection.toString().replace(/\s+/g, ' ').trim()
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
    if (!this.pdf || this.destroyed) return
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
      place: String(this.place),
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
    const page = parseInt(location, 10)
    if (page >= 1 && this.pdf && page <= this.pdf.numPages) {
      this.place = page
      this.viewer.currentPageNumber = page
      if (this.settings.scrolled) this.viewer.scrollPageIntoView({ pageNumber: page })
    }
  }

  async goToToc(item: TocItem): Promise<void> {
    if (item.target) await this.goTo(item.target)
  }

  async goToPage(page: number): Promise<void> {
    await this.goTo(String(page))
  }

  visibleText(): string {
    const pages = [this.currentPage]
    if (!this.settings.scrolled && this.viewer.spreadMode === SpreadMode.ODD) pages.push(this.currentPage + 1)
    return pages.map((n) => this.textCache.get(n) ?? '').join(' ').trim()
  }

  /** Make sure the text of the visible pages is cached (for visibleText). */
  async prepareVisibleText(): Promise<void> {
    if (!this.pdf) return
    const n = this.currentPage
    for (const p of [n, n + 1]) if (p <= this.pdf.numPages) await this.pageText(p).catch(() => '')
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
    if (prev.scrollMode !== settings.scrollMode || prev.multipleColumns !== settings.multipleColumns) {
      const place = this.place
      this.applyModes()
      if (prev.scrollMode !== settings.scrollMode) {
        this.setScale(defaultScale(settings))
      } else if (!settings.scrolled) {
        this.setScale(this.scaleValue)
      }
      this.place = place
      this.viewer.currentPageNumber = place
      this.emitRelocation()
    }
  }

  setScale(value: string): void {
    if (!this.viewer) return
    this.scaleValue = value
    this.viewer.currentScaleValue = value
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

  get scalePercent(): number {
    return Math.round((this.viewer?.currentScale ?? 1) * 100)
  }

  /** True if the current page overflows the viewport (zoomed in). */
  get overflows(): boolean {
    return this.scroller.scrollHeight > this.scroller.clientHeight + 4
  }

  canScrollFurther(direction: 1 | -1): boolean {
    const s = this.scroller
    return direction > 0 ? s.scrollTop + s.clientHeight < s.scrollHeight - 2 : s.scrollTop > 2
  }

  resize(): void {
    if (!this.viewer || !this.pdf) return
    if (!this.settings.scrolled && this.settings.multipleColumns) {
      const { place } = this
      const spread = this.viewer.spreadMode
      this.applyModes()
      if (this.viewer.spreadMode !== spread) {
        this.place = place
        this.viewer.currentPageNumber = place
        this.emitRelocation()
      }
    }
    if (['auto', 'page-fit', 'page-width', 'page-actual'].includes(this.scaleValue)) {
      this.viewer.currentScaleValue = this.scaleValue
    }
    this.viewer.update()
  }

  // ----------------------------------------------------------------- search

  private async pageText(n: number): Promise<string> {
    const cached = this.textCache.get(n)
    if (cached !== undefined) return cached
    const page = await this.pdf!.getPage(n)
    const content = await page.getTextContent()
    const text = content.items
      .map((it: any) => ('str' in it ? it.str + (it.hasEOL ? '\n' : '') : ''))
      .join('')
      .replace(/\s+/g, ' ')
    this.textCache.set(n, text)
    return text
  }

  async search(query: string, onResults: (results: SearchResult[]) => void, signal: AbortSignal): Promise<number> {
    let unread = 0
    if (!query.trim() || !this.pdf) return unread
    const results: SearchResult[] = []
    // (pdf.js marks the words on the page, and compares their characters as they are: Chinese is
    // looked for in one set, then in the other)
    const spellings = await bothSpellings(query)
    for (let n = 1; n <= this.pdf.numPages; n++) {
      if (signal.aborted || this.destroyed) return unread
      let text: string
      try {
        text = await this.pageText(n)
      } catch (err) {
        console.warn('search: could not read page', n, err)
        unread++
        continue
      }
      for (const words of spellings) {
        let after = 0
        let nth = 0
        for (const [start, end] of placesOf(text, words)) {
          // (as pdf.js counts them, which marks the nth: one within another is none)
          if (start < after) continue
          after = end
          results.push({
            id: words === query ? `${n}:${nth}` : `${n}:${nth}:${words}`,
            location: String(n),
            ...excerptOf(text, start, end),
            words,
            chapter: this.chapterFor(n)?.label,
            page: n
          })
          nth++
        }
      }
      if (n % 10 === 0 || n === this.pdf.numPages) onResults([...results])
      if (results.length >= 1000) break
    }
    onResults([...results])
    return unread
  }

  async showSearchResult(result: SearchResult, query: string): Promise<void> {
    const page = parseInt(result.location, 10)
    const nth = Number(result.id.split(':')[1] ?? 0)
    await this.goTo(String(page))
    const token = ++this.findToken
    const find = (type: '' | 'again'): Promise<void> => {
      const settled = this.waitForFindUpdate()
      this.eventBus.dispatch('find', {
        source: this,
        type,
        query: result.words ?? query,
        caseSensitive: false,
        entireWord: false,
        highlightAll: true,
        findPrevious: false,
        matchDiacritics: false
      })
      return settled
    }
    await find('')
    // Step to the n-th match on that page, one find at a time (pdf.js
    // only supports a single pending search step).
    for (let i = 0; i < nth && token === this.findToken && !this.destroyed; i++) {
      await find('again')
    }
  }

  private findToken = 0

  private waitForFindUpdate(): Promise<void> {
    return new Promise((resolve) => {
      const finish = (): void => {
        clearTimeout(timer)
        this.eventBus.off('updatefindcontrolstate', onState)
        resolve()
      }
      // FindState.PENDING means pdf.js is still extracting page text.
      const onState = (e: { state: number }): void => {
        if (e.state !== FindState.PENDING) finish()
      }
      const timer = setTimeout(finish, 2000)
      this.eventBus.on('updatefindcontrolstate', onState)
    })
  }

  clearSearchHighlight(): void {
    this.eventBus?.dispatch('findbarclose', { source: this })
  }

  // -------------------------------------------------------------- bookmarks

  async currentBookmark(): Promise<BookmarkSnapshot | null> {
    if (!this.pdf) return null
    const page = this.place
    let excerpt = ''
    try {
      excerpt = (await this.pageText(page)).trim().slice(0, 140)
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
    this.resizeObserver?.disconnect()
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
