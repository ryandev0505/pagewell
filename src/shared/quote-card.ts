import type { ChineseScript } from './language'
import { isLanguage } from './language'
import { PAPERS, TYPE_STYLES } from './reader-themes'
import type { ReadingReview, ReviewBook } from './review'
import type { Language, PaperId, TypeStyleId } from './types'

/** A quote card: a passage set on one of the papers, as an image to share. */
export type CardSize = 'portrait' | 'story' | 'square'

/** Pixel sizes, for posts (4:5), stories (9:16) and square posts. */
export const CARD_SIZES: Record<CardSize, { width: number; height: number }> = {
  portrait: { width: 1080, height: 1350 },
  story: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 }
}

/** The longest quote a card sets: a passage, not a page of the book. */
export const MAX_QUOTE_LENGTH = 300
/** The longest note a card shows under its quote. */
export const MAX_NOTE_LENGTH = 200

export interface QuoteCardSpec {
  kind?: 'quote'
  quote: string
  note?: string
  title: string
  author?: string
  paper: PaperId
  dark: boolean
  /** any type style but As published (the publisher's font is the book's, not the card's) */
  typeStyle: TypeStyleId
  vertical: boolean
  size: CardSize
  showSource: boolean
  language: Language
  /** the characters the passage is in, as the page showed it (picks the faces of Chinese
   * fonts); without it, the interface language's */
  script?: ChineseScript
}

/**
 * A quote shortened to whole characters, with an ellipsis when it was longer. Its lines stay
 * lines (a poem's, the paragraphs it runs over). A blank one stays only where others follow one
 * another without, between a poem's stanzas: a page that sets its paragraphs apart has one
 * after each.
 */
export function clampText(text: string, max: number): string {
  const lines = text.split(/\r\n?|\n/).map((line) => line.replace(/\s+/g, ' ').trim())
  const apart = lines.join('\n').trim().replace(/\n{3,}/g, '\n\n')
  const clean = /[^\n]\n[^\n]/.test(apart) ? apart : apart.replaceAll('\n\n', '\n')
  const chars = [...clean]
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : clean
}

/** The longest line of a poem, in ems: a letter takes about half of one, a Chinese character all of it. */
const VERSE_EMS = 30

/** Whether a quote's lines are a poem's (or an address's, or short speeches): none is as long as a paragraph. */
export function isVerse(quote: string): boolean {
  const lines = quote.split('\n')
  const ems = (line: string): number => [...line].reduce((sum, char) => sum + (char < '\u2e80' ? 0.5 : 1), 0)
  return lines.length > 1 && lines.every((line) => ems(line) <= VERSE_EMS)
}

/** Checks a card sent over IPC: known values only, text within its limits. */
export function isQuoteCardSpec(value: unknown): value is QuoteCardSpec {
  if (!value || typeof value !== 'object') return false
  const s = value as Record<string, unknown>
  const text = (v: unknown, max: number): boolean => typeof v === 'string' && [...v].length <= max
  return (
    (s.kind === undefined || s.kind === 'quote') &&
    text(s.quote, MAX_QUOTE_LENGTH) &&
    (s.quote as string).trim().length > 0 &&
    (s.note === undefined || text(s.note, MAX_NOTE_LENGTH)) &&
    text(s.title, 300) &&
    (s.author === undefined || text(s.author, 300)) &&
    PAPERS.includes(s.paper as PaperId) &&
    typeof s.dark === 'boolean' &&
    TYPE_STYLES.includes(s.typeStyle as TypeStyleId) &&
    s.typeStyle !== 'book' &&
    typeof s.vertical === 'boolean' &&
    Object.prototype.hasOwnProperty.call(CARD_SIZES, s.size as string) &&
    typeof s.showSource === 'boolean' &&
    isLanguage(s.language) &&
    (s.script === undefined || s.script === 'hans' || s.script === 'hant')
  )
}

/** A file name for a card: the book's title without the characters Windows doesn't allow. */
export function cardFileName(title: string): string {
  const name = title
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  return `${name || 'Pagewell'}.png`
}

// ------------------------------------------------------------- reading reviews

/** A reading review card: the summary as a colophon, the calendar, or the books finished. */
export type ReviewFace = 'summary' | 'calendar' | 'books'

export interface ReviewCardSpec {
  kind: 'review'
  face: ReviewFace
  review: ReadingReview
  paper: PaperId
  dark: boolean
  typeStyle: TypeStyleId
  size: CardSize
  language: Language
}

/** Any card the card window renders. */
export type CardSpec = QuoteCardSpec | ReviewCardSpec

const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0

function isReviewBook(v: unknown): v is ReviewBook {
  if (!v || typeof v !== 'object') return false
  const b = v as Record<string, unknown>
  return (
    typeof b.id === 'string' &&
    b.id.length <= 100 &&
    typeof b.title === 'string' &&
    b.title.length <= 300 &&
    typeof b.author === 'string' &&
    b.author.length <= 300 &&
    typeof b.hasCover === 'boolean' &&
    isCount(b.coverVersion)
  )
}

function isReadingReview(v: unknown): v is ReadingReview {
  if (!v || typeof v !== 'object') return false
  const r = v as Record<string, unknown>
  const period = r.period as Record<string, unknown> | undefined
  const days = r.days as Record<string, unknown> | undefined
  const top = r.topBook as Record<string, unknown> | undefined
  return (
    !!period &&
    Number.isInteger(period.year) &&
    (period.year as number) >= 1970 &&
    (period.year as number) <= 2200 &&
    (period.month === undefined || (Number.isInteger(period.month) && (period.month as number) >= 1 && (period.month as number) <= 12)) &&
    isCount(r.seconds) &&
    isCount(r.daysRead) &&
    isCount(r.longestRun) &&
    !!days &&
    typeof days === 'object' &&
    Object.keys(days).length <= 366 &&
    Object.entries(days).every(([k, s]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && isCount(s)) &&
    Array.isArray(r.finished) &&
    r.finished.length <= 400 &&
    r.finished.every(isReviewBook) &&
    (top === undefined || (isReviewBook(top) && isCount(top.seconds))) &&
    Array.isArray(r.hours) &&
    r.hours.length === 24 &&
    r.hours.every(isCount) &&
    (r.peakHour === undefined || (Number.isInteger(r.peakHour) && (r.peakHour as number) >= 0 && (r.peakHour as number) <= 23))
  )
}

export function isReviewCardSpec(value: unknown): value is ReviewCardSpec {
  if (!value || typeof value !== 'object') return false
  const s = value as Record<string, unknown>
  return (
    s.kind === 'review' &&
    (s.face === 'summary' || s.face === 'calendar' || s.face === 'books') &&
    isReadingReview(s.review) &&
    PAPERS.includes(s.paper as PaperId) &&
    typeof s.dark === 'boolean' &&
    TYPE_STYLES.includes(s.typeStyle as TypeStyleId) &&
    s.typeStyle !== 'book' &&
    Object.prototype.hasOwnProperty.call(CARD_SIZES, s.size as string) &&
    isLanguage(s.language)
  )
}

/** Checks a card sent over IPC. */
export function isCardSpec(value: unknown): value is CardSpec {
  return isQuoteCardSpec(value) || isReviewCardSpec(value)
}

/** A file name for a card's image. */
export function cardImageName(spec: CardSpec): string {
  if (spec.kind !== 'review') return cardFileName(spec.title)
  const { year, month } = spec.review.period
  return cardFileName(`Pagewell ${year}${month ? `-${String(month).padStart(2, '0')}` : ''}`)
}
