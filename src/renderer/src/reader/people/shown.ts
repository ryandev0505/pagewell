// The people of the book open in this window, as its list of them and the page ask: up to the
// end of the page in view, and without the words the reader has said are no names.
import { wordsNotNames } from '@shared/not-names'
import { loadSimplified, loadTraditional } from '../chinese'
import { getEngine, isEpub, pageScript, useReader } from '../reader-store'
import type { PeopleIndex, Place } from './types'

/** Who is in the book, and how far it is read: the end of the page in view. */
export function peopleHere(): { people: PeopleIndex; until: Place } | undefined {
  const engine = getEngine()
  if (!isEpub(engine) || !engine.people) return undefined
  const until = engine.endOfPage()
  return until && { people: engine.people, until }
}

/** Whether a word is taken for somebody's name: in the chapter it was asked about in, or among those met before. */
export async function isName(word: string, { chapter, at }: Place): Promise<boolean> {
  const engine = getEngine()
  const people = isEpub(engine) ? engine.people : null
  if (!people) return false
  const [there, met] = await Promise.all([people.mentions(chapter), people.met({ chapter, at })])
  return there.some(({ name }) => name === word) || met.some(({ name }) => name === word)
}

/**
 * Tells the engine which words are no names, in the characters the page shows: one said as the book
 * was shown in the other characters (长老) is none in these either.
 */
export async function tellNotNames(): Promise<void> {
  const { notNames } = useReader.getState().data
  const engine = getEngine()
  if (!isEpub(engine)) return
  const words = wordsNotNames(notNames)
  const inOthers = words.length ? await (pageScript() === 'hant' ? loadTraditional(false) : loadSimplified()).catch(() => undefined) : undefined
  // (another was said meanwhile)
  if (getEngine() !== engine || useReader.getState().data.notNames !== notNames) return
  await engine.setNotNames([...new Set(words.flatMap((word) => [word, inOthers?.(word) ?? word]))])
  useReader.setState((s) => ({ peopleChanges: s.peopleChanges + 1 }))
}
