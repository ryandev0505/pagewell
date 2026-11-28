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

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** The summary as sentences: the first one is set large. */
export function summarySentences(r: ReadingReview, language: Language): string[] {
  const zh = language === 'zh-TW'
  if (!r.seconds) return [zh ? '這段期間還沒有閱讀紀錄。' : 'No reading recorded in this period yet.']
  const lines = [zh ? `讀了 ${readingTime(r.seconds, language)}。` : `You read for ${readingTime(r.seconds, language)}.`]
  lines.push(
    zh
      ? `${r.daysRead} 天翻開書，最長連讀 ${r.longestRun} 天。`
      : `You opened a book on ${plural(r.daysRead, 'day', 'days')}, ${r.longestRun} in a row at most.`
  )
  const n = r.finished.length
  lines.push(zh ? (n ? `讀完 ${n} 本書。` : '還沒有讀完的書。') : n ? `You finished ${plural(n, 'book', 'books')}.` : 'No books finished yet.')
  if (r.peakHour !== undefined) {
    lines.push(zh ? `最常在${hourOfDay(r.peakHour, language)}讀書。` : `You read most around ${hourOfDay(r.peakHour, language)}.`)
  }
  if (r.topBook) {
    lines.push(
      zh
        ? `讀得最久的是《${r.topBook.title}》，${readingTime(r.topBook.seconds, language)}。`
        : `Longest with ${r.topBook.title}: ${readingTime(r.topBook.seconds, language)}.`
    )
  }
  return lines
}
