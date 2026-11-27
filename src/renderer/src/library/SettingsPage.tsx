import { useEffect, useState } from 'react'
import type { AppearanceMode, Language, SyncInfo } from '@shared/types'
import { confirmDialog } from '../components/Dialogs'
import {
  IconAppTheme,
  IconGoal,
  IconHyphenation,
  IconInfo,
  IconKeepAwake,
  IconLanguage,
  IconSync,
  IconTrash
} from '../components/Icons'
import { ToggleSwitch } from '../components/ToggleSwitch'
import { updateReaderSettings, updateSettings, useAppStore, useT } from '../lib/app-store'

/** One row of the settings page (a WinUI "settings card"): icon, title, description, control. */
function SettingsCard({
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
        <div className="settings-card-title">{title}</div>
        {description && <div className="settings-card-desc">{description}</div>}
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

  useEffect(() => {
    void window.folio.getSyncInfo().then(setSync)
  }, [])

  const toggleSync = async (on: boolean): Promise<void> => {
    if (on) {
      const ok = await confirmDialog({ title: t('syncEnableTitle'), body: t('syncEnableBody'), okLabel: t('chooseFolder') })
      if (ok) await window.folio.enableSync()
    } else {
      const ok = await confirmDialog({ title: t('syncDisableTitle'), body: t('syncDisableBody'), okLabel: t('stopSync') })
      if (ok) await window.folio.disableSync()
    }
  }

  const appearance: { key: AppearanceMode; label: string }[] = [
    { key: 'system', label: t('appearanceSystem') },
    { key: 'light', label: t('appearanceLight') },
    { key: 'dark', label: t('appearanceDark') }
  ]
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
          <option value="zh-TW">繁體中文</option>
          <option value="en">English</option>
        </select>
      </SettingsCard>

      <h2 className="settings-group">{t('reading')}</h2>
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
            const ok = await confirmDialog({ title: t('clearGoalsConfirm'), okLabel: t('deleteAction'), danger: true })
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

      <h2 className="settings-group">{t('about')}</h2>
      <SettingsCard icon={<IconInfo />} title={t('appName')} description={t('versionN', { v: __APP_VERSION__ })} />
      <p className="settings-credits">{t('aboutCredits')}</p>
    </div>
  )
}
