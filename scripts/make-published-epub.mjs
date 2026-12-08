// Writes e2e/fixtures/published.epub: the opening of Alice's Adventures in Wonderland (from
// the alice.epub fixture, public domain) marked up the way publishers' own EPUBs are, with
// the things Project Gutenberg's files don't have: a heading kept for screen readers and
// moved off the page, notes at the end of the book that the text links to, a footnote in
// the chapter itself, and a note marked only by a bracketed number, as Project Gutenberg's
// own are. The notes are written for this fixture.
// Run with: node scripts/make-published-epub.mjs
import { readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import JSZip from 'jszip'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = await JSZip.loadAsync(readFileSync(join(root, 'e2e', 'fixtures', 'alice.epub')))

const chapter = await src.file('OEBPS/4040227324556390537_11-h-1.htm.xhtml').async('string')
const paragraphs = [...chapter.matchAll(/<p>[\s\S]*?<\/p>/g)].slice(0, 12).map((m) => m[0])
if (paragraphs.length < 12) throw new Error('too few paragraphs in chapter I')
const licence = await src.file('OEBPS/4040227324556390537_11-h-13.htm.xhtml').async('string')
const licenceBody = /<body[^>]*>([\s\S]*)<\/body>/.exec(licence)[1]
const TITLE = 'Alice as Published'

const page = (title, content, bodyType = 'bodymatter') => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">
<head><meta charset="utf-8"/><title>${title}</title><link href="book.css" rel="stylesheet" type="text/css"/></head>
<body epub:type="${bodyType}">
${content}
</body>
</html>
`

// as Standard Ebooks hides the heading of its imprint from the page, keeping it for screen readers,
// and raises a note's number without making room for it (it pushed its line down)
const css = `section.imprint h2 { left: -999em; position: absolute; }
section.imprint p { margin: 1em auto 0; text-indent: 0; width: 75%; }
a.noteref { font-size: smaller; vertical-align: super; }
aside.footnote { font-size: smaller; margin: 1em 0; }
`

const imprint = `<section class="imprint" id="imprint" epub:type="imprint">
<header><h2 epub:type="title">Imprint</h2></header>
<p>This book was made for Pagewell's tests from Project Gutenberg's edition of the text, which is in the public domain.</p>
<p>Its notes were written for the tests. The licence is at <a href="licence.xhtml" id="to-licence">the end of the book</a>.</p>
</section>`

/** A paragraph with a link to a note put in after its nth sentence end (or at its end). */
function withNote(paragraph, link) {
  const at = paragraph.indexOf(',')
  return at > 0 ? `${paragraph.slice(0, at)}${link}${paragraph.slice(at)}` : paragraph.replace('</p>', `${link}</p>`)
}

const noteref = (n) => `<a href="endnotes.xhtml#note-${n}" id="noteref-${n}" class="noteref" epub:type="noteref">${n}</a>`
const body = `<section id="chapter-1" epub:type="chapter">
<h2 id="chap01">CHAPTER I. Down the Rabbit-Hole</h2>
${withNote(paragraphs[0], noteref(1))}
${withNote(paragraphs[1], '<a href="#fn-1" id="fnref-1" class="noteref" epub:type="noteref">*</a>')}
<aside id="fn-1" class="footnote" epub:type="footnote"><p>* A footnote set in the chapter itself: the White Rabbit is late for the Duchess.</p></aside>
${withNote(paragraphs[2], '<a href="#pg-note-3" id="pg-noteref-3">[3]</a>')}
${paragraphs.slice(3, 6).join('\n')}
${withNote(paragraphs[6], noteref(2))}
${paragraphs.slice(7).join('\n')}
<p class="foot"><a id="pg-note-3"></a><a href="#pg-noteref-3" id="pg-backref-3">[3]</a> A note without EPUB's markup, as Project Gutenberg sets them: a bracketed number that links to the note, whose own number links back.</p>
</section>`

const endnotes = `<section id="endnotes" epub:type="endnotes">
<h2 epub:type="title">Endnotes</h2>
<ol>
<li id="note-1" epub:type="endnote"><p>Alice's sister is thought to be Lorina Liddell, the eldest of the three sisters the story was first told to. <a href="chapter-1.xhtml#noteref-1" epub:type="backlink">↩</a></p></li>
<li id="note-2" epub:type="endnote"><p>Orange marmalade was a staple of Victorian breakfast tables; the jar is empty. <a href="chapter-1.xhtml#noteref-2" epub:type="backlink">↩</a></p></li>
</ol>
</section>`

const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="en">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">urn:pagewell:test:alice-published</dc:identifier>
<dc:title>${TITLE}</dc:title>
<dc:creator>Lewis Carroll</dc:creator>
<dc:language>en</dc:language>
<meta property="dcterms:modified">2026-12-06T00:00:00Z</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="css" href="book.css" media-type="text/css"/>
<item id="imprint" href="imprint.xhtml" media-type="application/xhtml+xml"/>
<item id="chapter-1" href="chapter-1.xhtml" media-type="application/xhtml+xml"/>
<item id="endnotes" href="endnotes.xhtml" media-type="application/xhtml+xml"/>
<item id="licence" href="licence.xhtml" media-type="application/xhtml+xml"/>
</manifest>
<spine>
<itemref idref="imprint"/>
<itemref idref="chapter-1"/>
<itemref idref="endnotes"/>
<itemref idref="licence"/>
</spine>
</package>
`

const nav = `<nav epub:type="toc"><ol>
<li><a href="imprint.xhtml">Imprint</a></li>
<li><a href="chapter-1.xhtml">CHAPTER I. Down the Rabbit-Hole</a></li>
<li><a href="endnotes.xhtml">Endnotes</a></li>
<li><a href="licence.xhtml">The Full Project Gutenberg License</a></li>
</ol></nav>`

const out = new JSZip()
// the mimetype entry comes first and uncompressed
out.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
out.file(
  'META-INF/container.xml',
  `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`
)
out.file('OEBPS/content.opf', opf)
out.file('OEBPS/book.css', css)
out.file('OEBPS/nav.xhtml', page('Contents', nav, 'frontmatter'))
out.file('OEBPS/imprint.xhtml', page('Imprint', imprint, 'frontmatter'))
out.file('OEBPS/chapter-1.xhtml', page(TITLE, body))
out.file('OEBPS/endnotes.xhtml', page('Endnotes', endnotes, 'backmatter'))
out.file('OEBPS/licence.xhtml', page('The Full Project Gutenberg License', licenceBody, 'backmatter'))
const buffer = await out.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } })
writeFileSync(join(root, 'e2e', 'fixtures', 'published.epub'), buffer)
console.log(`wrote published.epub (${Math.round(buffer.length / 1024)} KB)`)
