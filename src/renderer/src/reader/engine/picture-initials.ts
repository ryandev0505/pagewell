// The first letter of a chapter, drawn as a picture as illustrated books have it: its alt text says
// which it is (<img alt="N"/>OT all that Mrs. Bennet). It is the text's, and goes with its word.

/** A letter, perhaps after an opening quotation mark. (Of a script with capitals: 注 is the picture of a note's mark.) */
const INITIAL = /^[“‘"'«„]?[\p{Lu}\p{Ll}]$/u
const WORD_GOES_ON = /^[\p{Lu}\p{Ll}’']/u
/** Letters that are the whole of a word: “I hope, A few days */
const WHOLE_WORD = /[AIO]$/
/** What comes before the first word of a paragraph, if anything does. */
const NO_WORD_YET = /^[\s“‘"'«„]*$/

/**
 * The letter a picture is, by its alt text and the text of its paragraph on both sides of it: one
 * the rest of a word follows at once, or, where the paragraph begins, a word of one letter. ''
 * for any other picture.
 */
export function initialBefore(alt: string, next: string, before = ''): string {
  const letter = alt.trim()
  if (!INITIAL.test(letter)) return ''
  return WORD_GOES_ON.test(next) || (WHOLE_WORD.test(letter) && NO_WORD_YET.test(before) && /^\s+\p{L}/u.test(next)) ? letter : ''
}

/**
 * The letter a picture on a page is (initialBefore), or ''. `beside`: whether a text is of the
 * picture's paragraph; `before`: the text of the paragraph before it.
 */
export function pictureInitial(picture: Element, beside: (text: Text) => boolean, before: () => string): string {
  const alt = picture.getAttribute('alt') ?? ''
  const doc = picture.ownerDocument
  if (!INITIAL.test(alt.trim())) return ''
  const walker = doc.createTreeWalker(doc.body ?? doc.documentElement, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  walker.currentNode = picture
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    // (a line under it, or another picture beside it: a picture of its own)
    if (node.nodeType === Node.ELEMENT_NODE && /^(br|hr|img|svg)$/.test((node as Element).localName)) return ''
    if (node.nodeType === Node.TEXT_NODE && (node as Text).data) return beside(node as Text) ? initialBefore(alt, (node as Text).data, before()) : ''
  }
  return ''
}
