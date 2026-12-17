// What a search looks through: the text a chapter shows. epub.js looked through the whole
// file, its <title>, its styles and its scripts too, and offered places no page has.

/** A chapter as epub.js has it, loaded. */
interface SearchedSection {
  /** its address in the book */
  url: string
  document: Document
  cfiFromRange(range: Range): string
}

/** Elements whose text no page shows. */
const UNSHOWN = new Set(['head', 'title', 'desc', 'metadata', 'style', 'script', 'template', 'rp', 'annotation', 'annotation-xml'])

/** What hides an element, each with the value that does. */
const HIDING = { display: 'none', visibility: 'hidden' } as const

/** A rule of the book's styles that says whether what it picks is shown. */
interface DisplayRule {
  property: keyof typeof HIDING
  selector: string
  /** how it stands against other rules, as CSS weighs them: !important, ids, classes, names */
  weight: number
  hides: boolean
}

function weightOf(selector: string): number {
  const count = (part: RegExp): number => selector.match(part)?.length ?? 0
  return count(/#[\w-]+/g) * 10_000 + count(/\.[\w-]+|\[[^\]]*\]|(?<!:):(?!:)[\w-]+/g) * 100 + count(/(?:^|[\s>+~])[a-z][\w-]*/gi)
}

function displayRules(rules: CSSRuleList): DisplayRule[] {
  return [...rules].flatMap((rule): DisplayRule[] => {
    if (rule instanceof CSSMediaRule) return matchMedia(rule.media.mediaText).matches ? displayRules(rule.cssRules) : []
    if (!(rule instanceof CSSStyleRule)) return []
    return (['display', 'visibility'] as const).flatMap((property) => {
      const value = rule.style.getPropertyValue(property)
      if (!value) return []
      const important = rule.style.getPropertyPriority(property) ? 1_000_000 : 0
      // (each selector of a list weighs by itself)
      return rule.selectorText.split(/,(?![^(]*\))/).map((selector) => ({ property, selector, weight: weightOf(selector) + important, hides: value === HIDING[property] }))
    })
  })
}

function rulesOf(css: string): DisplayRule[] {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  return displayRules(sheet.cssRules)
}

/** What a book hides of its text, by its styles or in its markup, told without laying it out. */
export class HiddenText {
  private readonly sheets = new Map<string, Promise<DisplayRule[]>>()

  /** @param read reads a file of the book by its address */
  constructor(private readonly read: (url: string) => Promise<string>) {}

  private sheet(url: string): Promise<DisplayRule[]> {
    let rules = this.sheets.get(url)
    // (a style sheet the book names and doesn't hold hides nothing)
    if (!rules) this.sheets.set(url, (rules = this.read(url).then(rulesOf).catch(() => [])))
    return rules
  }

  /** Tells which elements of a chapter are hidden. */
  async in({ document: doc, url }: SearchedSection): Promise<(el: Element) => boolean> {
    const base = new URL(url, 'http://book/')
    const linked = [...doc.querySelectorAll('link[rel~="stylesheet"][href]')].map((link) => this.sheet(new URL(link.getAttribute('href')!, base).pathname))
    const rules = [...(await Promise.all(linked)).flat(), ...[...doc.querySelectorAll('head style')].flatMap((style) => rulesOf(style.textContent ?? ''))]
    const known = new Map<Element, boolean>()
    const matches = (el: Element, rule: DisplayRule): boolean => {
      try {
        return el.matches(rule.selector)
      } catch {
        return false
      }
    }
    // the rule that decides: the heaviest that picks the element, the last of those alike
    const byStyles = (el: Element, property: DisplayRule['property']): boolean =>
      rules.reduce<DisplayRule | undefined>((best, rule) => (rule.property === property && rule.weight >= (best?.weight ?? 0) && matches(el, rule) ? rule : best), undefined)?.hides ?? false
    const hidden = (el: Element): boolean => {
      const before = known.get(el)
      if (before !== undefined) return before
      const style = (el as HTMLElement).style as CSSStyleDeclaration | undefined
      const is =
        UNSHOWN.has(el.localName.toLowerCase()) ||
        el.hasAttribute('hidden') ||
        (style?.display ? style.display === HIDING.display : byStyles(el, 'display')) ||
        (style?.visibility ? style.visibility === HIDING.visibility : byStyles(el, 'visibility')) ||
        (!!el.parentElement && hidden(el.parentElement))
      known.set(el, is)
      return is
    }
    return hidden
  }
}

/** How much of a long paragraph is quoted around what was found in it. */
const EXCERPT = 150

/** Where a chapter shows a text, in any case: each place, and the words around it. */
export function findShown(section: SearchedSection, query: string, hidden: (el: Element) => boolean): { cfi: string; excerpt: string }[] {
  const found: { cfi: string; excerpt: string }[] = []
  const doc = section.document
  const wanted = query.toLowerCase()
  const texts = doc.createTreeWalker(doc.body ?? doc.documentElement, NodeFilter.SHOW_TEXT)
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const text = node.nodeValue ?? ''
    const lower = text.toLowerCase()
    let at = lower.indexOf(wanted)
    if (at < 0 || (node.parentElement && hidden(node.parentElement))) continue
    for (; at >= 0; at = lower.indexOf(wanted, at + 1)) {
      const range = doc.createRange()
      range.setStart(node, at)
      range.setEnd(node, at + query.length)
      const excerpt = text.length < EXCERPT ? text : `...${text.substring(at - EXCERPT / 2, at + EXCERPT / 2)}...`
      found.push({ cfi: section.cfiFromRange(range), excerpt })
    }
  }
  return found
}
