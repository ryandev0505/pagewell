import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { importFixtures, launchApp, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// The search in a book, as a reader types: with a keyboard's quotation marks, and words that have
// a tag, the end of a line or a gloss among them in the file.

const BODY = `<p class="first"><span class="cap">O</span>nce more the <i>Pequod</i> sailed, with <abbr>Mr.</abbr> Starbuck at
      the helm; “I don’t care,” said Ahab.</p>
<p>A page <span class="pagenum">[Pg 12]</span>of the log, and a <span class="gone">secret harbour</span>.</p>
<p>The Rhine sweats<br/>Oil and tar</p><p>The end of one</p><p>paragraph.</p>
<p><ruby>花<rp>(</rp><rt>ㄏㄨㄚ</rt><rp>)</rp></ruby><ruby>瓣<rp>(</rp><rt>ㄅㄢˋ</rt><rp>)</rp></ruby>落了。</p>
<header>upper</header><footer>lower</footer><div>inward<hr/>bound</div><p>Fair<script>var fairweather = 1</script> weather.</p><noscript>No engine aboard.</noscript>
<p id="notes">The whale<a href="#n1"><sup>12</sup></a> was seen, as page <a href="#n2">40</a> of the log has it.</p>
<p>A gull was there, the gull<a href="#n3"><sup>3</sup></a> was seen, and the gull was gone.</p>
<p><span class="cap"> <img alt="N" src="n.png"/></span>OT all the crew came back. <img alt="A" src="a.png"/> Dutchman did.</p>
<table><tr><td>Monday</td><td>calm seas</td></tr><tr><td>Tuesday</td><td>a gale</td></tr></table>`

// As Project Gutenberg's 紅樓夢 has it, in both sets of characters; and as a Simplified book does
const CHINESE = `<p>寶玉听了，忙笑道：「林妹妹來了。」眾人都笑起來，說這話說得有趣，不知是從那里學來的。</p>
<p>話說黛玉自那日棄舟登岸時，便有榮國府打發了轎子并拉行李的車輛久候了。${'這林黛玉常听得母親說過，他外祖母家与別家不同。'.repeat(3)}因此步步留心。</p>`
const SIMPLIFIED = `<p>他在网上下载了一个软件，放在电脑里面。${'这个程序用起来很方便，大家听了都说要试一试。'.repeat(8)}</p>`

interface Made {
  title: string
  language: string
  body: string
}

async function makeBook({ title, language, body }: Made = { title: 'The Log', language: 'en', body: BODY }): Promise<string> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  )
  zip.file(
    'c.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">search ${title}</dc:identifier><dc:title>${title}</dc:title><dc:language>${language}</dc:language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="b" href="b.xhtml" media-type="application/xhtml+xml"/><item id="n" href="n.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>`
  )
  zip.file('n.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml">One</a></li><li><a href="b.xhtml">Two</a></li></ol></nav></body></html>')
  const page = (title: string, body: string): string =>
    `<html xmlns="http://www.w3.org/1999/xhtml" lang="${language}"><head><title>${title}</title><style>.cap { font-size: 3em } .gone { display: none }</style></head><body><h2>${title}</h2>${body}</body></html>`
  zip.file('a.xhtml', page('One', '<p>Nothing to be found here.</p>'))
  zip.file('b.xhtml', page('Two', body))
  const file = join(mkdtempSync(join(tmpdir(), 'pagewell-e2e-')), 'log.epub')
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}

test('finds what is typed, whatever stands among the words in the file, and goes to it', async () => {
  const { app, library } = await launchApp()
  try {
    await library.evaluate((file) => window.folio.importFiles([file]), await makeBook())
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(1)
    const reader: Page = await openReader(app, library, 'The Log')
    await reader.waitForFunction(() => !!(window as any).__folioReader?.useReader.getState().relocation, null, { timeout: 60_000 })
    await reader.click('button[aria-label="搜尋"]')
    /** What is typed, and the words marked in each result. */
    const marked = async (typed: string): Promise<string[]> => {
      // (the results of the words before are listed until the search for these begins)
      await reader.evaluate(() => (window as any).__folioReader.useReader.setState({ searchDone: false }))
      await reader.fill('.search-panel input', typed)
      await reader.keyboard.press('Enter')
      await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().searchDone)).toBe(true)
      return reader.locator('.result-row .result-excerpt mark').allTextContents()
    }
    for (const [typed, found] of [
      ["i don't care", 'I don’t care'],
      ['"I don', '“I don'],
      ['the pequod sailed', 'the Pequod sailed'],
      ['once more', 'Once more'],
      ['Mr. Starbuck at the helm', 'Mr. Starbuck at the helm'],
      ['sweats oil', 'sweats Oil'],
      ['花瓣落了', '花瓣落了'],
      ['no engine', 'No engine'],
      // the mark of a note is no word between two others; a number that is a link can be
      ['whale was seen', 'whale was seen'],
      ['page 40 of', 'page 40 of'],
      ['ㄏㄨㄚ', 'ㄏㄨㄚ'],
      // the first letter of a chapter, drawn as a picture
      ['not all the crew', 'NOT all the crew']
    ]) {
      expect(await marked(typed), typed).toEqual([found])
    }
    // (its place is that of the text after the picture, as it is for a search without the letter)
    const place = (): Promise<string[]> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().searchResults.map((r: any) => r.location))
    const withLetter = await place()
    expect(await marked('ot all the crew')).toEqual(['OT all the crew'])
    expect(await place()).toEqual(withLetter)
    // what the page doesn't show is not found, nor words of two paragraphs as one
    for (const typed of ['secret harbour', 'one paragraph', 'upperlower', 'inwardbound', 'a dutchman']) expect(await marked(typed), typed).toEqual([])
    // (in the order they stand in, with a note's mark in the way or without)
    expect(await marked('gull was')).toHaveLength(3)
    const order = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().searchResults.map((r: any) => r.excerpt.slice(r.matchIndex + r.matchLength).trim().split(/\W/)[0]))
    expect(order).toEqual(['there', 'seen', 'gone'])
    // ...nor quoted beside what is
    expect(await marked('fair weather')).toEqual(['Fair weather'])

    // gone to, and marked on the page: over all its words, whatever element each is in
    expect(await marked('the pequod sailed')).toHaveLength(1)
    await reader.locator('.result-row').click()
    await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.chapterLabel)).toBe('Two')
    const words = await reader.evaluate(() => {
      const engine = (window as any).__folioReader.getEngine()
      return engine.rendition.getContents().map((c: any) => c.range(engine.searchMark)?.toString().replace(/\u00ad/g, '')).filter(Boolean)
    })
    expect(words).toEqual(['the Pequod sailed'])
    await expect(reader.locator('g.folio-search, g[ref="folio-search"]').first()).toBeAttached()
    // ...in a table too, whose rows have no <tbody> in the file and one on the page
    expect(await marked('a gale')).toEqual(['a gale'])
    await reader.locator('.result-row').click()
    await expect
      .poll(() =>
        reader.evaluate(() => {
          const engine = (window as any).__folioReader.getEngine()
          return engine.searchMark && engine.rendition.getContents().map((c: any) => c.range(engine.searchMark)?.toString()).filter(Boolean)
        })
      )
      .toEqual(['a gale'])
  } finally {
    await app.close()
  }
})

/** The words marked in each result of a search. */
async function marks(reader: Page, typed: string): Promise<string[]> {
  return reader.evaluate(async (typed) => {
    let found: { excerpt: string; matchIndex: number; matchLength: number }[] = []
    await (window as any).__folioReader.getEngine().search(typed, (r: typeof found) => (found = r), new AbortController().signal)
    return found.map((r) => r.excerpt.slice(r.matchIndex, r.matchIndex + r.matchLength))
  }, typed)
}

test('finds Chinese in either set of characters, however the page shows it', async () => {
  const { app, library } = await launchApp()
  try {
    const files = [await makeBook({ title: '夢', language: 'zh-TW', body: CHINESE }), await makeBook({ title: '软件', language: 'zh-CN', body: SIMPLIFIED })]
    await library.evaluate((files) => window.folio.importFiles(files), files)
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(2)
    const ready = (reader: Page): Promise<unknown> => reader.waitForFunction(() => !!(window as any).__folioReader?.useReader.getState().relocation, null, { timeout: 60_000 })

    // 听 among Traditional characters: typed as either writes it, or as the book has it
    const mixed = await openReader(app, library, '夢')
    await ready(mixed)
    for (const typed of ['寶玉聽了', '宝玉听了', '寶玉听了']) expect(await marks(mixed, typed), typed).toEqual(['寶玉听了'])
    // one character alone is found as it is: not each 裡 for 里
    expect(await marks(mixed, '听')).toHaveLength(4)
    expect(await marks(mixed, '聽')).toEqual([])
    // ...and shown in Traditional throughout, what is seen is found
    await mixed.click('.zh-prompt-btn:has-text("統一為繁體")')
    await expect.poll(() => mixed.evaluate(() => (window as any).__folioReader.getEngine().converter !== null)).toBe(true)
    for (const typed of ['寶玉聽了', '宝玉听了']) expect(await marks(mixed, typed), typed).toEqual(['寶玉聽了'])
    expect(await marks(mixed, '聽')).toEqual(['聽', '聽', '聽', '聽'])
    await mixed.close()

    // a Simplified book, shown with Taiwan's words for things
    const simplified = await openReader(app, library, '软件')
    await ready(simplified)
    expect(await marks(simplified, '網上下載')).toEqual(['网上下载'])
    await simplified.click('.zh-prompt-btn.accent')
    await simplified.click('button[aria-label="閱讀設定"]')
    await simplified.click('.rp-chinese .rp-toggle:has-text("台灣用語") button')
    await expect.poll(() => marks(simplified, '軟體')).toEqual(['軟體'])
    for (const typed of ['软件', '軟件']) expect(await marks(simplified, typed), typed).toEqual(['軟體'])
    await simplified.close()
  } finally {
    await app.close()
  }
})

test('what is found in a PDF is marked where it is, on the page of its result', async () => {
  const { app, library } = await launchApp()
  try {
    const pages = [
      '<h1>結 論</h1><p>這是結論的開頭，結论很短。他說“好”，又說「好」。</p>',
      '<p>第二頁沒有。</p>',
      '<p style="text-align-last: justify; width: 9em">第三頁的結論</p><p>結論在這裡，他在网上下载了一个软件。</p>',
      '<p>第四頁的結論。The first office, and the last.</p>'
    ]
    const pdf = await app.evaluate(async ({ BrowserWindow }, page) => {
      const win = new BrowserWindow({ show: false, webPreferences: { javascript: false } })
      await win.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(page).toString('base64')}`)
      const pdf = await win.webContents.printToPDF({})
      win.destroy()
      return pdf.toString('base64')
    }, `<html lang="zh-TW"><head><title>標題</title></head><body>${pages.map((p, i) => `<div style="${i ? 'break-before: page' : ''}">${p}</div>`).join('')}</body></html>`)
    const file = join(mkdtempSync(join(tmpdir(), 'pagewell-e2e-')), 'page.pdf')
    writeFileSync(file, Buffer.from(pdf, 'base64'))
    await library.evaluate((file) => window.folio.importFiles([file]), file)
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(1)
    const title = await library.evaluate(async () => (await window.folio.getLibrary()).books[0].title)
    for (const two of [false, true]) {
      const customizations = two ? {} : Object.fromEntries(['book', 'classic', 'elegant', 'clear', 'ming', 'hei'].map((style) => [style, { multipleColumns: false }]))
      await library.evaluate((customizations) => window.folio.updateSettings({ reader: { customizations } } as never), customizations)
      const reader = await openReader(app, library, title)
      await reader.waitForFunction(() => !!(window as any).__folioReader?.useReader.getState().relocation, null, { timeout: 60_000 })
      await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.getEngine().viewer.spreadMode)).toBe(two ? 1 : 0)
      await reader.click('button[aria-label="搜尋"]')
      /** The page of the place marked as gone to, which of the page's marks it is, and its words. */
      const gone = (): Promise<[number, number, string] | null> =>
        reader.evaluate(() => {
          const at = [...document.querySelectorAll<HTMLElement>('.textLayer .highlight.selected')]
          const page = at[0]?.closest<HTMLElement>('.page')
          if (!page) return null
          // (words over two pieces of the page are marked in two)
          const starts = [...page.querySelectorAll('.highlight')].filter((el) => !/\b(middle|end)\b/.test(el.className))
          return [Number(page.dataset.pageNumber), starts.indexOf(at[0]), at.map((el) => el.textContent).join('')]
        })
      for (const [typed, pagesFound] of [
        ['結論', [1, 1, 1, 3, 3, 4]],
        ['“好”', [1, 1]],
        ['網上下載', [3]],
        ['the', [4, 4]]
      ] as const) {
        await reader.fill('.search-panel input', typed)
        await expect(reader.locator('.result-page'), typed).toHaveText(pagesFound.map((n) => `第 ${n} 頁`))
        for (const [i, page] of pagesFound.entries()) {
          await reader.locator('.result-row').nth(i).click()
          const nth = pagesFound.slice(0, i).filter((p) => p === page).length
          const words = (await reader.locator('.result-excerpt mark').nth(i).textContent())!.replace(/ /g, '')
          await expect.poll(async () => (await gone())?.map((x) => (typeof x === 'string' ? x.replace(/ /g, '') : x)), { message: `${typed}, ${i + 1}, ${two ? 'two pages' : 'one page'}` }).toEqual([page, nth, words])
        }
      }
      // nothing is marked once the search is cleared
      await reader.click('.search-panel .clear')
      await expect(reader.locator('.textLayer .highlight')).toHaveCount(0)
      await reader.close()
    }
  } finally {
    await app.close()
  }
})

test('the panel leaves what is gone to in view, on whichever page it is', async () => {
  const { app, library } = await launchApp()
  try {
    await importFixtures(library, ['alice.epub', 'sample.pdf'])
    for (const title of ['Alice', 'Sample PDF']) {
      const reader = await openReader(app, library, title)
      await reader.waitForFunction(() => !!(window as any).__folioReader?.useReader.getState().relocation, null, { timeout: 60_000 })
      await reader.click('button[aria-label="搜尋"]')
      await reader.fill('.search-panel input', 'little')
      await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().searchDone)).toBe(true)
      const sides = new Set<string>()
      for (let i = 0; i < 24; i++) {
        await reader.locator('.result-row').nth(i).click()
        // (once it has come to rest)
        await expect
          .poll(
            () =>
              reader.evaluate(async () => {
                const el = document.querySelector('.search-panel')!
                await Promise.all(el.getAnimations().map((a) => a.finished))
                const words = (window as any).__folioReader.getEngine().foundWords() as DOMRect | null
                const panel = el.getBoundingClientRect()
                return !!words && (words.left >= panel.right || words.right <= panel.left || words.top >= panel.bottom || words.bottom <= panel.top)
              }),
            { message: `${title}, ${i + 1}` }
          )
          .toBe(true)
        sides.add(await reader.locator('.search-panel').evaluate((el) => (el.getBoundingClientRect().left < innerWidth / 2 - 100 ? 'left' : 'right')))
      }
      // it did have to move
      expect(sides.size, title).toBe(2)
      await reader.close()
    }
  } finally {
    await app.close()
  }
})
