// Writes e2e/fixtures/fixed.epub: a book of fixed pages (rendition:layout pre-paginated)
// that turns right to left, as a manga does. Its five pages are drawn here: a cover that
// says no side, then two spreads whose pages say theirs (page-spread-right, then -left).
// Run with: node scripts/make-fixed-epub.mjs
import { writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import JSZip from 'jszip'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const TITLE = '固定版面測試本'
const WIDTH = 600
const HEIGHT = 800

// each page: a frame at its edges, its number, and which side of a spread it is made for
const PAGES = [
  { id: 'p1', side: null, label: '封面', ground: '#f3e3d3' },
  { id: 'p2', side: 'right', label: '第二頁（右）', ground: '#e4eef3' },
  { id: 'p3', side: 'left', label: '第三頁（左）', ground: '#e4f3e6' },
  { id: 'p4', side: 'right', label: '第四頁（右）', ground: '#f3eee0' },
  { id: 'p5', side: 'left', label: '第五頁（左）', ground: '#efe4f3' }
]

const page = ({ id, label, ground }, n) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="zh-TW" xml:lang="zh-TW">
<head>
<meta charset="utf-8"/>
<title>${label}</title>
<meta name="viewport" content="width=${WIDTH}, height=${HEIGHT}"/>
<style>
html, body { margin: 0; padding: 0; }
body { width: ${WIDTH}px; height: ${HEIGHT}px; position: relative; overflow: hidden; }
.sheet { position: absolute; inset: 0; background: ${ground}; border: 12px solid #222; box-sizing: border-box; }
.number { position: absolute; left: 0; right: 0; top: 240px; text-align: center; font: 700 220px/1 serif; color: #222; }
.label { position: absolute; left: 0; right: 0; top: 520px; text-align: center; font: 36px/1.4 serif; color: #222; }
</style>
</head>
<body>
<div class="sheet" id="${id}"><div class="number">${n}</div><div class="label">${label}</div></div>
</body>
</html>
`

const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="zh-TW" prefix="rendition: http://www.idpf.org/vocab/rendition/#">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">urn:pagewell:test:fixed-pages</dc:identifier>
<dc:title>${TITLE}</dc:title>
<dc:creator>Pagewell</dc:creator>
<dc:language>zh-TW</dc:language>
<meta property="dcterms:modified">2026-12-06T00:00:00Z</meta>
<meta property="rendition:layout">pre-paginated</meta>
<meta property="rendition:spread">auto</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
${PAGES.map((p) => `<item id="${p.id}" href="${p.id}.xhtml" media-type="application/xhtml+xml"/>`).join('\n')}
</manifest>
<spine page-progression-direction="rtl">
${PAGES.map((p) => `<itemref idref="${p.id}"${p.side ? ` properties="page-spread-${p.side}"` : ''}/>`).join('\n')}
</spine>
</package>
`

const nav = `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="zh-TW" xml:lang="zh-TW">
<head><meta charset="utf-8"/><title>目錄</title></head>
<body>
<nav epub:type="toc"><ol>
<li><a href="p1.xhtml">封面</a></li>
<li><a href="p2.xhtml">第一話</a></li>
<li><a href="p4.xhtml">第二話</a></li>
</ol></nav>
</body>
</html>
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
out.file('OEBPS/nav.xhtml', nav)
PAGES.forEach((p, i) => out.file(`OEBPS/${p.id}.xhtml`, page(p, i + 1)))
const buffer = await out.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } })
writeFileSync(join(root, 'e2e', 'fixtures', 'fixed.epub'), buffer)
console.log(`wrote fixed.epub (${Math.round(buffer.length / 1024)} KB)`)
