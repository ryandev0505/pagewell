import { useEffect, useState } from 'react'

type Simplify = (text: string) => string

/** Each text once: a library's titles are compared at every letter typed. */
function remembered(convert: Simplify): Simplify {
  const known = new Map<string, string>()
  return (text) => {
    let out = known.get(text)
    if (out === undefined) known.set(text, (out = convert(text)))
    return out
  }
}

/**
 * Turns a text into Simplified characters, to compare titles in either kind with a query that
 * has Chinese in it. Undefined for any other query, and until the characters are loaded: they
 * are a file of their own, that most readers never need.
 */
export function useSimplify(query: string): Simplify | undefined {
  const [simplify, setSimplify] = useState<Simplify | undefined>()
  const wanted = /\p{Script=Han}/u.test(query)
  useEffect(() => {
    if (!wanted || simplify) return
    let gone = false
    void import('../reader/chinese')
      .then(({ loadSimplified }) => loadSimplified())
      .then((convert) => !gone && setSimplify(() => remembered(convert)))
      .catch((err) => console.warn('search: no Simplified characters', err))
    return () => {
      gone = true
    }
  }, [wanted, simplify])
  return wanted ? simplify : undefined
}
