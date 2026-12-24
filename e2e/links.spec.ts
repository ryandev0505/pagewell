import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { launchApp, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// Links and contents entries that lead into the middle of a chapter, as books name such places:
// in Chinese, with its letters as they are or written as %E7…, or with the <a name> of old web pages.
// The contents are in a folder of their own, and the chapters in two others under the same name.

const FILLER = Array.from({ length: 14 }, () => `<p>${'這一段只是把書頁填滿的字，讓下一節落在後面的頁上。'.repeat(6)}</p>`).join('')

const PLACES = [
  { words: '這是用中文命名的一節', mark: '<h3 id="第二節">第二節</h3>', href: '#第二節' },
  { words: '這是換了寫法的一節', mark: '<h3 id="第三節">第三節</h3>', href: `#${encodeURIComponent('第三節')}` },
  { words: '這是老網頁寫法的一節', mark: '<h3><a name="four"></a>第四節</h3>', href: '#four' },
  { words: '這是英文命名的一節', mark: '<h3 id="five">第五節</h3>', href: '#five' },
  // (the anchor stays at the foot of one page, its heading goes to the middle of the next)
  { words: '這是空錨點後的一節', mark: '<p><a id="six"></a></p><h3 style="break-before: column; text-align: center">第六節</h3>', href: '#six' },
  // (the anchor is with its words, but what comes right after it is set off the page)
  { words: '這是標題藏起來的一節', mark: '<div style="break-before: column"><a id="seven"></a></div><h3 style="position: absolute; left: -999em">第七節</h3>', href: '#seven' },
  { words: '這是頁碼在旁邊的一節', mark: '<div style="break-before: column"><a id="eight"></a></div><span style="position: absolute; right: 0">8</span>', href: '#eight' }
]

/** The files of the chapters, and how a link has each. */
const FILES = ['第一冊/正文.xhtml', '第二冊 終/正文.xhtml']
const LINKED = [FILES[0], encodeURI(FILES[1])]

/** Two chapters with the same places in them, each linked to from the start of the first. */
async function linkedBook(): Promise<string> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="書/c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  )
  zip.file(
    '書/c.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">links</dc:identifier><dc:title>書內連結</dc:title><dc:language>zh-TW</dc:language></metadata><manifest>${FILES.map((file, i) => `<item id="f${i}" href="${LINKED[i]}" media-type="application/xhtml+xml"/>`).join('')}<item id="n" href="目錄/n.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine>${FILES.map((_, i) => `<itemref idref="f${i}"/>`).join('')}</spine></package>`
  )
  const links = LINKED.flatMap((file, i) => PLACES.map(({ href }, j) => ({ href: `../${file}${href}`, label: `${i + 1}之${j + 2}` })))
  zip.file(
    '書/目錄/n.xhtml',
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>${links.map(({ href, label }) => `<li><a href="${href}">${label}</a></li>`).join('')}</ol></nav></body></html>`
  )
  FILES.forEach((file, i) => {
    const list = i ? '' : `<p>${links.map(({ href, label }) => `<a href="${href}">去${label}節</a>`).join('、')}</p>`
    zip.file(
      `書/${file}`,
      `<html xmlns="http://www.w3.org/1999/xhtml" lang="zh-TW"><head><title>${i + 1}</title></head><body><h2>第${'一二'[i]}章</h2>${list}${FILLER}${PLACES.map(({ mark, words }) => `${mark}<p>${words}，在第${'一二'[i]}章。</p>${FILLER}`).join('')}</body></html>`
    )
  })
  const file = join(mkdtempSync(join(tmpdir(), 'pagewell-links-')), 'links.epub')
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}

let app: ElectronApplication
let library: Page
let reader: Page

test.beforeAll(async () => {
  ;({ app, library } = await launchApp())
  // one page at a time: a place a page early isn't in view
  const customizations = Object.fromEntries(['book', 'classic', 'elegant', 'clear', 'ming', 'hei'].map((style) => [style, { multipleColumns: false }]))
  await library.evaluate((customizations) => window.folio.updateSettings({ reader: { customizations } } as never), customizations)
  await library.evaluate((file) => window.folio.importFiles([file]), await linkedBook())
  await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.every((b) => b.metadataReady))).toBe(true)
  reader = await openReader(app, library, '書內連結')
  await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().relocation)
})
test.afterAll(() => app.close())

const shown = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText())

// (The first place's chapter was still being set as the second was found in it: once done, it
// moved the page to the first. Each pair is in a chapter that isn't open.)
test('of two places gone to one right after the other, the second is where the book rests', async () => {
  const rests: string[] = []
  for (const [n, gap] of [0, 15, 40, 80, 120, 180].entries()) {
    const chapter = n % 2
    const [first, second] = n % 4 < 2 ? [3, 0] : [0, 3]
    await reader.evaluate((other) => {
      const { getEngine } = (window as any).__folioReader
      return getEngine().goTo(getEngine().book.spine.spineItems[other].href)
    }, 1 - chapter)
    await reader.waitForTimeout(200)
    await reader.evaluate(
      async ([a, b, gap]) => {
        const { getEngine, useReader } = (window as any).__folioReader
        const { toc } = useReader.getState()
        void getEngine().goToToc(toc[a])
        await new Promise((resolve) => setTimeout(resolve, gap))
        void getEngine().goToToc(toc[b])
      },
      [chapter * PLACES.length + first, chapter * PLACES.length + second, gap]
    )
    await reader.waitForTimeout(700)
    if (!(await shown()).includes(PLACES[second].words)) rests.push(`${gap} ms apart`)
  }
  expect(rests, 'pairs that rest elsewhere').toEqual([])
})

// (epub.js took an address spelled in another way for a place in the chapter, at its left edge)
test('a book from right to left opens a chapter at its start, however its address is spelled', async () => {
  const names = ['פרק 1.xhtml', 'פרק 2.xhtml', 'פרק 3.xhtml']
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  zip.file(
    'c.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">rtl</dc:identifier><dc:title>Right to left</dc:title><dc:language>he</dc:language></metadata><manifest>${names.map((name, i) => `<item id="f${i}" href="Text/${encodeURI(name)}" media-type="application/xhtml+xml"/>`).join('')}<item id="n" href="n.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine page-progression-direction="rtl">${names.map((_, i) => `<itemref idref="f${i}"/>`).join('')}</spine></package>`
  )
  // (the last entry's % is no escape, and names no file: the book didn't open)
  zip.file('n.xhtml', `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>${names.map((name, i) => `<li><a href="Text/${encodeURI(name)}">${i + 1}</a></li>`).join('')}<li><a href="Text/100%.xhtml">100%</a></li></ol></nav></body></html>`)
  names.forEach((name, i) => {
    const links = i ? '' : `<p>${names.map((to, j) => `<a href="${encodeURI(to)}">to ${j + 1}</a>`).join(' ')}</p>`
    const text = Array.from({ length: 24 }, () => `<p>${'זהו טקסט ארוך שממלא את הדף ונועד לבדיקה של הקורא. '.repeat(8)}</p>`).join('')
    zip.file(`Text/${name}`, `<html xmlns="http://www.w3.org/1999/xhtml" dir="rtl" lang="he"><head><title>${i + 1}</title></head><body><h2>start of ${i + 1}</h2>${links}${text}</body></html>`)
  })
  const file = join(mkdtempSync(join(tmpdir(), 'pagewell-links-')), 'rtl.epub')
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  await library.evaluate((file) => window.folio.importFiles([file]), file)
  await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(2)
  const page = await openReader(app, library, 'Right to left')
  await page.waitForFunction(() => (window as any).__folioReader?.useReader.getState().relocation)
  const text = (): Promise<string> => page.evaluate(() => (window as any).__folioReader.getEngine().visibleText())
  const go = (n: number): Promise<void> =>
    page.evaluate((n) => {
      const { getEngine, useReader } = (window as any).__folioReader
      void getEngine().goToToc(useReader.getState().toc[n])
    }, n)
  for (const n of [2, 1, 0]) {
    await go(n)
    await expect.poll(text, 'from the contents').toContain(`start of ${n + 1}`)
  }
  await page.frameLocator('.reader-viewport iframe').first().getByText('to 3').click()
  await expect.poll(text, 'by the link').toContain('start of 3')
  await page.close()
})

test('the contents give the page of each', async () => {
  // (not of the last two of a chapter: their page is counted from what is set off it)
  const pages = (): Promise<number[]> =>
    reader.evaluate(
      (each) => (window as any).__folioReader.useReader.getState().toc.filter((_: unknown, i: number) => i % each < each - 2).map((item: any) => item.page ?? 0),
      PLACES.length
    )
  await expect.poll(async () => (await pages()).every((page, i, all) => page > (all[i - 1] ?? 1)), 'each after the one before').toBe(true)
})

for (const [i, chapter] of ['一', '二'].entries()) {
  for (const [j, { words, href }] of PLACES.entries()) {
    test(`a link and a contents entry to ${href} of chapter ${i + 1} lead to it`, async () => {
      const found = `${words}，在第${chapter}章`
      const start = async (): Promise<void> => {
        await reader.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0))
        await expect.poll(shown).toContain('去1之2節')
      }
      await start()
      await reader.evaluate((n) => {
        const { getEngine, useReader } = (window as any).__folioReader
        void getEngine().goToToc(useReader.getState().toc[n])
      }, i * PLACES.length + j)
      await expect.poll(shown, 'from the contents').toContain(found)
      await start()
      await reader.frameLocator('.reader-viewport iframe').first().getByText(`去${i + 1}之${j + 2}節`).click()
      await expect.poll(shown, 'by the link').toContain(found)
    })
  }
}
