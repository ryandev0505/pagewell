// Writes e2e/fixtures/vertical.epub: the opening of 《西遊記》 (from the xiyouji.epub
// fixture, public domain) as a publisher in Taiwan or Japan makes a book set in vertical
// lines: the stylesheet sets the writing mode, the spine turns its pages right to left, and
// <html> is boxed in the way IDPF's vertical sample (草枕) is, which set the text off the
// page in epub.js.
// Run with: node scripts/make-vertical-epub.mjs
import { readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import JSZip from 'jszip'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = await JSZip.loadAsync(readFileSync(join(root, 'e2e', 'fixtures', 'xiyouji.epub')))
const names = Object.keys(src.files)
const chapterFile = names.find((n) => /-0-0\.txt\.xhtml$/.test(n))
const licenceFile = names.find((n) => /-0-11\.txt\.xhtml$/.test(n))
const chapter = await src.file(chapterFile).async('string')
const licence = await src.file(licenceFile).async('string')
const licenceBody = /<body[^>]*>([\s\S]*)<\/body>/.exec(licence)[1]

// Project Gutenberg wraps the text at a fixed width and runs paragraphs on in one <p>, each
// starting after a line break with two full-width spaces: a publisher's file has neither
const prose = [...chapter.matchAll(/<p id="id\d+"[^>]*>([\s\S]*?)<\/p>/g)]
  .map((m) => m[1])
  .filter((html) => !html.includes('<br') && !/^Language:/.test(html) && !/^第一回/.test(html.trim()))
  .flatMap((html) => html.replace(/<[^>]+>/g, '').split(/\n\s*　　/))
  .map((text) => text.replace(/\s+/g, '').trim())
  .filter((text) => text.length > 0)
  .slice(0, 40)
if (prose.length < 40) throw new Error(`too few paragraphs: ${prose.length}`)
const TITLE = '西遊記（直排本）'

const page = (title, content, lang = 'zh-TW') => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}">
<head><meta charset="utf-8"/><title>${title}</title><link href="vertical.css" rel="stylesheet" type="text/css"/></head>
<body>
${content}
</body>
</html>
`

const css = `html {
  -epub-writing-mode: vertical-rl;
  writing-mode: vertical-rl;
  margin: auto 1em;
  padding: 1em 0;
  max-height: 28em;
}
body { margin: 0; }
h2 { font-weight: normal; font-size: 1.25em; margin: 0 1em 0 2em; }
p { margin: 0; text-indent: 1em; line-height: 1.75; text-align: justify; }
`

const body = `<h2 id="chap01">第一回　靈根育孕源流出　心性修持大道生</h2>
${prose.map((text) => `<p>${text}</p>`).join('\n')}`

const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="zh-TW">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">urn:pagewell:test:xiyouji-vertical</dc:identifier>
<dc:title>${TITLE}</dc:title>
<dc:creator>吳承恩</dc:creator>
<dc:language>zh-TW</dc:language>
<meta property="dcterms:modified">2026-12-06T00:00:00Z</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="css" href="vertical.css" media-type="text/css"/>
<item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/>
<item id="licence" href="licence.xhtml" media-type="application/xhtml+xml"/>
</manifest>
<spine page-progression-direction="rtl">
<itemref idref="chapter"/>
<itemref idref="licence"/>
</spine>
</package>
`

const nav = `<nav epub:type="toc"><ol>
<li><a href="chapter.xhtml#chap01">第一回　靈根育孕源流出　心性修持大道生</a></li>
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
out.file('OEBPS/vertical.css', css)
out.file('OEBPS/nav.xhtml', page('目錄', nav))
out.file('OEBPS/chapter.xhtml', page(TITLE, body))
// the licence is English: it keeps the book's stylesheet, as a publisher's colophon would
out.file('OEBPS/licence.xhtml', page('The Full Project Gutenberg License', licenceBody, 'en'))
const buffer = await out.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } })
writeFileSync(join(root, 'e2e', 'fixtures', 'vertical.epub'), buffer)
console.log(`wrote vertical.epub (${Math.round(buffer.length / 1024)} KB, ${prose.length} paragraphs)`)
