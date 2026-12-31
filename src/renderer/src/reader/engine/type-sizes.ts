/**
 * The sizes of type that a book's style sheets give in pixels, points or by name (12pt, medium)
 * are those of a page 16px to the em, whatever the reader's text size: it did nothing in a book
 * that has them. Each is set as its share of the reader's size, as the sizes in em are.
 */

/** How much larger than 16px the reader's text is (set on the root, themes.ts). */
export const TYPE_SCALE_VAR = '--folio-type-scale'

const ABSOLUTE = /^\d*\.?\d+(px|pt|pc|in|cm|mm|q)$/i
/** CSS's own names for sizes, and those of <font size="1"> to 7. */
const NAMED: Record<string, number> = { 'xx-small': 9, 'x-small': 10, small: 13, medium: 16, large: 18, 'x-large': 24, 'xx-large': 32, 'xxx-large': 48 }
const FONT_SIZES = [10, 13, 16, 18, 24, 32, 48]

/** A size to set for one that a book gives, if it is absolute. */
export function scaledSize(size: string): string | undefined {
  const absolute = NAMED[size.toLowerCase()] ? `${NAMED[size.toLowerCase()]}px` : ABSOLUTE.test(size) ? size : undefined
  return absolute && `calc(${absolute} * var(${TYPE_SCALE_VAR}, 1))`
}

function scale(style: CSSStyleDeclaration | undefined): void {
  for (const name of ['font-size', 'line-height']) {
    const scaled = scaledSize(style?.getPropertyValue(name) ?? '')
    if (scaled) style!.setProperty(name, scaled, style!.getPropertyPriority(name))
  }
}

function scaleRules(rules: Iterable<CSSRule>): void {
  for (const rule of rules) {
    const { style, cssRules, styleSheet } = rule as Partial<CSSStyleRule & CSSImportRule>
    scale(style)
    try {
      const inner = cssRules ?? styleSheet?.cssRules
      if (inner?.length) scaleRules(Array.from(inner))
    } catch {
      // (a sheet whose rules may not be read)
    }
  }
}

/** Sets the absolute sizes of a chapter's type by the reader's size: its style sheets', but for the reader's own, and its elements'. */
export function scaleTypeSizes(doc: Document, own: string): void {
  scaleRules(Array.from(doc.styleSheets).filter((sheet) => (sheet.ownerNode as Element | null)?.id !== own).map((sheet) => ({ styleSheet: sheet }) as unknown as CSSRule))
  for (const el of doc.querySelectorAll<HTMLElement>('[style*="font"], [style*="line-height"]')) scale(el.style)
  for (const el of doc.querySelectorAll<HTMLElement>('font[size]')) {
    const said = el.getAttribute('size')!.trim()
    // (+1 and -1 are from 3, the middle one)
    const size = /^[+-]/.test(said) ? 3 + Number(said) : Number(said)
    if (size && !el.style.fontSize) el.style.fontSize = scaledSize(`${FONT_SIZES[Math.min(7, Math.max(1, Math.round(size))) - 1]}px`)!
  }
}
