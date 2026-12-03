// Writes e2e/fixtures/alice-one-file.epub: chapters I–III of the alice.epub fixture
// (Alice's Adventures in Wonderland, public domain) in a single XHTML file, with the
// contents pointing at anchors in it, as Project Gutenberg's longer books are made.
// Run with: node scripts/make-one-file-epub.mjs
import { readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import JSZip from 'jszip'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = await JSZip.loadAsync(readFileSync(join(root, 'e2e', 'fixtures', 'alice.epub')))

const CHAPTERS = [
  { file: 'OEBPS/4040227324556390537_11-h-1.htm.xhtml', id: 'chap01', label: 'CHAPTER I. Down the Rabbit-Hole' },
  { file: 'OEBPS/4040227324556390537_11-h-2.htm.xhtml', id: 'chap02', label: 'CHAPTER II. The Pool of Tears' },
  { file: 'OEBPS/4040227324556390537_11-h-3.htm.xhtml', id: 'chap03', label: 'CHAPTER III. A Caucus-Race and a Long Tale' }
]
const TITLE = 'Alice in One File'

let body = ''
for (const chapter of CHAPTERS) {
  const xhtml = await src.file(chapter.file).async('string')
  const inner = /<body[^>]*>([\s\S]*)<\/body>/.exec(xhtml)[1]
  if (!inner.includes(`id="${chapter.id}"`)) throw new Error(`${chapter.file} has no #${chapter.id}`)
  body += inner + '\n'
}
const licence = await src.file('OEBPS/4040227324556390537_11-h-13.htm.xhtml').async('string')
const licenceBody = /<body[^>]*>([\s\S]*)<\/body>/.exec(licence)[1]

const page = (title, content) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">
<head><meta charset="utf-8"/><title>${title}</title></head>
<body>
${content}
</body>
</html>
`

const navPoints = CHAPTERS.map((c) => `<li><a href="chapters.xhtml#${c.id}">${c.label}</a></li>`).join('\n')
const ncxPoints = CHAPTERS.map(
  (c, i) => `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${c.label}</text></navLabel><content src="chapters.xhtml#${c.id}"/></navPoint>`
).join('\n')

const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="en">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">urn:pagewell:test:alice-one-file</dc:identifier>
<dc:title>${TITLE}</dc:title>
<dc:creator>Lewis Carroll</dc:creator>
<dc:language>en</dc:language>
<meta property="dcterms:modified">2026-12-03T00:00:00Z</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="chapters" href="chapters.xhtml" media-type="application/xhtml+xml"/>
<item id="licence" href="licence.xhtml" media-type="application/xhtml+xml"/>
</manifest>
<spine toc="ncx">
<itemref idref="chapters"/>
<itemref idref="licence"/>
</spine>
</package>
`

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
out.file('OEBPS/nav.xhtml', page('Contents', `<nav epub:type="toc"><ol>\n${navPoints}\n</ol></nav>`))
out.file(
  'OEBPS/toc.ncx',
  `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="urn:pagewell:test:alice-one-file"/></head>
<docTitle><text>${TITLE}</text></docTitle>
<navMap>
${ncxPoints}
</navMap>
</ncx>
`
)
out.file('OEBPS/chapters.xhtml', page(TITLE, body))
out.file('OEBPS/licence.xhtml', page('The Full Project Gutenberg License', licenceBody))
const buffer = await out.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } })
writeFileSync(join(root, 'e2e', 'fixtures', 'alice-one-file.epub'), buffer)
console.log(`wrote alice-one-file.epub (${Math.round(buffer.length / 1024)} KB)`)
