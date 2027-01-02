/**
 * The people of a Chinese novel on its pages: takes the book's text for the Worker that finds them
 * (people/), a file at a time while the reader is idle; shows that a name can be pressed as the
 * mouse is over it; and tells of the one that is pressed.
 *
 * The underline and the card are for the very name under the pointer, or there is none: a page is
 * made of its file (other characters, spaces, joiners), so what the file has at a place is looked
 * for in what the page shows there, letter by letter.
 */
import type Contents from 'epubjs/types/contents'
import type Section from 'epubjs/types/section'
import { isChineseText } from '../chinese'
import { indexPeople } from '../people/index-book'
import type { Mention, PeopleIndex, Place, SectionText } from '../people/types'
import { madeForTouch } from '../touch'
import type { ThemeColors } from '../themes'
import { isLetter, type PlainText, placeOfLetter, placeOfPoint, plainText, rangeOfWords } from './plain-text'
import { type Kind, kindOfFile, kindOfTitle, markApart, namesChapter, namesContents, noteLinks } from './story'
import { aroundRange, characterAt } from './text-ranges'
import type { AskedPerson } from './types'

/** With fewer people than this, a book is no novel: an essay, a cookbook. */
const FEWEST = 5
/** How long files are read at a time before the window has its turn, ms. */
const SLICE_MS = 16
/** How long a file's notes are looked for, ms: an edition with a thousand takes ten, a book made to keep the reader waiting has no end of them. */
const NOTES_MS = 100
/** How often what is under the mouse is looked for, ms. */
const LOOK_MS = 40
/**
 * With more elements than this the browser takes longer than a frame to mark words in a chapter: it
 * paints all of it again (24,000 paragraphs, a whole book in one file, a second each time). There a
 * name has only the mouse's hand.
 */
const MOST_MARKED = 2500
/** What a press is for already: links and controls. */
const PRESSED_ITSELF = 'a[href], area[href], button, input, select, textarea, label, summary, audio, video'
/** The name under the mouse, and the one whose sentence has been gone to (::highlight, and on the element they are in). */
const UNDER_MOUSE = 'folio-name'
const GONE_TO = 'folio-name-there'

/** An entry of the contents, and the file it is in. */
export interface Listed {
  label: string
  target: string
  level: number
  spineIndex: number
}

/** What the book gives for it. */
export interface PeopleHost {
  sections(): Section[]
  /** the contents once they are all known, in reading order */
  contents(): Promise<Listed[]>
  /** the opening text of the book */
  sample(): Promise<string>
  /** a chapter in a document of its own, its text as the page shows it */
  read(section: Section): Promise<Document>
  /** where an entry of the contents, or a link of a chapter, leads in a chapter: to an element, or a letter */
  placeIn(doc: Document, target: string): [Node, number] | null
  /** the file a link of a chapter leads to, and the place in it */
  fileOf(section: Section, link: string): { index: number; target: string } | null
  /** resolves once the pages are still and the reader idle */
  quiet(): Promise<void>
  /** the chapters that are shown */
  shown(): Contents[]
  /** whether a highlight of the reader's is at a point of a chapter */
  highlighted(contents: Contents, x: number, y: number): boolean
  /** changes when the pages in view do */
  movedAt(): number
  onPerson(asked: AskedPerson): void
  /** whether a press at a name's place only puts something away that was open over the page */
  putsAway(place: Place): boolean
  onPeople(count: number): void
}

const indexOf = (contents: Contents): number => (contents as unknown as { sectionIndex: number }).sectionIndex

/** A part of a file, from a letter on: an entry of the contents, or what stands before the first (without a label). */
interface Part {
  at: number
  label: string
  kind: Kind
}

interface HighlightWindow {
  CSS: { highlights: Map<string, unknown> }
  Highlight: new (...ranges: Range[]) => unknown
}

/** Words in a chapter on the page, and where in the window they were drawn. */
interface Drawn {
  contents: Contents
  range: Range
  box: DOMRect
}

interface Found extends Drawn {
  mention: Mention
}

/** Words that are marked, and the element they are in. */
interface Marked extends Drawn {
  on: Element
}

function boxOf(contents: Contents, range: Range): DOMRect {
  const frame = (contents.window.frameElement as HTMLElement | null)?.getBoundingClientRect()
  const box = range.getClientRects()[0]
  return new DOMRect((frame?.left ?? 0) + (box?.left ?? 0), (frame?.top ?? 0) + (box?.top ?? 0), box?.width, box?.height)
}

/** Whether words are where they were drawn. (A page is told of a while after it has moved: a name can have been pressed by then.) */
function stays({ contents, range, box }: Drawn): boolean {
  if (!contents.window?.frameElement?.isConnected) return false
  const now = boxOf(contents, range)
  return !!now.width && Math.abs(now.left - box.left) <= 2 && Math.abs(now.top - box.top) <= 2
}

export class BookPeople {
  index: PeopleIndex | null = null
  /** the parts of each file, once its text was taken */
  private parts: Part[][] = []
  /** the names in the chapters shown */
  private names = new Map<number, Mention[]>()
  private plain = new WeakMap<Document, PlainText>()
  /** ends what is going on for the text as it was taken: the taking, the Worker, the listening */
  private run: AbortController | null = null
  private notNames: readonly string[] = []
  /** the name that was asked about last */
  private asked: Drawn | undefined
  /** the names that are marked, by what for (UNDER_MOUSE, GONE_TO) */
  private marked = new Map<string, Marked>()
  /** resolves once the text has been taken, or isn't any more */
  taken: Promise<void> = Promise.resolve()

  constructor(private readonly book: PeopleHost) {}

  /** Finds the people of the book; again when its characters are shown in another way. */
  start(): void {
    this.stop()
    const { signal } = (this.run = new AbortController())
    const text = this.take(signal)
    this.taken = text.then(
      () => undefined,
      () => undefined
    )
    void this.find(text, signal)
  }

  private async find(text: Promise<SectionText[] | undefined>, signal: AbortSignal): Promise<void> {
    let index: PeopleIndex | undefined
    const { notNames } = this
    try {
      const sections = await text
      if (sections && !signal.aborted) index = await indexPeople(sections, notNames, signal)
      if (index && notNames !== this.notNames) await index.exclude(this.notNames)
    } catch (err) {
      if (!signal.aborted) console.warn('the people of the book could not be found', err)
    }
    if (signal.aborted) return
    if (!index || index.count < FEWEST) {
      index?.close()
      this.book.onPeople(0)
      return
    }
    this.index = index
    for (const contents of this.book.shown()) this.attend(contents)
    this.book.onPeople(index.count)
  }

  /** Forgets them, and leaves the pages as they were. */
  stop(): void {
    for (const name of [...this.marked.keys()]) this.unmark(name)
    this.asked = undefined
    this.run?.abort()
    this.run = null
    if (!this.index) return
    this.index.close()
    this.index = null
    this.names.clear()
    this.book.onPeople(0)
  }

  /** The names the reader has said are none. */
  async exclude(names: readonly string[]): Promise<void> {
    this.notNames = names
    const { index } = this
    if (!index) return
    await index.exclude(names)
    if (this.index !== index) return
    this.names.clear()
    this.unmark(UNDER_MOUSE)
    for (const contents of this.book.shown()) void this.namesIn(indexOf(contents))
    this.book.onPeople(index.count)
  }

  // ------------------------------------------------------------- the book's text

  /** The book's text, a file at a time; undefined for a book that isn't Chinese, or once it isn't wanted any more. */
  private async take(signal: AbortSignal): Promise<SectionText[] | undefined> {
    if (!isChineseText(await this.book.sample())) return undefined
    const listed = await this.book.contents()
    const other = othersOf(listed)
    const entries = new Map<number, { entry: Listed; other: boolean }[]>()
    for (const [i, entry] of listed.entries()) entries.set(entry.spineIndex, [...(entries.get(entry.spineIndex) ?? []), { entry, other: other[i] }])
    /** what a file without an entry is: what stands before the first, where they list a story, is a cover, a blurb, a page of rights */
    let on: Kind = listed.length > 1 && other.includes(false) ? 'other' : 'story'
    /** the notes of each file that marks in the text lead to */
    const notes = new Map<number, Set<string>>()
    const taken: SectionText[] = []
    this.parts = []
    let began = -Infinity
    let moved = NaN
    for (const file of this.book.sections()) {
      if (performance.now() - began > SLICE_MS || moved !== this.book.movedAt()) {
        await this.book.quiet()
        began = performance.now()
        moved = this.book.movedAt()
      }
      if (signal.aborted) return undefined
      // (one that can't be read says so on its page)
      const doc = await this.book.read(file).catch(() => null)
      if (signal.aborted) return undefined
      if (!doc) {
        taken.push({ text: '', kind: 'other', headings: [] })
        this.parts.push([])
        continue
      }
      const until = performance.now() + NOTES_MS
      for (const link of noteLinks(doc)) {
        if (performance.now() > until) break
        const to = this.book.fileOf(file, link)
        if (to) notes.set(to.index, (notes.get(to.index) ?? new Set()).add(to.target))
      }
      markApart(doc, notes.get(file.index) ?? [], until)
      const plain = plainText(doc.body ?? doc.documentElement)
      const said = kindOfFile(doc)
      const parts = (entries.get(file.index) ?? [])
        .map(({ entry, other }): Part => {
          const isOther = other || (said === 'other' && !namesChapter(entry.label))
          return { at: this.startOf(doc, plain, entry), label: entry.label, kind: isOther ? 'other' : 'story' }
        })
        .sort((a, b) => a.at - b.at)
      // (notes at the end of a book, out of its reading order, are no chapter, and say nothing of what comes after them)
      const unlisted = !file.linear ? 'other' : parts.length ? on : (said ?? kindOfHeading(plain) ?? on)
      if (!parts.length || parts[0].at > 0) parts.unshift({ at: 0, label: '', kind: unlisted })
      if (file.linear) on = parts[parts.length - 1].kind
      taken.push(sortedOut(plain, parts))
      this.parts.push(parts)
    }
    return taken
  }

  /** The letter of a file's text an entry of the contents starts at. */
  private startOf(doc: Document, plain: PlainText, { target }: Listed): number {
    const place = this.book.placeIn(doc, target)
    return place ? placeOfPoint(plain, ...place) : 0
  }

  /** What the contents call the chapter a place is in. */
  labelOf({ chapter, at }: Place): string | undefined {
    for (let i = Math.min(chapter, this.parts.length - 1); i >= 0; i--) {
      const part = this.parts[i].filter((part) => part.label && (i < chapter || part.at <= at)).pop()
      if (part) return part.label
    }
    return undefined
  }

  /** Where a place of the book's text is in its file. */
  async whereIs({ chapter, at }: Place): Promise<{ cfi: string; label?: string } | undefined> {
    const file = this.book.sections()[chapter]
    if (!file) return undefined
    const doc = await this.book.read(file)
    const range = rangeOfWords(plainText(doc.body ?? doc.documentElement), at, 1)
    return range && { cfi: file.cfiFromRange(range), label: this.labelOf({ chapter, at }) }
  }

  // ------------------------------------------------------------------ the page

  /** A chapter on the page has its names told of, once they are known. */
  attend(contents: Contents): void {
    const signal = this.run?.signal
    if (!this.index || !signal || signal.aborted) return
    void this.namesIn(indexOf(contents))
    const doc = contents.document
    const passive = { signal, passive: true }
    let last: MouseEvent | undefined
    doc.addEventListener(
      'mousemove',
      (e) => {
        // (a finger has no mouse over the page, whatever the browser makes of it)
        if (madeForTouch(e)) return
        if (!last) {
          setTimeout(() => {
            const at = last
            last = undefined
            if (!signal.aborted && at) this.point(at.buttons ? undefined : this.nameAt(contents, at.clientX, at.clientY))
          }, LOOK_MS)
        }
        last = e
      },
      passive
    )
    doc.addEventListener('mouseleave', () => {
      last = undefined
      this.unmark(UNDER_MOUSE)
    }, passive)
    doc.addEventListener('mousedown', () => this.unmark(GONE_TO), passive)
    doc.addEventListener('click', (e) => this.pressed(contents, e), passive)
  }

  /** The names in a chapter, once; for what is pressed later, they are then there at once. */
  private async namesIn(chapter: number): Promise<void> {
    const { index, names } = this
    if (!index || names.has(chapter)) return
    names.set(chapter, [])
    try {
      const found = await index.mentions(chapter)
      if (this.index === index) names.set(chapter, found)
    } catch (err) {
      console.warn('the names of a chapter could not be told', err)
    }
  }

  private textOf(doc: Document): PlainText {
    let plain = this.plain.get(doc)
    if (!plain) this.plain.set(doc, (plain = plainText(doc.body)))
    return plain
  }

  /** The name at a point of a page, and where it is drawn: none where a press is for something else. */
  private nameAt(contents: Contents, x: number, y: number): Found | undefined {
    const names = this.names.get(indexOf(contents))
    if (!names?.length) return undefined
    const doc = contents.document
    const letter = characterAt(doc, x, y)
    // (the space a paragraph begins with is not the name after it)
    if (!letter || !isLetter(letter.node, letter.index) || letter.node.parentElement?.closest(PRESSED_ITSELF)) return undefined
    const plain = this.textOf(doc)
    const at = placeOfLetter(plain, letter.node, letter.index)
    const mention = at === undefined ? undefined : mentionAt(names, at)
    if (!mention || !reads(plain.text, mention) || this.book.highlighted(contents, x, y)) return undefined
    const range = rangeOfWords(plain, mention.at, mention.length)
    return range && { mention, contents, range, box: boxOf(contents, range) }
  }

  private pressed(contents: Contents, e: MouseEvent): void {
    // (a finger's tap is the window's to tell of: the sides of the page turn it)
    if (e.button || e.detail > 1 || e.defaultPrevented || (e as PointerEvent).pointerType === 'touch' || madeForTouch(e)) return
    if (!this.nothingSelected(contents)) return
    const found = this.nameAt(contents, e.clientX, e.clientY)
    if (found && !this.book.putsAway(found.mention)) this.ask(found, true)
  }

  private nothingSelected(contents: Contents): boolean {
    return contents.document.getSelection()?.isCollapsed ?? true
  }

  /** Asks who it is that a finger has tapped; whether it has tapped a name. */
  tapped(e: MouseEvent): boolean {
    const contents = this.book.shown().find(({ window }) => window === e.view)
    const found = contents && this.nothingSelected(contents) ? this.nameAt(contents, e.clientX, e.clientY) : undefined
    if (found) this.ask(found)
    return !!found
  }

  private ask({ contents, mention, range }: Found, byMouse = false): void {
    this.tell(contents, mention.name, { chapter: mention.chapter, at: mention.at }, range, byMouse ? { pressedAt: performance.now() } : {})
  }

  /** Whether the name asked about is where its card was opened beside it. */
  askedStays(): boolean {
    return !!this.asked && stays(this.asked)
  }

  /** Tells the window of a name: who, where in the book, and where on the screen. */
  private tell(contents: Contents, name: string, place: Place, range: Range, how: Pick<AskedPerson, 'byKeyboard' | 'pressedAt'>): void {
    const frame = (contents.window.frameElement as HTMLElement | null)?.getBoundingClientRect() ?? new DOMRect()
    const inWindow = (r: DOMRect): DOMRect => new DOMRect(frame.left + r.x, frame.top + r.y, r.width, r.height)
    const { rect, line, flow } = aroundRange(
      range,
      (part) => frame.left + part.right > 0 && frame.left + part.left < window.innerWidth && frame.top + part.bottom > 0 && frame.top + part.top < window.innerHeight
    )
    this.asked = { contents, range, box: boxOf(contents, range) }
    this.book.onPerson({ name, place, anchor: { rect: inWindow(rect), line: inWindow(line), flow }, ...how })
  }

  /** Asks who it is that the reader has selected: any words, a name or not. */
  askSelected(): void {
    for (const contents of this.book.shown()) {
      const selection = contents.document.getSelection()
      if (!this.index || !selection?.rangeCount || selection.isCollapsed) continue
      const range = selection.getRangeAt(0).cloneRange()
      const plain = this.textOf(contents.document)
      const [from, to] = [placeOfPoint(plain, range.startContainer, range.startOffset), placeOfPoint(plain, range.endContainer, range.endOffset)]
      const name = plain.text.slice(from, to).replace(/\n/g, '')
      // (from a menu: the keys go to the card when it was chosen with one)
      if (name) this.tell(contents, name, { chapter: indexOf(contents), at: from }, range, { byKeyboard: true })
      return
    }
  }

  /** The place of a point of a chapter that is shown: of the first letter after it. */
  placeOf(contents: Contents, node: Node, offset: number): Place {
    return { chapter: indexOf(contents), at: placeOfPoint(this.textOf(contents.document), node, offset) }
  }

  // ------------------------------------------------------------------ the marks

  /** Marks the name under the mouse, or that there is none. */
  private point(found: Found | undefined): void {
    const was = this.marked.get(UNDER_MOUSE)
    if (found && was?.contents === found.contents && was.range.compareBoundaryPoints(Range.START_TO_START, found.range) === 0) return
    this.unmark(UNDER_MOUSE)
    if (found) this.mark(UNDER_MOUSE, found)
  }

  /** Shows the words at a place that has been gone to, until the page is pressed or turned. */
  showWords({ chapter, at }: Place, length: number): void {
    const contents = this.book.shown().find((contents) => indexOf(contents) === chapter)
    const range = contents && this.run && rangeOfWords(this.textOf(contents.document), at, length)
    if (range) this.mark(GONE_TO, { contents, range, box: boxOf(contents, range) })
  }

  private mark(name: string, { contents, range, box }: Drawn): void {
    if (contents.document.getElementsByTagName('*').length <= MOST_MARKED) {
      const view = contents.window as unknown as HighlightWindow
      view.CSS.highlights.set(name, new view.Highlight(range))
    }
    const around = range.commonAncestorContainer
    const on = (around.nodeType === 1 ? around : around.parentElement) as Element
    on.setAttribute(`data-${name}`, '')
    this.marked.set(name, { contents, range, box, on })
  }

  private unmark(name: string): void {
    const was = this.marked.get(name)
    if (!was) return
    this.marked.delete(name)
    ;(was.contents.window as unknown as HighlightWindow | null)?.CSS?.highlights.delete(name)
    was.on.removeAttribute(`data-${name}`)
  }

  /** The pages in view have moved: what was under the mouse isn't any more, unless that was before. */
  moved(): void {
    for (const [name, was] of [...this.marked]) if (!stays(was)) this.unmark(name)
  }
}

/** Which entries of the contents aren't of the story: by their titles, and with those all that is under them. */
function othersOf(listed: Listed[]): boolean[] {
  const above: { level: number; other: boolean }[] = []
  return listed.map(({ label, level }) => {
    while (above.length && above[above.length - 1].level >= level) above.pop()
    const own = kindOfTitle(label) === 'other'
    const other = own || (!!above[above.length - 1]?.other && !namesChapter(label))
    // (some contents have themselves above all of the chapters)
    above.push({ level, other: other && !namesContents(label) })
    return other
  })
}

/** A file's text with what of it is no story: its headings, titles of the contents that it has as they are, and whole parts. */
function sortedOut({ text, headings }: PlainText, parts: Part[]): SectionText {
  const whole = parts.every(({ kind }) => kind === 'other')
  const apart = [...headings]
  for (const [i, { at, label, kind }] of parts.entries()) {
    const title = label.replace(/\s+/g, '')
    if (kind === 'other' && !whole) apart.push([at, parts[i + 1]?.at ?? text.length])
    else if (title && text.startsWith(title, at)) apart.push([at, at + title.length])
  }
  return { text, kind: whole ? 'other' : 'story', headings: joined(apart) }
}

/** What a file that the contents don't have says it is, when a heading begins it. */
function kindOfHeading({ text, headings }: PlainText): Kind | undefined {
  const [first] = headings
  if (!first || first[0] > 0) return undefined
  const words = text.slice(...first).split('\n')[0]
  return namesChapter(words) ? 'story' : kindOfTitle(words) === 'other' ? 'other' : undefined
}

/** Parts of a text in order, those that touch or overlap as one. */
function joined(parts: [number, number][]): [number, number][] {
  const out: [number, number][] = []
  for (const [from, to] of [...parts].sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1]
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else if (to > from) out.push([from, to])
  }
  return out
}

/** The name that stands at a letter of a chapter, by halves. */
function mentionAt(names: Mention[], at: number): Mention | undefined {
  let low = 0
  let high = names.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (names[middle].at > at) high = middle
    else low = middle + 1
  }
  const mention = names[low - 1]
  return mention && at < mention.at + mention.length ? mention : undefined
}

/** Whether a page's text has a name where the file has it; one in two parts (姓楊名志) has its letters there, in order. */
function reads(text: string, { at, length, name }: Mention): boolean {
  const there = text.slice(at, at + length)
  if (length === name.length) return there === name
  let from = 0
  return !there.includes('\n') && [...name].every((c) => (from = there.indexOf(c, from) + 1) > 0)
}

/**
 * How a name is marked on a page: with a dotted line in the red of seals, on the left of vertical
 * lines as print has it beside names. (Said with the chapter's other styles, and of the one element
 * it is in: added as a name is pointed at, or for all of them, it would have every style of the
 * chapter worked out again.)
 */
export function nameCss({ dark }: ThemeColors): string {
  const seal = dark ? '224 131 111' : '177 58 44'
  return (
    `\n[data-${UNDER_MOUSE}]::highlight(${UNDER_MOUSE}) { text-decoration: underline dotted 1.5px rgb(${seal}); text-underline-offset: 0.28em; text-underline-position: left; }` +
    `\n[data-${UNDER_MOUSE}] { cursor: pointer !important; }` +
    `\n[data-${GONE_TO}]::highlight(${GONE_TO}) { background-color: rgb(${seal} / ${dark ? 0.34 : 0.16}); }`
  )
}
