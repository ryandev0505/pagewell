/**
 * The Chinese faces that come with Pagewell, made once for the window and lent to each chapter.
 *
 * A chapter is a document of its own, and one that declares its faces itself has them read, and
 * the size of every character in them worked out, all over again: half a second for a chapter of
 * 70,000 characters, each time one was gone to, or counted in the background. Faces that belong
 * to the window keep what is known of them, and the next chapter is laid out in a tenth of that.
 */
import { bundledFamilyCssUrl, lentFamilies } from '../themes'

/** The descriptors those rules have (scripts/copy-fonts.mjs): with another, a face would not be the one declared. */
const KNOWN = new Set(['font-family', 'src', 'font-weight', 'font-style', 'font-display', 'unicode-range'])

/** The faces a stylesheet declares, their files' addresses as it means them. */
export function facesIn(rules: Iterable<CSSRule>, sheet: string): FontFace[] {
  return Array.from(rules).flatMap((rule) => {
    const { style } = rule as CSSFontFaceRule
    if (rule.type !== CSSRule.FONT_FACE_RULE) return []
    const unknown = Array.from(style).find((name) => !KNOWN.has(name))
    if (unknown) console.warn(`a font face lent without its ${unknown}`, sheet)
    const of = (name: string): string => style.getPropertyValue(name)
    const src = of('src').replace(/url\("?([^")]+)"?\)/g, (_, url: string) => `url("${new URL(url, sheet).href}")`)
    return new FontFace(of('font-family').replace(/^["']|["']$/g, ''), src, {
      weight: of('font-weight') || 'normal',
      style: of('font-style') || 'normal',
      display: (of('font-display') || 'auto') as FontDisplay,
      unicodeRange: of('unicode-range') || 'U+0-10FFFF'
    })
  })
}

const made = new Map<string, Promise<FontFace[]>>()

/** A family's faces: its stylesheet read once, applied to nothing. None when it can't be read (the next font in line is used). */
function facesOf(family: string): Promise<FontFace[]> {
  let faces = made.get(family)
  if (!faces) {
    const url = bundledFamilyCssUrl(family)!
    faces = new Promise<FontFace[]>((resolve) => {
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      link.media = 'not all'
      link.href = url
      link.onload = () => {
        try {
          resolve(facesIn(link.sheet!.cssRules, url))
        } catch (err) {
          console.warn('could not read the faces of', family, err)
          resolve([])
        }
        link.remove()
      }
      link.onerror = () => {
        made.delete(family)
        link.remove()
        resolve([])
      }
      document.head.append(link)
    })
    made.set(family, faces)
  }
  return faces
}

/** What each chapter has been lent, when it has it, and those of the faces that hadn't loaded as it was given them. */
const loans = new WeakMap<Document, { families: Set<string>; arrived: Promise<unknown>; unread: Set<FontFace> }>()

/**
 * Lends a chapter the faces its style names. (To lay its text out in one doesn't load it, as it
 * would a face the chapter declared: what isn't asked for with fonts.load stays in the font it
 * falls back to. loadTextFonts asks for all of a chapter's text.)
 */
export function lendFonts(doc: Document, css: string): void {
  let loan = loans.get(doc)
  if (!loan) loans.set(doc, (loan = { families: new Set(), arrived: Promise.resolve(), unread: new Set() }))
  for (const family of lentFamilies(css)) {
    if (loan.families.has(family)) continue
    loan.families.add(family)
    const lent = facesOf(family).then((faces) => {
      // (the chapter can have been taken away meanwhile)
      if (loans.get(doc) !== loan) return
      for (const face of faces) {
        doc.fonts.add(face)
        if (face.status !== 'loaded') loan.unread.add(face)
      }
    })
    loan.arrived = Promise.all([loan.arrived, lent])
  }
}

/** Resolves once a chapter has the faces it is lent. */
export function fontsLent(doc: Document): Promise<unknown> {
  return loans.get(doc)?.arrived ?? Promise.resolve()
}

/**
 * Has text drawn before its faces had loaded drawn in them. Of two chapters that wait for one
 * face, only the first to ask was told that it had loaded, and the other went on in the font it
 * had fallen back to: given the face anew, it looks again.
 */
export function drawInLoaded(doc: Document): void {
  const loan = loans.get(doc)
  if (!loan) return
  for (const face of loan.unread) {
    if (face.status !== 'loaded') continue
    loan.unread.delete(face)
    doc.fonts.delete(face)
    doc.fonts.add(face)
  }
}

/** Takes the faces back from a chapter that is taken away: they would keep all of it in memory. */
export function returnFonts(doc: Document | undefined): void {
  if (!doc || !loans.delete(doc)) return
  doc.fonts.clear()
}
