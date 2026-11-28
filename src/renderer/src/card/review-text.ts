import type { ReadingReview, ReviewPeriod } from '@shared/review'
import type { Language } from '@shared/types'

/** Time read, in minutes under an hour, then in hours (one decimal under ten). */
export function readingTime(seconds: number, language: Language): string {
  const zh = language === 'zh-TW'
  if (seconds < 3600) {
    const m = Math.max(1, Math.round(seconds / 60))
    return zh ? `${m} 分鐘` : `${m} minute${m === 1 ? '' : 's'}`
  }
  const h = seconds / 3600
  const shown = h < 10 ? Math.round(h * 10) / 10 : Math.round(h)
  return zh ? `${shown} 小時` : `${shown} hour${shown === 1 ? '' : 's'}`
}

/** An hour of the day as people say it: 晚上 9 點, 9 pm. */
export function hourOfDay(hour: number, language: Language): string {
  const h12 = hour % 12 || 12
  if (language !== 'zh-TW') return `${h12} ${hour < 12 ? 'am' : 'pm'}`
  const part = hour < 5 ? '深夜' : hour < 8 ? '清晨' : hour < 12 ? '上午' : hour === 12 ? '中午' : hour < 18 ? '下午' : '晚上'
  return `${part} ${h12} 點`
}

/** The period's heading: 2026 年的閱讀, 2026 年 11 月的閱讀; Your 2026 in reading. */
export function periodHeading(period: ReviewPeriod, language: Language): string {
  if (language === 'zh-TW') return period.month ? `${period.year} 年 ${period.month} 月的閱讀` : `${period.year} 年的閱讀`
  if (!period.month) return `Your ${period.year} in reading`
  const month = new Date(period.year, period.month - 1, 1).toLocaleDateString('en-US', { month: 'long' })
  return `Your ${month} ${period.year} in reading`
}

/**
 * Straight quotes and apostrophes as a typesetter sets them: Alice’s, “so”. Text from a
 * book's metadata often has the typewriter ones. For text set in a Latin typeface only:
 * a Chinese typeface sets curly quotes a full character wide.
 */
export function typographic(text: string): string {
  return text
    .replace(/(\w)'(?=\w)/g, '$1’')
    .replace(/(^|[\s(《])'/g, '$1‘')
    .replace(/'/g, '’')
    .replace(/(^|[\s(《])"/g, '$1“')
    .replace(/"/g, '”')
}

// ------------------------------------------------------------- Chinese numerals

const DIGITS = '〇一二三四五六七八九'
const UNITS = ['', '十', '百', '千', '萬']

/** A whole number in Chinese numerals: 9 九, 43 四十三, 109 一百零九, 1464 一千四百六十四. */
export function chineseNumber(n: number): string {
  n = Math.max(0, Math.round(n))
  if (n < 10) return DIGITS[n]
  if (n >= 100000) return String(n)
  const digits = String(n).split('').map(Number)
  let out = ''
  let zero = false
  digits.forEach((d, i) => {
    const unit = UNITS[digits.length - 1 - i]
    if (d === 0) {
      zero = true
      return
    }
    if (zero) out += '零'
    zero = false
    // 十一, not 一十一; but 一百一十
    out += (d === 1 && unit === '十' && i === 0 ? '' : DIGITS[d]) + unit
  })
  return out
}

/** A year read digit by digit, as years are written: 2026 二〇二六. */
export function chineseYear(year: number): string {
  return String(year)
    .split('')
    .map((d) => DIGITS[Number(d)])
    .join('')
}

/** Time read in Chinese numerals: 二十分鐘, 一百零九小時. */
export function chineseTime(seconds: number): string {
  if (seconds < 3600) return `${chineseNumber(Math.max(1, Math.round(seconds / 60)))}分鐘`
  return `${chineseNumber(seconds / 3600)}小時`
}

/** The hour of the day in words: 晚上九時. */
function chineseHour(hour: number): string {
  const h12 = hour % 12 || 12
  const part = hour < 5 ? '深夜' : hour < 8 ? '清晨' : hour < 12 ? '上午' : hour === 12 ? '中午' : hour < 18 ? '下午' : '晚上'
  return `${part}${chineseNumber(h12)}時`
}

// ------------------------------------------------------------- the colophon

/** The period as the title of a colophon: 二〇二六年閱讀錄, 二〇二六年十一月閱讀錄. */
export function colophonTitle(period: ReviewPeriod): string {
  return `${chineseYear(period.year)}年${period.month ? `${chineseNumber(period.month)}月` : ''}閱讀錄`
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/**
 * A review as the entries of a colophon (版權頁), label and value: 閱讀, 一百零九小時;
 * Reading, 109 hours. Empty when nothing was read.
 */
export function colophonEntries(r: ReadingReview, language: Language): [string, string][] {
  if (!r.seconds) return []
  if (language === 'zh-TW') {
    const entries: [string, string][] = [
      ['閱讀', chineseTime(r.seconds)],
      ['開卷', `${chineseNumber(r.daysRead)}日`],
      ['連讀', `最長${chineseNumber(r.longestRun)}日`],
      ['讀畢', r.finished.length ? `${chineseNumber(r.finished.length)}冊` : '尚無']
    ]
    if (r.peakHour !== undefined) entries.push(['常讀', chineseHour(r.peakHour)])
    if (r.topBook) entries.push(['最久', `《${r.topBook.title}》`])
    return entries
  }
  const entries: [string, string][] = [
    ['Reading', readingTime(r.seconds, 'en')],
    ['Days with a book', String(r.daysRead)],
    ['Longest run', plural(r.longestRun, 'day', 'days')],
    ['Books finished', r.finished.length ? String(r.finished.length) : 'none yet']
  ]
  if (r.peakHour !== undefined) entries.push(['Usually', `around ${hourOfDay(r.peakHour, 'en')}`])
  if (r.topBook) entries.push(['Longest with', typographic(r.topBook.title)])
  return entries
}
