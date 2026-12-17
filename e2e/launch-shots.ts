// Pictures and a clip for the launch posts (tasks/launch.md, section 5), drawn off screen
// (PAGEWELL_HIDDEN=1), so nothing shows on the desktop. After `npm run build`:
//   npx tsx e2e/launch-shots.ts [--txt] [--goals] [--read-aloud] [--dictionary]
// writes into release/launch-assets/shots (PAGEWELL_LAUNCH_DIR names another folder):
//   --txt         txt-novel.png, a spread of 《西遊記》 opened from a TXT file (1860×1230), and
//                 txt-novel-frame.png, the same under a headline as the Store's pictures are
//                 (3840×2160); chinese-zh-CN.png, README.zh-CN's page with caption buttons
//   --goals       goals.png, Home's reading goals in a library of Chinese classics, and
//                 goals-4x5.png, its two cards for a feed (1080×1350)
//   --read-aloud  read-aloud.webm and .mp4, 18 s of 聽書 in which the page turns by itself
//                 (1080×1350), and sleep-timer.png, the sleep timer's menu open (1080×1350)
//   --dictionary  發明 looked up on the first page of 《西遊記》: dictionary-4x5.png, a card for
//                 a feed (1080×1350); look-up.webm and .mp4, the word selected and looked up
//                 (1080×1350); and txt-dictionary.png, in a spread across the page (2240×1440).
//                 And dictionary-en.png, an English word looked up, under a headline (3840×2160).
//                 The dictionaries come first: `npm run dictionaries`
// Every book shown is in the public domain.
import type { CDPSession, ElectronApplication, Page } from '@playwright/test'
import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import JSZip from 'jszip'
import { tmpdir } from 'os'
import { basename, join } from 'path'
import { pathToFileURL } from 'url'
import { FIXTURES, launchApp, openReader, ROOT } from './launch'
import { importAll, keepDictionaries, lookUp, lookUpCommand, selectedWord, serveDictionaries, showcaseFiles, wholeEntryLines, wordAt } from './showcase'

/* eslint-disable @typescript-eslint/no-explicit-any */
const OUT = process.env.PAGEWELL_LAUNCH_DIR ?? join(ROOT, 'release', 'launch-assets', 'shots')
const WORK = mkdtempSync(join(tmpdir(), 'pagewell-launch-'))

// ------------------------------------------------------------------------ the TXT

/** 〇一二…九 written digit by digit (五九, 一〇〇), as Project Gutenberg's 西遊記 numbers its chapters. */
const DIGITS = '〇一二三四五六七八九'

/** A chapter's number as books print it: 五九 → 五十九, 一〇 → 十, 一〇〇 → 一百. */
function chapterNumber(digits: string): string {
  const n = Number([...digits].map((d) => DIGITS.indexOf(d)).join(''))
  if (n === 100) return '一百'
  const tens = Math.floor(n / 10)
  const ones = n % 10
  return (tens > 1 ? DIGITS[tens] : '') + (tens ? '十' : '') + (ones ? DIGITS[ones] : '')
}

/**
 * 《西遊記》 as a plain text file is passed round: its name and author on the first lines,
 * then the hundred chapters, each line broken where Project Gutenberg's file breaks it (the
 * reader joins them back into paragraphs). Made from the e2e fixture, the Project Gutenberg
 * edition, without its notice and licence, and with two slips of its first page put right: a
 * colon typed twice, and a passage typed twice.
 */
async function journeyToTheWest(): Promise<string> {
  const zip = await JSZip.loadAsync(readFileSync(join(FIXTURES, 'xiyouji.epub')))
  const part = (name: string): number => Number(/-(\d+)\.txt\.xhtml$/.exec(name)![1])
  const names = Object.keys(zip.files)
    .filter((name) => name.endsWith('.txt.xhtml'))
    .sort((a, b) => part(a) - part(b))
  const paragraphs: string[] = []
  for (const name of names) {
    const xhtml = await zip.file(name)!.async('string')
    for (const [, p] of xhtml.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)) paragraphs.push(p.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&'))
  }
  const first = paragraphs.findIndex((p) => p.startsWith('第一回'))
  const end = paragraphs.findIndex((p) => p.includes('END OF THE PROJECT GUTENBERG'))
  const text = paragraphs
    .slice(first, end < 0 ? undefined : end)
    .join('\n\n')
    .replace(/^第([〇一二三四五六七八九]+)回\s+/gm, (_m, digits: string) => `第${chapterNumber(digits)}回　`)
    .replace('邵康節曰：：', '邵康節曰：')
    .replace(/(再五千\s*四百歲，子會將終，近丑之會[\s\S]*?)(?=再五千\s*四百\s*歲，正當寅會)/, '')
  const file = join(WORK, '西遊記.txt')
  writeFileSync(file, `西遊記\n作者：吳承恩\n\n${text}\n`, 'utf8')
  return file
}

// --------------------------------------------------------------------- the windows

type Kind = 'library' | 'reader'
const sessions = new WeakMap<Page, { cdp: CDPSession; box: { width: number; height: number }; scale: number }>()

/** Gives a window its size, and its page the pixels of a display scaled by `scale`. */
async function size(app: ElectronApplication, page: Page, kind: Kind, box: { width: number; height: number }, scale: number): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, { kind, box }) =>
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL().includes(`window=${kind}`))!
        .setBounds({ x: 40, y: 40, ...box }),
    { kind, box }
  )
  const cdp = sessions.get(page)?.cdp ?? (await page.context().newCDPSession(page))
  await cdp.send('Emulation.setDeviceMetricsOverride', { ...box, deviceScaleFactor: scale, mobile: false })
  sessions.set(page, { cdp, box, scale })
  await page.waitForTimeout(800)
}

/** Run in a reader window: its book's pages are counted. */
const counted = (): boolean => {
  const engine = (window as any).__folioReader.getEngine()
  return !engine?.estimator || !!engine.opts?.fixedLayout || !!engine.estimator.complete
}

async function shot(page: Page, name: string): Promise<string> {
  if (page.url().includes('window=reader') && !(await page.evaluate(counted))) {
    await page.waitForFunction(counted, null, { polling: 500, timeout: 180_000 })
    await wake(page)
  }
  await page.waitForTimeout(300)
  const session = sessions.get(page)
  if (!session) throw new Error(`${name}: size() the window first`)
  const { data } = await session.cdp.send('Page.captureScreenshot', { format: 'png' })
  const png = Buffer.from(data, 'base64')
  const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)]
  const want = [Math.round(session.box.width * session.scale), Math.round(session.box.height * session.scale)]
  if (width !== want[0] || height !== want[1]) throw new Error(`${name}: ${width}×${height}, not ${want[0]}×${want[1]}`)
  const file = join(OUT, `${name}.png`)
  writeFileSync(file, png)
  console.log('shot', name, `${width}×${height}`)
  return file
}

async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
  await page.waitForTimeout(1500)
}

/**
 * The caption buttons Windows draws in the corner the window keeps for them (46×48 each, in
 * the colour the app gives them): a picture or a clip of a window off screen has none, and
 * the toolbar then ends short of an empty corner. Drawn into the page, outside the app's own
 * elements, so the recording has them too.
 */
async function captionButtons(page: Page, color: string): Promise<void> {
  await page.evaluate((color) => {
    document.getElementById('shot-caption-buttons')?.remove()
    // the corner the page keeps for them, as wide as a window at the page's own scale keeps
    // it: a page zoomed for the clip (readAloudClip) would keep the corner of the larger window
    const reserve = document.createElement('style')
    reserve.textContent = ':root { --caption-buttons-w: 138px !important; }'
    document.head.append(reserve)
    const box = document.createElement('div')
    box.id = 'shot-caption-buttons'
    box.style.cssText = `position:fixed;top:0;right:0;z-index:2147483647;display:flex;pointer-events:none;font:10px/48px 'Segoe Fluent Icons';color:${color}`
    box.innerHTML = ['&#xE921;', '&#xE922;', '&#xE8BB;'].map((icon) => `<span style="width:46px;text-align:center">${icon}</span>`).join('')
    document.body.append(box)
  }, color)
}

/** The symbol colour of the caption buttons, as the app sets them (src/shared/reader-themes.ts, src/main/index.ts). */
const READER_SYMBOL = '#2b2b2b'
const LIBRARY_SYMBOL = '#2f2b28'

/** Shows the reader's toolbar and the chapter in the footer, which fade while reading. */
async function wake(page: Page): Promise<void> {
  const { box } = sessions.get(page)!
  await page.mouse.move(box.width / 2, 60)
  await page.mouse.move(box.width / 2 + 20, 50)
  await page.waitForTimeout(400)
}

/** The text of the page or spread shown. */
async function shownText(page: Page): Promise<string> {
  return page.evaluate(() => (window as any).__folioReader.getEngine().visibleText())
}

/** Opens the contents and goes to a chapter, then a page on and back (no "Back to page N" left). */
async function toChapter(page: Page, label: string): Promise<void> {
  await page.click('button[aria-label="目錄"]')
  await page.click(`.toc-row:has-text("${label}")`)
  await page.waitForTimeout(1500)
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(700)
  await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(900)
}

// ---------------------------------------------------------------------- the shots

/** A spread of a novel from a TXT file: Traditional, the reader's defaults, a chapter's first page. */
async function txtShots(app: ElectronApplication, library: Page): Promise<void> {
  const box = { width: 1240, height: 820 }
  const reader = await openReader(app, library, '西遊記')
  await size(app, reader, 'reader', box, 1.5)
  await waitReady(reader)
  await captionButtons(reader, READER_SYMBOL)
  // 火焰山: a chapter's first page, its heading and its first paragraphs
  await toChapter(reader, '第五十九回')
  // (Project Gutenberg's 西遊記 has a ? for each character its transcriber's computer lacked)
  if ((await shownText(reader)).includes('?')) throw new Error('a character missing on the spread')
  await wake(reader)
  await shot(reader, 'txt-novel')
  // the same spread at 2.5×, drawn under a headline as the Store's pictures are
  await size(app, reader, 'reader', box, 2.5)
  await wake(reader)
  const large = await shot(reader, 'txt-novel-2.5x')
  await draw(
    app,
    framePicture('zh-TW', 'TXT 小說，打開就分好章', ['自動判斷編碼、自動分章', '硬換行接回段落、段首縮兩格'], large, box),
    { width: 1920, height: 1080 },
    'txt-novel-frame',
    2
  )
  await reader.close()
}

/** Windows' Taiwanese voices, as a PC set to Traditional Chinese has them; the fake voice reads under their names. */
const TAIWAN_VOICES = [
  { id: 'hanhan', name: 'Microsoft Hanhan - Chinese (Traditional, Taiwan)', lang: 'zh-TW', isDefault: true },
  { id: 'yating', name: 'Microsoft Yating - Chinese (Traditional, Taiwan)', lang: 'zh-TW' },
  { id: 'zhiwei', name: 'Microsoft Zhiwei - Chinese (Traditional, Taiwan)', lang: 'zh-TW' }
]

/** A window shaped as a phone shows a picture best: 4:5, drawn at 1080×1350. */
const PHONE = { width: 864, height: 1080 }
const PHONE_SCALE = 1.25

/** The pace of the fake voice: about four and a half characters a second, as a voice reads Chinese. */
const MS_PER_CHAR = 220
/** How long after reading starts the page should turn by itself. */
const TURN_AT_MS = 10_500
/** The clip: this long, the page turning halfway. */
const CLIP_S = 18
/** Reading starts this long before the recording, so the clip opens on a sentence already marked. */
const LEAD_MS = 1_500

/**
 * A sentence near the foot of the page in view, as a place to read from: the one whose
 * characters left on the page take the voice about TURN_AT_MS to read.
 */
async function sentenceBeforeTurn(page: Page): Promise<{ cfi: string; left: number; text: string }> {
  const want = Math.round(TURN_AT_MS / MS_PER_CHAR)
  return page.evaluate((want) => {
    const hook = (window as any).__folioReader
    const viewer = document.querySelector('.reader-viewport')!.getBoundingClientRect()
    const shown = hook.getEngine().shownSections()
    const starts: { node: Text; at: number; after: number }[] = []
    const chars: { node: Text; at: number }[] = []
    for (const view of shown) {
      const doc = view.document as Document
      const frame = (doc.defaultView!.frameElement as HTMLElement).getBoundingClientRect()
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
      const range = doc.createRange()
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        for (let i = 0; i < node.data.length; i++) {
          if (/\s/.test(node.data[i])) continue
          range.setStart(node, i)
          range.setEnd(node, i + 1)
          const box = range.getBoundingClientRect()
          const left = frame.left + box.left
          const top = frame.top + box.top
          if (box.width > 0 && left >= viewer.left && left < viewer.right && top >= viewer.top && top < viewer.bottom) chars.push({ node, at: i })
        }
      }
    }
    // a sentence starts after 。！？ and the quotation marks that close on them
    for (let k = 1; k < chars.length; k++) {
      const prev = chars[k - 1]
      const ch = prev.node.data[prev.at]
      const next = chars[k].node.data[chars[k].at]
      if (/[。！？]/.test(ch) && !/[」』]/.test(next)) starts.push({ node: chars[k].node, at: chars[k].at, after: chars.length - k })
      else if (/[」』]/.test(ch) && /[。！？]/.test(chars[k - 2]?.node.data[chars[k - 2].at] ?? '')) starts.push({ node: chars[k].node, at: chars[k].at, after: chars.length - k })
    }
    const fits = starts.filter((s) => s.after >= want * 0.75)
    const best = fits.sort((a, b) => Math.abs(a.after - want) - Math.abs(b.after - want))[0]
    if (!best) throw new Error('no sentence near the foot of the page')
    const view = shown.find((v: any) => v.document === best.node.ownerDocument)
    const range = best.node.ownerDocument.createRange()
    range.setStart(best.node, best.at)
    range.collapse(true)
    return { cfi: view.cfiFromRange(range), left: best.after, text: best.node.data.slice(best.at, best.at + 20) }
  }, want)
}

/** The page shown, as the footer counts it. */
const pageShown = (page: Page): Promise<number | undefined> => page.evaluate(() => (window as any).__folioReader.useReader.getState().relocation?.pageLeft)

/**
 * 聽書, recorded: 西遊記 read aloud by the fake voice at a natural pace, the sentence being
 * read marked, and the page turning by itself partway. The window is 4:5, laid out as a
 * window of 864×1080 and drawn at 1080×1350 (zoomed 125%: Playwright's recording takes the
 * page at its own size, not at a display's scale).
 */
async function readAloudClip(app: ElectronApplication, library: Page): Promise<void> {
  const reader = await openReader(app, library, '西遊記')
  await app.evaluate(({ BrowserWindow }, { width, height, zoom }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))!
    win.setBounds({ x: 0, y: 0, width, height })
    win.webContents.setZoomFactor(zoom)
  }, { width: PHONE.width * PHONE_SCALE, height: PHONE.height * PHONE_SCALE, zoom: PHONE_SCALE })
  await waitReady(reader)
  await captionButtons(reader, READER_SYMBOL)
  await toChapter(reader, '第五十九回')
  await reader.keyboard.press('ArrowRight')
  await reader.waitForTimeout(900)
  // the footer's page numbers are final once the pages are counted
  await reader.waitForFunction(counted, null, { polling: 500, timeout: 180_000 })
  await reader.evaluate((options) => (window as any).__folioReader.readAloud.useFakeVoices(options), { voices: TAIWAN_VOICES, msPerChar: MS_PER_CHAR })
  await reader.keyboard.press('Control+Shift+U')
  await reader.waitForFunction(() => (window as any).__folioReader.readAloud.state().phase === 'playing', null, { timeout: 15_000 })
  await reader.click('.read-aloud-bar button[aria-label="睡眠計時器"]')
  await reader.click('[role="menuitem"]:has-text("30 分鐘")')
  // the toast that confirms the timer goes after 2.2 s
  await reader.waitForTimeout(3000)
  // the pointer resting on the toolbar, between the book's title and the buttons, so the
  // toolbar stays: the book's name and the 聽書 button in the clip
  await reader.mouse.move(300, 60)
  await reader.mouse.move(290, 22)
  const from = await sentenceBeforeTurn(reader)
  console.log('reading from', from.text, `(${from.left} characters to the page's end)`)
  await reader.evaluate((cfi) => (window as any).__folioReader.readAloud.start({ cfi }), from.cfi)
  await reader.waitForTimeout(LEAD_MS)
  const recording = join(WORK, 'read-aloud-whole.webm')
  await reader.screencast.start({ path: recording, size: { width: PHONE.width * PHONE_SCALE, height: PHONE.height * PHONE_SCALE }, quality: 100 })
  const started = Date.now()
  const before = await pageShown(reader)
  let turned = 0
  // until the page has turned and the voice has read on for half a clip
  while (Date.now() - started < 40_000 && !(turned && Date.now() - started > turned + (CLIP_S / 2 + 1) * 1000)) {
    await reader.waitForTimeout(100)
    if (!turned && (await pageShown(reader)) !== before) turned = Date.now() - started
  }
  await reader.screencast.stop()
  // the picture for a post without the clip: the sleep timer's menu open while the voice reads
  // (the page zoomed as in the clip, taken at 1080×1350)
  await size(app, reader, 'reader', { width: PHONE.width * PHONE_SCALE, height: PHONE.height * PHONE_SCALE }, 1)
  // (the button is named with the minutes left once a timer is set)
  await reader.click('.read-aloud-bar button[aria-label^="睡眠計時器"]')
  await reader.waitForTimeout(600)
  await shot(reader, 'sleep-timer')
  await reader.keyboard.press('Escape')
  // Chromium keeps a page's zoom for the next time it's opened: the book's other pictures go without
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))!
    win.webContents.setZoomFactor(1)
  })
  await reader.close()
  if (!turned) throw new Error('the page did not turn by itself')
  const start = Math.max(0, turned / 1000 - CLIP_S / 2)
  console.log('the page turned at', turned, 'ms; the clip starts at', start.toFixed(2), 's')
  cut(recording, join(OUT, 'read-aloud.webm'), start, CLIP_S)
}

/** Playwright's own ffmpeg, which records its videos (it reads and writes VP9 WebM only). */
function playwrightFfmpeg(): string {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH ?? join(process.env.LOCALAPPDATA ?? '', 'ms-playwright')
  const dir = readdirSync(root)
    .filter((d) => d.startsWith('ffmpeg-'))
    .sort()
    .pop()
  if (!dir) throw new Error(`no ffmpeg in ${root}: npx playwright install ffmpeg`)
  return join(root, dir, 'ffmpeg-win64.exe')
}

/**
 * The same clip as an MP4 (H.264), which Threads takes (it takes no WebM), made by the transcoder
 * built into Windows.
 */
function toMp4(webm: string): void {
  const script = join(WORK, 'to-mp4.ps1')
  writeFileSync(script, TO_MP4)
  execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, '-Source', webm, '-Folder', OUT, '-Name', basename(webm).replace(/webm$/, 'mp4')], {
    stdio: 'inherit'
  })
}

const TO_MP4 = `param([string]$Source, [string]$Folder, [string]$Name)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
[void][Windows.Media.Transcoding.MediaTranscoder, Windows.Media, ContentType = WindowsRuntime]
[void][Windows.Media.MediaProperties.MediaEncodingProfile, Windows.Media, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 }
$ofResult = $asTask | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
$ofProgress = $asTask | Where-Object { $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncActionWithProgress\`1' } | Select-Object -First 1
function Wait-Result($operation, $type) {
  $task = $ofResult.MakeGenericMethod($type).Invoke($null, @($operation))
  $task.Wait()
  $task.Result
}
$from = Wait-Result ([Windows.Storage.StorageFile]::GetFileFromPathAsync($Source)) ([Windows.Storage.StorageFile])
$dir = Wait-Result ([Windows.Storage.StorageFolder]::GetFolderFromPathAsync($Folder)) ([Windows.Storage.StorageFolder])
$to = Wait-Result ($dir.CreateFileAsync($Name, [Windows.Storage.CreationCollisionOption]::ReplaceExisting)) ([Windows.Storage.StorageFile])
$profile = [Windows.Media.MediaProperties.MediaEncodingProfile]::CreateMp4([Windows.Media.MediaProperties.VideoEncodingQuality]::HD1080p)
$profile.Video.Width = 1080
$profile.Video.Height = 1350
$profile.Video.Bitrate = 8000000
$profile.Video.FrameRate.Numerator = 30
$profile.Video.FrameRate.Denominator = 1
$profile.Audio = $null
$transcoder = New-Object Windows.Media.Transcoding.MediaTranscoder
$transcoder.HardwareAccelerationEnabled = $false
$ready = Wait-Result ($transcoder.PrepareFileTranscodeAsync($from, $to, $profile)) ([Windows.Media.Transcoding.PrepareTranscodeResult])
if (-not $ready.CanTranscode) { throw "cannot make the MP4: $($ready.FailureReason)" }
$ofProgress.MakeGenericMethod([double]).Invoke($null, @($ready.TranscodeAsync())).Wait()
"clip $($to.Path)"
`

/** Playwright's recording ends in a row of grey pixels: the last two are drawn again as paper. */
const WHITE_FOOT = 'crop=1080:1348:0:0,pad=1080:1350:0:0:white'

/** Cuts a WebM to `seconds` from `start`, encoded again as VP9 at a quality that keeps text sharp. */
function cut(source: string, target: string, start: number, seconds: number): void {
  execFileSync(
    playwrightFfmpeg(),
    ['-y', '-loglevel', 'error', '-ss', start.toFixed(2), '-i', source, '-t', String(seconds), '-vf', WHITE_FOOT, '-an', '-c:v', 'libvpx-vp9', '-crf', '18', '-b:v', '0', '-deadline', 'good', '-cpu-used', '2', '-row-mt', '1', target],
    { stdio: 'inherit' }
  )
  console.log('clip', target, `${seconds} s`)
  toMp4(target)
}

// ------------------------------------------------------------------- compositions

const FONTS = join(ROOT, 'src', 'renderer', 'public', 'fonts', 'folio-fonts.css')
const ICON = join(ROOT, 'resources', 'icon.png')
/** Ink and paper, as the Store's pictures and the quote cards are. */
const INK = '#2b2724'

/**
 * Draws a page as a picture of its size, through the app's own Chromium, off screen: in a
 * session of its own, since the app's windows may load no file: URL outside the app.
 */
async function draw(app: ElectronApplication, html: string, box: { width: number; height: number }, name: string, scale = 1): Promise<string> {
  const source = join(WORK, `${name}.html`)
  writeFileSync(source, html)
  const png = await app.evaluate(
    async ({ BrowserWindow }, { source, box, scale }) => {
      const win = new BrowserWindow({ show: false, width: 800, height: 400, webPreferences: { offscreen: true, partition: 'launch-shots' } })
      try {
        await win.loadFile(source)
        const dbg = win.webContents.debugger
        dbg.attach('1.3')
        await dbg.sendCommand('Emulation.setDeviceMetricsOverride', { ...box, deviceScaleFactor: scale, mobile: false })
        await win.webContents.executeJavaScript('document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode())))')
        await new Promise((resolve) => setTimeout(resolve, 800))
        // nothing runs past the picture's edges
        const over = (await win.webContents.executeJavaScript(
          `[...document.querySelectorAll('h1, p, footer, img')].some((e) => { const r = e.getBoundingClientRect(); return r.right > ${box.width} || r.bottom > ${box.height} })`
        )) as boolean
        if (over) throw new Error('something runs past the edge of the picture')
        const shot = (await dbg.sendCommand('Page.captureScreenshot', { format: 'png' })) as { data: string }
        dbg.detach()
        return shot.data
      } finally {
        win.destroy()
      }
    },
    { source, box, scale }
  )
  const file = join(OUT, `${name}.png`)
  const bytes = Buffer.from(png, 'base64')
  const drawn = `${bytes.readUInt32BE(16)}×${bytes.readUInt32BE(20)}`
  if (drawn !== `${Math.round(box.width * scale)}×${Math.round(box.height * scale)}`) throw new Error(`${name}: ${drawn}`)
  writeFileSync(file, bytes)
  console.log('drawn', name, drawn)
  return file
}

/** The headline's and the line's type in a frame, as the Store's pictures have them. */
const FRAME_TYPE = {
  'zh-TW': { h1: "700 92px/1.2 'Folio Noto Serif TC'; letter-spacing: .02em", p: "34px/1.4 'Folio Noto Sans TC', 'Microsoft JhengHei UI'; letter-spacing: .03em" },
  en: { h1: "700 88px/1.2 'Folio Source Serif', Georgia; letter-spacing: -.01em", p: "36px/1.4 'Segoe UI', sans-serif" }
}

/**
 * A window under a headline, as the Microsoft Store's pictures are (e2e/store-shots.ts):
 * 3840×2160, ink, the window from a shot taken at 2.5×, as large as the room lets it be.
 */
const framePicture = (lang: keyof typeof FRAME_TYPE, title: string, sub: [string, string], window: string, box: { width: number; height: number }): string => {
  const k = Math.min(1480 / box.width, 790 / box.height)
  return `<!doctype html>
<html lang="${lang}"><meta charset="utf-8">
<link rel="stylesheet" href="${pathToFileURL(FONTS).href}">
<style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 1920px; height: 1080px; overflow: hidden; position: relative; background: ${INK}; }
  h1 { position: absolute; left: 0; right: 0; top: 40px; text-align: center; color: #f4eddf; white-space: nowrap;
    font: ${FRAME_TYPE[lang].h1}; }
  p { position: absolute; left: 0; right: 0; top: 170px; text-align: center; color: #c3b8a6; white-space: nowrap;
    font: ${FRAME_TYPE[lang].p}; }
  p b { font-weight: inherit; padding: 0 .6em; opacity: .5; }
  img { position: absolute; left: ${(1920 - box.width * k) / 2}px; top: 254px; width: ${box.width * k}px; height: ${box.height * k}px; border-radius: 10px;
    box-shadow: 0 4px 10px rgba(0, 0, 0, .25), 0 30px 70px rgba(0, 0, 0, .45); }
</style>
<body><h1>${title}</h1><p>${sub[0]}<b>|</b>${sub[1]}</p><img src="${pathToFileURL(window).href}"></body></html>`
}

/** A shot of a window taken without them, with the caption buttons Windows draws (see captionButtons). */
const withCaptionButtons = (png: string, box: { width: number; height: number }, color: string): string => `<!doctype html>
<meta charset="utf-8">
<style>
  * { margin: 0; }
  body { width: ${box.width}px; height: ${box.height}px; overflow: hidden; position: relative; }
  img { display: block; width: 100%; height: 100%; }
  div { position: absolute; top: 0; right: 0; display: flex; font: 10px/48px 'Segoe Fluent Icons'; color: ${color}; }
  span { width: 46px; text-align: center; }
</style>
<body><img src="${pathToFileURL(png).href}"><div><span>&#xE921;</span><span>&#xE922;</span><span>&#xE8BB;</span></div></body>`

/** A word looked up, for a feed: the window, large, under a line of its own. */
const dictionaryPicture = (window: string): string => `<!doctype html>
<html lang="zh-TW"><meta charset="utf-8">
<link rel="stylesheet" href="${pathToFileURL(FONTS).href}">
<style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 1080px; height: 1350px; overflow: hidden; position: relative; padding-top: 84px; background: #ece6da; color: ${INK}; text-align: center; }
  h1 { font: 700 92px/1.15 'Folio Noto Serif TC'; letter-spacing: .02em; white-space: nowrap; }
  p { margin-top: 20px; font: 38px/1.4 'Folio Noto Sans TC', 'Microsoft JhengHei UI'; letter-spacing: .04em; color: #6b645a; }
  .window { display: block; margin: 44px auto 0; width: 996px; border-radius: 14px; box-shadow: 0 2px 6px rgba(60, 45, 30, .14), 0 22px 56px rgba(60, 45, 30, .20); }
  footer { position: absolute; left: 0; right: 0; bottom: 58px; display: flex; justify-content: center; align-items: center; gap: 14px;
    font: 30px/1 'Folio Noto Sans TC', 'Microsoft JhengHei UI'; letter-spacing: .06em; color: #7b7367; }
  footer img { width: 40px; height: 40px; }
</style>
<body>
  <h1>字典引的，就是這一句</h1>
  <p>在《西遊記》第一回查「發明」</p>
  <img class="window" src="${pathToFileURL(window).href}">
  <footer><img src="${pathToFileURL(ICON).href}">頁頁　Windows 電子書閱讀器</footer>
</body></html>`

/** The reading goals for a feed: the app's two cards, large, under a line of its own. */
const goalsPicture = (cards: string): string => `<!doctype html>
<html lang="zh-TW"><meta charset="utf-8">
<link rel="stylesheet" href="${pathToFileURL(FONTS).href}">
<style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 1080px; height: 1350px; overflow: hidden; background: #ece6da; color: ${INK};
    display: flex; flex-direction: column; align-items: center; padding: 84px 72px 0; }
  h1 { font: 700 92px/1.15 'Folio Noto Serif TC'; letter-spacing: .04em; }
  p { margin-top: 22px; font: 34px/1.4 'Folio Noto Sans TC', 'Microsoft JhengHei UI'; letter-spacing: .04em; color: #6b645a; }
  .cards { margin-top: 64px; width: 936px; border-radius: 18px; box-shadow: 0 2px 6px rgba(60, 45, 30, .10), 0 22px 56px rgba(60, 45, 30, .16); }
  footer { position: absolute; left: 0; right: 0; bottom: 54px; display: flex; justify-content: center; align-items: center; gap: 14px;
    font: 28px/1 'Folio Noto Sans TC', 'Microsoft JhengHei UI'; letter-spacing: .06em; color: #857d71; }
  footer img { width: 44px; height: 44px; }
</style>
<body>
  <h1>每天讀一點</h1>
  <p>今天讀了多久、今年讀完幾本，一打開就知道</p>
  <img class="cards" src="${pathToFileURL(cards).href}">
  <footer><img src="${pathToFileURL(ICON).href}">頁頁　Windows 電子書閱讀器</footer>
</body></html>`

// ------------------------------------------------------------------- a word looked up

const LINE = '發明萬物'
const WORD = '發明'
/** The window of the card: the chapter's heading and the poem beside the entry, which ends in a whole line. */
const CARD = { width: 740, height: 660 }
/** The window of the clip: small enough that its text reads in a feed. */
const LOOK_UP = { width: 768, height: 960 }
/** The clip is drawn at 1080×1350, like the one of reading aloud. */
const LOOK_UP_ZOOM = 1080 / LOOK_UP.width

/** Opens 西遊記 in vertical lines, or across the page. */
async function openJourney(app: ElectronApplication, library: Page, vertical: boolean): Promise<Page> {
  await library.evaluate(async (vertical) => {
    const { id } = (await window.folio.getLibrary()).books.find((b) => b.title === '西遊記')!
    await window.folio.saveBookData(id, { chinese: { asked: true, vertical } as any })
  }, vertical)
  return openReader(app, library, '西遊記')
}

/** 發明 looked up in 西遊記, whose entry quotes the line being read: a spread, and a card for a feed. */
async function dictionaryShots(app: ElectronApplication, library: Page): Promise<void> {
  const spread = await openJourney(app, library, false)
  await size(app, spread, 'reader', { width: 1120, height: 720 }, 2)
  await waitReady(spread)
  await captionButtons(spread, READER_SYMBOL)
  await spread.waitForFunction(counted, null, { polling: 500, timeout: 180_000 })
  await lookUp(spread, LINE, WORD)
  await wholeEntryLines(spread)
  await wake(spread)
  await shot(spread, 'txt-dictionary')
  await Promise.all([spread.waitForEvent('close'), spread.close()])

  const page = await openJourney(app, library, true)
  await size(app, page, 'reader', CARD, 2.5)
  await waitReady(page)
  await captionButtons(page, READER_SYMBOL)
  await page.waitForFunction(counted, null, { polling: 500, timeout: 180_000 })
  await lookUp(page, LINE, WORD)
  await wholeEntryLines(page)
  await wake(page)
  await draw(app, dictionaryPicture(await shot(page, 'dictionary-window')), { width: 1080, height: 1350 }, 'dictionary-4x5')
  await Promise.all([page.waitForEvent('close'), page.close()])

  await library.evaluate(() => window.folio.updateSettings({ language: 'en' }))
  const box = { width: 1120, height: 720 }
  const english = await openReader(app, library, 'Pride and Prejudice')
  await size(app, english, 'reader', box, 2.5)
  await waitReady(english)
  await captionButtons(english, READER_SYMBOL)
  await english.waitForFunction(counted, null, { polling: 500, timeout: 180_000 })
  await lookUp(english, 'universally acknowledged', 'acknowledged')
  await wholeEntryLines(english)
  await wake(english)
  await draw(
    app,
    framePicture('en', 'Look it up without leaving the page', ['Definitions in English, glosses in Chinese', 'Download once, look words up offline'], await shot(english, 'dictionary-en-2.5x'), box),
    { width: 1920, height: 1080 },
    'dictionary-en',
    2
  )
  await Promise.all([english.waitForEvent('close'), english.close()])
  await library.evaluate(() => window.folio.updateSettings({ language: 'zh-TW' }))
}

/** A pointer drawn into the page: a window off screen has none to record. */
async function drawPointer(page: Page, x: number, y: number): Promise<void> {
  await page.evaluate(
    ({ x, y }) => {
      const pointer = document.createElement('div')
      pointer.id = 'shot-pointer'
      pointer.style.cssText = `position:fixed;left:0;top:0;width:22px;height:30px;z-index:2147483647;pointer-events:none;transform:translate(${x}px,${y}px)`
      pointer.innerHTML =
        '<svg width="22" height="30" viewBox="0 0 22 30"><path d="M1.5 1.5v22.4l5.3-5.1 3.5 8.2 3.9-1.7-3.5-8h7.4z" fill="#fff" stroke="#1b1b1b" stroke-width="1.5" stroke-linejoin="round"/></svg>'
      document.body.append(pointer)
    },
    { x, y }
  )
}

/** Moves the pointer drawn as a hand does, and the real one after it (both in the zoomed page's pixels). */
async function pointTo(page: Page, x: number, y: number, ms: number): Promise<void> {
  await page.evaluate(
    async ({ x, y, ms }) => {
      const pointer = document.getElementById('shot-pointer')!
      await pointer.animate([{}, { transform: `translate(${x}px,${y}px)` }], { duration: ms, easing: 'cubic-bezier(.45,.05,.25,1)', fill: 'forwards' }).finished
    },
    { x, y, ms }
  )
  await page.mouse.move(x, y)
}

/**
 * 查字典, recorded: 發明 double-clicked on the first page of 西遊記, 查字典 clicked in its menu, and
 * its entry opening beside the line it quotes. 768×960, drawn at 1080×1350 as the clip of
 * reading aloud is.
 */
async function lookUpClip(app: ElectronApplication, library: Page): Promise<void> {
  const page = await openJourney(app, library, true)
  const drawn = { width: 1080, height: 1350 }
  await app.evaluate(({ BrowserWindow }, { drawn, zoom }) => {
    const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))!
    win.setBounds({ x: 0, y: 0, ...drawn })
    win.webContents.setZoomFactor(zoom)
  }, { drawn, zoom: LOOK_UP_ZOOM })
  await waitReady(page)
  await captionButtons(page, READER_SYMBOL)
  await page.waitForFunction(counted, null, { polling: 500, timeout: 180_000 })
  const word = await wordAt(page, LINE, WORD)
  // the pointer rests on the toolbar first, so it and the book's name are shown
  await drawPointer(page, 250, 24)
  await page.mouse.move(250, 60)
  await page.mouse.move(250, 24)
  await page.waitForTimeout(800)
  const recording = join(WORK, 'look-up-whole.webm')
  await page.screencast.start({ path: recording, size: drawn, quality: 100 })
  const started = Date.now()
  const at = (name: string): void => console.log(name, ((Date.now() - started) / 1000).toFixed(1), 's')
  await page.waitForTimeout(1300)
  await pointTo(page, word.x, word.y, 900)
  await page.waitForTimeout(250)
  await page.mouse.dblclick(word.x, word.y)
  await selectedWord(page, WORD)
  at('selected')
  await page.waitForTimeout(900)
  const button = await lookUpCommand(page).evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width * 0.6, y: r.top + r.height / 2 }
  })
  await pointTo(page, button.x, button.y, 700)
  await page.waitForTimeout(350)
  await page.mouse.click(button.x, button.y)
  await page.waitForSelector('.dict-body')
  at('looked up')
  await wholeEntryLines(page)
  await page.waitForTimeout(500)
  // out of the way of the entry, to the empty space below the poem
  await pointTo(page, 590, 640, 800)
  await page.waitForTimeout(5200)
  const seconds = (Date.now() - started) / 1000
  await page.screencast.stop()
  await Promise.all([page.waitForEvent('close'), page.close()])
  cut(recording, join(OUT, 'look-up.webm'), 0, Math.round(seconds * 10) / 10)
}

// ------------------------------------------------------------------ reading goals

const DAY = 86_400_000

/** A day as the reading statistics name it (src/renderer/src/lib/goals.ts dayKey). */
const dayKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

/**
 * Minutes read on the days before today, as a reader who keeps a goal of 30 minutes has them:
 * the last five days each over it (a streak of five), a run of twelve in the month before,
 * and shorter days scattered in between.
 */
function daysBefore(today: Date): Record<string, number> {
  const minutes: Record<number, number> = { 1: 38, 2: 52, 3: 31, 4: 41, 5: 34, 6: 12, 8: 25, 11: 46, 12: 33, 14: 18 }
  for (let d = 20; d < 32; d++) minutes[d] = 30 + ((d * 7) % 23)
  for (const d of [35, 37, 40, 43, 44, 48, 51, 55]) minutes[d] = 8 + ((d * 5) % 20)
  const days: Record<string, number> = {}
  for (const [ago, m] of Object.entries(minutes)) days[dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - Number(ago)))] = m * 60
  return days
}

/**
 * Home's reading goals in a library of Chinese classics from Project Gutenberg, as a
 * Taiwanese reader keeps it: 18 of 30 minutes read today, a streak of five days, and three
 * books finished this year. The days before today are written into library.json between two
 * starts of the app (it adds reading time only to the day it is).
 */
async function goalsShots(): Promise<void> {
  const files = await showcaseFiles()
  const userData = mkdtempSync(join(tmpdir(), 'pagewell-goals-'))
  const first = await launchApp(userData, { PAGEWELL_HIDDEN: '1' })
  try {
    await first.library.locator('.empty-state h2').waitFor()
    await importAll(first.library, [join(FIXTURES, 'xiyouji.epub'), files.hongloumeng, files.sanguo, files.shuihu, files.lunyu, files.fusheng, files.nahan])
    const year = new Date().getFullYear()
    const now = Date.now()
    const patches: [string, Record<string, unknown>][] = [
      ['三國志演義', { title: '三國演義' }],
      ['西遊記', { progress: 0.36, lastOpenedAt: now }],
      ['紅樓夢', { progress: 0.12, lastOpenedAt: now - 2 * DAY }],
      ['三國', { progress: 0.58, lastOpenedAt: now - 5 * DAY }],
      ['水滸傳', { wantToRead: true }],
      ['論語', { finished: true, finishedAt: new Date(year, 2, 14).getTime(), progress: 1, lastOpenedAt: new Date(year, 2, 14).getTime() }],
      ['浮生六記', { finished: true, finishedAt: new Date(year, 6, 2).getTime(), progress: 1, lastOpenedAt: new Date(year, 6, 2).getTime() }],
      ['吶喊', { finished: true, finishedAt: new Date(year, 9, 20).getTime(), progress: 1, lastOpenedAt: new Date(year, 9, 20).getTime() }]
    ]
    await first.library.evaluate(async (patches) => {
      await window.folio.updateSettings({ language: 'zh-TW', appearance: 'light', goals: { enabled: true, dailyMinutes: 30, yearlyBooks: 12 } })
      for (const [part, patch] of patches) {
        const { books } = await window.folio.getLibrary()
        const book = books.find((b) => b.title.includes(part))
        if (book) await window.folio.updateBook(book.id, patch)
      }
      const { books } = await window.folio.getLibrary()
      const reading = books.find((b) => b.title.includes('西遊記'))
      for (let i = 0; i < 18; i++) window.folio.addReadingTime(60, reading?.id)
    }, patches)
    await first.library.waitForTimeout(3000)
    const books = await first.library.evaluate(async () => (await window.folio.getLibrary()).books.map((b) => `${b.title} / ${b.author}`))
    console.log(books.join('\n'))
  } finally {
    await first.app.close()
  }

  const file = join(userData, 'library', 'library.json')
  const saved = JSON.parse(readFileSync(file, 'utf8'))
  const today = dayKey(new Date())
  if (Math.floor((saved.stats.days[today] ?? 0) / 60) !== 18) throw new Error(`today: ${saved.stats.days[today]} s read, not 18 minutes`)
  saved.stats.days = { ...daysBefore(new Date()), [today]: saved.stats.days[today] }
  writeFileSync(file, JSON.stringify(saved))

  const { app, library } = await launchApp(userData, { PAGEWELL_HIDDEN: '1' })
  try {
    await size(app, library, 'library', { width: 1240, height: 800 }, 1.5)
    await captionButtons(library, LIBRARY_SYMBOL)
    await library.click('nav >> text="首頁"')
    await library.waitForTimeout(1500)
    // down to the reading goals, at the foot of Home, in a window as tall as they and the
    // books finished above them: no shelf cut off at the top
    const toBottom = (): Promise<number> =>
      library.evaluate(() => {
        document.querySelector('.goals-shelf')!.scrollIntoView({ block: 'end' })
        const finished = [...document.querySelectorAll('.home-shelf')].pop()!
        let scroller = finished.parentElement!
        while (scroller.scrollHeight <= scroller.clientHeight) scroller = scroller.parentElement!
        return finished.getBoundingClientRect().top - scroller.getBoundingClientRect().top
      })
    const over = await toBottom()
    await size(app, library, 'library', { width: 1240, height: Math.round(800 - over + 20) }, 1.5)
    await toBottom()
    await library.mouse.move(1000, 22)
    await library.waitForTimeout(1200)
    await shot(library, 'goals')
    // the two cards of the goals, one above the other as a window at its narrowest has them
    // (760 wide), taken large for the 4:5 picture
    // (a window taller than Home, so the goals don't sit on its bottom edge)
    await size(app, library, 'library', { width: 760, height: 2600 }, 2.5)
    await library.evaluate(() => document.querySelector('.goals-row')!.scrollIntoView({ block: 'center' }))
    await library.mouse.move(560, 22)
    await library.waitForTimeout(1200)
    const box = await library.evaluate(() => {
      const r = document.querySelector('.goals-row')!.getBoundingClientRect()
      return { x: r.left, y: r.top, width: r.width, height: r.height }
    })
    const pad = 16
    const { data } = await sessions.get(library)!.cdp.send('Page.captureScreenshot', {
      format: 'png',
      clip: { x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad, scale: 1 }
    })
    const cards = join(OUT, 'goals-cards.png')
    writeFileSync(cards, Buffer.from(data, 'base64'))
    await draw(app, goalsPicture(cards), { width: 1080, height: 1350 }, 'goals-4x5')
  } finally {
    await app.close()
  }
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true })
  const flags = ['--txt', '--goals', '--read-aloud', '--dictionary']
  const asked = (flag: string): boolean => process.argv.includes(flag) || !flags.some((f) => process.argv.includes(f))
  if (asked('--goals')) await goalsShots()
  if (!asked('--txt') && !asked('--read-aloud') && !asked('--dictionary')) return
  const dictionaries = await serveDictionaries()
  const { app, library } = await launchApp(undefined, { PAGEWELL_HIDDEN: '1', ...dictionaries.env })
  try {
    await library.locator('.empty-state h2').waitFor()
    // the book named as the file's first lines name it, 《西遊記》 by 吳承恩
    await importAll(library, [await journeyToTheWest()])
    const { title, author } = await library.evaluate(async () => (await window.folio.getLibrary()).books[0])
    if (title !== '西遊記' || author !== '吳承恩') throw new Error(`the TXT came in as ${title} / ${author}`)
    if (asked('--txt')) {
      await txtShots(app, library)
      // README.zh-CN's page of 西游记, with the caption buttons it was taken without
      const box = { width: 1240, height: 820 }
      await draw(app, withCaptionButtons(join(ROOT, 'docs', 'screenshots', 'chinese-zh-CN.png'), box, READER_SYMBOL), box, 'chinese-zh-CN', 1.5)
    }
    if (asked('--read-aloud')) await readAloudClip(app, library)
    if (asked('--dictionary')) {
      await keepDictionaries(library)
      await importAll(library, [(await showcaseFiles()).pride])
      await dictionaryShots(app, library)
      await lookUpClip(app, library)
    }
  } finally {
    await app.close()
    await dictionaries.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
