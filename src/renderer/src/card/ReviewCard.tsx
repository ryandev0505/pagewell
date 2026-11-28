import { useLayoutEffect } from 'react'
import { TYPE_STYLE_TYPOGRAPHY } from '@shared/reader-themes'
import { CARD_SIZES, ReviewCardSpec } from '@shared/quote-card'
import { periodDays } from '@shared/review'
import { fontCss, paperColors } from '../reader/themes'
import { BrushCircle, Ledger, LedgerRow, PageFrame, Seal, VERMILION } from './parts'
import { chineseNumber, chineseTime, chineseYear, colophonEntries, colophonTitle, readingTime, typographic } from './review-text'
import '../styles/card.css'

/** a day read for less than this has a lighter circle */
const SHORT_READ_SECONDS = 20 * 60
/** a book title longer than this is set smaller in a vertical contents page */
const LONG_TITLE = 12
/** vertical lines across a card: the title's line and this many more */
const VERTICAL_ROWS = 7

const WEEKDAYS: Record<'zh-TW' | 'en', string[]> = {
  'zh-TW': ['日', '一', '二', '三', '四', '五', '六'],
  en: ['S', 'M', 'T', 'W', 'T', 'F', 'S']
}

/** the same slight slant every time for the same day */
const tilt = (day: string): number => (((Number(day.slice(8)) * 37 + Number(day.slice(5, 7)) * 11) % 9) - 4) * 4

const monthName = (year: number, month: number, zh: boolean): string =>
  zh ? `${chineseNumber(month)}月` : new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long' })

/** How many weeks a month spans on the calendar. */
function weeksIn(year: number, month: number): number {
  return Math.ceil((new Date(year, month - 1, 1).getDay() + periodDays({ year, month }).length) / 7)
}

/** One month as a calendar: the dates under their weekdays, a vermilion circle round each day read. */
function MonthGrid({
  year,
  month,
  days,
  zh,
  weekdays
}: {
  year: number
  month: number
  days: Record<string, number>
  zh: boolean
  weekdays: boolean
}): React.JSX.Element {
  const dates = periodDays({ year, month })
  const lead = new Date(year, month - 1, 1).getDay()
  return (
    <div className="rc-month">
      {weekdays &&
        WEEKDAYS[zh ? 'zh-TW' : 'en'].map((w, i) => (
          <span key={`w${i}`} className="rc-weekday">
            {w}
          </span>
        ))}
      {Array.from({ length: lead }, (_, i) => (
        <span key={`b${i}`} />
      ))}
      {dates.map((day) => (
        <span key={day} className={`rc-date${days[day] ? ' read' : ''}`}>
          {days[day] ? <BrushCircle light={days[day] < SHORT_READ_SECONDS} tilt={tilt(day)} /> : null}
          <span className="rc-day-no">{Number(day.slice(8))}</span>
        </span>
      ))}
    </div>
  )
}

/**
 * A reading review card at its full pixel size, as one of the pages a book has: the
 * colophon (版權頁) of the year or month; a calendar with a quick vermilion circle round
 * each day read (圈點); or the contents page of the books finished. In Chinese the
 * colophon and the contents run in vertical lines, ruled apart. Framed like the quote
 * cards, with the 頁頁 seal.
 */
export function ReviewCard({ spec, onReady }: { spec: ReviewCardSpec; onReady?(): void }): React.JSX.Element {
  const { width, height } = CARD_SIZES[spec.size]
  const colors = paperColors(spec.paper, spec.dark)
  const typography = TYPE_STYLE_TYPOGRAPHY[spec.typeStyle]
  const vermilion = spec.dark ? VERMILION.dark : VERMILION.light
  const r = spec.review
  const zh = spec.language === 'zh-TW'
  const { year, month } = r.period

  useLayoutEffect(() => {
    let live = true
    void document.fonts.ready.then(() => {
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
    '--ink': colors.text,
    '--ink-soft': colors.secondary,
    '--vermilion': vermilion
  } as React.CSSProperties

  const seal = <Seal height={112} color={vermilion} paper={colors.bg} />
  const signature = (
    <div className="rc-signature">
      {seal}
      <span className="card-name">Pagewell</span>
    </div>
  )
  let page: React.ReactNode

  if (spec.face === 'summary') {
    const entries = colophonEntries(r, spec.language)
    const rows: LedgerRow[] = entries.length
      ? entries.map(([label, value]) => ({ key: label, head: label, tail: value }))
      : [{ key: 'none', main: zh ? '這段期間還沒有閱讀紀錄' : 'No reading recorded in this period yet.' }]
    page = zh ? (
      // the colophon (版權頁) in vertical lines: the title, then a line for each entry
      <div className="rc-vertical">
        <div className="rc-title-line">
          <p className="rc-title">{colophonTitle(r.period)}</p>
          {seal}
        </div>
        <Ledger rows={rows} vertical className="rc-colophon" />
      </div>
    ) : (
      <div className="rc-page">
        <div className="rc-masthead">
          <p className="rc-year">{month ? `${monthName(year, month, false)} ${year}` : year}</p>
          <p className="rc-sub">A {month ? 'month' : 'year'} of reading</p>
        </div>
        <Ledger rows={rows} vertical={false} className="rc-colophon" />
        {signature}
      </div>
    )
  } else if (spec.face === 'calendar') {
    const columns = spec.size === 'square' ? 4 : 3
    // the weeks down the page: in each row of months, the most weeks any of them spans
    const weekRows = Array.from({ length: 12 / columns }, (_, row) =>
      Math.max(...Array.from({ length: columns }, (_, c) => weeksIn(year, row * columns + c + 1)))
    ).reduce((sum, weeks) => sum + weeks, 0)
    const yearStyle = { '--cols': columns, '--month-rows': 12 / columns, '--week-rows': weekRows } as React.CSSProperties
    page = (
      <div className="rc-page">
        <p className="rc-head">
          {zh
            ? `${chineseYear(year)}年${month ? `${chineseNumber(month)}月` : ''}讀書日`
            : `${month ? `${monthName(year, month, false)} ` : ''}${year}: the days I read`}
        </p>
        {month ? (
          <div className="rc-one-month">
            <MonthGrid year={year} month={month} days={r.days} zh={zh} weekdays />
          </div>
        ) : (
          <div className="rc-year-calendar">
            <div className="rc-year-grid" style={yearStyle}>
              {Array.from({ length: 12 }, (_, i) => (
                <div key={i} className="rc-year-month">
                  <p className="rc-month-name">{monthName(year, i + 1, zh)}</p>
                  <MonthGrid year={year} month={i + 1} days={r.days} zh={zh} weekdays={false} />
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="rc-foot">
          <p className="rc-caption">
            {zh ? `${chineseNumber(r.daysRead)}日讀書，共${chineseTime(r.seconds)}` : `${r.daysRead} days of reading, ${readingTime(r.seconds, 'en')} in all`}
          </p>
          {seal}
        </div>
      </div>
    )
  } else {
    const max = zh ? VERTICAL_ROWS - 1 : spec.size === 'story' ? 16 : spec.size === 'square' ? 7 : 10
    const shown = r.finished.slice(0, max)
    const more = r.finished.length - shown.length
    const rows: LedgerRow[] = shown.length
      ? shown.map((b, i) => ({
          key: b.id,
          head: zh ? chineseNumber(i + 1) : String(i + 1),
          main: zh ? `《${b.title}》` : typographic(b.title),
          tail: b.author ? (zh ? b.author : typographic(b.author)) : undefined,
          long: zh && [...b.title].length > LONG_TITLE
        }))
      : [{ key: 'none', main: zh ? '還沒有讀完的書' : 'No books finished yet.' }]
    const moreLine = more > 0 ? <p className="rc-more">{zh ? `另有${chineseNumber(more)}冊` : `and ${more} more`}</p> : null
    page = zh ? (
      // a contents page in vertical lines: the number, the title, and the author at the foot
      <div className="rc-vertical">
        <div className="rc-title-line">
          <p className="rc-title">{`${chineseYear(year)}年${month ? `${chineseNumber(month)}月` : ''}讀畢書目`}</p>
          {moreLine}
          {seal}
        </div>
        <Ledger rows={rows} vertical className="rc-contents" />
      </div>
    ) : (
      <div className="rc-page">
        <div className="rc-masthead">
          <p className="rc-year">{month ? `${monthName(year, month, false)} ${year}` : year}</p>
          <p className="rc-sub">Books finished</p>
        </div>
        <Ledger rows={rows} vertical={false} className="rc-contents" />
        {moreLine}
        {signature}
      </div>
    )
  }

  return (
    <div
      className={`card rc rc-${spec.face} size-${spec.size}${colors.texture ? ' textured' : ''}`}
      style={style}
      lang={zh ? 'zh-Hant' : 'en'}
    >
      <PageFrame>{page}</PageFrame>
    </div>
  )
}
