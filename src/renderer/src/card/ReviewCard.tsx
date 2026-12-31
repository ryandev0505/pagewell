import { useLayoutEffect } from 'react'
import { type ChineseScript, isChinese, languageScript, scriptLang } from '@shared/language'
import { TYPE_STYLE_TYPOGRAPHY } from '@shared/reader-themes'
import { CARD_SIZES, ReviewCardSpec } from '@shared/quote-card'
import type { Language } from '@shared/types'
import { periodDays } from '@shared/review'
import { fontCss, paperColors } from '../reader/themes'
import { apostropheFont, shownApostrophes } from '../reader/apostrophes'
import { chineseName, widthOf } from '../lib/short-title'
import { BrushCircle, Ledger, LedgerRow, PageFrame, Seal, VERMILION } from './parts'
import { chineseNumber, chinesePeriod, chineseTime, COLOPHON_TITLE, colophonEntries, colophonTitle, readingTime, reviewWords, typographic } from './review-text'
import '../styles/card.css'

/** a day read for less than this has a lighter circle */
const SHORT_READ_SECONDS = 20 * 60
/** a book title longer than this is set smaller in a vertical contents page */
const LONG_TITLE = 12
/** vertical lines across a card: the title's line and this many more */
const VERTICAL_ROWS = 7

/** The weekdays from the first of the week: Monday in mainland China, as its calendars have it; Sunday in Taiwan and in English. */
const WEEKDAYS: Record<Language, string[]> = {
  'zh-TW': ['日', '一', '二', '三', '四', '五', '六'],
  'zh-CN': ['一', '二', '三', '四', '五', '六', '日'],
  en: ['S', 'M', 'T', 'W', 'T', 'F', 'S']
}

/** the same slight slant every time for the same day */
const tilt = (day: string): number => (((Number(day.slice(8)) * 37 + Number(day.slice(5, 7)) * 11) % 9) - 4) * 4

/** A month's name: 十一月; November. Chinese only when a script is given. */
const monthName = (year: number, month: number, script?: ChineseScript): string =>
  script ? `${chineseNumber(month, script)}月` : new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long' })

/** The empty days before the 1st of a month: one fewer in a week that starts on Monday. */
function leadDays(year: number, month: number, language: Language): number {
  const firstDay = new Date(year, month - 1, 1).getDay()
  return language === 'zh-CN' ? (firstDay + 6) % 7 : firstDay
}

/** How many weeks a month spans on the calendar. */
function weeksIn(year: number, month: number, language: Language): number {
  return Math.ceil((leadDays(year, month, language) + periodDays({ year, month }).length) / 7)
}

/** One month as a calendar: the dates under their weekdays, a vermilion circle round each day read. */
function MonthGrid({
  year,
  month,
  days,
  language,
  weekdays
}: {
  year: number
  month: number
  days: Record<string, number>
  language: Language
  weekdays: boolean
}): React.JSX.Element {
  const dates = periodDays({ year, month })
  const lead = leadDays(year, month, language)
  return (
    <div className="rc-month">
      {weekdays &&
        WEEKDAYS[language].map((w, i) => (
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
  const zh = isChinese(spec.language)
  const script = languageScript(spec.language)
  const words = reviewWords(script)
  const num = (n: number): string => chineseNumber(n, script)
  const { year, month } = r.period
  // (an apostrophe in a vertical line, as on the quote cards: the ’ of a Chinese font stands upright there)
  const vertical = zh && spec.face !== 'calendar'
  const fonts = fontCss(typography.fontFamily, script) || 'serif'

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
    fontFamily: vertical ? apostropheFont(fonts) : fonts,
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
    const square = spec.size === 'square'
    const entries = colophonEntries(r, spec.language, square ? COLOPHON_TITLE.square : undefined)
    const rows: LedgerRow[] = entries.length
      ? entries.map(([label, value]) => ({ key: label, head: label, tail: vertical ? shownApostrophes(value) : value, long: vertical && widthOf(value) > (square ? 13 : 18) }))
      : [{ key: 'none', main: zh ? words.noReading : 'No reading recorded in this period yet.' }]
    page = zh ? (
      // the colophon (版權頁) in vertical lines: the title, then a line for each entry
      <div className="rc-vertical">
        <div className="rc-title-line">
          <p className="rc-title">{colophonTitle(r.period, script)}</p>
          {seal}
        </div>
        <Ledger rows={rows} vertical className="rc-colophon" />
      </div>
    ) : (
      <div className="rc-page">
        <div className="rc-masthead">
          <p className="rc-year">{month ? `${monthName(year, month)} ${year}` : year}</p>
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
      Math.max(...Array.from({ length: columns }, (_, c) => weeksIn(year, row * columns + c + 1, spec.language)))
    ).reduce((sum, weeks) => sum + weeks, 0)
    const yearStyle = { '--cols': columns, '--month-rows': 12 / columns, '--week-rows': weekRows } as React.CSSProperties
    page = (
      <div className="rc-page">
        <p className="rc-head">
          {zh ? `${chinesePeriod(r.period, script)}${words.readingDays}` : `${month ? `${monthName(year, month)} ` : ''}${year}: the days I read`}
        </p>
        {month ? (
          <div className="rc-one-month">
            <MonthGrid year={year} month={month} days={r.days} language={spec.language} weekdays />
          </div>
        ) : (
          <div className="rc-year-calendar">
            <div className="rc-year-grid" style={yearStyle}>
              {Array.from({ length: 12 }, (_, i) => (
                <div key={i} className="rc-year-month">
                  <p className="rc-month-name">{monthName(year, i + 1, zh ? script : undefined)}</p>
                  <MonthGrid year={year} month={i + 1} days={r.days} language={spec.language} weekdays={false} />
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="rc-foot">
          <p className="rc-caption">
            {zh
              ? `${words.readFor}${num(r.daysRead)}日，共${chineseTime(r.seconds, script)}`
              : `${r.daysRead} days of reading, ${readingTime(r.seconds, 'en')} in all`}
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
          head: zh ? num(i + 1) : String(i + 1),
          main: zh ? shownApostrophes(`《${b.title}》`) : typographic(b.title),
          tail: b.author ? (zh ? shownApostrophes(chineseName(b.author)) : typographic(b.author)) : undefined,
          long: zh && [...b.title].length > LONG_TITLE
        }))
      : [{ key: 'none', main: zh ? words.noBooks : 'No books finished yet.' }]
    const moreLine = more > 0 ? <p className="rc-more">{zh ? `${words.more}${num(more)}${words.volumes}` : `and ${more} more`}</p> : null
    page = zh ? (
      // a contents page in vertical lines: the number, the title, and the author at the foot
      <div className="rc-vertical">
        <div className="rc-title-line">
          <p className="rc-title">{`${chinesePeriod(r.period, script)}${words.contents}`}</p>
          {moreLine}
          {seal}
        </div>
        <Ledger rows={rows} vertical className="rc-contents" />
      </div>
    ) : (
      <div className="rc-page">
        <div className="rc-masthead">
          <p className="rc-year">{month ? `${monthName(year, month)} ${year}` : year}</p>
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
      lang={zh ? scriptLang(script) : 'en'}
    >
      <PageFrame>{page}</PageFrame>
    </div>
  )
}
