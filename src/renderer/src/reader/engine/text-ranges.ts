import { bookApostrophes, copyBookText, showsApostrophes, takenText } from '../apostrophes'
import { stripSoftHyphens } from './hyphenation'
import { lineFlow, type LineFlow } from './notes'

// CJK ideographs, kana, hangul, full-width forms and CJK punctuation are
// treated as one token per character (they are not separated by spaces).
const CJK =
  '\\u2E80-\\u2FDF\\u3000-\\u303F\\u3040-\\u30FF\\u3100-\\u312F\\u3190-\\u31FF\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uAC00-\\uD7AF\\uF900-\\uFAFF\\uFE30-\\uFE4F\\uFF00-\\uFFEF'
const TOKEN = new RegExp(`[${CJK}]|[^\\s${CJK}]+`, 'g')

/**
 * Word offsets inside a text node: [start, end) pairs measured on the
 * untrimmed text, one per Latin word or per CJK character.
 */
export function tokenOffsets(text: string): [number, number][] {
  const out: [number, number][] = []
  TOKEN.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = TOKEN.exec(text))) out.push([m.index, m.index + m[0].length])
  return out
}

const HAN_OR_KANA = /[぀-ヿ㐀-鿿豈-﫿]/

/**
 * A selection of Latin text widened to whole words: a start inside a word moves to the
 * word's start, an end inside a word to its end ("…tired of sit|ting" → "sitting"). Chinese
 * and Japanese text, a character to a word, is left as it is.
 */
export function wordBounds(startText: string, start: number, endText: string, end: number): { start: number; end: number } {
  const segmenter = new Intl.Segmenter('en', { granularity: 'word' })
  const inside = (text: string, at: number): { index: number; end: number } | undefined => {
    for (const s of segmenter.segment(text)) {
      const segEnd = s.index + s.segment.length
      if (s.index < at && at < segEnd) return s.isWordLike && !HAN_OR_KANA.test(s.segment) ? { index: s.index, end: segEnd } : undefined
      if (s.index >= at) break
    }
    return undefined
  }
  return { start: inside(startText, start)?.index ?? start, end: inside(endText, end)?.end ?? end }
}

/**
 * Widens a page's selection of Latin text to whole words (see wordBounds), when the mouse
 * lets go: epub.js takes the selection's CFI a moment later, so a highlight keeps whole words.
 */
export function snapSelectionToWords(doc: Document): void {
  const selection = doc.getSelection()
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return
  const range = selection.getRangeAt(0)
  const { startContainer, endContainer, startOffset, endOffset } = range
  // text nodes only (3): a selection that starts or ends between elements is left alone
  if (startContainer.nodeType !== 3 || endContainer.nodeType !== 3) return
  // (the ʼ an apostrophe is shown as is a letter; the book's ’ at a word's end is not)
  const text = (node: Node): string => takenText(doc, (node as Text).data)
  const b = wordBounds(text(startContainer), startOffset, text(endContainer), endOffset)
  if (b.start !== startOffset || b.end !== endOffset) selection.setBaseAndExtent(startContainer, b.start, endContainer, b.end)
}

/**
 * A word chosen by a double click, without the apostrophe at its start or its end: the ʼ it is
 * shown as is a letter to the browser, the book's ’ is not (boys’, ’90s).
 */
export function dropOuterApostrophes(doc: Document): void {
  const selection = doc.getSelection()
  if (!showsApostrophes(doc) || !selection?.rangeCount || selection.isCollapsed) return
  const { startContainer, endContainer, startOffset, endOffset } = selection.getRangeAt(0)
  const first = startContainer.nodeType === 3 && (startContainer as Text).data[startOffset] === 'ʼ' ? 1 : 0
  // (on Windows the space after a word is chosen with it)
  const last = endContainer.nodeType === 3 ? (/ʼ\s*$/.exec((endContainer as Text).data.slice(0, endOffset))?.[0].length ?? 0) : 0
  if (first || last) selection.setBaseAndExtent(startContainer, startOffset + first, endContainer, endOffset - last)
}

/** How far around a character its word is looked for: further than any word is long. */
const WORD_CONTEXT = 64

/**
 * The Chinese or Japanese word that a character of a text is in. Undefined for anything else
 * (Latin words, punctuation), where the browser's own choice will do.
 */
export function cjkWordAround(text: string, at: number): { start: number; end: number } | undefined {
  if (at < 0 || at >= text.length || !HAN_OR_KANA.test(text[at])) return undefined
  const from = Math.max(0, at - WORD_CONTEXT)
  const segment = new Intl.Segmenter('zh', { granularity: 'word' }).segment(text.slice(from, at + WORD_CONTEXT)).containing(at - from)
  if (!segment) return undefined
  let start = from + segment.index
  let end = start + segment.segment.length
  // a word's own characters only: a segment can keep a space or an added joiner beside them
  while (start < at && !HAN_OR_KANA.test(text[start])) start++
  while (end > at + 1 && !HAN_OR_KANA.test(text[end - 1])) end--
  return { start, end }
}

/** The character of a text drawn under a point, in the document's own coordinates. */
export function characterAt(doc: Document, x: number, y: number): { node: Text; index: number } | undefined {
  const caret = doc.caretPositionFromPoint(x, y)
  if (caret?.offsetNode.nodeType !== 3) return undefined
  const node = caret.offsetNode as Text
  // the caret is at the nearest edge, so the character is on either side of it, past any
  // characters with no width of their own
  for (let index = caret.offset + 1; index >= caret.offset - 3; index--) {
    if (index < 0 || index >= node.data.length) continue
    const range = doc.createRange()
    range.setStart(node, index)
    range.setEnd(node, index + 1)
    for (const r of range.getClientRects()) {
      if (r.width > 0 && r.height > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { node, index }
    }
  }
  return undefined
}

/**
 * Selects the Chinese word under a double-click. The browser selects the word after the edge
 * between characters nearest to the click: on the second half of a word's last character, the
 * next word.
 */
export function selectCjkWordAt(doc: Document, x: number, y: number): void {
  const under = characterAt(doc, x, y)
  const word = under && cjkWordAround(under.node.data, under.index)
  if (word) doc.getSelection()?.setBaseAndExtent(under.node, word.start, under.node, word.end)
}

/** The hyphens of a word: the one of the keyboard, and the two that typesetters have. */
const HYPHEN = '[-\u2010\u2011]'
/** The letters of words that hyphens join, with their apostrophes and soft hyphens. */
const LETTERS = "[\\p{Script=Latin}\\p{Script=Greek}\\p{Script=Cyrillic}\\p{M}\\u00ad'’ʼ]+"
const JOINED = new RegExp(`^${LETTERS}$`, 'u')
const ONE_HYPHEN = new RegExp(`^${HYPHEN}$`)
const LETTERS_BEFORE = new RegExp(`${LETTERS}$`, 'u')
const LETTERS_AFTER = new RegExp(`^${LETTERS}`, 'u')
const BEFORE = new RegExp(`(?:${LETTERS}${HYPHEN})+$`, 'u')
const AFTER = new RegExp(`^(?:${HYPHEN}${LETTERS})+`, 'u')

/**
 * A word with the ones its hyphens join it to: good-natured, of which the browser takes the half
 * that is clicked, or the hyphen alone (on it, and on the second half of the letter before it).
 */
export function hyphenatedWord(text: string, start: number, end: number): { start: number; end: number } {
  if (ONE_HYPHEN.test(text.slice(start, end))) {
    const before = LETTERS_BEFORE.exec(text.slice(0, start))?.[0].length
    return before && LETTERS_AFTER.test(text.slice(end)) ? hyphenatedWord(text, start - before, start) : { start, end }
  }
  if (!JOINED.test(text.slice(start, end))) return { start, end }
  return { start: start - (BEFORE.exec(text.slice(0, start))?.[0].length ?? 0), end: end + (AFTER.exec(text.slice(end))?.[0].length ?? 0) }
}

/** Selects all of a hyphenated word whose half a double-click has selected. */
export function selectHyphenatedWord(doc: Document): void {
  const selection = doc.getSelection()
  if (!selection?.rangeCount) return
  const { startContainer: node, endContainer, startOffset, endOffset } = selection.getRangeAt(0)
  if (node !== endContainer || node.nodeType !== 3) return
  // (some browsers take the space after the word as well)
  const { data } = node as Text
  const word = hyphenatedWord(data, startOffset, startOffset + data.slice(startOffset, endOffset).trimEnd().length)
  if (word.start < startOffset || word.end > endOffset) selection.setBaseAndExtent(node, word.start, node, word.end)
}

/**
 * Has a selection made with the mouse in `target` keep whole words ("sit|ting" → "sitting"), and a
 * double-click take all of a Chinese word, or of a hyphenated one.
 */
export function selectWholeWords(target: HTMLElement | Document): void {
  const doc = target.ownerDocument ?? (target as Document)
  let pressed: MouseEvent | undefined
  target.addEventListener('mousedown', (e) => (pressed = (e as MouseEvent).detail === 2 ? (e as MouseEvent) : undefined))
  target.addEventListener('mouseup', (event) => {
    const e = event as MouseEvent
    // (held and dragged, a double-click goes on selecting words: the browser's to do)
    if (pressed && e.detail === 2 && Math.hypot(e.clientX - pressed.clientX, e.clientY - pressed.clientY) < 4) {
      selectCjkWordAt(doc, pressed.clientX, pressed.clientY)
      selectHyphenatedWord(doc)
      dropOuterApostrophes(doc)
    }
    snapSelectionToWords(doc)
  })
}

/** The elements whose text is read as one paragraph. */
const PARAGRAPH = 'p, li, dd, dt, td, th, blockquote, figcaption, pre, h1, h2, h3, h4, h5, h6, div, section, body'
/** How much of the paragraph on each side of a selection is enough to tell its line by. */
const AROUND = 40

type Rect = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>

/**
 * The parts of a range, a rectangle to each page (column) it is on, from its letters' own
 * rectangles in order: words that begin at the foot of one page and end at the head of the
 * next have one rectangle over both, as high as the page. A new page begins where the lines
 * go back the way they came, by more than a reading (ruby) set beside its line: up, or in
 * vertical lines, whose pages follow one under the other, to the side they started from.
 */
export function pageParts(rects: readonly Rect[], flow: LineFlow): Rect[] {
  const parts: Rect[] = []
  let last: Rect | null = null
  for (const r of rects) {
    if (r.right <= r.left || r.bottom <= r.top) continue
    const half = last ? (flow === 'horizontal' ? last.bottom - last.top : last.right - last.left) / 2 : 0
    const back =
      !!last &&
      (flow === 'horizontal' ? r.bottom <= last.top - half : flow === 'vertical-rl' ? r.left >= last.right + half : r.right <= last.left - half)
    if (!last || back) parts.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })
    else {
      const part = parts[parts.length - 1]
      parts[parts.length - 1] = {
        left: Math.min(part.left, r.left),
        top: Math.min(part.top, r.top),
        right: Math.max(part.right, r.right),
        bottom: Math.max(part.bottom, r.bottom)
      }
    }
    last = r
  }
  return parts
}

/**
 * The words of a selection. Where there is ruby, the browser's text of it won't do: it has each
 * gloss among the words (花ㄏㄨㄚ瓣 for 花瓣, which no dictionary has), and of a selection that
 * starts just after a ruby all that stands before it on its line too.
 */
export function selectedText(selection: Selection): string {
  const range = selection.getRangeAt(0)
  return (nearRuby(range) && wordsOf(range, true)) || selection.toString()
}

/**
 * Copying from the keyboard, as the selection's menu copies: words with ruby without their glosses,
 * and apostrophes shown in a letter of their own (`apostrophes`) as the book has them.
 */
export function copyWords(e: ClipboardEvent, doc: Document, apostrophes = showsApostrophes(doc)): void {
  const selection = doc.getSelection()
  if (!e.clipboardData || !selection?.rangeCount) return
  const range = selection.getRangeAt(0)
  const words = nearRuby(range) && wordsOf(range, true)
  if (!words) {
    if (apostrophes) copyBookText(e, doc)
    return
  }
  const copy = document.createElement('div')
  copy.append(document.importNode(range.cloneContents(), true))
  for (const gloss of copy.querySelectorAll('rt, rp')) gloss.remove()
  const taken = (text: string): string => (apostrophes ? bookApostrophes(text) : text)
  e.clipboardData.setData('text/plain', taken(stripSoftHyphens(words)))
  e.clipboardData.setData('text/html', taken(copy.innerHTML))
  e.preventDefault()
}

/** Whether there is ruby in a range, or before it in the paragraph it starts in. */
function nearRuby(range: Range): boolean {
  const { startContainer: node, commonAncestorContainer: root } = range
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement
  if ((el?.closest(PARAGRAPH) ?? el)?.querySelector('ruby')) return true
  return root.nodeType === 1 && [...(root as Element).querySelectorAll('ruby')].some((ruby) => range.intersectsNode(ruby))
}

/**
 * The text a range shows, without the glosses of its ruby (and what a browser without ruby puts
 * round them). `lines`: as the browser gives a selection, with an end of line after each line of a
 * poem and each paragraph, and a tab between the cells of a row; or else all in one.
 */
function wordsOf(range: Range, lines: boolean): string {
  const root = range.commonAncestorContainer
  const doc = root.ownerDocument ?? (root as Document)
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
  let words = ''
  let block: Element | null | undefined
  /** (the white space at the end of a line isn't shown) */
  const endLine = (end: string): void => {
    while (words.endsWith(' ')) words = words.slice(0, -1)
    words += end
  }
  for (let node: Node | null = root.nodeType === 3 ? root : walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue
    if (node.nodeType === 1) {
      // (the end of a line of prose, wrapped at a set width in the file, is hidden)
      if (lines && (node as Element).localName === 'br' && (node as Element).checkVisibility()) endLine('\n')
      continue
    }
    const el = node.parentElement
    if (!el || el.closest('rt, rp') || !el.checkVisibility({ visibilityProperty: true })) continue
    const style = doc.defaultView!.getComputedStyle(el)
    if (style.userSelect === 'none') continue
    const { data } = node as Text
    let text = data.slice(node === range.startContainer ? range.startOffset : 0, node === range.endContainer ? range.endOffset : data.length)
    const own = el.closest(PARAGRAPH)
    // (the white space of the markup between two paragraphs)
    if (own !== block && !text.trim()) continue
    if (words && own !== block && lines) endLine(own?.matches('td, th') && own.parentElement === block?.parentElement ? '\t' : '\n')
    block = own
    // (a program's lines are kept as they are)
    if (!lines || !/^(pre|break)/.test(style.whiteSpaceCollapse)) {
      // (as a page has it: the wide space of Chinese and Japanese is a character of its own)
      text = text.replace(/[ \t\r\n]+/g, ' ')
      if (/[ \t\n]/.test(words.slice(-1))) text = text.replace(/^ /, '')
    }
    words += text
  }
  return words.trim()
}

/**
 * The text of its paragraph on each side of a range, and where it is, in its frame's
 * coordinates: the words, on the page they begin on (the first one `inView`), and how far
 * their lines reach with their half of the spacing to the next ones, so that a slip beside
 * them cuts through none.
 */
export function aroundRange(
  range: Range,
  inView: (part: Rect) => boolean
): { before: string; after: string; rect: DOMRect; line: DOMRect; flow: LineFlow } {
  const doc = range.startContainer.ownerDocument ?? (range.startContainer as Document)
  const paragraph = (node: Node): Element => {
    const el = node.nodeType === 1 ? (node as Element) : node.parentElement
    return el?.closest(PARAGRAPH) ?? doc.body
  }
  const text = (from: [Node, number], to: [Node, number]): string => {
    const r = doc.createRange()
    r.setStart(...from)
    r.setEnd(...to)
    return nearRuby(r) ? wordsOf(r, false) : r.toString()
  }
  const first = paragraph(range.startContainer)
  const last = paragraph(range.endContainer)
  const style = doc.defaultView!.getComputedStyle(first)
  const flow = lineFlow(style.writingMode)
  const rects = [...range.getClientRects()]
  const parts = pageParts(rects, flow)
  const part = parts.find(inView) ?? parts[0] ?? range.getBoundingClientRect()
  const r = new DOMRect(part.left, part.top, part.right - part.left, part.bottom - part.top)
  // (one line's letters are as high as the rectangle of a range within it)
  const one = rects.find((rect) => rect.width && rect.height) ?? r
  const letters = flow === 'horizontal' ? one.height : one.width
  const spacing = Math.max(0, ((parseFloat(style.lineHeight) || letters) - letters) / 2)
  const line = flow === 'horizontal' ? new DOMRect(r.x, r.y - spacing, r.width, r.height + 2 * spacing) : new DOMRect(r.x - spacing, r.y, r.width + 2 * spacing, r.height)
  return {
    before: text([first, 0], [range.startContainer, range.startOffset]).slice(-AROUND),
    after: text([range.endContainer, range.endOffset], [last, last.childNodes.length]).slice(0, AROUND),
    rect: r,
    line,
    flow
  }
}
