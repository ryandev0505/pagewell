// A form in a book whose fields are called as the DOM's own properties are: read through such a
// form, its chapter was gone through in a ring, and the window never answered again.
import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { launchApp, Launched, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

const NAMES =
  'parentNode nextSibling previousSibling firstChild lastChild childNodes children parentElement nodeType nodeName localName tagName ownerDocument attributes ' +
  'getAttribute hasAttribute removeAttribute setAttribute querySelectorAll closest textContent firstElementChild nextElementSibling classList getBoundingClientRect style id'
const form = (inside: string): string => `<form id="asked" action="x"><p>Your name ${inside}</p><p>The words in the form.</p></form>`

/** Ways a book can have them: a chapter each. */
const CHAPTERS: [what: string, markup: string][] = [
  ['the way up', form('<input name="parentNode"/>')],
  ['the way on', form('<input name="nextSibling"/>')],
  ['all of them', form(NAMES.split(' ').map((name) => `<input name="${name}"/>`).join(''))],
  ['by an id', form('<input id="parentNode"/><fieldset id="childNodes"><p>x</p></fieldset>')],
  ['round the form', '<fieldset form="asked" name="firstChild"><form id="asked" action="x"><p>The words in the form.</p></form></fieldset>'],
  ['text that the page has as markup', `<p>a <![CDATA[> ${form('<input name="parentNode"/>')}]]></p><p>The words in the form.</p>`],
  ['the page’s own', '<p><img name="body" alt="x" src="x.png"/><img name="createRange" alt="x" src="x.png"/><img name="documentElement" alt="x" src="x.png"/>The words in the form.</p>']
]

/** What is called by a name that hides one of the DOM's: with the words in it, where a link leads, and the way to the words as 1.11.0 wrote it in their place, the ids on it included. */
const CALLED: [what: string, markup: (words: string) => string, name: string, way: string][] = [
  ['a form', (words) => `<form id="title" action="x">${words}</form>`, 'title', '126[title]/4'],
  ['a fieldset', (words) => `<form action="x"><fieldset id="title">${words}</fieldset></form>`, 'title', '126/2[title]/4'],
  ['an object', (words) => `<div><object id="title" data="x.bin">${words}</object></div>`, 'title', '126/2[title]/4'],
  ['a fieldset without a form', (words) => `<fieldset id="title">${words}</fieldset>`, 'title', '126[title]/4'],
  ['a picture beside a form', (words) => `<div><img id="title" src="x.png" alt="x"/>${words}</div><form action="x"><p>x</p></form>`, 'title', '126/6'],
  ['a picture by its name', (words) => `<div><img id="title" name="images" src="x.png" alt="x"/>${words}</div>`, 'images', '126/6'],
  ['that picture by its id', (words) => `<div><img id="title" name="images" src="x.png" alt="x"/>${words}</div>`, 'title', '126/6']
]
const PLACES = CALLED.map(([what, markup, name]): [string, string] => [
  what,
  `<p><a href="#${name}">there</a></p>${'<p>Some of the pages before it.</p>'.repeat(60)}${markup('<p>Here it is.</p><p>The words to find.</p>')}`
])
/** Where the words to find are in a chapter. */
const placeOf = (i: number): string => `epubcfi(/6/${2 * i + 2}!/4/${CALLED[i][3]},/1:0,/1:18)`

/** A short book of such chapters. */
async function book(title: string, chapters: [what: string, markup: string][]): Promise<string> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  const ids = chapters.map((_, i) => `c${i + 1}`)
  zip.file(
    'c.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">${title}</dc:identifier><dc:title>${title}</dc:title><dc:language>en</dc:language></metadata><manifest>${ids.map((id) => `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`).join('')}<item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine>${ids.map((id) => `<itemref idref="${id}"/>`).join('')}</spine></package>`
  )
  zip.file('nav.xhtml', `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>${ids.map((id, i) => `<li><a href="${id}.xhtml">${chapters[i][0]}</a></li>`).join('')}</ol></nav></body></html>`)
  for (const [i, [what, markup]] of chapters.entries())
    zip.file(`${ids[i]}.xhtml`, `<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title></head><body><h1>${what}</h1>${markup}<p>After it.</p></body></html>`)
  const path = join(mkdtempSync(join(tmpdir(), 'pagewell-forms-')), `${title}.epub`)
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
  return path
}

let ctx: Launched
test.beforeAll(async () => {
  ctx = await launchApp()
  await ctx.library.evaluate((p) => window.folio.importFiles(p), [await book('Forms', CHAPTERS), await book('Places', PLACES)])
  await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(2)
})
test.afterAll(async () => {
  await ctx.app.close()
})

async function open(title: string): Promise<Page> {
  const page = await openReader(ctx.app, ctx.library, title)
  await page.waitForFunction(() => {
    const { useReader } = (window as any).__folioReader ?? {}
    return useReader?.getState().status === 'ready' && !!useReader.getState().relocation
  })
  return page
}

test('a form whose fields hide the DOM’s own properties is read like any other', async () => {
  const page = await open('Forms')
  const engine = <T>(run: (engine: any, arg: number) => Promise<T>, arg = 0): Promise<T> =>
    page.evaluate(`(${run})(window.__folioReader.getEngine(), ${arg})`) as Promise<T>
  for (const [i, [what]] of CHAPTERS.entries()) {
    await engine((e, n) => e.goTo(`c${n}.xhtml`), i + 1)
    await expect.poll(() => page.evaluate(() => (window as any).__folioReader.useReader.getState().relocation?.chapterLabel)).toBe(what)
    // the chapter is there, and its words have a place that leads back to them
    const said = await engine(async (e, n) => {
      const contents = e.rendition.getContents().find((c: any) => c.sectionIndex === n - 1)
      const doc = contents.document as Document
      const body = doc.body.localName
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
      let words = walker.nextNode() as Text
      while (!words.data.includes('The words in the form.')) words = walker.nextNode() as Text
      const range = doc.createRange()
      range.setStart(words, words.data.indexOf('The words'))
      range.setEnd(words, words.data.indexOf('The words') + 9)
      return { body, back: String(contents.range(contents.cfiFromRange(range))) }
    }, i + 1)
    expect(said, what).toEqual({ body: 'body', back: 'The words' })
  }
  // (what it looks through is the markup itself, away from the page)
  const found = await engine(async (e) => {
    let places: string[] = []
    await e.search('words in the form', (all: any[]) => (places = all.map((r) => r.chapter)), new AbortController().signal)
    return places
  })
  expect(new Set(found)).toEqual(new Set(CHAPTERS.map(([what]) => what)))
  await page.close()
})

test('a place and a highlight of 1.11.0 are found by the ids that were on the way to them, and links lead there', async () => {
  const marks = CALLED.map((_, i) => ({ id: `m${i}`, color: 'yellow', cfi: placeOf(i), text: 'The words to find.', createdAt: 1, updatedAt: 1 }))
  await ctx.library.evaluate(
    async ([annotations, location]) => {
      const { id } = (await window.folio.getLibrary()).books.find((b) => b.title === 'Places')!
      await window.folio.saveBookData(id, { annotations, location } as any)
    },
    [marks, placeOf(0)] as const
  )
  // the book opens where it was left
  const page = await open('Places')
  const seen = (words = 'The words to find.'): Promise<boolean> => page.evaluate((w) => (window as any).__folioReader.getEngine().visibleText().includes(w), words)
  const marked = (): Promise<number> => page.locator('.reader-viewport svg g[ref="folio-hl"] rect').count()
  await expect.poll(seen).toBe(true)
  for (const [i, [what]] of CALLED.entries()) {
    await page.evaluate((chapter) => (window as any).__folioReader.getEngine().goTo(chapter), `c${i + 1}.xhtml`)
    await expect.poll(() => page.evaluate(() => (window as any).__folioReader.useReader.getState().relocation?.chapterLabel), what).toBe(what)
    await expect.poll(() => seen('Here it is.'), what).toBe(false)
    await expect.poll(marked, what).toBe(1)
    // by the link (to where it starts: the rest can be on the next page)
    await page.evaluate((chapter) => {
      const contents = (window as any).__folioReader.getEngine().rendition.getContents().find((c: any) => c.sectionIndex === chapter)
      contents.document.querySelector('a[href^="#"]').click()
    }, i)
    await expect.poll(() => seen('Here it is.'), `${what}: the link`).toBe(true)
    // and by the place
    await page.evaluate((chapter) => (window as any).__folioReader.getEngine().goTo(chapter), `c${((i + 1) % CALLED.length) + 1}.xhtml`)
    await expect.poll(seen, what).toBe(false)
    await page.evaluate((place) => (window as any).__folioReader.getEngine().goTo(place), placeOf(i))
    await expect.poll(seen, `${what}: the place`).toBe(true)
  }
  // (none is lost, once all of the book has been looked through for them)
  const lost = (): Promise<unknown> => page.evaluate(() => (window as any).__folioReader.useReader.getState().data.annotations.map((a: any) => a.lostIn ?? null))
  await page.waitForTimeout(1500)
  expect(await lost()).toEqual(CALLED.map(() => null))
  await page.close()
})
