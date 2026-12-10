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
}

export const REFLOWABLE: PublishedLayout = { vertical: false, fixed: false, rightToLeft: false }

/** Reads a package document's layout: its spine's direction, its language, rendition:layout. */
export function opfLayout(opf: string): PublishedLayout {
  const turnsLeft = /<spine\b[^>]*\bpage-progression-direction\s*=\s*["']rtl["']/i.test(opf)
  const language = /<dc:language\b[^>]*>\s*([A-Za-z]+)/i.exec(opf)?.[1] ?? ''
  const fixed = /<meta\b[^>]*\bproperty\s*=\s*["']rendition:layout["'][^>]*>\s*pre-paginated\s*</i.test(opf)
  // vertical lines turn right to left; so do Arabic and Hebrew, whose lines are horizontal
  const vertical = turnsLeft && !fixed && /^(zh|zho|chi|ja|jpn|ko|kor)$/i.test(language)
  return { vertical, fixed, rightToLeft: turnsLeft && !vertical }
}

/** The layout of an EPUB file (see opfLayout); a file without a package document reflows. */
export async function publishedLayout(epub: ArrayBuffer): Promise<PublishedLayout> {
  const zip = forgivingZip(await JSZip.loadAsync(epub))
  const container = await zip.file('META-INF/container.xml')?.async('string')
  const path = /\bfull-path\s*=\s*["']([^"']+)["']/.exec(container ?? '')?.[1]
  const opf = path ? await zip.file(path)?.async('string') : undefined
  return opf ? opfLayout(opf) : REFLOWABLE
}
