// A form has each field in it as a property of its own, by the field's name or id, and so has a
// page its pictures and its forms: in place of the DOM's, when they are called the same. With an
// <input name="parentNode"> in a book, the way up from the input led to the form and back to the
// input for ever, and the window with it. (Books have hardly a form, and none that is sent
// anywhere: what its fields are called is nothing to them.)

/** What can be had from a form, or from a page, by its name or its id, and what only by its name. */
const NAMED = ['button', 'fieldset', 'img', 'input', 'object', 'output', 'select', 'textarea'].flatMap((tag) => [`${tag}[name]`, `${tag}[id]`]).join(', ') + ', embed[name], form[name], iframe[name]'

/** What an element was called by the name and the id that were taken from it. */
const TAKEN_ATTR = 'data-folio-taken'

/** (The unit tests have a DOM without forms, in which nothing is hidden.) */
const hides = (name: string | null | undefined): name is string =>
  !!name && typeof HTMLFormElement !== 'undefined' && (name in HTMLFormElement.prototype || name in HTMLDocument.prototype)

/**
 * A book's document in which the DOM is what it always is: names and ids that would hide some of
 * it are taken away. To be done as soon as it is parsed, before anything walks through it. (By the
 * DOM's own functions: those of the document, or of a form, may be hidden already.)
 */
export function keepDom<T extends Document>(doc: T): T {
  const { querySelectorAll } = Document.prototype
  const { getAttribute, matches, removeAttribute, setAttribute } = Element.prototype
  const found = querySelectorAll.call(doc, NAMED)
  const forms = found.length > 0 && querySelectorAll.call(doc, 'form').length > 0
  for (const el of found) {
    for (const attr of ['name', 'id']) {
      const name = getAttribute.call(el, attr)
      // (in a page without a form an id hides nothing but an object's, or that of a picture that has a name as well)
      if (!hides(name) || (attr === 'id' && !forms && !matches.call(el, 'object, [name]'))) continue
      // (its page is made of it, and looked through again)
      setAttribute.call(el, TAKEN_ATTR, `${getAttribute.call(el, TAKEN_ATTR) ?? ''} ${name}`.trim())
      removeAttribute.call(el, attr)
    }
  }
  return doc
}

/**
 * The element a name or an id was taken from. A link still leads to it, and a place has the ids on
 * the way to it: one kept by 1.11.0 (/4/86[title]/82) was lost without them, and its highlight.
 */
export const takenFrom = (doc: Document, name: string | undefined): Element | null => (hides(name) ? doc.querySelector(`[${TAKEN_ATTR}~="${name}"]`) : null)
