// Writes e2e/fixtures/xiyouji-simplified.epub, a Simplified Chinese book for the tests:
// the cover, the opening chapters and the Project Gutenberg License of the xiyouji.epub
// fixture (《西遊記》, public domain), with the text converted to Simplified characters
// by OpenCC and the quotation marks a mainland edition has (“” for 「」).
// Run with: node scripts/make-simplified-epub.mjs
import { readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import JSZip from 'jszip'
import { Converter } from 'opencc-js/t2cn'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const toSimplified = Converter({ from: 'tw', to: 'cn' })
// the opening chapters (0, 1) and the licence (11); the rest is left out to keep the file small
const KEPT = /-0-(0|1|11)\.txt\.xhtml$/

const src = await JSZip.loadAsync(readFileSync(join(root, 'e2e', 'fixtures', 'xiyouji.epub')))
const dropped = Object.keys(src.files).filter((name) => /\.txt\.xhtml$/.test(name) && !KEPT.test(name))
const droppedHrefs = dropped.map((name) => name.split('/').pop())

const MAINLAND_QUOTES = { '「': '“', '」': '”', '『': '‘', '』': '’' }

/** Converts the text between tags, leaving markup alone. */
const convertText = (xml) =>
  xml.replace(/>([^<]+)</g, (_, text) => `>${toSimplified(text).replace(/[「」『』]/g, (q) => MAINLAND_QUOTES[q])}<`)

const out = new JSZip()
// the mimetype entry comes first and uncompressed
out.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
for (const [name, entry] of Object.entries(src.files)) {
  if (entry.dir || name === 'mimetype' || dropped.includes(name)) continue
  if (/\.(x?html|ncx)$/.test(name)) {
    out.file(name, convertText(await entry.async('string')))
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
    opf = opf.replace(/<dc:language>[^<]*<\/dc:language>/, '<dc:language>zh-CN</dc:language>')
    out.file(name, convertText(opf))
  } else {
    out.file(name, await entry.async('uint8array'))
  }
}
const buffer = await out.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } })
writeFileSync(join(root, 'e2e', 'fixtures', 'xiyouji-simplified.epub'), buffer)
console.log(`wrote xiyouji-simplified.epub (${Math.round(buffer.length / 1024)} KB), left out ${dropped.length} chapters`)
