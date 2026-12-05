import JSZip from 'jszip'

/**
 * Whether a package document belongs to a book its publisher set in vertical lines: a
 * Chinese, Japanese or Korean book whose pages turn right to left. (An Arabic or Hebrew
 * book turns its pages the same way, with horizontal lines.)
 */
export function opfReadsVertically(opf: string): boolean {
  const rightToLeft = /<spine\b[^>]*\bpage-progression-direction\s*=\s*["']rtl["']/i.test(opf)
  const language = /<dc:language\b[^>]*>\s*([A-Za-z]+)/i.exec(opf)?.[1] ?? ''
  return rightToLeft && /^(zh|zho|chi|ja|jpn|ko|kor)$/i.test(language)
}

/** Whether an EPUB file is a book set in vertical lines (see opfReadsVertically). */
export async function readsVertically(epub: ArrayBuffer): Promise<boolean> {
  const zip = await JSZip.loadAsync(epub)
  const container = await zip.file('META-INF/container.xml')?.async('string')
  const path = /\bfull-path\s*=\s*["']([^"']+)["']/.exec(container ?? '')?.[1]
  const opf = path ? await zip.file(path)?.async('string') : undefined
  return !!opf && opfReadsVertically(opf)
}
