import type { Quote } from './types'

/** Where a clause ends. */
const PAUSE = /[，、；：。！？,;:!?]/
/** ...and a sentence: nothing says there that it was cut. */
const STOP = /[。！？!?][」”』’]?$/
const CUT = '…'

/** Whether a place is in the middle of a letter that is written with two. */
const splits = (text: string, at: number): boolean => /[\udc00-\udfff]/.test(text[at] ?? '')

/**
 * A passage of about so many letters at most, with the name in it: what stands round the name, from
 * the beginning of a clause to the end of another where there is one near, and … where it was cut.
 */
export function shorter({ text, name: [start, length] }: Pick<Quote, 'text' | 'name'>, most: number): Pick<Quote, 'text' | 'name'> {
  // (a cut that saves a few letters saves no line)
  if (text.length <= most + 3) return { text, name: [start, length] }
  const named = start + length
  // (half of the room at least is for what comes after the name, which tells more than what is before)
  let from = Math.max(0, Math.min(start, named + Math.ceil(most / 2) - most, text.length - most))
  if (from) {
    const clause = text.slice(from - 1, start).search(PAUSE)
    if (clause >= 0) from += clause
    while (from < start && /[，、；：。！？」”』’]/.test(text[from])) from++
    if (splits(text, from)) from--
  }
  let to = Math.min(text.length, Math.max(named, from + most))
  if (to < text.length) {
    const least = Math.max(named, to - Math.ceil(most / 4))
    let clause = to
    while (clause > least && !PAUSE.test(text[clause - 1])) clause--
    if (clause > least) to = clause
    if (to > named && splits(text, to)) to--
  }
  const head = from ? CUT : ''
  const words = text.slice(from, to)
  const tail = to === text.length || STOP.test(words) ? words : `${words.replace(/[，、；：,;:]$/, '')}${CUT}`
  return { text: head + tail, name: [head.length + start - from, length] }
}
