// Writes e2e/fixtures/pictures.epub: the opening of Alice's Adventures in Wonderland (from
// the alice.epub fixture, public domain) with two pictures drawn here: a line drawing in
// black ink on white, as Project Gutenberg's illustrations are, and a picture in colour.
// Run with: node scripts/make-pictures-epub.mjs
import { readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { deflateSync } from 'zlib'
import JSZip from 'jszip'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = await JSZip.loadAsync(readFileSync(join(root, 'e2e', 'fixtures', 'alice.epub')))

// ------------------------------------------------------------------ PNG

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(bytes) {
  let c = 0xffffffff
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'ascii')
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}
/** An RGB PNG, each pixel from colour(x, y). */
function png(width, height, colour) {
  const raw = Buffer.alloc(height * (1 + width * 3))
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 3)
    for (let x = 0; x < width; x++) raw.set(colour(x, y), row + 1 + x * 3)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

// small enough for both to share the first two pages
const W = 320
const H = 200
// black rings and hatching on white paper, with a wide white margin
const drawing = png(W, H, (x, y) => {
  const r = Math.hypot(x - W / 2, y - H / 2)
  const ring = r < 80 && Math.round(r) % 10 < 2
  const hatch = r < 50 && (x + y) % 6 === 0
  return ring || hatch ? [24, 24, 24] : [255, 255, 255]
})
// a white margin round sky, field and a red sun
const colour = png(W, H, (x, y) => {
  if (x < 20 || y < 20 || x >= W - 20 || y >= H - 20) return [255, 255, 255]
  if (Math.hypot(x - 230, y - 70) < 32) return [220, 50, 40]
  return y < 130 ? [70, 130, 220] : [60, 160, 80]
})

// ----------------------------------------------------------------- EPUB

const chapter = await src.file('OEBPS/4040227324556390537_11-h-1.htm.xhtml').async('string')
const paragraphs = [...chapter.matchAll(/<p>[\s\S]*?<\/p>/g)].slice(0, 3).map((m) => m[0])
if (paragraphs.length < 3) throw new Error('no paragraphs in chapter I')
const licence = await src.file('OEBPS/4040227324556390537_11-h-13.htm.xhtml').async('string')
const licenceBody = /<body[^>]*>([\s\S]*)<\/body>/.exec(licence)[1]
const TITLE = 'Alice with Pictures'

const page = (title, content) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">
<head><meta charset="utf-8"/><title>${title}</title></head>
<body>
${content}
</body>
</html>
`
const body = `<h2 id="chap01">CHAPTER I. Down the Rabbit-Hole</h2>
${paragraphs[0]}
<div class="figcenter"><img id="drawing" src="drawing.png" alt="A drawing in black ink"/></div>
${paragraphs[1]}
<div class="figcenter"><img id="colour" src="colour.png" alt="A picture in colour"/></div>
${paragraphs[2]}`

const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="en">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">urn:pagewell:test:alice-pictures</dc:identifier>
<dc:title>${TITLE}</dc:title>
<dc:creator>Lewis Carroll</dc:creator>
<dc:language>en</dc:language>
<meta property="dcterms:modified">2026-12-05T00:00:00Z</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/>
<item id="drawing" href="drawing.png" media-type="image/png"/>
<item id="colour" href="colour.png" media-type="image/png"/>
<item id="licence" href="licence.xhtml" media-type="application/xhtml+xml"/>
</manifest>
<spine>
<itemref idref="chapter"/>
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
out.file('OEBPS/nav.xhtml', page('Contents', `<nav epub:type="toc"><ol>\n<li><a href="chapter.xhtml#chap01">CHAPTER I. Down the Rabbit-Hole</a></li>\n</ol></nav>`))
out.file('OEBPS/chapter.xhtml', page(TITLE, body))
out.file('OEBPS/drawing.png', drawing)
out.file('OEBPS/colour.png', colour)
out.file('OEBPS/licence.xhtml', page('The Full Project Gutenberg License', licenceBody))
const buffer = await out.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } })
writeFileSync(join(root, 'e2e', 'fixtures', 'pictures.epub'), buffer)
console.log(`wrote pictures.epub (${Math.round(buffer.length / 1024)} KB)`)
