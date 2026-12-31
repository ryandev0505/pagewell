import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { importFixtures, launchApp, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

/** The page's background, as [r, g, b]. */
async function pageColor(reader: Page): Promise<number[]> {
  const css = await reader.evaluate(() => getComputedStyle(document.body).backgroundColor)
  return (css.match(/\d+/g) ?? []).slice(0, 3).map(Number)
}
const isDark = (rgb: number[]): boolean => rgb.reduce((a, b) => a + b, 0) < 3 * 96

test('an Automatic page follows Pagewell between dark and light', async () => {
  // the app's own colour scheme, not Playwright's light one; set explicitly, so the PC's
  // Windows theme doesn't matter
  const { app, library } = await launchApp(undefined, {}, { systemColors: true })
  try {
    await importFixtures(library, ['alice.epub'])
    await library.evaluate(() => window.folio.updateSettings({ appearance: 'dark', reader: { background: 'auto' } as any }))
    const reader = await openReader(app, library, 'Alice')
    await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
    await expect.poll(async () => isDark(await pageColor(reader))).toBe(true)
    // and live, without reopening the book
    await library.evaluate(() => window.folio.updateSettings({ appearance: 'light' }))
    await expect.poll(async () => isDark(await pageColor(reader))).toBe(false)
  } finally {
    await app.close()
  }
})

/** A Chinese book of one paragraph with a footnote. */
async function notedBook(): Promise<string> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  )
  zip.file(
    'c.opf',
    '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">notes</dc:identifier><dc:title>有註的書</dc:title><dc:language>zh-TW</dc:language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="n" href="n.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>'
  )
  zip.file('n.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml">一</a></li></ol></nav></body></html>')
  zip.file(
    'a.xhtml',
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="zh-TW"><head><title>一</title></head><body><p>那一年的冬天特別長<a id="r1" href="#n1" epub:type="noteref">1</a>，雪一直下到三月。</p><aside id="n1" epub:type="footnote"><p>縣志裡也這麼寫。</p></aside></body></html>'
  )
  const file = join(mkdtempSync(join(tmpdir(), 'pagewell-e2e-')), 'notes.epub')
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}

test('a note in a Chinese book is set in the font chosen for Chinese books, as its page is', async () => {
  const { app, library } = await launchApp()
  try {
    await library.evaluate((file) => window.folio.importFiles([file]), await notedBook())
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(1)
    // Chinese books in 標楷體; books in Latin letters keep their own style
    await library.evaluate(() => window.folio.updateSettings({ reader: { typeStyle: 'classic', chineseTypeStyle: 'ming', customizations: { ming: { fontFamily: 'kai' } } } as any }))
    const reader = await openReader(app, library, '有註的書')
    await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
    const page = reader.frameLocator('.reader-viewport iframe').first()
    await expect.poll(() => page.locator('p').first().evaluate((p) => getComputedStyle(p).fontFamily)).toMatch(/^DFKai-SB/)
    await page.locator('#r1').click()
    const text = reader.locator('.book-note-text')
    await expect(text).toContainText('縣志裡也這麼寫。')
    expect(await text.evaluate((el) => getComputedStyle(el).fontFamily)).toContain('DFKai-SB, KaiTi')
  } finally {
    await app.close()
  }
})

// The page was taken apart half set, which could fail: it then stayed as it was, turned page by page
// where the reader had just chosen to scroll
test('a setting changed again while the page is still being set: it shows the last one, at the same words', async () => {
  const { app, library } = await launchApp()
  try {
    await importFixtures(library, ['alice.epub'])
    const reader = await openReader(app, library, 'Alice')
    await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
    const words = 'epubcfi(/6/16!/4/2[pgepubid00008]/60/1:97)'
    await reader.evaluate((place) => (window as any).__folioReader.getEngine().goTo(place), words)
    await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation?.place)).toBe(words)
    const set = (change: object): Promise<unknown> => library.evaluate((reader) => window.folio.updateSettings({ reader } as any), change)
    const shown = (): Promise<unknown> =>
      reader.evaluate(() => {
        const engine = (window as any).__folioReader.getEngine()
        const view = engine.rendition?.manager?.views?.all().find((v: any) => v.contents)
        return {
          flow: engine.rendition?.settings.flow,
          pages: document.querySelectorAll('.reader-viewport .epub-container').length,
          text: engine.visibleText().trim().length > 0,
          size: view && getComputedStyle(view.contents.document.querySelector('p')).fontSize,
          place: (window as any).__folioReader.useReader.getState().relocation?.place
        }
      })
    await expect.poll(async () => ((await shown()) as { size: string }).size).toBe('19.2px')
    let scrolled = false
    for (const gap of [0, 3, 6, 10, 15, 20, 25, 30, 40, 60, 90, 140]) {
      const changes = [{ scrollMode: scrolled ? 'paged' : 'vertical' }, { fontSize: 120 }, { scrollMode: scrolled ? 'vertical' : 'paged' }, { fontSize: 100 }, { scrollMode: scrolled ? 'paged' : 'vertical' }]
      for (const change of changes) {
        await set(change)
        await reader.waitForTimeout(gap)
      }
      scrolled = !scrolled
      await expect.poll(shown, { message: `${gap} ms apart` }).toEqual({ flow: scrolled ? 'scrolled' : 'paginated', pages: 1, text: true, size: '19.2px', place: words })
      // (and stays so once the chapter has its height)
      await reader.waitForTimeout(500)
      expect(await shown(), `${gap} ms apart, a moment later`).toEqual({ flow: scrolled ? 'scrolled' : 'paginated', pages: 1, text: true, size: '19.2px', place: words })
    }
  } finally {
    await app.close()
  }
})

// A type style that justifies its text set a signature, a dedication and a centred line to the left with the rest.
test('justified text leaves the lines that the book centres or sets to the right where they are', async () => {
  const { app, library } = await launchApp()
  try {
    const text = '他們走過了長長的山路，天色漸漸暗下來，遠處的燈火一盞一盞亮起。'.repeat(4)
    const zip = new JSZip()
    zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
    zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
    zip.file('c.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">aligned</dc:identifier><dc:title>對齊</dc:title><dc:language>zh-TW</dc:language></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/><item id="n" href="n.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>')
    zip.file('n.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="c.xhtml">一</a></li></ol></nav></body></html>')
    zip.file(
      'c.xhtml',
      `<html xmlns="http://www.w3.org/1999/xhtml" lang="zh-TW"><head><title>對齊</title><style>p { text-align: left } .sign { text-align: right } .verse { text-align: center }</style></head><body><p id="text">${text}</p><p id="sign" class="sign">理事長　賴洋助</p><div class="verse"><p id="inside" style="text-align: inherit">給遠方的你</p></div><p id="inline" style="text-align: center">＊</p><div align="right"><p id="box" style="text-align: inherit">民國一百年</p></div><p id="arabic" dir="rtl" style="text-align: right">${'كان يا ما كان في قديم الزمان '.repeat(12)}</p></body></html>`
    )
    const file = join(mkdtempSync(join(tmpdir(), 'pagewell-aligned-')), 'aligned.epub')
    writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
    await library.evaluate((file) => window.folio.importFiles([file]), file)
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books[0]?.metadataReady)).toBe(true)
    const reader = await openReader(app, library, '對齊')
    await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().relocation)
    const set = (style: string): Promise<unknown> => library.evaluate((style) => window.folio.updateSettings({ reader: { chineseTypeStyle: style } } as never), style)
    const shown = (): Promise<Record<string, string>> =>
      reader.evaluate(() => {
        const view = (window as any).__folioReader.getEngine().rendition?.manager?.views?.all().find((v: any) => v.contents)
        // (none while the page is laid out again)
        if (!view) return {}
        return Object.fromEntries(
          ['text', 'sign', 'inside', 'inline', 'box', 'arabic'].map((id) => {
            const { textAlign, textIndent } = view.contents.window.getComputedStyle(view.contents.document.getElementById(id))
            return [id, `${textAlign} ${textIndent === '0px' ? 'flush' : 'indented'}`]
          })
        )
      })
    const asInTheBook = { sign: 'right flush', inside: 'center flush', inline: 'center flush', box: '-webkit-right flush' }
    for (const style of ['ming', 'book', 'hei']) {
      await set(style)
      // (as published, the book's own; in the others a Chinese paragraph is justified and indented)
      // (in Arabic, the right is where a line begins)
      const [text, arabic] = style === 'book' ? ['left flush', 'right flush'] : ['justify indented', 'justify indented']
      await expect.poll(shown, style).toEqual({ text, arabic, ...asInTheBook })
    }
  } finally {
    await app.close()
  }
})

// The text size did nothing in a book that gives its type in points or pixels.
test('the text size sets the type of a book that gives it in points, pixels or by name', async () => {
  const { app, library } = await launchApp()
  try {
    const zip = new JSZip()
    zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
    zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
    zip.file('c.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">points</dc:identifier><dc:title>In Points</dc:title><dc:language>en</dc:language></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/><item id="s" href="s.css" media-type="text/css"/><item id="m" href="m.css" media-type="text/css"/><item id="n" href="n.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>')
    zip.file('n.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="c.xhtml">One</a></li></ol></nav></body></html>')
    zip.file('s.css', '@import "m.css"; p { font-size: 12pt; line-height: 18pt } .name { font-size: large !important } text { font-size: 10px }')
    zip.file('m.css', '@media all { .deep { font-size: 20px } }')
    const lines: [id: string, line: string][] = [
      ['points', '<p id="points">Words <b id="within" style="font-size: 0.5em">half</b> as large.</p>'],
      ['name', '<p id="name" class="name">Large.</p>'],
      ['deep', '<p id="deep" class="deep">From a sheet in a sheet.</p>'],
      ['own', '<p id="own" style="font-size: 10px">Its own.</p>'],
      ['font', '<div><font id="font" size="5">An old one.</font></div>'],
      ['em', '<div id="em">Of no size.</div>'],
      ['drawn', '<svg xmlns="http://www.w3.org/2000/svg" width="90" height="30"><text id="drawn" y="20">A drawing</text></svg>']
    ]
    zip.file('c.xhtml', `<html xmlns="http://www.w3.org/1999/xhtml" lang="en"><head><title>One</title><link rel="stylesheet" type="text/css" href="s.css"/></head><body>${lines.map(([, line]) => line).join('')}</body></html>`)
    const file = join(mkdtempSync(join(tmpdir(), 'pagewell-points-')), 'points.epub')
    writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
    await library.evaluate((file) => window.folio.importFiles([file]), file)
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books[0]?.metadataReady)).toBe(true)
    const reader = await openReader(app, library, 'In Points')
    await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().relocation)
    const sizes = (): Promise<Record<string, number>> =>
      reader.evaluate(
        (ids) => {
          const view = (window as any).__folioReader.getEngine().rendition?.manager?.views?.all().find((v: any) => v.contents)
          if (!view) return {}
          const style = (id: string): CSSStyleDeclaration => view.contents.window.getComputedStyle(view.contents.document.getElementById(id))
          const px = (value: string): number => Math.round(parseFloat(value) * 10) / 10
          return { ...Object.fromEntries(ids.map((id) => [id, px(style(id).fontSize)])), lines: px(style('points').lineHeight) }
        },
        [...lines.map(([id]) => id), 'within']
      )
    // (at 100% the reader's text is 19.2px, for the 16px that a book's sizes are of)
    const at100 = { points: 19.2, within: 9.6, lines: 28.8, name: 21.6, deep: 24, own: 12, font: 28.8, em: 19.2, drawn: 10 }
    await expect.poll(sizes).toEqual(at100)
    await library.evaluate(() => window.folio.updateSettings({ reader: { fontSize: 150 } } as never))
    await expect.poll(sizes).toEqual({ ...Object.fromEntries(Object.entries(at100).map(([id, px]) => [id, Math.round(px * 15) / 10])), drawn: 10 })
  } finally {
    await app.close()
  }
})
