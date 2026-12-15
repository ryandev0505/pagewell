import { useState } from 'react'
import type { DictionaryState } from '@shared/dictionary'
import { showToast } from '../components/Dialogs'
import { IconDictionary } from '../components/Icons'
import { useT } from '../lib/app-store'
import { formatBytes } from '../lib/data-health'
import { DICTIONARY_ERRORS, DICTIONARY_LABELS, useDictionaries } from '../lib/dictionaries'
import { LegalTextDialog, SettingsCard } from './SettingsPage'

/** One dictionary: what it is, how much room it takes or would take, and the button for it. */
function DictionaryCard({ state, first, onLicense }: { state: DictionaryState; first: boolean; onLicense(): void }): React.JSX.Element {
  const t = useT()
  const { id, installed, progress, error } = state
  const labels = DICTIONARY_LABELS[id]
  const name = t(labels.name)
  const remove = async (): Promise<void> => {
    if (!(await window.folio.removeDictionary(id))) showToast(t('dictRemoveFailed', { name }), 5000)
  }
  const status =
    progress !== undefined
      ? t(progress >= 1 ? 'dictChecking' : 'dictDownloading', { name }) + ` ${Math.floor(progress * 100)}%`
      : installed
        ? t('dictionaryKept', { size: formatBytes(state.bytes) })
        : error
          ? t(DICTIONARY_ERRORS[error], { size: formatBytes(state.packedBytes + state.bytes) })
          : t('dictSizes', { download: formatBytes(state.packedBytes), disk: formatBytes(state.bytes) })
  return (
    <SettingsCard icon={first ? <IconDictionary /> : null} title={name} description={`${t(labels.source)}\n${status}`}>
      {progress !== undefined ? (
        <button className="btn" aria-label={`${t('cancel')}: ${name}`} onClick={() => void window.folio.cancelDictionary(id)}>
          {t('cancel')}
        </button>
      ) : installed ? (
        <>
          <button className="btn" aria-label={`${t('viewLicense')}: ${name}`} onClick={onLicense}>
            {t('viewLicense')}
          </button>
          <button className="btn" aria-label={`${t('removeShort')}: ${name}`} onClick={() => void remove()}>
            {t('removeShort')}
          </button>
        </>
      ) : (
        <button className="btn" aria-label={`${t('downloadUpdate')}: ${name}`} onClick={() => void window.folio.downloadDictionary(id)}>
          {t('downloadUpdate')}
        </button>
      )}
    </SettingsCard>
  )
}

/** Settings > Dictionaries: those looked up in, kept on this PC once downloaded, until removed. */
export function DictionarySettings(): React.JSX.Element | null {
  const t = useT()
  const states = useDictionaries()
  const [license, setLicense] = useState<DictionaryState['id'] | null>(null)
  if (!states) return null
  return (
    <>
      <h2 className="settings-group">{t('dictionaries')}</h2>
      {states.map((state, i) => (
        <DictionaryCard key={state.id} state={state} first={i === 0} onLicense={() => setLicense(state.id)} />
      ))}
      {license && (
        <LegalTextDialog
          title={t(DICTIONARY_LABELS[license].name)}
          read={() => window.folio.dictionaryLicense(license).then((text) => text ?? '')}
          onClose={() => setLicense(null)}
        />
      )}
    </>
  )
}
