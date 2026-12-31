// The offer to go where another PC has read on to in this book (lib/place-keeper.ts).
import type { BookData } from '@shared/types'
import { type Place, PlaceKeeper } from '../lib/place-keeper'
import { getEngine, isPdf, recordJump, useReader } from './reader-store'

const keeper = new PlaceKeeper({
  here: () => {
    const { location, progress } = useReader.getState().data
    return { location, progress }
  },
  // (on the page in view)
  isHere: (location) => {
    const engine = getEngine()
    return !!engine?.isBookmarkVisible({ id: '', createdAt: 0, ...(isPdf(engine) ? { page: parseInt(location, 10) } : { cfi: location }) })
  },
  // (a PDF's page: its place in the scrolling view has how far down it as well, 12@0.35)
  isOne: (a, b) => isPdf(getEngine()) && parseInt(a, 10) === parseInt(b, 10),
  offered: () => useReader.getState().readOn,
  offer: (readOn) => useReader.setState({ readOn })
})

export const placeOpened = (data: BookData): void => keeper.opened(data)
export const placeMoved = (was: string | undefined, now: string | undefined): void => keeper.moved(was, now)
export const placeToSend = (): Place | undefined => keeper.toSend()
export const placeAtClosing = (): Place => keeper.atClosing()
export const placeCame = (data: BookData): void => keeper.came(data)
export const placeShown = (hidden = false): void => keeper.shown(hidden)
export const stayHere = (): void => keeper.stay()

/** Goes where the other PC has read to; the way back is offered as after any jump. */
export async function goReadOn(): Promise<void> {
  const { readOn, jump } = useReader.getState()
  keeper.withdraw()
  if (!readOn) return
  recordJump()
  try {
    await getEngine()?.goTo(readOn.location)
  } catch (err) {
    // (of another edition of the book, say: the reader is where they were, with no way back to it)
    console.warn('The place another PC has read to is not in this copy', err)
    useReader.setState({ jump })
  }
}
