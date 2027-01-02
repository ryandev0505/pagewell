import { Book, EpubCFI, Rendition } from 'epubjs'
import type Contents from 'epubjs/types/contents'
import type Section from 'epubjs/types/section'
import type { NavItem } from 'epubjs/types/navigation'
import type { Annotation, Bookmark, PageCounts } from '@shared/types'
import {
  estimateCharsPerPage,
  LOCATIONS_VERSION,
  locationCountsBySection,
  LONGEST_COUNTED,
  PAGE_COUNTS_VERSION,
  PageEstimator,
  paginationKey,
  progressReckoned,
  rememberedPageCounts,
  rememberPageCounts,
  savedChapterStarts,
  savedPageCounts
} from '../pages'
import { scriptLang } from '@shared/language'
import { isGeneratedGutenbergCover } from '../../lib/covers'
import { linkTarget, openEpub } from '../../lib/epub-files'
import { keepDom } from '../../lib/keep-dom'
import {
  Convert,
  convertDocument,
  cornerQuotes,
  curlyQuotes,
  endsWithFullStops,
  formForSearch,
  hasHan,
  horizontalMarkup,
  loadDisplayConverter,
  withNames,
  tidyDocumentSpaces,
  verticalMarkup
} from '../chinese'
import { applyEpubPatches, layOutText, nextFrameOrSoon, READER_STYLE_ID as STYLE_ID } from './epub-patches'
import { isLockedEpub, LOCKED_BOOK } from '@shared/drm'
import { aroundRange, copyWords, selectedText, selectWholeWords } from './text-ranges'
import { holdDocumentDashes } from './dashes'
import { Hyphenator, hyphenateDocument, loadHyphenator, stripSoftHyphens } from './hyphenation'
import { apostropheFont, bookApostrophes, showApostrophes, takenText, wideInPublishedFonts } from '../apostrophes'
import { FixedPageManager } from './fixed-pages'
import { InkPictures } from './ink-pictures'
import { BookPeople, nameCss } from './book-people'
import { chapterStartAt, chapterStartFrom, DrawnThing, firstDrawn, leftAtTheEnd, PICTURES, sectionPage, targetIn } from './chapter-starts'
import { lendFonts } from './lent-fonts'
import { linkKind, markedLine, markNoteLinks, noteContent, noteElement, NoteNode } from './notes'
import { cfiOfLetter, placeOfCfi, rangeOf } from './reader-place'
import { ShownText } from './search-text'
import { placeMarks } from './placing'
import { drawing, loadBlanks, neverSeen } from './stand-in'
import { type ChapterText, pointAt } from './quotes'
import type { Listed } from './story-parts'
import { Unseen } from './unseen'
import { scaleTypeSizes } from './type-sizes'
import {
  bookFontCss,
  buildEpubCss,
  buildFixedCss,
  EngineSettings,
  fontChoice,
  fontCss,
  hasCaption,
  IMAGE_PAGE_CLASS,
  isImagePage,
  markStyle,
  MIN_SPREAD_WIDTH,
  NOTICE_PAD_CLASS,
  PAGE_HEIGHT_VAR,
  PICTURE_CAPTION_CLASS,
  singleLine,
  ThemeColors,
  withApostrophes,
  withMoreLetters
} from '../themes'
import { CREDIT_ATTR, HEADING_ATTR, markUnindented, prepareChineseChapter } from '../chinese-paragraphs'
import { type Headings, pickHeadings, type TextHeading, textHeadings } from '../text-headings'
import { markPage } from '../page-marks'
import { followFinger } from '../touch'
import type { PeopleIndex, Place } from '../people/types'
import { PG_LICENCE_TITLE } from '../../lib/txt'
import type {
  BookMetadata,
  BookmarkSnapshot,
  EngineEvents,
  Placed,
  PlaceRequest,
  ReaderEngine,
  Relocation,
  SearchResult,
  SelectionInfo,
  TocItem
} from './types'

applyEpubPatches()

const CHARS_PER_LOCATION = 1024
/**
 * A chapter with the structure it has on the page. epub.js gives the frame its markup to read as
 * HTML, and that puts a body in a table that has none, ends a paragraph where a block starts, and
 * drops the line break that starts a <pre>: a CFI of the page leads elsewhere in the XML.
 */
const asOnThePage = (doc: Document): Document => keepDom(new DOMParser().parseFromString(new XMLSerializer().serializeToString(doc), 'text/html'))
/** What a chapter has when that structure may be another than its own (most have none of it). */
const OTHERWISE_ON_THE_PAGE = 'table, pre, p :is(address, article, aside, blockquote, div, dl, figure, footer, form, h1, h2, h3, h4, h5, h6, header, hr, nav, ol, p, section, ul)'
/** The background page count waits this long after the pages in view move (a turn, a jump). */
const PAUSE_AFTER_TURN_MS = 1000
/** How long after the reader has turned a page it may still be told of (readerMoving). */
const READER_MOVE_MS = 1500
/** How long the pages told of may still be those the reader left for others (untold). */
const GOING_MS = 3000
/** How long after one notch of the wheel another is still the same scroll. */
const NOTCHES_APART_MS = 300
/** How long a change of settings may take before the next is applied all the same. */
const APPLY_LIMIT_MS = 10_000
/** How often what is counted so far is saved, so a window closed halfway resumes from it. */
const PAGE_COUNTS_SAVE_MS = 10_000
/** How long it may take to find where a book's story ends, as it opens, before its page numbers are told all the same. */
const STORY_END_LIMIT_MS = 10_000
const XML_NS = 'http://www.w3.org/XML/1998/namespace'

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyRendition = Rendition & { manager?: any; _layout?: any; location?: any }

/** The JSZip archive epub.js opens a book's file into, as far as it is read here. */
interface JSZipLike {
  files: Record<string, unknown>
  file(name: string): { async(type: 'string'): Promise<string> } | null
}

interface EpubLocation {
  start: { cfi: string; href: string; index: number; displayed: { page: number; total: number } }
  end: { cfi: string; href: string; index: number; displayed: { page: number; total: number } }
  atStart?: boolean
  atEnd?: boolean
}

interface FlatToc {
  item: TocItem
  spineIndex: number
  /** where in its section a chapter starts, for chapters found inside a section */
  cfi?: string
}

/** What the reader goes to (epub.js' target), since when, and whether it has been shown. */
interface GoingTo {
  target: string
  since: number
  shown?: boolean
}

/** A section as a rendition lays it out, in a frame of its own. */
interface LaidOutView {
  section?: Section
  contents?: Contents
  /** the marks drawn on the chapter; the reader's highlights have an id */
  highlights?: Record<string, DrawnMark>
  underlines?: Record<string, DrawnMark>
}

interface DrawnMark {
  mark?: { range?: Range | null; data?: { id?: string } }
}

/** A chapter heading found in the text of a book whose contents don't list its chapters. */
interface FoundChapter {
  label: string
  /** where its contents entry goes: the heading's id (a marked paragraph), or the CFI of its first letter */
  href: string
  spineIndex: number
  cfi: string
}

export interface EpubEngineOptions {
  data: ArrayBuffer
  container: HTMLElement
  events: EngineEvents
  settings: EngineSettings
  theme: ThemeColors
  initialLocation?: string
  /** how far the book was read there */
  initialProgress?: number
  cachedLocations?: string
  /** the book's pages counted in the layouts it was read in before (BookData.pageCounts) */
  cachedPageCounts?: PageCounts[]
  /** Hint for page estimation; detected from the book language when omitted. */
  cjk?: boolean
  /** the publisher set the book in vertical lines, its pages turning right to left */
  verticalBook?: boolean
  /** every page of the book is drawn at a fixed size (rendition:layout pre-paginated) */
  fixedLayout?: boolean
  /** fixed pages: which way they turn (the reader's choice, or what the book says) */
  rightToLeft?: boolean
  /** fixed pages shown one at a time, however wide the window (rendition:spread none) */
  onePage?: boolean
  /** fixed pages: how much larger than fits the window they were last drawn in this book */
  pageZoom?: number
  onPageZoom?: (zoom: number) => void
  /** what a chapter that can't be read says in its place */
  damaged?: string
}

/** How much larger than fits the window a fixed page can be drawn. */
const MOST_PAGE_ZOOM = 5

function stripHash(href: string): string {
  return href.split('#')[0]
}

function basename(href: string): string {
  let clean = stripHash(href)
  try {
    clean = decodeURIComponent(clean)
  } catch {
    // (a % that is only a %)
  }
  return clean.slice(clean.lastIndexOf('/') + 1)
}

/** The last text with something in it in a chapter, before an element when one is given. */
function lastTextBefore(doc: Document, marker?: Element): Text | null {
  const root = doc.body ?? doc.documentElement
  if (!root) return null
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let last: Text | null = null
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (marker && (marker.contains(node) || marker.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) break
    if (node.data.trim() && !node.parentElement?.closest('script, style')) last = node
  }
  return last
}

/**
 * epub.js's display(), except that it fails when a chapter cannot be loaded (a file the
 * book lists but does not hold): epub.js then only emits an error, and the promise it
 * returned never settles.
 */
function display(rendition: AnyRendition, target?: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const fail = (err: unknown): void => {
      rendition.off('displayerror', fail)
      reject(err)
    }
    rendition.on('displayerror', fail)
    rendition.display(target).then((value: unknown) => {
      rendition.off('displayerror', fail)
      resolve(value)
    }, fail)
  })
}

export class EpubEngine implements ReaderEngine {
  readonly kind = 'epub' as const
  private readonly opts: EpubEngineOptions
  private book!: Book
  private rendition: AnyRendition | null = null
  private settings: EngineSettings
  private theme: ThemeColors
  private toc: TocItem[] = []
  private flatToc: FlatToc[] = []
  private metadata: BookMetadata = {}
  /** soft-hyphen inserter for the book's language (Auto-hyphenation) */
  private hyphenator: Hyphenator | null = null
  private hyphenatorLoaded = false
  /** Simplified to Traditional (or Traditional to Simplified) for this book's pages, when the reader asked for it */
  private converter: Convert | null = null
  /** the one it is made of (withNames) */
  private converterOfText: Convert | null = null
  /** one-ink pictures as their ink alone, shown on light papers */
  private inkPictures = new InkPictures()
  private navItems: NavItem[] = []
  private annotations: Annotation[] = []
  private drawn = new Map<string, Annotation>()
  private searchMark: string | null = null
  private location: EpubLocation | null = null
  private estimator: PageEstimator | null = null
  private locationsReady = false
  /** a book too long to count its pages in the background (LONGEST_COUNTED), known once its locations are */
  private tooLong = false
  private destroyed = false
  private cjk = false
  /** a Chinese book (not Japanese or Korean) */
  private chinese = false
  /** a Project Gutenberg book, whose stylesheet is made for English text */
  private gutenberg = false
  /** a book whose text was wrapped at a fixed width: Project Gutenberg's, or one made from plain text (txt.ts) */
  private hardWrapped = false
  /** a Chinese book that ends its sentences with ． rather than 。, read once from its opening text (chinese.ts) */
  private fullStops = false
  /** the opening text of the book, by its length (sampleText) */
  private samples = new Map<number, Promise<string>>()
  /** chapters found in the text, when the book's contents don't list them */
  private foundChapters: FoundChapter[] = []
  /** where contents entries that point into the middle of a section start (href → CFI) */
  private anchorCfis = new Map<string, string>()
  /** still to be done: the anchors those point at looked up, and the chapters in the text found */
  private anchorsSought = true
  private chaptersSought = false
  private resizeObserver: ResizeObserver | null = null
  private resizeTimer: ReturnType<typeof setTimeout> | null = null
  private lastSize = ''
  /**
   * Where the reader is: the place they last turned or went to, as a CFI (a link's target until
   * it is shown). Every layout of the book after that (another size of type or of window, one
   * page or two, vertical lines) shows the page it is then on, and leaves it as it is: taking
   * the top of the new page instead moved the reader back a little at each change.
   */
  private place: string | null = null
  /** the reader has moved since the place was taken, or last shown again: the pages in view tell it anew */
  private moved = false
  /** the book is being shown at the place (laid out anew, gone to, opened), not yet in view there */
  private placing = false
  /** the scrolling view: how far down the window the place was drawn when the book was last shown at it */
  private placedAt: number | undefined
  private scrollTimer: ReturnType<typeof setTimeout> | null = null
  private cfiHelper = new EpubCFI()
  /**
   * Where the story ends, in a book that goes on past it (Project Gutenberg's licence): just
   * after its last character, and how far into the book that is, once the book is measured.
   */
  private storyEnd: { index: number; cfi: string; share?: number } | null = null
  /** it is still looked for, as the book opens */
  private seekingEnd = true
  /** the book's pages counted in the layouts it was read in (BookData.pageCounts), newest first */
  private pageCounts: PageCounts[]
  /** the counts taken from those for the layout in use, to check them against the chapters shown */
  private restored: { key: string; pages: number[] } | null = null
  /**
   * The page of its section each chapter that starts inside a section begins on, by its CFI,
   * in the layout `chapterStartsKey`: measured where the section is laid out (on the page
   * shown, or in the count), or saved with the counts. Worked out from its share of the
   * section's text instead, it could be a page or two off.
   */
  private chapterStarts = new Map<string, number>()
  private chapterStartsKey = ''
  /** changes whenever a start does: what was worked out from them (the contents) is out of date */
  private chapterStartsVersion = 0
  /**
   * The chapter starts (CFIs) that can't be measured in this layout: their target missing, or
   * nothing of them drawn where their section is laid out (hidden). Not looked for again in it,
   * on the page or in the count; no page is named for them.
   */
  private unmeasuredStarts = new Set<string>()
  /** the layout whose count is done, its sections and their chapters' starts gone through */
  private countDone: string | null = null

  constructor(opts: EpubEngineOptions) {
    this.opts = opts
    this.settings = opts.settings
    this.pageZoom = opts.pageZoom && opts.pageZoom > 1 ? Math.min(MOST_PAGE_ZOOM, opts.pageZoom) : 1
    this.theme = opts.theme
    this.pageCounts = rememberedPageCounts(opts.cachedPageCounts)
    this.blendMarks()
  }

  /**
   * The layer epub.js draws a chapter's marks on lies over the page: on a light page it
   * multiplies with it (reader.css), as each mark's pastel is made to (themes.ts markStyle).
   */
  private blendMarks(): void {
    this.opts.container.style.setProperty('--folio-mark-blend', this.theme.dark ? 'normal' : 'multiply')
  }

  // ------------------------------------------------------------------ setup

  async open(): Promise<void> {
    const { book, ready } = openEpub(this.opts.data)
    this.book = book
    await ready
    // A book locked by DRM opens, but its chapters are encrypted.
    if (await this.isLocked()) throw new Error(LOCKED_BOOK)
    const md = await this.book.loaded.metadata
    this.metadata = { title: md.title, author: md.creator, language: md.language }
    if (this.settings.hyphenate) await this.ensureHyphenator()
    await this.ensureConverter()
    this.cjk = this.opts.cjk ?? /^(zh|ja|ko)/i.test(md.language ?? '')
    this.chinese = this.cjk && !/^(ja|ko)/i.test(md.language ?? '')
    const identifier = String((md as { identifier?: string }).identifier ?? '')
    this.gutenberg = /gutenberg\.org/i.test(identifier)
    this.hardWrapped = this.gutenberg || identifier.startsWith('folio-txt-')
    if (this.cjk && !this.opts.fixedLayout) loadBlanks(this.readerCss())
    // A book made in vertical lines turns its pages right to left. Vertical pages are turned
    // here (ReaderApp), and its horizontal ones read left to right: epub.js lays both out as
    // it does any other book's.
    if (this.opts.verticalBook) (this.book as any).package.metadata.direction = 'ltr'
    if (this.opts.fixedLayout) (this.book as any).package.metadata.direction = this.opts.rightToLeft ? 'rtl' : 'ltr'
    // A Chinese chapter's paragraphs are split and its headings marked where epub.js loads
    // it, so the page, search and the locations all see the same markup.
    ;(this.book.spine as any).hooks.content.register((doc: Document) => {
      if (this.chinese) prepareChineseChapter(doc, this.hardWrapped, this.fullStops)
    })
    // Vertical text has to be in a chapter's markup before epub.js loads it (it reads
    // the writing mode once). The serialize hook runs on every render, for the visible
    // and the hidden pagination rendition alike, and leaves the cached chapter alone.
    // (It reads section.output, not its argument: an earlier hook of epub.js has already
    // replaced the resource URLs there.)
    ;(this.book.spine as any).hooks.serialize.register((_output: string, section: { output: string }) => {
      // a fixed page is drawn as its publisher made it
      if (this.opts.fixedLayout) return
      if (this.settings.vertical) section.output = verticalMarkup(section.output)
      // a book made in vertical lines, read in horizontal ones
      else if (this.opts.verticalBook) section.output = horizontalMarkup(section.output)
    })
    // A chapter whose file is damaged has a page that says so: with none there were no pages to
    // turn on from. (All else that reads it is told that it can't.)
    for (const section of ((this.book.spine as any).spineItems ?? []) as { render(request?: unknown): Promise<string> }[]) {
      const render = section.render.bind(section)
      section.render = (request) =>
        render(request).catch((err: unknown) => {
          console.warn('a chapter could not be read', err)
          return `<html xmlns="http://www.w3.org/1999/xhtml"><head><title></title></head><body><p>${this.opts.damaged ?? ''}</p></body></html>`
        })
    }
    // (read before a chapter is shown, which takes it: its chapters are read the same way)
    if (this.chinese) this.fullStops = endsWithFullStops(await this.sampleText())
    if (this.fullStops) {
      for (const section of this.readFirst ?? []) section.unload()
      this.readFirst?.clear()
    }
    const nav = await this.book.loaded.navigation
    this.navItems = nav.toc
    this.buildToc(nav.toc)

    if (this.opts.cachedLocations) {
      try {
        this.book.locations.load(this.opts.cachedLocations)
        this.onLocationsLoaded()
      } catch {
        // regenerate below
      }
    }

    // a Chinese book converted from plain text lists no chapters: find them in the text
    this.chaptersSought = this.chinese && this.flatToc.length <= 2
    await this.createRendition(this.placeFor(this.opts.initialLocation) ?? (await this.startOfText()))
    for (const section of this.readFirst ?? []) if (!this.onPage(section.index)) section.unload()
    this.readFirst = null
    void this.seekStoryEnd()
    // (these read whole chapters, for which the first page would wait)
    this.contentsKnown = this.firstPage().then(async () => {
      if (this.destroyed) return
      await Promise.all([this.locateAnchors(), this.chaptersSought ? this.findChapters() : undefined])
    })

    if (!this.locationsReady) {
      // Generating locations reads the whole book; do it after first paint.
      setTimeout(() => {
        if (this.destroyed) return
        this.book.locations
          .generate(CHARS_PER_LOCATION)
          .then(() => {
            if (this.destroyed) return
            this.onLocationsLoaded()
            this.opts.events.onLocationsReady?.(this.book.locations.save())
            this.emitRelocation()
          })
          .catch((err: unknown) => console.warn('locations.generate failed', err))
      }, 400)
    }

    this.opts.container.addEventListener('wheel', () => this.extendScroll(), { passive: true })
    this.heedMoves(this.opts.container)
    // (a scroll is heard here from wherever it comes: scroll events reach an ancestor that listens as they go down)
    this.opts.container.addEventListener('scroll', () => this.afterScroll(), { capture: true, passive: true })
    this.resizeObserver = new ResizeObserver(() => this.scheduleResize())
    this.resizeObserver.observe(this.opts.container)
  }

  /** resolves once the contents are as they stay: the chapters in the text found, and where entries into a file start */
  private contentsKnown: Promise<void> = Promise.resolve()

  /** Resolves once the book's first page has been drawn. */
  async firstPage(): Promise<void> {
    if (!this.location) await this.nextRelocation()
    await new Promise<void>((resolve) => nextFrameOrSoon(() => setTimeout(resolve)))
  }

  /**
   * The chapters read before the first page is shown, for what the book is and where it begins:
   * one of them is nearly always that page's, and is not read again for it. (None are kept after it.)
   */
  private readFirst: Set<Section> | null = new Set()

  private letGo(section: Section): void {
    if (this.readFirst) this.readFirst.add(section)
    else section.unload()
  }

  /** Whether the book is locked by DRM (drm.ts), from the files of its zip. */
  private async isLocked(): Promise<boolean> {
    const zip = (this.book as unknown as { archive?: { zip?: JSZipLike } }).archive?.zip
    if (!zip) return false
    const encryption = zip.file('META-INF/encryption.xml')
    return isLockedEpub(Object.keys(zip.files), encryption ? await encryption.async('string') : null)
  }

  /**
   * Where a book opens for the first time when its first page is the cover Project
   * Gutenberg draws for a book that has none (the title over coloured shapes): at its
   * text, past that placeholder and Project Gutenberg's notice, which stay in the book for
   * a reader who turns back. The library shows such a book in a cover of Pagewell's own.
   * A Chinese book from Project Gutenberg opens at its Chinese text whatever its cover (its
   * transcriber's, in English, as 封神演義's is), past a title page in English after the
   * notice (Feng Shen Yan Yi, by Xi Xing Lu). (Another book with a cover of its own opens on
   * it.)
   */
  private async startOfText(): Promise<string | undefined> {
    const [first, second, third] = ((this.book.spine as any).spineItems ?? []) as Section[]
    if (!this.gutenberg || !first || !second) return undefined
    const load = async (section: Section): Promise<Document> =>
      ((await section.load(this.book.load.bind(this.book))) as unknown as Element).ownerDocument
    try {
      const cover = await load(first)
      const picture = cover.querySelector('image, img')
      const path = picture?.getAttribute('xlink:href') ?? picture?.getAttribute('href') ?? picture?.getAttribute('src') ?? undefined
      // (the book is known to be Project Gutenberg's: its picture's name says the rest)
      if (!isImagePage(cover) || !(this.chinese || isGeneratedGutenbergCover('gutenberg.org', path))) return undefined
    } catch {
      return undefined
    } finally {
      this.letGo(first)
    }
    try {
      // the notice heads the first file of the text, and ends its page (themes.ts); a
      // Chinese book's credit lines (Produced by …) are set under it (chinese-paragraphs.ts)
      const doc = await load(second)
      const after = Array.from(doc.querySelectorAll(`#pg-header ~ :not([${CREDIT_ATTR}])`))
      const text = this.chinese ? after.find((el) => hasHan(el.textContent ?? '')) : after[0]
      if (text) return second.cfiFromElement(text)
      // (the notice, and nothing Chinese after it in its file: the text starts in the next; a
      // file without the notice is the text's, as a title page in Chinese is)
      return this.chinese && third && doc.getElementById('pg-header') ? third.href : second.href
    } catch {
      return second.href
    } finally {
      this.letGo(second)
    }
  }

  /**
   * Where the story of a book from Project Gutenberg ends: before its end marker ("*** END OF
   * THE PROJECT GUTENBERG EBOOK …", then 20-odd pages of licence; in a book made from its
   * plain text, the licence's chapter). A reader who gets there has read the book.
   */
  private async locateStoryEnd(): Promise<void> {
    const sections = ((this.book.spine as any).spineItems ?? []) as Section[]
    // (the chapters read here are let go again, as startOfText's are: epub.js keeps a chapter
    // it has loaded, with its document, until it is unloaded)
    const loaded = new Set<Section>()
    const load = async (section: Section): Promise<Document> => {
      loaded.add(section)
      return ((await section.load(this.book.load.bind(this.book))) as unknown as Element).ownerDocument
    }
    try {
      for (let i = sections.length - 1; i >= Math.max(1, sections.length - 3) && !this.destroyed; i--) {
        const doc = await load(sections[i])
        const marker =
          doc.querySelector('#pg-footer, #pg-end-separator, .pgfooter') ??
          Array.from(doc.querySelectorAll('h1, h2')).find((h) => (h.textContent ?? '').trim() === PG_LICENCE_TITLE)
        if (!marker) continue
        // the story's last character: before the marker in its file, or at the end of the one before
        let section = sections[i]
        let last = lastTextBefore(doc, marker)
        if (!last) {
          section = sections[i - 1]
          last = lastTextBefore(await load(section))
        }
        if (!last || this.destroyed) return
        const range = (last.ownerDocument ?? doc).createRange()
        range.setStart(last, last.data.trimEnd().length)
        this.storyEnd = { index: section.index, cfi: section.cfiFromRange(range) }
        return
      }
    } catch {
      // a chapter that doesn't load: the book ends where epub.js says it does
    } finally {
      for (const section of loaded) section.unload()
    }
  }

  /**
   * Finds where the story ends as the book opens. On that hang the number of its pages and how far it
   * is read: a book left at 76% was told of at 49%, a moment later at 76%, and the library kept the one
   * or the other. Until it is known, or takes too long, the page numbers are not told, and how far it
   * is read is reckoned; where the book is is told and kept as ever.
   */
  private async seekStoryEnd(): Promise<void> {
    const tell = (): void => {
      this.seekingEnd = false
      this.emitRelocation()
    }
    const late = setTimeout(tell, STORY_END_LIMIT_MS)
    await this.locateStoryEnd()
    clearTimeout(late)
    tell()
  }

  /**
   * How far the book is read, while it isn't known where its story ends: as far as it was where it was
   * left, and on or back from there by its text. Undefined where that tells too little, and once the
   * end is known.
   */
  private reckoned(place: string): number | undefined {
    const { initialLocation: left, initialProgress: was } = this.opts
    if (!this.seekingEnd || this.opts.fixedLayout || !was || !left || !this.locationsReady || !this.cfiHelper.isCfiString(left)) return undefined
    const [then, now] = [left, place].map((cfi) => this.book.locations.percentageFromCfi(cfi) ?? 0)
    return progressReckoned(was, then, now)
  }

  /** Whether the pages in view reach the end of the story (locateStoryEnd). */
  private storyEnded(loc: EpubLocation): boolean {
    const end = this.storyEnd
    if (!end) return false
    if (loc.end.index !== end.index) return loc.end.index > end.index
    try {
      return this.cfiHelper.compare(loc.end.cfi, end.cfi) >= 0
    } catch {
      return false
    }
  }

  /** Whether the pages in view start after the end of the story: the licence, read on. */
  private pastStory(loc: EpubLocation): boolean {
    const end = this.storyEnd
    if (!end) return false
    if (loc.start.index !== end.index) return loc.start.index > end.index
    try {
      return this.cfiHelper.compare(loc.start.cfi, end.cfi) > 0
    } catch {
      return false
    }
  }

  private onLocationsLoaded(): void {
    const cfis: string[] = JSON.parse(this.book.locations.save())
    const positions = cfis.map((cfi) => {
      try {
        return new EpubCFI(cfi).spinePos
      } catch {
        return -1
      }
    })
    const sections = (this.book.spine as any).spineItems?.length ?? (this.book.spine as any).length ?? 0
    this.estimator = new PageEstimator(locationCountsBySection(positions, sections), CHARS_PER_LOCATION)
    this.locationsReady = cfis.length > 0
    this.tooLong = cfis.length > LONGEST_COUNTED
  }

  /**
   * Whether the book's pages go uncounted: a book too long to count shows how far it is read,
   * always, even when every chapter's pages happen to be known (each measured as it was
   * shown, or a count saved before): its page numbers would come and go with them.
   */
  private uncounted(): boolean {
    return this.tooLong
  }

  private buildToc(items: NavItem[]): void {
    let counter = 0
    const convert = (list: NavItem[], level: number): TocItem[] =>
      list.map((nav) => {
        const item: TocItem = {
          id: nav.id || `toc-${counter++}`,
          label: this.shownText((nav.label ?? '').replace(/\s+/g, ' ').trim()),
          target: nav.href,
          level,
          children: convert(nav.subitems ?? [], level + 1)
        }
        this.flatToc.push({ item, spineIndex: this.spineIndexOf(nav.href), cfi: this.anchorCfis.get(nav.href) })
        return item
      })
    this.flatToc = []
    this.toc = convert(items, 0)
    if (this.foundChapters.length) {
      // the chapters found in the text join the book's own entries (its title page, the
      // licence), all at the top level, in reading order
      for (const [i, found] of this.foundChapters.entries()) {
        const item: TocItem = { id: `folio-chapter-${i}`, label: this.shownText(found.label), target: found.href, level: 0, children: [] }
        this.flatToc.push({ item, spineIndex: found.spineIndex, cfi: found.cfi })
      }
      this.flatToc.sort((a, b) => this.compareEntries(a, b))
      for (const entry of this.flatToc) {
        entry.item.level = 0
        entry.item.children = []
      }
      this.toc = this.flatToc.map((entry) => entry.item)
    }
    // flatToc must be in reading order for chapter lookup
    this.flatToc.sort((a, b) => this.compareEntries(a, b))
  }

  /** Reading order of two contents entries: by section, then where in it they start. */
  private compareEntries(a: FlatToc, b: FlatToc): number {
    if (a.spineIndex !== b.spineIndex) return a.spineIndex - b.spineIndex
    if (!a.cfi || !b.cfi) return a.cfi ? 1 : b.cfi ? -1 : 0
    try {
      return this.cfiHelper.compare(a.cfi, b.cfi)
    } catch {
      return 0
    }
  }

  /**
   * Chapter headings in the text, for a book whose contents don't list its chapters: the
   * paragraphs marked as headings when their chapter loads (chinese-paragraphs.ts), with the
   * numbered headings text-headings.ts finds where no marked paragraph is (a heading run on
   * in a paragraph: 三國志演義's 第九十回); or for a book with fewer than two marked, the
   * headings that finds in the text (in markup, numbered, or by their look). Those change
   * nothing on the page: their entries go to their first letters.
   */
  private async findChapters(): Promise<void> {
    const sections = ((this.book.spine as any).spineItems ?? []) as Section[]
    const marked: FoundChapter[] = []
    const unmarked: FoundChapter[] = []
    const inText: Headings<FoundChapter> = { markup: [], numbered: [], alone: [] }
    for (const section of sections) {
      if (this.destroyed) return
      try {
        await section.load(this.book.load.bind(this.book))
      } catch {
        continue
      }
      const doc = (section as unknown as { document?: Document }).document
      if (!doc) continue
      const own = this.ownEntryIn(section.index, doc)
      const markedHere = Array.from(doc.querySelectorAll(`[${HEADING_ATTR}]`))
      for (const heading of markedHere) {
        const id = heading.getAttribute('id')
        const label = singleLine(heading.textContent ?? '')
        if (!id || !label || own(label, heading)) continue
        try {
          marked.push({ label, href: `${section.href}#${id}`, spineIndex: section.index, cfi: section.cfiFromElement(heading) })
        } catch {
          // a heading without a CFI can't be found again; leave it out
        }
      }
      const headings = textHeadings(doc, this.metadata.title ?? '')
      for (const kind of ['markup', 'numbered', 'alone'] as const) {
        for (const heading of headings[kind]) {
          const found = own(heading.label, heading.element) ? undefined : this.foundChapter(section, heading)
          if (found) inText[kind].push(found)
        }
      }
      // (one a marked paragraph holds, or names again, as some heading at the foot of the chapter before does)
      const words = (text: string): string => text.replace(/\s+/g, '')
      const markedWords = new Set(markedHere.map((el) => words(el.textContent ?? '')))
      for (const heading of headings.numbered) {
        if (markedHere.some((el) => el.contains(heading.node)) || markedWords.has(words(heading.label)) || own(heading.label, heading.element)) continue
        const found = this.foundChapter(section, heading)
        if (found) unmarked.push(found)
      }
      // (a chapter held in memory costs megabytes in a long Chinese book; the page shown has its own copy)
      section.unload()
    }
    if (this.destroyed) return
    this.chaptersSought = false
    const found = marked.length >= 2 ? [...marked, ...unmarked] : pickHeadings(inText)
    if (found.length < 2) {
      this.emitRelocation()
      return
    }
    this.foundChapters = found
    this.buildToc(this.navItems)
    this.updateTocPages()
    this.opts.events.onTocChanged?.(this.toc)
    this.emitRelocation()
  }

  /**
   * Whether a heading found in a section (its words, the paragraph it is) is one of the book's
   * own contents entries there: of the same words, or the paragraph that entry points at (or
   * at an anchor in). (An entry for a part points at all of it, and not at its headings.)
   */
  private ownEntryIn(spineIndex: number, doc: Document): (label: string, element: Element) => boolean {
    const words = (text: string): string => text.replace(/\s+/g, '')
    const own = this.flatToc.filter((entry) => entry.spineIndex === spineIndex)
    const labels = new Set(own.map((entry) => words(entry.item.label)))
    const targets = own.map((entry) => targetIn(doc, entry.item.target)).filter((el): el is Element => !!el)
    return (label, element) => labels.has(words(this.shownText(label))) || targets.some((el) => el === element || element.contains(el))
  }

  /** A heading found in a section's text as a chapter: its contents entry goes to its first letter. */
  private foundChapter(section: Section, heading: TextHeading): FoundChapter | undefined {
    try {
      const range = heading.node.ownerDocument.createRange()
      range.setStart(heading.node, heading.offset)
      const cfi = section.cfiFromRange(range)
      return { label: heading.label, href: cfi, spineIndex: section.index, cfi }
    } catch {
      // a heading without a CFI can't be found again; leave it out
      return undefined
    }
  }

  /**
   * Where each contents entry starts in a section that holds more than one of them (as
   * Project Gutenberg's longer books do): the CFI of the element its link points at.
   * Without it, every chapter in the file would seem to start at the file's first page.
   */
  private async locateAnchors(): Promise<void> {
    const bySection = new Map<number, NavItem[]>()
    const visit = (list: NavItem[]): void => {
      for (const nav of list) {
        const index = this.spineIndexOf(nav.href)
        if (index >= 0) bySection.set(index, [...(bySection.get(index) ?? []), nav])
        visit(nav.subitems ?? [])
      }
    }
    visit(this.navItems)
    const sections = ((this.book.spine as any).spineItems ?? []) as Section[]
    const shared = [...bySection.values()].some((navs) => navs.length > 1)
    for (const [index, navs] of bySection) {
      if (this.destroyed) return
      const section = sections[index]
      if (navs.length < 2 || !section) continue
      let doc: Document
      try {
        // the loaded chapter's root element (the section's own document can be unloaded meanwhile)
        doc = ((await section.load(this.book.load.bind(this.book))) as unknown as Element).ownerDocument
      } catch {
        continue
      }
      for (const nav of navs) {
        const target = targetIn(doc, nav.href)
        if (!target) continue
        try {
          this.anchorCfis.set(nav.href, section.cfiFromElement(target))
        } catch {
          // an anchor without a CFI starts with its section, as before
        }
      }
      section.unload()
    }
    if (this.destroyed) return
    this.anchorsSought = false
    if (!this.anchorCfis.size) {
      if (shared) this.emitRelocation()
      return
    }
    this.buildToc(this.navItems)
    this.updateTocPages()
    this.opts.events.onTocChanged?.(this.toc)
    this.emitRelocation()
  }

  private spineIndexOf(href: string): number {
    const spine = this.book.spine as any
    const direct = spine.get(stripHash(href)) as Section | null
    if (direct) return direct.index
    const name = basename(href)
    const items: Section[] = spine.spineItems ?? []
    const found = items.find((s) => basename(s.href) === name)
    return found ? found.index : -1
  }

  private async createRendition(target?: string): Promise<void> {
    this.place = target ?? null
    this.moved = false
    this.placing = true
    const scrolled = this.settings.scrolled
    const spread = this.settings.multipleColumns && !this.opts.onePage ? 'auto' : 'none'
    const minSpreadWidth = MIN_SPREAD_WIDTH
    // Each Rendition registers a hook on the book's shared spine and never
    // removes it; drop hooks left behind by renditions destroyed earlier.
    const spineHooks = this.spineContentHooks()
    if (!this.baselineSpineHooks) this.baselineSpineHooks = [...spineHooks.hooks]
    spineHooks.hooks = [...this.baselineSpineHooks]
    const rendition = this.book.renderTo(this.opts.container, {
      width: '100%',
      height: '100%',
      flow: scrolled ? 'scrolled' : 'paginated',
      manager: this.opts.fixedLayout ? FixedPageManager : scrolled ? 'continuous' : 'default',
      spread,
      minSpreadWidth,
      allowScriptedContent: false,
      // (for FixedPageManager)
      zoom: this.pageZoom
    } as any) as AnyRendition
    this.rendition = rendition
    if (!this.location) this.beginAtOnce(rendition)

    // epub.js lays the book out again by itself when the window changes size, and shows the
    // top of the page it had, unless it is given a place to show
    const laidOut = rendition as unknown as { onResized(size: unknown, cfi?: string): void }
    const onResized = laidOut.onResized.bind(rendition)
    laidOut.onResized = (size) => onResized(size, this.placeToShow())

    rendition.hooks.content.register((contents: Contents) => this.prepareContents(contents))
    rendition.on('relocated', (loc: EpubLocation) => {
      this.names?.moved()
      this.location = loc
      if (this.goingTo && this.hasGone(this.goingTo)) this.goingTo = undefined
      this.place = this.placeOn(loc)
      this.movedAt = Date.now()
      this.emitRelocation()
    })
    rendition.on('selected', (cfiRange: string, contents: Contents) => this.handleSelected(cfiRange, contents))
    rendition.on('keydown', (e: KeyboardEvent) => this.opts.events.onKey(e))
    rendition.on('mousedown', () => this.opts.events.onContentMouseDown())
    rendition.on('mousemove', (e: MouseEvent) => this.opts.events.onActivity(e))

    try {
      await display(rendition, target || undefined)
      // The window changed size meanwhile: epub.js took the chapter away, and shows a place
      // again only once it has shown one. (While it goes on changing, it is left to
      // ensureDisplayed, once the size has settled.)
      for (let again = 0; again < 10 && this.rendition === rendition && !this.destroyed && !rendition.manager?.views?.length; again++) {
        await display(rendition, this.placeToShow())
      }
    } catch (err) {
      console.warn('display(target) failed, falling back to start', err)
      this.place = null
      await display(rendition)
    }
    this.drawAllAnnotations()

    if (this.settings.scrolled) {
      // In the continuous manager the first positioning happens before the
      // chapter iframe has grown to its full height; re-anchor once it has.
      // Not once the reader has moved: a scroll made meanwhile was put back.
      // (A new size of window shows the place meanwhile, as it is then.)
      await new Promise((r) => setTimeout(r, 350))
      if (target && this.rendition === rendition && !this.destroyed && !this.moved) {
        await rendition.display(this.placeToShow())
      }
      this.extendScroll(true)
    }
  }

  /**
   * epub.js takes each step of showing a book at a frame of its own, and there are four before it
   * begins with the first page: 50 ms of waiting. As a book opens, those after the first follow on
   * at once. (Not where its pages are made anew for other settings: their margins take a frame or
   * two to follow, and a page laid out before that was laid out again, and a turn made meanwhile lost.)
   */
  private beginAtOnce(rendition: AnyRendition): void {
    const { q } = rendition as unknown as { q: { tick(step: () => void): unknown } }
    const { tick } = q
    q.tick = (step) => void Promise.resolve().then(step)
    rendition.once('relocated', () => (q.tick = tick))
  }

  private extendTimer: ReturnType<typeof setTimeout> | null = null

  /**
   * In scrolling view epub.js only loads neighbouring chapters from scroll
   * events. When the view sits at the very end of what is loaded, wheel or
   * arrow input produces no scroll event, so ask the manager to fill its
   * buffer of chapters.
   */
  private extendScroll(force = false): void {
    if (!this.settings.scrolled || !this.rendition || this.extendTimer) return
    const el = this.opts.container.querySelector('.epub-container') as HTMLElement | null
    if (!el) return
    const atEdge = el.scrollTop + el.clientHeight >= el.scrollHeight - 4 || el.scrollTop <= 1
    if (!atEdge && !force) return
    this.extendTimer = setTimeout(() => {
      this.extendTimer = null
      try {
        void this.rendition?.manager?.check?.()
      } catch {
        // ignore
      }
    }, 60)
  }

  /** Scroll the continuous view by a pixel amount (keyboard arrows). */
  scrollBy(dy: number): void {
    this.moved = true
    this.scrolledByReader()
    const el = this.opts.container.querySelector('.epub-container') as HTMLElement | null
    el?.scrollBy({ top: dy })
    this.extendScroll()
  }

  /** The reader's style for a chapter: the type and colours of a book that reflows, the ground of a fixed page. */
  private readerCss(scrolled = this.settings.scrolled): string {
    const css = this.opts.fixedLayout
      ? buildFixedCss(this.theme)
      : buildEpubCss(this.settings, this.theme, scrolled, this.chineseParagraphs(), this.chinese) + nameCss(this.theme)
    // (a finger turns the pages: the browser, which would scroll, leaves it to the reader)
    return scrolled ? css : `${css}\n:root { touch-action: none; }`
  }

  /**
   * The reader's style as one chapter needs it: with its font's faces for other letters where
   * its text has some (themes.ts). Not in a Chinese, Japanese or Korean book, whose Greek
   * letters, † and № are its own face's, a character wide.
   */
  private chapterCss(doc: Document, css: string): string {
    if (this.opts.fixedLayout) return css
    lendFonts(doc, css)
    if (this.cjk && !this.settings.scrolled) loadBlanks(css)
    const text = doc.body?.textContent ?? ''
    if (this.chinese) return withApostrophes(css, text)
    return this.cjk ? css : withMoreLetters(css, text)
  }

  private prepareContents(contents: Contents): void {
    const doc = contents.document
    this.prepareChapter(doc, this.readerCss())
    this.listenTo(contents)
    // a fixed page is drawn as its publisher made it: none of the text is reset
    if (this.opts.fixedLayout) {
      this.reattachMarks(contents)
      return
    }
    if (!this.theme.dark) this.inkPictures.apply(doc)
    this.reattachMarks(contents)
    this.whenTypeSet(contents)
  }

  /**
   * A chapter's type and text as the page sets them, before it is laid out: for the page
   * shown, and for the hidden one its pages are counted on, which has to break its pages
   * where the page shown does (converted characters, tidied spaces and soft hyphens move
   * the breaks too).
   */
  private prepareChapter(doc: Document, css: string): void {
    let style = doc.getElementById(STYLE_ID) as HTMLStyleElement | null
    if (!style) {
      style = doc.createElement('style')
      style.id = STYLE_ID
      doc.head.appendChild(style)
    }
    style.textContent = this.chapterCss(doc, css)
    if (this.opts.fixedLayout) return
    scaleTypeSizes(doc, STYLE_ID)
    doc.documentElement.style.setProperty(PAGE_HEIGHT_VAR, `${this.opts.container.clientHeight}px`)
    const onePicture = isImagePage(doc)
    // (whether its few words are seen is told from the page laid out)
    if (onePicture) layOutText(doc)
    doc.documentElement.classList.toggle(IMAGE_PAGE_CLASS, onePicture)
    doc.documentElement.classList.toggle(PICTURE_CAPTION_CLASS, onePicture && hasCaption(doc))
    this.markPage(doc)
    markNoteLinks(doc)
    if (this.chineseParagraphs()) markUnindented(doc)
    // (before the quotation marks change: the boys’ book is no quotation)
    const apostrophes = this.chinese ? showApostrophes(doc) : []
    if (this.converter) {
      convertDocument(doc, this.converter)
      // ...with the quotation marks of the region whose characters it shows: “” in mainland
      // China, 「」 in Taiwan (vertical lines have corner brackets already)
      if (!this.settings.vertical) convertDocument(doc, this.settings.simplified ? curlyQuotes : cornerQuotes)
      // the page is now in the other characters: say so, for the fonts the browser falls back to
      const lang = scriptLang(this.settings.script)
      doc.documentElement.setAttribute('lang', lang)
      doc.documentElement.setAttributeNS(XML_NS, 'xml:lang', lang)
    }
    this.setApostrophes(doc, apostrophes)
    if (this.cjk) tidyDocumentSpaces(doc)
    if (this.settings.hyphenate && this.hyphenator) hyphenateDocument(doc, this.hyphenator)
    // a dash keeps to the word before it, as text in Latin letters is set (after the soft
    // hyphens go in: the word joiners it puts in are counted where they end up)
    if (!this.cjk) holdDocumentDashes(doc)
  }

  /**
   * The face for the apostrophes shown as ʼ (showApostrophes), put before the fonts of the
   * elements they are in and of no others. In horizontal lines a font that draws ’ narrow keeps
   * its own: a Latin font, or one the publisher names.
   */
  private setApostrophes(doc: Document, nodes: Text[]): void {
    const view = doc.defaultView
    if (!nodes.length || !view) return
    const { fontFamily, vertical } = this.settings
    const published = !fontCss(fontFamily)
    const wide = wideInPublishedFonts(doc)
    // (every element's fonts are read before any is set: an element inherits its parent's)
    const fontsOf = new Map<HTMLElement, string>()
    for (const { parentElement: el } of nodes) if (el && !fontsOf.has(el)) fontsOf.set(el, view.getComputedStyle(el).fontFamily)
    const shown = new Set<Element>()
    for (const [el, fonts] of fontsOf) {
      if (!vertical && !(published ? wide(fonts) : fontChoice(fontFamily).wideApostrophe)) continue
      shown.add(el)
      el.style.setProperty('font-family', apostropheFont(fonts), 'important')
    }
    for (const node of nodes) if (!node.parentElement || !shown.has(node.parentElement)) node.data = bookApostrophes(node.data)
  }

  /** What the reader's CSS can't tell of a chapter by itself, marked once it is laid out (page-marks.ts). */
  private markPage(doc: Document): void {
    const chosenFont = fontCss(this.settings.fontFamily, this.settings.script, this.chinese, this.settings.bitmapFree)
    markPage(doc, {
      language: this.metadata.language,
      chinese: this.chinese,
      cjk: this.cjk,
      script: this.settings.script,
      bookFont: chosenFont ? '' : bookFontCss(this.settings, this.chinese),
      lineSpacing: !!this.settings.lineSpacing,
      vertical: this.settings.vertical
    })
  }

  /** Asks to be told when a chapter is set in its type (epub-patches.ts), for what depends on where its text falls. */
  private whenTypeSet(contents: Contents): void {
    ;(contents as unknown as { onTypeSet?: () => void }).onTypeSet = () => this.startTextOnLeftPage(contents.document)
  }

  /**
   * With two pages side by side, the text after Project Gutenberg's notice starts on a
   * left page, the notice and its last line (a page of its own) filling the spread before
   * it. A notice that runs to two pages would leave the text on a right page, beside that
   * last line: a blank page then follows the line (themes.ts).
   */
  private startTextOnLeftPage(doc: Document): void {
    const text = doc.querySelector(`#pg-header ~ :not([${CREDIT_ATTR}])`)
    if (!text) return
    const root = doc.documentElement
    root.classList.remove(NOTICE_PAD_CLASS)
    const layout = this.rendition?._layout
    if (this.pagesAcross < 2 || !(layout?.width > 0)) return
    const page = Math.floor(text.getBoundingClientRect().left / (layout.width / 2))
    root.classList.toggle(NOTICE_PAD_CLASS, page % 2 === 1)
  }

  /** What the reader hears of a chapter: the wheel, the context menu, selections and links. */
  private listenTo(contents: Contents): void {
    const doc = contents.document
    this.names?.attend(contents)
    this.heedMoves(doc)
    doc.addEventListener(
      'wheel',
      (e) => {
        this.opts.events.onWheel(e)
        this.extendScroll()
      },
      { passive: false }
    )
    followFinger(doc, (e) => this.opts.events.onTouch(e))
    doc.addEventListener('contextmenu', (e) => this.handleContextMenu(e, contents))
    doc.addEventListener('copy', (e) => copyWords(e, doc))
    doc.addEventListener('mouseup', (e) => this.opts.events.onSideButton(e))
    selectWholeWords(doc)
    doc.addEventListener(
      'click',
      (e) => {
        const anchor = (e.target as Element)?.closest?.('a[href]') as HTMLAnchorElement | null
        if (!anchor) return
        const href = anchor.getAttribute('href') ?? ''
        if (/^(https?:|mailto:)/i.test(href)) {
          e.preventDefault()
          e.stopPropagation()
          // (an e-mail address opens the mail app; the main process allows only these two kinds)
          this.opts.events.onExternalLink(href)
        } else if (!/^[a-z][a-z0-9+.-]*:/i.test(href)) {
          // a link into the book: a note is shown here, anything else is gone to
          e.preventDefault()
          e.stopPropagation()
          // (a click with no count of presses is a key's: Enter on a focused link)
          void this.followLink(anchor, contents, e.detail === 0)
        }
      },
      true
    )
  }

  /**
   * Notes that the reader may move the pages by hand: with the wheel, the scroll bar, a selection,
   * a key. (Turning pages; the scrolling view tells by where the place is drawn, placeScrolled.)
   */
  private heedMoves(target: HTMLElement | Document): void {
    // (with Ctrl they change the size of the type)
    const heed = (e: Event): void => {
      if ((e as MouseEvent).ctrlKey) return
      this.moved = true
      this.moves++
    }
    for (const type of ['wheel', 'pointerdown', 'keydown']) target.addEventListener(type, heed, { capture: true, passive: true })
  }

  /** A link's target as epub.js takes it: the file's path from the package document, and the anchor. */
  private resolveLink(doc: Document, href: string): string | null {
    // epub.js gives each chapter a <base> with its path in the book
    return linkTarget(this.book, doc.querySelector('base')?.getAttribute('href') ?? '', href)
  }

  private async followLink(anchor: HTMLAnchorElement, contents: Contents, byKeyboard = false): Promise<void> {
    const target = this.resolveLink(contents.document, anchor.getAttribute('href') ?? '')
    if (!target) return
    const kind = linkKind(anchor)
    if (kind !== 'jump') {
      // (a note in another file is read from it first: the page can turn meanwhile, and its
      // mark is then elsewhere or gone, so the note is dropped rather than shown at it)
      const movedAt = this.movedAt
      const content = await this.noteAt(target, anchor, contents, kind === 'note').catch(() => null)
      if (this.destroyed || this.movedAt !== movedAt || !anchor.isConnected) return
      if (content) {
        // the mark and its line, in the window's coordinates
        const frame = (contents.window.frameElement as HTMLElement | null)?.getBoundingClientRect() ?? new DOMRect()
        const shown = (r: DOMRect): DOMRect => new DOMRect(frame.left + r.left, frame.top + r.top, r.width, r.height)
        const { line, flow } = markedLine(anchor)
        this.opts.events.onNote?.({ content, target, rect: shown(anchor.getBoundingClientRect()), line: shown(line), flow, byKeyboard })
        return
      }
    }
    const moves = ++this.moves
    const place = await this.leadsTo(target).catch(() => target)
    // (the reader has gone on to something else while its file was read)
    if (this.destroyed || this.moves !== moves) return
    this.opts.events.onLinkJump?.()
    await this.byReader(this.goToPlace(place))
  }

  /**
   * Where a link leads: to its anchor, or on to the next file when the anchor was left at the end
   * of its own. (Its file is read for that, and kept for the page it is shown on next.)
   */
  private async leadsTo(target: string): Promise<string> {
    const index = target.includes('#') ? this.spineIndexOf(target) : -1
    const sections = ((this.book.spine as any).spineItems ?? []) as Section[]
    if (index < 0) return target
    const doc = this.shownContents(index)?.document ?? ((await sections[index].load(this.book.load.bind(this.book))) as unknown as Element).ownerDocument
    const anchor = targetIn(doc, target)
    const next = anchor && leftAtTheEnd(anchor) ? sections.slice(index + 1).find((section) => section.linear) : undefined
    return next?.href ?? target
  }

  /** The note a link points at, ready to show, or null when it points at something else. */
  private async noteAt(target: string, anchor: Element, contents: Contents, sure: boolean): Promise<NoteNode[] | null> {
    const hash = target.indexOf('#')
    if (hash < 0) return null
    const here = (contents as unknown as { sectionIndex: number }).sectionIndex
    const section = hash > 0 ? ((this.book.spine as any).get(target.slice(0, hash)) as Section | null) : null
    const refId = anchor.getAttribute('id')
    if (!section || section.index === here) {
      // on the page's own chapter, whose text is already as it is shown
      const el = targetIn(contents.document, target)
      const note = el && noteElement(el, sure)
      return note ? noteContent(note, refId, (text) => takenText(contents.document, text)) : null
    }
    try {
      const doc = ((await section.load(this.book.load.bind(this.book))) as unknown as Element).ownerDocument
      const el = targetIn(doc, target)
      const note = el && noteElement(el, sure)
      return note ? noteContent(note, refId, (text) => this.shownText(text)) : null
    } finally {
      section.unload()
    }
  }

  /**
   * epub.js puts a chapter's marks back in (a render hook) before the content hook above
   * rewrites its text: converted characters, tidied spaces and soft hyphens replace the text
   * of the nodes the marks' ranges are in, which empties the ranges, so the marks vanish
   * after a resize, a change of type or a return to the chapter. Put them in again from
   * their CFIs, on the text as it now is.
   */
  private reattachMarks(contents: Contents): void {
    const rendition = this.rendition as any
    const view = rendition?.manager?.views?.all?.().find((v: any) => v.contents === contents)
    const store = rendition?.annotations
    if (!view || !store) return
    for (const hash of store._annotationsBySectionIndex?.[view.index] ?? []) {
      const annotation = store._annotations?.[hash]
      if (!annotation) continue
      try {
        annotation.detach(view)
        annotation.attach(view)
      } catch (err) {
        console.warn('Could not draw a mark again', annotation.cfiRange, err)
      }
    }
  }

  /**
   * Whether this book's paragraphs are set as a printed Chinese book sets them: a Chinese
   * book in a Chinese type style, or a Chinese book from Project Gutenberg, whose
   * stylesheet spaces paragraphs apart and indents them one character.
   */
  private chineseParagraphs(): boolean {
    return this.chinese && (this.settings.chineseStyle || this.gutenberg)
  }

  updateInjectedStyles(): void {
    const css = this.readerCss()
    const list = (this.rendition?.getContents() as unknown as Contents[]) ?? []
    for (const contents of list) {
      const style = contents.document?.getElementById(STYLE_ID)
      const own = style && this.chapterCss(contents.document, css)
      if (own && style.textContent !== own) style.textContent = own
      // a light paper shows one-ink pictures as ink: make them for a page that was dark
      if (contents.document && !this.theme.dark && !this.opts.fixedLayout) this.inkPictures.apply(contents.document)
    }
  }

  // --------------------------------------------------------------- location

  /**
   * The reader's place, to show the book at when it is laid out anew. (epub.js tells where a
   * page is a frame after it has shown it: settings that change before the first one is
   * placed, as when the text is found to be in Simplified characters, set the page again
   * where the book was opened.)
   */
  private placeToShow(): string | undefined {
    this.moved = false
    this.placing = true
    return this.place ?? this.location?.start.cfi ?? (this.rendition as any)?.location?.start?.cfi ?? undefined
  }

  /**
   * A place from outside, as epub.js can show it (placeOfCfi): a CFI naming only a chapter is
   * that chapter's start; one naming none is no place (undefined).
   */
  private placeFor(target: string | undefined): string | undefined {
    if (!target || !this.cfiHelper.isCfiString(target)) return target
    const place = placeOfCfi(target)
    if (typeof place === 'number') return ((this.book.spine as any).get(place) as Section | null)?.href
    return place ?? undefined
  }

  /** Goes to a place in the book: the reader's from now on, though the page begins before it. */
  private async goToPlace(to: string): Promise<void> {
    const target = this.placeFor(to)
    if (!target) throw new Error(`No such place in this book: ${to}`)
    const from = this.place
    this.moves++
    this.place = target
    this.moved = false
    this.placing = true
    try {
      await this.showGoneTo(target)
    } catch (err) {
      this.place = from
      throw err
    }
  }

  /** where the reader has gone, until that is told of: its chapter comes in first, and those around it */
  private goingTo: GoingTo | undefined

  /** Shows what the reader goes to. */
  private async showGoneTo(target: string): Promise<void> {
    const going: GoingTo = (this.goingTo = { target, since: Date.now() })
    try {
      await this.rendition?.display(target)
      going.shown = true
    } catch (err) {
      if (this.goingTo === going) this.goingTo = undefined
      throw err
    }
  }

  /** Whether the pages told of are those gone to, or later ones, and not those the reader left. */
  private hasGone({ target, since, shown }: GoingTo): boolean {
    // (one that can't be shown is not waited for: the reader goes on elsewhere)
    if (shown || Date.now() - since > GOING_MS) return true
    const place = this.placeShown(target)
    return !!place && this.inView(place)
  }

  /** Where the reader has gone and the pages have not, or not been told of: a window closed by then saves it. */
  untold(): Pick<Relocation, 'place' | 'progress'> | undefined {
    const target = this.goingTo?.target
    if (!target) return this.wentThrough ?? undefined
    const section = (this.book.spine as any).get(target) as Section | null
    if (!section) return undefined
    const named = this.cfiHelper.isCfiString(target) ? (cfiOfLetter(target) ?? target) : this.flatToc.find(({ item }) => item.target === target)?.cfi
    // (a chapter that isn't laid out yet has no letter to name: its body, which begins with the first)
    const place = this.placeShown(target) ?? named ?? `epubcfi(${section.cfiBase}!/4)`
    return { place, progress: this.reckoned(place) ?? this.progressAt(place, section.index) }
  }

  /** The reader's place once pages have come into view: the one they had, or where these begin. */
  private placeOn(loc: EpubLocation): string {
    if (this.settings.scrolled) return this.placeScrolled(loc)
    const place = this.place
    this.placing = false
    if (place && !this.moved) {
      const shown = this.placeShown(place)
      // (its chapter isn't in view yet: these are the pages before it)
      if (shown === undefined) return place
      if (shown) return shown
    } else if (place && this.inView(place)) {
      return place
    }
    this.moved = true
    return this.topOf(loc)
  }

  /**
   * The reader's place in the scrolling view: it stays while its first letter is where the book
   * was last shown at it (laid out anew, gone to, opened). Scrolled by anything at all (the
   * wheel, a key, the scroll bar, Narrator), the top of the view is the place: no list of the
   * ways a page can be scrolled decides it.
   */
  private placeScrolled(loc: EpubLocation): string {
    const place = this.place
    // (another change of settings waits: the page's margins are its already, and moved the text)
    if (place && this.wanted && !this.moved) return place
    if (place && this.placing) {
      // (once: a place whose chapter never comes into view must not stay put for good)
      this.placing = false
      const shown = this.placeShown(place)
      // (its chapter isn't in view yet: shown a moment later)
      if (shown === undefined) return place
      const at = shown ? this.screenTop(shown) : undefined
      if (shown && at !== undefined) {
        this.placedAt = at
        return shown
      }
    } else if (place && this.placedAt !== undefined && Math.abs((this.screenTop(place) ?? NaN) - this.placedAt) <= 2) {
      return place
    }
    const top = this.topOf(loc)
    // (until the chapter at the top is seen, the first line in view is no place to keep)
    this.placedAt = this.blankAtTop() ? undefined : this.screenTop(top)
    return top
  }

  /** Whether the chapter at the top of the scrolling view is blank yet: one scrolled back into is laid out again. */
  private blankAtTop(): boolean {
    const { container, views } = this.rendition!.manager
    const top = container.getBoundingClientRect().top
    const view = views.all().find(({ element }: { element: HTMLElement }) => element.getBoundingClientRect().bottom > top + 1)
    return !!view && (!view.contents || view.element.style.visibility === 'hidden')
  }

  /** How far down the window a place's first letter or picture is drawn; undefined when it isn't. */
  private screenTop(cfi: string): number | undefined {
    const contents = this.shownContents(this.sectionOf(cfi))
    const range = contents && rangeOf(contents, cfi)
    const node = range?.startContainer
    // (a picture that hasn't come in yet has its place, and no size)
    const picture = node && PICTURES.has((node as Element).localName) ? (node as Element) : undefined
    const box = picture ? picture.getClientRects()[0] : range && firstDrawn(range.startContainer, range.startOffset)?.box
    const frame = (contents?.window?.frameElement as HTMLElement | null | undefined)?.getBoundingClientRect()
    return box && frame ? frame.top + box.top : undefined
  }

  /**
   * The scrolling view was scrolled: once it is still, where it is is told again, unless the
   * place is still where it was shown. (epub.js tells it itself after most scrolls, but takes
   * the first one after a scroll of its own for that one.)
   */
  private afterScroll(): void {
    if (!this.settings.scrolled || this.destroyed) return
    if (this.scrollTimer) clearTimeout(this.scrollTimer)
    this.scrollTimer = setTimeout(() => {
      this.scrollTimer = null
      const place = this.place
      if (this.destroyed || this.placing || !place || !this.settings.scrolled) return
      const at = this.screenTop(place)
      if (at !== undefined && this.placedAt !== undefined && Math.abs(at - this.placedAt) <= 2) return
      void this.rendition?.reportLocation()
    }, 250)
  }

  /**
   * A place as a CFI of what the page draws there, a letter or a picture: an element's or a
   * link's is its first. Null when that isn't in view (a letter or a picture is the place
   * wherever it is), undefined when its chapter isn't.
   */
  private placeShown(target: string): string | null | undefined {
    const index = ((this.book.spine as any).get(target) as Section | null)?.index
    const contents = this.shownContents(index)
    if (index === undefined || !contents) return undefined
    const isCfi = this.cfiHelper.isCfiString(target)
    const letter = isCfi ? cfiOfLetter(target) : null
    // (one that points at nothing there, as a place saved in another edition can, is no place)
    if (letter) return rangeOf(contents, letter) ? letter : null
    const doc = contents.document
    if (this.opts.fixedLayout) return isCfi ? target : contents.cfiFromNode(doc.body)
    const node = isCfi ? rangeOf(contents, target)?.startContainer : targetIn(doc, target)
    // A picture stays the place, as a letter does, while the page is laid out anew: epub.js can
    // place the page for a width it has before the window's margins follow the window, and the
    // picture is pages away once they have (lineUpPage shows it again). (One that comes in late has
    // no size until then.) What an element or a link points at may be drawn on another page (an
    // empty anchor at the foot of the one before).
    if (isCfi && node && PICTURES.has((node as Element).localName)) return target
    const first = node && firstDrawn(node)
    if (!first) return null
    if (isCfi && first.node === node) return target
    // (a scrolled page is placed before its chapter has its height, and again after)
    if (!(this.settings.scrolled || this.drawnInView(first, index))) return null
    return this.cfiOfDrawn(contents, first)
  }

  /**
   * Where the pages in view begin: at their first letter, or at the picture of a page that has
   * no text (epub.js gives the text of the page after it).
   */
  private topOf(loc: EpubLocation): string {
    const { cfi, index } = loc.start
    const contents = this.shownContents(index)
    if (!contents) return cfi
    if (this.settings.scrolled) {
      // epub.js gives the start of a paragraph whose first lines have gone up out of view: a new
      // size or new type showed that start again, lines above where the reader was. (Past the last
      // line of a chapter, the first in view is the next one's.)
      const start = rangeOf(contents, cfi)
      const first = start && firstDrawn(start.startContainer, start.startOffset)
      const next = this.shownContents(index + 1)
      const letter =
        first?.letter !== undefined && this.drawnInView(first, index)
          ? cfi
          : ((start && this.firstLetterInView(contents, start.startContainer, start.startOffset, index)) ??
            (next && this.firstLetterInView(next, next.document.body, 0, index + 1)))
      const top = this.pictureAbove(contents, letter, index) ?? letter
      if (top) return top
    }
    if (this.inView(cfi)) return cfi
    const picture = Array.from(contents.document.querySelectorAll([...PICTURES].join())).find((node) =>
      this.drawnInView({ node }, index)
    )
    return picture ? this.cfiOfDrawn(contents, { node: picture }) : cfi
  }

  /**
   * The picture at the top of the scrolling view, above the first letter in it, when its own top is
   * nearer: opened at the letter, the book had scrolled on past a picture being looked at.
   */
  private pictureAbove(contents: Contents, letter: string | undefined, section: number): string | undefined {
    const top = (this.opts.container.querySelector('.epub-container') ?? this.opts.container).getBoundingClientRect().top
    const frame = (contents.window?.frameElement as HTMLElement | null)?.getBoundingClientRect()
    const below = letter ? (this.screenTop(letter) ?? top) - top : Infinity
    if (!frame || below <= 0) return undefined
    const node = Array.from(contents.document.querySelectorAll([...PICTURES].join())).find((picture) => {
      const box = picture.getBoundingClientRect()
      const at = frame.top - top
      // (one in the letter's own line, a character drawn as a picture, isn't above it)
      return Math.abs(at + box.top) < below && at + box.bottom <= below && this.drawnInView({ node: picture }, section)
    })
    return node && this.cfiOfDrawn(contents, { node })
  }

  /**
   * The CFI of the first letter in view at or after a point of a chapter, in the scrolling view.
   * Texts wholly above the view are passed over whole; at most a few hundred are looked at. In
   * the one the top of the view cuts through, the letter is found by halves: a paragraph of a
   * Chinese novel runs to thousands of them, a few milliseconds' worth one at a time. None once
   * a text or a letter is drawn below the view (a page that is all a picture, or a gap): every
   * letter of the texts after it was looked at, seconds' worth.
   */
  private firstLetterInView(contents: Contents, node: Node, offset: number, section: number): string | undefined {
    const doc = contents.document
    const frame = (contents.window?.frameElement as HTMLElement | null)?.getBoundingClientRect()
    const host = (this.opts.container.querySelector('.epub-container') ?? this.opts.container).getBoundingClientRect()
    if (!frame || !doc.body) return undefined
    const top = host.top - frame.top
    const bottom = host.bottom - frame.top
    const range = doc.createRange()
    // (a letter that draws nothing, a soft hyphen, counts as below: then a few more are looked at)
    const notAbove = (text: Node, at: number): boolean => {
      range.setStart(text, at)
      range.setEnd(text, at + 1)
      const box = range.getBoundingClientRect()
      return !box.height || box.bottom > top + 1
    }
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
    walker.currentNode = node
    let text: Node | null = node.nodeType === Node.TEXT_NODE ? node : walker.nextNode()
    for (let n = 0; text && n < 400; n++, text = walker.nextNode(), offset = 0) {
      range.selectNodeContents(text)
      const box = range.getBoundingClientRect()
      if (!box.height || box.bottom <= top) continue
      if (box.top >= bottom) return undefined
      const data = text.nodeValue ?? ''
      // letters go down the page in a text: the first one not above the view
      let from = text === node ? offset : 0
      for (let to = data.length; from < to; ) {
        const half = (from + to) >> 1
        if (notAbove(text, half)) to = half
        else from = half + 1
      }
      for (let at = from; at < data.length; at++) {
        if (!/[^\s\u00ad]/.test(data[at])) continue
        if (this.drawnInView({ node: text, letter: at }, section)) return this.cfiOfDrawn(contents, { node: text, letter: at })
        range.setStart(text, at)
        range.setEnd(text, at + 1)
        const letter = range.getBoundingClientRect()
        if (letter.height && letter.top >= bottom) return undefined
      }
    }
    return undefined
  }

  /** Whether what a CFI points at is on the pages in view. */
  private inView(cfi: string): boolean {
    const index = this.sectionOf(cfi)
    const contents = this.shownContents(index)
    if (!contents || this.opts.fixedLayout) return !!contents
    const range = rangeOf(contents, cfi)
    const first = range && firstDrawn(range.startContainer, range.startOffset)
    return !!first && this.drawnInView(first, index)
  }

  private drawnInView({ node, letter }: Pick<DrawnThing, 'node' | 'letter'>, section: number): boolean {
    const range = node.ownerDocument!.createRange()
    if (letter === undefined) range.selectNode(node)
    else {
      range.setStart(node, letter)
      range.setEnd(node, letter + 1)
    }
    return this.placeOfRange(range, section) === 0
  }

  private cfiOfDrawn(contents: Contents, { node, letter }: Pick<DrawnThing, 'node' | 'letter'>): string {
    if (letter === undefined) return contents.cfiFromNode(node)
    const range = node.ownerDocument!.createRange()
    range.setStart(node, letter)
    range.collapse(true)
    return contents.cfiFromRange(range)
  }

  /** The chapter of a section as it is shown, when it is. */
  private shownContents(section: number | undefined): Contents | undefined {
    const list = (this.rendition?.getContents() as unknown as Contents[]) ?? []
    return list.find((contents) => (contents as unknown as { sectionIndex: number }).sectionIndex === section)
  }

  /** The reader's place as a CFI; on the way to a link's target, where the pages in view begin. */
  private placeOr(loc: EpubLocation): string {
    return this.place && this.cfiHelper.isCfiString(this.place) ? this.place : loc.start.cfi
  }

  /** Whether a contents entry starts at or before a position (a section, and a CFI in it). */
  private startsBy(entry: FlatToc, spineIndex: number, cfi?: string): boolean {
    if (entry.spineIndex !== spineIndex) return entry.spineIndex < spineIndex
    if (!entry.cfi || !cfi) return !entry.cfi
    try {
      return this.cfiHelper.compare(entry.cfi, cfi) <= 0
    } catch {
      return true
    }
  }

  /** The chapter a position is in: the last contents entry that starts by it. */
  private chapterFor(spineIndex: number, cfi?: string): FlatToc | undefined {
    let found: FlatToc | undefined
    for (const entry of this.flatToc) {
      if (entry.spineIndex < 0) continue
      if (this.startsBy(entry, spineIndex, cfi)) found = entry
      else break
    }
    return found
  }

  /** Whether chapters may yet be found to start inside a section: how much of one is left isn't known till then. */
  private mayHoldChapters(section: number): boolean {
    return this.chaptersSought || (this.anchorsSought && this.flatToc.filter((entry) => entry.spineIndex === section).length > 1)
  }

  /** The chapter after a position's, when it starts later in the same section. */
  private nextChapterInSection(spineIndex: number, cfi: string): FlatToc | undefined {
    return this.flatToc.find((entry) => entry.spineIndex === spineIndex && entry.cfi && !this.startsBy(entry, spineIndex, cfi))
  }

  /**
   * Notes where the chapters that start inside a laid-out section begin in it: the page of
   * the section their first picture or letter is set on (chapter-starts.ts). `again`: those
   * known already are measured again, where the page shows them: a picture that loads late
   * moves what follows it. Whether any start changed. (Pages run down a section in vertical
   * lines; a book whose pages turn right to left is left without them.)
   */
  private measureChapterStarts(view: LaidOutView, layout: { pageWidth?: number; height?: number } | undefined, key: string, again = false): boolean {
    const index = view.section?.index
    const doc = view.contents?.document
    if (index === undefined || !doc || key !== this.chapterStartsKey) return false
    const vertical = this.settings.vertical
    if (!vertical && (this.book as any).package?.metadata?.direction === 'rtl') return false
    const size = vertical ? layout?.height : layout?.pageWidth
    if (!size || size <= 0) return false
    let changed = false
    for (const entry of this.flatToc) {
      if (entry.spineIndex !== index || !entry.cfi || this.unmeasuredStarts.has(entry.cfi)) continue
      if (!again && this.chapterStarts.has(entry.cfi)) continue
      // (a chapter found in the text starts at a letter, which its CFI names)
      const range = this.cfiHelper.isCfiString(entry.item.target) ? rangeOf(view.contents!, entry.item.target) : null
      const at = range ? chapterStartFrom(range.startContainer, range.startOffset, vertical) : chapterStartAt(doc, entry.item.target, vertical)
      const page = at !== undefined && at >= 0 ? sectionPage(at, size) : undefined
      if (page === undefined) this.unmeasuredStarts.add(entry.cfi)
      if (page === this.chapterStarts.get(entry.cfi)) continue
      if (page === undefined) this.chapterStarts.delete(entry.cfi)
      else this.chapterStarts.set(entry.cfi, page)
      changed = true
    }
    if (changed) this.chapterStartsVersion++
    return changed
  }

  /**
   * Whether a chapter that starts inside a section (in `index`, or in any) has no start
   * measured yet, nor is known not to be measurable: the count lays its section out for it.
   */
  private startsMissing(index?: number): boolean {
    return this.flatToc.some(
      (entry) =>
        !!entry.cfi &&
        (index === undefined || entry.spineIndex === index) &&
        entry.spineIndex >= 0 &&
        !this.chapterStarts.has(entry.cfi) &&
        !this.unmeasuredStarts.has(entry.cfi)
    )
  }

  /** The chapter starts of a section the count has laid out that it found nothing of: not looked for again. */
  private passStarts(index: number): void {
    for (const entry of this.flatToc) {
      if (entry.spineIndex === index && entry.cfi && !this.chapterStarts.has(entry.cfi)) this.unmeasuredStarts.add(entry.cfi)
    }
  }

  /**
   * The page a contents entry starts on: its section's first, or for a chapter starting
   * inside a section, the page its start is laid out on; not measured, none.
   */
  private entryPage(entry: FlatToc): number | undefined {
    if (!entry.cfi) return this.pageAt(entry.spineIndex)
    const start = this.chapterStarts.get(entry.cfi)
    return start === undefined || !this.estimator ? undefined : this.estimator.pagesBefore(entry.spineIndex) + start
  }

  /**
   * The page a position is on: its section's first page, or for a CFI inside a section,
   * as far into the section's pages as it is into the section's text. (A chapter's start is
   * measured instead: entryPage.)
   */
  private pageAt(spineIndex: number, cfi?: string): number | undefined {
    if (this.opts.fixedLayout) return spineIndex >= 0 ? spineIndex + 1 : undefined
    if (!this.estimator || spineIndex < 0) return undefined
    const first = this.estimator.pagesBefore(spineIndex) + 1
    if (!cfi || !this.locationsReady) return first
    const count = this.estimator.locationCount(spineIndex)
    if (!count) return first
    let location: number
    try {
      location = Number(this.book.locations.locationFromCfi(cfi))
    } catch {
      return first
    }
    if (!Number.isFinite(location) || location < 0) return first
    const pages = this.estimator.sectionPages(spineIndex)
    const share = Math.max(0, Math.min(1, (location - this.estimator.locationsBefore(spineIndex)) / count))
    return first + Math.min(pages - 1, Math.floor(share * pages))
  }

  private layoutGeometry(): { textWidth: number; textHeight: number; divisor: number } {
    const layout = this.rendition?._layout
    const width = this.opts.container.clientWidth
    const height = this.opts.container.clientHeight
    const divisor = layout?.divisor ?? 1
    const gap = layout?.gap ?? 0
    return {
      textWidth: Math.max(100, width / divisor - gap),
      textHeight: Math.max(100, (layout?.height ?? height) - 40),
      divisor
    }
  }

  /** How far the book is read at a place, 0 to 1; before its text is measured, by the chapter and how far `into` it that is. */
  private progressAt(cfi: string, chapter: number, into = 0): number {
    let progress = (chapter + into) / ((this.book.spine as any).spineItems?.length ?? 1)
    if (this.locationsReady) {
      progress = this.book.locations.percentageFromCfi(cfi) ?? 0
      // A book that goes on past its story (Project Gutenberg's licence) is read at the story's
      // end: 100% there, and its progress runs to it.
      const end = this.storyEnd
      if (end) end.share ??= this.book.locations.percentageFromCfi(end.cfi) ?? undefined
      if (end?.share) progress = progress / end.share
    }
    return Math.max(0, Math.min(1, progress))
  }

  private emitRelocation(): void {
    const loc = this.location
    if (!loc || this.destroyed) return
    const spineLength = (this.book.spine as any).spineItems?.length ?? 1
    const { page: pageOf, total: pagesOf } = loc.start.displayed
    const storyEnded = this.storyEnded(loc)
    const end = this.storyEnd
    const seeking = this.seekingEnd && !this.opts.fixedLayout
    const progress =
      loc.atEnd || storyEnded ? 1 : (this.reckoned(this.placeOr(loc)) ?? this.progressAt(loc.start.cfi, loc.start.index, pagesOf ? (pageOf - 1) / pagesOf : 0))
    // Turning pages, the spread is in the chapter whose heading is on it, if one starts
    // there (Project Gutenberg's longer books run chapters on in one file); scrolling, the
    // chapter at the top. A page before the first chapter that shows its heading is in it.
    const chapter =
      (this.settings.scrolled ? undefined : this.chapterFor(loc.end.index, loc.end.cfi)) ??
      this.chapterFor(loc.start.index, loc.start.cfi) ??
      this.chapterFor(loc.end.index, loc.end.cfi)
    const relocation: Relocation = {
      location: loc.start.cfi,
      place: this.placeOr(loc),
      progress,
      progressGuessed: (seeking || (!this.locationsReady && !this.opts.fixedLayout)) && !loc.atEnd && !storyEnded,
      chapterId: chapter?.item.id,
      chapterLabel: chapter?.item.label,
      atStart: !!loc.atStart,
      atEnd: !!loc.atEnd,
      storyEnded
    }

    if (this.opts.fixedLayout) {
      // each file of the book is a page: one in view, or two side by side
      const first = Math.min(loc.start.index, loc.end.index)
      const last = Math.max(loc.start.index, loc.end.index)
      relocation.pageLeft = first + 1
      if (last !== first) relocation.pageRight = last + 1
      relocation.totalPages = spineLength
      // (of pages drawn larger, only those in the window are told of: the last can be beside it)
      const manager = this.fixedPages
      const lastRead = ((this.book.spine as any).spineItems as Section[]).reduce((at, page, i) => (page.linear ? i : at), 0)
      if (this.pageZoom > 1) Object.assign(relocation, { atStart: first === 0, atEnd: last >= lastRead })
      if (manager?.goesOn(1)) relocation.atEnd = false
      if (manager?.goesOn(-1)) relocation.atStart = false
      // (most comics have no chapters, and so none to have pages left in)
      if (this.flatToc.length) {
        const next = this.flatToc.find((entry) => entry.spineIndex > last)
        relocation.pagesLeftInChapter = (next ? next.spineIndex : spineLength) - 1 - last
      }
      this.pagesNamed = true
      this.updateTocPages()
    } else if (this.settings.scrolled) {
      this.pagesNamed = false
      this.updateTocPages()
    } else {
      const sd = loc.start.displayed
      const ed = loc.end.displayed
      // the section's last page is the chapter's, unless another chapter starts in it
      const next = this.nextChapterInSection(loc.end.index, loc.end.cfi)
      if (loc.end.index === loc.start.index && ed?.total && !next && !this.mayHoldChapters(loc.end.index)) {
        relocation.pagesLeftInChapter = Math.max(0, ed.total - ed.page)
      }
      if (this.estimator) {
        const geom = this.layoutGeometry()
        const fontPx = 16 * (this.settings.fontSize / 100)
        const cpp = estimateCharsPerPage({
          textWidth: geom.textWidth,
          textHeight: geom.textHeight,
          fontPx,
          lineHeight: this.settings.lineSpacing,
          cjk: this.cjk
        })
        const key = this.layoutKey()
        // a layout the book was read in before has its pages counted already
        if (this.estimator.setLayout(cpp, key)) this.restorePageCounts(key)
        if (this.chapterStartsKey !== key) {
          this.chapterStartsKey = key
          this.chapterStarts = savedChapterStarts(this.pageCounts, key)
          this.unmeasuredStarts = new Set()
          this.chapterStartsVersion++
        }
        this.schedulePagination(key)
        if (sd?.total) {
          // a chapter shown with other pages than were saved for it: the counts are of another
          // edition of the book, or of another PC's fonts; this layout is counted again
          const saved = this.restored?.key === key ? this.restored.pages[loc.start.index] : 0
          if (saved && saved !== sd.total) this.recount(key)
          this.estimator.measure(loc.start.index, sd.total)
        }
        const before = this.estimator.pagesBefore(loc.start.index)
        relocation.pageLeft = before + (sd?.page ?? 1)
        if (geom.divisor > 1 && ed && loc.end.index === loc.start.index && ed.page !== sd.page) {
          relocation.pageRight = before + ed.page
        }
        // a book that goes on past its story counts the story's pages: its last is the book's
        // (the licence after it, read on, counts the book's)
        const shown = relocation.pageRight ?? relocation.pageLeft
        let total = this.estimator.total()
        if (end && !this.pastStory(loc)) {
          const storyPages = storyEnded ? shown : this.pageAt(end.index, end.cfi)
          if (storyPages !== undefined && shown <= storyPages) total = storyPages
        }
        if (seeking) relocation.pageGuessed = true
        else relocation.totalPages = Math.max(total, shown)
        // counted: every section measured, or the count for this layout done (a section that
        // won't render is passed over, and isn't waited for)
        relocation.pagesCounted = this.estimator.complete || (this.paginator?.key === key && this.paginator.done) || this.countDone === key
        if (!relocation.pagesCounted && !this.estimator.countedBefore(loc.start.index)) relocation.pageGuessed = true
        if (this.uncounted()) relocation.tooLongToCount = true
        this.pagesNamed = !!relocation.pagesCounted && !this.uncounted()
        // where the chapters starting inside the sections in view begin, as they are laid out now
        // (again at each move: a picture that loads late moves them, as it moves the page count)
        let startsMoved = false
        for (const view of (this.rendition?.manager?.views?.all?.() ?? []) as LaidOutView[]) {
          if (this.measureChapterStarts(view, this.rendition?._layout, key, true)) startsMoved = true
        }
        if (startsMoved && relocation.pagesCounted) this.savePageCounts(key)
        this.updateTocPages()
        // a chapter that ends inside this section: count up to the page the next one starts on,
        // where it is laid out (not known there, the chapter's pages left are not named)
        const start = next?.cfi ? this.chapterStarts.get(next.cfi) : undefined
        if (next && start !== undefined) {
          const nextPage = this.estimator.pagesBefore(next.spineIndex) + start
          relocation.pagesLeftInChapter = Math.max(0, nextPage - 1 - (relocation.pageRight ?? relocation.pageLeft))
        }
      }
    }
    this.progress = relocation.progress
    if (this.goingThrough) {
      this.wentThrough = relocation
      this.readerMovesUntil = Date.now() + READER_MOVE_MS
      return
    }
    this.opts.events.onRelocate(relocation)
    // (between two notches of the wheel the page rests, and is told of, but is still the reader's)
    if (!this.readerMoves) this.readerMovesUntil = this.scrolledAt + NOTCHES_APART_MS
  }

  /** how far the book is read at the place shown, 0 to 1 */
  private progress = 0

  /**
   * The pages of the layout shown are counted, so the contents and search name them: not
   * while they are counted (the book just opened, or in a new size of window or type), not
   * in a book too long to count, nor in the scrolling view, which counts none (pages.ts
   * namedPages, as the footer).
   */
  private pagesNamed = false

  /** what the contents' page numbers were last worked out from */
  private tocPagesFrom: { estimator: PageEstimator | null; version: number; toc: FlatToc[]; named: boolean; starts: number } | null = null

  /**
   * The page each contents entry starts on, worked out again only when the pages or the
   * entries have changed, not at every turn: each entry's page compares CFIs and finds its
   * location, and a long book has a hundred entries and more.
   */
  private updateTocPages(): void {
    const from = { estimator: this.estimator, version: this.estimator?.version ?? 0, toc: this.flatToc, named: this.pagesNamed, starts: this.chapterStartsVersion }
    const last = this.tocPagesFrom
    if (last && (['estimator', 'version', 'toc', 'named', 'starts'] as const).every((k) => last[k] === from[k])) return
    this.tocPagesFrom = from
    if (this.opts.fixedLayout) {
      for (const entry of this.flatToc) if (entry.spineIndex >= 0) entry.item.page = entry.spineIndex + 1
      return
    }
    if (!this.estimator) return
    for (const entry of this.flatToc) {
      // (pages not counted are not named: they would be estimates, which the count then moves)
      const page = this.pagesNamed ? this.entryPage(entry) : undefined
      if (page !== undefined) entry.item.page = page
      else delete entry.item.page
    }
  }

  // ------------------------------------------------------------- navigation

  getToc(): TocItem[] {
    return this.toc
  }

  getMetadata(): BookMetadata {
    return this.metadata
  }

  next(): void {
    this.turn('next')
  }

  prev(): void {
    this.turn('prev')
  }

  /**
   * Turns a page. Pages made a moment ago (one page or two, vertical lines, the scrolling view
   * chosen) can't be turned until epub.js has started them: a turn then threw, and was lost.
   * It is made once they have started, after the place is shown.
   */
  private turn(way: 'next' | 'prev'): void {
    this.movedAt = Date.now()
    this.moved = true
    this.moves++
    const rendition = this.rendition
    if (!rendition) return
    if (rendition.manager) {
      void this.byReader(rendition[way]())
      return
    }
    void rendition.started.then(() => {
      if (this.rendition === rendition && !this.destroyed) void this.byReader(rendition[way]())
    })
  }

  /** counts what the reader does to go somewhere, for what takes a while to see that it was the last */
  private moves = 0
  /** the reader's own moves on their way, and until when the last of them is waited for */
  private readerMoves = 0
  private readerMovesUntil = 0
  /** when the reader last scrolled the page */
  private scrolledAt = 0

  /**
   * Whether the reader has turned to another page, or gone to one, that hasn't been told of yet:
   * it is a moment after it is shown. (One that goes nowhere, at the end of the book, never is.)
   */
  get readerMoving(): boolean {
    return Date.now() < this.readerMovesUntil
  }

  /** The reader scrolls the page, with the wheel or the arrows: where to is told of once it rests. */
  scrolledByReader(): void {
    if (!this.settings.scrolled) return
    this.scrolledAt = Date.now()
    this.readerMovesUntil = this.scrolledAt + READER_MOVE_MS
  }

  private async byReader(move: Promise<unknown>): Promise<void> {
    this.readerMoves++
    this.readerMovesUntil = Date.now() + READER_MOVE_MS
    try {
      await move
    } finally {
      this.readerMoves--
    }
  }

  /** the reader is going to a page through those before it, and the last of these so far */
  private goingThrough = 0
  private wentThrough: Relocation | null = null

  /** A move that goes through other pages: only the one it ends at is told of (a voice reading aloud began at each). */
  private async throughPages(move: () => Promise<void>): Promise<void> {
    this.goingThrough++
    try {
      await this.byReader(move())
    } finally {
      this.goingThrough--
      const place = this.wentThrough
      if (place && !this.goingThrough && !this.destroyed) {
        this.wentThrough = null
        this.opts.events.onRelocate(place)
        this.readerMovesUntil = 0
      }
    }
  }

  async goTo(location: string): Promise<void> {
    await this.byReader(this.goToPlace(location))
  }

  async goToToc(item: TocItem): Promise<void> {
    try {
      await this.byReader(this.goToPlace(item.target))
    } catch {
      this.moved = true
      const index = this.spineIndexOf(item.target)
      if (index >= 0) await this.rendition?.display(index as unknown as string)
    }
  }

  /**
   * epub.js reports the new location in a requestAnimationFrame *after*
   * display()/next() resolve, so wait for the next "relocated" event.
   */
  private nextRelocation(): Promise<EpubLocation | null> {
    const rendition = this.rendition
    if (!rendition) return Promise.resolve(null)
    return new Promise((resolve) => {
      const done = (loc: EpubLocation | null): void => {
        clearTimeout(timer)
        rendition.off('relocated', onRelocated)
        resolve(loc)
      }
      const onRelocated = (loc: EpubLocation): void => done(loc)
      const timer = setTimeout(() => done(this.location), 1500)
      rendition.on('relocated', onRelocated)
    })
  }

  /** Total pages in the current layout, if known. */
  get totalPages(): number {
    if (this.opts.fixedLayout) return (this.book.spine as any).spineItems?.length ?? 0
    return this.estimator?.total() ?? 0
  }

  /** How many pages are in view side by side. */
  get pagesAcross(): number {
    return !this.settings.scrolled && !this.settings.vertical && this.rendition?._layout?.divisor > 1 ? 2 : 1
  }

  /** Whether the pages shown are set in vertical lines (they turn right to left). */
  get vertical(): boolean {
    return this.settings.vertical
  }

  async goToPage(page: number): Promise<void> {
    if (this.opts.fixedLayout) {
      const pages = (this.book.spine as any).spineItems as Section[]
      const item = pages[Math.max(0, Math.min(pages.length - 1, Math.round(page) - 1))]
      if (item) await this.byReader(this.goToPlace(item.href))
      return
    }
    await this.throughPages(() => this.stepToPage(page))
  }

  private async stepToPage(page: number): Promise<void> {
    const est = this.estimator
    const rendition = this.rendition
    if (!est || !rendition) return
    let section = 0
    while (section < est.sectionCount - 1 && est.pagesBefore(section + 1) < page) section++
    const items = (this.book.spine as any).spineItems as Section[]
    this.moved = true
    this.moves++
    let relocated = this.nextRelocation()
    await this.showGoneTo(items[section].href)
    let loc = await relocated
    if (this.settings.scrolled) return // chapter start is as precise as scrolling allows
    // step through the section until the requested page is on screen
    for (let i = 0; i < 400 && loc && this.rendition === rendition && !this.destroyed; i++) {
      if (loc.start.index !== section) break
      const right = est.pagesBefore(section) + loc.end.displayed.page
      if (page <= right || loc.atEnd || loc.end.displayed.page >= loc.end.displayed.total) break
      this.moved = true
      relocated = this.nextRelocation()
      await rendition.next()
      loc = await relocated
    }
  }

  /**
   * The book's very last page (End key). Neither the start of the last spine
   * item nor the last generated location is guaranteed to be on that page.
   */
  private async goToEnd(): Promise<void> {
    const rendition = this.rendition
    const items = (this.book.spine as any).spineItems as Section[]
    if (!rendition || !items.length) return
    // the 'relocated' payload has no atEnd; rendition.location (set in the same frame) does
    const atEnd = (): boolean => !!(rendition as unknown as { location?: { atEnd?: boolean } }).location?.atEnd
    this.moved = true
    const moves = ++this.moves
    let relocated = this.nextRelocation()
    await this.showGoneTo(items[items.length - 1].href)
    let loc = await relocated
    if (this.settings.scrolled) {
      // to the foot of it, wherever that is once the chapter, and those that come in above it, have
      // their heights (a turn of a page's height stops where the last of them begins)
      const view = (rendition as unknown as { manager: { container: HTMLElement } }).manager.container
      // (for three seconds at most: something in the chapter can go on changing its height)
      for (let height = 0, still = 0, i = 0; still < 3 && i < 50 && this.moves === moves && this.rendition === rendition && !this.destroyed; i++) {
        still = view.scrollHeight === height ? still + 1 : 0
        height = view.scrollHeight
        view.scrollTop = height
        await new Promise((resolve) => setTimeout(resolve, 60))
      }
      return
    }
    for (let i = 0; i < 400 && loc && !atEnd() && this.rendition === rendition && !this.destroyed; i++) {
      this.moved = true
      relocated = this.nextRelocation()
      await rendition.next()
      const next = await relocated
      if (!next || next.start.cfi === loc.start.cfi) break
      loc = next
    }
  }

  /**
   * The text on the pages in view. A paragraph that runs over from the page before, or on
   * to the next, is in view only in part: when pages are turned, the text starts and ends
   * where the pages do (Speak used to read such a paragraph from its start, a page back).
   */
  visibleText(): string {
    const host = this.opts.container.querySelector('.epub-container') as HTMLElement | null
    const area = (host ?? this.opts.container).getBoundingClientRect()
    const parts: string[] = []
    for (const contents of (this.rendition?.getContents() as unknown as Contents[]) ?? []) {
      const doc = contents.document
      const frame = (contents.window.frameElement as HTMLElement | null)?.getBoundingClientRect()
      if (!doc?.body || !frame) continue
      const pages = this.pagesRange(contents)
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
      const range = doc.createRange()
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent
        if (!text?.trim()) continue
        if (pages && !pages.intersectsNode(node)) continue
        range.selectNodeContents(node)
        const r = range.getBoundingClientRect()
        const left = frame.left + r.left
        const top = frame.top + r.top
        if (left + r.width > area.left && left < area.right && top + r.height > area.top && top < area.bottom) {
          const from = pages && node === pages.startContainer ? pages.startOffset : 0
          const to = pages && node === pages.endContainer ? pages.endOffset : text.length
          parts.push(takenText(doc, text.slice(from, to)))
        }
      }
    }
    return stripSoftHyphens(parts.join(' ')).replace(/\s+/g, ' ').trim()
  }

  /** In a chapter, from where the pages in view start to where they end; null when that isn't known. */
  private pagesRange(contents: Contents): Range | null {
    const loc = this.location
    const body = contents.document?.body
    if (!loc || !body || this.settings.scrolled) return null
    const index = (contents as unknown as { sectionIndex: number }).sectionIndex
    if (index < loc.start.index || index > loc.end.index) return null
    const at = (cfi: string): Range | null => (contents as unknown as { range(cfi: string): Range | null }).range(cfi)
    try {
      const range = contents.document.createRange()
      range.selectNodeContents(body)
      if (index === loc.start.index) {
        const start = at(loc.start.cfi)
        if (!start) return null
        range.setStart(start.startContainer, start.startOffset)
      }
      if (index === loc.end.index) {
        const end = at(loc.end.cfi)
        if (!end) return null
        range.setEnd(end.endContainer, end.endOffset)
      }
      return range.collapsed ? null : range
    } catch {
      return null
    }
  }

  private async ensureConverter(): Promise<void> {
    const convert = await loadDisplayConverter(this.settings)
    // (the same one as before for the same settings: what was converted is kept by it)
    if (convert === this.converterOfText) return
    this.converterOfText = convert
    this.converter = convert && withNames(convert, this.metadata.author ?? '')
  }

  /** Text from the book as it is shown: in the other characters when the reader asked for it. */
  private shownText(text: string): string {
    return this.converter ? this.converter(text) : text
  }

  /** The text of the first sections with CJK characters, up to about `limit` characters. */
  sampleText(limit = 6000): Promise<string> {
    let sample = this.samples.get(limit)
    if (!sample) this.samples.set(limit, (sample = this.readSample(limit)))
    return sample
  }

  /** The book's opening Chinese text, up to `limit` characters without spaces, as its chapters show it. */
  private async readSample(limit: number): Promise<string> {
    const items = ((this.book.spine as any).spineItems ?? []) as Section[]
    let sample = ''
    for (const item of items) {
      if (sample.length >= limit || this.destroyed) break
      try {
        const loaded = (await item.load(this.book.load.bind(this.book))) as unknown as Node
        const text = (loaded.ownerDocument ?? (loaded as Document)).body?.textContent ?? loaded.textContent ?? ''
        if (/[㐀-鿿]/.test(text)) sample += text.replace(/\s+/g, '').slice(0, limit - sample.length)
      } catch {
        // skip a section that doesn't load
      } finally {
        this.letGo(item)
      }
    }
    return sample
  }

  private async ensureHyphenator(): Promise<void> {
    if (this.hyphenatorLoaded) return
    this.hyphenatorLoaded = true
    this.hyphenator = await loadHyphenator(this.metadata.language).catch(() => null)
  }

  async goToProgress(progress: number): Promise<void> {
    if (progress >= 1) return this.throughPages(() => this.goToEnd())
    await this.byReader(this.showProgress(progress))
  }

  private async showProgress(progress: number): Promise<void> {
    this.moved = true
    this.moves++
    if (this.locationsReady) {
      const cfi = this.book.locations.cfiFromPercentage(Math.max(0, Math.min(1, progress)))
      if (cfi) {
        await this.showGoneTo(cfi)
        return
      }
    }
    const items = (this.book.spine as any).spineItems as Section[]
    const index = Math.min(items.length - 1, Math.floor(progress * items.length))
    await this.showGoneTo(items[index].href)
  }

  // --------------------------------------------------------------- settings

  /** the settings asked for as others are being applied: of several, only the last counts */
  private wanted: { settings: EngineSettings; theme: ThemeColors } | null = null
  private applying: Promise<void> | null = null

  /**
   * Shows the book as the settings say, one change at a time. A page still being set for one
   * change was taken apart for the next: epub.js could fail at that, and the page then stayed as
   * it was, turned page by page where the reader had just chosen to scroll.
   */
  applySettings(settings: EngineSettings, theme: ThemeColors): Promise<void> {
    this.wanted = { settings, theme }
    this.applying ??= this.applyWanted().finally(() => {
      this.applying = null
    })
    return this.applying
  }

  private async applyWanted(): Promise<void> {
    while (this.wanted && !this.destroyed) {
      const { settings, theme } = this.wanted
      this.wanted = null
      const applied = this.applyNow(settings, theme).catch((err) => console.warn('Could not apply the settings', err))
      // (one that never ends keeps none after it waiting for good)
      await Promise.race([applied, new Promise((late) => setTimeout(late, APPLY_LIMIT_MS))])
    }
  }

  private async applyNow(settings: EngineSettings, theme: ThemeColors): Promise<void> {
    const prev = this.settings
    const prevTheme = this.theme
    // Library broadcasts re-send identical settings on every page turn.
    if (JSON.stringify(prev) === JSON.stringify(settings) && prevTheme.id === theme.id) return
    this.settings = settings
    this.theme = theme
    this.blendMarks()
    if (!this.rendition) return

    if (prev.scrolled !== settings.scrolled || prev.multipleColumns !== settings.multipleColumns || prev.vertical !== settings.vertical) {
      const place = this.placeToShow()
      try {
        this.rendition.destroy()
      } catch (err) {
        console.warn('The page shown before could not be taken apart', err)
      }
      this.rendition = null
      this.drawn.clear()
      this.searchMark = null
      this.opts.container.replaceChildren()
      await this.createRendition(place)
      return
    }

    const chineseChanged =
      prev.traditional !== settings.traditional ||
      prev.taiwanTerms !== settings.taiwanTerms ||
      prev.simplified !== settings.simplified ||
      prev.mainlandTerms !== settings.mainlandTerms
    if (chineseChanged) {
      await this.ensureConverter()
      this.buildToc(this.navItems)
      this.updateTocPages()
      // (their names are in the other characters now)
      this.names?.start()
    }
    const typographyChanged =
      chineseChanged ||
      prev.cjkSpacing !== settings.cjkSpacing ||
      prev.fontSize !== settings.fontSize ||
      prev.fontFamily !== settings.fontFamily ||
      prev.script !== settings.script ||
      prev.bold !== settings.bold ||
      prev.lineSpacing !== settings.lineSpacing ||
      prev.characterSpacing !== settings.characterSpacing ||
      prev.wordSpacing !== settings.wordSpacing ||
      prev.hyphenate !== settings.hyphenate ||
      prev.justify !== settings.justify ||
      prev.chineseStyle !== settings.chineseStyle ||
      prev.bitmapFree !== settings.bitmapFree
    if (settings.hyphenate) await this.ensureHyphenator()
    this.updateInjectedStyles()
    if (typographyChanged) {
      // epub.js keeps its annotation store across clear() and re-injects the
      // marks into the new view, so `drawn` stays valid (no double drawing).
      this.rendition.clear()
      await this.rendition.display(this.placeToShow())
      this.drawAllAnnotations()
    } else if (prevTheme.dark !== theme.dark) {
      this.redrawAnnotations()
    }
  }

  private scheduleResize(): void {
    if (this.resizeTimer) clearTimeout(this.resizeTimer)
    this.resizeTimer = setTimeout(() => this.resize(), 120)
  }

  resize(): void {
    const el = this.opts.container
    const size = `${el.clientWidth}x${el.clientHeight}`
    if (!this.rendition) return
    if (size !== this.lastSize) {
      this.lastSize = size
      try {
        this.forgetStaleStage(el.clientWidth)
        const manager = this.rendition.manager
        const noted = manager?._stageSize
        ;(this.rendition as any).resize()
        // epub.js had noted the size already: it may have laid the page out for it, as the margins
        // followed a new size of type, after placing the page by the width it had before. The
        // columns then lie across the page's edge: the place is shown again where it now is.
        if (noted && manager._stageSize === noted && !this.settings.scrolled) this.lineUpPage()
      } catch (err) {
        console.warn('resize failed', err)
      }
    }
    // epub.js clears its views on resize and only re-displays when it already
    // knows the current location; a resize right after opening a book (or
    // maximising the window) would otherwise leave the page blank.
    for (const delay of [250, 800]) setTimeout(() => this.ensureDisplayed(), delay)
  }

  /**
   * epub.js resizes at the window's own resize event as well, before the page's margins
   * have followed the window, and lays its views out for that width. When it next works
   * out its layout it notes the size the room has come to, without touching the views;
   * resize() then finds the size it has noted and does nothing. A page of vertical lines,
   * as wide as its view, kept the width of that moment: off centre, its last line cut at
   * the left, until a page was turned. When the view in place is not as wide as the room,
   * the noted size is forgotten, so that the resize is carried out. (Only then: a resize
   * carried out for nothing lays the page out again, and a key pressed meanwhile is lost.)
   */
  private forgetStaleStage(room: number): void {
    if (!this.settings.vertical) return
    const manager = (this.rendition as any)?.manager as
      | { _stageSize?: unknown; views?: { first?(): { iframe?: HTMLElement; element?: HTMLElement } | undefined } }
      | undefined
    const view = manager?.views?.first?.()
    const width = (view?.iframe ?? view?.element)?.offsetWidth
    if (manager && width && Math.abs(width - room) > 1) manager._stageSize = undefined
  }

  /**
   * Shows the place again if the page lies across its columns, once the page being shown is
   * done. epub.js sets aside a display still in progress when a new one comes, and the old one
   * goes on underneath: a page turned meanwhile was put back at the place when it ended (a turn
   * just after a window was resized was lost). Not once the reader has moved: their page stands.
   */
  private lineUpPage(): void {
    const rendition = this.rendition
    const queue = (rendition as unknown as { q?: { enqueue(task: () => void): Promise<unknown> } } | null)?.q
    if (!rendition || !queue) return
    void queue.enqueue(() => {
      if (this.rendition !== rendition || this.destroyed || this.moved || this.pageLinedUp()) return
      void rendition.display(this.placeToShow()).catch(() => undefined)
    })
  }

  /** Whether the page in view is a whole page of its chapter as it is laid out, and holds the reader's place. */
  private pageLinedUp(): boolean {
    const manager = this.rendition?.manager
    const host = manager?.container as HTMLElement | undefined
    if (!host || this.opts.fixedLayout || !manager.views?.length) return true
    const [at, size] = this.settings.vertical ? [host.scrollTop, manager.layout?.height] : [host.scrollLeft, manager.layout?.delta]
    if (size > 0 && Math.min(at % size, size - (at % size)) > 1) return false
    // (a page turned a moment ago hasn't told its place yet)
    return this.moved || !this.place || this.inView(this.place)
  }

  private ensureDisplayed(): void {
    const rendition = this.rendition
    if (!rendition || this.destroyed) return
    const views = rendition.manager?.views
    if (views && views.length === 0) {
      void rendition.display(this.placeToShow()).catch(() => rendition.display())
    }
  }

  // ------------------------------------------------------------ annotations

  setAnnotations(list: Annotation[]): void {
    this.annotations = list.filter((a) => !!a.cfi)
    this.drawAllAnnotations()
  }

  private annotationStyles(a: Annotation): Record<string, string> {
    return markStyle(a.color, this.theme.dark)
  }

  private drawOne(a: Annotation): void {
    if (!this.rendition || !a.cfi) return
    const onClick = (e: Event): void => {
      const el = (e.currentTarget ?? e.target) as Element | null
      const rect = el?.getBoundingClientRect?.() ?? new DOMRect()
      this.opts.events.onAnnotationClick(a.id, rect)
    }
    try {
      if (a.color === 'underline') {
        this.rendition.annotations.underline(a.cfi, { id: a.id }, onClick, 'folio-ul', this.annotationStyles(a))
      } else {
        this.rendition.annotations.highlight(a.cfi, { id: a.id }, onClick, 'folio-hl', this.annotationStyles(a))
      }
      this.drawn.set(a.id, { ...a })
    } catch (err) {
      console.warn('Could not draw annotation', a.id, err)
    }
  }

  private eraseOne(a: Annotation): void {
    if (!this.rendition || !a.cfi) return
    try {
      this.rendition.annotations.remove(a.cfi, a.color === 'underline' ? 'underline' : 'highlight')
    } catch {
      // ignore
    }
    this.drawn.delete(a.id)
  }

  private drawAllAnnotations(): void {
    if (!this.rendition) return
    const wanted = new Map(this.annotations.map((a) => [a.id, a]))
    for (const [id, drawn] of [...this.drawn]) {
      const next = wanted.get(id)
      if (!next || next.color !== drawn.color || next.cfi !== drawn.cfi) this.eraseOne(drawn)
    }
    for (const a of this.annotations) if (!this.drawn.has(a.id)) this.drawOne(a)
  }

  private redrawAnnotations(): void {
    for (const a of [...this.drawn.values()]) this.eraseOne(a)
    this.drawAllAnnotations()
  }

  // -------------------------------------------------------------- selection

  private handleSelected(cfiRange: string, contents: Contents): void {
    const info = this.selectionInfo(cfiRange, contents)
    if (info) this.opts.events.onSelection(info)
  }

  private selectionInfo(cfiRange: string, contents: Contents): SelectionInfo | null {
    const selection = contents.window.getSelection()
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null
    const range = selection.getRangeAt(0)
    // the book's own text, without what the reader put into it
    const bookText = (shown: string): string => takenText(contents.document, stripSoftHyphens(shown))
    const text = bookText(selectedText(selection)).trim()
    if (!text) return null
    const r = range.getBoundingClientRect()
    const frame = contents.window.frameElement as HTMLElement | null
    const fr = frame?.getBoundingClientRect() ?? new DOMRect()
    const clientRect = new DOMRect(fr.left + r.left, fr.top + r.top, r.width, r.height)
    const inWindow = (d: DOMRect): DOMRect => new DOMRect(fr.left + d.x, fr.top + d.y, d.width, d.height)
    const around = aroundRange(
      range,
      (part) => fr.left + part.right > 0 && fr.left + part.left < window.innerWidth && fr.top + part.bottom > 0 && fr.top + part.top < window.innerHeight
    )
    let progress: number | undefined
    if (this.locationsReady) {
      try {
        progress = this.book.locations.percentageFromCfi(cfiRange) ?? undefined
      } catch {
        progress = undefined
      }
    }
    const index = (() => {
      try {
        return new EpubCFI(cfiRange).spinePos
      } catch {
        return this.location?.start.index ?? 0
      }
    })()
    return {
      text,
      cfi: cfiRange,
      clientRect,
      around: {
        before: bookText(around.before),
        after: bookText(around.after),
        rect: inWindow(around.rect),
        line: inWindow(around.line),
        flow: around.flow
      },
      chapter: this.chapterFor(index, cfiRange)?.item.label,
      progress
    }
  }

  /** The user highlight under a point (iframe client coordinates). */
  private annotationAt(contents: Contents, x: number, y: number): string | null {
    // CFI paths resolve against any document, so only consider this chapter's highlights.
    const section = (contents as unknown as { sectionIndex: number }).sectionIndex
    for (const a of this.annotations) {
      if (!a.cfi) continue
      try {
        if (new EpubCFI(a.cfi).spinePos !== section) continue
        const range = (contents as unknown as { range(cfi: string): Range | null }).range(a.cfi)
        if (!range) continue
        for (const r of range.getClientRects()) {
          if (x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1) return a.id
        }
      } catch {
        // annotation in another section
      }
    }
    return null
  }

  /** Whether a letter of a chapter is highlighted. (By the marks that are drawn: to read where all the highlights of a book are takes longer than a frame.) */
  private isHighlighted(contents: Contents, node: Node, offset: number): boolean {
    const views = (this.rendition?.manager?.views?.all?.() ?? []) as LaidOutView[]
    const view = views.find((view) => view.contents === contents)
    for (const marks of [view?.highlights, view?.underlines]) {
      for (const cfi in marks) {
        const { range, data } = marks[cfi].mark ?? {}
        // (the letter itself: its start alone is at the end of what stands before it, too)
        if (data?.id && range?.isPointInRange(node, offset) && range.isPointInRange(node, offset + 1)) return true
      }
    }
    return false
  }

  private handleContextMenu(e: MouseEvent, contents: Contents): void {
    e.preventDefault()
    const frame = contents.window.frameElement as HTMLElement | null
    const fr = frame?.getBoundingClientRect() ?? new DOMRect()
    const sel = contents.window.getSelection()
    let selection: SelectionInfo | null = null
    if (sel && !sel.isCollapsed && sel.rangeCount) {
      try {
        const cfi = (contents as unknown as { cfiFromRange(r: Range): string }).cfiFromRange(sel.getRangeAt(0))
        selection = this.selectionInfo(cfi, contents)
      } catch {
        selection = null
      }
    }
    this.opts.events.onContextMenu({
      x: fr.left + e.clientX,
      y: fr.top + e.clientY,
      selection,
      annotationId: selection ? null : this.annotationAt(contents, e.clientX, e.clientY)
    })
  }

  clearSelection(): void {
    const list = (this.rendition?.getContents() as unknown as Contents[]) ?? []
    for (const c of list) c.window?.getSelection()?.removeAllRanges()
  }

  // ----------------------------------------------------------------- search

  async search(query: string, onResults: (results: SearchResult[]) => void, signal: AbortSignal): Promise<number> {
    const q = query.trim()
    let unread = 0
    if (!q) return unread
    const results: SearchResult[] = []
    const items = ((this.book.spine as any).spineItems ?? []) as Section[]
    // Chinese is found in either set of characters: a reader types their own, or those the page
    // shows, and a book holds its own, or both kinds (Project Gutenberg's 紅樓夢 has 寶玉听了).
    // One character alone is found as it is, or 里 would find each 裡 of a book.
    const oneForm = await formForSearch(q)
    const asShown = this.converter ?? undefined
    const shownText = new ShownText(async (url) => (await (this.book as any).archive.getText(url)) ?? '', this.opts.container.clientWidth)
    const stopped = (): boolean => signal.aborted || this.destroyed
    try {
      for (const item of items) {
        if (stopped()) return unread
        try {
          const own = await this.ownDocument(item)
          const document = own.querySelector(OTHERWISE_ON_THE_PAGE) ? asOnThePage(own) : own
          const chapter = { document, url: item.url, cfiFromRange: (range: Range): string => item.cfiFromRange(range) }
          for (const f of await shownText.find(chapter, q, oneForm, asShown)) {
            results.push({
              id: `${item.index}:${f.cfi}`,
              location: f.cfi,
              // converting keeps the length, so the match stays where it was found
              excerpt: this.shownText(f.excerpt),
              matchIndex: f.matchIndex,
              matchLength: f.matchLength,
              chapter: this.chapterFor(item.index, f.cfi)?.item.label,
              // (pages not counted are not named: they would be estimates)
              page: this.pagesNamed ? this.pageAt(item.index, f.cfi) : undefined
            })
          }
        } catch (err) {
          if (stopped()) return unread
          // (the reader is told: "not found" would not be true of this one)
          console.warn('search: could not read', item.href, err)
          unread++
        }
        if (stopped()) return unread
        if (results.length) onResults([...results])
        if (results.length >= 1000) break
        // let the UI breathe between sections
        await new Promise((r) => setTimeout(r, 0))
      }
    } finally {
      shownText.close()
    }
    onResults([...results])
    return unread
  }

  /**
   * Where the words of highlights and bookmarks are in this copy of the book (C1, placing.ts),
   * looked for in the chapters as the book file has them: search's own documents, not the page,
   * which shows converted characters, soft hyphens and our joiners.
   */
  async placeMarks(items: PlaceRequest[], onPlaced: (placed: Map<string, Placed>) => void): Promise<void> {
    if (this.opts.fixedLayout || !items.length) return
    const spine = this.book.spine as unknown as { get(index: number): Section | null; spineItems: Section[] }
    const pointsOf = (cfi: string, body: Node): Range | null => this.pointOf(cfi, body.ownerDocument!)
    await placeMarks(
      {
        count: spine.spineItems.length,
        inView: () => this.chaptersInView(),
        read: async (index) => {
          const item = spine.get(index)
          return item && asOnThePage(await this.ownDocument(item)).body
        },
        sectionOf: (cfi) => this.sectionOf(cfi),
        sectionAt: (progress) => this.sectionAtProgress(progress),
        pointsOf,
        excerptAt: (cfi) => this.excerptAt(cfi),
        cfiAt: (index, chapter, start, end) => this.cfiAt(spine.get(index)!, chapter, start, end),
        describe: (index, cfi) => ({
          chapter: this.chapterFor(index, cfi)?.item.label,
          progress: this.locationsReady ? (this.book.locations.percentageFromCfi(cfi) ?? undefined) : undefined
        }),
        display: this.converter,
        closed: () => this.destroyed
      },
      items,
      onPlaced
    )
  }

  /** The chapters laid out in the window, the one being read first. */
  private chaptersInView(): number[] {
    const views = (this.rendition?.manager?.views?.all?.() ?? []) as LaidOutView[]
    const indexes = views.map((view) => view.section?.index).filter((index): index is number => index !== undefined)
    const read = this.location?.start.index
    return read !== undefined && indexes.includes(read) ? [read, ...indexes.filter((index) => index !== read)] : indexes
  }

  /** The spine index of the chapter a share of the book (0 to 1) falls in. */
  private sectionAtProgress(progress: number): number {
    const items = (this.book.spine as unknown as { spineItems: Section[] }).spineItems
    if (this.locationsReady) {
      const cfi = this.book.locations.cfiFromPercentage(Math.max(0, Math.min(1, progress)))
      const index = cfi ? this.sectionOf(cfi) : -1
      if (index >= 0) return index
    }
    return Math.max(0, Math.min(items.length - 1, Math.round(progress * (items.length - 1))))
  }

  /** The CFI of the chapter's text from `start` to `end` (a point at `start` when no end). */
  private cfiAt(item: Section, chapter: ChapterText, start: number, end?: number): string | null {
    const from = pointAt(chapter, start)
    const to = pointAt(chapter, end ?? start, end !== undefined)
    if (!from || !to) return null
    try {
      const range = from[0].ownerDocument!.createRange()
      range.setStart(from[0], from[1])
      range.setEnd(to[0], to[1])
      return (item as unknown as { cfiFromRange(r: Range): string }).cfiFromRange(range)
    } catch {
      return null
    }
  }

  /**
   * A chapter in a document of its own. The one epub.js keeps for it is shared by all that
   * read the book (the page shown, the count of its pages, another search), and goes when any
   * of them is done with it.
   */
  private async ownDocument(item: Section): Promise<Document> {
    const doc = (await this.book.load(item.url)) as unknown as Document
    await (item as unknown as { hooks: { content: { trigger(doc: Document, item: Section): Promise<unknown> } } }).hooks.content.trigger(doc, item)
    return doc
  }

  async showSearchResult(result: SearchResult): Promise<void> {
    this.clearSearchHighlight()
    await this.byReader(this.goToPlace(result.location))
    if (this.annotations.some((a) => a.cfi === result.location)) return
    try {
      this.rendition?.annotations.highlight(result.location, {}, undefined, 'folio-search', {
        fill: this.theme.dark ? '#e3b524' : '#f2c230',
        'fill-opacity': '0.55',
        'mix-blend-mode': this.theme.dark ? 'normal' : 'multiply'
      })
      this.searchMark = result.location
    } catch {
      this.searchMark = null
    }
  }

  foundWords(): DOMRect | null {
    if (!this.searchMark || !this.rendition) return null
    for (const contents of (this.rendition.getContents() as unknown as Contents[])) {
      try {
        const rect = contents.range(this.searchMark)?.getBoundingClientRect()
        const frame = contents.window.frameElement?.getBoundingClientRect()
        if (rect?.width && frame) return new DOMRect(frame.left + rect.left, frame.top + rect.top, rect.width, rect.height)
      } catch {
        // a place in another chapter
      }
    }
    return null
  }

  clearSearchHighlight(): void {
    if (this.searchMark && this.rendition) {
      try {
        this.rendition.annotations.remove(this.searchMark, 'highlight')
      } catch {
        // ignore
      }
    }
    this.searchMark = null
  }

  // -------------------------------------------------------------- bookmarks

  chapterOf(cfi: string): string | undefined {
    return this.chapterFor(this.sectionOf(cfi), cfi)?.item.label
  }

  async currentBookmark(): Promise<BookmarkSnapshot | null> {
    const loc = this.location
    if (!loc) return null
    // (the reader's place, not the top of the page: in another size of type, that is on the page before)
    const cfi = this.placeOr(loc)
    const excerpt = await this.excerptAt(cfi)
    const chapter = this.chapterOf(cfi)
    // (until the text is measured, which a book of fixed pages never is, as the footer has it)
    const progress = this.locationsReady ? (this.book.locations.percentageFromCfi(cfi) ?? 0) : this.progress
    const page = this.opts.fixedLayout ? Math.min(loc.start.index, loc.end.index) + 1 : undefined
    return { cfi, page, excerpt, chapter, progress }
  }

  /**
   * The text of a page from its CFI on, and the next element's, as a bookmark keeps it. (Read in
   * epub.js's own copy of the chapter, the XML, where the CFI can lead elsewhere than on the page:
   * asOnThePage. Bookmarks are known by what they kept, so it stays as it is.)
   */
  private async excerptAt(cfi: string): Promise<string> {
    try {
      const range = await this.book.getRange(cfi)
      const node = range?.startContainer
      if (!node) return ''
      const text = (node.textContent ?? '').slice(range.startOffset)
      const next = (node.parentElement?.nextElementSibling?.textContent ?? '')
      return `${text} ${next}`.replace(/\s+/g, ' ').trim().slice(0, 140)
    } catch {
      return ''
    }
  }

  isBookmarkVisible(bookmark: Bookmark): boolean {
    const loc = this.location
    if (!loc || !bookmark.cfi) return false
    if (bookmark.cfi === this.place) return true
    try {
      return (
        this.cfiHelper.compare(bookmark.cfi, loc.start.cfi) >= 0 &&
        this.cfiHelper.compare(bookmark.cfi, loc.end.cfi) <= 0
      )
    } catch {
      return bookmark.cfi === loc.start.cfi
    }
  }

  // ---------------------------------------------------------------- people

  /** the people of the book, while they are asked for (knowPeople) */
  private names: BookPeople | null = null
  private notNames: readonly string[] = []

  /** The people of a Chinese novel, once its text has been read for them. */
  get people(): PeopleIndex | null {
    return this.names?.index ?? null
  }

  /**
   * Whether the names on the pages can be pressed: has the book read for them, in the background.
   * Without it nothing is read, and nothing listened to on the pages.
   */
  knowPeople(wanted: boolean): void {
    if (wanted === !!this.names || this.opts.fixedLayout || this.destroyed) return
    this.names?.stop()
    this.names = null
    if (!wanted) return
    const { events } = this.opts
    const unseen = new Unseen(async (url) => (await (this.book as any).archive.getText(url)) ?? '')
    this.names = new BookPeople({
      sections: () => ((this.book.spine as any).spineItems ?? []) as Section[],
      contents: async () => {
        await this.contentsKnown.catch(() => undefined)
        return this.flatToc.filter((entry) => entry.spineIndex >= 0).map(({ item, spineIndex }): Listed => ({ label: item.label, target: item.target, level: item.level, spineIndex }))
      },
      title: () => this.shownText(this.metadata.title ?? ''),
      sample: () => this.sampleText(),
      read: (section) => this.asShown(section),
      hiding: (section, doc) => unseen.of(doc, section.url),
      placeIn: (doc, target) => {
        const at = this.cfiHelper.isCfiString(target) ? this.pointOf(target, doc) : undefined
        if (at) return [at.startContainer, at.startOffset]
        const el = targetIn(doc, target)
        return el && [el, 0]
      },
      fileOf: (section, link) => {
        const target = linkTarget(this.book, section.url, link)
        const index = target ? this.spineIndexOf(target) : -1
        return index < 0 ? null : { index, target: target! }
      },
      quiet: () => this.whenQuiet(),
      shown: () => (this.rendition?.getContents() as unknown as Contents[]) ?? [],
      highlighted: (contents, node, offset) => this.isHighlighted(contents, node, offset),
      movedAt: () => this.movedAt,
      onPerson: (asked) => events.onPerson?.(asked),
      putsAway: (place) => !!events.pressPutsAway?.(place),
      onPeople: (count) => events.onPeople?.(count)
    })
    void this.names.exclude(this.notNames)
    this.names.start()
  }

  /** The names the reader has said are none, in this book. */
  async setNotNames(names: readonly string[]): Promise<void> {
    this.notNames = names
    await this.names?.exclude(names)
  }

  /** Asks who the words are that are selected on the page (onPerson). */
  async whoIsSelected(): Promise<void> {
    this.names?.askSelected()
  }

  /** Asks who it is that a finger has tapped; whether it was on somebody's name. */
  askTapped(tap: MouseEvent): boolean {
    return !!this.names?.tapped(tap)
  }

  /** Whether the name asked about last is where its card was opened beside it. */
  askedStays(): boolean {
    return !!this.names?.askedStays()
  }

  /** Where a place of the book's text is, to go there, and the chapter it is in. */
  async whereIs(place: Place): Promise<{ cfi: string; label?: string } | undefined> {
    return this.names?.whereIs(place)
  }

  /** The name of the chapter a place of the book's text is in. */
  chapterOfPlace(place: Place): string | undefined {
    return this.names?.labelOf(place)
  }

  /** Goes to a name at a place of the book's text, and shows it there. */
  async goToName(place: Place, length: number): Promise<void> {
    const to = await this.whereIs(place)
    if (!to || this.destroyed) return
    // (told of a frame after it is shown)
    const relocated = this.nextRelocation()
    await this.goTo(to.cfi)
    await relocated
    this.names?.showWords(place, length)
  }

  /** The place of the book's text where the pages in view end; undefined while it isn't known. */
  endOfPage(): Place | undefined {
    const end = this.location?.end
    const contents = end && this.shownContents(end.index)
    if (!contents || !this.names) return undefined
    const range = rangeOf(contents, end.cfi)
    // (a page that is all picture has no place in the text: nobody of its file has come yet)
    return range ? this.names.placeOf(contents, range.endContainer, range.endOffset) : { chapter: end.index, at: 0 }
  }

  /** A chapter as its page shows it (prepareChapter), in a document of its own: its structure, its characters, its notes' marks known. */
  private async asShown(item: Section): Promise<Document> {
    const own = await this.ownDocument(item)
    const doc = own.querySelector(OTHERWISE_ON_THE_PAGE) ? asOnThePage(own) : own
    markNoteLinks(doc)
    const { vertical, simplified } = this.settings
    if (this.converter) convertDocument(doc, this.converter)
    if (vertical || this.converter) convertDocument(doc, simplified && !vertical ? curlyQuotes : cornerQuotes)
    return doc
  }

  /** Where a CFI points in a document that isn't on the page. */
  private pointOf(cfi: string, doc: Document): Range | null {
    try {
      return new EpubCFI(cfi).toRange(doc)
    } catch {
      return null
    }
  }

  // ------------------------------------------------------------- read aloud

  /** the sentence being read aloud (read-aloud/), marked on the page, and the rendition it is marked in */
  private speechMark: string | null = null
  private speechMarkIn: AnyRendition | null = null

  /** The chapters on the screen as they are shown (in other characters, hyphenated), to read them aloud. */
  shownSections(): ShownSection[] {
    const list = (this.rendition?.getContents() as unknown as Contents[]) ?? []
    return list
      .filter((contents) => !!contents.document?.body)
      .map((contents) => {
        const c = contents as unknown as { sectionIndex: number; cfiFromRange(r: Range): string; range(cfi: string): Range | null }
        return {
          index: c.sectionIndex,
          document: contents.document,
          cfiFromRange: (range: Range) => c.cfiFromRange(range),
          range: (cfi: string) => {
            try {
              return c.range(cfi)
            } catch {
              return null
            }
          }
        }
      })
      .sort((a, b) => a.index - b.index)
  }

  /** The CFI of words of a section, also of a page of it that was laid out anew since they were read from it. */
  cfiFromRange(section: number, range: Range): string {
    return ((this.book.spine as any).get(section) as Section).cfiFromRange(range)
  }

  /** Where the pages in view start and end: a section, and a place in it. */
  pagesInView(): { start: { index: number; cfi: string }; end: { index: number; cfi: string } } | null {
    const loc = this.location
    return loc ? { start: { index: loc.start.index, cfi: loc.start.cfi }, end: { index: loc.end.index, cfi: loc.end.cfi } } : null
  }

  /**
   * Where a range of a chapter on the screen is: 0 on the pages in view (in part at least),
   * -1 before them, 1 after them. `covered`: the pixels at the foot of a scrolled page that
   * count as out of view (something over them hides them, or the text there is to be
   * scrolled up before it is read).
   */
  placeOfRange(range: Range, section: number, covered = 0): -1 | 0 | 1 {
    const host = this.opts.container.querySelector('.epub-container') as HTMLElement | null
    const area = (host ?? this.opts.container).getBoundingClientRect()
    const bottom = area.bottom - (this.settings.scrolled ? covered : 0)
    const frame = (range.startContainer.ownerDocument?.defaultView?.frameElement as HTMLElement | null)?.getBoundingClientRect()
    if (frame) {
      for (const r of Array.from(range.getClientRects())) {
        if (!r.width && !r.height) continue
        const left = frame.left + r.left
        const top = frame.top + r.top
        if (left < area.right - 1 && left + r.width > area.left + 1 && top < bottom - 1 && top + r.height > area.top + 1) return 0
      }
    }
    // not in view: before or after the start of the pages, in reading order
    const loc = this.location
    if (!loc || section > loc.start.index) return 1
    if (section < loc.start.index) return -1
    const contents = this.shownSections().find((s) => s.index === section)
    const start = contents?.range(loc.start.cfi)
    if (!start || start.startContainer.ownerDocument !== range.startContainer.ownerDocument) return 1
    try {
      return start.comparePoint(range.startContainer, range.startOffset) < 0 ? -1 : 1
    } catch {
      return 1
    }
  }

  /**
   * Shows a place read aloud: turns to the page it is on, or scrolls it a third of the way
   * down a scrolled page. Waits until the page is placed.
   */
  async showReadingPlace(range: Range, cfi: string): Promise<void> {
    const rendition = this.rendition
    if (!rendition) return
    this.moved = true
    if (this.settings.scrolled) {
      const el = this.opts.container.querySelector('.epub-container') as HTMLElement | null
      const frame = (range.startContainer.ownerDocument?.defaultView?.frameElement as HTMLElement | null)?.getBoundingClientRect()
      if (!el || !frame) return
      const area = el.getBoundingClientRect()
      const top = frame.top + range.getBoundingClientRect().top
      el.scrollTo({ top: el.scrollTop + top - area.top - area.height / 3, behavior: 'smooth' })
      this.extendScroll()
      return
    }
    // (on a page enlarged, or longer than the window: it is moved there, not loaded again)
    if (this.fixedPages?.showRange(range)) return
    const relocated = this.nextRelocation()
    await rendition.display(cfi)
    await relocated
  }

  /** Opens a section at its start (reading aloud goes on into the next chapter). */
  async openSection(index: number): Promise<boolean> {
    const section = (this.book.spine as any).get(index) as Section | null
    const rendition = this.rendition
    if (!section || !rendition) return false
    this.moved = true
    const relocated = this.nextRelocation()
    try {
      await display(rendition, section.href)
    } catch {
      return false
    }
    await relocated
    return true
  }

  /** Whether a section has any text, read from the book without showing it (a page of pictures has none). */
  async sectionHasText(index: number): Promise<boolean> {
    const section = (this.book.spine as any).get(index) as Section | null
    if (!section) return false
    try {
      const loaded = (await section.load(this.book.load.bind(this.book))) as unknown as Node
      const body = (loaded.ownerDocument ?? (loaded as Document)).body
      return /\S/.test(body?.textContent ?? loaded.textContent ?? '')
    } catch {
      // a section that doesn't load is shown as well as it can be
      return true
    } finally {
      section.unload()
    }
  }

  /** The section read after a section (step 1) or before it (-1), leaving out those outside the reading order; -1 for none. */
  sectionBeside(index: number, step: 1 | -1): number {
    const section = (this.book.spine as any).get(index) as { next?(): Section | undefined; prev?(): Section | undefined } | null
    const other = step > 0 ? section?.next?.() : section?.prev?.()
    return other ? other.index : -1
  }

  get scrolled(): boolean {
    return this.settings.scrolled
  }

  /** fixed pages: how much larger than fits the window they are drawn */
  private pageZoom = 1

  private get fixedPages(): FixedPageManager | undefined {
    return this.opts.fixedLayout ? (this.rendition?.manager as unknown as FixedPageManager | undefined) : undefined
  }

  get zooms(): boolean {
    return !!this.opts.fixedLayout
  }

  get zoomPercent(): number {
    return Math.round(this.pageZoom * 100)
  }

  zoom(direction: 1 | -1, at?: { x: number; y: number }): void {
    this.setPageZoom(direction > 0 ? this.pageZoom * 1.15 : this.pageZoom / 1.15, at)
  }

  zoomToFit(): void {
    this.setPageZoom(1)
  }

  private setPageZoom(to: number, at?: { x: number; y: number }): void {
    const zoom = Math.min(MOST_PAGE_ZOOM, Math.max(1, Math.round(to * 100) / 100))
    if (!this.opts.fixedLayout || zoom === this.pageZoom) return
    this.pageZoom = zoom
    this.fixedPages?.zoomTo(zoom, at)
    this.opts.onPageZoom?.(zoom)
    void (this.rendition as unknown as { reportLocation(): Promise<void> } | null)?.reportLocation()
  }

  get larger(): boolean {
    return !!this.fixedPages?.larger
  }

  canScrollFurther(direction: 1 | -1): boolean {
    return !!this.fixedPages?.canScrollFurther(direction)
  }

  /** The section of the spine a CFI is in; -1 for none. */
  sectionOf(cfi: string): number {
    try {
      return new EpubCFI(cfi).spinePos
    } catch {
      return -1
    }
  }

  /** The contents entry a place is in, to tell when reading aloud goes on into the next chapter. */
  chapterAt(section: number, cfi?: string): string | undefined {
    return this.chapterFor(section, cfi)?.item.id
  }

  /** Marks the sentence read aloud (null: none). The mark is the page's own: not saved, not a note. */
  showSpeechMark(cfi: string | null): void {
    // (a new rendition, for scrolling or vertical lines, starts without it)
    if (this.speechMark === cfi && this.speechMarkIn === this.rendition) return
    if (this.speechMark && this.speechMarkIn) {
      try {
        this.speechMarkIn.annotations.remove(this.speechMark, 'highlight')
      } catch {
        // gone with the view it was on
      }
    }
    this.speechMark = null
    this.speechMarkIn = null
    // marks are kept by their range: a highlight of the reader's own on the same words stays
    if (!cfi || !this.rendition || this.annotations.some((a) => a.cfi === cfi)) return
    try {
      // a wash of the page's own ink: not the blue of a selection, nor a highlighter's colour;
      // strong enough to find at a glance from across the room
      this.rendition.annotations.highlight(cfi, {}, undefined, 'folio-speech', {
        fill: this.theme.text,
        'fill-opacity': this.theme.dark ? '0.22' : '0.16',
        'mix-blend-mode': this.theme.dark ? 'normal' : 'multiply'
      })
      this.speechMark = cfi
      this.speechMarkIn = this.rendition
    } catch {
      this.speechMark = null
    }
  }

  // ---------------------------------------------------------------- cleanup

  // ------------------------------------------------- background pagination

  private baselineSpineHooks: unknown[] | null = null

  private spineContentHooks(): { hooks: unknown[] } {
    return (this.book.spine as any).hooks.content as { hooks: unknown[] }
  }

  private paginator: { key: string; cancel(): void; done: boolean } | null = null
  private paginationTimer: ReturnType<typeof setTimeout> | null = null
  /** the layout a count is waiting to start in */
  private paginationDue: string | null = null
  /** when the pages in view last moved: the count pauses a while after (whenQuiet) */
  private movedAt = 0

  /**
   * The layout the pages are counted in, as a key for the counts saved with the book: the
   * room the hidden rendition is given (startPagination), the type, the reader's settings
   * and the book's own.
   */
  private layoutKey(): string {
    const rect = this.opts.container.getBoundingClientRect()
    return paginationKey({
      version: `${__APP_VERSION__}/${LOCATIONS_VERSION}/${PAGE_COUNTS_VERSION}`,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      pixelRatio: window.devicePixelRatio,
      book: {
        language: this.metadata.language,
        cjk: this.cjk,
        chinese: this.chinese,
        gutenberg: this.gutenberg,
        verticalBook: !!this.opts.verticalBook
      },
      settings: this.settings
    })
  }

  /** Takes the pages saved for a layout as measured: a book read so before isn't counted again. */
  private restorePageCounts(key: string): void {
    const estimator = this.estimator
    this.restored = null
    if (!estimator) return
    const pages = savedPageCounts(this.pageCounts, key, estimator.sectionCount)
    if (!pages) return
    this.restored = { key, pages }
    pages.forEach((count, section) => {
      if (count > 0) estimator.measure(section, count)
    })
    // the layout read in last is the last to give way (kept so with the next count saved)
    const starts = this.pageCounts.find((c) => c.key === key)?.starts
    this.pageCounts = rememberPageCounts(this.pageCounts, { key, pages, ...(starts ? { starts } : {}) })
  }

  /**
   * Drops a layout's saved page counts that a chapter shown has contradicted, and counts the
   * layout again: the chapters shown after a wrong count would show wrong page numbers, and
   * the count would never be taken again.
   */
  private recount(key: string): void {
    this.restored = null
    this.pageCounts = this.pageCounts.filter((c) => c.key !== key)
    this.opts.events.onPageCounts?.(this.pageCounts)
    this.estimator?.forget()
    if (this.chapterStartsKey === key) {
      this.chapterStarts = new Map()
      this.unmeasuredStarts = new Set()
      this.chapterStartsVersion++
    }
    if (this.countDone === key) this.countDone = null
    this.paginator?.cancel()
    this.paginator = null
    this.schedulePagination(key)
  }

  /** Saves the pages counted in a layout with the book's data, for the next time it is read so. */
  private savePageCounts(key: string): void {
    const estimator = this.estimator
    if (!estimator) return
    const starts = this.chapterStartsKey === key && this.chapterStarts.size ? { starts: Object.fromEntries(this.chapterStarts) } : {}
    this.pageCounts = rememberPageCounts(this.pageCounts, { key, pages: estimator.measuredCounts(), ...starts })
    this.opts.events.onPageCounts?.(this.pageCounts)
  }

  /**
   * Real page numbers: Lay out every chapter once in a hidden
   * rendition of the same size and typography and record its page count; the
   * estimator then reports exact numbers. Restarted when the layout changes.
   */
  private schedulePagination(key: string): void {
    // (a count done is gone through again for the chapter starts it hasn't got: ones the page
    // shown missed, or chapters found in the text since)
    if ((this.paginator?.key === key && !(this.paginator.done && this.startsMissing())) || this.destroyed || this.opts.fixedLayout) return
    // waiting to count this layout already (a page turned meanwhile: whenQuiet waits for that)
    if (this.paginationTimer && this.paginationDue === key) return
    this.paginator?.cancel()
    this.paginator = null
    if (this.paginationTimer) clearTimeout(this.paginationTimer)
    this.paginationTimer = null
    // every page of this layout and every chapter's start in it is known (saved the last time it
    // was read so): nothing to count
    if (this.estimator?.complete && !this.startsMissing()) {
      this.paginator = { key, cancel: () => undefined, done: true }
      return
    }
    // a book too long to count: its chapters are measured as they are shown
    if (this.tooLong) return
    // a while after the layout last changed: a window being resized changes it again and again
    this.paginationDue = key
    this.paginationTimer = setTimeout(() => {
      this.paginationTimer = null
      this.startPagination(key)
    }, 1500)
  }

  /**
   * Waits until the pages in view have been still for a while and the reader is idle: the
   * count lays out a chapter at a time, and never while a page turns, nor before the chapter
   * in view has been drawn.
   */
  private async whenQuiet(): Promise<void> {
    for (;;) {
      while (drawing() && !this.destroyed) await new Promise((r) => setTimeout(r, 100))
      const wait = this.movedAt + PAUSE_AFTER_TURN_MS - Date.now()
      if (wait > 0) await new Promise((r) => setTimeout(r, wait))
      await new Promise<void>((r) => requestIdleCallback(() => r(), { timeout: 1000 }))
      if (Date.now() - this.movedAt >= PAUSE_AFTER_TURN_MS) return
    }
  }

  /** Whether a section is in a view of the page: shown, or being put up (epub.js adds its view first). */
  private onPage(index: number): boolean {
    const views = (this.rendition?.manager?.views?.all?.() ?? []) as { section?: Section }[]
    return views.some((view) => view.section?.index === index)
  }

  private startPagination(key: string): void {
    const estimator = this.estimator
    if (!estimator || this.destroyed || this.settings.scrolled || !this.rendition) return
    // the window has changed size since, and is still changing: its next relocation schedules the count
    if (this.layoutKey() !== key) return
    const rect = this.opts.container.getBoundingClientRect()
    if (rect.width < 50 || rect.height < 50) return
    let cancelled = false
    const host = document.createElement('div')
    host.style.cssText = `position:fixed;left:-30000px;top:0;width:${Math.round(rect.width)}px;height:${Math.round(
      rect.height
    )}px;visibility:hidden;pointer-events:none;overflow:hidden;`
    document.body.appendChild(host)
    const visible = this.rendition
    const spineHooks = this.spineContentHooks()
    const hooksBefore = [...spineHooks.hooks]
    const hidden = this.book.renderTo(host, {
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      flow: 'paginated',
      manager: 'default',
      spread: this.settings.multipleColumns ? 'auto' : 'none',
      minSpreadWidth: MIN_SPREAD_WIDTH,
      allowScriptedContent: false
    } as any) as AnyRendition
    // Book.renderTo replaces book.rendition and adds a spine hook; undo both
    // so the visible rendition is unaffected once the hidden one is destroyed.
    ;(this.book as any).rendition = visible
    spineHooks.hooks = hooksBefore
    const css = this.readerCss(false)
    hidden.hooks.content.register((contents: Contents) => {
      neverSeen(contents.document)
      this.prepareChapter(contents.document, css)
      this.whenTypeSet(contents)
    })
    const cancel = (): void => {
      cancelled = true
      try {
        hidden.destroy()
      } catch {
        // ignore
      }
      host.remove()
    }
    const job = { key, cancel, done: false }
    this.paginator = job
    const items = ((this.book.spine as any).spineItems ?? []) as Section[]
    const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 60))
    let savedAt = Date.now()
    void (async () => {
      for (const item of items) {
        if (cancelled || this.destroyed) return
        const counted = estimator.isMeasured(item.index)
        if (counted && !this.startsMissing(item.index)) continue
        // (the book is read for its people first: a second's work, and this can be minutes')
        await this.names?.taken
        await this.whenQuiet()
        if (cancelled || this.destroyed) return
        try {
          await hidden.display(item.href)
          await settle()
          const loc = await Promise.resolve((hidden as any).currentLocation())
          const total = loc?.start?.displayed?.total
          if (!cancelled && total) {
            if (!counted) estimator.measure(item.index, total)
            for (const view of ((hidden as any).manager?.views?.all?.() ?? []) as LaidOutView[]) {
              this.measureChapterStarts(view, (hidden as any)._layout, key)
            }
            if (Date.now() - savedAt > PAGE_COUNTS_SAVE_MS) {
              savedAt = Date.now()
              this.savePageCounts(key)
            }
          }
        } catch {
          // skip sections that fail to render
        }
        // a chapter's start not found where its section is laid out is not looked for again
        if (!cancelled && key === this.chapterStartsKey) this.passStarts(item.index)
        // the chapter is let go again, as the other chapters read in the background are: epub.js
        // keeps a chapter it has laid out, with its document, until it is unloaded (counting a
        // novel of 847 chapters held all 847). One the page shows, or is putting up, is the page's.
        if (!this.onPage(item.index)) item.unload()
      }
      if (cancelled) return
      job.done = true
      this.countDone = key
      cancel()
      job.cancel = () => undefined
      this.savePageCounts(key)
      this.emitRelocation()
    })()
  }

  destroy(): void {
    this.destroyed = true
    this.names?.stop()
    this.names = null
    this.inkPictures.dispose()
    this.paginator?.cancel()
    if (this.paginationTimer) clearTimeout(this.paginationTimer)
    this.resizeObserver?.disconnect()
    if (this.resizeTimer) clearTimeout(this.resizeTimer)
    if (this.scrollTimer) clearTimeout(this.scrollTimer)
    try {
      this.rendition?.destroy()
    } catch {
      // ignore
    }
    try {
      this.book?.destroy()
    } catch {
      // ignore
    }
    this.rendition = null
  }

  /** Font stack currently applied (used by tests/diagnostics). */
  get fontStack(): string {
    return fontCss(this.settings.fontFamily, this.settings.script, false, this.settings.bitmapFree)
  }
}

/** A chapter on the screen, as it is shown, for reading it aloud (read-aloud/). */
export interface ShownSection {
  /** its place in the book's spine */
  index: number
  document: Document
  cfiFromRange(range: Range): string
  /** a CFI's range in this chapter, or null */
  range(cfi: string): Range | null
}
