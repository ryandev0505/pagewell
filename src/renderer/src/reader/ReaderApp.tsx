import { useEffect, useMemo, useRef, useState } from 'react'
import type { BookData, Bookmark, BookRecord, ChineseDisplay } from '@shared/types'
import { bookSettings } from '@shared/reader-themes'
import { withAppName } from '../components/AppName'
import { noteKeyboardInput, notePress } from '../components/dialog-focus'
import { DialogHost, promptDialog, showToast } from '../components/Dialogs'
import { IconChevronLeft, IconChevronRight } from '../components/Icons'
import { isMenuOpen, MenuHost, openMenu } from '../components/Menu'
import { updateReaderSettings, useAppStore, useT } from '../lib/app-store'
import { t, translate } from '../lib/i18n'
import { parseTxt, type TxtChapter, txtToEpub } from '../lib/txt'
import { mobiToEpub, OTHER_KINDLE } from '../lib/mobi'
import { comicMetadata, comicToEpub } from '../lib/comic'
import { fb2ToEpub } from '../lib/fb2'
import { convertName, isChineseText, loadDisplayConverter, loadOneForm, loadSimplified, loadTraditional, looksMixed, looksSimplified, looksTraditional, offeredConversion } from './chinese'
import '../styles/reader.css'
import { CardComposer } from './CardComposer'
import { ReadingPane } from './ReadingPane'
import { LOCKED_BOOK } from '@shared/drm'
import type { AskedPerson, EngineEvents, ReaderEngine, Relocation } from './engine/types'
import { PDF_PASSWORD_REFUSED } from './engine/types'
import { NotesSidebar } from './NotesSidebar'
import { PeopleHint, usePeopleHint } from './PeopleHint'
import { tellNotNames } from './people/shown'
import { pixelRatio, usePixelRatio } from './pixel-ratio'
import {
  canLookUp,
  clearJump,
  closeLookup,
  jumpBack,
  jumpForward,
  getEngine,
  isChineseStyled,
  isEpub,
  isPdf,
  openLookup,
  pageScript,
  recordJump,
  saveLocation,
  anchorMarks,
  movePlaces,
  drawable,
  setEngine,
  takeMarks,
  toggleBookmark,
  toggleNotes,
  togglePanel,
  updateChineseDisplay,
  usePageScript,
  useReader,
  visibleBookmark
} from './reader-store'
import { SearchPanel } from './SearchPanel'
import { LostNotice, useLostNotice } from './LostNotice'
import { placeAtClosing, placeCame, placeMoved, placeOpened, placeShown, placeToSend } from './read-on'
import { ReadOnNotice } from './ReadOnNotice'
import { StoryEnd } from './StoryEnd'
import { BookNotePopover } from './BookNotePopover'
import { wordsInNote } from './note-words'
import { DictionarySlip } from './DictionarySlip'
import { PersonCard } from './PersonCard'
import { NoteEditor, SelectionMenu } from './SelectionMenu'
import { chosenFamilies, lookForFonts, useInstalledFonts } from './installed-fonts'
import { publishedLayout, REFLOWABLE } from './published-layout'
import { engineSettings, FIXED_PAGE_MARGIN, marginPx, readerThemeColors, readingMarginPx, singleLine, stepFontSize, textStyle, verticalPageBox } from './themes'
import { TocPanel } from './TocPanel'
import { Finger, followFinger, madeForTouch, type Side, sideOf } from './touch'
import { hasOldPlaces, placeFinder } from './txt-places'
import { contextMenuItems, readAloudKey, stopSpeaking } from './reader-actions'
import { isReadingAloud, readAloud, readAloudTestApi, stopReadAloud, useReadAloud } from './read-aloud/controller'
import { ReadAloudBar } from './read-aloud/ReadAloudBar'
import { JumpHistory } from './JumpHistory'
import { RatingAsk } from './RatingAsk'
import { LOCATIONS_VERSION, namedPages, ReadingPace } from './pages'
import { Toolbar } from './Toolbar'
import { BOOK_FILE_MISSING } from '@shared/data-safety'
import { MissingBookFile } from './MissingBookFile'
import { ReaderNotice } from './ReaderNotice'

const CHROME_IDLE_MS = 2600

/** The error a reader window fails with when a file of the app's own (an engine) won't load. */
const APP_FILES_DAMAGED = 'app-files-damaged'

/**
 * The engine for a book, loaded with it. When it won't load, the app's own files are missing
 * or damaged, not the book: the reader is told to repair or reinstall the app.
 */
async function loadEngine<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load()
  } catch (err) {
    console.error('The reading engine could not be loaded', err)
    throw new Error(APP_FILES_DAMAGED)
  }
}

// ---------------------------------------------------------------- helpers

// The main process keeps book data in memory and debounces disk writes, so
// every relocation is sent right away (nothing is lost if the window closes).
let saveTimer: ReturnType<typeof setTimeout> | null = null
let lastSent = 0

function scheduleSave(bookId: string, place: string, progress: number): void {
  saveLocation(place, progress)
  const send = (): void => {
    saveTimer = null
    lastSent = Date.now()
    const unsent = placeToSend()
    if (unsent) void window.folio.saveBookData(bookId, unsent)
  }
  if (saveTimer) clearTimeout(saveTimer)
  // light throttle for fast scrolling; page turns are sent immediately
  if (Date.now() - lastSent > 150) send()
  else saveTimer = setTimeout(send, 150)
}

function isTyping(e: KeyboardEvent): boolean {
  const el = (e.target as HTMLElement | null) ?? document.activeElement
  const tag = el?.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || !!(el as HTMLElement | null)?.isContentEditable
}

/**
 * Whether a key was pressed on the page: in the book (its frame, or a PDF's own layers, which
 * take focus when clicked), on the stage around it (its page arrows too), or with nothing
 * focused. A focused control keeps its keys: Space presses a button, the arrows move through
 * a group of choices.
 */
function onThePage(e: KeyboardEvent): boolean {
  const el = e.target as HTMLElement | null
  // the book's own page, in its frame
  if (!el || el.ownerDocument !== document) return true
  if (el === document.body || el === document.documentElement || el.closest('.page-arrow')) return true
  if (el.closest('.reader-viewport')) return !el.closest('input, textarea, select')
  return !!el.closest('.reader-stage') && !el.closest('button, a, input, select, textarea, [role], [tabindex]')
}

// ------------------------------------------------- activity / reading time

const TICK_SECONDS = 15
/** reading counts as active for this long after the last page turn / input */
const ACTIVE_WINDOW_MS = 2 * 60 * 1000
/** Books: "Extend by 10 minutes while reading" */
const KEEP_AWAKE_MS = 10 * 60 * 1000
let lastActivity = Date.now()
let awakeTimer: ReturnType<typeof setTimeout> | null = null
let awakeRequestedAt = 0

function markActivity(): void {
  lastActivity = Date.now()
  if (!useAppStore.getState().settings.reader.keepAwake) return
  if (Date.now() - awakeRequestedAt > 30_000) {
    awakeRequestedAt = Date.now()
    window.folio.setKeepAwake(true)
  }
  if (awakeTimer) clearTimeout(awakeTimer)
  awakeTimer = setTimeout(() => {
    awakeRequestedAt = 0
    window.folio.setKeepAwake(false)
  }, KEEP_AWAKE_MS)
}

let chromeTimer: ReturnType<typeof setTimeout> | null = null
let pointerOverToolbar = false

function chromeLocked(): boolean {
  const s = useReader.getState()
  return (
    pointerOverToolbar ||
    s.status !== 'ready' ||
    !!s.panel ||
    !!s.selection ||
    !!s.activeAnnotation ||
    !!s.noteEditor
  )
}

function scheduleChromeHide(): void {
  if (chromeTimer) clearTimeout(chromeTimer)
  chromeTimer = setTimeout(() => {
    if (!chromeLocked()) useReader.setState({ chromeVisible: false })
  }, CHROME_IDLE_MS)
}

function revealChrome(): void {
  markActivity()
  if (!useReader.getState().chromeVisible) useReader.setState({ chromeVisible: true })
  scheduleChromeHide()
}

/** Reveal the toolbar when the pointer reaches the top of the window. */
function pointerMoved(e: MouseEvent): void {
  markActivity()
  // (a finger put down there: a tap shows the toolbar, and hides it)
  if (madeForTouch(e)) return
  delete document.documentElement.dataset.finger
  let y = e.clientY
  const view = e.view as Window | null
  if (view && view !== window) y += view.frameElement?.getBoundingClientRect().top ?? 0
  if (y <= TOP_REVEAL_PX || pointerOverToolbar) revealChrome()
}

const TOP_REVEAL_PX = 90

function hideChromeSoon(): void {
  if (chromeLocked()) return
  if (chromeTimer) clearTimeout(chromeTimer)
  chromeTimer = setTimeout(() => {
    if (!chromeLocked()) useReader.setState({ chromeVisible: false })
  }, 400)
}

// Page turns triggered by the wheel / touchpad. One gesture = one page.
let wheelAccum = 0
let wheelLocked = false
let wheelUnlockTimer: ReturnType<typeof setTimeout> | null = null
let wheelResetTimer: ReturnType<typeof setTimeout> | null = null
let pinched = 0
let pinchTimer: ReturnType<typeof setTimeout> | null = null
/** How far two fingers are drawn apart for one step: 1.15 times (Chromium gives 100 × the logarithm of it). */
const A_STEP_APART = 14

/** Where in the window an event was, also one in a chapter's frame. */
function inWindow(e: MouseEvent): { x: number; y: number } {
  const frame = e.view === window ? undefined : e.view?.frameElement?.getBoundingClientRect()
  return { x: e.clientX + (frame?.left ?? 0), y: e.clientY + (frame?.top ?? 0) }
}

function handleWheel(e: WheelEvent): void {
  readerGoesOn()
  const engine = getEngine()
  if (!engine) return
  const settings = useAppStore.getState().settings.reader
  if (e.ctrlKey) {
    e.preventDefault()
    // a notch of the wheel is a step; two fingers drawn apart on a touchpad give many small ones
    pinched += e.deltaY
    if (pinchTimer) clearTimeout(pinchTimer)
    pinchTimer = setTimeout(() => (pinched = 0), 250)
    if (Math.abs(pinched) < A_STEP_APART) return
    const way = pinched < 0 ? 1 : -1
    pinched = 0
    if (engine.zooms) engine.zoom(way, inWindow(e))
    else void updateReaderSettings({ fontSize: stepFontSize(settings.fontSize, way) })
    return
  }
  if (engine.scrolled) {
    // (reading aloud leaves the page to the reader meanwhile)
    if (isEpub(engine)) engine.scrolledByReader()
    return
  }
  const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
  const dir: 1 | -1 = delta > 0 ? 1 : -1
  // Pages larger than the window scroll first, then turn at the edge (sideways, they only scroll).
  if (engine.larger && (delta === e.deltaX || engine.canScrollFurther(dir))) return
  e.preventDefault()
  if (wheelLocked) {
    if (wheelUnlockTimer) clearTimeout(wheelUnlockTimer)
    wheelUnlockTimer = setTimeout(() => (wheelLocked = false), 180)
    return
  }
  wheelAccum += delta
  if (wheelResetTimer) clearTimeout(wheelResetTimer)
  wheelResetTimer = setTimeout(() => (wheelAccum = 0), 250)
  if (Math.abs(wheelAccum) >= 40) {
    clearJump()
    if (wheelAccum > 0) engine.next()
    else engine.prev()
    wheelAccum = 0
    wheelLocked = true
    if (wheelUnlockTimer) clearTimeout(wheelUnlockTimer)
    wheelUnlockTimer = setTimeout(() => (wheelLocked = false), 180)
    hideChromeSoon()
  }
}

/** Whether something is open over the page that a press on the page puts away. */
function somethingOpen(): boolean {
  const s = useReader.getState()
  return !!(s.panel || s.selection || s.activeAnnotation || s.bookNote || s.lookup || s.person) || isMenuOpen()
}

function closeTransient(): boolean {
  const s = useReader.getState()
  if (s.panel || s.selection || s.activeAnnotation || s.bookNote || s.lookup || s.person) {
    getEngine()?.clearSelection()
    useReader.setState({ panel: null, selection: null, activeAnnotation: null, bookNote: null, lookup: null, person: null })
    return true
  }
  return false
}

/** Vertical text, and a book whose pages turn right to left: the page on the left is the next. */
function leftIsNext(): boolean {
  const engine = getEngine()
  return isEpub(engine) && (engine.vertical || useReader.getState().rtlBook)
}

/** Turns to the page on a side, as its arrow key does. */
function turnTo(side: Side): void {
  closeTransient()
  clearJump()
  if ((side === 'left') === leftIsNext()) getEngine()?.next()
  else getEngine()?.prev()
  hideChromeSoon()
}

const finger = new Finger()
/** whether something was open over the page when the finger was put down */
let pressedToClose = false
/** ...and when the mouse was pressed: somebody's card, or anything else */
let pressedAway: AskedPerson | boolean = false

/**
 * A finger on the page or beside it. Swiped sideways it turns the page; tapped near a side it
 * turns to that side's page, and in the middle it shows the toolbar or hides it. In the
 * scrolling view, and over a PDF's page larger than the window, a swipe is left to the browser,
 * which moves the page, and a tap anywhere is one in the middle.
 */
function touched(e: PointerEvent): void {
  const engine = getEngine()
  if (e.pointerType !== 'touch' || !engine || useReader.getState().status !== 'ready') return
  markActivity()
  // (a tap that follows a link ends after it is followed)
  if (e.type === 'pointerdown') readerGoesOn()
  const turns = !engine.scrolled && !engine.larger
  if (e.type === 'pointerdown') {
    finger.down(e)
    pressedToClose = somethingOpen()
    document.documentElement.dataset.finger = ''
  } else if (e.type === 'pointercancel') {
    finger.cancel()
  } else if (e.type === 'pointermove') {
    finger.move(e)
  } else if (e.type === 'pointerup') {
    const side = finger.lift(e)
    if (side && turns) turnTo(side)
  } else if (finger.tapped(e) && !pressedToClose && !hasItsOwnTap(e.target as Element)) {
    const stage = document.querySelector('.reader-stage')!.getBoundingClientRect()
    const x = inWindow(e).x - stage.left
    // (a highlight tapped opens its menu; a PDF looks for one a moment after the press)
    setTimeout(() => {
      if (somethingOpen()) return
      const side = turns ? sideOf(x, stage.width) : null
      if (side) turnTo(side)
      else if (isEpub(engine) && engine.askTapped(e)) return
      else if (useReader.getState().chromeVisible && !chromeLocked()) useReader.setState({ chromeVisible: false })
      else revealChrome()
    }, 30)
  }
}

/** The keys that read on, down the page and then to the next: a PDF's page can be larger than the window. */
function readOnBy(way: 1 | -1): void {
  const engine = getEngine()
  clearJump()
  if (!engine || (isPdf(engine) && engine.scrollOn(way))) return
  if (way > 0) engine.next()
  else engine.prev()
}

/** A link, a control, or what stands over the page (a bar, a notice): a tap is for it. */
function hasItsOwnTap(el: Element): boolean {
  if (el.closest('a[href], area[href], button, input, select, textarea, label, summary, audio, video')) return true
  return el.ownerDocument === document && !el.matches('.reader-stage') && !el.closest('.reader-viewport')
}

/** Back to where a link, a search or the contents was followed from, or there again, as in a browser. */
function goBackOrOn(way: 'back' | 'on'): void {
  const { status, jump } = useReader.getState()
  if (status !== 'ready' || !(way === 'back' ? jump?.back : jump?.forward)) return
  onlyShown = true
  void (way === 'back' ? jumpBack() : jumpForward())
}

/** The buttons at a mouse's side go back and on in a browser. */
function sideButton(e: MouseEvent): void {
  if (e.button !== 3 && e.button !== 4) return
  e.preventDefault()
  goBackOrOn(e.button === 3 ? 'back' : 'on')
}

function handleKey(e: KeyboardEvent): void {
  readerGoesOn()
  noteKeyboardInput(e)
  if (isTyping(e)) return
  if (readAloudKey(e)) return
  const engine = getEngine()
  const ctrl = e.ctrlKey || e.metaKey
  const settings = useAppStore.getState().settings.reader
  const key = e.key

  if (ctrl) {
    const lower = key.toLowerCase()
    if (key === '=' || key === '+') {
      e.preventDefault()
      if (engine?.zooms) engine.zoom(1)
      else void updateReaderSettings({ fontSize: stepFontSize(settings.fontSize, 1) })
    } else if (key === '-' || key === '_') {
      e.preventDefault()
      if (engine?.zooms) engine.zoom(-1)
      else void updateReaderSettings({ fontSize: stepFontSize(settings.fontSize, -1) })
    } else if (key === '0') {
      e.preventDefault()
      if (engine?.zooms) engine.zoomToFit()
      else void updateReaderSettings({ fontSize: 100 })
    } else if (lower === 'f' && !e.shiftKey) {
      e.preventDefault()
      useReader.setState({ panel: 'search', chromeVisible: true, person: null })
    } else if (lower === 'f' && e.shiftKey) {
      e.preventDefault()
      window.folio.toggleFullScreen()
    } else if (lower === 'd' && !e.shiftKey) {
      e.preventDefault()
      void toggleBookmark()
    } else if (lower === 'w') {
      e.preventDefault()
      window.folio.closeWindow()
    } else if (key === ',') {
      e.preventDefault()
      window.folio.openSettings()
    } else if (lower === 'o') {
      e.preventDefault()
      void window.folio.importFiles().then((res) => {
        const first = res.added[0] ?? res.duplicates[0]
        if (first) void window.folio.openBook(first.id)
      })
    } else if (lower === 'q') {
      e.preventDefault()
      window.folio.quit()
    } else if (lower === 'l' && e.shiftKey) {
      e.preventDefault()
      void window.folio.showLibrary()
    } else if (lower === 'n' && e.shiftKey) {
      e.preventDefault()
      toggleNotes('notes')
    } else if (lower === 't') {
      e.preventDefault()
      useReader.setState({ tocTab: e.shiftKey ? 'thumbs' : 'toc' })
      togglePanel('toc')
    } else if (lower === 'd' && e.shiftKey) {
      e.preventDefault()
      toggleNotes('bookmarks')
    }
    return
  }
  if (!engine || useReader.getState().status !== 'ready') return
  if (e.altKey) {
    if (key !== 'ArrowLeft' && key !== 'ArrowRight') return
    e.preventDefault()
    goBackOrOn(key === 'ArrowLeft' ? 'back' : 'on')
    return
  }
  // (Space and Page Down turn no page behind a menu)
  if ((!onThePage(e) || isMenuOpen()) && key !== 'F11' && key !== 'Escape') return

  switch (key) {
    case 'd':
    case 'D': {
      // looks up what is selected, with the focus in its entry
      const inNote = wordsInNote()
      const selection = inNote ?? useReader.getState().selection
      if (!selection || !canLookUp(selection)) break
      e.preventDefault()
      openLookup(selection, !!inNote)
      break
    }
    case 'ArrowRight':
    case 'ArrowLeft':
      e.preventDefault()
      turnTo(key === 'ArrowRight' ? 'right' : 'left')
      break
    case 'PageDown':
    case 'PageUp':
      e.preventDefault()
      closeTransient()
      readOnBy(key === 'PageDown' ? 1 : -1)
      hideChromeSoon()
      break
    case ' ':
      e.preventDefault()
      readOnBy(e.shiftKey ? -1 : 1)
      hideChromeSoon()
      break
    case 'ArrowDown':
    case 'ArrowUp': {
      e.preventDefault()
      const dir = key === 'ArrowDown' ? 1 : -1
      if (engine.scrolled) {
        if (isPdf(engine) || isEpub(engine)) engine.scrollBy(dir * 80)
      } else {
        readOnBy(dir)
      }
      break
    }
    case 'Home':
      e.preventDefault()
      recordJump()
      void engine.goToProgress(0)
      break
    case 'End':
      e.preventDefault()
      recordJump()
      void engine.goToProgress(1)
      break
    case 'F11':
      e.preventDefault()
      window.folio.toggleFullScreen()
      break
    case 'Escape':
      // (the entry of a word of a note's goes first, and then the note)
      if (useReader.getState().lookup && useReader.getState().bookNote) closeLookup()
      else if (!closeTransient() && useReader.getState().fullScreen) window.folio.toggleFullScreen()
      break
  }
}

let autoFinished = false
let sawNotAtEnd = false
/**
 * The book is where it was opened, or where a link or the way back led, and the reader hasn't gone
 * on from there: a place that is shown, not read up to
 */
let onlyShown = true
/** the settings and paper the page was last set in (one book per window) */
let pageSetAs = ''
/** this sitting's reading pace, for the minutes left in a chapter (one book per window) */
const pace = new ReadingPace()

/**
 * The reader turns the page, or moves it, themself, or has it read to them: from where a link led
 * to, they read on.
 */
function readerGoesOn(): void {
  const { status, relocation } = useReader.getState()
  // (a click while the book is still opening moves nothing)
  if (!onlyShown || status !== 'ready') return
  onlyShown = false
  sawNotAtEnd = !!relocation && !relocation.atEnd && !relocation.storyEnded
}

/**
 * Books adds a book to Finished automatically at its end, once the reader has read up to it. (One
 * read before, on no day known, is finished today like any other.)
 */
function reachedEnd(): void {
  const { book } = useReader.getState()
  if (onlyShown || !sawNotAtEnd || !book || (book.finished && book.finishedAt) || autoFinished) return
  autoFinished = true
  void window.folio.updateBook(book.id, { finished: true })
  showToast(t('addedToFinished'))
}

function makeEvents(bookId: string): EngineEvents {
  // (in the scrolling view, the last words are read out before the page is at its foot)
  readAloud.onBookRead = reachedEnd
  return {
    onRelocate: (r) => {
      pace.record(r.pageRight ?? r.pageLeft, Date.now())
      if (readAloud.turnedPage) readerGoesOn()
      // a note's slip stays with its page: a turn of the wheel or a scroll takes it away
      const was = useReader.getState()
      const moved = was.relocation?.location !== r.location
      const engine = getEngine()
      useReader.setState({
        relocation: r,
        ...(moved && (was.bookNote || was.lookup) ? { bookNote: null, lookup: null } : {}),
        // (the scrolling view is told of a while after: a name may have been pressed since it moved)
        // (one opened from the list of people stays as the page is only laid out anew beside the pane)
        ...(moved && was.person && !(was.person.fromList ? r.place === was.relocation?.place : isEpub(engine) && engine.askedStays()) ? { person: null } : {})
      })
      // reading aloud, the place is where the sentence being read begins (perhaps a page back)
      scheduleSave(bookId, readAloud.place() ?? r.place, r.progress)
      placeShown(useReadAloud.getState().phase !== 'off')
      readAloud.relocated()
      // finished only when the reader actually reaches the end (not when a book opens on its last
      // page). A book's end is its story's, before Project Gutenberg's licence.
      // (a paper's references are its last pages: a look at one is not the end of reading it. And a PDF
      // left near the foot of its last page but one opens there, and then is on the last)
      if (onlyShown) return
      if (!r.atEnd && !r.storyEnded) sawNotAtEnd = true
      else reachedEnd()
    },
    onContextMenu: (info) => {
      useReader.setState({ selection: null, activeAnnotation: null, panel: null })
      openMenu(info.x, info.y, contextMenuItems(info, t))
    },
    onSelection: (sel) => {
      // (told of again a moment after it was looked up: a press on the page closes the entry first)
      if (sel && useReader.getState().lookup?.text === sel.text) return
      if (sel && useReader.getState().person?.byKeyboard) return
      useReader.setState({ selection: sel, activeAnnotation: null, panel: null, lookup: null, person: null, chromeVisible: true })
    },
    onAnnotationClick: (id, rect) => {
      // a click that ends a text selection is not a highlight click
      if (useReader.getState().selection) return
      useReader.setState({ activeAnnotation: { id, rect }, selection: null, panel: null })
    },
    onKey: handleKey,
    onActivity: (e) => pointerMoved(e),
    onContentMouseDown: () => {
      readerGoesOn()
      notePress()
      const s = useReader.getState()
      pressedAway = s.person ?? somethingOpen()
      if (s.panel || s.selection || s.activeAnnotation || s.bookNote || s.lookup || s.person) {
        useReader.setState({ panel: null, selection: null, activeAnnotation: null, bookNote: null, lookup: null, person: null })
      }
    },
    onSideButton: sideButton,
    onTouch: touched,
    onWheel: handleWheel,
    onExternalLink: (url) => void window.folio.openExternal(url),
    onNote: (note) => useReader.setState({ bookNote: note, selection: null, activeAnnotation: null, panel: null, lookup: null, person: null }),
    onPerson: (person) => useReader.setState({ person, bookNote: null, selection: null, activeAnnotation: null, panel: null, lookup: null }),
    // (another name pressed has its card instead; the same one again, or anything else open, is put away)
    pressPutsAway: ({ chapter, at }) =>
      typeof pressedAway === 'boolean' ? pressedAway : pressedAway.place.chapter === chapter && pressedAway.place.at === at,
    // (told of none: switched off, or the book's characters change, and then they are looked for again)
    onPeople: (people) => useReader.setState((s) => ({ people, peopleSought: !people && !!s.people && !!useAppStore.getState().settings.reader.whoIsThis, ...(people ? {} : { person: null }) })),
    // a link in the text went elsewhere in the book: the footer offers the way back
    onLinkJump: () => {
      recordJump()
      onlyShown = true
    },
    onLocationsReady: (serialized) => void window.folio.saveBookData(bookId, { locations: serialized, locationsVersion: LOCATIONS_VERSION }),
    onTocChanged: (toc) => useReader.setState({ toc }),
    onPageCounts: (pageCounts) => void window.folio.saveBookData(bookId, { pageCounts })
  }
}

// --------------------------------------------------------------- component

/** Whether a bookmark is on the pages in view: looked for again only when the pages or the bookmarks change. */
let bookmarkSeen: { relocation: Relocation | null; bookmarks: Bookmark[]; visible: boolean } | null = null
function bookmarkInView(s: ReturnType<typeof useReader.getState>): boolean {
  if (bookmarkSeen?.relocation !== s.relocation || bookmarkSeen.bookmarks !== s.data.bookmarks) {
    bookmarkSeen = { relocation: s.relocation, bookmarks: s.data.bookmarks, visible: !!visibleBookmark() }
  }
  return bookmarkSeen.visible
}

/**
 * A running footer: the chapter under the left page, the page number under the
 * right one. Pointing at the page number spells out the page count and how much
 * of the chapter is left. A question about the book's characters takes the
 * chapter's place until it is answered; so does word of highlights not found in this copy, and
 * of the place another PC has read on to, and, once, that a name can be pressed.
 */
function Footer({ scrolled }: { scrolled: boolean }): React.JSX.Element | null {
  const t = useT()
  const r = useReader((s) => s.relocation)
  const kind = useReader((s) => s.engineKind)
  const ask = useReader((s) => s.conversionPrompt)
  const lost = useLostNotice()
  const readOn = useReader((s) => s.readOn)
  const hinted = usePeopleHint(!readOn && !ask && !lost && !r?.storyEnded)
  if (!r) return null
  const pct = Math.round(r.progress * 100)
  const chapter = readOn ? (
    <ReadOnNotice progress={readOn.progress} same={Math.round(readOn.progress * 100) === pct} />
  ) : ask ? (
    <ConversionPrompt to={ask} />
  ) : lost ? (
    <LostNotice {...lost} />
  ) : r.storyEnded ? (
    <StoryEnd />
  ) : hinted ? (
    <PeopleHint onClose={hinted} />
  ) : (
    <span className="footer-chapter">{singleLine(r.chapterLabel)}</span>
  )
  if (scrolled) {
    return (
      <footer className="reader-footer scrolled">
        {chapter}
        <span className="footer-page">
          {kind === 'pdf' && r.pageLeft ? t('pageOf', { n: r.pageLeft, total: r.totalPages ?? '' }) : r.progressGuessed ? '' : `${pct}%`}
        </span>
      </footer>
    )
  }
  // the page once it is counted, and the book's pages once they all are; until then (and
  // always, in a book too long to count) how far the book is read: estimates aren't named
  const { page, total } = namedPages(r)
  const left = r.pagesLeftInChapter
  // what is left of the chapter, and about how long it takes at this sitting's pace
  const minutes = left ? pace.minutesFor(left) : undefined
  const chapterLeft =
    left === undefined
      ? null
      : left === 0
        ? t('lastPageInChapter')
        : [left === 1 ? t('pagesLeftInChapterOne') : t('pagesLeftInChapter', { n: left }), minutes ? t('aboutMinutes', { n: minutes }) : null].filter(Boolean).join(t('listSeparator'))
  return (
    <footer className="reader-footer">
      {chapter}
      <span className="footer-page" data-testid="page-number">
        {chapterLeft && <span className="footer-left">{chapterLeft}</span>}
        <span
          className="footer-count"
          title={page && total ? t('pageOf', { n: page, total }) : r.pagesCounted === false && !r.tooLongToCount ? t('countingPages') : undefined}
        >
          {/* a book just opened: no page numbers yet, and no percentage until its text is measured */}
          {page ? (total ? `${page} / ${total}` : page) : r.progressGuessed ? '' : `${pct}%`}
        </span>
      </span>
    </footer>
  )
}

/**
 * A Chinese book gets the Chinese options in Reading settings, and is offered once in
 * the other characters: a Simplified book in Traditional, or under the Simplified Chinese
 * interface, a Traditional one in Simplified.
 */
async function detectChinese(engine: ReaderEngine, chinese: ChineseDisplay | undefined): Promise<void> {
  if (!engine.sampleText) return
  const sample = await engine.sampleText()
  // (the tables of characters take a while to read: once the first page is drawn)
  if (isEpub(engine)) await engine.firstPage()
  if (getEngine() !== engine) return
  if (!isChineseText(sample)) {
    useReader.setState({ chineseBook: false, simplifiedBook: false, traditionalBook: false })
    return
  }
  const toTraditional = await loadTraditional(false)
  const simplified = looksSimplified(sample, toTraditional)
  const mixed = simplified && looksMixed(sample, toTraditional)
  const traditional = !simplified && looksTraditional(sample, await loadSimplified())
  if (getEngine() !== engine) return
  const offer = offeredConversion({ chinese: true, simplified, mixed, traditional }, useAppStore.getState().settings.language)
  useReader.setState({
    chineseBook: true,
    simplifiedBook: simplified,
    mixedBook: mixed,
    traditionalBook: traditional,
    conversionPrompt: chinese?.asked ? null : offer
  })
}

/**
 * "This book is in Simplified Chinese. Show it in Traditional?" (or the other way), in the
 * footer below the page: over the top of the page it hid the first line.
 */
function ConversionPrompt({ to }: { to: 'traditional' | 'simplified' }): React.JSX.Element {
  const t = useT()
  const traditional = to === 'traditional'
  // a Traditional book with some Simplified characters is offered in Traditional throughout
  const mixed = useReader((s) => s.mixedBook) && traditional
  return (
    <div className="zh-prompt" role="status">
      <span className="zh-prompt-text">{t(mixed ? 'mixedBookPrompt' : traditional ? 'simplifiedPrompt' : 'traditionalBookPrompt')}</span>
      <div className="zh-prompt-actions">
        <button className="zh-prompt-btn accent" onClick={() => updateChineseDisplay(traditional ? { traditional: true } : { simplified: true })}>
          {t(mixed ? 'promptAllTraditional' : traditional ? 'promptShowTraditional' : 'promptShowSimplified')}
        </button>
        <button className="zh-prompt-btn" onClick={() => updateChineseDisplay(traditional ? { traditional: false } : { simplified: false })}>
          {t(mixed ? 'keepAsItIs' : traditional ? 'keepSimplified' : 'keepTraditional')}
        </button>
      </div>
    </div>
  )
}

/**
 * A book's file, and for a format that is read as an EPUB, the EPUB made from it. A comic
 * gives only that: its file can be hundreds of megabytes, and its pictures are read from it
 * one at a time.
 */
async function readBook(record: BookRecord, data: BookData): Promise<{ file: ArrayBuffer; made?: ArrayBuffer }> {
  if (record.format === 'comic') {
    const contents = await window.folio.comicContents(record.id)
    const metadata = comicMetadata(record.title, contents.comicInfo)
    // (how a drawing across two pages is cut follows the way the reader chose for them to turn)
    const made = await comicToEpub(record.id, contents, { ...metadata, rightToLeft: data.rightToLeft ?? metadata.rightToLeft })
    return { file: made, made }
  }
  const file = await window.folio.readBookFile(record.id)
  if (record.format === 'mobi') return { file, made: await mobiToEpub(file) }
  if (record.format === 'fb2') return { file, made: await fb2ToEpub(new Uint8Array(file), record.title) }
  return { file }
}

/**
 * What a book's file is known by (BookRecord.hash), of the bytes that were read of it: where its
 * highlights are depends on it. (A PDF's don't; of a comic's file only its pages are read, and of a
 * zipped FB2 what was in the zip.)
 */
async function hashOf(record: BookRecord, file: ArrayBuffer): Promise<string | undefined> {
  if (record.format === 'pdf' || record.format === 'comic' || /\.fb2\.zip$/i.test(record.fileName)) return record.hash
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', file))
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** How long opening a book waits, in ms, for the reader's installed font to be found (it takes about 100). */
const LONGEST_FONT_WAIT = 2000

export default function ReaderApp({ bookId }: { bookId: string }): React.JSX.Element {
  const t = useT()
  const storedSettings = useAppStore((s) => s.settings.reader)
  // the type style for the book's script (Chinese books have their own)
  const chineseStyled = useReader(isChineseStyled)
  const settings = useMemo(() => bookSettings(storedSettings, chineseStyled), [storedSettings, chineseStyled])
  const systemDark = useAppStore((s) => s.systemDark)
  const kindForSettings = useReader((s) => s.engineKind)
  const chinese = useReader((s) => s.data.chinese)
  const theme = useMemo(() => readerThemeColors(settings, systemDark), [settings, systemDark])
  const script = usePageScript()
  const ratio = usePixelRatio()
  const fixedLayout = useReader((s) => s.fixedLayout)
  const rtlBook = useReader((s) => s.rtlBook)
  const openings = useReader((s) => s.openings)
  // (an installed font is shown once it has been looked for on this PC)
  const fontKey = useInstalledFonts(() => textStyle(settings).fontFamily)
  const engSettings = useMemo(
    () => engineSettings(settings, kindForSettings, chinese, script, ratio, fixedLayout),
    [settings, kindForSettings, chinese, script, ratio, fixedLayout, fontKey]
  )
  // vertical lines, and a book whose pages turn right to left: the left side goes on
  const leftGoesOn = engSettings.vertical || rtlBook
  const shownTitle = useReader((s) => s.shownTitle)
  const baseMargin = marginPx(textStyle(settings).margins)
  const status = useReader((s) => s.status)
  const error = useReader((s) => s.error)
  const book = useReader((s) => s.book)
  const panel = useReader((s) => s.panel)
  const notesOpen = useReader((s) => s.notesOpen)
  const cardDraft = useReader((s) => s.cardDraft)
  const chromeVisible = useReader((s) => s.chromeVisible)
  // the reader isn't drawn again at every turn: only what follows the pages (the footer, these)
  const atStart = useReader((s) => s.relocation?.atStart ?? true)
  const atEnd = useReader((s) => s.relocation?.atEnd ?? false)
  const bookmarked = useReader(bookmarkInView)
  const kind = useReader((s) => s.engineKind)
  // the chapter in view (epubcfi(/6/N!...)): its highlights' words are looked at as it is shown
  const shownChapter = useReader((s) => {
    const m = /^epubcfi\(\/6\/(\d+)/.exec(s.relocation?.location ?? '')
    return m ? Number(m[1]) / 2 - 1 : -1
  })
  useEffect(() => {
    if (status === 'ready') void anchorMarks(shownChapter)
  }, [status, shownChapter])
  const viewportRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const [stageWidth, setStageWidth] = useState(0)
  const [stageHeight, setStageHeight] = useState(0)
  const verticalBox =
    kind === 'epub' && engSettings.vertical && stageWidth && stageHeight
      ? verticalPageBox(stageWidth, stageHeight, engSettings.fontSize, engSettings.lineSpacing)
      : null
  const margin = fixedLayout
    ? FIXED_PAGE_MARGIN
    : kind === 'epub' && !engSettings.scrolled && !engSettings.vertical && stageWidth
      ? readingMarginPx(stageWidth, baseMargin, engSettings.fontSize, engSettings.multipleColumns)
      : baseMargin
  // Keep the paged viewport a multiple of 4 px wide and an even number of px
  // high: column and spread widths are then whole pixels at any display
  // scaling, so page turns, page counts and background pagination agree.
  const [viewportTrim, setViewportTrim] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    const update = (): void => {
      const r = stage.getBoundingClientRect()
      setStageWidth(Math.round(r.width))
      setStageHeight(Math.round(r.height))
      const w = (((r.width - 2 * margin) % 4) + 4) % 4
      const h = ((r.height % 2) + 2) % 2
      setViewportTrim((prev) => (Math.abs(prev.w - w) < 0.01 && Math.abs(prev.h - h) < 0.01 ? prev : { w, h }))
    }
    const observer = new ResizeObserver(update)
    observer.observe(stage)
    update()
    return () => observer.disconnect()
  }, [margin])
  const tocRef = useRef<HTMLButtonElement>(null)
  const appearanceRef = useRef<HTMLButtonElement>(null)
  const searchRef = useRef<HTMLButtonElement>(null)
  const [, setHover] = useState(false)

  // an installed font chosen here, in another window or on another PC
  useEffect(() => void lookForFonts(chosenFamilies(storedSettings)), [storedSettings])

  // Load the book and create the reading engine.
  useEffect(() => {
    let disposed = false
    let created: ReaderEngine | null = null
    useReader.setState({ bookId })
    const load = async (): Promise<void> => {
      const lib = await window.folio.getLibrary()
      useAppStore.getState().setSettings(lib.settings)
      const fonts = lookForFonts(chosenFamilies(lib.settings.reader))
      const record = lib.books.find((b) => b.id === bookId)
      if (!record) throw new Error(`Book ${bookId} not found`)
      // until the text is read, the metadata says whether the book is Simplified (its
      // fonts then have the right faces from the first page)
      useReader.setState({ book: record, simplifiedBook: /^zh[-_](cn|hans|sg)\b/i.test(record.language ?? '') })
      document.title = record.title
      // only the engine the book needs, with its library (pdf.js or epub.js): fetched while the file is read
      void (record.format === 'pdf' ? import('./engine/pdf-engine') : import('./engine/epub-engine')).catch(() => undefined)
      const data = await window.folio.getBookData(bookId)
      // (at once: what another PC changes while the file is read goes onto it, see takeMarks)
      useReader.setState({ data })
      placeOpened(data)
      const { file, made } = await readBook(record, data)
      const hash = hashOf(record, file).catch(() => record.hash)
      // a book its publisher set in vertical lines opens in them, until the reader says otherwise
      const layout = record.format === 'epub' || made ? await publishedLayout(made ?? file).catch(() => REFLOWABLE) : REFLOWABLE
      // fixed pages turn the way the reader chose for this book, or else as the book says
      const rightToLeft = layout.fixed ? (data.rightToLeft ?? layout.rightToLeft) : layout.rightToLeft
      const chinese = layout.vertical && data.chinese?.vertical === undefined ? { ...data.chinese, vertical: true } : data.chinese
      useReader.setState((s) => ({
        data: { ...s.data, chinese },
        verticalBook: layout.vertical,
        fixedLayout: layout.fixed,
        onePage: !!layout.onePage,
        rtlBook: rightToLeft
      }))
      // the first page is laid out in the reader's installed font, not again once it is found
      await Promise.race([fonts, new Promise((resolve) => setTimeout(resolve, LONGEST_FONT_WAIT))])
      const opened = await hash
      if (disposed || !viewportRef.current) return
      const app = useAppStore.getState()
      const kind = record.format === 'pdf' ? 'pdf' : 'epub'
      const shown = bookSettings(app.settings.reader, isChineseStyled(useReader.getState()))
      const readerSettings = engineSettings(shown, kind, chinese, pageScript(), pixelRatio(), layout.fixed)
      const th = readerThemeColors(app.settings.reader, app.systemDark)
      const events = makeEvents(bookId)
      const container = viewportRef.current
      if (record.format === 'pdf') {
        const { PdfEngine } = await loadEngine(() => import('./engine/pdf-engine'))
        created = new PdfEngine({
          data: file,
          container,
          events,
          settings: readerSettings,
          theme: th,
          initialLocation: data.location,
          initialScale: data.pdfScale,
          onScaleChange: (scale) => {
            const engine = getEngine()
            if (isPdf(engine)) useReader.setState({ pageZoom: engine.zoomPercent })
            void window.folio.saveBookData(bookId, { pdfScale: scale })
          },
          askPassword: (wrong) =>
            promptDialog({
              title: t(wrong ? 'pdfPasswordWrong' : 'pdfPasswordTitle'),
              body: t(wrong ? 'pdfPasswordWrongBody' : 'pdfPasswordBody'),
              inputType: 'password',
              okLabel: t('open')
            })
        })
      } else {
        let epubData = made ?? file
        let cjk: boolean | undefined
        // where a book converted from plain text opens the first time: past Project
        // Gutenberg's notice, at its text
        let textStart: string | undefined
        let kept = data.location
        if (record.format === 'txt') {
          const lang = app.settings.language
          const bytes = new Uint8Array(file)
          const partLabel = (n: number): string => (lang === 'en' ? `Part ${n}` : `第 ${n} 部分`)
          const converted = await txtToEpub(bytes, record.title, partLabel)
          epubData = converted.epub
          cjk = converted.book.cjk
          textStart = converted.start
          // (another PC's can come later: the book's chapters are not held till then, a novel's are long)
          let chapters: TxtChapter[] | undefined = converted.book.chapters
          const converts = readerSettings.traditional || readerSettings.simplified
          const oneForm = converts && hasOldPlaces(useReader.getState().data) ? await loadOneForm().catch(() => undefined) : undefined
          placeMoved(movePlaces(opened, placeFinder(bytes, () => chapters ?? parseTxt(bytes, record.title, partLabel).chapters, oneForm)))
          chapters = undefined
          kept = useReader.getState().data.location
        }
        const { EpubEngine } = await loadEngine(() => import('./engine/epub-engine'))
        created = new EpubEngine({
          data: epubData,
          container,
          events,
          settings: readerSettings,
          theme: th,
          initialLocation: kept ?? textStart,
          initialProgress: data.progress,
          // locations taken on an older version of the chapter markup are generated again
          cachedLocations: data.locationsVersion === LOCATIONS_VERSION ? data.locations : undefined,
          cachedPageCounts: data.pageCounts,
          cjk,
          verticalBook: layout.vertical,
          fixedLayout: layout.fixed,
          rightToLeft,
          onePage: layout.onePage,
          pageZoom: data.pageZoom,
          onPageZoom: (pageZoom) => {
            useReader.setState({ pageZoom: Math.round(pageZoom * 100) })
            void window.folio.saveBookData(bookId, { pageZoom })
          },
          damaged: t('damagedChapter')
        })
      }
      setEngine(created, opened)
      useReader.setState({ engineKind: created.kind })
      await created.open()
      if (disposed) return
      created.setAnnotations(drawable(useReader.getState().data.annotations))
      useReader.setState({ status: 'ready', toc: created.getToc() })
      void detectChinese(created, chinese)
      useReader.setState({ pageZoom: created.zoomPercent })
      if (!record.metadataReady) {
        const md = created.getMetadata()
        const patch: Partial<BookRecord> = { metadataReady: true }
        if (md.title?.trim()) patch.title = md.title.trim()
        if (md.author?.trim()) patch.author = md.author.trim()
        void window.folio.updateBook(bookId, patch)
      }
      scheduleChromeHide()
    }
    load().catch((err) => {
      console.error('Failed to open book', err)
      const message = String(err?.message ?? err)
      // (one added before the library looked for it: it says so from now on)
      if (message === LOCKED_BOOK) void window.folio.updateBook(bookId, { locked: true })
      // the book's file has gone missing: said as much, not "damaged"
      if (!disposed) useReader.setState({ status: 'error', error: message.includes(BOOK_FILE_MISSING) ? BOOK_FILE_MISSING : message })
    })
    return () => {
      disposed = true
      stopReadAloud()
      created?.destroy()
      stopSpeaking()
      setEngine(null)
    }
  }, [bookId, openings])

  // Keep settings and the book record in sync with other windows.
  useEffect(() => {
    const offSettings = window.folio.onSettingsChanged((s) => useAppStore.getState().setSettings(s))
    const offData = window.folio.onBookDataChanged((id, data) => {
      if (id !== bookId) return
      placeCame(data)
      takeMarks(data)
    })
    const offLibrary = window.folio.onLibraryChanged((state) => {
      useAppStore.getState().setSettings(state.settings)
      const record = state.books.find((b) => b.id === bookId)
      if (record) {
        // (the library is sent whole when any book changes: this one may not have)
        if (JSON.stringify(record) === JSON.stringify(useReader.getState().book)) return
        useReader.setState({ book: record })
        document.title = record.title
      } else {
        window.folio.closeWindow()
      }
    })
    const offFull = window.folio.onFullScreenChanged((full) => useReader.setState({ fullScreen: full }))
    void window.folio.isFullScreen().then((full) => useReader.setState({ fullScreen: full }))
    return () => {
      offSettings()
      offLibrary()
      offData()
      offFull()
    }
  }, [bookId])

  // Apply appearance changes to the engine.
  useEffect(() => {
    if (status !== 'ready') return
    // the page is set again (other type, spacing or paper): a note's mark moves, and its slip
    // is put away rather than left where the mark was
    const setAs = JSON.stringify([engSettings, theme])
    const { bookNote, lookup, person } = useReader.getState()
    if (pageSetAs && pageSetAs !== setAs && (bookNote || lookup || person)) useReader.setState({ bookNote: null, lookup: null, person: null })
    pageSetAs = setAs
    const engine = getEngine()
    void engine?.applySettings(engSettings, theme).then(() => {
      // showing a book in Traditional relabels its contents
      if (engine.getToc() !== useReader.getState().toc) useReader.setState({ toc: engine.getToc() })
    })
  }, [engSettings, theme, status])

  // Who is who in a novel, once its first page is there; and which words are no names in this book.
  const names = !!storedSettings.whoIsThis
  useEffect(() => {
    const engine = getEngine()
    if (status === 'ready' && isEpub(engine)) engine.knowPeople(names)
  }, [status, names])
  const notNames = useReader((s) => s.data.notNames)
  useEffect(() => {
    if (status === 'ready' && names) void tellNotNames()
  }, [status, names, notNames, script])

  // A book shown in the other characters has its title and its author shown in them too.
  const { traditional, taiwanTerms, simplified, mainlandTerms } = engSettings
  const title = book?.title ?? ''
  const author = book?.author ?? ''
  useEffect(() => {
    let live = true
    // (a name has no terms in it: 布尔加科夫 isn't a boolean, 布林)
    const names = loadDisplayConverter({ traditional, taiwanTerms: false, simplified, mainlandTerms: false })
    void Promise.all([loadDisplayConverter({ traditional, taiwanTerms, simplified, mainlandTerms }), names]).then(([convert, convertNames]) => {
      if (!live) return
      const shown = convert ? convert(title) : title
      useReader.setState({ shownTitle: shown, shownAuthor: convertNames ? convertName(author, convertNames) : author })
      if (shown) document.title = shown
    })
    return () => {
      live = false
    }
  }, [title, author, traditional, taiwanTerms, simplified, mainlandTerms])

  // Theme → chrome colours + native caption buttons.
  useEffect(() => {
    document.documentElement.dataset.appearance = theme.dark ? 'dark' : 'light'
    document.documentElement.dataset.theme = theme.id
    window.folio.setTitleBarColors({
      color: theme.titlebar.color,
      symbolColor: chromeVisible ? theme.titlebar.symbolColor : theme.titlebar.idleSymbolColor
    })
  }, [theme, chromeVisible])

  // Keyboard, mouse activity, wheel on the margins.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => handleKey(e)
    const onMove = (e: MouseEvent): void => pointerMoved(e)
    const stage = stageRef.current
    const onStageWheel = (e: WheelEvent): void => {
      if ((e.target as HTMLElement).closest?.('.popover, .notes-sidebar')) return
      handleWheel(e)
    }
    // a click on the toolbar or a button on the stage (a page arrow, the way back) leaves the
    // keys with the page: a button that kept the focus would keep the arrows and Space too
    // (the keyboard still reaches it with Tab)
    const onPointerDown = (e: MouseEvent): void => {
      readerGoesOn()
      // ...and so does a choice picked with the mouse in Reading settings (a paper, a style), and
      // somebody in the list of the book's people
      if ((e.target as HTMLElement).closest?.('.reader-toolbar button, .reader-stage button, .reading-pane [role="radio"], .reading-pane [role="option"], .people-list button')) {
        e.preventDefault()
      }
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('mouseup', sideButton)
    stage?.addEventListener('wheel', onStageWheel, { passive: false })
    const leaveFinger = stage && followFinger(stage, touched)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('mouseup', sideButton)
      stage?.removeEventListener('wheel', onStageWheel)
      leaveFinger?.()
    }
  }, [])

  // Reading time for Reading Goals: counted while the window is focused and
  // the reader is active, or while a voice reads the book aloud (as an audiobook's
  // listening time is). Also keeps the display awake while reading.
  useEffect(() => {
    const unsub = useReader.subscribe((s, prev) => {
      if (s.relocation !== prev.relocation) markActivity()
    })
    const onActivity = (): void => markActivity()
    window.addEventListener('keydown', onActivity)
    window.addEventListener('mousemove', onActivity)
    window.addEventListener('wheel', onActivity)
    const tick = setInterval(() => {
      const ready = useReader.getState().status === 'ready'
      if (ready && ((document.hasFocus() && Date.now() - lastActivity < ACTIVE_WINDOW_MS) || isReadingAloud())) {
        window.folio.addReadingTime(TICK_SECONDS, useReader.getState().bookId)
      }
    }, TICK_SECONDS * 1000)
    return () => {
      unsub()
      clearInterval(tick)
      window.removeEventListener('keydown', onActivity)
      window.removeEventListener('mousemove', onActivity)
      window.removeEventListener('wheel', onActivity)
      window.folio.setKeepAwake(false)
    }
  }, [])

  // Flush the reading position when the window closes, if it moved since it was sent: a window
  // left open at an old page would take back the place read to since on another PC. (Sent with
  // nothing in it, it still waits until what was sent before has arrived: a highlight just made.)
  useEffect(() => {
    const flush = (): void => {
      // (gone to another place a moment ago: its pages are still coming in)
      const gone = getEngine()?.untold?.()
      if (gone) saveLocation(gone.place, gone.progress)
      if (useReader.getState().data.location) window.folio.saveBookDataSync(bookId, placeAtClosing())
    }
    window.addEventListener('beforeunload', flush)
    return () => window.removeEventListener('beforeunload', flush)
  }, [bookId])

  // Keep the toolbar visible while something is open.
  useEffect(() => {
    if (panel || notesOpen) useReader.setState({ chromeVisible: true })
    else scheduleChromeHide()
  }, [panel, notesOpen])

  const engine = getEngine()
  const rootStyle = {
    '--r-bg': theme.bg,
    '--r-text': theme.text,
    '--r-secondary': theme.secondary,
    '--margin-x': `${verticalBox ? verticalBox.side : margin}px`,
    ...(verticalBox ? { '--v-top': `${verticalBox.top}px`, '--v-bottom': `${verticalBox.bottom}px` } : {}),
    '--viewport-trim-w': `${viewportTrim.w}px`,
    '--viewport-trim-h': `${viewportTrim.h}px`
  } as React.CSSProperties

  return (
    <div
      className={`reader-root paper-${theme.id}${theme.texture ? ' textured' : ''}${engSettings.scrolled ? ` is-scrolled scroll-${engSettings.scrollMode}` : ' is-paginated'}${verticalBox ? ' is-vertical' : ''}${fixedLayout ? ' is-fixed' : ''}${kind ? ` kind-${kind}` : ''}${
        chromeVisible ? '' : ' chrome-idle'
      }`}
      style={rootStyle}
    >
      <Toolbar
        refs={{ toc: tocRef, appearance: appearanceRef, search: searchRef }}
        title={shownTitle}
        bookmarked={bookmarked}
        onHoverChange={(h) => {
          pointerOverToolbar = h
          setHover(h)
          if (h) revealChrome()
        }}
      />
      <div className="reader-body">
        {notesOpen && <NotesSidebar />}
        <div className="reader-stage" ref={stageRef}>
          <div className="reader-viewport" ref={viewportRef} />
          {!engSettings.scrolled && status === 'ready' && (
            <>
              <button
                className="page-arrow left"
                aria-label={t(leftGoesOn ? 'nextPage' : 'previousPage')}
                disabled={leftGoesOn ? atEnd : atStart}
                onClick={() => {
                  clearJump()
                  if (leftGoesOn) engine?.next()
                  else engine?.prev()
                }}
              >
                <IconChevronLeft />
              </button>
              <button
                className="page-arrow right"
                aria-label={t(leftGoesOn ? 'previousPage' : 'nextPage')}
                disabled={leftGoesOn ? atStart : atEnd}
                onClick={() => {
                  clearJump()
                  if (leftGoesOn) engine?.prev()
                  else engine?.next()
                }}
              >
                <IconChevronRight />
              </button>
            </>
          )}
          {status === 'ready' && <Footer scrolled={engSettings.scrolled} />}
          {status === 'ready' && <ReadAloudBar />}
          {status === 'ready' && <JumpHistory go={goBackOrOn} />}
          {status === 'ready' && <RatingAsk />}
          {status === 'loading' && (
            <div className="reader-overlay">
              <div className="spinner" />
              <span>{t('opening')}</span>
            </div>
          )}
          {status === 'ready' && <ReaderNotice />}
          {status === 'error' && error === BOOK_FILE_MISSING && <MissingBookFile />}
          {status === 'error' && error !== BOOK_FILE_MISSING && (
            <div className="reader-overlay error">
              {/* a book locked by DRM, a PDF by a password, or a Kindle book in KFX is no damaged file: say why it is not open */}
              {/* (nor is a book the app can't open because its own files are damaged) */}
              <strong>
                {withAppName(t(error === APP_FILES_DAMAGED ? 'openAppDamaged' : error === LOCKED_BOOK ? 'openLocked' : error === PDF_PASSWORD_REFUSED ? 'pdfPasswordTitle' : error === OTHER_KINDLE ? 'openOtherKindle' : 'openFailed'))}
              </strong>
              <span>
                {withAppName(t(error === APP_FILES_DAMAGED ? 'openAppDamagedBody' : error === LOCKED_BOOK ? 'openLockedBody' : error === PDF_PASSWORD_REFUSED ? 'pdfPasswordRefused' : error === OTHER_KINDLE ? 'openOtherKindleBody' : 'openFailedBody'))}
              </span>
              <button className="btn" onClick={() => void window.folio.showLibrary()}>
                {t('backToLibrary')}
              </button>
            </div>
          )}
        </div>
      </div>
      {panel === 'toc' && <TocPanel anchorRef={tocRef} />}
      {panel === 'appearance' && <ReadingPane />}
      {panel === 'search' && <SearchPanel anchorRef={searchRef} />}
      <SelectionMenu />
      <BookNotePopover />
      <DictionarySlip />
      <PersonCard />
      <NoteEditor />
      <MenuHost />
      {cardDraft && <CardComposer key={cardDraft.id} draft={cardDraft} />}
      <DialogHost />
    </div>
  )
}

// Exposed for diagnostics in development / e2e tests.
;(window as unknown as { __folioReader: unknown }).__folioReader = {
  getEngine,
  useReader,
  translate,
  readAloud: readAloudTestApi
}
