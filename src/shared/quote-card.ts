import { PAPERS, TYPE_STYLES } from './reader-themes'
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
  quote: string
  note?: string
  /** the highlight's ink, drawn as a marker stroke beside the quote (#rrggbb) */
  ink: string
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
}

/** A quote shortened to whole characters, with an ellipsis when it was longer. */
export function clampText(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim()
  const chars = [...clean]
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : clean
}

/** Checks a card sent over IPC: known values only, text within its limits. */
export function isQuoteCardSpec(value: unknown): value is QuoteCardSpec {
  if (!value || typeof value !== 'object') return false
  const s = value as Record<string, unknown>
  const text = (v: unknown, max: number): boolean => typeof v === 'string' && [...v].length <= max
  return (
    text(s.quote, MAX_QUOTE_LENGTH) &&
    (s.quote as string).trim().length > 0 &&
    (s.note === undefined || text(s.note, MAX_NOTE_LENGTH)) &&
    typeof s.ink === 'string' &&
    /^#[0-9a-f]{6}$/i.test(s.ink) &&
    text(s.title, 300) &&
    (s.author === undefined || text(s.author, 300)) &&
    PAPERS.includes(s.paper as PaperId) &&
    typeof s.dark === 'boolean' &&
    TYPE_STYLES.includes(s.typeStyle as TypeStyleId) &&
    s.typeStyle !== 'book' &&
    typeof s.vertical === 'boolean' &&
    Object.prototype.hasOwnProperty.call(CARD_SIZES, s.size as string) &&
    typeof s.showSource === 'boolean' &&
    (s.language === 'zh-TW' || s.language === 'en')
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
