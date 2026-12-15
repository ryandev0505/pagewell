import JSZip from 'jszip'
import { forgivingZip } from '../lib/epub-repair'

/** How a book's publisher laid it out, as its package document says. */
export interface PublishedLayout {
  /** set in vertical lines: a Chinese, Japanese or Korean book whose pages turn right to left */
  vertical: boolean
  /** every page drawn at a fixed size (a comic, a picture book): nothing reflows */
  fixed: boolean
  /** pages turn right to left without vertical lines: Arabic, Hebrew, or the fixed pages of a manga */
  rightToLeft: boolean
  /** fixed pages never set side by side (rendition:spread none), as pages wider than tall are */
  onePage?: boolean
}

export const REFLOWABLE: PublishedLayout = { vertical: false, fixed: false, rightToLeft: false }

/** Whether pictures in a book in this language turn right to left when the book doesn't say. */
export const turnsRightToLeft = (language: string | undefined): boolean => /^(ja|jpn)\b/i.test(language ?? '')

/**
 * Reads a package document's layout: its spine's direction, its language, rendition:layout.
 * Fixed pages whose book gives no direction turn as books in its language do: a Japanese
 * one's right to left.
 */
export function opfLayout(opf: string): PublishedLayout {
  const direction = /<spine\b[^>]*\bpage-progression-direction\s*=\s*["'](rtl|ltr)["']/i.exec(opf)?.[1].toLowerCase()
  const turnsLeft = direction === 'rtl'
  const language = /<dc:language\b[^>]*>\s*([A-Za-z]+)/i.exec(opf)?.[1] ?? ''
  const fixed = /<meta\b[^>]*\bproperty\s*=\s*["']rendition:layout["'][^>]*>\s*pre-paginated\s*</i.test(opf)
  // vertical lines turn right to left; so do Arabic and Hebrew, whose lines are horizontal
  const vertical = turnsLeft && !fixed && /^(zh|zho|chi|ja|jpn|ko|kor)$/i.test(language)
  const rightToLeft = turnsLeft ? !vertical : fixed && !direction && turnsRightToLeft(language)
  const onePage = fixed && /<meta\b[^>]*\bproperty\s*=\s*["']rendition:spread["'][^>]*>\s*none\s*</i.test(opf)
  return { vertical, fixed, rightToLeft, ...(onePage ? { onePage } : {}) }
}

/** The layout of an EPUB file (see opfLayout); a file without a package document reflows. */
export async function publishedLayout(epub: ArrayBuffer): Promise<PublishedLayout> {
  const zip = forgivingZip(await JSZip.loadAsync(epub))
  const container = await zip.file('META-INF/container.xml')?.async('string')
  const path = /\bfull-path\s*=\s*["']([^"']+)["']/.exec(container ?? '')?.[1]
  const opf = path ? await zip.file(path)?.async('string') : undefined
  return opf ? opfLayout(opf) : REFLOWABLE
}
