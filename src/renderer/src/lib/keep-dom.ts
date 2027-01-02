// A form has each field in it as a property of its own, by the field's name or id, and so has a
// page its pictures and its forms: in place of the DOM's, when they are called the same. With an
// <input name="parentNode"> in a book, the way up from the input led to the form and back to the
// input for ever, and the window with it. (Books have hardly a form, and none that is sent
// anywhere: what its fields are called is nothing to them.)

/** What can be had by its name from a form, or from a page. */
const NAMED = ['button', 'embed', 'fieldset', 'form', 'iframe', 'img', 'input', 'object', 'output', 'select', 'textarea'].flatMap((tag) => [`${tag}[name]`, `${tag}[id]`]).join(', ')

const hides = (name: string | null): boolean => !!name && (name in HTMLFormElement.prototype || name in HTMLDocument.prototype)

/**
 * A book's document in which the DOM is what it always is: names and ids that would hide some of
 * it are taken away. To be done as soon as it is parsed, before anything walks through it. (By the
 * DOM's own functions: those of the document, or of a form, may be hidden already.)
 */
export function keepDom<T extends Document>(doc: T): T {
  const { querySelectorAll } = Document.prototype
  const { getAttribute, removeAttribute, matches } = Element.prototype
  const found = querySelectorAll.call(doc, NAMED)
  const forms = found.length > 0 && querySelectorAll.call(doc, 'form').length > 0
  for (const el of found) {
    const [name, id] = [getAttribute.call(el, 'name'), getAttribute.call(el, 'id')]
    // (a page has a picture by its id as well, but only one with a name)
    if (hides(name) || hides(id)) removeAttribute.call(el, 'name')
    // (without a form an id hides nothing else, and a link may lead to it: #title)
    if (hides(id) && (forms || matches.call(el, 'object'))) removeAttribute.call(el, 'id')
  }
  return doc
}
