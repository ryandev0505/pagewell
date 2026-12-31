import { useEffect, useRef, useState } from 'react'
import type { PageBackground, PaperId, ScrollMode, Typography } from '@shared/types'
import { bookSettings, CHINESE_TYPE_STYLES, isDarkPage, LATIN_TYPE_STYLES, scrollModeChoice, scrollModeOf, typeStyleChoice } from '@shared/reader-themes'
import { useDialogFocus } from '../components/dialog-focus'
import { IconCheck, IconChevronDown, IconX } from '../components/Icons'
import { ToggleSwitch } from '../components/ToggleSwitch'
import { resetTypeStyle, updateReaderSettings, updateTypeStyle, useAppStore, useT } from '../lib/app-store'
import type { PdfEngine } from './engine/pdf-engine'
import { getEngine, isChineseStyled, isPdf, setPanel, setRightToLeft, updateChineseDisplay, usePageScript, useReader } from './reader-store'
import {
  defaultFontKey,
  FONT_CHOICES,
  FONT_SIZES,
  fontChoice,
  fontCss,
  fontLabel,
  installedChoices,
  installedLabel,
  isCustomized,
  PAPER_LABELS,
  PAPER_ORDER,
  paperColors,
  screenFit,
  setsVerticalLines,
  textStyle,
  TYPE_STYLE_LABELS,
  sampleTitle
} from './themes'
import { readsAsSimplified } from './chinese'
import { cssFamily, installedFamily, installedKey, lookForFonts, useInstalledFonts } from './installed-fonts'
import { TYPING_PAUSE, typedOption } from './list-nav'
import { usePixelRatio } from './pixel-ratio'

/** The type styles' samples are set at this size, in px (reader.css .type-sample). */
const SAMPLE_PX = 17

function pdfEngine(): PdfEngine | null {
  const e = getEngine()
  return isPdf(e) ? e : null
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
    <label className="rp-slider">
      <span className="rp-line">
        <span>{label}</span>
        <span className="rp-value">{display}</span>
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

/**
 * A choice of 2–3 options as words with a short accent line under the chosen one:
 * the Windows Community Toolkit's Segmented control in its Pivot style.
 */
export function Segmented<K extends string>({
  label,
  value,
  options,
  onChange
}: {
  label: string
  value: K
  options: { key: K; label: string }[]
  onChange(key: K): void
}): React.JSX.Element {
  return (
    <div className="segmented-pivot" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.key}
          className={value === o.key ? 'selected' : ''}
          role="radio"
          aria-checked={value === o.key}
          aria-label={o.label}
          tabIndex={value === o.key ? 0 : -1}
          onClick={() => onChange(o.key)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange(v: boolean): void }): React.JSX.Element {
  return (
    <div className="rp-line rp-toggle">
      <span>{label}</span>
      <ToggleSwitch on={on} label={label} onChange={onChange} />
    </div>
  )
}

/**
 * The papers as small printed sheets, each in its light or dark page. On a dark page
 * the folded corner shows the paper's light face, so the six stay apart.
 */
export function PaperSwatches({
  value,
  dark,
  label,
  onChange
}: {
  value: PaperId
  dark: boolean
  label: string
  onChange(paper: PaperId): void
}): React.JSX.Element {
  const t = useT()
  return (
    <div className={`paper-row${dark ? ' dark' : ''}`} role="radiogroup" aria-label={label}>
      {PAPER_ORDER.map((p) => {
        const c = paperColors(p, dark)
        const selected = value === p
        const name = t(PAPER_LABELS[p])
        return (
          <button
            key={p}
            className={`paper-swatch${selected ? ' selected' : ''}${c.texture ? ' textured' : ''}`}
            data-paper={p}
            role="radio"
            aria-checked={selected}
            aria-label={name}
            tabIndex={selected ? 0 : -1}
            title={name}
            style={{ '--paper-bg': c.bg, '--paper-ink': c.text, '--paper-face': paperColors(p, false).bg } as React.CSSProperties}
            onClick={() => onChange(p)}
          >
            <span className="paper-sheet" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
              <span />
            </span>
            <span className="paper-name">{name}</span>
          </button>
        )
      })}
    </div>
  )
}

/** The font list: ours, then those installed on this PC, once they have been found. */
function FontList({
  chosenKey,
  shownKey,
  chinese,
  onChoose
}: {
  /** the font the settings keep, and the one shown: another where this PC hasn't got it */
  chosenKey: string | undefined
  shownKey: string
  chinese: boolean
  onChoose(key: string): void
}): React.JSX.Element {
  const t = useT()
  const language = useAppStore((s) => s.settings.language)
  const script = usePageScript()
  const { looked, complete } = useInstalledFonts()
  const boxRef = useRef<HTMLDivElement>(null)
  const chosen = installedFamily(chosenKey)
  const installed = complete ? installedChoices(looked, { chinese, script, language, chosen }) : []
  const selected = chosen !== null && looked.get(chosen) ? installedKey(chosen) : shownKey
  const fonts = [
    ...FONT_CHOICES.map((f) => ({
      key: f.key,
      css: fontCss(f.key, script),
      label: f.key === 'original' ? t('fontOriginal') : fontLabel(f, language, script),
      english: fontLabel(f, 'en', script)
    })),
    ...installed.map((f) => ({ key: installedKey(f.family), css: cssFamily(f.family), label: f.label, english: f.family }))
  ]
  // the list is one stop for the Tab key, at the font in use
  const stop = fonts.some((f) => f.key === selected) ? selected : 'original'

  useEffect(() => void lookForFonts(), [])
  // the font in use is in sight when the list opens, or once it comes in with the installed ones
  // (a list the reader has scrolled meanwhile stays where it is, if theirs is one of ours)
  const listed = chosen === null || complete
  useEffect(() => {
    const box = boxRef.current
    const row = box?.querySelector<HTMLElement>('.rp-font.selected')
    if (!box || !row) return
    const top = row.getBoundingClientRect().top - box.getBoundingClientRect().top
    if (top < 0 || top + row.offsetHeight > box.clientHeight) box.scrollTop += top - (box.clientHeight - row.offsetHeight) / 2
  }, [listed])

  // what has been typed to go to a font, and when its last letter was
  const word = useRef({ text: '', at: 0 })
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>): void => {
    if (e.ctrlKey || e.altKey || e.metaKey) return
    const options = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="option"]')]
    const here = options.indexOf(document.activeElement as HTMLElement)
    const page = Math.max(1, Math.floor(e.currentTarget.clientHeight / (options[0]?.offsetHeight || 1)))
    let next = { ArrowDown: here + 1, ArrowUp: here - 1, PageDown: here + page, PageUp: here - page, Home: 0, End: options.length - 1 }[e.key]
    let text = ''
    if (next === undefined) {
      if ([...e.key].length !== 1) return
      text = (e.timeStamp - word.current.at < TYPING_PAUSE ? word.current.text : '') + e.key
      // (a Chinese name's English one too: D for 標楷體, DFKai-SB)
      next = typedOption(fonts.map((f) => [f.label, f.english]), here, text)
      // Space goes on with a name that has one there; otherwise it chooses the font
      if (next === undefined && e.key === ' ') text = ''
    }
    word.current = { text, at: e.timeStamp }
    if (next === undefined) return
    e.preventDefault()
    options[Math.max(0, Math.min(options.length - 1, next))]?.focus()
  }
  const row = (f: (typeof fonts)[number]): React.JSX.Element => (
    <button
      key={f.key}
      className={`rp-font${f.key === selected ? ' selected' : ''}`}
      data-font={f.key}
      role="option"
      aria-selected={f.key === selected}
      tabIndex={f.key === stop ? 0 : -1}
      style={{ fontFamily: f.css || undefined }}
      onClick={() => onChoose(f.key)}
    >
      <span>{f.label}</span>
      {f.key === selected && <IconCheck />}
    </button>
  )
  return (
    <div className="rp-fonts" role="listbox" aria-label={t('font')} ref={boxRef} onKeyDown={onKeyDown}>
      {fonts.slice(0, FONT_CHOICES.length).map(row)}
      {installed.length > 0 && (
        <div className="rp-fonts-installed" role="group" aria-labelledby="rp-fonts-installed">
          <div className="rp-fonts-head" id="rp-fonts-installed">
            {t('fontsOnThisPc')}
          </div>
          {fonts.slice(FONT_CHOICES.length).map(row)}
        </div>
      )}
    </div>
  )
}

/**
 * Reading settings, docked at the right edge: text size, the paper (and a light,
 * dark or automatic page), the type style with its layout, and page turning.
 */
export function ReadingPane(): React.JSX.Element {
  const t = useT()
  const reader = useAppStore((s) => s.settings.reader)
  const systemDark = useAppStore((s) => s.systemDark)
  const language = useAppStore((s) => s.settings.language)
  const script = usePageScript()
  const ratio = usePixelRatio()
  const kind = useReader((s) => s.engineKind)
  const pageZoom = useReader((s) => s.pageZoom)
  const book = useReader((s) => s.book)
  const chineseBook = useReader((s) => s.chineseBook)
  const verticalBook = useReader((s) => s.verticalBook)
  const fixedLayout = useReader((s) => s.fixedLayout)
  const onePage = useReader((s) => s.onePage)
  const rtlBook = useReader((s) => s.rtlBook)
  // (a Traditional book with Simplified characters mixed in is Traditional to a reader of Simplified)
  const simplifiedBook = useReader((s) => readsAsSimplified({ chinese: s.chineseBook, simplified: s.simplifiedBook, mixed: s.mixedBook }, language))
  const shownTitle = useReader((s) => s.shownTitle)
  const chinese = useReader((s) => s.data.chinese)
  const [moreOpen, setMoreOpen] = useState(false)
  const paneRef = useRef<HTMLElement>(null)
  useDialogFocus(paneRef, { take: 'keyboard' })
  const isPdf = kind === 'pdf'
  // (read by scrolling down it, a PDF is as wide as the window, not whole in it)
  const scrolledDown = isPdf && scrollModeOf(reader, true) === 'vertical'
  // a PDF and a book of fixed pages are drawn as made: there is no type to set
  const reflows = !isPdf && !fixedLayout
  const dark = isDarkPage(reader, systemDark)
  // a book is offered the type styles of its script, and set in the reader's choice for it
  const chineseStyled = useReader(isChineseStyled)
  const typeStyle = bookSettings(reader, chineseStyled).typeStyle
  const style = textStyle(reader, typeStyle)
  const styleName = t(TYPE_STYLE_LABELS[typeStyle])
  const set = (patch: Partial<Typography>): void => void updateTypeStyle(typeStyle, patch)
  // an installed font the reader chose that this book can't be shown in here
  const chosenKey = reader.customizations?.[typeStyle]?.fontFamily
  const chosenFont = installedFamily(chosenKey)
  const found = useInstalledFonts((s) => (chosenFont === null ? undefined : s.looked.get(chosenFont)))
  const fontNote = found === null ? 'fontMissing' : found && chinese?.vertical && !setsVerticalLines(style.fontFamily) ? 'fontNotVertical' : null
  // (looked for again, if the PC's fonts couldn't be read when the book opened)
  useEffect(() => void lookForFonts(chosenFont === null ? [] : [chosenFont]), [chosenFont])

  // Esc or a click on the page closes the pane
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setPanel(null)
      }
    }
    const onPointer = (e: PointerEvent): void => {
      const target = e.target as Element | null
      if (!target || paneRef.current?.contains(target)) return
      if (target.closest('[data-pane-toggle], .menu, .menu-backdrop')) return
      setPanel(null)
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onPointer, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onPointer, true)
    }
  }, [])

  const sizeIndex = Math.max(0, FONT_SIZES.findIndex((s) => s >= reader.fontSize))
  const backgrounds: { key: PageBackground; label: string }[] = [
    { key: 'auto', label: t('backgroundAuto') },
    { key: 'light', label: t('backgroundLight') },
    { key: 'dark', label: t('backgroundDark') }
  ]
  const scrollModes: { key: ScrollMode; label: string }[] = [
    { key: 'paged', label: t('scrollOff') },
    { key: 'vertical', label: t('verticalScrolling') },
    ...(isPdf ? [{ key: 'horizontal' as ScrollMode, label: t('horizontalScrolling') }] : [])
  ]
  const sample = sampleTitle(shownTitle || book?.title || t('appName'))

  return (
    <aside id="reading-pane" className="reading-pane" ref={paneRef} role="dialog" aria-label={t('readingSettings')}>
      <header className="rp-head">
        <h2>{t('readingSettings')}</h2>
        <button className="rp-close" title={t('close')} aria-label={t('close')} onClick={() => setPanel(null)}>
          <IconX />
        </button>
      </header>

      <div className="rp-body">
        {fixedLayout && <p className="rp-hint rp-fixed">{t('fixedLayoutHint')}</p>}

        <section className="rp-section">
          {!reflows ? (
            <>
              <div className="rp-line">
                <h3>{t('zoom')}</h3>
                <span className="rp-value">{pageZoom}%</span>
              </div>
              <div className="rp-zoom">
                <button className="btn" title={t('zoomOut')} aria-label={t('zoomOut')} onClick={() => getEngine()?.zoom(-1)}>
                  −
                </button>
                <button className="btn" onClick={() => (scrolledDown ? pdfEngine()?.setScale('page-width') : getEngine()?.zoomToFit())}>
                  {t(scrolledDown ? 'fitWidth' : 'fitPage')}
                </button>
                <button className="btn" title={t('zoomIn')} aria-label={t('zoomIn')} onClick={() => getEngine()?.zoom(1)}>
                  +
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="rp-line">
                <h3>{t('textSize')}</h3>
                <span className="rp-value">{reader.fontSize}%</span>
              </div>
              <div className="rp-size">
                <button
                  className="rp-size-step small"
                  title={t('smallerText')}
                  aria-label={t('smallerText')}
                  disabled={sizeIndex <= 0}
                  onClick={() => void updateReaderSettings({ fontSize: FONT_SIZES[sizeIndex - 1] })}
                >
                  A
                </button>
                <input
                  className="slider"
                  type="range"
                  min={0}
                  max={FONT_SIZES.length - 1}
                  step={1}
                  value={sizeIndex}
                  aria-label={t('textSize')}
                  aria-valuetext={`${reader.fontSize}%`}
                  style={{ '--fill': `${(sizeIndex / (FONT_SIZES.length - 1)) * 100}%` } as React.CSSProperties}
                  onChange={(e) => void updateReaderSettings({ fontSize: FONT_SIZES[Number(e.target.value)] })}
                />
                <button
                  className="rp-size-step large"
                  title={t('largerText')}
                  aria-label={t('largerText')}
                  disabled={sizeIndex >= FONT_SIZES.length - 1}
                  onClick={() => void updateReaderSettings({ fontSize: FONT_SIZES[sizeIndex + 1] })}
                >
                  A
                </button>
              </div>
            </>
          )}
        </section>

        <section className="rp-section">
          <div className="rp-line">
            <h3>{t('paper')}</h3>
          </div>
          <PaperSwatches value={reader.paper} dark={dark} label={t('paper')} onChange={(p) => void updateReaderSettings({ paper: p })} />
          <Segmented
            label={t('pageBackground')}
            value={reader.background}
            options={backgrounds}
            onChange={(key) => void updateReaderSettings({ background: key })}
          />
        </section>

        {reflows && (
          <section className="rp-section">
            <div className="rp-line">
              <h3>{t('typeStyle')}</h3>
            </div>
            <div className="type-list" role="radiogroup" aria-label={t('typeStyle')}>
              {(chineseStyled ? CHINESE_TYPE_STYLES : LATIN_TYPE_STYLES).map((s) => {
                const st = textStyle(reader, s)
                // off the sizes a Chinese face draws from bitmaps
                const fit = screenFit(st.fontFamily, script, { px: SAMPLE_PX * ratio })
                const selected = typeStyle === s
                const name = t(TYPE_STYLE_LABELS[s])
                return (
                  <button
                    key={s}
                    className={`type-item${selected ? ' selected' : ''}`}
                    data-type={s}
                    role="radio"
                    aria-checked={selected}
                    aria-label={name}
                    onClick={() => void updateReaderSettings(typeStyleChoice(reader, s, chineseStyled))}
                  >
                    <span
                      className="type-sample"
                      style={{
                        fontFamily: fontCss(st.fontFamily, script, false, fit.bitmapFree) || undefined,
                        fontSize: fit.px / ratio,
                        fontWeight: st.bold ? 700 : 400
                      }}
                    >
                      {sample}
                    </span>
                    <span className="type-name">
                      {name}
                      {isCustomized(reader, s) && <span className="type-adjusted">{t('adjusted')}</span>}
                    </span>
                  </button>
                )
              })}
            </div>
            {fontNote && (
              <p className="rp-hint rp-font-note" role="status">
                {t(fontNote, {
                  font: found ? installedLabel(found, language) : chosenFont!,
                  shown: typeStyle === 'book' ? t('fontOriginal') : fontLabel(fontChoice(defaultFontKey(typeStyle)), language, script)
                })}
              </p>
            )}
          </section>
        )}

        {reflows && chineseBook && (
          <section className="rp-section rp-chinese">
            <div className="rp-line">
              <h3>{t('chineseText')}</h3>
            </div>
            <Toggle label={t('verticalText')} on={!!chinese?.vertical} onChange={(v) => updateChineseDisplay({ vertical: v })} />
            {simplifiedBook ? (
              <>
                <Toggle label={t('showTraditional')} on={!!chinese?.traditional} onChange={(v) => updateChineseDisplay({ traditional: v })} />
                {chinese?.traditional && (
                  <>
                    <Toggle label={t('taiwanTerms')} on={!!chinese.taiwanTerms} onChange={(v) => updateChineseDisplay({ taiwanTerms: v })} />
                    <p className="rp-hint">{t('taiwanTermsHint')}</p>
                  </>
                )}
              </>
            ) : (
              <>
                <Toggle label={t('showSimplified')} on={!!chinese?.simplified} onChange={(v) => updateChineseDisplay({ simplified: v })} />
                {chinese?.simplified && (
                  <>
                    <Toggle label={t('mainlandTerms')} on={!!chinese.mainlandTerms} onChange={(v) => updateChineseDisplay({ mainlandTerms: v })} />
                    <p className="rp-hint">{t('mainlandTermsHint')}</p>
                  </>
                )}
              </>
            )}
            <Toggle label={t('cjkSpacing')} on={reader.cjkSpacing} onChange={(v) => void updateReaderSettings({ cjkSpacing: v })} />
          </section>
        )}

        <section className="rp-section">
          <div className="rp-line">
            <h3>{t('layout')}</h3>
          </div>
          {/* a vertical book in another language (Japanese) has no Chinese options: its lines are set here */}
          {reflows && verticalBook && !chineseBook && (
            <Toggle label={t('verticalText')} on={!!chinese?.vertical} onChange={(v) => updateChineseDisplay({ vertical: v })} />
          )}
          {fixedLayout ? (
            <>
              {!onePage && <Toggle label={t('twoPages')} on={reader.fixedTwoPages ?? style.multipleColumns} onChange={(v) => void updateReaderSettings({ fixedTwoPages: v })} />}
              <Toggle label={t('pagesRightToLeft')} on={rtlBook} onChange={setRightToLeft} />
            </>
          ) : !isPdf && chinese?.vertical ? (
            <p className="rp-hint">{t('verticalPagesHint')}</p>
          ) : (
            <Segmented
              label={t('scrolling')}
              value={scrollModeOf(reader, isPdf)}
              options={scrollModes}
              onChange={(key) => void updateReaderSettings(scrollModeChoice(reader, key, isPdf))}
            />
          )}
          {isPdf && scrollModeOf(reader, true) === 'paged' && (
            <Toggle label={t('twoPages')} on={reader.pdfTwoPages ?? style.multipleColumns} onChange={(v) => void updateReaderSettings({ pdfTwoPages: v })} />
          )}
          {reflows && (
            <>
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
            </>
          )}
        </section>

        {reflows && (
          <section className="rp-section rp-more">
            <button className="rp-expander" aria-expanded={moreOpen} onClick={() => setMoreOpen((o) => !o)}>
              <span>{t('moreTextSettings')}</span>
              <IconChevronDown className="rp-chevron" />
            </button>
            {moreOpen && (
              <div className="rp-more-body">
                <FontList chosenKey={chosenKey} shownKey={style.fontFamily} chinese={chineseStyled} onChoose={(key) => set({ fontFamily: key })} />
                <Toggle label={t('boldText')} on={style.bold} onChange={(v) => set({ bold: v })} />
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
              </div>
            )}
          </section>
        )}

        {reflows && (
          <div className="rp-foot">
            <button className="btn rp-reset" disabled={!isCustomized(reader, typeStyle)} onClick={() => void resetTypeStyle(typeStyle)}>
              {t('resetTypeStyle', { name: styleName })}
            </button>
          </div>
        )}
      </div>
    </aside>
  )
}
