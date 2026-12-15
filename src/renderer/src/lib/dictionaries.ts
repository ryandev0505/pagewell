import { useEffect } from 'react'
import { create } from 'zustand'
import { type DictionaryError, type DictionaryId, type DictionaryState, offersDictionary } from '@shared/dictionary'
import { useAppStore } from './app-store'
import type { I18nKey } from './i18n'

const useDictionaryStore = create<{ states: DictionaryState[] | null }>(() => ({ states: null }))

let subscribed = false

/** The dictionaries this interface offers, and how each is: here, on its way, or why not (null until known). */
export function useDictionaries(): DictionaryState[] | null {
  useEffect(() => {
    if (subscribed) return
    subscribed = true
    window.folio.onDictionariesChanged((states) => useDictionaryStore.setState({ states }))
    void window.folio.getDictionaries().then((states) => {
      // an event that arrived first is newer
      if (!useDictionaryStore.getState().states) useDictionaryStore.setState({ states })
    })
  }, [])
  const language = useAppStore((s) => s.settings.language)
  return useDictionaryStore((s) => s.states)?.filter(({ id }) => offersDictionary(id, language)) ?? null
}

/** What each dictionary is called, where it comes from, and its licence's name. */
export const DICTIONARY_LABELS: Record<DictionaryId, { name: I18nKey; get: I18nKey; source: I18nKey; license: I18nKey }> = {
  zh: { name: 'dictNameZh', get: 'dictGetZh', source: 'dictSourceZh', license: 'dictLicenseZh' },
  en: { name: 'dictNameEn', get: 'dictGetEn', source: 'dictSourceEn', license: 'dictLicenseEn' }
}

export const DICTIONARY_ERRORS: Record<DictionaryError, I18nKey> = {
  offline: 'dictErrorOffline',
  unreachable: 'dictErrorUnreachable',
  damaged: 'dictErrorDamaged',
  diskFull: 'dictErrorDiskFull',
  noPermission: 'dictErrorNoPermission',
  other: 'dictErrorOther'
}
