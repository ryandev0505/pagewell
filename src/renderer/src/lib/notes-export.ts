// Highlights and notes as text the reader can take anywhere: Markdown (Obsidian, Notion,
// any editor) or plain text. A book's title and author, then each quote under its chapter,
// with its note, its colour and its date.
import { languageLocale } from '@shared/language'
import type { NotesFormat } from '@shared/data-safety'
import type { Annotation, HighlightColor, Language } from '@shared/types'
import { type I18nKey, translate } from './i18n'

export interface NotesBook {
  title: string
  author?: string
  annotations: Annotation[]
}

const COLOR_LABELS: Record<HighlightColor, I18nKey> = {
  yellow: 'colorYellow',
  orange: 'colorOrange',
  green: 'colorGreen',
  blue: 'colorBlue',
  pink: 'colorPink',
  purple: 'colorPurple',
  underline: 'colorUnderline'
}

/** In the order of the book: by page, then by place, then by when they were made. */
export function inBookOrder(annotations: Annotation[]): Annotation[] {
  const key = (a: Annotation): number => (a.page ? a.page + (a.rects?.[0]?.[1] ?? 0) : (a.progress ?? 0) * 1e6)
  return [...annotations].sort((a, b) => key(a) - key(b) || a.createdAt - b.createdAt)
}

export function exportDate(ts: number, lang: Language): string {
  return new Date(ts).toLocaleDateString(languageLocale(lang), { year: 'numeric', month: 'long', day: 'numeric' })
}

/**
 * The line under a quote: its colour, its date and, in a PDF, its page; and, when its words were
 * not found in the copy of the book they were last looked for in, that they weren't.
 */
function details(a: Annotation, lang: Language): string {
  const parts = [translate(lang, COLOR_LABELS[a.color] ?? 'colorYellow'), exportDate(a.createdAt, lang)]
  if (a.page) parts.push(translate(lang, 'pageN', { n: a.page }))
  if (a.lostIn) parts.push(translate(lang, 'wordsNotFound'))
  return parts.join(' · ')
}

/** Text lines with nothing at either end, and no empty runs. */
function lines(text: string): string[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
}

/** A line of a quote, kept from being read as Markdown (a heading, a list, a rule). */
function literal(line: string): string {
  return /^([#>+\-*=|]|\d+[.)]\s)/.test(line) ? `\\${line}` : line
}

/** The notes of a book in Markdown; `level` is the level of the book's heading. */
export function notesMarkdown(book: NotesBook, lang: Language, level = 1): string {
  const h = (n: number): string => '#'.repeat(Math.min(6, level + n))
  const out: string[] = [`${h(0)} ${book.title}`]
  if (book.author) out.push(book.author)
  let chapter: string | null = null
  for (const a of inBookOrder(book.annotations)) {
    const here = a.chapter?.trim() ?? ''
    if (here && here !== chapter) out.push(`${h(1)} ${here}`)
    chapter = here || chapter
    // the quote's own lines stay lines (a poem), with Markdown's hard breaks
    out.push(lines(a.text).map((l) => `> ${literal(l)}`).join('  \n'))
    const note = lines(a.note ?? '')
    if (note.length) out.push(`**${translate(lang, 'noteLabel')}**${lang === 'en' ? ': ' : '：'}${note.join('  \n')}`)
    out.push(`*${details(a, lang)}*`)
  }
  return `${out.join('\n\n')}\n`
}

/** The notes of a book in plain text. */
export function notesText(book: NotesBook, lang: Language): string {
  const [open, close] = lang === 'zh-TW' ? ['「', '」'] : lang === 'zh-CN' ? ['“', '”'] : ['“', '”']
  const out: string[] = [book.author ? `${book.title}\n${book.author}` : book.title]
  let chapter: string | null = null
  for (const a of inBookOrder(book.annotations)) {
    const here = a.chapter?.trim() ?? ''
    if (here && here !== chapter) out.push(`【${here}】`)
    chapter = here || chapter
    const item = [`${open}${lines(a.text).join('\n')}${close}`]
    const note = lines(a.note ?? '')
    if (note.length) item.push(`${translate(lang, 'noteLabel')}${lang === 'en' ? ': ' : '：'}${note.join('\n')}`)
    item.push(details(a, lang))
    out.push(item.join('\n'))
  }
  return `${out.join('\n\n')}\n`
}

/** The notes of a book, in either format. */
export function bookNotes(book: NotesBook, lang: Language, format: NotesFormat): string {
  return format === 'md' ? notesMarkdown(book, lang) : notesText(book, lang)
}

/** Every book's notes in one file, a section for each book (books without notes are left out). */
export function allNotes(books: NotesBook[], lang: Language, format: NotesFormat, now = Date.now()): string {
  const title = translate(lang, 'notesExportTitle')
  const on = translate(lang, 'notesExportedOn', { date: exportDate(now, lang) })
  const withNotes = books.filter((b) => b.annotations.length)
  if (format === 'md') return [`# ${title}\n\n*${on}*\n`, ...withNotes.map((b) => notesMarkdown(b, lang, 2))].join('\n')
  const rule = '─'.repeat(24)
  return [`${title}\n${on}\n`, ...withNotes.map((b) => notesText(b, lang))].join(`\n${rule}\n\n`)
}
