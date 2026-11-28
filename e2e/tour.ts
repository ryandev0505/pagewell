// Visual tour of every major feature: `npx tsx e2e/tour.ts [only]`
// Saves screenshots to e2e/screenshots and prints renderer errors.
import type { Frame, Page } from '@playwright/test'
import { mkdirSync } from 'fs'
import { join } from 'path'
import { importFixtures, launchApp, openReader, SHOTS } from './launch'

const only = process.argv[2]
const errors: string[] = []

function watch(page: Page, name: string): void {
  page.on('pageerror', (e) => {
    errors.push(`[${name}] ${e.message}`)
    console.log(`[${name}:pageerror]`, e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') console.log(`[${name}:${m.type()}]`, m.text().slice(0, 300))
  })
}

async function shot(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(350)
  await page.screenshot({ path: join(SHOTS, `${name}.png`) })
  console.log('shot', name)
}

async function waitReady(page: Page): Promise<void> {
  await page.waitForSelector('.reader-root', { timeout: 30_000 })
  await page.waitForFunction(() => !document.querySelector('.reader-overlay'), null, { timeout: 30_000 })
  await page.waitForTimeout(800)
}

async function contentFrame(page: Page): Promise<Frame> {
  for (let i = 0; i < 40; i++) {
    const frame = page.frames().find((f) => f !== page.mainFrame() && f.url().startsWith('blob:'))
    if (frame) return frame
    await page.waitForTimeout(150)
  }
  throw new Error('no content frame')
}

/** Select the first N characters of the first long paragraph inside the EPUB iframe. */
async function selectText(page: Page, chars = 60): Promise<void> {
  const frames = page.frames().filter((f) => f !== page.mainFrame())
  for (const frame of frames) {
    const ok = await frame
      .evaluate((n) => {
        const ps = [...document.querySelectorAll('p')].filter((p) => (p.textContent ?? '').length > n + 20)
        const p = ps.find((el) => {
          const r = el.getBoundingClientRect()
          return r.width > 0 && r.left >= 0 && r.left < window.innerWidth && r.top >= 0 && r.top < window.innerHeight
        })
        if (!p) return false
        const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
        const node = walker.nextNode()
        if (!node || (node.textContent ?? '').length < 10) return false
        const range = document.createRange()
        range.setStart(node, 0)
        range.setEnd(node, Math.min(n, (node.textContent ?? '').length))
        const sel = window.getSelection()!
        sel.removeAllRanges()
        sel.addRange(range)
        document.dispatchEvent(new Event('selectionchange'))
        return true
      }, chars)
      .catch(() => false)
    if (ok) {
      await page.waitForTimeout(700)
      return
    }
  }
  throw new Error('could not select text')
}

async function main(): Promise<void> {
  mkdirSync(SHOTS, { recursive: true })
  const { app, library } = await launchApp()
  watch(library, 'library')
  try {
    await importFixtures(library, ['alice.epub', 'xiyouji.epub', 'sample.pdf', 'hongloumeng.txt'])
    await library.waitForTimeout(500)

    // ---------------------------------------------------------- EPUB (English)
    if (!only || only === 'epub') {
      const r = await openReader(app, library, 'Alice')
      watch(r, 'alice')
      await waitReady(r)
      for (let i = 0; i < 4; i++) {
        await r.keyboard.press('ArrowRight')
        await r.waitForTimeout(250)
      }
      await r.mouse.move(600, 300)
      await shot(r, '10-epub-page')

      await r.click('button[aria-label="閱讀設定"]')
      await shot(r, '11-epub-appearance')
      await r.click('.paper-swatch[aria-label="牛皮紙"]')
      await r.click('.type-item[aria-label="典雅"]')
      await r.waitForTimeout(500)
      await shot(r, '12-epub-kraft')
      await r.click('.rp-size-step.large')
      await r.click('.rp-size-step.large')
      await r.waitForTimeout(800)
      await r.keyboard.press('Escape')
      await shot(r, '13-epub-larger-font')

      await r.click('button[aria-label="目錄"]')
      await shot(r, '14-epub-toc')
      await r.click('.toc-row >> nth=5')
      await r.waitForTimeout(800)
      await shot(r, '15-epub-after-toc')

      await r.click('button[aria-label="搜尋"]')
      await r.fill('.search-panel input', 'Rabbit')
      await r.waitForTimeout(2500)
      await shot(r, '16-epub-search')
      await r.click('.result-row >> nth=3')
      await r.waitForTimeout(900)
      await shot(r, '17-epub-search-result')
      await r.keyboard.press('Escape')

      await selectText(r, 50)
      await shot(r, '18-epub-selection-menu')
      await r.click('.sel-color >> nth=1')
      await r.waitForTimeout(500)
      // right-click on selected text → context menu
      await selectText(r, 40)
      await r.keyboard.press('Escape')
      const at = await r.evaluate(() => {
        for (const f of document.querySelectorAll('iframe')) {
          const sel = (f as HTMLIFrameElement).contentWindow?.getSelection()
          if (!sel || sel.isCollapsed || !sel.rangeCount) continue
          const rr = sel.getRangeAt(0).getBoundingClientRect()
          const fr = f.getBoundingClientRect()
          return { x: fr.left + rr.left + 30, y: fr.top + rr.top + rr.height / 2 }
        }
        return null
      })
      if (at) {
        await r.mouse.click(at.x, at.y, { button: 'right' })
        await shot(r, '18b-epub-context-menu')
        await r.keyboard.press('Escape')
      }
      await selectText(r, 25)
      await r.click('.sel-actions button >> nth=0') // add note
      await r.keyboard.type('Remember this passage.')
      await shot(r, '19-epub-note-editor')
      await r.click('.note-actions .btn')
      await r.click('button[aria-label="標示與附註"]')
      await shot(r, '20-epub-notes-sidebar')
      await r.click('button[aria-label="標示與附註"]')

      await r.click('.bookmark-btn')
      await r.waitForTimeout(300)
      await shot(r, '21-epub-bookmarked')

      // scrolling view
      await r.click('button[aria-label="閱讀設定"]')
      await r.click('button[aria-label="垂直捲動"]')
      await r.waitForTimeout(1500)
      await r.keyboard.press('Escape')
      await shot(r, '22-epub-scrolled')
      await r.mouse.move(700, 500)
      await r.mouse.wheel(0, 1500)
      await r.waitForTimeout(900)
      await shot(r, '23-epub-scrolled-down')

      // dark theme + back to paginated
      await r.click('button[aria-label="閱讀設定"]')
      await r.click('.reading-pane button[role="radio"][aria-label="深色"]')
      await r.click('button[aria-label="翻頁"]')
      await r.waitForTimeout(1500)
      await r.keyboard.press('Escape')
      await shot(r, '24-epub-night-paginated')
      // reset appearance for the other books
      await r.click('button[aria-label="閱讀設定"]')
      await r.click('.reading-pane button[role="radio"][aria-label="淺色"]')
      await r.click('.paper-swatch[aria-label="白紙"]')
      await r.click('.type-item[aria-label="原書"]')
      await r.click('.rp-size-step.small')
      await r.click('.rp-size-step.small')
      await r.waitForTimeout(600)
      await r.close()
    }

    // ---------------------------------------------------------- EPUB (Chinese)
    if (!only || only === 'zh') {
      const r = await openReader(app, library, '西遊記')
      watch(r, 'xiyouji')
      await waitReady(r)
      for (let i = 0; i < 3; i++) {
        await r.keyboard.press('ArrowRight')
        await r.waitForTimeout(250)
      }
      await shot(r, '30-zh-epub')
      await r.close()
    }

    // ---------------------------------------------------------- TXT
    if (!only || only === 'txt') {
      const r = await openReader(app, library, 'hongloumeng')
      watch(r, 'txt')
      await waitReady(r)
      await r.click('button[aria-label="目錄"]')
      await shot(r, '40-txt-toc')
      await r.click('.toc-row >> nth=2')
      await r.waitForTimeout(900)
      await shot(r, '41-txt-chapter')
      await r.close()
    }

    // ---------------------------------------------------------- PDF
    if (!only || only === 'pdf') {
      const r = await openReader(app, library, 'Sample PDF')
      watch(r, 'pdf')
      await waitReady(r)
      await shot(r, '50-pdf-paginated')
      await r.keyboard.press('ArrowRight')
      await r.waitForTimeout(600)
      await shot(r, '51-pdf-next')
      await r.click('button[aria-label="目錄"]')
      await r.waitForTimeout(800)
      await shot(r, '52-pdf-thumbs')
      await r.keyboard.press('Escape')
      await r.click('button[aria-label="閱讀設定"]')
      await r.click('button[aria-label="垂直捲動"]')
      await r.waitForTimeout(1200)
      await r.keyboard.press('Escape')
      await r.mouse.move(700, 500)
      await r.mouse.wheel(0, 900)
      await r.waitForTimeout(900)
      await shot(r, '53-pdf-scrolled')
      await r.click('button[aria-label="搜尋"]')
      await r.fill('.search-panel input', 'trace')
      await r.waitForTimeout(2000)
      await r.click('.result-row >> nth=2')
      await r.waitForTimeout(900)
      await shot(r, '54-pdf-search')
      await r.keyboard.press('Escape')
      // highlight via text layer selection
      const ok = await r.evaluate(() => {
        const spans = [...document.querySelectorAll('.textLayer span')].filter((s) => {
          const b = s.getBoundingClientRect()
          return (s.textContent ?? '').length > 20 && b.top > 80 && b.bottom < window.innerHeight - 60
        })
        const span = spans[0]
        if (!span?.firstChild) return false
        const range = document.createRange()
        range.setStart(span.firstChild, 0)
        range.setEnd(span.firstChild, Math.min(20, span.firstChild.textContent!.length))
        const sel = window.getSelection()!
        sel.removeAllRanges()
        sel.addRange(range)
        const b = span.getBoundingClientRect()
        span.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: b.left + 5, clientY: b.top + 5 }))
        return true
      })
      console.log('pdf selection', ok)
      await r.waitForTimeout(500)
      await shot(r, '55-pdf-selection')
      if (ok) {
        await r.click('.sel-color >> nth=0')
        await r.waitForTimeout(500)
        await shot(r, '56-pdf-highlight')
      }
      // back to paginated for next runs
      await r.click('button[aria-label="閱讀設定"]')
      await r.click('button[aria-label="翻頁"]')
      await r.waitForTimeout(600)
      await r.close()
    }

    await library.bringToFront()
    await library.click('text=首頁')
    await shot(library, '60-library-home-after')
    await library.click('nav >> text="全部"')
    await shot(library, '61-library-all-after')
    await library.click('button[aria-label="顯示方式"]')
    await shot(library, '61b-library-view-menu')
    await library.click('.menu-item:has-text("列表")')
    await shot(library, '62-library-list')
    await library.click('button[aria-label="顯示方式"]')
    await library.click('.menu-item:has-text("圖像")')
    await library.click('.book-tile >> nth=0', { button: 'right' })
    await shot(library, '63-library-context-menu')
    await library.keyboard.press('Escape')
  } finally {
    await app.close()
  }
  console.log(errors.length ? `\n${errors.length} page errors:\n${errors.join('\n')}` : '\nno page errors')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
