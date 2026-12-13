// Writes e2e/fixtures/poems.epub: a Chinese book as a publisher in Taiwan makes one, not from
// Project Gutenberg: poems and an address set line by line with <br>, a quotation and a
// signature set off by the stylesheet's margins, English with curly quotes, a line of code,
// a paragraph that reads like a section title (天下第一), and a list of names parted by ．
// (安娜．卡列尼娜). 李白's 〈靜夜思〉 and 徐志摩's 〈再別康橋〉 (1928) are in the public domain;
// the rest is written for this fixture.
// Run with: node scripts/make-poems-epub.mjs
import { writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import JSZip from 'jszip'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const css = `.quote { margin-left: 4em; margin-right: 4em; }
.poem { margin-left: 2em; text-indent: 0; }
.sign { margin-left: 60%; }
`

const chapters = [
  {
    id: 'moon',
    title: '第一章　月夜',
    body: `<h1>第一章　月夜</h1>
<p id="prose">他站在窗前，看著遠方的山。這是一段很長的散文，用來看段落的字數與行距，確認排版是否正常。他想了很久，終於明白了。</p>
<p class="poem" id="jingyesi">床前明月光，<br/>疑是地上霜。<br/>舉頭望明月，<br/>低頭思故鄉。</p>
<p class="poem" id="kangqiao">輕輕的我走了，<br/>正如我輕輕的來；<br/>我輕輕的招手，<br/>作別西天的雲彩。</p>
<p class="poem" id="jinliu">那河畔的金柳<br/>是夕陽中的新娘<br/>波光裡的艷影<br/>在我的心頭蕩漾</p>
<p id="address">臺北市中正區<br/>某某路一段一號<br/>收件人：王小明</p>
<p class="quote" id="quote">這是一段引文，作者用左右兩邊的縮排把它和正文分開，讀者一看就知道這是別人的話，不是作者自己的。</p>
<p class="sign" id="sign">王小明　敬上</p>
<p id="english">他說：It’s a “good” day — isn’t it? Don’t worry.</p>
<pre id="code"><code>print("你好,世界");</code></pre>
<p id="tianxia">天下第一</p>
<p id="after">後面還有一段文字，讓頁面不至於太空。這一段也很長，用來填滿頁面，讓我們看清楚排版的樣子。</p>`
  },
  {
    id: 'names',
    title: '人物表',
    body: `<h2>人物表</h2>
<p id="anna">安娜．卡列尼娜</p>
<p>阿列克謝．卡列寧</p>
<p>弗龍斯基．伯爵</p>
<p>列文．康斯坦丁</p>`
  }
]

const page = (title, body) => `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" lang="zh-TW" xml:lang="zh-TW">
<head><meta charset="utf-8"/><title>${title}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
${body}
</body>
</html>
`

const zip = new JSZip()
zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
zip.file(
  'META-INF/container.xml',
  `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>
`
)
zip.file(
  'OEBPS/content.opf',
  `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">urn:uuid:5a1d7c52-8f0e-4c6b-9a43-2b7f1e6d0c19</dc:identifier>
<dc:title>詩與信</dc:title>
<dc:creator>頁頁</dc:creator>
<dc:language>zh-TW</dc:language>
<meta property="dcterms:modified">2026-12-13T00:00:00Z</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="css" href="style.css" media-type="text/css"/>
${chapters.map((c) => `<item id="${c.id}" href="${c.id}.xhtml" media-type="application/xhtml+xml"/>`).join('\n')}
</manifest>
<spine>${chapters.map((c) => `<itemref idref="${c.id}"/>`).join('')}</spine>
</package>
`
)
zip.file(
  'OEBPS/nav.xhtml',
  page('目錄', `<nav xmlns:epub="http://www.idpf.org/2007/ops" epub:type="toc"><ol>${chapters.map((c) => `<li><a href="${c.id}.xhtml">${c.title}</a></li>`).join('')}</ol></nav>`)
)
zip.file('OEBPS/style.css', css)
for (const c of chapters) zip.file(`OEBPS/${c.id}.xhtml`, page(c.title, c.body))

const out = join(root, 'e2e', 'fixtures', 'poems.epub')
writeFileSync(out, await zip.generateAsync({ type: 'nodebuffer', mimeType: 'application/epub+zip' }))
console.log('wrote', out)
