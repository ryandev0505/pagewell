import { useLayoutEffect, useRef } from 'react'
import { TYPE_STYLE_TYPOGRAPHY } from '@shared/reader-themes'
import { CARD_SIZES, ReviewCardSpec } from '@shared/quote-card'
import { periodDays } from '@shared/review'
import { fontCss, paperColors } from '../reader/themes'
import { periodHeading, readingTime, summarySentences } from './review-text'
import '../styles/card.css'

const MAX_LEAD = 96
const MIN_LEAD = 40
/** a day's seal is fully inked from this much reading */
const FULL_SEAL_SECONDS = 45 * 60

const WEEKDAYS: Record<'zh-TW' | 'en', string[]> = {
  'zh-TW': ['日', '一', '二', '三', '四', '五', '六'],
  en: ['S', 'M', 'T', 'W', 'T', 'F', 'S']
}

/** How strongly a day's seal is inked: a little reading shows, more reading shows more. */
const sealStrength = (seconds: number): number => Math.min(1, 0.35 + 0.65 * (seconds / FULL_SEAL_SECONDS))

/**
 * A reading review card at its full pixel size, on the reader's paper: the period in
 * sentences, a calendar with a vermilion seal on every day read, or the books
 * finished. The library shows it scaled down; the card window renders it for the image.
 */
export function ReviewCard({ spec, onReady }: { spec: ReviewCardSpec; onReady?(): void }): React.JSX.Element {
  const { width, height } = CARD_SIZES[spec.size]
  const colors = paperColors(spec.paper, spec.dark)
  const face = paperColors(spec.paper, false).bg
  const typography = TYPE_STYLE_TYPOGRAPHY[spec.typeStyle]
  const r = spec.review
  const zh = spec.language === 'zh-TW'
  const bodyRef = useRef<HTMLDivElement>(null)
  const letterRef = useRef<HTMLDivElement>(null)

  // the summary as large as fits; then wait for fonts and covers
  useLayoutEffect(() => {
    let live = true
    const fit = (): void => {
      const body = bodyRef.current
      const letter = letterRef.current
      if (!body || !letter) return
      for (let size = MAX_LEAD; size >= MIN_LEAD; size -= 2) {
        letter.style.fontSize = `${size}px`
        if (letter.offsetHeight <= body.clientHeight) break
      }
    }
    fit()
    const images = [...(bodyRef.current?.querySelectorAll('img') ?? [])]
    void Promise.all([document.fonts.ready, ...images.map((img) => img.decode().catch(() => undefined))]).then(() => {
      if (!live) return
      fit()
      requestAnimationFrame(() => requestAnimationFrame(() => live && onReady?.()))
    })
    return () => {
      live = false
    }
  }, [spec, onReady])

  const style = {
    width,
    height,
    background: colors.bg,
    color: colors.text,
    fontFamily: fontCss(typography.fontFamily) || 'serif',
    '--qc-text': colors.text,
    '--qc-secondary': colors.secondary,
    '--qc-face': face,
    '--rc-seal': spec.dark ? '#e0574b' : '#c4312a'
  } as React.CSSProperties

  let body: React.ReactNode
  if (spec.face === 'summary') {
    const [lead, ...rest] = summarySentences(r, spec.language)
    body = (
      <div className="rc-letter" ref={letterRef}>
        <p className="rc-lead">{lead}</p>
        {rest.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </div>
    )
  } else if (spec.face === 'calendar') {
    const days = periodDays(r.period)
    // each seal stamped a little askew, the same way every time for the same day
    const seal = (day: string): React.CSSProperties | undefined =>
      r.days[day]
        ? ({ '--seal-strength': sealStrength(r.days[day]), '--tilt': `${(((Number(day.slice(8)) * 37 + Number(day.slice(5, 7)) * 11) % 7) - 3) * 1.4}deg` } as React.CSSProperties)
        : undefined
    if (r.period.month) {
      const lead = new Date(r.period.year, r.period.month - 1, 1).getDay()
      body = (
        <div className="rc-month-grid">
          {WEEKDAYS[spec.language].map((w, i) => (
            <span key={`w${i}`} className="rc-weekday">
              {w}
            </span>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            <span key={`b${i}`} />
          ))}
          {days.map((day) => (
            <span key={day} className={`rc-date${r.days[day] ? ' read' : ''}`} style={seal(day)}>
              {Number(day.slice(8))}
            </span>
          ))}
        </div>
      )
    } else {
      const months = Array.from({ length: 12 }, (_, m) => days.filter((d) => Number(d.slice(5, 7)) === m + 1))
      body = (
        <div className="rc-year">
          {months.map((monthDays, m) => (
            <div key={m} className="rc-year-row">
              <span className="rc-year-month">
                {zh ? `${m + 1} 月` : new Date(r.period.year, m, 1).toLocaleDateString('en-US', { month: 'short' })}
              </span>
              <span className="rc-year-days">
                {monthDays.map((day) => (
                  <span key={day} className={`rc-day${r.days[day] ? ' read' : ''}`} style={seal(day)} />
                ))}
              </span>
            </div>
          ))}
        </div>
      )
    }
    body = (
      <>
        {body}
        <p className="rc-caption">
          {zh ? `${r.daysRead} 天有閱讀，共 ${readingTime(r.seconds, spec.language)}` : `${r.daysRead} days of reading, ${readingTime(r.seconds, spec.language)} in all`}
        </p>
      </>
    )
  } else {
    // as many covers as the card has rows for
    const shown = r.finished.slice(0, spec.size === 'story' ? 20 : spec.size === 'square' ? 10 : 15)
    body = r.finished.length ? (
      <>
        <div className="rc-books" style={{ '--cols': Math.min(5, Math.max(3, shown.length)) } as React.CSSProperties}>
          {shown.map((b) => (
            <div key={b.id} className="rc-book">
              {b.hasCover ? <img src={`folio://cover/${b.id}?v=${b.coverVersion}`} alt="" /> : <span className="rc-book-title">{b.title}</span>}
            </div>
          ))}
        </div>
        <p className="rc-caption">
          {zh ? `讀完 ${r.finished.length} 本書` : `${r.finished.length} book${r.finished.length === 1 ? '' : 's'} finished`}
          {r.finished.length > shown.length && (zh ? `，這裡放了前 ${shown.length} 本` : `; the first ${shown.length} shown`)}
        </p>
      </>
    ) : (
      <div className="rc-letter" ref={letterRef}>
        <p className="rc-lead">{zh ? '還沒有讀完的書。' : 'No books finished yet.'}</p>
      </div>
    )
  }

  return (
    <div
      className={`qc rc rc-${spec.face}${colors.texture ? ' textured' : ''}${spec.dark ? ' dark' : ''}`}
      style={style}
      lang={zh ? 'zh-Hant' : 'en'}
    >
      <span className="qc-fold" aria-hidden="true" />
      <p className="rc-head">{periodHeading(r.period, spec.language)}</p>
      <div className="rc-body" ref={bodyRef}>
        {body}
      </div>
      <span className="qc-mark">{zh ? '頁頁 Pagewell' : 'Pagewell'}</span>
    </div>
  )
}
