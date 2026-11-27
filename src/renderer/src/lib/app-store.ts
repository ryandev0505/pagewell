import { useCallback } from 'react'
import { create } from 'zustand'
import { AppSettings, DEFAULT_SETTINGS, Language, ReaderSettings, ReaderTheme, Typography } from '@shared/types'
import { I18nKey, setLanguage, translate } from './i18n'

interface AppState {
  settings: AppSettings
  systemDark: boolean
  setSettings(settings: AppSettings): void
  setSystemDark(dark: boolean): void
}

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')

export const useAppStore = create<AppState>((set) => ({
  settings: DEFAULT_SETTINGS,
  systemDark: darkQuery.matches,
  setSettings: (settings) => {
    // keep object identity when nothing changed (broadcasts arrive on every page turn)
    if (JSON.stringify(settings) === JSON.stringify(useAppStore.getState().settings)) return
    setLanguage(settings.language)
    set({ settings })
  },
  setSystemDark: (systemDark) => set({ systemDark })
}))

darkQuery.addEventListener('change', (e) => useAppStore.getState().setSystemDark(e.matches))

/** Persist a settings patch through the main process (which broadcasts to every window). */
export async function updateSettings(patch: Partial<AppSettings>): Promise<void> {
  const current = useAppStore.getState().settings
  // Optimistic update so the UI reacts immediately.
  useAppStore.getState().setSettings({
    ...current,
    ...patch,
    reader: { ...current.reader, ...(patch.reader ?? {}) }
  })
  const saved = await window.folio.updateSettings(patch)
  useAppStore.getState().setSettings(saved)
}

export function updateReaderSettings(patch: Partial<ReaderSettings>): Promise<void> {
  const reader = { ...useAppStore.getState().settings.reader, ...patch }
  return updateSettings({ reader })
}

export type Translate = (key: I18nKey, vars?: Record<string, string | number>) => string

export function useT(): Translate {
  const lang: Language = useAppStore((s) => s.settings.language)
  return useCallback((key: I18nKey, vars?: Record<string, string | number>) => translate(lang, key, vars), [lang])
}

export function useLibraryDark(): boolean {
  const appearance = useAppStore((s) => s.settings.appearance)
  const systemDark = useAppStore((s) => s.systemDark)
  return appearance === 'dark' || (appearance === 'system' && systemDark)
}

/** Change one theme's text layout ("Customize"). */
export function updateThemeCustomization(theme: ReaderTheme, patch: Partial<Typography>): Promise<void> {
  const reader = useAppStore.getState().settings.reader
  return updateReaderSettings({
    customizations: { ...reader.customizations, [theme]: { ...(reader.customizations[theme] ?? {}), ...patch } }
  })
}

/** Back to the theme's own text layout. */
export function resetThemeCustomization(theme: ReaderTheme): Promise<void> {
  const customizations = { ...useAppStore.getState().settings.reader.customizations }
  delete customizations[theme]
  return updateReaderSettings({ customizations })
}
