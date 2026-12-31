import { type ChineseScript, languageScript } from '@shared/language'
import type { ReadingReview, ReviewPeriod } from '@shared/review'
import type { Language } from '@shared/types'
import { shortTitle } from '../lib/short-title'

/**
 * The words of a reading review in Chinese, in each set of characters. Written for each
 * rather than converted: 这段时间 reads better in Simplified than a converted 这段期间.
 */
const WORDS = {
  hant: {
    minutes: '分鐘',
    hours: '小時',
    oClock: '點',
    hourMark: '時',
    reading: '的閱讀',
    record: '閱讀錄',
    read: '閱讀',
    opened: '開卷',
    run: '連讀',
    longest: '最長',
    finished: '讀畢',
    volumes: '冊',
    noneYet: '尚無',
    usually: '常讀',
    longestWith: '最久',
    readingDays: '讀書日曆',
    readFor: '讀書',
    contents: '讀畢書目',
    noReading: '這段期間還沒有閱讀紀錄',
    noBooks: '還沒有讀完的書',
    more: '另有'
  },
  hans: {
    minutes: '分钟',
    hours: '小时',
    oClock: '点',
    hourMark: '时',
    reading: '的阅读',
    record: '阅读录',
    read: '阅读',
    opened: '开卷',
    run: '连读',
    longest: '最长',
    finished: '读毕',
    volumes: '册',
    noneYet: '尚无',
    usually: '常读',
    longestWith: '最久',
    // 读书日 alone reads as World Book Day (23 April)
    readingDays: '读书日历',
    readFor: '读书',
    contents: '读毕书目',
    noReading: '这段时间还没有阅读记录',
    noBooks: '还没有读完的书',
    more: '另有'
  }
} satisfies Record<ChineseScript, Record<string, string>>

export type ReviewWords = (typeof WORDS)['hant']

/** The Chinese words of a review, in a script. */
export function reviewWords(script: ChineseScript): ReviewWords {
  return WORDS[script]
}

/** Time read, in minutes under an hour, then in hours (one decimal under ten). */
export function readingTime(seconds: number, language: Language): string {
  const words = language === 'en' ? null : WORDS[languageScript(language)]
  if (seconds < 3600) {
    const m = Math.max(1, Math.round(seconds / 60))
    return words ? `${m} ${words.minutes}` : `${m} minute${m === 1 ? '' : 's'}`
  }
  const h = seconds / 3600
  const shown = h < 10 ? Math.round(h * 10) / 10 : Math.round(h)
  return words ? `${shown} ${words.hours}` : `${shown} hour${shown === 1 ? '' : 's'}`
}

const dayPart = (hour: number): string =>
  hour < 5 ? '深夜' : hour < 8 ? '清晨' : hour < 12 ? '上午' : hour === 12 ? '中午' : hour < 18 ? '下午' : '晚上'

/** An hour of the day as people say it: 晚上 9 點, 晚上 9 点, 9 pm. */
export function hourOfDay(hour: number, language: Language): string {
  const h12 = hour % 12 || 12
  if (language === 'en') return `${h12} ${hour < 12 ? 'am' : 'pm'}`
  return `${dayPart(hour)} ${h12} ${WORDS[languageScript(language)].oClock}`
}

/** The most characters of a title that a line of the colophon has room for, in its smaller type; on a square card fewer. */
export const COLOPHON_TITLE = { line: 19, square: 13 }

/** The period's heading: 2026 年的閱讀, 2026 年 11 月的阅读; Your 2026 in reading. */
export function periodHeading(period: ReviewPeriod, language: Language): string {
  if (language !== 'en') {
    const { reading } = WORDS[languageScript(language)]
    return period.month ? `${period.year} 年 ${period.month} 月${reading}` : `${period.year} 年${reading}`
  }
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

/** A whole number in Chinese numerals: 9 九, 43 四十三, 109 一百零九, 12000 一萬二千 (一万二千). */
export function chineseNumber(n: number, script: ChineseScript = 'hant'): string {
  n = Math.max(0, Math.round(n))
  if (n < 10) return DIGITS[n]
  if (n >= 100000) return String(n)
  const units = ['', '十', '百', '千', script === 'hans' ? '万' : '萬']
  const digits = String(n).split('').map(Number)
  let out = ''
  let zero = false
  digits.forEach((d, i) => {
    const unit = units[digits.length - 1 - i]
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

/** Time read in Chinese numerals: 二十分鐘, 一百零九小时. */
export function chineseTime(seconds: number, script: ChineseScript = 'hant'): string {
  const words = WORDS[script]
  if (seconds < 3600) return `${chineseNumber(Math.max(1, Math.round(seconds / 60)), script)}${words.minutes}`
  return `${chineseNumber(seconds / 3600, script)}${words.hours}`
}

/** The hour of the day in words: 晚上九時, 晚上九时. */
function chineseHour(hour: number, script: ChineseScript): string {
  return `${dayPart(hour)}${chineseNumber(hour % 12 || 12, script)}${WORDS[script].hourMark}`
}

/** A year, or a month of it, in Chinese numerals: 二〇二六年, 二〇二六年十一月. */
export function chinesePeriod(period: ReviewPeriod, script: ChineseScript = 'hant'): string {
  return `${chineseYear(period.year)}年${period.month ? `${chineseNumber(period.month, script)}月` : ''}`
}

// ------------------------------------------------------------- the colophon

/** The period as the title of a colophon: 二〇二六年閱讀錄, 二〇二六年十一月阅读录. */
export function colophonTitle(period: ReviewPeriod, script: ChineseScript = 'hant'): string {
  return `${chinesePeriod(period, script)}${WORDS[script].record}`
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/**
 * A review as the entries of a colophon (版權頁), label and value: 閱讀, 一百零九小時;
 * 阅读, 一百零九小时; Reading, 109 hours. Empty when nothing was read.
 */
export function colophonEntries(r: ReadingReview, language: Language, room = COLOPHON_TITLE.line): [string, string][] {
  if (!r.seconds) return []
  if (language !== 'en') {
    const script = languageScript(language)
    const w = WORDS[script]
    const num = (n: number): string => chineseNumber(n, script)
    const entries: [string, string][] = [
      [w.read, chineseTime(r.seconds, script)],
      [w.opened, `${num(r.daysRead)}日`],
      [w.run, `${w.longest}${num(r.longestRun)}日`],
      [w.finished, r.finished.length ? `${num(r.finished.length)}${w.volumes}` : w.noneYet]
    ]
    if (r.peakHour !== undefined) entries.push([w.usually, chineseHour(r.peakHour, script)])
    if (r.topBook) entries.push([w.longestWith, `《${shortTitle(r.topBook.title, room)}》`])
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
