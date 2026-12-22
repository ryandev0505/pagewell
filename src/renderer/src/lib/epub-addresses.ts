// The addresses of a book's pictures, fonts and styles in its chapters and style sheets. The page
// is shown outside the book, so epub.js gives each file an address of its own (blob:…) and puts
// that in place of the one the book has. It did so letter by letter, wherever the name stood: with
// a 1.jpg beside the chapter, 11.jpg became 1blob:… and wasn't shown, nor did a book about web
// pages keep "style.css" in its text.

/** The address to use for one that a chapter or a style sheet has, if it is a file of the book's. */
export type Readdress = (address: string) => string | undefined

/** A path as others may write it: no ./, no detour (a/../), its %20 a space. */
function plain(path: string): string {
  let name = path
  try {
    name = decodeURIComponent(path)
  } catch {
    // (a % that is only a %)
  }
  const parts: string[] = []
  for (const part of name.split('/')) {
    if (part === '.') continue
    if (part === '..' && parts.length && parts.at(-1) !== '..' && parts.at(-1) !== '') parts.pop()
    else parts.push(part)
  }
  return parts.join('/')
}

/**
 * @param paths the book's files, from where the chapter or the style sheet is
 * @param addresses the address each is at now
 */
export function readdress(paths: string[], addresses: (string | undefined)[]): Readdress {
  const exact = new Map<string, string>()
  // (a book made on Windows can write Pic1.JPG for pic1.jpg, the same file there)
  const inAnyCase = new Map<string, string>()
  paths.forEach((path, i) => {
    const address = addresses[i]
    if (!path || !address) return
    const name = plain(path)
    if (!exact.has(name)) exact.set(name, address)
    if (!inAnyCase.has(name.toLowerCase())) inAnyCase.set(name.toLowerCase(), address)
  })
  return (address) => {
    const [, path, part] = /^([^?#]*)(?:\?[^#]*)?(#.*)?$/s.exec(address.trim()) ?? []
    if (!path) return undefined
    const name = plain(path)
    const found = exact.get(name) ?? inAnyCase.get(name.toLowerCase())
    // (it is put between quotation marks)
    return found && found + (part ?? '').replace(/["\\\s]/g, encodeURIComponent)
  }
}

/** The strings in a part of a style sheet, each an address. */
const readdressStrings = (part: string, to: Readdress): string =>
  part.replace(/"([^"]*)"|'([^']*)'/g, (whole, a?: string, b?: string) => {
    const found = to(a ?? b ?? '')
    return found ? `"${found}"` : whole
  })

/** Where a parenthesis opened before `from` is closed, or -1. */
function closing(css: string, from: number): number {
  const mark = /["'()]/g
  mark.lastIndex = from
  let open = 1
  for (let found = mark.exec(css); found; found = mark.exec(css)) {
    if (found[0] === '(') open++
    else if (found[0] === ')') {
      if (!--open) return found.index
    } else {
      const end = css.indexOf(found[0], mark.lastIndex)
      if (end < 0) return -1
      mark.lastIndex = end + 1
    }
  }
  return -1
}

/** The strings of each image-set(), which are addresses as those of url() are. */
function readdressSets(css: string, to: Readdress): string {
  const set = /image-set\(/gi
  let out = ''
  let at = 0
  for (let found = set.exec(css); found; found = set.exec(css)) {
    const from = set.lastIndex
    const end = closing(css, from)
    if (end < 0) break
    out += css.slice(at, from) + readdressStrings(css.slice(from, end), to)
    at = set.lastIndex = end
  }
  return out + css.slice(at)
}

/** A style sheet, or the styles of an element, with the addresses in it. */
export function readdressStyles(css: string, to: Readdress): string {
  const styles = css
    // (with no quotation marks a space or a parenthesis in the name is a fault, but one a book can
    // have; and the last ) may be left out at the end)
    .replace(/url\((?:\s*"([^"]*)"\s*|\s*'([^']*)'\s*|([^"'()]+(?:\([^"'()]*\)[^"'()]*)*))(?:\)|$)/gi, (whole, a?: string, b?: string, c?: string) => {
      const found = to(a ?? b ?? c ?? '')
      return found ? `url("${found}")` : whole
    })
    .replace(/@import\s*(?:\/\*[^*]*\*\/\s*)*(?:"[^"]*"|'[^']*')/gi, (whole) => readdressStrings(whole, to))
  return readdressSets(styles, to)
}

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'" }
/** What XMLSerializer writes for a character: by its name, or its number (the end of a line in a value). */
const ENTITY = /&(?:(amp|quot|lt|gt|apos)|#(\d{1,6})|#x([\da-f]{1,5}));/gi
const character = (name?: string, decimal?: string, hex?: string): string =>
  name ? ENTITIES[name.toLowerCase()] : String.fromCodePoint(decimal ? parseInt(decimal, 10) : parseInt(hex!, 16))
const unescape = (value: string): string => value.replace(ENTITY, (_, name?: string, decimal?: string, hex?: string) => character(name, decimal, hex))
const escape = (value: string): string => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * The text of a <style> as HTML has it. The chapter is written as XML and read as HTML, which
 * takes a style's text letter by letter: the > of `div > p` came as &gt; and its rule was no rule,
 * and nor was the first one after a <![CDATA[ (whose own text is written as it is).
 */
function styleText(css: string): string {
  let text = ''
  for (let at = 0; at < css.length; ) {
    const [open, close] = ['<![CDATA[', ']]>']
    const start = css.indexOf(open, at)
    text += unescape(css.slice(at, start < 0 ? undefined : start))
    if (start < 0) break
    const end = css.indexOf(close, start)
    text += css.slice(start + open.length, end < 0 ? undefined : end)
    at = end < 0 ? css.length : end + close.length
  }
  // (put round a style for browsers without styles: it says nothing)
  text = text.replace(/^\s*<!--/, '').replace(/-->\s*$/, '')
  // Never markup made of a book's text: it would end the style, and one in an SVG picture is read
  // as markup from its start. (No style needs a < before a letter.)
  return /<[a-z/!?]/i.test(text) ? css : text
}

/** Attributes that are words, though they may be the name of a file. */
const WORDS = /^(?:alt|title|id|class|name|content|lang|xml:lang|label|summary|aria-.*)$/i

function readdressAttribute(name: string, value: string, to: Readdress): string {
  if (WORDS.test(name)) return value
  if (/^(?:imagesrcset|srcset)$/i.test(name)) {
    // (each address up to a space; what follows it, to a comma, is the size it is for)
    return value.replace(/(^|,)(\s*)([^\s,][^\s]*?)(?=\s|,\s|,?$)/g, (whole, comma: string, space: string, address: string) => {
      const found = to(address)
      return found ? comma + space + found : whole
    })
  }
  return /(?:url|image-set)\(/i.test(value) ? readdressStyles(value, to) : (to(value) ?? value)
}

/** The addresses in the values of a tag. */
const readdressTag = (tag: string, to: Readdress): string =>
  tag.replace(/(\s)([^\s=/>]+)="([^"]*)"/g, (whole, space: string, name: string, value: string) => {
    const own = unescape(value)
    const now = readdressAttribute(name, own, to)
    return now === own ? whole : `${space}${name}="${escape(now)}"`
  })

/** What isn't markup though it can look like some, and how each ends. */
const PASSED_OVER: Record<string, string> = { '<!--': '-->', '<![CDATA[': ']]>', '<?': '?>' }

/**
 * A chapter's markup, as XMLSerializer writes it, for a page of HTML: with the addresses in its
 * tags and styles, and its styles as HTML has them. A comment and the text are left as they are.
 * (A value has no < or > in it. Gone through once from start to end, whatever the markup.)
 */
export function readdressMarkup(markup: string, to: Readdress): string {
  const next = /<!--|<!\[CDATA\[|<\?|<[a-z][^\s/<>]*(?:\s[^<>]*)?\/?>/gi
  // (looked for once: what isn't found after one place isn't after a later one)
  const nowhere = new Set<string>()
  const find = (end: string, from: number): number => {
    const found = nowhere.has(end) ? -1 : markup.indexOf(end, from)
    if (found < 0) nowhere.add(end)
    return found
  }
  let out = ''
  let at = 0
  for (let found = next.exec(markup); found; found = next.exec(markup)) {
    const [tag] = found
    const after = found.index + tag.length
    const passed = PASSED_OVER[tag.toUpperCase()]
    if (passed) {
      const end = find(passed, after)
      if (end >= 0) next.lastIndex = end + passed.length
      continue
    }
    out += markup.slice(at, found.index) + readdressTag(tag, to)
    at = after
    const [, name] = /^<(style)[\s>]/i.exec(tag) ?? []
    const end = name && !tag.endsWith('/>') ? find(`</${name}>`, after) : -1
    if (end < 0) continue
    out += readdressStyles(styleText(markup.slice(after, end)), to)
    at = next.lastIndex = end
  }
  return out + markup.slice(at)
}
