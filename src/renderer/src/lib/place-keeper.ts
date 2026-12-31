// The place in a book that another PC has open too: which of this window's is sent to be kept,
// and when there is an offer to go where the other PC has gone on to since the window was left.
// The reader's window (reader/read-on.ts) and the audiobook player's (audio/listen-on.ts) each
// have one.
import type { BookData } from '@shared/types'

export type Place = Pick<BookData, 'location' | 'progress'>
/** Where another PC is, as it is offered. */
export type ElsewherePlace = Required<Place>

/** The reader has gone on here this long, and hasn't gone where another PC is: it isn't offered any more. */
const WENT_ON_MS = 60_000
/** Nothing was done in the window for this long: the reader isn't at it, though it is in front. */
const AWAY_MS = 5 * 60_000

/** What a window has to say of its book. */
export interface BookWindow {
  here(): Place
  /** Whether a place is where the window is: on the page in view, or a moment from it. */
  isHere(location: string): boolean
  /** Whether two places are one, but for where on a page the window begins: a page laid out anew isn't read on in. */
  isOne?(a: string, b: string): boolean
  /** A place as this version of the app has it: one an older version kept can be of another form (reader/txt-places.ts). */
  asNow?(location: string): string
  /** Whether the book goes on in it by itself, with nothing done in the window. */
  isGoingOn?(): boolean
  offered(): ElsewherePlace | null
  /** Shows the offer, or puts it away. */
  offer(place: ElsewherePlace | null): void
}

export class PlaceKeeper {
  /** the place the main process has from this window: the one the book opened at, or sent since */
  private sent: Place = {}
  /** where the main process has the book at, there or where another PC has gone on to since, and when it was gone to (BookData.placeAt) */
  private kept: { location?: string; at: number } = { at: 0 }
  /** where the window was as a place was offered, and since when the reader has gone on from there */
  private atOffer: { from?: string; wentOnSince?: number } = {}
  /** when a reader who wants to stay here last did something here: no other place is offered while they are at it */
  private staying = 0

  constructor(private readonly window: BookWindow) {}

  /** The book opens at its place, as the main process has it. */
  opened({ location, progress, placeAt }: BookData): void {
    this.sent = { location, progress }
    this.kept = { location, at: placeAt ?? 0 }
    this.staying = 0
    this.withdraw()
  }

  private asNow(location: string): string {
    return this.window.asNow?.(location) ?? location
  }

  /**
   * The book opens at its place as this version has it (BookWindow.asNow): it is gone nowhere.
   * `saved`: the main process has it so too; else it keeps the one it has until the reader goes
   * elsewhere.
   */
  moved(saved: boolean): void {
    const was = this.sent.location
    if (was !== undefined) {
      this.sent = { ...this.sent, location: this.asNow(was) }
      if (saved && this.kept.location === was) this.kept = { ...this.kept, location: this.sent.location }
    }
    const offered = this.window.offered()
    if (offered) this.window.offer({ ...offered, location: this.asNow(offered.location) })
  }

  /**
   * Whether another PC's place has come, and the window has gone nowhere since: laid out anew at
   * the place it was left at (its size changes, or the type's), paused, or closed there, it doesn't
   * take that back.
   */
  private leftBehind(): boolean {
    return this.isOne(this.sent.location, this.window.here().location) && this.sent.location !== this.kept.location
  }

  private isOne(a: string | undefined, b: string | undefined): boolean {
    return a === b || (a !== undefined && b !== undefined && !!this.window.isOne?.(a, b))
  }

  /** The place to send, unless another PC's is the later one. */
  toSend(): Place | undefined {
    return this.leftBehind() ? undefined : this.sends(this.window.here())
  }

  /** Notes a place that is sent. */
  sends(place: Place): Place {
    this.sent = place
    // (as the main process times it: the page a book opens at the first time is none gone to)
    if (place.location !== this.kept.location) {
      this.kept = { location: place.location, at: this.kept.location === undefined ? 0 : Math.max(Date.now(), this.kept.at + 1) }
    }
    // (also the place it opened at: after a crash the library has the progress of a while before)
    return place
  }

  /** What is still to be sent of it as the window closes: nothing, if it was. */
  atClosing(): Place {
    const { location, progress } = this.window.here()
    return location === this.sent.location && progress === this.sent.progress ? {} : (this.toSend() ?? {})
  }

  withdraw(): void {
    this.atOffer = {}
    this.window.offer(null)
  }

  /** The book's data has come from the main process: with the place of another PC, if one has gone on since. */
  came({ location, progress, placeAt = 0 }: BookData): void {
    const [known, later] = [this.kept.location, placeAt > this.kept.at]
    this.kept = { location, at: Math.max(this.kept.at, placeAt) }
    // (no news: a highlight has changed, say. It may be a place of this window's own, which has gone on)
    if (location === undefined || location === known || !later) return
    const place = { location: this.asNow(location), progress }
    // (they are back where this window is)
    if (this.isOne(place.location, this.window.here().location) || this.window.isHere(place.location)) return this.withdraw()
    if (typeof progress !== 'number') return
    if (this.window.isGoingOn?.()) {
      // (an offer that was there already leads to the last place, not to one before it)
      if (this.window.offered()) this.window.offer({ ...place, progress })
      return
    }
    // (a page with the focus in it has it as well)
    if (this.staying && document.hasFocus() && Date.now() - this.staying < AWAY_MS) return
    this.staying = 0
    this.atOffer = { from: this.window.here().location }
    this.window.offer({ ...place, progress })
  }

  /**
   * The window has gone on: the offer is over once it is at the place, or the reader has gone on
   * here for a while. `hidden`: the offer is, behind the bar of reading aloud.
   */
  shown(hidden = false): void {
    if (this.staying) this.staying = Date.now()
    const offered = this.window.offered()
    if (!offered) return
    if (this.window.isHere(offered.location)) return this.withdraw()
    if (hidden || this.isOne(this.window.here().location, this.atOffer.from)) return
    this.atOffer.wentOnSince ??= Date.now()
    if (Date.now() - this.atOffer.wentOnSince > WENT_ON_MS) this.withdraw()
  }

  /** The reader stays here: no other place is offered until they have left the window. */
  stay(): void {
    this.withdraw()
    this.staying = Date.now()
  }
}
