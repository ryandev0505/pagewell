// The first picture of each Microsoft Store listing, the one shoppers see beside the name:
// what Pagewell does, in real windows of the app.
//   zh-TW: a TXT file in Simplified characters, and the file open in Traditional ones, in
//          vertical lines
//   zh-CN: a TXT file, and the file open as a book, its chapters found
//   en-US: a spread of Pride and Prejudice; and the listing's library picture, a library
//          of English books (the README's holds Chinese ones too)
// The page is as a new reader has it (the white paper, As published); only what a picture
// shows is set: vertical lines and Traditional characters.
// Drawn off screen (PAGEWELL_HIDDEN=1), so nothing shows on the desktop. After
// `npm run build`: `npx tsx e2e/store-shots.ts [zh-TW] [zh-CN] [en-US]` writes
// release/store-screenshots/<listing>/01-first.png (3840×2160) and en-US/02-library.png.
import type { ElectronApplication, Page } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs'
import JSZip from 'jszip'
import { Converter } from 'opencc-js/t2cn'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { FIXTURES, launchApp, openReader, ROOT } from './launch'
import { importAll, meditationsEpub, showcaseFiles } from './showcase'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Listing = 'zh-TW' | 'zh-CN' | 'en-US'
const LISTINGS: Listing[] = ['zh-TW', 'zh-CN', 'en-US']
const FONTS = join(ROOT, 'src', 'renderer', 'public', 'fonts', 'folio-fonts.css')
const WORK = mkdtempSync(join(tmpdir(), 'pagewell-store-'))
/** The windows are captured as on a display scaled to 250%, and drawn smaller in the pictures. */
const SCALE = 2.5
/** The height of the app's title bar (TITLEBAR_HEIGHT in the main process). */
const TITLE_BAR = 48
// (a window this small draws the page's default type large in the picture)
const TAIWAN_WINDOW = { width: 820, height: 538 }
const MAINLAND_WINDOW = { width: 1080, height: 708 }
const ENGLISH_WINDOW = { width: 1240, height: 820 }

const outDir = (listing: Listing): string => {
  const dir = join(ROOT, 'release', 'store-screenshots', listing)
  mkdirSync(dir, { recursive: true })
  return dir
}

// ------------------------------------------------------------------ the text files

/**
 * Chapters of 《三國演義》 from Project Gutenberg, each line broken at 39 characters, with
 * its slips put right where the pictures show them, and each chapter's name set as most
 * files have it: 第三十八回　定三分隆中決策　戰長江孫氏報仇.
 */
async function threeKingdoms(from: string, to: string): Promise<string> {
  const zip = await JSZip.loadAsync(readFileSync((await showcaseFiles()).sanguo))
  let text = ''
  for (const name of Object.keys(zip.files)) {
    if (name.endsWith('.txt.xhtml')) text += (await zip.file(name)!.async('string')).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&')
  }
  return text
    .slice(text.indexOf(from), text.indexOf(to))
    .replace(/^(第[^回\n]+回)：([^，\n]+)，([^\n]+)$/gm, '$1　$2　$3')
    .replaceAll('讎', '仇')
    .replace('從者住隆中', '從者往隆中')
    .replace('汝皆不聞周文王', '汝豈不聞周文王')
}

/** A text as it is passed round in mainland China: Simplified characters and the quotation marks used there. */
function mainland(text: string): string {
  const marks: Record<string, string> = { '「': '“', '」': '”', '『': '‘', '』': '’' }
  return Converter({ from: 'tw', to: 'cn' })(text).replace(/[「」『』]/g, (m) => marks[m])
}

const han = (text: string): string => [...text].filter((c) => /\p{Script=Han}/u.test(c)).join('')

// --------------------------------------------------------------------- the windows

/** A window of the app at a size, once it shows what `ready` brings up. */
async function capture(app: ElectronApplication, page: Page, kind: string, box: { width: number; height: number }, ready: () => Promise<void>): Promise<string> {
  await app.evaluate(
    ({ BrowserWindow }, { kind, box }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().includes(`window=${kind}`))!
        .setBounds({ x: 40, y: 40, ...box }),
    { kind, box }
  )
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...box, deviceScaleFactor: SCALE, mobile: false })
  await page.waitForTimeout(1200)
  await ready()
  // a book's page numbers are estimates until its pages are counted, which the reader does
  // only while the page is still: wait for the count, so the footer shows the real ones
  if (kind === 'reader') {
    await page.waitForFunction(
      () => {
        const engine = (window as any).__folioReader.getEngine()
        return !engine?.estimator || !!engine.opts?.fixedLayout || !!engine.estimator.complete
      },
      null,
      { polling: 500, timeout: 180_000 }
    )
    await page.waitForTimeout(300)
  }
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' })
  const file = join(WORK, `${kind}-${Date.now()}.png`)
  writeFileSync(file, Buffer.from(data, 'base64'))
  return file
}

async function readerReady(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
  await page.waitForTimeout(2500)
}

/** The text on the page shown, as the book has it. */
async function shownText(page: Page): Promise<string> {
  return page.evaluate(() => {
    const view = document.querySelector('.reader-viewport')!.getBoundingClientRect()
    let out = ''
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
      const doc = frame.contentDocument!
      const at = frame.getBoundingClientRect()
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
      const range = doc.createRange()
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        for (let i = 0; i < node.data.length; i++) {
          range.setStart(node, i)
          range.setEnd(node, i + 1)
          const box = range.getBoundingClientRect()
          const shown =
            box.width > 0 && at.left + box.left >= view.left && at.left + box.right <= view.right && at.top + box.top >= view.top && at.top + box.bottom <= view.bottom
          if (shown) out += node.data[i]
        }
      }
    }
    return out
  })
}

/** Turns pages until the one with these words on it. */
async function turnTo(page: Page, words: string, key: string): Promise<void> {
  for (let i = 0; i < 40; i++) {
    if ((await shownText(page)).replace(/\s+/g, ' ').includes(words)) return
    await page.keyboard.press(key)
    await page.waitForTimeout(900)
  }
  throw new Error(`no page with ${words}`)
}

/** Shows the toolbar, which fades while reading. */
async function wake(page: Page): Promise<void> {
  await page.mouse.move(420, 60)
  await page.mouse.move(440, 48)
  await page.waitForTimeout(600)
}

/** Imports a text file as a book of this name, and opens it. */
async function openText(
  app: ElectronApplication,
  library: Page,
  text: string,
  book: { title: string; author: string },
  language: 'zh-TW' | 'zh-CN',
  reader: Record<string, unknown>,
  chinese: Record<string, boolean>
): Promise<Page> {
  const file = join(WORK, '三国演义.txt')
  writeFileSync(file, text, 'utf8')
  await library.locator('.empty-state h2').waitFor()
  await importAll(library, [file])
  await library.evaluate(
    async ({ book, language, reader, chinese }) => {
      await window.folio.updateSettings({ language, appearance: 'light', reader: reader as any })
      const { books } = await window.folio.getLibrary()
      await window.folio.updateBook(books[0].id, book)
      await window.folio.saveBookData(books[0].id, { chinese: { asked: true, ...chinese } })
    },
    { book, language, reader, chinese }
  )
  return openReader(app, library, book.title)
}

// -------------------------------------------------------------------- the pictures

/** Ink and vermilion, as the app's icon and its drawn covers are. */
const INK = '#2b2724'
const CREAM = '#f4eddf'
const VERMILION = '#b13a2c'

/** The caption buttons Windows draws, at `k` times their size. */
const captionButtons = (k: number, height: number): string =>
  `<div class="caption" style="font-size:${10.5 * k}px;line-height:${height}px">${['&#xE921;', '&#xE922;', '&#xE8BB;']
    .map((icon) => `<i style="width:${46 * k}px">${icon}</i>`)
    .join('')}</div>`

/** A window of the app as it stands on a desktop, drawn `width` wide. */
const appWindow = (file: string, box: { width: number }, width: number, style: string): string => {
  const k = width / box.width
  return `<div class="window" style="width:${width}px;${style}"><img src="${pathToFileURL(file).href}">${captionButtons(k, TITLE_BAR * k)}</div>`
}

/** A text file in a plain editor that wraps its lines at the edge of the window. */
const textWindow = (text: string, style: string): string =>
  `<div class="window file" style="${style}"><header>三国演义.txt</header>${captionButtons(0.95, 50)}<pre>${text.split('\n').slice(0, 24).join('\n')}</pre></div>`

const ARROW = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h15M13 6l6 6-6 6"/></svg>`

const picture = (lang: string, css: string, title: string, sub: [string, string], windows: string): string => `<!doctype html>
<html lang="${lang}"><meta charset="utf-8">
<link rel="stylesheet" href="${pathToFileURL(FONTS).href}">
<style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 1920px; height: 1080px; overflow: hidden; position: relative; background: ${INK}; }
  h1 { position: absolute; left: 84px; top: 56px; color: ${CREAM}; white-space: nowrap; }
  .sub { position: absolute; left: 90px; top: 216px; color: #c3b8a6; white-space: nowrap; }
  .sub b { font-weight: inherit; padding: 0 .6em; opacity: .5; }
  .window { position: absolute; border-radius: 10px; overflow: hidden; background: #f6f3ea;
    box-shadow: 0 4px 10px rgba(0, 0, 0, .25), 0 30px 70px rgba(0, 0, 0, .45); }
  .window img { display: block; width: 100%; }
  .caption { position: absolute; top: 0; right: 0; display: flex; font-family: 'Segoe Fluent Icons'; }
  .caption i { font-style: normal; text-align: center; color: #3a3530; }
  .file { background: #fff; }
  .file header { font: 18px/50px 'Segoe UI', 'Microsoft YaHei UI', sans-serif; padding: 0 24px; color: #4c4c4c; background: #ececec; }
  .file pre { font: 25px/1.48 SimSun, NSimSun, monospace; padding: 22px 24px 0; color: #2e2e2e; white-space: pre-wrap; word-break: break-all; line-break: anywhere; }
  .arrow { position: absolute; width: 108px; height: 108px; border-radius: 50%; background: ${VERMILION}; color: #fff; display: grid; place-items: center;
    box-shadow: 0 6px 18px rgba(0, 0, 0, .4); }
  .arrow svg { width: 54px; height: 54px; }
  ${css}
</style>
<body><h1>${title}</h1><p class="sub">${sub[0]}<b>|</b>${sub[1]}</p>${windows}</body></html>`

const beforeAfter = (text: string, reader: string, box: { width: number }): string =>
  textWindow(text, 'left:84px;top:354px;width:566px;height:652px') +
  appWindow(reader, box, 1140, 'left:704px;top:300px') +
  `<div class="arrow" style="left:622px;top:626px">${ARROW}</div>`

/**
 * Draws a page as a picture of 3840×2160, through the app's own Chromium: in a session of its
 * own, since the app's windows may load no file: URL outside the app (main/file-guard.ts).
 */
async function draw(app: ElectronApplication, html: string, listing: Listing): Promise<void> {
  const source = join(WORK, `${listing}.html`)
  writeFileSync(source, html)
  const png = await app.evaluate(async ({ BrowserWindow }, source) => {
    const win = new BrowserWindow({ show: false, width: 800, height: 400, webPreferences: { offscreen: true, partition: 'store-shots' } })
    try {
      await win.loadFile(source)
      const dbg = win.webContents.debugger
      dbg.attach('1.3')
      await dbg.sendCommand('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 2, mobile: false })
      await win.webContents.executeJavaScript('document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode())))')
      await new Promise((r) => setTimeout(r, 800))
      // the headline and the line under it stay clear of the picture's right edge
      const right = (await win.webContents.executeJavaScript(
        "Math.max(...[...document.querySelectorAll('h1, .sub')].map((e) => { const r = document.createRange(); r.selectNodeContents(e); return r.getBoundingClientRect().right }))"
      )) as number
      if (right > 1920 - 60) throw new Error(`the headline runs to ${Math.round(right)} px of 1920`)
      const shot = (await dbg.sendCommand('Page.captureScreenshot', { format: 'png' })) as { data: string }
      dbg.detach()
      return shot.data
    } finally {
      win.destroy()
    }
  }, source)
  const bytes = Buffer.from(png, 'base64')
  const size = `${bytes.readUInt32BE(16)}×${bytes.readUInt32BE(20)}`
  if (size !== '3840×2160') throw new Error(`${listing}: ${size}`)
  writeFileSync(join(outDir(listing), '01-first.png'), bytes)
  console.log(listing, size, `${(bytes.length / 1e6).toFixed(1)} MB`)
}

// -------------------------------------------------------------------- the listings

async function taiwan(app: ElectronApplication, library: Page): Promise<void> {
  // 三顧茅廬, whose first page comes back from Simplified without a wrong character
  const original = await threeKingdoms('第三十八回：', '第四十一回：')
  const text = mainland(original)
  const book = { title: '三國演義', author: '羅貫中' }
  const reader = await openText(app, library, text, book, 'zh-TW', {}, { traditional: true, vertical: true })
  const file = await capture(app, reader, 'reader', TAIWAN_WINDOW, async () => {
    await readerReady(reader)
    await turnTo(reader, '玄德訪孔明兩次不遇', 'ArrowLeft')
    // a wrong character in the picture would speak against what it shows
    const shown = han(await shownText(reader))
    if (shown.length < 100 || !han(original).includes(shown)) throw new Error(`not the book's characters: ${shown}`)
    await wake(reader)
  })
  await draw(
    app,
    picture(
      'zh-TW',
      `h1 { font: 700 116px/1.2 'Folio Noto Serif TC'; letter-spacing: .02em; }
       .sub { font: 38px/1.4 'Folio Noto Sans TC', 'Microsoft JhengHei UI'; letter-spacing: .03em; }`,
      '繁體直排，簡體書也可以',
      ['EPUB、MOBI、AZW3、PDF、TXT 電子書閱讀器', '免費、沒有廣告，書和畫線都沒有數量上限'],
      beforeAfter(text, file, TAIWAN_WINDOW)
    ),
    'zh-TW'
  )
}

async function china(app: ElectronApplication, library: Page): Promise<void> {
  const text = mainland(await threeKingdoms('第一回：', '第四十一回：'))
  const reader = await openText(app, library, text, { title: '三国演义', author: '罗贯中' }, 'zh-CN', {}, {})
  const file = await capture(app, reader, 'reader', MAINLAND_WINDOW, async () => {
    await readerReady(reader)
    await turnTo(reader, '滚滚长江东逝水', 'ArrowRight')
    await wake(reader)
    // the chapters found in the file
    await reader.click('button[aria-label="目录"]')
    await reader.waitForTimeout(800)
    await reader.mouse.move(300, 500)
    await reader.waitForTimeout(400)
  })
  await draw(
    app,
    picture(
      'zh-CN',
      `h1 { font: 700 116px/1.2 'Folio Noto Serif SC'; letter-spacing: .02em; font-feature-settings: 'halt'; }
       h1 span { margin-right: .12em; }
       .sub { font: 38px/1.4 'Microsoft YaHei UI', sans-serif; letter-spacing: .03em; }`,
      '打开 TXT<span>，</span>像翻开一本书',
      ['EPUB、MOBI、AZW3、PDF、TXT 电子书阅读器', '免费、无广告，书和划线都没有数量上限'],
      beforeAfter(text, file, MAINLAND_WINDOW)
    ),
    'zh-CN'
  )
}

async function english(app: ElectronApplication, library: Page): Promise<void> {
  await library.locator('.empty-state h2').waitFor()
  const files = await showcaseFiles()
  await importAll(library, [files.pride, files.moby, files.holmes, files.eyre, files.gatsby, join(FIXTURES, 'alice.epub'), await meditationsEpub()])
  await library.evaluate(async () => {
    await window.folio.updateSettings({
      language: 'en',
      appearance: 'light',
      goals: { enabled: true, dailyMinutes: 30, yearlyBooks: 12 }
    })
    const { books } = await window.folio.getLibrary()
    const now = Date.now()
    const day = 86_400_000
    const shelves: [string, any][] = [
      ['Pride and Prejudice', { progress: 0.42, lastOpenedAt: now }],
      ['Sherlock Holmes', { progress: 0.63, lastOpenedAt: now - day }],
      ['Gatsby', { progress: 0.18, lastOpenedAt: now - 2 * day }],
      ['Alice', { progress: 0.8, lastOpenedAt: now - 3 * day }],
      ['Moby Dick', { title: 'Moby Dick', wantToRead: true }],
      ['Jane Eyre', { title: 'Jane Eyre', wantToRead: true }],
      ['Meditations', { wantToRead: true }]
    ]
    for (const [part, patch] of shelves) {
      const book = books.find((b) => b.title.includes(part))
      if (book) await window.folio.updateBook(book.id, patch)
    }
    await window.folio.createCollection('English novels', books.filter((b) => /Pride|Eyre|Alice/.test(b.title)).map((b) => b.id))
    await window.folio.createCollection('To reread', books.filter((b) => /Meditations|Gatsby/.test(b.title)).map((b) => b.id))
  })
  await library.click('nav >> text="Home"')
  const home = await capture(app, library, 'library', { width: 1240, height: 800 }, async () => {
    await library.mouse.move(1000, 22)
    await library.waitForTimeout(1000)
  })
  writeFileSync(join(outDir('en-US'), '02-library.png'), readFileSync(home))

  const reader = await openReader(app, library, 'Pride and Prejudice')
  const file = await capture(app, reader, 'reader', ENGLISH_WINDOW, async () => {
    await readerReady(reader)
    await reader.click('button[aria-label="Table of contents"]')
    await reader.click('.toc-row:has-text("CHAPTER XIV") >> nth=0')
    await reader.waitForTimeout(1500)
    // Mr. Collins, a book in his hand, "protested that he never read novels"
    await turnTo(reader, 'turning away Richard', 'ArrowRight')
    await wake(reader)
  })
  await draw(
    app,
    picture(
      'en',
      `h1 { font: 700 108px/1.2 'Folio Source Serif', Georgia; letter-spacing: -.01em; }
       .sub { font: 40px/1.4 'Segoe UI', sans-serif; top: 208px; }`,
      'E-books that read like real books',
      ['EPUB, MOBI, AZW3, PDF and TXT', 'Free: no limits, no ads, no account'],
      appWindow(file, ENGLISH_WINDOW, 1752, 'left:84px;top:318px')
    ),
    'en-US'
  )
}

async function main(): Promise<void> {
  const asked = LISTINGS.filter((l) => process.argv.includes(l))
  const make = { 'zh-TW': taiwan, 'zh-CN': china, 'en-US': english }
  for (const listing of asked.length ? asked : LISTINGS) {
    const { app, library } = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
    try {
      await make[listing](app, library)
    } finally {
      await app.close()
    }
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
