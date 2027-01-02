// What the reader says of the names found in a book (BookData.notNames): 長老 is nobody's name.
import type { BookData } from './types'

type NotNames = NonNullable<BookData['notNames']>

/** More than a reader says of one book, a press at a time; a file can hold any number. */
const MOST = 500
/** In letters: 亞歷山大・謝爾蓋耶維奇・普希金 is 15. */
const LONGEST = 40

/** The names in a book's data, which can hold anything there; undefined when there are none. */
export function notNamesFrom(value: unknown): NotNames | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const names = Object.entries(value).flatMap(([name, said]: [string, unknown]): [string, NotNames[string]][] => {
    const { at, out } = (said ?? {}) as Record<string, unknown>
    if (!name.trim() || name.length > LONGEST || name in Object.prototype) return []
    if (typeof at !== 'number' || !(at > 0 && at <= Number.MAX_SAFE_INTEGER)) return []
    return [[name, out === true ? { at, out } : { at }]]
  })
  if (!names.length) return undefined
  // (the last ones said; by name where the times are the same, so that two PCs keep the same ones)
  if (names.length > MOST) names.sort(([a, { at: one }], [b, { at: two }]) => two - one || (a < b ? -1 : 1)).length = MOST
  return Object.fromEntries(names)
}

/** What two PCs' data say of a book's names: the later of each. */
export function laterNotNames(mine: unknown, theirs: unknown): NotNames | undefined {
  const both = { ...notNamesFrom(mine) }
  for (const [name, said] of Object.entries(notNamesFrom(theirs) ?? {})) {
    const own = both[name]
    if (!own || said.at > own.at || (said.at === own.at && own.out && !said.out)) both[name] = said
  }
  return notNamesFrom(both)
}

/** ...and with what the reader says now of some: later than what was said, on a PC whose clock may be ahead. */
export function withNotNames(before: unknown, now: unknown): NotNames | undefined {
  const was = notNamesFrom(before)
  const said = Object.entries(notNamesFrom(now) ?? {}).map(([name, { out }]) => [name, { at: Math.max(Date.now(), (was?.[name]?.at ?? 0) + 1), ...(out && { out }) }])
  return laterNotNames(was, Object.fromEntries(said))
}

/** The words that aren't to be taken for names, the one said last first. */
export const wordsNotNames = (notNames: NotNames | undefined): string[] =>
  Object.entries(notNames ?? {})
    .filter(([, { out }]) => !out)
    .sort(([, a], [, b]) => b.at - a.at)
    .map(([name]) => name)
