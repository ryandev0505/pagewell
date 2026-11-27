import { RefObject, useEffect, useState } from 'react'
import type { PageBackground, ReaderTheme, ScrollMode, Typography } from '@shared/types'
import { isDarkPage } from '@shared/reader-themes'
import { IconCheck, IconChevronLeft, IconCustomize, IconPageBackground } from '../components/Icons'
import { openMenu, openMenuBelow } from '../components/Menu'
import { Popover } from '../components/Popover'
import { ToggleSwitch } from '../components/ToggleSwitch'
import { resetThemeCustomization, updateReaderSettings, updateThemeCustomization, useAppStore, useT } from '../lib/app-store'
import { PdfEngine } from './engine/pdf-engine'
import { getEngine, setPanel, useReader } from './reader-store'
import {
  FONT_CHOICES,
  FONT_SIZES,
  fontCss,
  isCustomized,
  stepFontSize,
  THEME_LABELS,
  THEME_ORDER,
  themeColors,
  themeStyle
} from './themes'

function pdfEngine(): PdfEngine | null {
  const e = getEngine()
  return e instanceof PdfEngine ? e : null
}

/** A slider that previews locally while dragging and commits on release. */
function Slider({
  label,
  value,
  min,
  max,
  step,
  display,
  onCommit
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  display: string
  onCommit(v: number): void
}): React.JSX.Element {
  const [local, setLocal] = useState(value)
  useEffect(() => setLocal(value), [value])
  const commit = (): void => {
    if (local !== value) onCommit(local)
  }
  return (
    <label className="ap-slider">
      <span className="ap-slider-head">
        <span>{label}</span>
        <span className="ap-slider-value">{display}</span>
      </span>
      <input
        className="slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={local}
        aria-label={label}
        style={{ '--fill': `${((local - min) / (max - min)) * 100}%` } as React.CSSProperties}
        onChange={(e) => setLocal(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
    </label>
  )
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange(v: boolean): void }): React.JSX.Element {
  return (
    <div className="ap-option">
      <span>{label}</span>
      <ToggleSwitch on={on} label={label} onChange={onChange} />
    </div>
  )
}

/** "Customize": the font and text layout of one theme. */
function CustomizeView({ theme, onBack }: { theme: ReaderTheme; onBack(): void }): React.JSX.Element {
  const t = useT()
  const reader = useAppStore((s) => s.settings.reader)
  const english = useAppStore((s) => s.settings.language) === 'en'
  const style = themeStyle(reader, theme)
  const set = (patch: Partial<Typography>): void => void updateThemeCustomization(theme, patch)
  const name = t(THEME_LABELS[theme])
  return (
    <div className="ap-customize">
      <div className="ap-custom-head">
        <button className="ap-back" onClick={onBack}>
          <IconChevronLeft />
          {t('back')}
        </button>
        <span className="ap-custom-title">{t('customizeTheme', { name })}</span>
      </div>
      <div className="ap-section-label">{t('font')}</div>
      <div className="ap-fonts" role="listbox" aria-label={t('font')}>
        {FONT_CHOICES.map((f) => (
          <button
            key={f.key}
            className={`ap-font${style.fontFamily === f.key ? ' selected' : ''}`}
            data-font={f.key}
            role="option"
            aria-selected={style.fontFamily === f.key}
            style={{ fontFamily: fontCss(f.key) || undefined }}
            onClick={() => set({ fontFamily: f.key })}
          >
            <span className="ap-font-name">{f.key === 'original' ? t('fontOriginal') : english ? (f.labelEn ?? f.label) : f.label}</span>
            {style.fontFamily === f.key && <IconCheck />}
          </button>
        ))}
      </div>
      <div className="ap-options">
        <Toggle label={t('boldText')} on={style.bold} onChange={(v) => set({ bold: v })} />
        <Slider
          label={t('lineSpacing')}
          value={style.lineSpacing || 1.2}
          min={1}
          max={2.4}
          step={0.05}
          display={style.lineSpacing ? style.lineSpacing.toFixed(2) : t('lineSpacingDefault')}
          onCommit={(v) => set({ lineSpacing: v })}
        />
        <Slider
          label={t('characterSpacing')}
          value={style.characterSpacing}
          min={0}
          max={0.2}
          step={0.01}
          display={`${Math.round(style.characterSpacing * 100)}%`}
          onCommit={(v) => set({ characterSpacing: v })}
        />
        <Slider
          label={t('wordSpacing')}
          value={style.wordSpacing}
          min={0}
          max={0.6}
          step={0.05}
          display={`${Math.round(style.wordSpacing * 100)}%`}
          onCommit={(v) => set({ wordSpacing: v })}
        />
        <Slider
          label={t('margins')}
          value={style.margins}
          min={0}
          max={4}
          step={1}
          display={String(style.margins + 1)}
          onCommit={(v) => set({ margins: v })}
        />
        <Toggle label={t('justifyText')} on={style.justify} onChange={(v) => set({ justify: v })} />
        <Toggle label={t('allowMultipleColumns')} on={style.multipleColumns} onChange={(v) => set({ multipleColumns: v })} />
      </div>
      <button className="btn ap-reset" disabled={!isCustomized(reader, theme)} onClick={() => void resetThemeCustomization(theme)}>
        {t('resetTheme')}
      </button>
    </div>
  )
}

/** Themes & Layout: text size, page background, the six themes, Customize and page turning / scrolling. */
export function AppearancePanel({ anchorRef }: { anchorRef: RefObject<HTMLElement | null> }): React.JSX.Element {
  const t = useT()
  const reader = useAppStore((s) => s.settings.reader)
  const systemDark = useAppStore((s) => s.systemDark)
  const kind = useReader((s) => s.engineKind)
  const pdfZoom = useReader((s) => s.pdfZoom)
  const [view, setView] = useState<'main' | 'customize'>('main')
  const isPdf = kind === 'pdf'
  const dark = isDarkPage(reader, systemDark)

  const resetMenu = (e: React.MouseEvent): void => {
    e.preventDefault()
    openMenu(e.clientX, e.clientY, [{ label: t('resetTextSize'), onSelect: () => void updateReaderSettings({ fontSize: 100 }) }])
  }

  const scrollModes: { key: ScrollMode; label: string }[] = [
    { key: 'paged', label: t('scrollOff') },
    { key: 'vertical', label: t('verticalScrolling') },
    ...(isPdf ? [{ key: 'horizontal' as ScrollMode, label: t('horizontalScrolling') }] : [])
  ]
  const backgrounds: { key: PageBackground; label: string }[] = [
    { key: 'light', label: t('backgroundLight') },
    { key: 'dark', label: t('backgroundDark') },
    { key: 'auto', label: t('backgroundAuto') }
  ]

  return (
    <Popover anchorRef={anchorRef} onClose={() => setPanel(null)} width={320} className="appearance-panel">
      {view === 'customize' && !isPdf ? (
        <CustomizeView theme={reader.theme} onBack={() => setView('main')} />
      ) : (
        <>
          <div className="ap-title">{t('themesAndLayout')}</div>
          <div className="ap-top-row">
            {isPdf ? (
              <div className="size-row zoom">
                <button className="size-btn" title={t('zoomOut')} aria-label={t('zoomOut')} onClick={() => pdfEngine()?.zoom(-1)}>
                  −
                </button>
                <button
                  className="size-btn zoom-label"
                  title={t('fitPage')}
                  onClick={() => pdfEngine()?.setScale(reader.scrollMode === 'vertical' ? 'page-width' : 'page-fit')}
                >
                  {pdfZoom}%
                </button>
                <button className="size-btn" title={t('zoomIn')} aria-label={t('zoomIn')} onClick={() => pdfEngine()?.zoom(1)}>
                  +
                </button>
              </div>
            ) : (
              <div className="size-row" onContextMenu={resetMenu}>
                <button
                  className="size-btn small-a"
                  title={t('smallerText')}
                  aria-label={t('smallerText')}
                  disabled={reader.fontSize <= FONT_SIZES[0]}
                  onClick={() => void updateReaderSettings({ fontSize: stepFontSize(reader.fontSize, -1) })}
                >
                  A
                </button>
                <button
                  className="size-btn large-a"
                  title={t('largerText')}
                  aria-label={t('largerText')}
                  disabled={reader.fontSize >= FONT_SIZES[FONT_SIZES.length - 1]}
                  onClick={() => void updateReaderSettings({ fontSize: stepFontSize(reader.fontSize, 1) })}
                >
                  A
                </button>
              </div>
            )}
            <button
              className="ap-bg-btn"
              title={t('pageBackground')}
              aria-label={t('pageBackground')}
              onClick={(e) =>
                openMenuBelow(
                  e.currentTarget,
                  backgrounds.map((b) => ({
                    label: b.label,
                    checked: reader.background === b.key,
                    onSelect: () => void updateReaderSettings({ background: b.key })
                  })),
                  true
                )
              }
            >
              <IconPageBackground />
            </button>
          </div>

          <div className="theme-grid" role="radiogroup" aria-label={t('theme')}>
            {THEME_ORDER.map((name) => {
              const colors = themeColors(name, dark)
              const style = themeStyle(reader, name)
              const selected = reader.theme === name
              return (
                <button
                  key={name}
                  className={`theme-tile${selected ? ' selected' : ''}`}
                  style={{ background: colors.bg, color: colors.text }}
                  role="radio"
                  aria-checked={selected}
                  aria-label={t(THEME_LABELS[name])}
                  onClick={() => void updateReaderSettings({ theme: name })}
                  onDoubleClick={() => !isPdf && setView('customize')}
                >
                  <span className="theme-aa" style={{ fontFamily: fontCss(style.fontFamily) || 'Georgia, serif', fontWeight: style.bold ? 700 : 400 }}>
                    Aa
                  </span>
                  <span className="theme-name">{t(THEME_LABELS[name])}</span>
                </button>
              )
            })}
          </div>

          {!isPdf && (
            <button className="ap-customize-btn" onClick={() => setView('customize')}>
              <IconCustomize />
              <span>{t('customizeTheme', { name: t(THEME_LABELS[reader.theme]) })}</span>
            </button>
          )}

          <div className="ap-options">
            <div className="ap-option stacked">
              <span>{t('scrolling')}</span>
              <div className="segmented" role="radiogroup" aria-label={t('scrolling')}>
                {scrollModes.map((m) => (
                  <button
                    key={m.key}
                    className={reader.scrollMode === m.key ? 'on' : ''}
                    role="radio"
                    aria-checked={reader.scrollMode === m.key}
                    aria-label={m.label}
                    onClick={() => void updateReaderSettings({ scrollMode: m.key })}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </Popover>
  )
}
