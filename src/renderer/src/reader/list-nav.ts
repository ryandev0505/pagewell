/** How long after its last letter a word typed in a list can be gone on with, in ms. */
export const TYPING_PAUSE = 700

/**
 * The option of a list that typing goes to, from the one at `here`: the next, round to the
 * top, with a name (each may have several) that begins with what was typed. One letter, typed
 * again and again, goes through all that begin with it. Undefined when there is none.
 */
export function typedOption(options: readonly (readonly string[])[], here: number, typed: string): number | undefined {
  const plain = (text: string): string => text.normalize('NFKC').toLowerCase()
  const letters = [...plain(typed)]
  const one = letters.every((c) => c === letters[0])
  const start = one ? letters[0] : letters.join('')
  // (a word goes on with the option its first letters led to; a letter leads to the next)
  for (let i = one ? 1 : 0; i <= options.length; i++) {
    const at = (here + i) % options.length
    if (options[at]?.some((name) => plain(name).startsWith(start))) return at
  }
  return undefined
}
