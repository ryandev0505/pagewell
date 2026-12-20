/**
 * A page of a book that is an SVG document of its own (EPUB 3 allows one in the spine, in a
 * book of fixed pages its viewBox the page's size), as a page of XHTML that holds the drawing.
 * epub.js reads only XHTML as a document: an SVG file it took for text, and the page was never
 * shown. The page's size goes into a viewport, as an XHTML page of fixed layout gives it, and
 * the drawing is drawn at that size. Null for a file that has no <svg>.
 */
export function svgAsPage(svg: string): string | null {
  const start = svg.search(/<svg[\s>]/i)
  if (start < 0) return null
  const drawing = svg.slice(start)
  const tag = /^<svg\b[^>]*>/i.exec(drawing)?.[0]
  if (!tag) return null
  const attribute = (name: string): string | undefined => new RegExp(`\\s${name}\\s*=\\s*(["'])([^"']*)\\1`, 'i').exec(tag)?.[2]
  const pixels = (value: string | undefined): number => (value && /^\s*\d+(\.\d+)?\s*(px)?\s*$/.test(value) ? parseFloat(value) : NaN)
  const box = attribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  // the viewBox is the page's size; without one, the drawing's own width and height in pixels
  const [width, height] = box?.length === 4 && box[2] > 0 && box[3] > 0 ? [box[2], box[3]] : [pixels(attribute('width')), pixels(attribute('height'))]
  const sized = width > 0 && height > 0
  const page = sized ? tag.replace(/\s(width|height)\s*=\s*(["'])[^"']*\2/gi, '').replace(/^<svg\b/i, `<svg width="${width}" height="${height}"`) : tag
  const viewport = sized ? `<meta name="viewport" content="width=${width}, height=${height}"/>` : ''
  return (
    '<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title></title>' +
    `${viewport}</head><body style="margin: 0">${page}${drawing.slice(tag.length)}</body></html>`
  )
}
