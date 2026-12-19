import { _electron as electron, ElectronApplication, Page } from '@playwright/test'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join, resolve } from 'path'

export const ROOT = resolve(__dirname, '..')
export const FIXTURES = join(ROOT, 'e2e', 'fixtures')
export const SHOTS = join(ROOT, 'e2e', 'screenshots')

export interface Launched {
  app: ElectronApplication
  library: Page
  userData: string
}

/**
 * Launch the built app (out/) with an isolated, empty profile, and any extra environment.
 * Playwright makes pages report a light colour scheme; `systemColors` leaves it to the app
 * (its appearance setting sets Windows' theme for its windows).
 */
export async function launchApp(
  userData?: string,
  extraEnv: Record<string, string> = {},
  { systemColors = false }: { systemColors?: boolean } = {}
): Promise<Launched> {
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
    ...(exe ? { executablePath: exe, args: [lang, ...size] } : { args: [ROOT, lang, ...size] }),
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
  const library = await app.firstWindow()
  // (a dump and a line in gone.log are in its profile: the app keeps them in test runs)
  const crashed = (): void => console.log(`A page of the app crashed. Its profile, with Crashpad\\reports and logs\\gone.log: ${dir}`)
  library.on('crash', crashed)
  app.on('window', (page) => page.on('crash', crashed))
  await library.waitForLoadState('domcontentloaded')
  if (ciSize) {
    await library.evaluate(() => window.folio.updateSettings({ readerBounds: { x: 0, y: 0, width: 1024, height: 720 } }))
  }
  return { app, library, userData: dir }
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
