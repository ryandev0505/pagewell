// Writes e2e/fixtures/sample.pdf, the PDF used by the tests and the screenshots:
// a title page and the first chapters of "Alice's Adventures in Wonderland"
// (Lewis Carroll, 1865; public domain), typeset by Chromium's PDF printer.
// The text comes from the alice.epub fixture, so no download is needed.
// Run with: npx electron scripts/make-sample-pdf.cjs
const { app, BrowserWindow } = require('electron')
const { readFileSync, writeFileSync } = require('fs')
const { join } = require('path')
const JSZip = require('jszip')

const root = join(__dirname, '..')
const CHAPTERS = 3

async function chapterHtml() {
  const zip = await JSZip.loadAsync(readFileSync(join(root, 'e2e', 'fixtures', 'alice.epub')))
  const parts = []
  for (let n = 1; n <= CHAPTERS; n++) {
    const file = Object.keys(zip.files).find((name) => name.endsWith(`_11-h-${n}.htm.xhtml`))
    if (!file) throw new Error(`chapter ${n} not found in alice.epub`)
    const xhtml = await zip.file(file).async('string')
    const body = xhtml.slice(xhtml.indexOf('>', xhtml.indexOf('<body')) + 1, xhtml.lastIndexOf('</body>'))
    // keep the text only: no images, ids or links into the EPUB
    parts.push(
      body
        .replace(/<img[^>]*>/g, '')
        .replace(/<a [^>]*\/>/g, '')
        .replace(/<a [^>]*>(.*?)<\/a>/gs, '$1')
        .replace(/ id="[^"]*"/g, '')
    )
  }
  return parts.join('\n')
}

function page(chapters) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>Pagewell Sample PDF</title>
<style>
  @page { size: A4; margin: 22mm 24mm 24mm; }
  body { font: 11.5pt/1.55 Georgia, 'Times New Roman', serif; color: #1b1b1b; }
  .title-page { height: 230mm; display: flex; flex-direction: column; justify-content: center; text-align: center; break-after: page; }
  .title-page h1 { font-size: 30pt; font-weight: normal; letter-spacing: 0.02em; margin: 0 0 8mm; }
  .title-page p { margin: 0 0 3mm; color: #555; text-align: center; text-indent: 0; }
  .chapter { break-before: page; }
  h2 { font-size: 15pt; font-weight: normal; text-align: center; line-height: 1.4; margin: 0 0 9mm; }
  p { margin: 0; text-indent: 1.4em; text-align: justify; hyphens: auto; }
  h2 + p { text-indent: 0; }
  .poem, .stanza { margin: 3mm 0 3mm 12mm; text-indent: 0; }
  .poem .verse, .stanza .verse, .poem p { text-indent: 0; }
</style></head><body>
<section class="title-page">
  <h1>Pagewell Sample PDF</h1>
  <p>Chapters I–${['', 'I', 'II', 'III', 'IV'][CHAPTERS]} of <i>Alice’s Adventures in Wonderland</i></p>
  <p>by Lewis Carroll (1865). The text is in the public domain.</p>
  <p style="margin-top: 14mm; font-size: 9.5pt">Made for Pagewell’s tests by scripts/make-sample-pdf.cjs</p>
</section>
${chapters}
</body></html>`
}

app.whenReady().then(async () => {
  try {
    const win = new BrowserWindow({ show: false, webPreferences: { javascript: false } })
    const html = page(await chapterHtml())
    await win.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(html).toString('base64')}`)
    const pdf = await win.webContents.printToPDF({
      preferCSSPageSize: true,
      printBackground: true,
      generateDocumentOutline: true,
      generateTaggedPDF: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="width:100%;text-align:center;font:8pt Georgia,serif;color:#777"><span class="pageNumber"></span></div>'
    })
    const out = join(root, 'e2e', 'fixtures', 'sample.pdf')
    writeFileSync(out, pdf)
    console.log(`Wrote ${out} (${pdf.length} bytes)`)
  } catch (err) {
    console.error(err)
    process.exitCode = 1
  } finally {
    app.quit()
  }
})
