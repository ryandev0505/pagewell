import { spawnSync } from 'child_process'
import { crc32, deflateSync } from 'zlib'
import { _electron as electron, ElectronApplication, expect, Page, test } from '@playwright/test'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'
import { Profile, profilesToDelete, TestLike } from './profiles'

/* eslint-disable @typescript-eslint/no-explicit-any */

export const ROOT = resolve(__dirname, '..')
export const FIXTURES = join(ROOT, 'e2e', 'fixtures')
export const SHOTS = join(ROOT, 'e2e', 'screenshots')

export interface Launched {
  app: ElectronApplication
  library: Page
  userData: string
}

const profiles: Profile[] = []

/** The test under way, if any (and the beforeAll and afterAll hooks run as part of one). */
function running(): TestLike | undefined {
  try {
    return test.info()
  } catch {
    return undefined
  }
}

/** Each open profile learns of the tests that run while its app is open (a few run in one app). */
function noteRunning(): void {
  const now = running()
  if (now) for (const p of profiles) if (p.open) p.tests.add(now)
}

/** Deletes the profiles of apps that closed in runs that went as expected (profiles.ts). */
export function tidyProfiles(): void {
  for (const p of profilesToDelete(profiles, running())) {
    profiles.splice(profiles.indexOf(p), 1)
    try {
      rmSync(p.dir, { recursive: true, force: true, maxRetries: 3 })
    } catch {
      // (a file still held: it goes with the next run's cleanup of %TEMP%, or stays)
    }
  }
}

let watching = false
function watchTests(): void {
  if (watching) return
  watching = true
  setInterval(noteRunning, 200).unref()
  process.on('exit', tidyProfiles)
}

/** Keeps track of an app's profile, and says where it is when one of its pages crashes. */
function track(app: ElectronApplication, library: Page, dir: string, ours: boolean): void {
  watchTests()
  let profile = profiles.find((p) => p.dir === dir)
  if (!profile) profiles.push((profile = { dir, ours, open: true, tests: new Set() }))
  profile.open = true
  noteRunning()
  const crashed = (): void => console.log(`A page of the app crashed. Its profile, with Crashpad\\reports and logs\\gone.log: ${dir}`)
  library.on('crash', crashed)
  app.on('window', (page) => page.on('crash', crashed))
  app.on('close', () => {
    noteRunning()
    profile.open = false
  })
}

/** How long an app may take to quit. */
const QUIT_MS = 30_000

/** Whether something of the app answers within four seconds, and with what. */
function asked(question: () => Promise<unknown>): Promise<string> {
  return Promise.race([
    question().then(
      (answer) => String(answer),
      (err) => `error: ${String(err).split('\n')[0]}`
    ),
    new Promise<string>((done) => setTimeout(done, 4000, 'no answer'))
  ])
}

/**
 * Has an app quit by its own message, as its menu does. Playwright gives the order over Node's
 * debugger, which breaks into whatever the main process is doing: begun inside a clearTimeout, it
 * left Node's timers broken, and the app behind an error box that waits for a click (one quit in
 * 300; of 2,900 by the app's own message, none).
 */
async function quitByMessage(app: ElectronApplication, byPlaywright: () => Promise<void>): Promise<void> {
  const page = app.windows().find((p) => !p.isClosed())
  if (page) {
    const gone = new Promise<true>((done) => app.once('close', () => done(true)))
    // (the page goes with the app, and may not answer)
    void page.evaluate(() => (window as any).folio.quit()).catch(() => undefined)
    if (await Promise.race([gone, new Promise<false>((done) => setTimeout(done, 5000, false))])) return
  }
  await byPlaywright()
}

/**
 * An app that doesn't quit would keep its test, then the worker, until both run out of time, and
 * what went wrong before it would never be said. It is ended instead, its test fails, and what of
 * it still answered is told: a page that hangs keeps its window, a main process that hangs all.
 */
function endIfItStays(app: ElectronApplication): void {
  const quit = app.close.bind(app)
  app.close = async () => {
    const pages = app.windows()
    const gone = quitByMessage(app, quit)
    let timer: NodeJS.Timeout | undefined
    const late = new Promise<true>((done) => (timer = setTimeout(done, QUIT_MS, true)))
    const stays = await Promise.race([gone, late]).finally(() => clearTimeout(timer))
    if (!stays) return
    const main = asked(() =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => `${w.getTitle()}${w.webContents.isCrashed() ? ' (crashed)' : ''}`).join(', ') || 'no windows')
    )
    const each = pages.map(async (page) => `${page.url().split('?')[1] ?? page.url()}: ${page.isClosed() ? 'closed' : await asked(() => page.evaluate(() => document.readyState))}`)
    const said = `The app had not quit after ${QUIT_MS / 1000} s. Main process: ${await main}. Pages: ${(await Promise.all(each)).join('; ')}`
    console.log(said)
    // (the process Playwright knows is the shell that started the app: with all under it)
    spawnSync('taskkill', ['/PID', String(app.process().pid), '/T', '/F'])
    await Promise.race([gone.catch(() => {}), new Promise((done) => setTimeout(done, 5000))])
    // (soft: an error the test was already failing with is told too)
    if (running()) expect.soft(said, 'the app quits').toBe('')
  }
}

/**
 * Launch the built app (out/) with an isolated, empty profile, and any extra environment.
 * Playwright makes pages report a light colour scheme; `systemColors` leaves it to the app
 * (its appearance setting sets Windows' theme for its windows).
 */
export async function launchApp(
  userData?: string,
  extraEnv: Record<string, string> = {},
  { systemColors = false, open = [] }: { systemColors?: boolean; open?: string[] } = {}
): Promise<Launched> {
  tidyProfiles()
  const dir = userData ?? mkdtempSync(join(tmpdir(), 'pagewell-e2e-'))
  // PAGEWELL_EXE=path/to/Pagewell.exe runs the tests against a packaged build.
  const exe = process.env.PAGEWELL_EXE
  // The tests read the Traditional Chinese interface: a first start would otherwise speak
  // the system's language (English on CI).
  const lang = '--lang=zh-TW'
  // Off CI, the windows stay off screen (PAGEWELL_HIDDEN=1): a local run must never put
  // windows on a PC someone is using. CI keeps real windows; PAGEWELL_HIDDEN=0 shows them.
  const hidden = process.env.PAGEWELL_HIDDEN ?? (process.env.CI ? '0' : '1')
  // PAGEWELL_CI_SIZE=1: reader pages as on CI (a 1024×768 screen at 100%), which hold fewer
  // words, to see here a failure that only CI shows.
  const ciSize = process.env.PAGEWELL_CI_SIZE === '1'
  const size = ciSize ? ['--force-device-scale-factor=1'] : []
  const app = await electron.launch({
    // (`open`: files to open at start, as File Explorer's "Open with" gives them)
    ...(exe ? { executablePath: exe, args: [lang, ...size, ...open] } : { args: [ROOT, lang, ...size, ...open] }),
    cwd: ROOT,
    ...(systemColors ? { colorScheme: null } : {}),
    env: {
      ...process.env,
      PAGEWELL_USER_DATA: dir,
      PAGEWELL_TEST: '1',
      PAGEWELL_HIDDEN: hidden,
      ELECTRON_RENDERER_URL: '',
      ...extraEnv
    }
  })
  endIfItStays(app)
  // nothing a test or a screenshot script clicks opens a page, or a folder, on the PC it runs on
  await app.evaluate(({ shell }) => {
    shell.openExternal = async () => undefined
    shell.showItemInFolder = () => undefined
  })
  const library = await app.firstWindow()
  track(app, library, dir, !userData)
  await library.waitForLoadState('domcontentloaded')
  if (ciSize) {
    await library.evaluate(() => window.folio.updateSettings({ readerBounds: { x: 0, y: 0, width: 1024, height: 720 } }))
  }
  return { app, library, userData: dir }
}

/** From now on, holds the processor back to a part of itself in each window that opens, from its first moment on, as on a slow PC. */
export async function slowWindows(app: ElectronApplication, times: number): Promise<void> {
  await app.evaluate(({ app }, rate) => {
    app.on('web-contents-created', (_event, contents) => {
      contents.debugger.attach('1.3')
      void contents.debugger.sendCommand('Emulation.setCPUThrottlingRate', { rate })
    })
  }, times)
}

export async function importFixtures(library: Page, names: string[]): Promise<void> {
  const paths = names.map((n) => join(FIXTURES, n))
  await library.evaluate((p) => window.folio.importFiles(p), paths)
  // Wait until metadata extraction has finished for every book. (Polled from
  // Node: page.waitForFunction treats a returned Promise as truthy.)
  const deadline = Date.now() + 60_000
  for (;;) {
    const done = await library.evaluate(async (count) => {
      const state = await window.folio.getLibrary()
      return state.books.length >= count && state.books.every((b) => b.metadataReady)
    }, names.length)
    if (done) return
    if (Date.now() > deadline) throw new Error('metadata extraction timed out')
    await library.waitForTimeout(250)
  }
}

/** Open a book by title substring and return its reader window. */
export async function openReader(app: ElectronApplication, library: Page, titlePart: string): Promise<Page> {
  const id = await library.evaluate(async (part) => {
    const state = await window.folio.getLibrary()
    const book = state.books.find((b) => b.title.includes(part))
    if (!book) throw new Error(`no book matching ${part}`)
    return book.id
  }, titlePart)
  const [page] = await Promise.all([
    app.waitForEvent('window', (p) => p.url().includes(id)),
    library.evaluate((bookId) => window.folio.openBook(bookId), id)
  ])
  await page.waitForLoadState('domcontentloaded')
  return page
}

/**
 * Selects words on the page shown and waits until the reader has been told of them, with its
 * selection menu up; the text it was told. `find` runs in the page and gives the words' range,
 * or null while they aren't there.
 *
 * epub.js tells of a selection 250 ms after its last change, or a second and more in a window
 * off screen, whose timers Chrome holds back. A test that looks after a fixed time and selects
 * again if it hasn't been told is told of twice, and the second time undoes what it did since
 * (a word being looked up is put away). So each try waits as long as its selection stands, and
 * selects again only when it is gone: the page was set again and took it along.
 */
export async function selectWords<Arg = void>(page: Page, find: (arg: Arg) => Range | null, arg?: Arg): Promise<string> {
  let told: string | null = null
  await expect
    .poll(
      async () => {
        const range = await page.evaluateHandle(find as (arg: unknown) => Range | null, arg)
        told = await page.evaluate((range) => {
          if (!range) return null
          const { useReader } = (window as any).__folioReader
          return new Promise<string | null>((resolve) => {
            const doc = range.startContainer.ownerDocument!
            const selection = doc.getSelection()
            if (!selection) return resolve(null)
            const done = (text: string | null): void => {
              stop()
              clearInterval(watch)
              resolve(text)
            }
            const stop = useReader.subscribe((s: any, was: any) => s.selection && s.selection !== was.selection && done(s.selection.text))
            selection.removeAllRanges()
            selection.addRange(range)
            const watch = setInterval(() => (!doc.defaultView || selection.isCollapsed) && done(null), 100)
          })
        }, range)
        await range.dispose()
        return told
      },
      { timeout: 30_000 }
    )
    .not.toBeNull()
  await expect(page.locator('.selection-menu')).toBeVisible()
  return told!
}

/** The book's text, line by line, under an element of the reader window (in view, on the page). */
export async function textUnder(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel)
    if (!el) return ['(no element)']
    const box = el.getBoundingClientRect()
    // only what shows: the viewport clips the pages before and after this one, and a line at its edge
    const stage = (document.querySelector('.reader-viewport .epub-container') ?? document.querySelector('.reader-viewport')!).getBoundingClientRect()
    const under: string[] = []
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
      const doc = frame.contentDocument
      if (!doc?.body) continue
      const at = frame.getBoundingClientRect()
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const range = doc.createRange()
        range.selectNodeContents(n)
        for (const q of range.getClientRects()) {
          const left = at.left + q.left
          const top = at.top + q.top
          if (q.width === 0 || left + q.width <= stage.left || left >= stage.right || top + q.height <= stage.top || top >= stage.bottom) continue
          if (left < box.right && left + q.width > box.left && top < box.bottom && Math.min(top + q.height, stage.bottom) > box.top) {
            under.push((n.textContent ?? '').trim().slice(0, 12))
          }
        }
      }
    }
    return [...new Set(under)]
  }, selector)
}

/** Whether two elements of a page overlap. */
export async function overlap(page: Page, a: string, b: string): Promise<boolean> {
  return page.evaluate(
    ([sa, sb]) => {
      const ra = document.querySelector(sa)?.getBoundingClientRect()
      const rb = document.querySelector(sb)?.getBoundingClientRect()
      if (!ra || !rb) return false
      return ra.left < rb.right && rb.left < ra.right && ra.top < rb.bottom && rb.top < ra.bottom
    },
    [a, b]
  )
}

/** A PNG of black, one bit a pixel: a few KB, however large it is. (Or eight bits a pixel, all of one grey, or one colour.) */
export function blackPng(width: number, height = width, grey?: number, colour?: number[]): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length, 0)
    out.write(type, 4, 'ascii')
    data.copy(out, 8)
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)) >>> 0, 8 + data.length)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = grey === undefined && !colour ? 1 : 8
  header[9] = colour ? 2 : 0
  const row = 1 + (colour ? width * 3 : grey === undefined ? Math.ceil(width / 8) : width)
  const rows = deflateSync(Buffer.alloc(height * row).map((_, i) => (i % row ? (colour?.[((i % row) - 1) % 3] ?? grey ?? 0) : 0)))
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', rows), chunk('IEND', Buffer.alloc(0))])
}
