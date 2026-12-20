import type { AudioTrack } from '@shared/types'

/**
 * Free public-domain catalogues behind the library's free-books pages:
 * Project Gutenberg (through the Gutendex API) and LibriVox.
 */
export interface StoreItem {
  kind: 'ebook' | 'audiobook'
  source: string
  title: string
  author: string
  coverUrl?: string
  description?: string
  subjects: string[]
  language?: string
  downloads?: number
  epubUrl?: string
  durationText?: string
  tracks?: AudioTrack[]
  /** sources the book was offered under before (鏡花緣's other edition): a copy taken then is this one */
  formerSources?: string[]
}

/** The copy of a free book the library has, taken under its source now or one it had before. */
export function ownedCopy<B extends { source?: string }>(item: StoreItem, books: B[]): B | undefined {
  return books.find((b) => !!b.source && (b.source === item.source || !!item.formerSources?.includes(b.source)))
}

interface GutendexBook {
  id: number
  title: string
  authors: { name: string }[]
  summaries?: string[]
  subjects?: string[]
  languages?: string[]
  download_count?: number
  formats: Record<string, string>
}

interface LibriVoxBook {
  id: string
  title: string
  description?: string
  language?: string
  totaltime?: string
  authors?: { first_name?: string; last_name?: string }[]
  coverart_jpg?: string
  coverart_thumbnail?: string
  genres?: { name: string }[]
  sections?: { title: string; listen_url: string; playtime?: string }[]
}

/** "Wu, Cheng'en" → "Cheng'en Wu" */
export function displayAuthor(name: string): string {
  const parts = name.split(', ')
  return parts.length === 2 ? `${parts[1]} ${parts[0]}` : name
}

export function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function fromGutendex(b: GutendexBook): StoreItem | null {
  const epubUrl = b.formats['application/epub+zip']
  if (!epubUrl) return null
  return {
    kind: 'ebook',
    source: `gutenberg:${b.id}`,
    title: b.title.replace(/\s+/g, ' ').trim(),
    author: b.authors?.[0] ? displayAuthor(b.authors[0].name) : '',
    coverUrl: b.formats['image/jpeg'],
    description: b.summaries?.[0]?.replace(/\s*\(This is an automatically generated summary\.\)\s*$/, ''),
    subjects: (b.subjects ?? []).slice(0, 6),
    language: b.languages?.[0],
    downloads: b.download_count,
    epubUrl
  }
}

export function fromLibriVox(b: LibriVoxBook): StoreItem | null {
  const tracks: AudioTrack[] = (b.sections ?? [])
    .filter((s) => s.listen_url)
    .map((s) => ({ title: s.title, url: s.listen_url, duration: Number(s.playtime) || undefined }))
  if (!tracks.length) return null
  const author = (b.authors ?? []).map((a) => `${a.first_name ?? ''} ${a.last_name ?? ''}`.trim()).filter(Boolean).join(', ')
  return {
    kind: 'audiobook',
    source: `librivox:${b.id}`,
    title: b.title.replace(/\s+/g, ' ').trim(),
    author,
    coverUrl: b.coverart_jpg || b.coverart_thumbnail,
    description: b.description ? stripHtml(b.description) : undefined,
    subjects: (b.genres ?? []).map((g) => g.name).slice(0, 6),
    language: b.language,
    durationText: b.totaltime,
    tracks
  }
}

/**
 * Books from the Gutendex catalogue, most downloaded first (its default order).
 * Don't add `sort=popular`: it returns the same order but isn't cached by
 * gutendex.com, and on 2026-12-13 it took over 60 s or never answered.
 */
export async function gutenbergBooks(query = ''): Promise<StoreItem[]> {
  const url = query ? `https://gutendex.com/books/?${query}` : 'https://gutendex.com/books/'
  const data = (await window.folio.storeFetch(url)) as { results?: GutendexBook[] }
  return (data.results ?? []).map(fromGutendex).filter((x): x is StoreItem => !!x)
}

export async function librivoxBooks(query: string): Promise<StoreItem[]> {
  const data = (await window.folio.storeFetch(
    `https://librivox.org/api/feed/audiobooks/?format=json&extended=1&coverart=1&${query}`
  )) as { books?: LibriVoxBook[] }
  return (data.books ?? []).map(fromLibriVox).filter((x): x is StoreItem => !!x)
}
