// What a chapter has in its text that its page doesn't show: a book's styles hide it. Nobody is told
// of from that. (A search asks the browser, which has to lay the chapter out for it: search-text.ts.
// For every chapter of a book that would take too long: what its styles say they hide will do.)

/** The selectors of a chapter's styles that hide what they are for, and those that show it after all. */
export interface Hiding {
  hides: string[]
  shows: string[]
}

/** More of them than any book needs are a book made to keep the reader waiting. */
const MOST = 200

/** What a style sheet says of it, where its conditions hold. */
function hidingOf(rules: Iterable<CSSRule>, { hides, shows }: Hiding): void {
  for (const rule of rules) {
    if (hides.length + shows.length > MOST) return
    if (rule instanceof CSSStyleRule) {
      const { display, visibility } = rule.style
      if (display === 'none' || visibility === 'hidden') hides.push(rule.selectorText)
      else if (display || visibility) shows.push(rule.selectorText)
    } else if (rule instanceof CSSMediaRule ? matchMedia(rule.conditionText).matches : rule instanceof CSSSupportsRule ? CSS.supports(rule.conditionText) : rule instanceof CSSLayerBlockRule) {
      hidingOf((rule as CSSGroupingRule).cssRules, { hides, shows })
    }
  }
}

/** Reads what a book's styles hide, each of its style sheets once. */
export class Unseen {
  private readonly sheets = new Map<string, Promise<Hiding | undefined>>()

  /** @param read reads a file of the book by its address */
  constructor(private readonly read: (url: string) => Promise<string>) {}

  /** What the styles of a chapter hide; undefined when that is nothing, as in most books. */
  async of(doc: Document, url: string): Promise<Hiding | undefined> {
    const all: Hiding = { hides: [], shows: [] }
    for (const el of doc.querySelectorAll('link[rel~="stylesheet" i][href]:not([rel~="alternate" i]), style')) {
      const media = el.getAttribute('media')
      if (media && !matchMedia(media).matches) continue
      const href = el.getAttribute('href')
      const own = href === null ? this.parse(el.textContent ?? '') : await this.sheet(new URL(href, new URL(url, 'http://book/')).pathname)
      all.hides.push(...(own?.hides ?? []))
      all.shows.push(...(own?.shows ?? []))
    }
    return all.hides.length || doc.querySelector('[style*="display" i], [style*="visibility" i]') ? all : undefined
  }

  private sheet(url: string): Promise<Hiding | undefined> {
    let sheet = this.sheets.get(url)
    // (one the book names and doesn't hold has no styles)
    if (!sheet) this.sheets.set(url, (sheet = this.read(url).then((css) => this.parse(css), () => undefined)))
    return sheet
  }

  private parse(css: string): Hiding | undefined {
    if (!/\b(?:display|visibility)\b/i.test(css)) return undefined
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    const found: Hiding = { hides: [], shows: [] }
    hidingOf(sheet.cssRules, found)
    return found
  }
}

/**
 * The elements of a chapter that aren't seen, and with them all that is in them. One that another
 * style shows is taken as seen: which of the two counts is the browser's to say.
 */
export function unseenIn(doc: Document, hiding: Hiding | undefined): ReadonlySet<Element> | undefined {
  if (!hiding) return undefined
  const all = (selectors: string[]): Set<Element> => {
    const found = new Set<Element>()
    for (const selector of selectors) {
      try {
        for (const el of doc.querySelectorAll(selector)) found.add(el)
      } catch {
        // (a selector with a prefix of the sheet's own: epub|type)
      }
    }
    return found
  }
  const unseen = all(hiding.hides)
  if (unseen.size) for (const el of all(hiding.shows)) unseen.delete(el)
  for (const el of doc.querySelectorAll<HTMLElement>('[style*="display" i], [style*="visibility" i]')) {
    const { display, visibility } = el.style ?? {}
    if (display === 'none' || visibility === 'hidden') unseen.add(el)
    else if (display || visibility) unseen.delete(el)
  }
  unseen.delete(doc.body)
  unseen.delete(doc.documentElement)
  return unseen.size ? unseen : undefined
}
