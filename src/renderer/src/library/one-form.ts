import { useEffect, useState } from 'react'

type Convert = (text: string) => string

/**
 * Gives Chinese in either set of characters one form, to compare titles in both with a query
 * that has Chinese in it. Undefined for any other query, and until the characters are loaded:
 * they are a file of their own, that most readers never need.
 */
export function useOneForm(query: string): Convert | undefined {
  const [oneForm, setOneForm] = useState<Convert | undefined>()
  const wanted = /\p{Script=Han}/u.test(query)
  useEffect(() => {
    if (!wanted || oneForm) return
    let gone = false
    void import('../reader/chinese')
      .then(({ loadOneForm }) => loadOneForm())
      .then((convert) => !gone && setOneForm(() => convert))
      .catch((err) => console.warn('search: no Chinese characters to compare', err))
    return () => {
      gone = true
    }
  }, [wanted, oneForm])
  return wanted ? oneForm : undefined
}
