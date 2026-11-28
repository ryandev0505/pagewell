// Screenshots for README / docs: `npx tsx e2e/docs-shots.ts`
// Each window is captured from the desktop, so the Mica material and the
// Windows caption buttons look exactly as they do on screen.
import type { ElectronApplication, Page } from '@playwright/test'
import { execFileSync } from 'child_process'
import { mkdirSync } from 'fs'
import { join } from 'path'
import { importFixtures, launchApp, openReader, ROOT } from './launch'

const DOCS = join(ROOT, 'docs', 'screenshots')

/* eslint-disable @typescript-eslint/no-explicit-any */
type Kind = 'library' | 'reader' | 'audio'

/**
 * Copies the window's area of the screen (the window is kept on top while capturing).
 * The area is the window's client area in physical pixels, which for this frameless
 * window is exactly what the app draws: scaling the window's bounds by the display
 * scale, or DWM's frame bounds, can take in a pixel or two of the window behind it.
 */
async function captureWindow(app: ElectronApplication, kind: Kind, name: string): Promise<void> {
  const hwnd = await app.evaluate(({ BrowserWindow }, k) => {
    const win = BrowserWindow.getAllWindows().find((w) => {
      const url = w.webContents.getURL()
      return k === 'library' ? !url.includes('window=reader') && !url.includes('window=audio') : url.includes(`window=${k}`)
    })!
    // the highest level, so other always-on-top windows on the desktop don't end up in the shot
    win.setAlwaysOnTop(true, 'screen-saver')
    win.focus()
    return win.getNativeWindowHandle().readBigUInt64LE(0).toString()
  }, kind)
  await new Promise((r) => setTimeout(r, 700))
  const file = join(DOCS, `${name}.png`)
  const ps = `
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices;
public class DPI { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }
"@
[DPI]::SetProcessDPIAware() | Out-Null
Add-Type @"
using System; using System.Runtime.InteropServices;
public struct RECT { public int Left, Top, Right, Bottom; }
public struct POINT { public int X, Y; }
public class Client {
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref POINT p);
}
"@
$h = [IntPtr]${hwnd}
$r = New-Object RECT; [Client]::GetClientRect($h, [ref]$r) | Out-Null
$p = New-Object POINT; [Client]::ClientToScreen($h, [ref]$p) | Out-Null
$bmp = New-Object System.Drawing.Bitmap $r.Right, $r.Bottom
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($p.X, $p.Y, 0, 0, $bmp.Size)
$bmp.Save('${file.replace(/\\/g, '\\\\')}')
`
  execFileSync('powershell.exe', ['-NoProfile', '-Command', ps])
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.setAlwaysOnTop(false)))
  console.log('shot', name)
}

async function placeWindow(app: ElectronApplication, kind: Kind, width: number, height: number): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, { k, width, height }) => {
      const win = BrowserWindow.getAllWindows().find((w) => {
        const url = w.webContents.getURL()
        return k === 'library' ? !url.includes('window=reader') && !url.includes('window=audio') : url.includes(`window=${k}`)
      })!
      win.setBounds({ x: 60, y: 40, width, height })
    },
    { k: kind, width, height }
  )
}

async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
  await page.waitForTimeout(1200)
}

/** keep the reader's toolbar visible (it fades while reading) */
async function wake(page: Page): Promise<void> {
  await page.mouse.move(500, 420)
  await page.mouse.move(520, 440)
  await page.waitForTimeout(250)
}

/** move off a toolbar button just clicked, so its tooltip isn't in the shot */
async function rest(page: Page): Promise<void> {
  await page.mouse.move(300, 640)
  await page.waitForTimeout(400)
}

async function selectText(page: Page): Promise<void> {
  for (let i = 0; i < 10; i++) {
    for (const frame of page.frames().filter((f) => f !== page.mainFrame())) {
      await frame
        .evaluate(() => {
          const p = [...document.querySelectorAll('p')].find((el) => {
            const r = el.getBoundingClientRect()
            return (el.textContent ?? '').length > 120 && r.left >= 0 && r.left < window.innerWidth && r.top > 0
          })
          const node = p && document.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode()
          if (!node) return
          const range = document.createRange()
          range.setStart(node, 0)
          range.setEnd(node, Math.min(48, (node.textContent ?? '').length))
          window.getSelection()!.removeAllRanges()
          window.getSelection()!.addRange(range)
          document.dispatchEvent(new Event('selectionchange'))
        })
        .catch(() => undefined)
    }
    await page.waitForTimeout(600)
    if (await page.locator('.selection-menu').count()) return
  }
}

/**
 * The screenshots of README.zh-CN.md: the Simplified Chinese interface, and a Simplified
 * book set in the Simplified face of 思源宋體, across the page and in vertical lines.
 * `npx tsx e2e/docs-shots.ts --zh-CN` takes only these.
 */
async function simplifiedShots(app: ElectronApplication, library: Page): Promise<void> {
  await importFixtures(library, ['xiyouji-simplified.epub'])
  await library.evaluate(async () => {
    const s = await window.folio.getLibrary()
    const classics = s.collections?.find((c: any) => c.name === '經典名著')
    if (classics) await window.folio.renameCollection(classics.id, '经典名著')
    // a mainland reader's shelf: the books by their Chinese names, the Simplified edition
    // in Continue reading rather than the Traditional one
    for (const b of s.books) {
      if (b.title.includes('西游记')) await window.folio.updateBook(b.id, { author: '吴承恩', progress: 0.08, lastOpenedAt: Date.now() + 1000 })
      if (b.title.includes('西遊記')) await window.folio.updateBook(b.id, { lastOpenedAt: 0 })
      if (b.title.includes('hongloumeng')) await window.folio.updateBook(b.id, { title: '红楼梦', author: '曹雪芹' })
    }
    await window.folio.updateSettings({ language: 'zh-CN' })
  })
  await library.click('nav >> text="首页"')
  await library.waitForTimeout(600)
  await captureWindow(app, 'library', 'library-zh-CN')

  await library.evaluate(() => window.folio.updateSettings({ reader: { paper: 'rice', typeStyle: 'ming' } as any }))
  const zh = await openReader(app, library, '西游记')
  await waitReady(zh)
  await placeWindow(app, 'reader', 1240, 820)
  for (let i = 0; i < 3; i++) await zh.keyboard.press('ArrowRight')
  await zh.waitForTimeout(800)
  await wake(zh)
  await captureWindow(app, 'reader', 'chinese-zh-CN')
  await zh.click('button[aria-label="阅读设置"]')
  await zh.waitForTimeout(500)
  await rest(zh)
  await captureWindow(app, 'reader', 'reading-settings-zh-CN')
  // the same book in vertical lines, into the first chapter's prose
  await zh.locator('.rp-chinese .rp-toggle:has-text("竖排") button').click()
  await zh.keyboard.press('Escape')
  await zh.waitForTimeout(1500)
  for (let i = 0; i < 4; i++) await zh.keyboard.press('ArrowLeft')
  await zh.waitForTimeout(1000)
  await wake(zh)
  await rest(zh)
  await captureWindow(app, 'reader', 'vertical-zh-CN')
  await zh.click('button[aria-label="阅读设置"]')
  await zh.locator('.rp-chinese .rp-toggle:has-text("竖排") button').click()
  await zh.close()
  await library.evaluate(() => window.folio.updateSettings({ language: 'zh-TW', reader: { paper: 'white', typeStyle: 'book' } as any }))
}

async function main(): Promise<void> {
  mkdirSync(DOCS, { recursive: true })
  const { app, library } = await launchApp()
  try {
    await importFixtures(library, ['alice.epub', 'xiyouji.epub', 'sample.pdf', 'hongloumeng.txt', 'tone-audiobook.wav'])
    await library.evaluate(async () => {
      // (no named helper functions in here: tsx would inject __name into the page)
      const s = await window.folio.getLibrary()
      const ids: Record<string, string> = {}
      for (const b of s.books) {
        for (const part of ['Sample PDF', 'hongloumeng', 'Alice', '西遊記']) if (b.title.includes(part)) ids[part] = b.id
      }
      await window.folio.updateBook(ids['Sample PDF'], { finished: true, finishedAt: Date.now() })
      await window.folio.updateBook(ids.hongloumeng, { wantToRead: true })
      await window.folio.updateBook(ids.Alice, { progress: 0.37, lastOpenedAt: Date.now() })
      await window.folio.updateBook(ids['西遊記'], { progress: 0.12, lastOpenedAt: Date.now() - 60_000 })
      await window.folio.createCollection('經典名著', [ids.Alice, ids['西遊記'], ids.hongloumeng])
      for (let i = 0; i < 14; i++) window.folio.addReadingTime(60)
      await window.folio.updateSettings({ appearance: 'light', language: 'zh-TW' })
    })
    await placeWindow(app, 'library', 1240, 800)
    await library.mouse.move(5, 300)
    if (process.argv.includes('--zh-CN')) {
      await simplifiedShots(app, library)
      return
    }

    // ---------------------------------------------------------------- library
    await library.click('nav >> text="首頁"')
    await captureWindow(app, 'library', 'library')
    await library.click('nav >> text="全部"')
    await captureWindow(app, 'library', 'library-all')
    await library.evaluate(() => window.folio.updateSettings({ libraryView: 'list' }))
    await captureWindow(app, 'library', 'library-list')
    await library.evaluate(() => window.folio.updateSettings({ libraryView: 'grid' }))
    await library.click('nav >> text="已讀完"')
    await captureWindow(app, 'library', 'finished')
    await library.keyboard.press('Control+,')
    await captureWindow(app, 'library', 'settings')
    await library.click('nav >> text="免費書庫"')
    await library.locator('[data-shelf="gutenberg-popular"] .store-tile').first().waitFor({ timeout: 90_000 }).catch(() => undefined)
    await library.waitForTimeout(2500)
    await captureWindow(app, 'library', 'free-books')
    await library.keyboard.press('Control+f')
    await library.keyboard.type('alice')
    await library.waitForTimeout(3500)
    await captureWindow(app, 'library', 'search')
    await library.evaluate(() => window.folio.updateSettings({ appearance: 'dark' }))
    await library.click('nav >> text="首頁"')
    await library.evaluate(() => document.querySelector('.goals-shelf')?.scrollIntoView())
    await captureWindow(app, 'library', 'library-dark')
    await library.evaluate(() => window.folio.updateSettings({ appearance: 'light' }))

    // ----------------------------------------------------------------- reader
    const r = await openReader(app, library, 'Alice')
    await waitReady(r)
    await placeWindow(app, 'reader', 1240, 820)
    await r.click('button[aria-label="目錄"]')
    await r.click('.toc-row:has-text("CHAPTER I.")')
    await r.waitForTimeout(1200)
    await wake(r)
    await captureWindow(app, 'reader', 'reader')
    await r.click('button[aria-label="閱讀設定"]')
    await r.waitForTimeout(500)
    await rest(r)
    await captureWindow(app, 'reader', 'reading-settings')
    await r.click('.paper-swatch[aria-label="宣紙"]')
    await r.click('.type-item[aria-label="書卷"]')
    await r.waitForTimeout(1200)
    await r.keyboard.press('Escape')
    await r.waitForTimeout(600)
    await wake(r)
    await captureWindow(app, 'reader', 'paper-rice')
    await r.click('button[aria-label="閱讀設定"]')
    await r.click('.paper-swatch[aria-label="牛皮紙"]')
    await r.keyboard.press('Escape')
    await r.click('button[aria-label="目錄"]')
    await rest(r)
    await captureWindow(app, 'reader', 'table-of-contents')
    await r.keyboard.press('Escape')
    await r.click('button[aria-label="搜尋"]')
    await r.fill('.search-panel input', 'Rabbit')
    await r.waitForTimeout(2000)
    await r.click('.result-row >> nth=4')
    await r.waitForTimeout(1000)
    await rest(r)
    await captureWindow(app, 'reader', 'search-in-book')
    await r.keyboard.press('Escape')
    await r.click('button[aria-label="閱讀設定"]')
    await r.click('.reading-pane button[role="radio"][aria-label="深色"]')
    await r.click('.paper-swatch[aria-label="白紙"]')
    await r.click('.type-item[aria-label="原書"]')
    await r.keyboard.press('Escape')
    await r.waitForTimeout(800)
    await selectText(r)
    await captureWindow(app, 'reader', 'selection-menu')
    await r.click('.sel-color >> nth=0')
    await r.waitForTimeout(400)
    await r.click('button[aria-label="筆記與書籤"]')
    await r.waitForTimeout(800)
    await wake(r)
    await captureWindow(app, 'reader', 'notes')
    await r.click('button[aria-label="筆記與書籤"]')
    await r.click('button[aria-label="閱讀設定"]')
    await r.click('.reading-pane button[role="radio"][aria-label="淺色"]')
    await r.keyboard.press('Escape')
    await r.close()

    // a Chinese classic on rice paper, in the Chinese serif type style
    await library.evaluate(() => window.folio.updateSettings({ reader: { paper: 'rice', typeStyle: 'ming' } as any }))
    const zh = await openReader(app, library, '西遊記')
    await waitReady(zh)
    await placeWindow(app, 'reader', 1240, 820)
    for (let i = 0; i < 3; i++) await zh.keyboard.press('ArrowRight')
    await zh.waitForTimeout(800)
    await wake(zh)
    await captureWindow(app, 'reader', 'chinese')
    // the same book in vertical lines, a few pages on
    await zh.click('button[aria-label="閱讀設定"]')
    await zh.locator('.rp-chinese .rp-toggle:has-text("直排") button').click()
    await zh.keyboard.press('Escape')
    await zh.waitForTimeout(1500)
    // into the first chapter's prose, past the e-text's own header
    for (let i = 0; i < 4; i++) await zh.keyboard.press('ArrowLeft')
    await zh.waitForTimeout(1000)
    await wake(zh)
    await rest(zh)
    await captureWindow(app, 'reader', 'vertical')
    await zh.click('button[aria-label="閱讀設定"]')
    await zh.locator('.rp-chinese .rp-toggle:has-text("直排") button').click()
    await zh.close()
    await library.evaluate(() => window.folio.updateSettings({ reader: { paper: 'white', typeStyle: 'book' } as any }))

    const pdf = await openReader(app, library, 'Sample PDF')
    await waitReady(pdf)
    await placeWindow(app, 'reader', 1240, 820)
    await pdf.waitForTimeout(1200)
    await wake(pdf)
    await captureWindow(app, 'reader', 'pdf')
    await pdf.close()

    const audio = await openReader(app, library, 'tone-audiobook')
    await audio.waitForSelector('.audio-root')
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=audio'))!
      win.setBounds({ x: 60, y: 40, width: 420, height: 700 })
    })
    await audio.waitForTimeout(800)
    await captureWindow(app, 'audio', 'audio-player')
    await audio.close()

    // ------------------------------------------- English interface (README.md)
    await library.evaluate(async () => {
      const s = await window.folio.getLibrary()
      const classics = s.collections?.find((c: any) => c.name === '經典名著')
      if (classics) await window.folio.renameCollection(classics.id, 'Classics')
      await window.folio.updateSettings({ language: 'en' })
    })
    await library.click('nav >> text="Home"')
    await library.evaluate(() => document.querySelectorAll('*').forEach((el) => el.scrollTop && (el.scrollTop = 0)))
    await library.waitForTimeout(400)
    await captureWindow(app, 'library', 'library-en')
    const en = await openReader(app, library, 'Alice')
    await waitReady(en)
    await placeWindow(app, 'reader', 1240, 820)
    await en.waitForTimeout(1200)
    await wake(en)
    await captureWindow(app, 'reader', 'reader-en')
    await en.close()

    // ------------------------------------- Simplified Chinese interface (README.zh-CN.md)
    await library.evaluate(async () => {
      const s = await window.folio.getLibrary()
      const classics = s.collections?.find((c: any) => c.name === 'Classics')
      if (classics) await window.folio.renameCollection(classics.id, '經典名著')
    })
    await simplifiedShots(app, library)
  } finally {
    await app.close()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
