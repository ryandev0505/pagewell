// Writes e2e/fixtures/plates.epub: a book set in vertical lines as publishers in Taiwan and
// Japan make one from their common template (EBPAJ's, which the Taiwan Digital Publishing
// Forum's EPUB 3 guide follows). The writing mode is a class on <html> (vrtl, hltr); the
// cover and a full-page plate are pages of their own, each one <svg> as large as its page
// (width="100%" height="100%") around the picture; and a page of notes has a listing in
// <pre> with a line far longer than a page is wide, in a book whose text is justified.
// The text is the opening of 《西遊記》 (from the xiyouji.epub fixture, public domain); the
// pictures are drawn here.
// Run with: node scripts/make-plates-epub.mjs
import { readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { deflateSync } from 'zlib'
import JSZip from 'jszip'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const TITLE = '西遊記（插圖本）'
const W = 600
const H = 800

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

// the cover: a bordered board in two colours, a title slip at its right
const cover = png(W, H, (x, y) => {
  if (x < 16 || y < 16 || x >= W - 16 || y >= H - 16) return [40, 44, 60]
  if (x > 440 && x < 520 && y > 80 && y < 460) return [244, 238, 222]
  return y < 520 ? [58, 78, 122] : [176, 62, 48]
})
// the plate: a mountain under a sun, in a frame
const plate = png(W, H, (x, y) => {
  if (x < 24 || y < 24 || x >= W - 24 || y >= H - 24) return [32, 32, 32]
  if (Math.hypot(x - 420, y - 220) < 60) return [214, 72, 52]
  const ridge = 620 - Math.max(0, 260 - Math.abs(x - 260)) * 1.3
  return y > ridge ? [70, 110, 86] : [238, 232, 214]
})

// ------------------------------------------------------------------ text

const src = await JSZip.loadAsync(readFileSync(join(root, 'e2e', 'fixtures', 'xiyouji.epub')))
const chapterFile = Object.keys(src.files).find((n) => /-0-0\.txt\.xhtml$/.test(n))
const chapter = await src.file(chapterFile).async('string')
const prose = [...chapter.matchAll(/<p id="id\d+"[^>]*>([\s\S]*?)<\/p>/g)]
  .map((m) => m[1])
  .filter((html) => !html.includes('<br') && !/^Language:/.test(html) && !/^第一回/.test(html.trim()))
  .flatMap((html) => html.replace(/<[^>]+>/g, '').split(/\n\s*　　/))
  .map((text) => text.replace(/\s+/g, '').trim())
  .filter((text) => text.length > 0)
  .slice(0, 12)
if (prose.length < 12) throw new Error(`too few paragraphs: ${prose.length}`)

const page = (cls, title, head, body) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-TW" lang="zh-TW" class="${cls}">
<head>
<meta charset="UTF-8"/>
<title>${title}</title>
${head}
</head>
${body}
</html>
`
const sheet = '<link rel="stylesheet" type="text/css" href="../style/book-style.css"/>'
// a page that is one picture, as the template has it
const picture = (cls, bodyAttrs, file) =>
  page(
    cls,
    TITLE,
    `<meta name="viewport" content="width=${W},height=${H}"/>\n<style type="text/css">\n  html, body { margin: 0; padding: 0; width: 100%; height: 100%; }\n</style>`,
    `<body ${bodyAttrs}>
<svg xmlns="http://www.w3.org/2000/svg" version="1.1" xmlns:xlink="http://www.w3.org/1999/xlink" width="100%" height="100%" viewBox="0 0 ${W} ${H}">
<image width="${W}" height="${H}" xlink:href="../image/${file}"/>
</svg>
</body>`
  )

const css = `@charset "UTF-8";
html.vrtl { -webkit-writing-mode: vertical-rl; -epub-writing-mode: vertical-rl; writing-mode: vertical-rl; }
html.hltr { -webkit-writing-mode: horizontal-tb; -epub-writing-mode: horizontal-tb; writing-mode: horizontal-tb; }
body { margin: 0; text-align: justify; }
h2 { font-weight: normal; font-size: 1.25em; margin: 0 1em 0 2em; }
p { margin: 0; text-indent: 1em; line-height: 1.75; text-align: justify; }
code { background-color: #f0f0f0; }
pre { background-color: #f0f0f0; margin: 1.7rem 2rem; }
`

// one line of a listing, as a guide to making EPUBs quotes its package file
const listing =
  '<item media-type="application/xhtml+xml" id="p-cover" href="xhtml/p-cover.xhtml" properties="svg"/> ' +
  '<itemref linear="yes" idref="p-cover" properties="rendition:layout-pre-paginated rendition:spread-none rendition:page-spread-center"/>'
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const text1 = page(
  'vrtl',
  TITLE,
  sheet,
  `<body>
<h2 id="chap01">第一回　靈根育孕源流出　心性修持大道生</h2>
${prose.slice(0, 8).map((t) => `<p>${t}</p>`).join('\n')}
</body>`
)
const text2 = page(
  'vrtl',
  TITLE,
  sheet,
  `<body>
<h2 id="notes">製作說明</h2>
<p>封面與插圖各自成頁，在套件文件裡這樣宣告：</p>
<pre id="listing"><code>${escape(listing)}</code></pre>
${prose.slice(8).map((t) => `<p>${t}</p>`).join('\n')}
</body>`
)

const opf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" xml:lang="zh-TW" unique-identifier="unique-id" prefix="rendition: http://www.idpf.org/vocab/rendition/#">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:title id="title">${TITLE}</dc:title>
<dc:creator id="creator01">吳承恩</dc:creator>
<dc:language>zh-TW</dc:language>
<dc:identifier id="unique-id">urn:pagewell:test:xiyouji-plates</dc:identifier>
<meta property="dcterms:modified">2026-12-07T00:00:00Z</meta>
</metadata>
<manifest>
<item media-type="application/xhtml+xml" id="toc" href="navigation-documents.xhtml" properties="nav"/>
<item media-type="text/css" id="book-style" href="style/book-style.css"/>
<item media-type="image/png" id="cover" href="image/cover.png" properties="cover-image"/>
<item media-type="image/png" id="i-001" href="image/001.png"/>
<item media-type="application/xhtml+xml" id="p-cover" href="xhtml/p-cover.xhtml" properties="svg"/>
<item media-type="application/xhtml+xml" id="p-001" href="xhtml/p-001.xhtml"/>
<item media-type="application/xhtml+xml" id="p-002" href="xhtml/p-002.xhtml" properties="svg"/>
<item media-type="application/xhtml+xml" id="p-003" href="xhtml/p-003.xhtml"/>
</manifest>
<spine page-progression-direction="rtl">
<itemref linear="yes" idref="p-cover" properties="rendition:layout-pre-paginated rendition:spread-none rendition:page-spread-center"/>
<itemref linear="yes" idref="p-001" properties="page-spread-left"/>
<itemref linear="yes" idref="p-002" properties="rendition:layout-pre-paginated rendition:spread-auto page-spread-left"/>
<itemref linear="yes" idref="p-003" properties="page-spread-left"/>
</spine>
</package>
`

const nav = page(
  'hltr',
  '目錄',
  '',
  `<body>
<nav epub:type="toc" id="toc"><h1>目錄</h1><ol>
<li><a href="xhtml/p-cover.xhtml">封面</a></li>
<li><a href="xhtml/p-001.xhtml#chap01">第一回　靈根育孕源流出　心性修持大道生</a></li>
<li><a href="xhtml/p-002.xhtml">插圖</a></li>
<li><a href="xhtml/p-003.xhtml#notes">製作說明</a></li>
</ol></nav>
</body>`
)

const out = new JSZip()
// the mimetype entry comes first and uncompressed
out.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
out.file(
  'META-INF/container.xml',
  `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="item/standard.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>
`
)
out.file('item/standard.opf', opf)
out.file('item/navigation-documents.xhtml', nav)
out.file('item/style/book-style.css', css)
out.file('item/image/cover.png', cover)
out.file('item/image/001.png', plate)
out.file('item/xhtml/p-cover.xhtml', picture('hltr', 'epub:type="cover" class="p-cover"', 'cover.png'))
out.file('item/xhtml/p-001.xhtml', text1)
out.file('item/xhtml/p-002.xhtml', picture('hltr p-pic', 'class="p-pic"', '001.png'))
out.file('item/xhtml/p-003.xhtml', text2)
const buffer = await out.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } })
writeFileSync(join(root, 'e2e', 'fixtures', 'plates.epub'), buffer)
console.log(`wrote plates.epub (${Math.round(buffer.length / 1024)} KB)`)
