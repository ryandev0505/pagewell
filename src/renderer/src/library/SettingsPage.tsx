import { useCallback, useEffect, useRef, useState } from 'react'
import { LANGUAGE_NAMES, LANGUAGES } from '@shared/language'
import { COPYRIGHT, SOURCE_CODE_URL } from '@shared/types'
import type { AppearanceMode, Language, LegalDocument, SyncInfo } from '@shared/types'
import { withAppName } from '../components/AppName'
import { useDialogFocus } from '../components/dialog-focus'
import { confirmDialog, showToast } from '../components/Dialogs'
import {
  IconAppTheme,
  IconDefaultApp,
  IconFeedback,
  IconHeart,
  IconGoal,
  IconHyphenation,
  IconInfo,
  IconKeepAwake,
  IconLanguage,
  IconLicense,
  IconNotices,
  IconPerson,
  IconSourceCode,
  IconSync,
  IconTrash,
  IconUpdate
} from '../components/Icons'
import { ToggleSwitch } from '../components/ToggleSwitch'
import { updateReaderSettings, updateSettings, useAppStore, useT } from '../lib/app-store'
import { checkForUpdatesNow, useUpdateStatus } from '../lib/updates'
import { useStoreApp } from '../lib/store-app'
import { DataSettings } from './DataSettings'
import { DictionarySettings } from './DictionarySettings'
import { useLibrary } from './library-store'

/** One row of the settings page (a WinUI "settings card"): icon, title, description, control. */
export function SettingsCard({
  icon,
  title,
  description,
  children
}: {
  icon: React.ReactNode
  title: string
  description?: string
  children?: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="settings-card">
      <span className="settings-card-icon">{icon}</span>
      <div className="settings-card-text">
        <div className="settings-card-title">{withAppName(title)}</div>
        {description && <div className="settings-card-desc">{withAppName(description)}</div>}
      </div>
      {children && <div className="settings-card-control">{children}</div>}
    </div>
  )
}

/** The Settings page of the library window (Ctrl+,). */
export function SettingsPage(): React.JSX.Element {
  const t = useT()
  const settings = useAppStore((s) => s.settings)
  const [sync, setSync] = useState<SyncInfo | null>(null)
  const [legal, setLegal] = useState<LegalDocument | null>(null)
  const update = useUpdateStatus()
  const storeApp = useStoreApp()
  const closeLegal = useCallback(() => setLegal(null), [])

  const [canBeDefault, setCanBeDefault] = useState(false)
  useEffect(() => {
    void window.folio.getSyncInfo().then(setSync)
    void window.folio.canBeDefault().then(setCanBeDefault)
  }, [])

  const toggleSync = async (on: boolean): Promise<void> => {
    if (on) {
      const ok = await confirmDialog({ title: t('syncEnableTitle'), body: t('syncEnableBody'), okLabel: t('chooseFolder') })
      if (ok) await window.folio.enableSync().catch(() => showToast(t('syncEnableFailed'), 8000))
    } else {
      const ok = await confirmDialog({ title: t('syncDisableTitle'), body: t('syncDisableBody'), okLabel: t('stopSync') })
      if (ok) await window.folio.disableSync().catch(() => showToast(t('syncDisableFailed'), 8000))
    }
  }

  const appearance: { key: AppearanceMode; label: string }[] = [
    { key: 'system', label: t('appearanceSystem') },
    { key: 'light', label: t('appearanceLight') },
    { key: 'dark', label: t('appearanceDark') }
  ]
  const newVersion = update?.state === 'available' ? update.latest : undefined
  const updateText = {
    idle: t('updatesIdle'),
    checking: t('updatesChecking'),
    current: t('updatesCurrent'),
    available: t('updatesAvailable', { v: newVersion?.version ?? '' }),
    failed: t('updatesFailed')
  }[update?.state ?? 'idle']
  const syncHint = sync?.unavailable
    ? t('syncUnavailable', { p: sync.unavailable })
    : sync?.enabled
      ? t('syncHintOn', { p: sync.path })
      : t('syncHintOff')

  return (
    <div className="settings-page">
      <h2 className="settings-group">{t('appearance')}</h2>
      <SettingsCard icon={<IconAppTheme />} title={t('appTheme')} description={t('appThemeDesc')}>
        <select
          className="combo"
          value={settings.appearance}
          aria-label={t('appTheme')}
          onChange={(e) => void updateSettings({ appearance: e.target.value as AppearanceMode })}
        >
          {appearance.map((a) => (
            <option key={a.key} value={a.key}>
              {a.label}
            </option>
          ))}
        </select>
      </SettingsCard>
      <SettingsCard icon={<IconLanguage />} title={t('language')} description={t('languageDesc')}>
        <select
          className="combo"
          value={settings.language}
          aria-label={t('language')}
          onChange={(e) => void updateSettings({ language: e.target.value as Language })}
        >
          {LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {LANGUAGE_NAMES[l]}
            </option>
          ))}
        </select>
      </SettingsCard>

      <h2 className="settings-group">{t('reading')}</h2>
      {canBeDefault && (
        <SettingsCard icon={<IconDefaultApp />} title={t('defaultReader')} description={t('defaultReaderDesc')}>
          <button className="btn" onClick={() => void window.folio.openDefaultApps()}>
            {t('makeDefault')}
          </button>
        </SettingsCard>
      )}
      <SettingsCard icon={<IconHyphenation />} title={t('autoHyphenation')} description={t('autoHyphenationDesc')}>
        <ToggleSwitch
          on={settings.reader.autoHyphenation}
          label={t('autoHyphenation')}
          onChange={(v) => void updateReaderSettings({ autoHyphenation: v })}
        />
      </SettingsCard>
      <SettingsCard icon={<IconKeepAwake />} title={t('keepAwake')} description={t('keepAwakeHint')}>
        <ToggleSwitch on={settings.reader.keepAwake} label={t('keepAwake')} onChange={(v) => void updateReaderSettings({ keepAwake: v })} />
      </SettingsCard>
      <SettingsCard icon={<IconPerson />} title={t('whoIsThisOn')} description={t('whoIsThisOnDesc')}>
        <ToggleSwitch on={!!settings.reader.whoIsThis} label={t('whoIsThisOn')} onChange={(v) => void updateReaderSettings({ whoIsThis: v })} />
      </SettingsCard>

      <DictionarySettings />

      <h2 className="settings-group">{t('readingGoals')}</h2>
      <SettingsCard icon={<IconGoal />} title={t('enableReadingGoals')} description={t('readingGoalsDesc')}>
        <ToggleSwitch
          on={settings.goals.enabled}
          label={t('enableReadingGoals')}
          onChange={(v) => void updateSettings({ goals: { ...settings.goals, enabled: v } })}
        />
      </SettingsCard>
      <SettingsCard icon={<IconTrash />} title={t('clearReadingGoalsData')} description={t('clearReadingGoalsDesc')}>
        <button
          className="btn"
          onClick={async () => {
            const body = useLibrary.getState().removedRead.length ? t('clearGoalsRecords') : undefined
            const ok = await confirmDialog({ title: t('clearGoalsConfirm'), body, okLabel: t('deleteAction'), danger: true })
            if (ok) await window.folio.clearReadingStats()
          }}
        >
          {t('clearAction')}
        </button>
      </SettingsCard>

      <h2 className="settings-group">{t('syncLabel')}</h2>
      <SettingsCard icon={<IconSync />} title={t('syncToggle')} description={syncHint}>
        <ToggleSwitch on={!!sync?.enabled} label={t('syncToggle')} onChange={(v) => void toggleSync(v)} />
      </SettingsCard>

      <DataSettings />

      <h2 className="settings-group">{t('about')}</h2>
      <SettingsCard
        icon={<IconInfo />}
        title={t('appNameFull')}
        description={`${t('versionN', { v: __APP_VERSION__ })}\n${COPYRIGHT}`}
      />
      {update?.supported && (
        <>
          <SettingsCard icon={<IconUpdate />} title={t('updates')} description={updateText}>
            {newVersion ? (
              <button className="btn accent" onClick={() => void window.folio.openExternal(newVersion.url)}>
                {t('downloadUpdate')}
              </button>
            ) : (
              <button className="btn" disabled={update.state === 'checking'} onClick={() => void checkForUpdatesNow()}>
                {t('checkForUpdates')}
              </button>
            )}
          </SettingsCard>
          <SettingsCard icon={null} title={t('autoUpdateCheck')} description={t('autoUpdateCheckDesc')}>
            <ToggleSwitch
              on={settings.checkForUpdates}
              label={t('autoUpdateCheck')}
              onChange={(v) => void updateSettings({ checkForUpdates: v })}
            />
          </SettingsCard>
        </>
      )}
      {storeApp && (
        <SettingsCard icon={<IconHeart />} title={t('rateInStore')} description={t('rateInStoreDesc')}>
          <button className="btn" onClick={() => void window.folio.openStoreReview()}>
            {t('rateAction')}
          </button>
        </SettingsCard>
      )}
      <SettingsCard icon={<IconFeedback />} title={t('feedback')} description={t('feedbackDesc')}>
        <button className="btn" onClick={() => void window.folio.openFeedback('bug')}>
          {t('reportProblem')}
        </button>
        <button className="btn" onClick={() => void window.folio.openFeedback('idea')}>
          {t('suggestIdea')}
        </button>
      </SettingsCard>
      <SettingsCard icon={<IconLicense />} title={t('licenseTitle')} description={t('licenseDesc')}>
        <button className="btn" onClick={() => setLegal('license')}>
          {t('viewLicense')}
        </button>
      </SettingsCard>
      <SettingsCard icon={<IconNotices />} title={t('thirdPartyTitle')} description={t('thirdPartyDesc')}>
        <button className="btn" onClick={() => setLegal('notices')}>
          {t('viewAction')}
        </button>
      </SettingsCard>
      <SettingsCard icon={<IconSourceCode />} title={t('sourceCode')} description={SOURCE_CODE_URL}>
        <button className="btn" onClick={() => void window.folio.openExternal(SOURCE_CODE_URL)}>
          {t('open')}
        </button>
      </SettingsCard>
      <p className="settings-credits">{t('aboutCredits')}</p>
      {legal && <LegalTextDialog title={t(legal === 'license' ? 'licenseTitle' : 'thirdPartyTitle')} read={() => window.folio.readLegalText(legal)} onClose={closeLegal} />}
    </div>
  )
}

/** A licence or the third-party notices, read from the copies that came with what they are of. */
export function LegalTextDialog({ title, read, onClose }: { title: string; read(): Promise<string>; onClose(): void }): React.JSX.Element {
  const t = useT()
  const [text, setText] = useState<string | null>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  useDialogFocus(dialogRef)
  const actions = useRef({ read, onClose })
  actions.current = { read, onClose }

  useEffect(() => {
    let live = true
    actions.current
      .read()
      .then((value) => live && setText(value))
      .catch((err) => live && setText(String(err)))
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        actions.current.onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      live = false
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dialogRef} className="dialog legal-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <div className="dialog-body">
          <h3>{title}</h3>
          <pre className="legal-text" tabIndex={0}>
            {text ?? '…'}
          </pre>
        </div>
        <div className="dialog-buttons">
          <button ref={closeRef} type="button" className="push-btn primary" onClick={onClose}>
            {t('close')}
          </button>
        </div>
      </div>
    </div>
  )
}
