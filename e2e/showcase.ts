// The library the README and Microsoft Store screenshots show: classics from Project
// Gutenberg in English and Chinese (public domain), a LibriVox recording, and a PDF typeset
// here from a public-domain translation; and, for two shots of the reader, a comic and a
// book with notes. The books are downloaded once into .cache/showcase (not committed); see
// e2e/fixtures/README.md for their sources.
import type { ElectronApplication, Locator, Page } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs'
import JSZip from 'jszip'
import { tmpdir } from 'os'
import { join } from 'path'
import { DICTIONARY_FILES } from '../src/shared/dictionary'
import { serveRelease, writeReleaseFile } from './dictionary-fixture'
import { FIXTURES, ROOT } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */
export const SHOWCASE = join(ROOT, '.cache', 'showcase')

/** Where the Microsoft Store's pictures go, a folder for each listing, and the windows they show. */
export const STORE_SHOTS = join(ROOT, 'release', 'store-screenshots-1.10')

/** Project Gutenberg ebook numbers. */
const GUTENBERG = {
  pride: 1342, // Pride and Prejudice, Jane Austen
  frankenstein: 84, // Frankenstein, Mary Shelley
  moby: 2701, // Moby Dick, Herman Melville
  holmes: 1661, // The Adventures of Sherlock Holmes, Arthur Conan Doyle
  eyre: 1260, // Jane Eyre, Charlotte Brontë
  gatsby: 64317, // The Great Gatsby, F. Scott Fitzgerald
  wuthering: 768, // Wuthering Heights, Emily Brontë
  hongloumeng: 24264, // 紅樓夢, 曹雪芹
  sanguo: 23950, // 三國志演義, 羅貫中
  shuihu: 23863, // 水滸傳, 施耐庵
  lunyu: 23839, // 論語, 孔子
  fusheng: 25192, // 浮生六記, 沈復
  nahan: 27166, // 吶喊, 魯迅
  artofwar: 132 // The Art of War, Sun Tzu, tr. Lionel Giles: typeset as the PDF
} as const

/** LibriVox's recording of The Secret Garden (Frances Hodgson Burnett). */
const LIBRIVOX_ID = 56

async function download(urls: string[], file: string): Promise<void> {
  if (existsSync(file)) return
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(90_000) })
      if (!res.ok) {
        console.warn(`${url} answered ${res.status}`)
        continue
      }
      writeFileSync(file, Buffer.from(await res.arrayBuffer()))
      console.log('downloaded', url)
      return
    } catch (err) {
      console.warn(`${url} failed`, err)
    }
  }
  throw new Error(`could not download ${file}`)
}

/** Downloads the showcase's books (once) and returns their paths, by key. */
export async function showcaseFiles(): Promise<Record<keyof typeof GUTENBERG, string>> {
  mkdirSync(SHOWCASE, { recursive: true })
  const files = {} as Record<keyof typeof GUTENBERG, string>
  for (const [key, id] of Object.entries(GUTENBERG) as [keyof typeof GUTENBERG, number][]) {
    const file = join(SHOWCASE, `${id}.epub`)
    await download(
      [`https://www.gutenberg.org/ebooks/${id}.epub3.images`, `https://gutenberg.pglaf.org/cache/epub/${id}/pg${id}-images-3.epub`],
      file
    )
    files[key] = file
  }
  return files
}

/**
 * Little Nemo in Slumberland, four Sunday pages of 1905 and 1906 (Winsor McCay, d. 1934:
 * public domain), from Wikimedia Commons, as a comic file (CBZ): the comic of the screenshots.
 * The pages are chosen: others of those years, and most after, draw peoples as the
 * caricatures of their time.
 */
const NEMO_PAGES = ['1905-10-15', '1905-12-31', '1906-10-21', '1906-12-30']
const NEMO_WIDTH = 1100

export async function littleNemoCbz(): Promise<string> {
  mkdirSync(SHOWCASE, { recursive: true })
  const file = join(SHOWCASE, 'Little Nemo in Slumberland.cbz')
  if (existsSync(file)) return file
  const zip = new JSZip()
  for (const date of NEMO_PAGES) {
    const jpg = join(SHOWCASE, `little-nemo-${date}.jpg`)
    await download([`https://commons.wikimedia.org/wiki/Special:FilePath/Little%20Nemo%20${date}.jpg?width=${NEMO_WIDTH}`], jpg)
    zip.file(`${date}.jpg`, readFileSync(jpg), { compression: 'STORE' })
  }
  zip.file(
    'ComicInfo.xml',
    '<?xml version="1.0" encoding="utf-8"?>\n<ComicInfo><Title>Little Nemo in Slumberland</Title><Writer>Winsor McCay</Writer><LanguageISO>en</LanguageISO></ComicInfo>\n'
  )
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}

/**
 * Meditations (Marcus Aurelius, tr. George Long) as Standard Ebooks makes it (its work
 * dedicated to the public domain): a book with notes, for the screenshot of one. Its
 * download page answers with a page that refreshes to the file.
 */
export async function meditationsEpub(): Promise<string> {
  mkdirSync(SHOWCASE, { recursive: true })
  const file = join(SHOWCASE, 'meditations.epub')
  if (existsSync(file)) return file
  const site = 'https://standardebooks.org'
  const start = `${site}/ebooks/marcus-aurelius/meditations/george-long/downloads/marcus-aurelius_meditations_george-long.epub?source=download`
  const first = await fetch(start, { signal: AbortSignal.timeout(60_000) })
  let bytes = Buffer.from(await first.arrayBuffer())
  if (bytes.subarray(0, 2).toString('latin1') !== 'PK') {
    const next = /http-equiv="refresh"[^>]*url=([^"]+)"/.exec(bytes.toString('utf8'))?.[1]
    if (!next) throw new Error('no link to the file on the download page')
    const res = await fetch(new URL(next.replace(/&amp;/g, '&'), site), { signal: AbortSignal.timeout(90_000) })
    bytes = Buffer.from(await res.arrayBuffer())
  }
  if (bytes.subarray(0, 2).toString('latin1') !== 'PK') throw new Error('the download is not an EPUB')
  writeFileSync(file, bytes)
  return file
}

/** A copy of an EPUB, one of its files changed, under this name. */
async function correctedEpub(source: string, part: string, correct: (xhtml: string) => string, name: string): Promise<string> {
  const zip = await JSZip.loadAsync(readFileSync(source))
  const path = Object.keys(zip.files).find((n) => n.endsWith(part))!
  zip.file(path, correct(await zip.file(path)!.async('string')))
  const file = join(SHOWCASE, name)
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
  return file
}

/** 《西遊記》 from Project Gutenberg, a colon its transcriber typed twice on the first page put right. */
export const journeyEpub = (): Promise<string> =>
  correctedEpub(join(FIXTURES, 'xiyouji.epub'), '0-0.txt.xhtml', (text) => text.replace('邵康節曰：：', '邵康節曰：'), 'journey.epub')

/**
 * 《論語》 from Project Gutenberg without what its transcriber added: the number before each
 * passage, and a note in English above the first chapter. One closing quotation mark it lacks
 * is put back.
 */
export const analectsEpub = async (): Promise<string> =>
  correctedEpub(
    (await showcaseFiles()).lunyu,
    '0-0.txt.xhtml',
    (text) =>
      text
        .replace(/<p id="id0000[01]"[^>]*>.*?<\/p>\s*/gs, '')
        .replace(/(<p id="id\d+">)\d+\. /g, '$1')
        .replace('抑與之與？子貢曰', '抑與之與？」子貢曰'),
    'analects.epub'
  )

/** The Art of War, chapters I–XIII, as the body of an HTML page. */
async function artOfWarHtml(epub: string): Promise<string> {
  const zip = await JSZip.loadAsync(readFileSync(epub))
  const names = Object.keys(zip.files).filter((n) => /_132-h-(\d+)\.htm\.xhtml$/.test(n))
  const chapters: { n: number; html: string }[] = []
  for (const name of names) {
    const xhtml = await zip.file(name)!.async('string')
    // a chapter's heading: <h2><a id="chap09"/>Chapter I. LAYING PLANS
    if (!/<h2>(?:<a [^>]*\/>)?\s*Chapter [IVX]+\./.test(xhtml)) continue
    const body = xhtml.slice(xhtml.indexOf('>', xhtml.indexOf('<body')) + 1, xhtml.lastIndexOf('</body>'))
    chapters.push({
      n: Number(/_132-h-(\d+)\./.exec(name)![1]),
      html: body.replace(/<img[^>]*>/g, '').replace(/<a [^>]*\/>/g, '').replace(/<a [^>]*>(.*?)<\/a>/gs, '$1').replace(/ id="[^"]*"/g, '')
    })
  }
  return chapters
    .sort((a, b) => a.n - b.n)
    .map((c) => `<section class="chapter">${c.html}</section>`)
    .join('\n')
}

function artOfWarPage(chapters: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>The Art of War</title>
<style>
  @page { size: 148mm 210mm; margin: 17mm 16mm 19mm; }
  body { font: 10.5pt/1.5 Georgia, serif; color: #1c1b1a; }
  .title-page { height: 170mm; display: flex; flex-direction: column; justify-content: center; text-align: center; break-after: page; }
  .title-page h1 { font-size: 26pt; font-weight: normal; letter-spacing: 0.04em; margin: 0 0 5mm; }
  .title-page .by { font-size: 13pt; margin: 0 0 18mm; }
  .title-page p { margin: 0 0 2mm; color: #555; text-indent: 0; text-align: center; }
  .chapter { break-before: page; }
  h2 { font-size: 13pt; font-weight: normal; text-align: center; letter-spacing: 0.05em; margin: 6mm 0 8mm; }
  p { margin: 0 0 2.2mm; text-align: justify; hyphens: auto; }
</style></head><body>
<section class="title-page">
  <h1>The Art of War</h1>
  <p class="by">Sun Tzŭ</p>
  <p>Translated from the Chinese by Lionel Giles</p>
  <p>London, 1910</p>
</section>
${chapters}
</body></html>`
}

/** Typesets The Art of War as a PDF with Chromium's printer, in the app under test (once). */
export async function artOfWarPdf(app: ElectronApplication, epub: string): Promise<string> {
  const file = join(SHOWCASE, 'The Art of War.pdf')
  if (existsSync(file)) return file
  const html = artOfWarPage(await artOfWarHtml(epub))
  const base64 = await app.evaluate(async ({ BrowserWindow }, page) => {
    const win = new BrowserWindow({ show: false, webPreferences: { javascript: false } })
    await win.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(page).toString('base64')}`)
    const pdf = await win.webContents.printToPDF({
      preferCSSPageSize: true,
      printBackground: true,
      generateDocumentOutline: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: '<div style="width:100%;text-align:center;font:7.5pt Georgia,serif;color:#777"><span class="pageNumber"></span></div>'
    })
    win.destroy()
    return pdf.toString('base64')
  }, html)
  writeFileSync(file, Buffer.from(base64, 'base64'))
  return file
}

/**
 * Hands out the real dictionaries, as `npm run dictionaries` built them, from this PC in place
 * of GitHub's release: `env` is for the app to be started with, and the app then downloads,
 * checks and keeps them as it does a reader's.
 */
export async function serveDictionaries(): Promise<{ env: Record<string, string>; close: () => Promise<void> }> {
  const packed = new Map<string, Buffer>()
  for (const { file } of DICTIONARY_FILES) {
    const path = join(ROOT, 'release', 'dictionaries', file)
    if (existsSync(path)) packed.set(file, readFileSync(path))
  }
  const release = await serveRelease(packed)
  const described = writeReleaseFile(join(mkdtempSync(join(tmpdir(), 'pagewell-dictionaries-')), 'release.json'), release.address)
  return { env: { PAGEWELL_DICTIONARIES: described }, close: release.close }
}

/** Downloads both dictionaries in an app started with serveDictionaries' `env`. */
export async function keepDictionaries(library: Page): Promise<void> {
  for (const id of ['zh', 'en'] as const) await library.evaluate((id) => window.folio.downloadDictionary(id), id)
  const missing = await library.evaluate(async () => (await window.folio.getDictionaries()).filter((d) => !d.installed).map((d) => d.id))
  if (missing.length) throw new Error(`no dictionary ${missing.join(', ')}: build them first, with npm run dictionaries`)
}

/** Goes to a line of the book, and finds the middle of a word of it in the window. */
export async function wordAt(page: Page, line: string, word: string): Promise<{ x: number; y: number }> {
  await page.evaluate(async (line) => {
    const engine = (window as any).__folioReader.getEngine()
    const found: any[] = []
    await engine.search(line, (results: any[]) => void found.splice(0, found.length, ...results), new AbortController().signal)
    if (!found.length) throw new Error(`not in the book: ${line}`)
    await engine.goTo(found[0].location)
  }, line)
  await page.waitForTimeout(1500)
  const at = await page.evaluate(
    ({ line, word }) => {
      // the page holds soft hyphens and joiners the reader put in
      const [whole, part] = [line, word].map((text) => new RegExp([...text].join('[\\u00ad\\u200b\\u2060]*')))
      for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
        const doc = frame.contentDocument!
        const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
          const match = whole.exec(node.data)
          if (!match) continue
          const inner = part.exec(match[0])!
          const range = doc.createRange()
          range.setStart(node, match.index + inner.index)
          range.setEnd(node, match.index + inner.index + inner[0].length)
          const box = range.getBoundingClientRect()
          const { left, top } = frame.getBoundingClientRect()
          return { x: left + box.left + box.width / 2, y: top + box.top + box.height / 2 }
        }
      }
      return null
    },
    { line, word }
  )
  if (!at) throw new Error(`not on the page: ${line}`)
  return at
}

/** Look up (查字典), in the menu of a selection. */
export const lookUpCommand = (page: Page): Locator => page.locator('.sel-actions button', { hasText: /^(查字典|查词典|Look up)$/ })

/** Checks that the word is what a double-click selected. */
export async function selectedWord(page: Page, word: string): Promise<void> {
  await page.waitForSelector('.selection-menu')
  const selected = await page.evaluate(() => (window as any).__folioReader.useReader.getState().selection?.text)
  if (selected !== word) throw new Error(`selected ${selected}, not ${word}`)
}

/** Goes to a line of the book, double-clicks a word of it, and looks the word up. */
export async function lookUp(page: Page, line: string, word: string): Promise<void> {
  const { x, y } = await wordAt(page, line, word)
  await page.mouse.dblclick(x, y)
  await selectedWord(page, word)
  await lookUpCommand(page).click()
  await page.waitForSelector('.dict-body')
  await page.waitForTimeout(900)
}

/**
 * Scrolls an entry back by the part of a line its head covers, as a reader would to read the
 * line, and checks that every line shown is shown whole, and the sense marked as the line being
 * read too.
 */
export async function wholeEntryLines(page: Page): Promise<void> {
  const cut = await page.evaluate(async () => {
    const body = document.querySelector('.dict-body')!
    const measure = document.createRange()
    let cut: string[] = []
    for (let tries = 0; tries < 2; tries++) {
      const head = document.querySelector('.dict-head')!.getBoundingClientRect().bottom
      const foot = body.getBoundingClientRect().bottom
      cut = []
      let back = 0
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        if (node.parentElement!.closest('.dict-head')) continue
        measure.selectNodeContents(node)
        for (const line of measure.getClientRects()) {
          // (a line's box has some 5 px of room above its letters, and 2 below)
          const hidden = body.scrollTop > 0 && line.top < head - 1 && line.bottom > head + 2
          if (hidden) back = Math.max(back, head - line.top)
          if (hidden || (line.top < foot - 5 && line.bottom > foot + 2)) cut.push(node.data)
        }
      }
      if (!back) break
      body.scrollTop -= Math.ceil(back) + 1
      await new Promise((done) => setTimeout(done, 300))
    }
    const here = body.querySelector('.dict-sense.here')
    if (here && here.getBoundingClientRect().bottom > body.getBoundingClientRect().bottom - 4) cut.push(here.textContent!)
    return cut
  })
  if (cut.length) throw new Error(`the entry's lines are cut: ${cut.join(' / ')}`)
}

/** Imports files and waits until each has its title, author and cover. */
export async function importAll(library: Page, paths: string[]): Promise<void> {
  const before = await library.evaluate(async () => (await window.folio.getLibrary()).books.length)
  await library.evaluate((p) => window.folio.importFiles(p), paths)
  await metadataReady(library, before + paths.length)
}

/** Waits until the library holds `count` books, each with its title, author and cover. */
async function metadataReady(library: Page, count: number): Promise<void> {
  const deadline = Date.now() + 180_000
  for (;;) {
    const done = await library.evaluate(
      async (n) => {
        const { books } = await window.folio.getLibrary()
        return books.length >= n && books.every((b) => b.metadataReady)
      },
      count
    )
    if (done) return
    if (Date.now() > deadline) throw new Error('metadata extraction timed out')
    await library.waitForTimeout(400)
  }
}

/** LibriVox's catalogue entry for the recording, as Free audiobooks would get it. */
async function librivoxRecording(): Promise<{ title: string; author: string; coverUrl?: string; tracks: { title: string; url: string; duration?: number }[] }> {
  const cache = join(SHOWCASE, `librivox-${LIBRIVOX_ID}.json`)
  if (!existsSync(cache)) {
    const res = await fetch(`https://librivox.org/api/feed/audiobooks/?id=${LIBRIVOX_ID}&format=json&extended=1&coverart=1`, {
      signal: AbortSignal.timeout(60_000)
    })
    writeFileSync(cache, await res.text())
  }
  const book = JSON.parse(readFileSync(cache, 'utf8')).books[0]
  return {
    title: book.title,
    author: (book.authors ?? []).map((a: { first_name?: string; last_name?: string }) => `${a.first_name ?? ''} ${a.last_name ?? ''}`.trim()).join(', '),
    coverUrl: book.coverart_jpg || book.coverart_thumbnail,
    tracks: (book.sections ?? []).map((s: { title: string; listen_url: string; playtime?: string }) => ({
      title: s.title,
      url: s.listen_url,
      duration: Number(s.playtime) || undefined
    }))
  }
}

const DAY = 86_400_000

/**
 * Imports the files as a reader adds books, over months, the first ones longest ago (the
 * date added is the main process's clock at import, so it is set back for each book).
 */
async function importOverTime(app: ElectronApplication, library: Page, paths: string[]): Promise<void> {
  const now = Date.now()
  try {
    for (const [i, path] of paths.entries()) {
      const addedAt = now - (paths.length - i) * 11 * DAY
      await app.evaluate((_electron, at) => {
        const clock = globalThis as unknown as { realNow?: () => number }
        clock.realNow ??= Date.now
        const offset = clock.realNow() - at
        Date.now = () => clock.realNow!() - offset
      }, addedAt)
      await library.evaluate((p) => window.folio.importFiles(p), [path])
    }
  } finally {
    await app.evaluate(() => {
      const clock = globalThis as unknown as { realNow?: () => number }
      if (clock.realNow) Date.now = clock.realNow
    })
  }
  await metadataReady(library, paths.length)
}

/**
 * Fills a fresh library with the showcase: books in progress, to read and finished this
 * year, two collections, the audiobook and the PDF, and some reading today.
 */
export async function stageShowcase(app: ElectronApplication, library: Page): Promise<void> {
  const files = await showcaseFiles()
  const pdf = await artOfWarPdf(app, files.artofwar)
  const { artofwar: _skip, ...books } = { ...files, lunyu: await analectsEpub() }
  await importOverTime(app, library, [...Object.values(books), join(FIXTURES, 'alice.epub'), await journeyEpub(), pdf])
  const recording = await librivoxRecording()
  await library.evaluate(
    (r) => window.folio.storeGet({ kind: 'audiobook', source: 'librivox:56', title: r.title, author: r.author, coverUrl: r.coverUrl, tracks: r.tracks }),
    recording
  )
  await stageShelves(library)
}

/**
 * Progress, want to read, finished and the books' titles; the collections and reading today
 * on the first call only. Called again before each language's Home, so every set shows the
 * same shelves (opening a book for a shot moves it up and changes its progress).
 */
export async function stageShelves(library: Page, first = true): Promise<void> {
  const now = Date.now()
  const year = new Date(now).getFullYear()
  const finishedOn = (month: number): number => new Date(year, month, 14).getTime()
  // by a part of the title, as the books' own metadata names them
  const patches: [string, Record<string, unknown>][] = [
    // Project Gutenberg's own titles, as a reader would shelve them
    ['Moby Dick', { title: 'Moby Dick' }],
    ['Jane Eyre', { title: 'Jane Eyre' }],
    ['Frankenstein', { title: 'Frankenstein' }],
    ['Secret Garden', { title: 'The Secret Garden' }],
    ['The Art of War', { author: 'Sun Tzŭ' }],
    ['Pride and Prejudice', { progress: 0.42, lastOpenedAt: now }],
    ['紅樓夢', { progress: 0.18, lastOpenedAt: now - DAY }],
    ['西遊記', { progress: 0.07, lastOpenedAt: now - 3 * DAY }],
    ['Sherlock Holmes', { progress: 0.63, lastOpenedAt: now - 5 * DAY }],
    ['The Art of War', { progress: 0.21, lastOpenedAt: now - 6 * DAY }],
    ['Moby Dick', { wantToRead: true }],
    ['水滸傳', { wantToRead: true }],
    ['Jane Eyre', { wantToRead: true }],
    ['三國志演義', { wantToRead: true }],
    ['Frankenstein', { finished: true, finishedAt: finishedOn(2), progress: 1, lastOpenedAt: finishedOn(2) }],
    ['論語', { finished: true, finishedAt: finishedOn(5), progress: 1, lastOpenedAt: finishedOn(5) }],
    ["Alice's Adventures", { finished: true, finishedAt: finishedOn(8), progress: 1, lastOpenedAt: finishedOn(8) }],
    ['The Great Gatsby', { finished: true, finishedAt: finishedOn(9), progress: 1, lastOpenedAt: finishedOn(9) }],
    ['吶喊', { finished: true, finishedAt: finishedOn(10), progress: 1, lastOpenedAt: finishedOn(10) }]
  ]
  const collections: [string, string[]][] = [
    ['經典名著', ['紅樓夢', '西遊記', '三國志演義', '水滸傳', '論語', '浮生六記', '吶喊']],
    ['英國小說', ['Pride and Prejudice', 'Jane Eyre', 'Wuthering Heights', 'Frankenstein']]
  ]
  await library.evaluate(
    async ({ patches, collections, first }) => {
      // (no named helper functions in here: tsx would inject __name into the page)
      const { books } = await window.folio.getLibrary()
      for (const [part, patch] of patches) {
        const book = books.find((b) => b.title.includes(part))
        if (book) await window.folio.updateBook(book.id, patch)
      }
      if (!first) return
      for (const [name, parts] of collections) {
        const ids = parts.map((part) => books.find((b) => b.title.includes(part))?.id).filter((x): x is string => !!x)
        await window.folio.createCollection(name, ids)
      }
      const reading = books.find((b) => b.title.includes('Pride and Prejudice'))
      for (let i = 0; i < 22; i++) window.folio.addReadingTime(60, reading?.id)
      await window.folio.updateSettings({
        appearance: 'light',
        language: 'zh-TW',
        goals: { enabled: true, dailyMinutes: 30, yearlyBooks: 12 }
      })
    },
    { patches, collections, first }
  )
}
