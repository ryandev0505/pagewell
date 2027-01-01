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
          const faces = facesIn(link.sheet!.cssRules, url)
          for (const face of faces) void face.loaded.then(() => cameLate(face), () => undefined)
          resolve(faces)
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

interface Loan {
  families: Set<string>
  /** the faces it was given, in that order */
  faces: FontFace[]
  /** when it has them */
  arrived: Promise<unknown>
  /** those of the faces that hadn't loaded as it was given them */
  unread: Set<FontFace>
  /** its text has been laid out, and drawn in what had loaded by then */
  laidOut?: boolean
}
/** What each chapter has been lent, till it is taken away (returnFonts). */
const loans = new Map<Document, Loan>()

/**
 * Lends a chapter the faces its style names. (To lay its text out in one that hasn't loaded has
 * the browser load it, as it would a face the chapter declared, but only the window is told that
 * it has: the text stays in the font it fell back to until the chapter is given the face anew.
 * So a chapter's text is asked for first (askFor), and what was missed is seen to: loadMissed
 * for the first layout, cameLate for what changes later.)
 */
export function lendFonts(doc: Document, css: string): void {
  let loan = loans.get(doc)
  if (!loan) loans.set(doc, (loan = { families: new Set(), faces: [], arrived: Promise.resolve(), unread: new Set() }))
  for (const family of lentFamilies(css)) {
    if (loan.families.has(family)) continue
    loan.families.add(family)
    const lent = facesOf(family).then((faces) => {
      // (the chapter can have been taken away meanwhile)
      if (loans.get(doc) !== loan) return
      for (const face of faces) {
        doc.fonts.add(face)
        loan.faces.push(face)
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

/** The faces that chapters have asked for: any other that loads is one that some text turned out to need. */
const asked = new WeakSet<FontFace>()

/** Loads the faces that a chapter's texts are set in, each a font and its letters; resolves once they are in, or failed. */
export function askFor(doc: Document, texts: Iterable<[font: string, letters: string]>): Promise<unknown> {
  // (one that is loading already was begun for another chapter: whether that one asked for it is known there)
  const idle = Array.from(loans.get(doc)?.unread ?? []).filter((face) => face.status === 'unloaded')
  const loading = Array.from(texts, ([font, letters]) => doc.fonts.load(font, letters).catch(() => []))
  for (const face of idle) if (face.status !== 'unloaded') asked.add(face)
  return Promise.all(loading)
}

/** Gives a chapter these faces anew, those that have loaded since it was lent them: its text is looked up in them again. */
function giveAnew(doc: Document, loan: Loan, faces: Iterable<FontFace>): void {
  const anew = new Set(Array.from(faces).filter((face) => face.status === 'loaded' && loan.unread.delete(face)))
  // (and those in use that were given after them: of two that have a letter, the browser takes the one given last)
  const first = loan.faces.findIndex((face) => anew.has(face))
  if (first < 0) return
  for (const face of loan.faces.slice(first)) {
    if (!anew.has(face) && (face.status !== 'loaded' || loan.unread.has(face))) continue
    doc.fonts.delete(face)
    doc.fonts.add(face)
  }
}

/** Has text drawn before its faces had loaded drawn in them. */
export function drawInLoaded(doc: Document): void {
  const loan = loans.get(doc)
  if (loan) giveAnew(doc, loan, loan.unread)
}

/** Lays a chapter out: the faces that this showed it to need, and that are still to come. (`begun`: only those that nothing was loading yet.) */
export function missed(doc: Document, begun = false): FontFace[] {
  const loan = loans.get(doc)
  if (!loan) return []
  // (it is laid out in these now)
  for (const face of loan.unread) if (face.status === 'loaded') loan.unread.delete(face)
  const idle = Array.from(loan.unread).filter((face) => face.status === 'unloaded')
  void doc.body?.offsetHeight
  loan.laidOut = true
  for (const face of idle) if (face.status !== 'unloaded') asked.add(face)
  // (one that another chapter had begun to load may be needed here too: nothing tells)
  return (begun ? idle : Array.from(loan.unread)).filter((face) => face.status === 'loading')
}

/**
 * Lays a chapter out, and has it drawn in the faces that this showed it to need and nothing had
 * asked for: a style sheet has many ways to put letters in, or give some a weight, that no element
 * of the chapter has.
 */
export async function loadMissed(doc: Document, faces = missed(doc)): Promise<void> {
  const loan = loans.get(doc)
  await Promise.all(faces.map((face) => face.loaded.catch(() => undefined)))
  if (loan && loans.get(doc) === loan) giveAnew(doc, loan, faces)
}

let late: FontFace[] = []

/**
 * A face has loaded. If no chapter had asked for it, one that is already shown turned out to need
 * it: the app went dark, say, and the book's style sheet has lighter type for that. (Which one it
 * was isn't known. A moment later, for all that came together to be given at once.)
 */
function cameLate(face: FontFace): void {
  if (late.push(face) > 1) return
  setTimeout(() => {
    const faces = late.filter((one) => !asked.has(one))
    late = []
    for (const [doc, loan] of loans) if (loan.laidOut) giveAnew(doc, loan, faces)
  }, 50)
}

/** Takes the faces back from a chapter that is taken away: they would keep all of it in memory. */
export function returnFonts(doc: Document | undefined): void {
  if (!doc || !loans.delete(doc)) return
  doc.fonts.clear()
}
