// The place in a book that another PC reads too: which of this window's is sent to be kept, and
// the offer to go where the other PC has read on to since the window was left.
import type { BookData } from '@shared/types'
import { getEngine, isPdf, recordJump, useReader } from './reader-store'

type Place = Pick<BookData, 'location' | 'progress'>

/** The reader has read on here this long, and hasn't gone where another PC is: it isn't offered any more. */
const READ_ON_MS = 60_000

/** the place the main process has from this window: the one the book opened at, or sent since */
let sent: Place = {}
/** where the main process has the book at, there or where another PC has read to since, and when it was gone to (BookData.placeAt) */
let kept: { location?: string; at: number } = { at: 0 }
/** where the window was as a place was offered, and since when the reader has read on from there */
let offered: { from?: string; readOnSince?: number } = {}
/** no other place is offered: the reader wants to stay, and hasn't left the window since */
let staying = false

const here = (): Place => {
  const { location, progress } = useReader.getState().data
  return { location, progress }
}

/** The book opens at its place, as the main process has it. */
export function placeOpened({ location, progress, placeAt }: BookData): void {
  sent = { location, progress }
  kept = { location, at: placeAt ?? 0 }
  offered = {}
  staying = false
  useReader.setState({ readOn: null })
}

/**
 * Whether another PC's place has come, and the window has gone nowhere since: laid out anew at the
 * place it was left at (its size changes, or the type's), or closed there, it doesn't take that back.
 */
const leftBehind = (): boolean => sent.location === here().location && sent.location !== kept.location

/** The place to send, unless another PC's is the later one. */
export function placeToSend(): Place | undefined {
  if (leftBehind()) return undefined
  sent = here()
  // (as the main process times it: the page a book opens at the first time is none gone to)
  if (sent.location !== kept.location) kept = { location: sent.location, at: kept.location === undefined ? 0 : Math.max(Date.now(), kept.at + 1) }
  // (also the place it opened at: after a crash the library has the progress of a while before)
  return sent
}

/** What is still to be sent of it as the window closes: nothing, if it was. */
export function placeAtClosing(): Place {
  const { location, progress } = here()
  return location === sent.location && progress === sent.progress ? {} : (placeToSend() ?? {})
}

/** Whether a place is on the page in view. */
function inView(location: string): boolean {
  const engine = getEngine()
  return !!engine?.isBookmarkVisible({ id: '', createdAt: 0, ...(isPdf(engine) ? { page: parseInt(location, 10) } : { cfi: location }) })
}

const withdraw = (): void => {
  offered = {}
  useReader.setState({ readOn: null })
}

/** The book's data has come from the main process: with the place of another PC, if one has read on since. */
export function placeCame({ location, progress, placeAt = 0 }: BookData): void {
  const later = placeAt > kept.at
  kept = { location, at: Math.max(kept.at, placeAt) }
  if (!later || staying || location === undefined || typeof progress !== 'number' || location === here().location) return
  if (inView(location)) return withdraw()
  offered = { from: here().location }
  useReader.setState({ readOn: { location, progress } })
}

/** The page has changed: the offer is over once the place is on it, or the reader has read on here for a while. */
export function placeShown(): void {
  const { readOn } = useReader.getState()
  if (!readOn) return
  if (inView(readOn.location)) return withdraw()
  if (here().location === offered.from) return
  offered.readOnSince ??= Date.now()
  if (Date.now() - offered.readOnSince > READ_ON_MS) withdraw()
}

/** Goes where the other PC has read to; the way back is offered as after any jump. */
export function goReadOn(): void {
  const { readOn } = useReader.getState()
  withdraw()
  if (!readOn) return
  recordJump()
  void getEngine()?.goTo(readOn.location)
}

/** The reader stays here: until they have left the window, no other place is offered. */
export function stayHere(): void {
  withdraw()
  staying = true
  window.addEventListener('blur', () => (staying = false), { once: true })
}
