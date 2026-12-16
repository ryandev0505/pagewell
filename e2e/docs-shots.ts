// Screenshots for the README: `npx tsx e2e/docs-shots.ts`
// (`--zh-CN` takes only the Simplified Chinese ones, `--chinese` those and the Traditional
// ones of the same book, `--books` only the comic and the note, `--dictionary` only the three
// of a word looked up, `--read-aloud` only the three of reading aloud, `--free-books` only
// Free books; `--no-search` leaves the search shot as it is). The words are looked up in the
// dictionaries themselves: build them first, with `npm run dictionaries`.
//
// `--store` takes the windows the Store's pictures frame (store-shots.ts), into
// release/store-screenshots-1.10/sources: at 2.5×, the reader's windows smaller, so that
// their text is easy to read in a picture.
//
// Each is taken with the settings a new reader has (the white page, As published), except
// those that show a setting: rice paper, vertical text, the dark library.
//
// The windows are drawn off screen (PAGEWELL_HIDDEN=1), so taking the screenshots never
// gets in the way of someone using the computer, and captured at 1.5× through the
// DevTools protocol, as on a display scaled to 150%. The window paints its own paper,
// so the shot is the window as it looks on screen, except for the Windows caption
// buttons, which Windows draws.
import type { CDPSession, ElectronApplication, Page } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { FIXTURES, launchApp, openReader, ROOT } from './launch'
import { analectsEpub, importAll, journeyEpub, littleNemoCbz, meditationsEpub, serveDictionaries, showcaseFiles, stageShelves, stageShowcase, STORE_SHOTS } from './showcase'

const STORE = process.argv.includes('--store')
// (PAGEWELL_SHOT_DIR names another folder, to look at new shots before they replace the old)
const DOCS = process.env.PAGEWELL_SHOT_DIR ?? (STORE ? join(STORE_SHOTS, 'sources') : join(ROOT, 'docs', 'screenshots'))
const SCALE = STORE ? 2.5 : 1.5
const LIBRARY = { width: 1240, height: 800 }
const READER = STORE ? { width: 1160, height: 720 } : { width: 1240, height: 820 }
/** A comic's two pages fill this one. */
const COMIC = { width: 1240, height: 900 }
/** Two shelves of Free books, each ending in a whole cover. */
const FREE_BOOKS = { width: 1156, height: 772 }
const AUDIO = { width: 420, height: 700 }

/* eslint-disable @typescript-eslint/no-explicit-any */
type Kind = 'library' | 'reader' | 'audio'

/**
 * One DevTools session per window: the 1.5× scale is set in it, and the shot taken through
 * it (Playwright's page.screenshot draws at 1× whatever the session says, lessons 66).
 */
const sessions = new WeakMap<Page, { cdp: CDPSession; box: { width: number; height: number } }>()

/** Gives a window its size, and its page the 1.5× pixels of a display scaled to 150%. */
async function size(app: ElectronApplication, page: Page, kind: Kind, box: { width: number; height: number }): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, { k, width, height }) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes(`window=${k}`))!
      win.setBounds({ x: 60, y: 40, width, height })
    },
    { k: kind, ...box }
  )
  const cdp = sessions.get(page)?.cdp ?? (await page.context().newCDPSession(page))
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...box, deviceScaleFactor: SCALE, mobile: false })
  sessions.set(page, { cdp, box })
  await page.waitForTimeout(600)
}

/** Run in a reader window: its book's pages are counted (a PDF's and a comic's are as they are). */
const counted = (): boolean => {
  const engine = (window as any).__folioReader.getEngine()
  return !engine?.estimator || !!engine.opts?.fixedLayout || !!engine.estimator.complete
}

async function shot(page: Page, name: string): Promise<void> {
  // in the library, the pointer in the title bar, so no item in the navigation pane is hovered
  if (page.url().includes('window=library')) await page.mouse.move(1000, 22)
  // a book's page numbers are estimates until its pages are counted, which the reader does
  // only while the page is still: wait for the count, so the footer shows the real ones
  if (page.url().includes('window=reader') && !(await page.evaluate(counted))) {
    await page.waitForFunction(counted, null, { polling: 500, timeout: 180_000 })
    // the toolbar faded meanwhile
    await wake(page)
  }
  await page.waitForTimeout(300)
  const session = sessions.get(page)
  if (!session) throw new Error(`${name}: size() the window first`)
  const { data } = await session.cdp.send('Page.captureScreenshot', { format: 'png' })
  const png = Buffer.from(data, 'base64')
  // the PNG header gives the size: check it is the 1.5× one
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)]
  const want = [Math.round(session.box.width * SCALE), Math.round(session.box.height * SCALE)]
  if (width !== want[0] || height !== want[1]) throw new Error(`${name}: ${width}×${height}, not ${want[0]}×${want[1]}`)
  writeFileSync(join(DOCS, `${name}.png`), png)
  console.log('shot', name, `${width}×${height}`)
}

/** Waits for the book to be laid out again in vertical lines. */
async function waitVertical(page: Page): Promise<void> {
  await page.waitForFunction(() => document.querySelector('.reader-viewport iframe') && (window as any).__folioReader.useReader.getState().status === 'ready', null, { timeout: 30_000 })
  await page.waitForTimeout(2500)
}

/** Turns a page on and back, so the "Back to page N" a jump leaves isn't in the shot. */
async function settleJump(page: Page): Promise<void> {
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(700)
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(900)
}

async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
  await page.waitForTimeout(1500)
}

/**
 * Shows the reader's toolbar and the chapter in the footer, which fade while reading: the
 * pointer at the top of the window, between the book's title and the buttons.
 */
async function wake(page: Page): Promise<void> {
  await page.mouse.move(620, 60)
  await page.mouse.move(640, 50)
  await page.waitForTimeout(400)
}

/** move off a toolbar button just clicked, so its tooltip isn't in the shot */
async function rest(page: Page): Promise<void> {
  await page.mouse.move(300, 640)
  await page.waitForTimeout(400)
}

/** Selects a sentence on the page shown, as a reader would, and waits for the selection menu. */
async function selectText(page: Page): Promise<void> {
  let problem = 'no chapter frame'
  for (let i = 0; i < 10; i++) {
    // the page shown, not the frames of the background pagination
    const shown = await (await page.$('.reader-viewport iframe'))?.contentFrame()
    if (shown) {
      problem = await shown
        .evaluate(() => {
          const viewer = window.parent.document.querySelector('.reader-viewport')!.getBoundingClientRect()
          // the frame is as wide as the whole chapter, so measure against the viewer
          const frameLeft = window.frameElement!.getBoundingClientRect().left
          // a paragraph on the page shown that opens with a sentence of plain text (not with
          // a drop cap): the sentence ends with . ! or ?, and a closing quotation mark
          const sentenceEnd = /[.!?][”’]?(?=\s|$)/g
          const p = [...document.querySelectorAll('p')].find((el) => {
            const r = el.getBoundingClientRect()
            const first = el.firstChild
            const shownAt = frameLeft + r.left
            if (first?.nodeType !== Node.TEXT_NODE || shownAt < viewer.left || shownAt >= viewer.right - 100 || r.top <= 0) return false
            sentenceEnd.lastIndex = 30
            const end = sentenceEnd.exec((first as Text).data)
            return !!end && end.index < 220
          })
          if (!p) return 'no paragraph on the page opens with a sentence'
          const node = p.firstChild as Text
          const start = node.data.length - node.data.trimStart().length
          sentenceEnd.lastIndex = 30
          const end = sentenceEnd.exec(node.data)!
          const range = document.createRange()
          range.setStart(node, start)
          range.setEnd(node, end.index + end[0].length)
          window.getSelection()!.removeAllRanges()
          window.getSelection()!.addRange(range)
          document.dispatchEvent(new Event('selectionchange'))
          return ''
        })
        .catch((e: Error) => e.message)
    }
    await page.waitForTimeout(600)
    if (await page.locator('.selection-menu').count()) return
  }
  throw new Error(`selectText: no selection menu (${problem})`)
}

/** Marks the selection in one of the menu's colours, and checks the mark was made. */
async function mark(page: Page, color: number): Promise<void> {
  const count = (): Promise<number> => page.evaluate(() => (window as any).__folioReader.useReader.getState().data.annotations.length)
  const before = await count()
  await page.click(`.sel-color >> nth=${color}`)
  await page.waitForTimeout(400)
  if ((await count()) !== before + 1) throw new Error(`mark: still ${before} marks`)
}

/** Waits for the catalogue covers under `scope` to load, and says if any did not. */
async function coversIn(page: Page, scope: string): Promise<void> {
  const selector = `${scope} .store-tile img`
  await page
    .waitForFunction((sel) => [...document.querySelectorAll(sel)].every((img) => (img as HTMLImageElement).complete), selector, { timeout: 60_000 })
    .catch(() => undefined)
  const broken = await page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((img) => !(img as HTMLImageElement).naturalWidth).length, selector)
  if (broken) console.warn(`${scope}: ${broken} covers did not load`)
}

/**
 * On to a spread without a question mark in ASCII: Project Gutenberg's 西遊記 has one for
 * each character its transcriber's computer lacked, which reads as a fault of Pagewell's. Nor
 * with a character past the first 65,536 (𫘧, 𫘝), which the built-in faces lack.
 * (In vertical lines the next page is to the left.)
 */
async function wholeText(page: Page, next = 'ArrowRight'): Promise<void> {
  for (let i = 0; i < 10; i++) {
    const gaps = await page.evaluate(() => {
      const view = document.querySelector('.reader-viewport')!.getBoundingClientRect()
      let count = 0
      for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
        const at = frame.getBoundingClientRect()
        const doc = frame.contentDocument!
        const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
        const range = doc.createRange()
        for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
          for (const { index, 0: character } of node.data.matchAll(/[?\u{20000}-\u{3ffff}]/gu)) {
            range.setStart(node, index)
            range.setEnd(node, index + character.length)
            const box = range.getBoundingClientRect()
            const shown =
              at.left + box.left >= view.left && at.left + box.right <= view.right && at.top + box.top >= view.top && at.top + box.bottom <= view.bottom
            if (shown) count++
          }
        }
      }
      return count
    })
    if (!gaps) return
    await page.keyboard.press(next)
    await page.waitForTimeout(900)
  }
  throw new Error('wholeText: a character missing on every spread')
}

/** Turns pages, from the one shown, until these words are on the spread. */
async function turnToWords(page: Page, words: string): Promise<void> {
  for (let i = 0; i < 6; i++) {
    const text: string = await page.evaluate(() => (window as any).__folioReader.getEngine().visibleText())
    if (text.replace(/\s+/g, ' ').includes(words)) return
    await page.keyboard.press('ArrowRight')
    await page.waitForTimeout(900)
  }
  throw new Error(`no spread with "${words}"`)
}

/**
 * Windows' own voices, as a PC set to each language has them. The shots read with the
 * silent voice of the reader's test hook under these names: the real ones would speak.
 */
const VOICES = {
  'zh-TW': [
    { id: 'hanhan', name: 'Microsoft Hanhan - Chinese (Traditional, Taiwan)', lang: 'zh-TW', isDefault: true },
    { id: 'yating', name: 'Microsoft Yating - Chinese (Traditional, Taiwan)', lang: 'zh-TW' },
    { id: 'zhiwei', name: 'Microsoft Zhiwei - Chinese (Traditional, Taiwan)', lang: 'zh-TW' }
  ],
  en: [
    { id: 'david', name: 'Microsoft David - English (United States)', lang: 'en-US', isDefault: true },
    { id: 'zira', name: 'Microsoft Zira - English (United States)', lang: 'en-US' },
    { id: 'mark', name: 'Microsoft Mark - English (United States)', lang: 'en-US' }
  ],
  'zh-CN': [
    { id: 'huihui', name: 'Microsoft Huihui - Chinese (Simplified, PRC)', lang: 'zh-CN', isDefault: true },
    { id: 'kangkang', name: 'Microsoft Kangkang - Chinese (Simplified, PRC)', lang: 'zh-CN' },
    { id: 'yaoyao', name: 'Microsoft Yaoyao - Chinese (Simplified, PRC)', lang: 'zh-CN' }
  ]
} as const

/** The read-aloud bar's labels in each language of the interface. */
const READ_ALOUD_LABELS = {
  'zh-TW': { next: '下一句', sleep: '睡眠計時器', minutes: '30 分鐘' },
  en: { next: 'Next sentence', sleep: 'Sleep timer', minutes: '30 minutes' },
  'zh-CN': { next: '下一句', sleep: '定时关闭', minutes: '30 分钟' }
} as const

/**
 * Reads aloud from the page in view (聽書): the sentence being read marked on the page, and
 * the bar at its foot with a sleep timer set. The voice reads slowly enough that the mark
 * stays on its sentence for the shot. The mark is moved on, a sentence at a time, to a
 * sentence of some length a few lines down the page, where the eye finds it among the text.
 */
async function readAloudShot(page: Page, name: string, language: keyof typeof VOICES): Promise<void> {
  const labels = READ_ALOUD_LABELS[language]
  const state = (): Promise<{ phase: string; sentence: { index: number; text: string } | null }> =>
    page.evaluate(() => (window as any).__folioReader.readAloud.state())
  // how far down the page the mark stands, from 0 (the top) to 1
  const markAt = (): Promise<number> =>
    page.evaluate(() => {
      const view = document.querySelector('.reader-viewport')!.getBoundingClientRect()
      const mark = document.querySelector('g[ref="folio-speech"] rect')
      return mark ? (mark.getBoundingClientRect().top - view.top) / view.height : -1
    })
  await page.evaluate((voices) => (window as any).__folioReader.readAloud.useFakeVoices({ voices, msPerChar: 2000 }), VOICES[language] as any)
  await page.keyboard.press('Control+Shift+U')
  for (let i = 0; i < 50 && (await state()).sentence === null; i++) await page.waitForTimeout(200)
  if ((await state()).phase !== 'playing') throw new Error(`${name}: not reading aloud (${(await state()).phase})`)
  // (a sentence long enough to find at a glance, in the Store's small pictures too: two lines
  // and more)
  const long = language === 'en' ? 100 : 30
  for (let i = 0; i < 12 &&([...((await state()).sentence?.text ?? '')].length < long || (await markAt()) < 0.2); i++) {
    await page.click(`.read-aloud-bar button[aria-label="${labels.next}"]`)
    await page.waitForTimeout(800)
  }
  await page.click(`.read-aloud-bar button[aria-label="${labels.sleep}"]`)
  await page.click(`[role="menuitem"]:has-text("${labels.minutes}")`)
  // the toast that confirms the timer goes after 2.2 s
  await page.waitForTimeout(3000)
  await wake(page)
  await shot(page, name)
  await page.keyboard.press('Control+Shift+U')
  await page.waitForTimeout(400)
}

/** Opens the reader on a contents entry. */
async function toChapter(page: Page, label: string): Promise<void> {
  await page.click('button[aria-label="目錄"]')
  await page.click(`.toc-row:has-text("${label}")`)
  await page.waitForTimeout(1500)
  await settleJump(page)
}

/**
 * To the spread of a chapter with these words on it: the contents lead to the chapter's
 * headpiece, which may fill a page of its own before its heading and first lines.
 */
async function toChapterText(page: Page, label: string, words: string, contents = '目錄'): Promise<void> {
  await page.click(`button[aria-label="${contents}"]`)
  await page.click(`.toc-row:has-text("${label}")`)
  await page.waitForTimeout(1500)
  await turnToWords(page, words)
  await settleJump(page)
}

/** The Simplified Chinese edition of 西遊記, added once. */
async function addSimplifiedEdition(library: Page): Promise<void> {
  const added = await library.evaluate(async () => (await window.folio.getLibrary()).books.some((b) => b.title.includes('西游记')))
  if (!added) await importAll(library, [join(FIXTURES, 'xiyouji-simplified.epub')])
}

/**
 * The screenshots of README.zh-CN.md: the Simplified Chinese interface, and a Simplified
 * book as a new reader sees it (in the Simplified face of 思源宋體), across the page, in
 * vertical lines and read aloud.
 */
async function simplifiedShots(app: ElectronApplication, library: Page): Promise<void> {
  await addSimplifiedEdition(library)
  await stageShelves(library, false)
  await library.evaluate(async () => {
    const simplified: [string, string, string][] = [
      ['紅樓夢', '红楼梦', '曹雪芹'],
      ['水滸傳', '水浒传', '施耐庵'],
      ['三國', '三国演义', '罗贯中'],
      ['論語', '论语', '孔子'],
      ['浮生六記', '浮生六记', '沈复'],
      ['吶喊', '呐喊', '鲁迅']
    ]
    const { books } = await window.folio.getLibrary()
    for (const [from, title, author] of simplified) {
      const book = books.find((b) => b.title.includes(from))
      if (book) await window.folio.updateBook(book.id, { title, author })
    }
  })
  await library.evaluate(async () => {
    const s = await window.folio.getLibrary()
    for (const [from, to] of [
      ['經典名著', '经典名著'],
      ['英國小說', '英国小说']
    ]) {
      const c = s.collections?.find((x: any) => x.name === from)
      if (c) await window.folio.renameCollection(c.id, to)
    }
    // a mainland reader's shelf: the Simplified edition of 西游记 in Continue reading
    for (const b of s.books) {
      if (b.title.includes('西游记')) await window.folio.updateBook(b.id, { progress: 0.08, lastOpenedAt: Date.now() + 1000 })
      if (b.title.includes('西遊記')) await window.folio.updateBook(b.id, { lastOpenedAt: 0, progress: 0 })
    }
    await window.folio.updateSettings({ language: 'zh-CN' })
  })
  await library.click('nav >> text="首页"')
  await library.evaluate(() => document.querySelectorAll('*').forEach((el) => el.scrollTop && (el.scrollTop = 0)))
  await shot(library, 'library-zh-CN')

  const zh = await openReader(app, library, '西游记')
  await size(app, zh, 'reader', READER)
  await waitReady(zh)
  await zh.click('button[aria-label="目录"]')
  await zh.click('.toc-row >> nth=3')
  await zh.waitForTimeout(1500)
  for (let i = 0; i < 2; i++) {
    await zh.keyboard.press('ArrowRight')
    await zh.waitForTimeout(800)
  }
  await wholeText(zh)
  await wake(zh)
  await shot(zh, 'chinese-zh-CN')
  await zh.click('button[aria-label="阅读设置"]')
  await zh.waitForTimeout(500)
  await rest(zh)
  await shot(zh, 'reading-settings-zh-CN')
  await zh.locator('.rp-chinese .rp-toggle:has-text("竖排") button').click()
  await zh.keyboard.press('Escape')
  await waitVertical(zh)
  await zh.click('button[aria-label="目录"]')
  await zh.click('.toc-row >> nth=1')
  await zh.waitForTimeout(2000)
  // into the chapter's text: in vertical lines the next page is to the left
  await zh.keyboard.press('ArrowLeft')
  await zh.waitForTimeout(1200)
  await wholeText(zh, 'ArrowLeft')
  await zh.keyboard.press('ArrowLeft')
  await zh.waitForTimeout(1200)
  await wholeText(zh, 'ArrowLeft')
  await wake(zh)
  await rest(zh)
  await shot(zh, 'vertical-zh-CN')
  await zh.click('button[aria-label="阅读设置"]')
  await zh.locator('.rp-chinese .rp-toggle:has-text("竖排") button').click()
  await zh.keyboard.press('Escape')
  await waitVertical(zh)
  await readAloudSimplified(zh)
  await zh.close()
  await library.evaluate(() => window.folio.updateSettings({ language: 'zh-TW' }))
}

/** 西游记 read aloud, in the Simplified Chinese interface, a few chapters on. */
async function readAloudSimplified(zh: Page): Promise<void> {
  await zh.click('button[aria-label="目录"]')
  await zh.click('.toc-row >> nth=5')
  await zh.waitForTimeout(1500)
  await zh.keyboard.press('ArrowRight')
  await zh.waitForTimeout(800)
  await wholeText(zh)
  await readAloudShot(zh, 'read-aloud-zh-CN', 'zh-CN')
}

/** A Chinese classic in Traditional characters, across the page, in vertical lines and read aloud. */
async function chineseShots(app: ElectronApplication, library: Page): Promise<void> {
  // as a new reader sees it, and in vertical lines (西遊記: Project Gutenberg's 紅樓夢 mixes
  // in Simplified characters)
  const zh = await openReader(app, library, '西遊記')
  await size(app, zh, 'reader', READER)
  await waitReady(zh)
  // 第四回: this edition repeats a passage in 第一回, and breaks its lines badly in 第二回
  await zh.click('button[aria-label="目錄"]')
  await zh.click('.toc-row >> nth=3')
  await zh.waitForTimeout(1500)
  await zh.keyboard.press('ArrowRight')
  await zh.waitForTimeout(800)
  await wholeText(zh)
  await wake(zh)
  await shot(zh, 'chinese')
  await zh.click('button[aria-label="閱讀設定"]')
  await zh.waitForTimeout(500)
  await rest(zh)
  await shot(zh, 'reading-settings')
  await zh.keyboard.press('Escape')
  await zh.click('button[aria-label="目錄"]')
  await zh.waitForTimeout(500)
  await rest(zh)
  await shot(zh, 'table-of-contents')
  await zh.keyboard.press('Escape')
  await zh.click('button[aria-label="閱讀設定"]')
  await zh.locator('.rp-chinese .rp-toggle:has-text("直排") button').click()
  await zh.keyboard.press('Escape')
  await waitVertical(zh)
  await zh.click('button[aria-label="目錄"]')
  await zh.click('.toc-row >> nth=1')
  await zh.waitForTimeout(2000)
  // into the chapter's text: in vertical lines the next page is to the left
  await zh.keyboard.press('ArrowLeft')
  await zh.waitForTimeout(1200)
  await wholeText(zh, 'ArrowLeft')
  await wake(zh)
  await rest(zh)
  await shot(zh, 'vertical')
  await zh.click('button[aria-label="閱讀設定"]')
  await zh.locator('.rp-chinese .rp-toggle:has-text("直排") button').click()
  await zh.keyboard.press('Escape')
  await waitVertical(zh)
  await readAloudTraditional(zh)
  await zh.close()
}

/** 西遊記 read aloud, a few chapters on. */
async function readAloudTraditional(zh: Page): Promise<void> {
  await zh.click('button[aria-label="目錄"]')
  await zh.click('.toc-row >> nth=5')
  await zh.waitForTimeout(1500)
  await zh.keyboard.press('ArrowRight')
  await zh.waitForTimeout(800)
  await wholeText(zh)
  await readAloudShot(zh, 'read-aloud', 'zh-TW')
}

/** Reading aloud in each language of the interface: 西遊記, Pride and Prejudice and 西游记. */
async function readAloudShots(app: ElectronApplication, library: Page): Promise<void> {
  const zh = await openReader(app, library, '西遊記')
  await size(app, zh, 'reader', READER)
  await waitReady(zh)
  await readAloudTraditional(zh)
  await zh.close()

  await library.evaluate(() => window.folio.updateSettings({ language: 'en' }))
  await readAloudEnglish(app, library)

  await addSimplifiedEdition(library)
  await library.evaluate(() => window.folio.updateSettings({ language: 'zh-CN' }))
  const cn = await openReader(app, library, '西游记')
  await size(app, cn, 'reader', READER)
  await waitReady(cn)
  await readAloudSimplified(cn)
  await cn.close()
  await library.evaluate(() => window.folio.updateSettings({ language: 'zh-TW' }))
}

/** Pride and Prejudice read aloud, in the English interface: a spread of talk in Chapter II. */
async function readAloudEnglish(app: ElectronApplication, library: Page): Promise<void> {
  const en = await openReader(app, library, 'Pride and Prejudice')
  await size(app, en, 'reader', READER)
  await waitReady(en)
  await toChapterText(en, 'Chapter II.', 'Kitty has no discretion', 'Table of contents')
  await readAloudShot(en, 'read-aloud-en', 'en')
  await en.close()
}

/** Free books (免費書庫): the most read, and the Chinese classics. */
async function freeBooksShot(app: ElectronApplication, library: Page): Promise<void> {
  await size(app, library, 'library', FREE_BOOKS)
  await library.click('nav >> text="免費書庫"')
  await library.locator('[data-shelf="gutenberg-popular"] .store-tile').first().waitFor({ timeout: 180_000 })
  await library.locator('[data-shelf="gutenberg-zh"] .store-tile').first().waitFor({ timeout: 180_000 })
  await coversIn(library, '[data-shelf="gutenberg-popular"]')
  // down to the popular shelf's heading, so the row of Chinese classics is seen whole
  await library.evaluate(() => document.querySelector('[data-shelf="gutenberg-popular"]')!.scrollIntoView({ block: 'start' }))
  await library.waitForTimeout(1500)
  await shot(library, 'free-books')
  await size(app, library, 'library', LIBRARY)
}

/** A search that finds the library's own copy, and Free books' covers of the author's other books. */
async function searchShot(library: Page): Promise<void> {
  await library.keyboard.press('Control+f')
  // (all with their own covers: Project Gutenberg draws a placeholder for some books)
  await library.keyboard.type('Doyle')
  // the search starts after a pause in typing; then wait for Free books' results (gutendex.com
  // can take a minute) and their covers
  const answered = await library
    .locator('.search-view .store-tile')
    .first()
    .waitFor({ timeout: 180_000 })
    .then(() => true)
    .catch(() => false)
  if (!answered) throw new Error('search: Free books did not answer (gutendex.com); take the shots again later, or pass --no-search')
  await coversIn(library, '.search-view')
  await library.waitForTimeout(1500)
  await shot(library, 'search')
  await library.fill('#library-search', '')
}

/**
 * Books of other makes than Project Gutenberg's: a comic, its pages side by side, and a book
 * with notes, one open at its mark. Taken last, so the library of the other shots has
 * neither book in it.
 */
async function bookShots(app: ElectronApplication, library: Page): Promise<void> {
  await library.evaluate(() =>
    window.folio.updateSettings({ language: 'zh-TW', appearance: 'light', reader: { paper: 'white', typeStyle: 'book' } as any })
  )
  await importAll(library, [await littleNemoCbz(), await meditationsEpub()])

  // in each language of the interface: one set for each README and Store listing
  for (const [language, suffix, contents] of [
    ['zh-TW', '', '目錄'],
    ['en', '-en', 'Table of contents'],
    ['zh-CN', '-zh-CN', '目录']
  ] as const) {
    await library.evaluate((l) => window.folio.updateSettings({ language: l }), language)
    const comic = await openReader(app, library, 'Little Nemo')
    await size(app, comic, 'reader', COMIC)
    await waitReady(comic)
    // the first page stands alone, as a cover does; then two pages meet at the fold
    await comic.keyboard.press('Home')
    await comic.waitForTimeout(800)
    await comic.keyboard.press('ArrowRight')
    await comic.waitForTimeout(2000)
    await wake(comic)
    await shot(comic, `comic${suffix}`)
    await comic.close()

    const notes = await openReader(app, library, 'Meditations')
    await size(app, notes, 'reader', READER)
    await waitReady(notes)
    await notes.click(`button[aria-label="${contents}"]`)
    await notes.click('.toc-row:has-text("Book I")')
    await notes.waitForTimeout(1500)
    await settleJump(notes)
    const shown = await (await notes.$('.reader-viewport iframe'))!.contentFrame()
    // (the fourth: its note lies over lines read before it, the other marks in view)
    await shown!.locator('a[id^="noteref-"]').nth(3).click()
    await notes.waitForSelector('.book-note')
    await notes.waitForTimeout(600)
    await wake(notes)
    await shot(notes, `book-note${suffix}`)
    await notes.keyboard.press('Escape')
    await notes.close()
  }
  await library.evaluate(() => window.folio.updateSettings({ language: 'zh-TW' }))
}

/**
 * The words looked up, in each language of the interface: 發明 on the first page of 西遊記 and 說
 * in the first line of 論語, whose entries quote those very lines, and a word of the first line
 * of Pride and Prejudice. The windows are small ones, so that the entries are easy to read in the
 * pictures, and of heights at which an entry ends in a whole line.
 */
const LOOKUPS = [
  { language: 'zh-TW', name: 'dictionary', book: '西遊記', line: '發明萬物', word: '發明', vertical: true, box: { width: 1080, height: 660 } },
  { language: 'en', name: 'dictionary-en', book: '論語', line: '不亦說乎', word: '說', vertical: false, box: { width: 1080, height: 616 } },
  {
    language: 'zh-CN',
    name: 'dictionary-zh-CN',
    book: 'Pride and Prejudice',
    line: 'universally acknowledged',
    word: 'acknowledged',
    vertical: false,
    box: { width: 1120, height: 720 }
  }
] as const

/** Goes to a line of the book, double-clicks a word of it, and looks the word up. */
async function lookUp(page: Page, line: string, word: string): Promise<void> {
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
  await page.mouse.dblclick(at.x, at.y)
  await page.waitForSelector('.selection-menu')
  const selected = await page.evaluate(() => (window as any).__folioReader.useReader.getState().selection?.text)
  if (selected !== word) throw new Error(`selected ${selected}, not ${word}`)
  await page.locator('.sel-actions button', { hasText: /^(查字典|查词典|Look up)$/ }).click()
  await page.waitForSelector('.dict-body')
  await page.waitForTimeout(900)
}

/**
 * Scrolls an entry back by the part of a line its head covers, as a reader would to read the
 * line, and checks that every line shown is shown whole, and the sense marked as the line being
 * read too.
 */
async function wholeEntryLines(page: Page): Promise<void> {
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

/** A word looked up (查字典) in each language of the interface, its entry beside its line. */
async function dictionaryShots(app: ElectronApplication, library: Page): Promise<void> {
  for (const id of ['zh', 'en'] as const) await library.evaluate((id) => window.folio.downloadDictionary(id), id)
  const missing = await library.evaluate(async () => (await window.folio.getDictionaries()).filter((d) => !d.installed).map((d) => d.id))
  if (missing.length) throw new Error(`no dictionary ${missing.join(', ')}: build them first, with npm run dictionaries`)
  for (const { language, name, book, line, word, vertical, box } of LOOKUPS) {
    await library.evaluate(
      async ({ language, book, vertical }) => {
        await window.folio.updateSettings({ language, appearance: 'light', reader: { paper: 'white', typeStyle: 'book' } as any })
        const { id } = (await window.folio.getLibrary()).books.find((b) => b.title.includes(book))!
        await window.folio.saveBookData(id, { chinese: { asked: true, vertical } as any })
      },
      { language, book, vertical }
    )
    const page = await openReader(app, library, book)
    await size(app, page, 'reader', box)
    await waitReady(page)
    await page.waitForFunction(counted, null, { polling: 500, timeout: 180_000 })
    await lookUp(page, line, word)
    await wholeEntryLines(page)
    await wake(page)
    await shot(page, name)
    await page.close()
  }
  await library.evaluate(() => window.folio.updateSettings({ language: 'zh-TW' }))
}

async function main(): Promise<void> {
  mkdirSync(DOCS, { recursive: true })
  const dictionaries = await serveDictionaries()
  const { app, library } = await launchApp(undefined, { PAGEWELL_HIDDEN: '1', ...dictionaries.env })
  try {
    // Project Gutenberg's own site is at times down for maintenance: Free books' covers come
    // from its mirror, the same files
    await app.evaluate(({ session }) => {
      session.defaultSession.webRequest.onBeforeRequest({ urls: ['https://www.gutenberg.org/cache/epub/*'] }, (details, callback) =>
        callback({ redirectURL: details.url.replace('https://www.gutenberg.org/', 'https://gutenberg.pglaf.org/') })
      )
    })
    await size(app, library, 'library', LIBRARY)
    // --books: only the comic and the book with notes, in an empty library
    if (process.argv.includes('--books')) {
      await bookShots(app, library)
      return
    }
    // --dictionary: only a word looked up, in a library of the books it is looked up in
    if (process.argv.includes('--dictionary')) {
      await importAll(library, [await journeyEpub(), await analectsEpub(), (await showcaseFiles()).pride])
      await dictionaryShots(app, library)
      return
    }
    await stageShowcase(app, library)
    await library.mouse.move(5, 300)
    if (process.argv.includes('--zh-CN')) {
      await simplifiedShots(app, library)
      return
    }
    // --chinese: the Chinese classic, in Traditional and in Simplified characters
    if (process.argv.includes('--chinese')) {
      await chineseShots(app, library)
      await simplifiedShots(app, library)
      return
    }
    if (process.argv.includes('--read-aloud')) {
      await readAloudShots(app, library)
      return
    }
    if (process.argv.includes('--free-books')) {
      await freeBooksShot(app, library)
      return
    }
    if (STORE) {
      await freeBooksShot(app, library)
      await readAloudShots(app, library)
      await dictionaryShots(app, library)
      await bookShots(app, library)
      return
    }

    // ---------------------------------------------------------------- library
    // a Taiwanese reader's shelf: Chinese classics first in Continue reading, and 三國演義 by
    // the name Taiwan knows it by (Project Gutenberg's is 三國志演義)
    await library.evaluate(async () => {
      const { books } = await window.folio.getLibrary()
      const now = Date.now()
      const day = 86_400_000
      const patches: [string, Record<string, unknown>][] = [
        ['西遊記', { lastOpenedAt: now + 1000 }],
        ['浮生六記', { progress: 0.35, lastOpenedAt: now - 2 * day }],
        ['Pride and Prejudice', { lastOpenedAt: now - 4 * day }],
        ['三國志演義', { title: '三國演義' }]
      ]
      for (const [part, patch] of patches) {
        const book = books.find((b) => b.title.includes(part))
        if (book) await window.folio.updateBook(book.id, patch)
      }
    })
    await library.click('nav >> text="首頁"')
    await shot(library, 'library')
    await library.click('nav >> text="全部"')
    await shot(library, 'library-all')
    await library.evaluate(() => window.folio.updateSettings({ libraryView: 'list' }))
    await shot(library, 'library-list')
    await library.evaluate(() => window.folio.updateSettings({ libraryView: 'grid' }))
    await library.click('nav >> text="已讀完"')
    await shot(library, 'finished')
    await library.keyboard.press('Control+,')
    await shot(library, 'settings')
    await freeBooksShot(app, library)
    // --no-search keeps the search shot there is: its Free books results come from
    // gutendex.com, which at times doesn't answer a search for hours
    if (!process.argv.includes('--no-search')) await searchShot(library)
    await library.evaluate(() => window.folio.updateSettings({ appearance: 'dark' }))
    await library.click('nav >> text="首頁"')
    await library.evaluate(() => document.querySelectorAll('*').forEach((el) => el.scrollTop && (el.scrollTop = 0)))
    await shot(library, 'library-dark')
    await library.evaluate(() => window.folio.updateSettings({ appearance: 'light' }))

    // ----------------------------------------------------------------- reader
    const r = await openReader(app, library, 'Pride and Prejudice')
    await size(app, r, 'reader', READER)
    await waitReady(r)
    await toChapterText(r, 'Chapter I.', 'universally acknowledged')
    await wake(r)
    await shot(r, 'reader')
    // rice paper and the Classic type, on a page of plain text
    await r.click('button[aria-label="閱讀設定"]')
    await r.click('.paper-swatch[aria-label="宣紙"]')
    await r.click('.type-item[aria-label="書卷"]')
    await r.waitForTimeout(1200)
    await r.keyboard.press('Escape')
    await r.waitForTimeout(600)
    await toChapter(r, 'CHAPTER IV.')
    // a spread into the chapter: text only, the paper's fibres between the lines
    await r.keyboard.press('ArrowRight')
    await r.waitForTimeout(900)
    await wake(r)
    await shot(r, 'paper-rice')
    // back to a new reader's page for the rest
    await r.click('button[aria-label="閱讀設定"]')
    await r.click('.paper-swatch[aria-label="白紙"]')
    await r.click('.type-item[aria-label="原書"]')
    await r.keyboard.press('Escape')
    await r.click('button[aria-label="搜尋"]')
    await r.fill('.search-panel input', 'Darcy')
    await r.waitForTimeout(2500)
    // a result in the story (the first ones are in the list of illustrations), on a spread of
    // text: a chapter opens with a picture, and the search pane would cover half of it
    const results = r.locator('.result-row:has-text("CHAPTER X.")')
    const tries = Math.min(8, await results.count())
    for (let i = 0; i < tries; i++) {
      await results.nth(i).click()
      await r.waitForTimeout(1200)
      const pictures = await r.evaluate(() => {
        const viewer = document.querySelector('.reader-viewport')!.getBoundingClientRect()
        const views = (window as any).__folioReader.getEngine().rendition.manager.views.all() as { iframe: HTMLIFrameElement; document: Document }[]
        return views.flatMap((view) => {
          const left = view.iframe.getBoundingClientRect().left
          return [...view.document.images].filter((img) => {
            const box = img.getBoundingClientRect()
            return left + box.right > viewer.left && left + box.left < viewer.right
          })
        }).length
      })
      if (!pictures) break
      if (i === tries - 1) console.warn('search-in-book: every result tried shows a picture')
    }
    await rest(r)
    await shot(r, 'search-in-book')
    await r.keyboard.press('Escape')
    await r.waitForTimeout(800)
    // a page of the story to mark (toChapter also clears the "back to page" of the search)
    await toChapter(r, 'CHAPTER VI.')
    await r.keyboard.press('ArrowRight')
    await r.waitForTimeout(800)
    await selectText(r)
    await shot(r, 'selection-menu')
    await mark(r, 0)
    // a few more marks, on the pages after, in other colours
    for (const color of [2, 3, 1]) {
      await r.keyboard.press('ArrowRight')
      await r.waitForTimeout(800)
      await selectText(r)
      await mark(r, color)
    }
    // ...made over the past weeks, as a reader's are, one of them with a note (saved from the
    // library window, so the reader hears of it)
    await library.evaluate(async () => {
      const { books } = await window.folio.getLibrary()
      const book = books.find((b) => b.title.includes('Pride and Prejudice'))!
      const data = await window.folio.getBookData(book.id)
      const count = data.annotations.length
      const annotations = data.annotations.map((a, i) => ({
        ...a,
        createdAt: Date.now() - (count - i) * 5 * 86_400_000,
        ...(i === 0 ? { note: '夏綠蒂的婚姻觀。後來她嫁給了柯林斯。' } : {})
      }))
      await window.folio.saveBookData(book.id, { annotations })
    })
    await r.waitForTimeout(500)
    await r.click('button[aria-label="筆記與書籤"]')
    await r.waitForTimeout(800)
    // to the second mark, so the page beside the list shows marks too; then a page on and
    // back with the page's arrows, so no "Back to page N" is left in the footer
    await r.click('.note-card >> nth=1')
    await r.waitForTimeout(1500)
    await r.click('.page-arrow.right')
    await r.waitForTimeout(900)
    await r.click('.page-arrow.left')
    await r.waitForTimeout(1200)
    await wake(r)
    await shot(r, 'notes')
    await r.click('button[aria-label="筆記與書籤"]')
    await r.close()

    await chineseShots(app, library)

    const pdf = await openReader(app, library, 'The Art of War')
    await size(app, pdf, 'reader', READER)
    await waitReady(pdf)
    for (let i = 0; i < 3; i++) await pdf.keyboard.press('ArrowRight')
    await pdf.waitForTimeout(1500)
    await wake(pdf)
    await shot(pdf, 'pdf')
    await pdf.close()

    const audio = await openReader(app, library, 'Secret Garden')
    await audio.waitForSelector('.audio-root')
    await size(app, audio, 'audio', AUDIO)
    await audio.waitForTimeout(1500)
    await shot(audio, 'audio-player')
    await audio.close()

    // ------------------------------------------- English interface (README.md)
    await stageShelves(library, false)
    await library.evaluate(async () => {
      const s = await window.folio.getLibrary()
      for (const [from, to] of [
        ['經典名著', 'Chinese classics'],
        ['英國小說', 'English novels']
      ]) {
        const c = s.collections?.find((x: any) => x.name === from)
        if (c) await window.folio.renameCollection(c.id, to)
      }
      await window.folio.updateSettings({ language: 'en' })
    })
    await library.click('nav >> text="Home"')
    await library.evaluate(() => document.querySelectorAll('*').forEach((el) => el.scrollTop && (el.scrollTop = 0)))
    await library.waitForTimeout(400)
    await shot(library, 'library-en')
    const en = await openReader(app, library, 'Pride and Prejudice')
    await size(app, en, 'reader', READER)
    await waitReady(en)
    await toChapterText(en, 'Chapter I.', 'universally acknowledged', 'Table of contents')
    await wake(en)
    await shot(en, 'reader-en')
    await en.close()
    await readAloudEnglish(app, library)
    await dictionaryShots(app, library)

    // ------------------------------------- Simplified Chinese interface (README.zh-CN.md)
    await library.evaluate(async () => {
      const s = await window.folio.getLibrary()
      for (const [from, to] of [
        ['Chinese classics', '經典名著'],
        ['English novels', '英國小說']
      ]) {
        const c = s.collections?.find((x: any) => x.name === from)
        if (c) await window.folio.renameCollection(c.id, to)
      }
    })
    await simplifiedShots(app, library)
    await bookShots(app, library)
  } finally {
    await app.close()
    await dictionaries.close()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
