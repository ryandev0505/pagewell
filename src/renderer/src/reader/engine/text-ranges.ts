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
