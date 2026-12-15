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
  const b = wordBounds((startContainer as Text).data, startOffset, (endContainer as Text).data, endOffset)
  if (b.start !== startOffset || b.end !== endOffset) selection.setBaseAndExtent(startContainer, b.start, endContainer, b.end)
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
function characterAt(doc: Document, x: number, y: number): { node: Text; index: number } | undefined {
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
