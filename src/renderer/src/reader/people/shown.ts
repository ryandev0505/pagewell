// The people of the book open in this window, as the list of them asks.
import { getEngine, isEpub } from '../reader-store'
import type { PeopleIndex, Place } from './types'

/** Who is in the book, and how far it is read: the end of the page in view. */
export function peopleHere(): { people: PeopleIndex; until: Place } | undefined {
  const engine = getEngine()
  if (!isEpub(engine) || !engine.people) return undefined
  const until = engine.endOfPage()
  return until && { people: engine.people, until }
}
