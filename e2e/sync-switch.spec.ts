import { expect, Page, test } from '@playwright/test'
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { launchApp } from './launch'

// Turning sync on and off copies every book. The app stood still until it was done: minutes, for
// a large library, or for files a cloud drive has yet to download.

const BOOKS = 3
const MB = 150

/** A library of large books, as this PC has it before sync. */
function largeLibrary(): { userData: string; folder: string; ids: string[] } {
  const userData = mkdtempSync(join(tmpdir(), 'pagewell-e2e-'))
  const folder = mkdtempSync(join(tmpdir(), 'pagewell-cloud-'))
  const root = join(userData, 'library')
  for (const dir of ['books', 'data', 'covers']) mkdirSync(join(root, dir), { recursive: true })
  const ids = Array.from({ length: BOOKS }, (_, i) => `00000000-0000-4000-8000-00000000000${i}`)
  const block = Buffer.alloc(1024 * 1024)
  ids.forEach((id, i) => {
    block.fill(i + 1)
    const fd = openSync(join(root, 'books', `${id}.pdf`), 'w')
    for (let n = 0; n < MB; n++) writeSync(fd, block)
    closeSync(fd)
    writeFileSync(join(root, 'data', `${id}.json`), JSON.stringify({ location: `${i + 2}`, progress: 0.2, annotations: [], bookmarks: [] }))
  })
  const books = ids.map((id, i) => ({ id, title: `Large ${i}`, author: '', format: 'pdf', fileName: `${id}.pdf`, originalPath: '', fileSize: MB * 1024 * 1024, hash: `hash-${i}`, addedAt: 1, progress: 0.2, finished: false, wantToRead: false, hasCover: false, coverVersion: 0, metadataReady: true, order: i }))
  writeFileSync(join(root, 'library.json'), JSON.stringify({ version: 1, books, collections: [], settings: {}, stats: { days: {} } }))
  return { userData, folder, ids }
}

/** Presses the switch in Settings, and the first button of the question it asks. */
async function pressSwitch(library: Page): Promise<void> {
  await library.keyboard.press('Control+,')
  await library.getByRole('switch', { name: '在多台電腦之間同步收藏、書籤與畫線' }).click()
  await library.locator('.dialog .push-btn.primary').click()
}

/** How long the main process is silent at most, until `over`. */
function longestSilence(library: Page): Promise<number> {
  return library.evaluate(async () => {
    let longest = 0
    let copying = true
    let seen = false
    const off = window.folio.onSyncProgress((p) => {
      seen ||= !!p
      copying = !!p
    })
    const until = Date.now() + 60_000
    while ((copying || !seen) && Date.now() < until) {
      const asked = performance.now()
      await window.folio.getSyncInfo()
      longest = Math.max(longest, performance.now() - asked)
      await new Promise((done) => setTimeout(done, 5))
    }
    off()
    return longest
  })
}

test('the books being copied are told of in a dialog, whose only way out stops them', async () => {
  const run = await launchApp()
  try {
    await expect(run.library.locator('.empty-state h2')).toBeVisible()
    const tell = (progress: { done: number; total: number } | null): Promise<void> =>
      run.app.evaluate(({ BrowserWindow }, progress) => BrowserWindow.getAllWindows()[0].webContents.send('event:sync-progress', progress), progress)
    const stopped = run.app.evaluate(({ ipcMain }) => new Promise<boolean>((done) => ipcMain.once('sync:cancel', () => done(true))))
    await tell({ done: 300 * 1024 * 1024, total: 1000 * 1024 * 1024 })
    const dialog = run.library.getByRole('alertdialog', { name: '正在複製書籍' })
    await expect(dialog).toContainText('頁頁會重新啟動')
    await expect(dialog).toContainText('300 MB / 1000 MB')
    await expect(dialog.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '30')
    const cancel = dialog.getByRole('button', { name: '取消' })
    await expect(cancel).toBeFocused()
    await cancel.click()
    expect(await stopped).toBe(true)
    await tell(null)
    await expect(dialog).toHaveCount(0)
  } finally {
    await run.app.close()
  }
})

test('turned on and off with large books, the app answers meanwhile and can be stopped', async () => {
  const { userData, folder, ids } = largeLibrary()
  const env = { PAGEWELL_SYNC_FOLDER: folder }
  const cloud = join(folder, 'Pagewell Library')
  const place = (root: string, id: string): unknown => JSON.parse(readFileSync(join(root, 'data', `${id}.json`), 'utf8')).location
  let run = await launchApp(userData, env)
  try {
    // stopped as it begins: nothing has changed, and nothing is left in the folder
    await run.library.evaluate(() => {
      const off = window.folio.onSyncProgress((p) => {
        if (p) window.folio.cancelSync()
        else off()
      })
    })
    await pressSwitch(run.library)
    await expect.poll(() => existsSync(join(cloud, 'books')) && readdirSync(join(cloud, 'books')).length).toBe(0)
    const dialog = run.library.getByRole('alertdialog', { name: '正在複製書籍' })
    await expect(dialog).toHaveCount(0)
    await run.library.waitForTimeout(500)
    expect((await run.library.evaluate(() => window.folio.getSyncInfo())).enabled).toBe(false)
    expect(readdirSync(join(cloud, 'books'))).toEqual([])
    expect(await run.library.evaluate(async () => (await window.folio.getLibrary()).books.length)).toBe(BOOKS)

    // turned on: the app restarts with the library in the folder
    const gone = run.app.waitForEvent('close')
    const silence = longestSilence(run.library)
    await pressSwitch(run.library)
    expect(await silence).toBeLessThan(400)
    await gone
    expect(readdirSync(join(cloud, 'books')).sort()).toEqual(ids.map((id) => `${id}.pdf`))
    for (const id of ids) expect(statSync(join(cloud, 'books', `${id}.pdf`)).size).toBe(MB * 1024 * 1024)
    expect(place(cloud, ids[1])).toBe('3')

    // turned off: it is back on this PC, whole, and the library of before is kept
    run = await launchApp(userData, env)
    expect((await run.library.evaluate(() => window.folio.getSyncInfo())).enabled).toBe(true)
    await run.library.evaluate((id) => window.folio.saveBookData(id, { location: '9', progress: 0.9 }), ids[1])
    const goneAgain = run.app.waitForEvent('close')
    const silenceOff = longestSilence(run.library)
    await pressSwitch(run.library)
    expect(await silenceOff).toBeLessThan(400)
    await goneAgain
    const here = join(userData, 'library')
    expect(readdirSync(join(here, 'books')).sort()).toEqual(ids.map((id) => `${id}.pdf`))
    expect(place(here, ids[1])).toBe('9')
    expect(existsSync(`${here}.incoming`)).toBe(false)
    expect(readdirSync(userData).filter((name) => name.startsWith('library.before-sync-'))).toHaveLength(1)
    run = await launchApp(userData, env)
    expect((await run.library.evaluate(() => window.folio.getSyncInfo())).enabled).toBe(false)
    expect(await run.library.evaluate(async () => (await window.folio.getLibrary()).books.length)).toBe(BOOKS)
  } finally {
    await run.app.close()
    for (const dir of [userData, folder]) rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})
