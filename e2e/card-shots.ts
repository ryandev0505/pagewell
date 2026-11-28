// The card images in docs/screenshots: a quote card from the first chapter of 《西遊記》, and
// a reading review (summary and calendar) of a made-up year. Off screen, so nothing
// shows on the desktop: `npx tsx e2e/card-shots.ts`
import { mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { ElectronApplication, Page } from '@playwright/test'
import { importFixtures, launchApp, openReader, ROOT } from './launch'

const DOCS = join(ROOT, 'docs', 'screenshots')

/** Saves the card the dialog shows to docs/screenshots/<name>.png. */
async function saveCard(app: ElectronApplication, page: Page, dialog: string, name: string): Promise<void> {
  await app.evaluate((_electron, path) => {
    process.env.PAGEWELL_CARD_SAVE_PATH = path
  }, join(DOCS, `${name}.png`))
  await page.locator(`${dialog} button:has-text("另存圖片")`).click()
  await page.waitForSelector('.toast:has-text("已儲存圖片")', { timeout: 20_000 })
  await page.waitForSelector('.toast:has-text("已儲存圖片")', { state: 'detached', timeout: 20_000 })
  console.log('card', name)
}

/** A year of reading, made up the same way every run: about three days in five. */
function madeUpYear(bookIds: string[]): unknown {
  let seed = 7
  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647
  const stats = { days: {} as Record<string, number>, books: {} as Record<string, Record<string, number>>, hours: {} as Record<string, number[]> }
  for (let d = new Date(2026, 0, 1); d <= new Date(2026, 10, 28); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    if (random() < 0.42) continue
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const seconds = Math.round(300 + random() * 3300)
    stats.days[key] = seconds
    const id = bookIds[Math.floor(random() * bookIds.length)]
    ;(stats.books[id] ??= {})[key] = seconds
    const hours = (stats.hours[key.slice(0, 7)] ??= new Array<number>(24).fill(0))
    hours[random() < 0.6 ? 21 : 7] += seconds
  }
  return stats
}

async function main(): Promise<void> {
  process.env.PAGEWELL_HIDDEN = '1'
  const userData = mkdtempSync(join(tmpdir(), 'pagewell-cards-'))
  {
    const { app, library } = await launchApp(userData)
    await library.locator('.empty-state h2').waitFor()
    await importFixtures(library, ['alice.epub', 'xiyouji.epub', 'hongloumeng.txt'])
    await library.evaluate(() => window.folio.updateSettings({ reader: { paper: 'rice', background: 'light', typeStyle: 'ming' } as never }))

    // a quote card: the opening of 《西遊記》, in vertical lines
    const r = await openReader(app, library, '西遊記')
    await r.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
    await r.keyboard.press('Control+f')
    await r.fill('.search-panel input', '那座山正當頂上')
    await r.locator('.result-row').first().click()
    await r.keyboard.press('Escape')
    await r.waitForTimeout(1200)
    const selected = await r.evaluate(() => {
      for (const iframe of document.querySelectorAll('.reader-viewport iframe')) {
        const doc = (iframe as HTMLIFrameElement).contentDocument
        const win = (iframe as HTMLIFrameElement).contentWindow
        if (!doc || !win) continue
        const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const at = node.textContent!.indexOf('那座山正當頂上')
          if (at < 0) continue
          const range = doc.createRange()
          range.setStart(node, at)
          range.setEnd(node, Math.min(node.textContent!.length, at + 60))
          win.getSelection()!.removeAllRanges()
          win.getSelection()!.addRange(range)
          doc.dispatchEvent(new Event('selectionchange'))
          return true
        }
      }
      return false
    })
    if (!selected) throw new Error('the passage was not on the page')
    await r.waitForSelector('.selection-menu')
    await r.click('.sel-actions button:has-text("做成卡片")')
    await r.waitForSelector('.card-dialog')
    await r.click('.card-dialog [role="radio"][aria-label="直排"]')
    await saveCard(app, r, '.card-dialog', 'quote-card')
    await app.close()
  }

  // a reading review of a made-up year
  const file = join(userData, 'library', 'library.json')
  const lib = JSON.parse(readFileSync(file, 'utf8'))
  lib.stats = madeUpYear(lib.books.map((b: { id: string }) => b.id))
  lib.books.forEach((b: { finished: boolean; finishedAt: number }, i: number) => {
    b.finished = true
    b.finishedAt = new Date(2026, 2 + i * 3, 10).getTime()
  })
  writeFileSync(file, JSON.stringify(lib))
  const { app, library } = await launchApp(userData)
  try {
    await library.click('[data-testid="open-review"]')
    await library.waitForSelector('.review-dialog')
    await saveCard(app, library, '.review-dialog', 'review-summary')
    await library.click('.review-dialog .review-tabs [role="radio"]:has-text("日曆")')
    await saveCard(app, library, '.review-dialog', 'review-calendar')
  } finally {
    await app.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
