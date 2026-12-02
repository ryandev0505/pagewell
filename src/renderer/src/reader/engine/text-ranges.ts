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
