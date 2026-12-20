// Writes e2e/fixtures/xiyouji-own-cover.epub, a Chinese book from Project Gutenberg as
// 封神演義 (#23910) is made, for the tests: the opening chapters and the licence of the
// xiyouji.epub fixture (《西遊記》, public domain), with
// - a cover of its own (the picture named as a transcriber's is, not as the one Project
//   Gutenberg draws for a book without one);
// - Project Gutenberg's notice in a file of its own, followed by a title page in English
//   (Xi You Ji, by Wu Cheng'en);
// - each chapter's heading but the first run on after the end of the chapter before
//   (…且聽下回分解。第二回　悟徹菩提真妙理…), as 封神演義's and 儒林外史's are;
// - contents that list only the title page and the licence.
// Run with: node scripts/make-own-cover-epub.mjs
import { readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import JSZip from 'jszip'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// the opening chapters (0, 1) and the licence (11); the rest is left out to keep the file small
const KEPT = /-0-(0|1|11)\.txt\.xhtml$/
const GENERATED_COVER = '2631482042015714055_23962-cover.png'
const OWN_COVER = '8498437140441970240_cover.png'
const TITLE_PAGE = 'title.xhtml'

const src = await JSZip.loadAsync(readFileSync(join(root, 'e2e', 'fixtures', 'xiyouji.epub')))
const dropped = Object.keys(src.files).filter((name) => /\.txt\.xhtml$/.test(name) && !KEPT.test(name))
const droppedHrefs = dropped.map((name) => name.split('/').pop())

/** A chapter's heading run on after the end of the chapter before, but the first chapter's. */
const runOn = (xhtml) =>
  xhtml.replace(/。\s*(?:<br\/>\s*)?<\/p>\s*<p id="[^"]+"[^>]*>(第[一二三四五六七八九十百]+回)/g, (all, heading) =>
    heading === '第一回' ? all : `。${heading}`
  )

const out = new JSZip()
// the mimetype entry comes first and uncompressed
out.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
let notice = ''
for (const [name, entry] of Object.entries(src.files)) {
  if (entry.dir || name === 'mimetype' || dropped.includes(name)) continue
  const base = name.split('/').pop()
  if (base === GENERATED_COVER) {
    out.file(name.replace(GENERATED_COVER, OWN_COVER), await entry.async('uint8array'))
  } else if (/-0-0\.txt\.xhtml$/.test(name)) {
    // the notice and the credits after it go to a file of their own
    const xhtml = await entry.async('string')
    const start = xhtml.indexOf('<header')
    const end = xhtml.indexOf('<p id="id00001"')
    notice = xhtml.slice(0, end) + '<div lang="en"><h1>Xi You Ji</h1><p>by Wu Cheng\'en</p></div>\n</body>\n</html>\n'
    out.file(name.replace(base, TITLE_PAGE), notice)
    out.file(name, runOn(xhtml.slice(0, start) + xhtml.slice(end)))
  } else if (/\.txt\.xhtml$/.test(name)) {
    out.file(name, runOn(await entry.async('string')))
  } else if (base === 'wrap0000.xhtml') {
    out.file(name, (await entry.async('string')).replace(GENERATED_COVER, OWN_COVER))
  } else if (base === 'toc.xhtml') {
    const toc = await entry.async('string')
    out.file(name, toc.replace('<ol>', `<ol>\n        <li>\n          <a href="${TITLE_PAGE}" id="np-0">Xi You Ji</a>\n        </li>`))
  } else if (name.endsWith('.opf')) {
    let opf = await entry.async('string')
    const droppedIds = []
    opf = opf.replace(/<item [^>]*\/>\s*/g, (item) => {
      const href = /href="([^"]+)"/.exec(item)?.[1]
      if (href && droppedHrefs.includes(href)) {
        droppedIds.push(/id="([^"]+)"/.exec(item)[1])
        return ''
      }
      return item
    })
    for (const id of droppedIds) opf = opf.replace(new RegExp(`<itemref idref="${id}"[^>]*/>\\s*`), '')
    opf = opf.replaceAll(GENERATED_COVER, OWN_COVER)
    opf = opf.replace('<item href="pgepub.css"', `<item href="${TITLE_PAGE}" id="title-page" media-type="application/xhtml+xml"/>\n    <item href="pgepub.css"`)
    opf = opf.replace('<itemref idref="pg-header"/>', '<itemref idref="title-page"/>\n    <itemref idref="pg-header"/>')
    out.file(name, opf)
  } else {
    out.file(name, await entry.async('uint8array'))
  }
}
if (!notice) throw new Error('no notice found in xiyouji.epub')
const buffer = await out.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } })
writeFileSync(join(root, 'e2e', 'fixtures', 'xiyouji-own-cover.epub'), buffer)
console.log(`wrote xiyouji-own-cover.epub (${Math.round(buffer.length / 1024)} KB), left out ${dropped.length} chapters`)
