import { expect, Page, test } from '@playwright/test'
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { importFixtures, launchApp, openReader } from './launch'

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

/** Starts the app on it, and waits until it shows the books: its shortcuts work from then on. */
async function start(userData: string, env: Record<string, string>): Promise<Awaited<ReturnType<typeof launchApp>>> {
  const run = await launchApp(userData, env)
  await expect(run.library.getByText('Large 1').first()).toBeVisible()
  return run
}

/** Presses the switch in Settings, and the first button of the question it asks. */
async function pressSwitch(library: Page): Promise<void> {
  await library.keyboard.press('Control+,')
  await library.getByRole('switch', { name: '在多台電腦之間同步收藏、書籤與畫線' }).click()
  await library.locator('.dialog .push-btn.primary').click()
}

interface Answers {
  count: number
  /** the longest that one took, in ms */
  longest: number
}

/** How the main process answers as the books are copied: told as it goes, for the app quits at the end. */
async function answers(library: Page): Promise<Answers> {
  const all: Answers = { count: 0, longest: 0 }
  library.on('console', (message) => {
    const told = /^answered in (\d+)$/.exec(message.text())
    if (told) Object.assign(all, { count: all.count + 1, longest: Math.max(all.longest, Number(told[1])) })
  })
  await library.evaluate(() => {
    let copying = false
    window.folio.onSyncProgress((p) => (copying = !!p?.total && !p.moving))
    const ask = async (): Promise<void> => {
      const asked = performance.now()
      await window.folio.getSyncInfo()
      if (copying) console.log(`answered in ${Math.round(performance.now() - asked)}`)
      setTimeout(() => void ask(), 5)
    }
    void ask()
  })
  return all
}

/** It went on answering: copied at once, a file or all of them, it would have hardly, or only seconds later. */
function expectAnswers({ count, longest }: Answers): void {
  expect(count).toBeGreaterThan(10)
  expect(longest).toBeLessThan(1000)
}

/** The copies of books in a folder that were not taken yet. */
const unfinished = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.part')) : [])

test('the books being copied are told of in a dialog, whose only way out stops them', async () => {
  const run = await launchApp()
  try {
    await expect(run.library.locator('.empty-state h2')).toBeVisible()
    const tell = (progress: { done: number; total: number; moving?: true } | null): Promise<void> =>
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
    // the library moves: there is no way back any more
    await tell({ done: 1, total: 1, moving: true })
    await expect(dialog).toContainText('馬上會重新啟動')
    await expect(cancel).toBeDisabled()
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
  let run = await start(userData, env)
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
    const turningOn = await answers(run.library)
    await pressSwitch(run.library)
    await gone
    expectAnswers(turningOn)
    expect(readdirSync(join(cloud, 'books')).sort()).toEqual(ids.map((id) => `${id}.pdf`))
    for (const id of ids) expect(statSync(join(cloud, 'books', `${id}.pdf`)).size).toBe(MB * 1024 * 1024)
    expect(place(cloud, ids[1])).toBe('3')

    // turned off: it is back on this PC, whole, and the library of before is kept
    run = await start(userData, env)
    expect((await run.library.evaluate(() => window.folio.getSyncInfo())).enabled).toBe(true)
    await run.library.evaluate((id) => window.folio.saveBookData(id, { location: '9', progress: 0.9 }), ids[1])
    const goneAgain = run.app.waitForEvent('close')
    const turningOff = await answers(run.library)
    await pressSwitch(run.library)
    await goneAgain
    expectAnswers(turningOff)
    const here = join(userData, 'library')
    expect(readdirSync(join(here, 'books')).sort()).toEqual(ids.map((id) => `${id}.pdf`))
    expect(place(here, ids[1])).toBe('9')
    expect(existsSync(`${here}.incoming`)).toBe(false)
    expect(readdirSync(userData).filter((name) => name.startsWith('library.before-sync-'))).toHaveLength(1)
    run = await start(userData, env)
    expect((await run.library.evaluate(() => window.folio.getSyncInfo())).enabled).toBe(false)
    expect(await run.library.evaluate(async () => (await window.folio.getLibrary()).books.length)).toBe(BOOKS)
  } finally {
    await run.app.close()
    for (const dir of [userData, folder]) rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('quit while books are copied, it leaves nothing; ended by force, the next start clears what is left', async () => {
  const { userData, folder } = largeLibrary()
  const env = { PAGEWELL_SYNC_FOLDER: folder }
  const cloudBooks = join(folder, 'Pagewell Library', 'books')
  const note = join(userData, 'unfinished-copies.json')
  let run = await start(userData, env)
  try {
    // (as the first bytes are copied)
    const gone = run.app.waitForEvent('close')
    await run.library.evaluate(() => {
      window.folio.onSyncProgress((p) => p?.done && window.folio.quit())
      void window.folio.enableSync()
    })
    await gone
    expect(unfinished(cloudBooks)).toEqual([])
    expect(existsSync(note)).toBe(false)

    run = await start(userData, env)
    expect((await run.library.evaluate(() => window.folio.getSyncInfo())).enabled).toBe(false)
    const killed = run.app.waitForEvent('close')
    await run.app.evaluate(({ webContents }) => {
      const send = webContents.getAllWebContents()[0]
      const tell = send.send.bind(send)
      send.send = (channel: string, ...args: unknown[]) => {
        if (channel === 'event:sync-progress' && (args[0] as { done: number } | null)?.done) process.kill(process.pid, 'SIGKILL')
        tell(channel, ...args)
      }
    })
    await run.library.evaluate(() => void window.folio.enableSync()).catch(() => undefined)
    await killed
    expect(unfinished(cloudBooks).length).toBeGreaterThan(0)
    expect(existsSync(note)).toBe(true)

    run = await start(userData, env)
    await expect.poll(() => unfinished(cloudBooks)).toEqual([])
    await expect.poll(() => existsSync(note)).toBe(false)
    expect(await run.library.evaluate(async () => (await window.folio.getLibrary()).books.length)).toBe(BOOKS)
  } finally {
    await run.app.close()
    for (const dir of [userData, folder]) rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('with the library window closed and a book open, the app starts again when the library has moved', async () => {
  const { userData, folder } = largeLibrary()
  const run = await start(userData, { PAGEWELL_SYNC_FOLDER: folder })
  try {
    const said: string[] = []
    run.app.process().stdout!.on('data', (text) => said.push(String(text)))
    await importFixtures(run.library, ['alice.epub'])
    await openReader(run.app, run.library, 'Alice')
    const gone = run.app.waitForEvent('close')
    // (closed as the first bytes are copied)
    await run.app.evaluate(({ BrowserWindow }) => {
      const library = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=library'))!
      const { webContents } = library
      const send = webContents.send.bind(webContents)
      webContents.send = (channel: string, ...args: unknown[]) => {
        if (channel === 'event:sync-progress' && (args[0] as { done: number } | null)?.done) library.close()
        else send(channel, ...args)
      }
    })
    await run.library.evaluate(() => void window.folio.enableSync())
    await gone
    expect(JSON.parse(readFileSync(join(folder, 'Pagewell Library', 'library.json'), 'utf8')).books).toHaveLength(BOOKS + 1)
    // (closing the reader's window, the last, is no wish to quit)
    expect(said.join('')).toContain('Starting again')
  } finally {
    await run.app.close().catch(() => undefined)
    for (const dir of [userData, folder]) rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})
