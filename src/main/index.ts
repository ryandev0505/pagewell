import {
  app,
  BrowserWindow,
  BrowserWindowConstructorOptions,
  clipboard,
  ClipboardItem,
  crashReporter,
  dialog,
  ipcMain,
  IpcMainInvokeEvent,
  Menu,
  nativeTheme,
  net,
  Notification,
  powerSaveBlocker,
  protocol,
  screen,
  session,
  type Session,
  shell
} from 'electron'
import { createHash } from 'crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { rm } from 'fs/promises'
import { release, userInfo } from 'os'
import { Readable } from 'stream'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'path'
import { fileURLToPath } from 'url'
import {
  APP_NAME,
  AppSettings,
  AUDIO_EXTENSIONS,
  BookData,
  BookFormat,
  BookRecord,
  ImportResult,
  IPC,
  Language,
  LegalDocument,
  StoreGetRequest,
  SyncInfo,
  type SyncProgress,
  SUPPORTED_EXTENSIONS,
  TitleBarColors,
  WindowBounds
} from '../shared/types'
import { fetchWithMirror } from './store-fetch'
import { checkStoreUrl, isStoreUrl, STORE_API_HOSTS, STORE_DOWNLOAD_HOSTS } from './store-url'
import { markAnchors } from '../shared/anchors'
import { inLanguage, languageFromLocales } from '../shared/language'
import { cardImageName, isCardSpec } from '../shared/quote-card'
import { renderCardPng } from './cards'
import { registerDictionaries } from './dictionaries'
import { pageColors } from '../shared/reader-themes'
import { feedbackUrl } from '../shared/feedback'
import { STORE_REVIEW_URI } from '../shared/store-app'
import { defaultAppsUri, installedFor, packageFamilyFromPath } from './default-apps'
import { fontList } from './installed-fonts'
import { SPEECH_SETTINGS_URI } from '../shared/speech'
import { LATEST_RELEASE_API } from '../shared/updates'
import { UpdateChecker } from './updates'
import { migrateLegacyData, syncTarget } from './legacy-data'
import { formatFromPath, LibraryStore } from './library-store'
import { sweepUnzipped } from './zipped-books'
import { bringHome, clearUnfinished, finishBringingHome, moveToFolder, type Switching } from './sync-switch'
import { allowedFileUrl } from './file-guard'
import { closeAllComics } from './comic'
import { keepsCrashDumps, noteGone, windowOf } from './gone-log'
import {
  errorCode,
  fileErrorReason,
  saveFailureOf,
  type BackupError,
  type LibraryHealth,
  type LibraryInfo,
  type NotesFormat,
  type SaveTextResult
} from '../shared/data-safety'
import {
  BackupRefusedError,
  backupFileName,
  finishInterruptedRestore,
  freeFileName,
  readBackup,
  removeStaleStaging,
  RestoreBusyError,
  restoreLibrary,
  RestoreStuckError,
  writeBackup
} from './backup'
import { packagedPath } from './library-files'

/** Height of the title bar area (the Windows caption buttons are drawn in it). */
const TITLEBAR_HEIGHT = 48
/** The library and audiobook windows: the colour of their paper, with ink for the caption buttons (base.css --window-bg). */
function libraryColors(): TitleBarColors {
  return isDarkLibrary() ? { color: '#23211f', symbolColor: '#ece6dc' } : { color: '#eeeae4', symbolColor: '#2f2b28' }
}

// Allow tests (and power users) to point the app at a separate profile.
if (process.env.PAGEWELL_USER_DATA) {
  app.setPath('userData', process.env.PAGEWELL_USER_DATA)
}

// A test run keeps a dump of any of its processes that crashes, in its own profile
// (Crashpad\reports): nothing else tells what happened to a page that crashed in a test. There
// is no server, and nothing is sent. (After the profile is set, for the dumps to be in it.)
if (keepsCrashDumps(process.env)) crashReporter.start({ uploadToServer: false })

// A window or process that ends without being closed leaves a line in logs\gone.log (gone-log.ts)
const goneLog = (): string => join(app.getPath('userData'), 'logs', 'gone.log')
app.on('render-process-gone', (_event, contents, { reason, exitCode }) => {
  noteGone(goneLog(), { what: windowOf(contents.getURL()), reason, exitCode }, app.getVersion())
})
app.on('child-process-gone', (_event, { type, name, reason, exitCode }) => {
  noteGone(goneLog(), { what: name ? `${type}/${name}` : type, reason, exitCode }, app.getVersion())
})

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'folio',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true }
  }
])

let store: LibraryStore
let libraryWindow: BrowserWindow | null = null
const readerWindows = new Map<string, BrowserWindow>()
let pendingOpenPaths: string[] = []

const isTest = process.env.PAGEWELL_TEST === '1'
/**
 * Test runs on a PC someone is using (PAGEWELL_HIDDEN=1): windows are never shown or
 * focused and no notifications appear. The pages still render, so tests and page
 * screenshots work.
 */
const hiddenWindows = isTest && process.env.PAGEWELL_HIDDEN === '1'

function reveal(win: BrowserWindow): void {
  if (hiddenWindows) return
  win.show()
}

// ---------------------------------------------------------------------------
// Single instance + "open with" handling

const gotLock = isTest ? true : app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_event, argv, workingDirectory) => {
    const files = bookPathsFromArgv(argv, workingDirectory)
    if (files.length) void openPaths(files)
    else showLibraryWindow()
  })
}

function bookPathsFromArgv(argv: string[], cwd = process.cwd()): string[] {
  return argv
    .slice(1)
    .filter((arg) => !arg.startsWith('-') && formatFromPath(arg) !== null)
    .map((arg) => resolve(cwd, arg))
    .filter((path) => existsSync(path))
}

/**
 * What came of files opened from File Explorer that could not all be added, until the
 * library window has said so: at a first start the window is not ready to be told. A list:
 * Explorer starts Pagewell once for each of the files selected.
 */
let openReports: ImportResult[] = []

async function openPaths(paths: string[]): Promise<void> {
  // (the library moves as sync is turned on or off: opened once it is in its new place)
  if (!store || syncSwitch?.moving) {
    pendingOpenPaths.push(...paths)
    return
  }
  const result = await store.importFiles(paths)
  broadcastLibrary()
  showLibraryWindow()
  if (result.rejected.length) {
    openReports.push(result)
    libraryWindow?.webContents.send(IPC.openReport)
  }
  const toOpen = [...result.added, ...result.duplicates]
  // (a zip of a dozen books opens none of them)
  if (toOpen.length <= paths.length) for (const book of toOpen.slice(0, 5)) openReader(book.id)
}

// ---------------------------------------------------------------------------
// Windows

function rendererUrlQuery(query: Record<string, string>): string {
  return new URLSearchParams(query).toString()
}

function loadRenderer(win: BrowserWindow, query: Record<string, string>): void {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) {
    void win.loadURL(`${devUrl}?${rendererUrlQuery(query)}`)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), { query })
  }
}

/**
 * The app theme (Settings > Appearance) becomes Electron's native theme, so the
 * Mica material, the caption buttons, scroll bars and system dialogs match it.
 */
function applyAppTheme(): void {
  const mode = store?.getSettings().appearance ?? 'system'
  if (nativeTheme.themeSource !== mode) nativeTheme.themeSource = mode
}

function isDarkLibrary(): boolean {
  const mode = store?.getSettings().appearance ?? 'system'
  return mode === 'dark' || (mode === 'system' && nativeTheme.shouldUseDarkColors)
}

function visibleBounds(bounds: WindowBounds | undefined, fallback: WindowBounds): WindowBounds {
  if (!bounds) return fallback
  const b = { ...fallback, ...bounds }
  if (b.x === undefined || b.y === undefined) return { width: b.width, height: b.height }
  const display = screen.getDisplayMatching({ x: b.x, y: b.y, width: b.width, height: b.height })
  const area = display.workArea
  const visible =
    b.x < area.x + area.width - 80 &&
    b.y < area.y + area.height - 80 &&
    b.x + b.width > area.x + 80 &&
    b.y >= area.y - 10
  return visible ? b : { width: b.width, height: b.height }
}

function baseOptions(colors: TitleBarColors, bounds: WindowBounds): BrowserWindowConstructorOptions {
  return {
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    show: false,
    // The page draws its own title bar; Windows draws the minimize / maximize / close buttons.
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: colors.color, symbolColor: colors.symbolColor, height: TITLEBAR_HEIGHT },
    backgroundColor: colors.color,
    icon: join(__dirname, '../../resources/icon.png'),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      // Hidden test windows render off screen, at full frame rate: a window that is
      // merely not shown gets about one animation frame a second.
      ...(hiddenWindows ? { offscreen: true, backgroundThrottling: false } : {})
    }
  }
}

function hardenWebContents(win: BrowserWindow): void {
  const contents = win.webContents
  contents.setWindowOpenHandler(({ url }) => {
    // (an address in a PDF is a link that opens a window)
    if (/^https?:\/\//i.test(url) || /^mailto:[^\s]+$/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  const blockExternalNavigation = (event: Electron.Event, url: string): void => {
    if (/^https?:\/\//i.test(url) && !url.startsWith(process.env['ELECTRON_RENDERER_URL'] ?? '\u0000')) {
      event.preventDefault()
      void shell.openExternal(url)
    }
  }
  contents.on('will-navigate', (event) => {
    const url = event.url
    // Dropping a file onto a window makes Chromium navigate to it; import the
    // book instead (and never replace the app page with a raw file).
    if (url.startsWith('file:')) {
      if (url.split('?')[0] === contents.getURL().split('?')[0]) return
      event.preventDefault()
      try {
        const path = fileURLToPath(url)
        if (formatFromPath(path)) void openPaths([path])
      } catch {
        // ignore malformed URLs
      }
      return
    }
    blockExternalNavigation(event, url)
  })
  contents.on('will-frame-navigate', (event) => blockExternalNavigation(event, event.url))
  if (!app.isPackaged) {
    contents.on('before-input-event', (_e, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') contents.toggleDevTools()
    })
  }
  win.on('enter-full-screen', () => contents.send(IPC.fullScreenChanged, true))
  win.on('leave-full-screen', () => contents.send(IPC.fullScreenChanged, false))
}

/**
 * Saves a window's place and size as it closes, if they changed while it was open: else
 * library.json would be written for nothing, over what another PC has just written to it.
 * (Not compared with those saved: Windows can give a window a pixel or two more than asked.)
 */
function keepBounds(win: BrowserWindow, key: 'libraryBounds' | 'readerBounds', maximized: boolean): void {
  const now = (): WindowBounds => ({ ...win.getNormalBounds(), maximized: win.isMaximized() })
  // (a window asked to be maximised may not say it is yet)
  const opened = JSON.stringify({ ...now(), maximized })
  win.on('close', () => {
    if (win.isDestroyed() || win.isFullScreen() || JSON.stringify(now()) === opened) return
    store.takeWhatCame()
    store.updateSettings({ [key]: now() } as Partial<AppSettings>)
  })
}

function createLibraryWindow(): BrowserWindow {
  const bounds = visibleBounds(store.getSettings().libraryBounds, { width: 1240, height: 800 })
  const win = new BrowserWindow({
    ...baseOptions(libraryColors(), bounds),
    minWidth: 760,
    minHeight: 500,
    title: APP_NAME[store.getSettings().language]
  })
  hardenWebContents(win)
  if (bounds.maximized) win.maximize()
  win.once('ready-to-show', () => reveal(win))
  keepBounds(win, 'libraryBounds', !!bounds.maximized)
  win.on('closed', () => {
    if (libraryWindow === win) libraryWindow = null
  })
  loadRenderer(win, { window: 'library' })
  return win
}

function showLibraryWindow(): void {
  if (!libraryWindow || libraryWindow.isDestroyed()) {
    libraryWindow = createLibraryWindow()
    return
  }
  if (hiddenWindows) return
  if (libraryWindow.isMinimized()) libraryWindow.restore()
  libraryWindow.show()
  libraryWindow.focus()
}

function openReader(bookId: string): void {
  // a restore is replacing the library: books open again once it is done
  if (libraryMoves()) return
  const existing = readerWindows.get(bookId)
  if (existing && !existing.isDestroyed()) {
    if (hiddenWindows) return
    if (existing.isMinimized()) existing.restore()
    existing.focus()
    return
  }
  const book = store.getBook(bookId)
  if (!book) return
  // first paint in the page colours (the reader updates the title bar as soon as it renders)
  const page = pageColors(store.getSettings().reader, nativeTheme.shouldUseDarkColors)
  const colors = { color: page.bg, symbolColor: page.symbol }
  const audio = book.format === 'audio'
  let bounds = audio ? { width: 420, height: 700 } : visibleBounds(store.getSettings().readerBounds, { width: 1180, height: 840 })
  // Cascade new reader windows so they don't stack exactly on top of each other.
  const open = [...readerWindows.values()].filter((w) => !w.isDestroyed())
  if (open.length && bounds.x !== undefined && bounds.y !== undefined) {
    bounds = { ...bounds, x: bounds.x + 28 * open.length, y: bounds.y + 28 * open.length }
  }
  const win = new BrowserWindow({
    ...baseOptions(audio ? libraryColors() : colors, bounds),
    minWidth: audio ? 360 : 560,
    minHeight: audio ? 560 : 440,
    title: book.title
  })
  hardenWebContents(win)
  if (bounds.maximized) win.maximize()
  readerWindows.set(bookId, win)
  win.once('ready-to-show', () => reveal(win))
  if (!audio) keepBounds(win, 'readerBounds', !!bounds.maximized)
  win.on('closed', () => {
    readerWindows.delete(bookId)
    store.flushBookData(bookId)
    // how far the book was read, which waits to be written (updateProgress)
    store.flushReading()
  })
  loadRenderer(win, { window: audio ? 'audio' : 'reader', bookId })
  store.updateBook(bookId, { lastOpenedAt: Date.now() })
  broadcastLibrary()
}

// ---- library folder sync ------------------------------------------------------
// The library normally lives in <userData>/library. With sync on it lives in a
// folder synced by OneDrive/Dropbox/Google Drive; library-location.json points to it.

let syncState: SyncInfo = { enabled: false, path: '' }

// ---- new versions ---------------------------------------------------------------
// The Microsoft Store keeps its copy up to date (and doesn't allow pointing readers
// elsewhere), so only the GitHub installer and the portable copy ask. Test runs ask
// a local server, and only when one is given.

const updates = new UpdateChecker({
  supported: !process.windowsStore,
  feedUrl: isTest ? (process.env.PAGEWELL_UPDATE_URL ?? null) : LATEST_RELEASE_API,
  onChange: (status) => {
    for (const w of allWindows()) w.webContents.send(IPC.updateStatusChanged, status)
  }
})
/** The old Folio library, used in place for this session when copying it failed. */
let legacyLibraryInUse: string | null = null

/**
 * The licence and the third-party notices. An installed or portable copy has them next
 * to Pagewell.exe (electron-builder's extraFiles); run from source, they are in the project root.
 */
function legalFile(doc: LegalDocument): string {
  if (app.isPackaged) {
    return join(dirname(process.execPath), doc === 'license' ? 'LICENSE.txt' : 'THIRD_PARTY_NOTICES.md')
  }
  return join(app.getAppPath(), doc === 'license' ? 'LICENSE' : 'THIRD_PARTY_NOTICES.md')
}

function localLibraryPath(): string {
  return legacyLibraryInUse ?? join(app.getPath('userData'), 'library')
}

/**
 * The app was called Folio before. On the first start, copy the library from
 * %APPDATA%\Folio (the old folder stays as a backup). Only the default profile
 * folder moves: a folder set with PAGEWELL_USER_DATA has other names.
 */
function migrateFromFolio(): void {
  const userData = app.getPath('userData')
  if (basename(userData) !== 'Pagewell') return
  const legacy = join(dirname(userData), 'Folio')
  try {
    const copied = migrateLegacyData(legacy, userData)
    if (copied.length) console.log(`Copied ${copied.join(', ')} from ${legacy}`)
  } catch (err) {
    // never start with an empty library: read the old one where it is, retry next start
    console.error(`Could not copy the library from ${legacy}; using it in place`, err)
    if (existsSync(join(legacy, 'library')) && !existsSync(join(userData, 'library'))) {
      legacyLibraryInUse = join(legacy, 'library')
    }
  }
}
function locationFile(): string {
  return join(app.getPath('userData'), 'library-location.json')
}
function syncedLibraryPath(): string | null {
  try {
    const parsed = JSON.parse(readFileSync(locationFile(), 'utf8')) as { path?: unknown }
    return typeof parsed.path === 'string' && parsed.path ? parsed.path : null
  } catch {
    return null
  }
}

/** How long a window that doesn't answer is waited for before the library is replaced: it has a place to save. */
const SETTLE_MS = 10_000

/**
 * Closes reader/audio windows (they save their position on unload) and the comics they were
 * reading, and flushes the store.
 */
async function settleForSwitch(): Promise<void> {
  await closeWindows(
    allWindows().filter((w) => w !== libraryWindow),
    SETTLE_MS
  )
  await closeAllComics()
  await store.importsDone()
  store.saveAll()
  store.stopWatching()
}

function relaunch(): void {
  console.log('Starting again')
  // (a test starts the app again itself)
  if (!isTest) app.relaunch({ args: [...process.argv.slice(1), ...pendingOpenPaths] })
  app.quit()
}

/** Opens the files that were opened from File Explorer when they couldn't be. */
async function openPending(): Promise<void> {
  if (!pendingOpenPaths.length) return
  const paths = pendingOpenPaths
  pendingOpenPaths = []
  await openPaths(paths)
}

interface SyncSwitch {
  stop: AbortController
  /** the books are copied and the library moves: nothing is imported and no book opens */
  moving: boolean
  /** the library window was closed by then: the last window is closed by the switch, not by the reader */
  unseen: boolean
}

/** Sync is being turned on or off (switchSync). */
let syncSwitch: SyncSwitch | null = null

/** What a switch of sync the app was ended in has left is being deleted. */
let syncLeftovers: Promise<unknown> = Promise.resolve()

/** Where the unfinished copies of books being made in a sync folder are written down, to be deleted at the next start. */
function unfinishedCopiesPath(): string {
  return join(app.getPath('userData'), 'unfinished-copies.json')
}

/**
 * Turns sync on or off, told of in the library window from the start until the app starts
 * again; false when the reader stopped it. Quitting waits until it is stopped, or done.
 */
async function switchSync(run: (switching: Switching) => Promise<void>): Promise<boolean> {
  const stop = new AbortController()
  const current: SyncSwitch = { stop, moving: false, unseen: false }
  syncSwitch = current
  const tell = (progress: SyncProgress | null): void => {
    if (libraryWindow && !libraryWindow.isDestroyed()) libraryWindow.webContents.send(IPC.syncProgress, progress)
  }
  let toldAt = 0
  let done = false
  tell({ done: 0, total: 0 })
  try {
    await syncLeftovers
    await run({
      signal: stop.signal,
      onProgress: (bytes, total) => {
        if (Date.now() - toldAt < 100) return
        toldAt = Date.now()
        tell({ done: bytes, total })
      },
      settle: async () => {
        current.moving = true
        current.unseen = !libraryWindow || libraryWindow.isDestroyed()
        tell({ done: 1, total: 1, moving: true })
        await settleForSwitch()
      }
    })
    done = true
    return true
  } catch (err) {
    // the library stays where it is (a sync folder is watched again)
    if (syncState.enabled) watchSyncedLibrary()
    if (stop.signal.aborted) return false
    throw err
  } finally {
    syncSwitch = null
    if (!done) tell(null)
    if (quitWhenDone) setTimeout(() => app.quit(), 0)
    else if (done) relaunch()
    else {
      // (closed before, with a book still open that the switch has closed)
      if (!allWindows().length) showLibraryWindow()
      void openPending()
    }
  }
}

/** The library is being replaced (a restore), or moves (sync turned on or off): it must not be changed, nor its books opened. */
function libraryMoves(): boolean {
  return restoring || !!syncSwitch?.moving
}

function suggestedSyncFolder(): string {
  for (const candidate of [process.env.OneDrive, process.env.OneDriveConsumer, process.env.OneDriveCommercial]) {
    if (candidate && existsSync(candidate)) return candidate
  }
  return app.getPath('documents')
}

/** Closes windows, and waits until they are gone (what they have open with them), two seconds at most. */
async function closeWindows(windows: BrowserWindow[], waitMs = 2000): Promise<void> {
  await Promise.all(
    windows.map(
      (w) =>
        new Promise<void>((done) => {
          w.once('closed', () => done())
          w.close()
          setTimeout(done, waitMs)
        })
    )
  )
}

function allWindows(): BrowserWindow[] {
  return BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed())
}

let broadcastTimer: NodeJS.Timeout | null = null
function broadcastLibrary(): void {
  if (broadcastTimer) return
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null
    const state = store.getState()
    for (const win of allWindows()) win.webContents.send(IPC.libraryChanged, state)
  }, 60)
}

function broadcastSettings(settings: AppSettings): void {
  for (const win of allWindows()) win.webContents.send(IPC.settingsChanged, settings)
}

function broadcastBookData(id: string, data: BookData, except?: Electron.WebContents): void {
  for (const win of allWindows()) {
    if (win.webContents !== except) win.webContents.send(IPC.bookDataChanged, id, data)
  }
}

// ---------------------------------------------------------------------------
// IPC

function str(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Expected a string argument')
  return value
}

function strArray(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
    throw new Error('Expected a string[] argument')
  }
  return value as string[]
}

function senderWindow(event: IpcMainInvokeEvent | Electron.IpcMainEvent): BrowserWindow | null {
  return BrowserWindow.fromWebContents(event.sender)
}

/** Streams a file with HTTP range support (needed for seeking in audio). */
function fileResponse(path: string, request: Request): Response {
  const size = statSync(path).size
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase()
  const types: Record<string, string> = {
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    m4b: 'audio/mp4',
    aac: 'audio/aac',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    oga: 'audio/ogg',
    opus: 'audio/ogg',
    flac: 'audio/flac',
    pdf: 'application/pdf',
    epub: 'application/epub+zip',
    txt: 'text/plain',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png'
  }
  const type = types[ext] ?? 'application/octet-stream'
  const range = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') ?? '')
  if (range) {
    const start = range[1] ? parseInt(range[1], 10) : Math.max(0, size - parseInt(range[2] || '0', 10))
    const end = range[1] && range[2] ? Math.min(parseInt(range[2], 10), size - 1) : size - 1
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
    }
    const body = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream
    return new Response(body, {
      status: 206,
      headers: {
        'Content-Type': type,
        'Content-Length': String(end - start + 1),
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Accept-Ranges': 'bytes'
      }
    })
  }
  const body = Readable.toWeb(createReadStream(path)) as ReadableStream
  return new Response(body, {
    status: 200,
    headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes' }
  })
}

// The free-book pages only talk to these public-domain catalogues:
// Project Gutenberg (through Gutendex) and LibriVox (audio on archive.org).
let storeSession: Session | null = null

/**
 * The session catalogue requests and downloads go through. It refuses every request that
 * leaves https and the store's hosts, each hop of a redirect included: the URLs are
 * checked before a request, but a redirect could otherwise lead anywhere.
 */
function storeNet(): Session {
  if (!storeSession) {
    storeSession = session.fromPartition('store-net')
    const hosts = [...STORE_API_HOSTS, ...STORE_DOWNLOAD_HOSTS]
    storeSession.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !isStoreUrl(details.url, hosts) }))
  }
  return storeSession
}

/** Fetches a store file, from Project Gutenberg's mirror when www.gutenberg.org is down. */
function fetchStoreFile(url: string): Promise<Response> {
  return fetchWithMirror((u, init) => storeNet().fetch(u, init), url)
}

/** Download a file with progress (fraction 0..1, or -1 when the size is unknown). */
async function downloadTo(url: string, path: string, onProgress: (fraction: number) => void): Promise<void> {
  const res = await fetchStoreFile(url)
  if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`)
  const total = Number(res.headers.get('content-length')) || 0
  const out = createWriteStream(path)
  const reader = res.body.getReader()
  let received = 0
  let lastSent = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      received += value.length
      if (!out.write(value)) await new Promise<void>((r) => out.once('drain', () => r()))
      if (Date.now() - lastSent > 150) {
        lastSent = Date.now()
        onProgress(total ? received / total : -1)
      }
    }
  } finally {
    await new Promise<void>((resolve) => out.end(() => resolve()))
  }
  onProgress(1)
}

let keepAwakeId: number | null = null
const keepAwakeWindows = new Set<number>()

function setKeepAwake(webContentsId: number, on: boolean): void {
  if (on) keepAwakeWindows.add(webContentsId)
  else keepAwakeWindows.delete(webContentsId)
  if (keepAwakeWindows.size && keepAwakeId === null) {
    keepAwakeId = powerSaveBlocker.start('prevent-display-sleep')
  } else if (!keepAwakeWindows.size && keepAwakeId !== null) {
    powerSaveBlocker.stop(keepAwakeId)
    keepAwakeId = null
  }
}

function registerIpc(): void {
  ipcMain.handle(IPC.getLibrary, () => store.getState())

  ipcMain.handle(IPC.renderCard, async (event, spec: unknown, action: unknown) => {
    if (!isCardSpec(spec) || (action !== 'copy' && action !== 'save')) return false
    const options = baseOptions(libraryColors(), { width: 540, height: 675 })
    const png = await renderCardPng(spec, options, (win) => {
      hardenWebContents(win)
      loadRenderer(win, { window: 'card' })
    })
    if (action === 'copy') {
      // a hidden test run leaves the clipboard of whoever is using the PC alone
      if (hiddenWindows) (globalThis as { __pagewellCard?: Buffer }).__pagewellCard = png
      else await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }) })])
      return true
    }
    const testPath = isTest ? process.env.PAGEWELL_CARD_SAVE_PATH : undefined
    let filePath = testPath
    if (!filePath) {
      const parent = BrowserWindow.fromWebContents(event.sender)
      const options = { defaultPath: join(app.getPath('pictures'), cardImageName(spec)), filters: [{ name: 'PNG', extensions: ['png'] }] }
      const result = parent ? await dialog.showSaveDialog(parent, options) : await dialog.showSaveDialog(options)
      if (result.canceled || !result.filePath) return false
      filePath = result.filePath
    }
    writeFileSync(filePath, png)
    return true
  })

  ipcMain.on(IPC.addReadingTime, (_e, seconds: unknown, bookId: unknown) => {
    if (typeof seconds !== 'number') return
    const goals = store.getSettings().goals
    const before = store.todaySeconds()
    store.addReadingTime(seconds, new Date(), typeof bookId === 'string' ? bookId : undefined)
    // every 15 s of reading: the reading time alone, not the whole library to every window
    const stats = store.getState().stats
    for (const win of allWindows()) win.webContents.send(IPC.statsChanged, stats)
    // Reading goal completion notification
    const goal = goals.dailyMinutes * 60
    if (goals.enabled && before < goal && store.todaySeconds() >= goal && Notification.isSupported() && !hiddenWindows) {
      const n = goals.dailyMinutes
      new Notification(
        inLanguage(store.getSettings().language, {
          'zh-TW': { title: '已達成今日閱讀目標', body: `你今天已閱讀 ${n} 分鐘。` },
          'zh-CN': { title: '已完成今日阅读目标', body: `你今天已阅读 ${n} 分钟。` },
          en: { title: 'Reading goal met', body: `You read ${n} minute${n === 1 ? '' : 's'} today.` }
        })
      ).show()
    }
  })
  ipcMain.on(IPC.openSettings, () => {
    showLibraryWindow()
    const send = (): void => libraryWindow?.webContents.send(IPC.openSettingsEvent)
    if (libraryWindow?.webContents.isLoading()) libraryWindow.webContents.once('did-finish-load', () => setTimeout(send, 300))
    else send()
  })
  ipcMain.on(IPC.quit, () => app.quit())

  // ---- free books (Project Gutenberg) and free audiobooks (LibriVox) ----
  // Responses are cached on disk; when a catalogue is slow or offline the last
  // good copy is shown instead of an error.
  const storeCacheDir = join(app.getPath('userData'), 'store-cache')
  const storeCacheFile = (u: string): string => join(storeCacheDir, `${createHash('sha1').update(u).digest('hex')}.json`)
  /** A catalogue page from the network, saved for next time. */
  const fetchCatalogue = async (u: string): Promise<unknown> => {
    // catalogue services occasionally hang: give up after 15 s
    const res = await storeNet().fetch(u, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15_000) })
    if (!res.ok) throw new Error(`Store request failed (${res.status})`)
    const text = await res.text()
    const data = JSON.parse(text) as unknown
    try {
      mkdirSync(storeCacheDir, { recursive: true })
      writeFileSync(storeCacheFile(u), text, 'utf8')
    } catch {
      // caching is best effort
    }
    return data
  }
  /** How long a saved catalogue page is shown straight away while a fresh one is fetched. */
  const CATALOGUE_FRESH_MS = 7 * 86_400_000
  ipcMain.handle(IPC.storeFetch, async (_e, url: unknown) => {
    const u = checkStoreUrl(str(url), STORE_API_HOSTS)
    // A page saved in the last week shows at once (gutendex.com can take many seconds);
    // a fresh copy is saved for next time.
    try {
      const file = storeCacheFile(u)
      if (Date.now() - statSync(file).mtimeMs < CATALOGUE_FRESH_MS) {
        const saved = JSON.parse(readFileSync(file, 'utf8')) as unknown
        void fetchCatalogue(u).catch(() => undefined)
        return saved
      }
    } catch {
      // nothing saved, or unreadable: fetch below
    }
    try {
      return await fetchCatalogue(u)
    } catch (err) {
      try {
        return JSON.parse(readFileSync(storeCacheFile(u), 'utf8')) as unknown
      } catch {
        throw err
      }
    }
  })

  ipcMain.handle(IPC.storeGet, async (event, raw: unknown) => {
    const req = raw as StoreGetRequest
    if (!req || (req.kind !== 'ebook' && req.kind !== 'audiobook') || typeof req.source !== 'string') {
      throw new Error('Invalid store request')
    }
    const existing = store.findBySource(req.source)
    if (existing) return { book: existing, existed: true }
    let book: BookRecord | undefined
    if (req.kind === 'ebook') {
      const url = checkStoreUrl(str(req.url), STORE_DOWNLOAD_HOSTS)
      const tmp = join(app.getPath('temp'), `folio-store-${Date.now()}.epub`)
      try {
        await downloadTo(url, tmp, (f) => event.sender.send(IPC.storeProgress, req.source, f))
        // (added now, it would be in the library that is left)
        if (libraryMoves()) throw new Error('The library is moving')
        const result = await store.importFiles([tmp])
        const imported = result.added[0] ?? result.duplicates[0]
        if (!imported) throw new Error('Import failed')
        book = store.setStoreInfo(imported.id, {
          source: req.source,
          title: str(req.title).slice(0, 300),
          author: String(req.author ?? '').slice(0, 300)
        })
      } finally {
        await rm(tmp, { force: true }).catch(() => undefined)
      }
    } else {
      const tracks = (Array.isArray(req.tracks) ? req.tracks : [])
        .filter((t) => t && typeof t.url === 'string')
        .map((t) => ({
          title: String(t.title ?? '').slice(0, 300),
          url: checkStoreUrl(t.url!, STORE_DOWNLOAD_HOSTS),
          duration: Number(t.duration) || undefined
        }))
      if (!tracks.length) throw new Error('No audio')
      if (libraryMoves()) throw new Error('The library is moving')
      book = store.addStreamingAudiobook({
        source: req.source,
        title: str(req.title).slice(0, 300),
        author: String(req.author ?? '').slice(0, 300),
        tracks
      })
    }
    if (book && req.coverUrl) {
      try {
        const res = await fetchStoreFile(checkStoreUrl(req.coverUrl, STORE_DOWNLOAD_HOSTS))
        if (res.ok) await store.saveCover(book.id, new Uint8Array(await res.arrayBuffer()))
      } catch (err) {
        console.warn('Cover download failed', err)
      }
    }
    broadcastLibrary()
    return { book: store.getBook(book!.id), existed: false }
  })
  ipcMain.handle(IPC.syncInfo, (): SyncInfo => syncState)
  ipcMain.handle(IPC.syncEnable, async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options: Electron.OpenDialogOptions = {
      title: inLanguage(store.getSettings().language, { 'zh-TW': '選擇同步資料夾', 'zh-CN': '选择同步文件夹', en: 'Choose a sync folder' }),
      defaultPath: suggestedSyncFolder(),
      properties: ['openDirectory', 'createDirectory']
    }
    const testFolder = isTest ? process.env.PAGEWELL_SYNC_FOLDER : undefined
    const res = testFolder
      ? { canceled: false, filePaths: [testFolder] }
      : win
        ? await dialog.showOpenDialog(win, options)
        : await dialog.showOpenDialog(options)
    if (syncSwitch || restoring || res.canceled || !res.filePaths[0]) return false
    const target = syncTarget(res.filePaths[0])
    if (resolve(target).toLowerCase() === resolve(store.root).toLowerCase()) return false
    const { language } = store.getSettings()
    return switchSync(async (switching) => {
      await moveToFolder(store, target, { note: unfinishedCopiesPath(), language }, switching)
      writeFileSync(locationFile(), JSON.stringify({ path: target }), 'utf8')
    })
  })
  ipcMain.handle(IPC.syncDisable, async () => {
    if (!syncState.enabled) {
      rmSync(locationFile(), { force: true })
      return
    }
    if (syncSwitch || restoring) return
    await switchSync(async (switching) => {
      await bringHome(store, localLibraryPath(), {}, switching)
      rmSync(locationFile(), { force: true })
    })
  })
  ipcMain.on(IPC.syncCancel, () => {
    if (!syncSwitch?.moving) syncSwitch?.stop.abort()
  })
  ipcMain.handle(IPC.clearReadingStats, () => {
    store.clearStats()
    broadcastLibrary()
  })
  const keepAwakeHooked = new Set<number>()
  ipcMain.on(IPC.setKeepAwake, (event, on: unknown) => {
    const id = event.sender.id
    setKeepAwake(id, on === true)
    if (!keepAwakeHooked.has(id)) {
      keepAwakeHooked.add(id)
      const release = (): void => {
        keepAwakeHooked.delete(id)
        setKeepAwake(id, false)
      }
      event.sender.once('destroyed', release)
      // a reload loses the renderer's timers, so release on navigation too
      event.sender.on('did-start-navigation', (_e, _url, isInPlace, isMainFrame) => {
        if (isMainFrame && !isInPlace) setKeepAwake(id, false)
      })
    }
  })

  // A voice reading a book aloud goes on in a minimized window: Chromium would otherwise slow
  // its timers and stop its frames, which epub.js waits on to turn a page. Only the sending
  // window changes, and only that; windows hidden for the tests are never slowed.
  ipcMain.on(IPC.setReadingAloud, (event, on: unknown) => {
    const reading = on === true
    if (isTest) (globalThis as { pagewellReadingAloud?: boolean }).pagewellReadingAloud = reading
    if (!hiddenWindows) event.sender.setBackgroundThrottling(!reading)
  })

  ipcMain.handle(IPC.importFiles, async (event, paths?: unknown, as?: unknown) => {
    if (libraryMoves()) return { added: [], duplicates: [], rejected: [] }
    let files: string[]
    if (paths === undefined || paths === null) {
      const win = senderWindow(event)
      const options: Electron.OpenDialogOptions = {
        title: inLanguage(store.getSettings().language, { 'zh-TW': '加入書櫃', 'zh-CN': '添加到书库', en: 'Add to library' }),
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: inLanguage(store.getSettings().language, { 'zh-TW': '書籍', 'zh-CN': '图书', en: 'Books' }), extensions: [...SUPPORTED_EXTENSIONS] },
          { name: 'EPUB', extensions: ['epub'] },
          { name: 'PDF', extensions: ['pdf'] },
          { name: inLanguage(store.getSettings().language, { 'zh-TW': '純文字', 'zh-CN': '纯文本', en: 'Text' }), extensions: ['txt'] },
          { name: 'Kindle (MOBI, AZW3)', extensions: ['mobi', 'azw3', 'azw', 'prc'] },
          { name: inLanguage(store.getSettings().language, { 'zh-TW': '漫畫 (CBZ, ZIP)', 'zh-CN': '漫画 (CBZ, ZIP)', en: 'Comics (CBZ, ZIP)' }), extensions: ['cbz', 'zip'] },
          { name: 'FB2', extensions: ['fb2', 'zip'] },
          { name: inLanguage(store.getSettings().language, { 'zh-TW': '有聲書', 'zh-CN': '有声书', en: 'Audiobooks' }), extensions: [...AUDIO_EXTENSIONS] }
        ]
      }
      // tests choose the files without the dialog
      const chosen = isTest && process.env.PAGEWELL_IMPORT_PATHS ? (JSON.parse(process.env.PAGEWELL_IMPORT_PATHS) as string[]) : null
      const res = chosen
        ? { canceled: false, filePaths: chosen }
        : win
          ? await dialog.showOpenDialog(win, options)
          : await dialog.showOpenDialog(options)
      if (res.canceled) return { added: [], duplicates: [], rejected: [] }
      files = res.filePaths
    } else {
      files = strArray(paths)
    }
    const result = await store.importFiles(files, as === 'one' || as === 'apart' ? as : undefined)
    broadcastLibrary()
    return result
  })

  ipcMain.handle(IPC.takeOpenReports, () => {
    const reports = openReports
    openReports = []
    return reports
  })

  ipcMain.handle(IPC.updateBook, (_e, id: unknown, patch: unknown) => {
    const book = store.updateBook(str(id), (patch ?? {}) as Partial<BookRecord>)
    if (book) {
      broadcastLibrary()
      const win = readerWindows.get(book.id)
      if (win && !win.isDestroyed()) win.setTitle(book.title)
    }
  })

  ipcMain.handle(IPC.markFinished, (_e, ids: unknown, as: unknown) => {
    const marks = store.markFinished(strArray(ids), as === 'today' || as === 'before' ? as : undefined)
    broadcastLibrary()
    return marks
  })

  ipcMain.handle(IPC.removeBooks, async (_e, ids: unknown) => {
    const list = strArray(ids)
    // (gone before the files are: a window still open reads its book's file, which would be
    // left behind and taken for a book without a record later)
    await closeWindows(list.flatMap((id) => readerWindows.get(id) ?? []).filter((w) => !w.isDestroyed()))
    await store.removeBooks(list)
    broadcastLibrary()
  })

  ipcMain.handle(IPC.forgetRead, (_e, id: unknown) => {
    store.forgetRead(str(id))
    broadcastLibrary()
  })

  ipcMain.handle(IPC.reorderBooks, (_e, ids: unknown) => {
    store.reorderBooks(strArray(ids))
    broadcastLibrary()
  })

  ipcMain.handle(IPC.saveCover, async (_e, id: unknown, bytes: unknown) => {
    if (!(bytes instanceof Uint8Array)) throw new Error('Expected bytes')
    await store.saveCover(str(id), bytes)
    broadcastLibrary()
  })

  ipcMain.handle(IPC.clearCover, async (_e, id: unknown) => {
    await store.clearCover(str(id))
    broadcastLibrary()
  })

  ipcMain.handle(IPC.readBookFile, async (_e, id: unknown) => {
    const buf = await store.readBookFile(str(id))
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
  })

  // (asked for here and not from folio://book: a page that could fetch from there could read
  // other books' files, and a book's page is of the same origin as the app's)
  ipcMain.handle(IPC.readBookHead, (_e, id: unknown, bytes: unknown) => store.readBookHead(str(id), Number(bytes)))
  ipcMain.handle(IPC.comicContents, (_e, id: unknown) => store.comicContents(str(id)))
  ipcMain.handle(IPC.comicPage, async (_e, id: unknown, page: unknown) => new Uint8Array((await store.comicPage(str(id), Number(page))).bytes))

  ipcMain.handle(IPC.createCollection, (_e, name: unknown, bookIds?: unknown) => {
    const c = store.createCollection(str(name), bookIds ? strArray(bookIds) : [])
    broadcastLibrary()
    return c
  })
  ipcMain.handle(IPC.renameCollection, (_e, id: unknown, name: unknown) => {
    store.renameCollection(str(id), str(name))
    broadcastLibrary()
  })
  ipcMain.handle(IPC.deleteCollection, (_e, id: unknown) => {
    store.deleteCollection(str(id))
    broadcastLibrary()
  })
  ipcMain.handle(IPC.moveCollection, (_e, id: unknown, before: unknown) => {
    store.moveCollection(str(id), before === null ? null : str(before))
    broadcastLibrary()
  })
  ipcMain.handle(IPC.addToCollection, (_e, id: unknown, bookIds: unknown) => {
    store.addToCollection(str(id), strArray(bookIds))
    broadcastLibrary()
  })
  ipcMain.handle(IPC.removeFromCollection, (_e, id: unknown, bookIds: unknown) => {
    store.removeFromCollection(str(id), strArray(bookIds))
    broadcastLibrary()
  })

  ipcMain.handle(IPC.updateSettings, (_e, patch: unknown) => {
    const before = store.getSettings().checkForUpdates
    const settings = store.updateSettings((patch ?? {}) as Partial<AppSettings>)
    applyAppTheme()
    broadcastSettings(settings)
    if (settings.checkForUpdates !== before) updates.setAutomatic(settings.checkForUpdates, 0)
    return settings
  })

  ipcMain.handle(IPC.getBookData, (_e, id: unknown) => store.getBookData(str(id)))

  const saveBookData = (sender: Electron.WebContents, id: string, patch: Partial<BookData>): void => {
    const data = store.saveBookData(id, patch)
    if (!data) return
    if (typeof patch.progress === 'number') {
      // a page turn: the other windows are told only how far the book is read, not sent the library
      const book = store.updateProgress(id, patch.progress)
      if (book) {
        for (const win of allWindows()) {
          if (win.webContents !== sender) win.webContents.send(IPC.bookProgress, id, book.progress)
        }
      }
    }
    if (patch.annotations || patch.bookmarks) broadcastBookData(id, data, sender)
  }
  ipcMain.handle(IPC.saveBookData, (event, id: unknown, patch: unknown) => {
    saveBookData(event.sender, str(id), (patch ?? {}) as Partial<BookData>)
  })
  ipcMain.handle(IPC.saveAnchors, (event, id: unknown, anchors: unknown) => {
    const data = store.saveAnchors(str(id), markAnchors(anchors))
    if (data) broadcastBookData(str(id), data, event.sender)
  })
  ipcMain.on(IPC.saveBookDataSync, (event, id: unknown, patch: unknown) => {
    try {
      saveBookData(event.sender, str(id), (patch ?? {}) as Partial<BookData>)
      store.flushBookData(str(id))
    } catch (err) {
      console.error(err)
    }
    event.returnValue = true
  })

  ipcMain.handle(IPC.openBook, (_e, id: unknown) => openReader(str(id)))
  ipcMain.handle(IPC.showLibrary, () => showLibraryWindow())

  ipcMain.handle(IPC.showInFolder, (_e, id: unknown) => {
    const path = store.bookPath(str(id))
    if (path) shell.showItemInFolder(path)
  })
  ipcMain.handle(IPC.openExternal, async (_e, url: unknown) => {
    const u = str(url)
    if (/^https?:\/\//i.test(u) || /^mailto:[^\s]+$/i.test(u)) await shell.openExternal(u)
    // Windows' speech settings, and nothing else of ms-settings: (read aloud, no voice for the book)
    else if (u === SPEECH_SETTINGS_URI) {
      // tests record the request instead of opening Settings
      if (isTest) (globalThis as { pagewellSpeechSettingsOpened?: boolean }).pagewellSpeechSettingsOpened = true
      else await shell.openExternal(u)
    }
  })
  // the Microsoft Store version; tests stand in for it with PAGEWELL_STORE_APP=1
  const storeApp = !!process.windowsStore || (isTest && process.env.PAGEWELL_STORE_APP === '1')
  ipcMain.handle(IPC.isStoreApp, () => storeApp)
  ipcMain.handle(IPC.openStoreReview, async () => {
    // tests record the request instead of opening the Store
    if (isTest) (globalThis as { pagewellStoreReviewOpened?: boolean }).pagewellStoreReviewOpened = true
    else await shell.openExternal(STORE_REVIEW_URI)
  })
  // Windows' Default apps page: the URI is made here, whole; the page asks for it and passes nothing
  ipcMain.handle(IPC.openDefaultApps, async () => {
    const packageFamily = process.windowsStore ? packageFamilyFromPath(process.execPath) : null
    const uri = defaultAppsUri({ packageFamily, installedFor: packageFamily ? null : installedFor(process.execPath) })
    // tests record the page instead of opening Settings
    if (isTest) (globalThis as { pagewellDefaultAppsOpened?: string }).pagewellDefaultAppsOpened = uri
    else await shell.openExternal(uri)
  })
  // the portable copy runs from wherever it was put, and registers nothing with Windows
  // (electron-builder's portable launcher sets PORTABLE_EXECUTABLE_DIR; tests stand in for it)
  ipcMain.handle(IPC.canBeDefault, () => !process.env.PORTABLE_EXECUTABLE_DIR && !(isTest && process.env.PAGEWELL_PORTABLE === '1'))
  ipcMain.handle(IPC.installedFonts, () => fontList())
  ipcMain.handle(IPC.openFeedback, async (_e, kind: unknown) => {
    await shell.openExternal(feedbackUrl(kind === 'idea' ? 'idea' : 'bug', app.getVersion(), release()))
  })
  ipcMain.handle(IPC.updateStatus, () => updates.current)
  ipcMain.handle(IPC.checkForUpdates, () => updates.check())
  ipcMain.handle(IPC.readLegalText, (_e, doc: unknown) =>
    readFileSync(legalFile(doc === 'notices' ? 'notices' : 'license'), 'utf8')
  )

  ipcMain.on(IPC.setTitleBarColors, (event, colors: unknown) => {
    const win = senderWindow(event)
    const c = colors as TitleBarColors
    if (!win || win.isDestroyed() || !c || typeof c.color !== 'string') return
    try {
      win.setTitleBarOverlay({ color: c.color, symbolColor: c.symbolColor, height: TITLEBAR_HEIGHT })
      win.setBackgroundColor(c.color)
    } catch (err) {
      console.error('setTitleBarOverlay failed', err)
    }
  })
  ipcMain.on(IPC.toggleFullScreen, (event) => {
    const win = senderWindow(event)
    if (win) win.setFullScreen(!win.isFullScreen())
  })
  ipcMain.handle(IPC.isFullScreen, (event) => senderWindow(event)?.isFullScreen() ?? false)
  ipcMain.on(IPC.closeWindow, (event) => senderWindow(event)?.close())
}

// ---- your data is safe and yours ------------------------------------------------

/** Where a library keeps its daily copies: on this PC, never in the sync folder. */
function backupDirFor(root: string): string {
  const backups = join(app.getPath('userData'), 'backups')
  if (resolve(root).toLowerCase() === resolve(localLibraryPath()).toLowerCase()) return backups
  return join(backups, `synced-${createHash('sha1').update(resolve(root).toLowerCase()).digest('hex').slice(0, 8)}`)
}

/** Where a restore keeps its journal while it swaps folders (beside the user data, never in a sync folder). */
function restoreJournalPath(): string {
  return join(app.getPath('userData'), 'restore-journal.json')
}

/** `frozen`: nothing is written (a restore could neither finish nor put the library back). */
function openStore(root: string, language: Language, frozen = false): LibraryStore {
  const backupDir = backupDirFor(root)
  const synced = resolve(root).toLowerCase() !== resolve(localLibraryPath()).toLowerCase()
  const opened = new LibraryStore(root, language, { backupDir, frozen, ...(synced ? { seenCopies: join(backupDir, 'conflict-copies.json') } : {}) })
  try {
    opened.userName = userInfo().username
  } catch {
    opened.userName = ''
  }
  opened.onHealthChange = () => broadcastHealth()
  return opened
}

/** Another PC changed the shared folder: reload and refresh every window. */
function watchSyncedLibrary(): void {
  store.watchExternalChanges((change) => {
    if (change.library) broadcastLibrary()
    if (change.bookId) broadcastBookData(change.bookId, store.getBookData(change.bookId))
  })
  // what a cloud drive put aside while this PC was off: once it has brought what other PCs did since
  store.readCopiesSoon(isTest ? undefined : 30_000)
}

/** The library was restored from a backup this session (shown once, in the library). */
let restoredInfo: LibraryHealth['restored']
/**
 * A restore is replacing the library: the store that was open is closed, nothing is
 * imported, no book opens, and quitting waits until the restore is done.
 */
let restoring = false
let quitWhenDone = false

/** A restore cut short was undone at start-up. */
let restoreUndone = false
/** A restore could neither finish nor put the library back: the folder the library from before is in. */
let restoreStuck: string | undefined

function libraryHealth(): LibraryHealth {
  return {
    ...store.getHealth(),
    ...(syncState.unavailable ? { syncUnavailable: syncState.unavailable } : {}),
    ...(restoredInfo ? { restored: restoredInfo } : {}),
    ...(restoreUndone ? { restoreUndone } : {}),
    ...(restoreStuck ? { restoreStuck } : {})
  }
}

function broadcastHealth(): void {
  if (!store) return
  const health = libraryHealth()
  for (const win of allWindows()) win.webContents.send(IPC.libraryHealthChanged, health)
}

/** Book files left without a record (an import cut short by a crash) get their record back. */
function adoptOrphanedBooks(): void {
  // a sync folder can hold another PC's new books before its library.json arrives
  if (syncState.enabled) return
  const title = inLanguage(store.getSettings().language, { 'zh-TW': '找回的書', 'zh-CN': '找回的书', en: 'Found book' })
  void store.adoptOrphans(title).then((n) => {
    if (n) broadcastLibrary()
  })
}

/** A folder as File Explorer finds it (the Store version's AppData is inside its package). */
function folderShown(path: string): string {
  if (!process.windowsStore) return path
  const shown = packagedPath(path, process.execPath, app.getPath('appData'), process.env.LOCALAPPDATA ?? '')
  return shown && existsSync(shown) ? shown : path
}

function libraryFolderShown(): string {
  return folderShown(store.root)
}

function backupError(err: unknown): BackupError {
  const reason = fileErrorReason(errorCode(err))
  return reason === 'unreadable' ? 'other' : reason
}

/** A file name Windows accepts, from a book title. */
function safeFileName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '')
  return [...clean].slice(0, 120).join('') || APP_NAME.en
}

function registerDataIpc(): void {
  const parentOf = (event: IpcMainInvokeEvent): BrowserWindow | undefined => senderWindow(event) ?? undefined
  const said = <T,>(text: Record<Language, T>): T => inLanguage(store.getSettings().language, text)

  ipcMain.handle(IPC.libraryHealth, () => libraryHealth())
  ipcMain.handle(IPC.retrySave, () => {
    const ok = store.retrySave()
    broadcastHealth()
    return ok
  })
  ipcMain.handle(IPC.bookDataIssue, (_e, id: unknown) => store.bookDataIssue(str(id)))
  ipcMain.handle(IPC.allAnnotations, () => store.allAnnotations())

  ipcMain.handle(IPC.locateBookFile, async (event, id: unknown) => {
    const book = store.getBook(str(id))
    if (!book?.fileName) return false
    // a book of a format with several extensions may be found under any of them
    const sameFormat: Partial<Record<BookFormat, string[]>> = { mobi: ['mobi', 'azw3', 'azw', 'prc'], comic: ['cbz', 'zip'], fb2: ['fb2', 'zip'] }
    const ext = book.fileName.slice(book.fileName.lastIndexOf('.') + 1).toLowerCase()
    let path = isTest ? process.env.PAGEWELL_LOCATE_FILE : undefined
    if (!path) {
      const options: Electron.OpenDialogOptions = {
        title: said({ 'zh-TW': '找出檔案', 'zh-CN': '查找文件', en: 'Locate file' }),
        properties: ['openFile'],
        filters: [{ name: book.title, extensions: sameFormat[book.format] ?? [ext] }]
      }
      const win = parentOf(event)
      const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
      if (res.canceled || !res.filePaths[0]) return false
      path = res.filePaths[0]
    }
    const relinked = await store.relinkBookFile(book.id, path)
    if (typeof relinked === 'string') return relinked
    if (relinked) broadcastLibrary()
    return !!relinked
  })

  ipcMain.handle(IPC.saveTextFile, async (event, name: unknown, text: unknown, format: unknown): Promise<SaveTextResult | null> => {
    const ext: NotesFormat = format === 'txt' ? 'txt' : 'md'
    const fileName = `${safeFileName(str(name))}.${ext}`
    let path = isTest ? process.env.PAGEWELL_SAVE_PATH : undefined
    if (!path) {
      const options: Electron.SaveDialogOptions = {
        title: said({ 'zh-TW': '匯出畫線與筆記', 'zh-CN': '导出划线和笔记', en: 'Export highlights and notes' }),
        defaultPath: join(app.getPath('documents'), fileName),
        filters: [ext === 'md' ? { name: 'Markdown', extensions: ['md'] } : { name: said({ 'zh-TW': '純文字', 'zh-CN': '纯文本', en: 'Text' }), extensions: ['txt'] }]
      }
      const win = parentOf(event)
      const res = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
      if (res.canceled || !res.filePath) return null
      path = res.filePath
    }
    try {
      writeFileSync(path, str(text), 'utf8')
    } catch (err) {
      // a full disk, a folder the reader may not write to, a file open in another program
      return { error: saveFailureOf(errorCode(err)) }
    }
    return { path }
  })

  ipcMain.handle(IPC.copyText, (_e, text: unknown) => {
    // tests read what was copied here; a hidden test run leaves the clipboard of whoever is
    // using the PC alone
    if (isTest) (globalThis as { __pagewellClipboard?: string }).__pagewellClipboard = str(text)
    if (!hiddenWindows) clipboard.writeText(str(text))
  })

  // the Microsoft Store version; tests stand in for it with PAGEWELL_STORE_APP=1
  const storeApp = !!process.windowsStore || (isTest && process.env.PAGEWELL_STORE_APP === '1')
  ipcMain.handle(IPC.libraryInfo, (): LibraryInfo => {
    // Windows deletes a packaged app's AppData with it (the folder that holds the user-data
    // folder); a library elsewhere, such as a sync folder, stays
    const rel = relative(dirname(app.getPath('userData')), store.root)
    const inAppData = !!rel && !rel.startsWith('..') && !isAbsolute(rel)
    return { path: libraryFolderShown(), books: store.getState().books.length, booksBytes: store.booksBytes, removedWithApp: storeApp && inAppData }
  })
  // only these two folders: never a path a window names
  ipcMain.handle(IPC.openLibraryFolder, async (_e, which: unknown) => {
    const path = which === 'restoredAside' ? (restoredInfo?.aside ?? restoreStuck) : store.root
    if (path && !isTest) await shell.openPath(folderShown(path))
  })

  ipcMain.handle(IPC.backupLibrary, async (event, includeBooks: unknown) => {
    let dir = isTest ? process.env.PAGEWELL_BACKUP_DIR : undefined
    if (!dir) {
      const options: Electron.OpenDialogOptions = {
        title: said({ 'zh-TW': '選擇存放備份的資料夾', 'zh-CN': '选择存放备份的文件夹', en: 'Choose a folder for the backup' }),
        defaultPath: app.getPath('documents'),
        properties: ['openDirectory', 'createDirectory']
      }
      const win = parentOf(event)
      const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
      if (res.canceled || !res.filePaths[0]) return null
      dir = res.filePaths[0]
    }
    store.flushAll()
    const books = store.getState().books.length
    const path = join(dir, freeFileName(dir, backupFileName(new Date())))
    try {
      const withBooks = includeBooks === true
      const manifest = { app: 'Pagewell' as const, version: app.getVersion(), createdAt: Date.now(), books, includesBooks: withBooks }
      const notesLeftOut: string[] = []
      const bytes = await writeBackup(path, manifest, store.backupSources(withBooks, notesLeftOut))
      return { path, books, bytes, notesLeftOut: notesLeftOut.length }
    } catch (err) {
      console.error('Backup failed', err)
      return { error: backupError(err) }
    }
  })

  /** Backups picked but not restored yet, by the token the window refers to them with. */
  const picked = new Map<string, string>()
  ipcMain.handle(IPC.chooseBackup, async (event) => {
    let file = isTest ? process.env.PAGEWELL_RESTORE_FILE : undefined
    if (!file) {
      const options: Electron.OpenDialogOptions = {
        title: said({ 'zh-TW': '選擇備份檔', 'zh-CN': '选择备份文件', en: 'Choose a backup' }),
        defaultPath: app.getPath('documents'),
        properties: ['openFile'],
        filters: [{ name: said({ 'zh-TW': '頁頁備份', 'zh-CN': '页页备份', en: 'Pagewell backup' }), extensions: ['zip'] }]
      }
      const win = parentOf(event)
      const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
      if (res.canceled || !res.filePaths[0]) return null
      file = res.filePaths[0]
    }
    const backup = await readBackup(file)
    if ('error' in backup) return { error: backup.error }
    const { manifest } = backup
    const token = createHash('sha1').update(`${file}\n${Date.now()}`).digest('hex')
    picked.set(token, file)
    return { token, fileName: basename(file), createdAt: manifest.createdAt, books: manifest.books, includesBooks: manifest.includesBooks }
  })

  ipcMain.handle(IPC.restoreBackup, async (_e, token: unknown) => {
    const file = picked.get(str(token))
    if (!file) return { error: 'notBackup' }
    if (syncSwitch) return { error: 'busy' }
    picked.delete(str(token))
    const before = store
    const { root } = before
    const language = store.getSettings().language
    restoring = true
    try {
      await settleForSwitch()
      // the library that was open writes nothing more: not into the folder being restored
      await store.close()
      let aside: string
      try {
        aside = await restoreLibrary(file, root, { journal: restoreJournalPath() })
      } catch (err) {
        console.error('Restore failed', err)
        if (err instanceof RestoreStuckError) {
          // neither the backup nor the library is in place: save nothing; the next start tries again
          store = openStore(root, language, true)
          restoreStuck = err.aside
          broadcastHealth()
          return { error: 'stuck' }
        }
        // the library is as it was: open it again
        store = openStore(root, language)
        if (syncState.enabled) watchSyncedLibrary()
        return { error: err instanceof RestoreBusyError ? 'busy' : err instanceof BackupRefusedError ? err.reason : backupError(err) }
      }
      store = openStore(root, language)
      restoredInfo = { books: store.getState().books.length, aside }
      if (syncState.enabled) watchSyncedLibrary()
      store.restoredOver(before)
      applyAppTheme()
      // the library window starts again on the restored library
      setTimeout(() => libraryWindow?.webContents.reload(), 100)
      return { books: restoredInfo.books, aside }
    } finally {
      restoring = false
      if (quitWhenDone) setTimeout(() => app.quit(), 0)
    }
  })
}

// ---------------------------------------------------------------------------
// What the windows may load and do

/** Browser permissions the app uses; a book's page gets no others (it can't run script either). */
const ALLOWED_PERMISSIONS = new Set(['clipboard-sanitized-write', 'fullscreen'])

/**
 * Books are untrusted HTML. Their pages may load the app's own files and nothing else from
 * the disk or the network share a file: URL can name (see file-guard.ts); and the session
 * grants no permission the app doesn't use.
 */
function guardSession(): void {
  const folders = [app.getAppPath(), process.resourcesPath]
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['file://*/*'] }, (details, callback) => {
    const allowed = allowedFileUrl(details.url, folders)
    if (!allowed) console.warn('Refused a file: URL outside the app:', details.url.slice(0, 200))
    callback({ cancel: !allowed })
  })
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) => callback(ALLOWED_PERMISSIONS.has(permission)))
  session.defaultSession.setPermissionCheckHandler((_contents, permission) => ALLOWED_PERMISSIONS.has(permission))
}

// ---------------------------------------------------------------------------
// App lifecycle

if (gotLock) {
  pendingOpenPaths = bookPathsFromArgv(process.argv)

  app.whenReady().then(async () => {
    // a packaged (Store) app has the AppUserModelID Windows gave it; setting another one
    // splits its taskbar button and hides its jump list
    if (!process.windowsStore) app.setAppUserModelId('com.pagewell.reader')
    Menu.setApplicationMenu(null)
    guardSession()
    migrateFromFolio()
    // a restore cut short (a crash, a power cut): finish it, or put the library back
    const recovery = finishInterruptedRestore(restoreJournalPath())
    const stuckAt = (root: string): boolean => recovery?.outcome === 'stuck' && resolve(recovery.root).toLowerCase() === resolve(root).toLowerCase()
    syncLeftovers = Promise.all([finishBringingHome(localLibraryPath()), clearUnfinished(unfinishedCopiesPath())])
    const synced = syncedLibraryPath()
    // a first start speaks the system's language; a library that has one keeps it
    const language = languageFromLocales([app.getLocale(), ...app.getPreferredSystemLanguages()])
    if (synced && existsSync(synced)) {
      store = openStore(synced, language, stuckAt(synced))
      syncState = { enabled: true, path: synced }
      watchSyncedLibrary()
    } else {
      store = openStore(localLibraryPath(), language, stuckAt(localLibraryPath()))
      syncState = { enabled: false, path: store.root, unavailable: synced ?? undefined }
    }
    if (recovery?.outcome === 'finished') restoredInfo = { books: store.getState().books.length, aside: recovery.aside }
    else if (recovery?.outcome === 'undone') restoreUndone = true
    else if (recovery?.outcome === 'stuck') restoreStuck = recovery.aside
    else removeStaleStaging(store.root)

    protocol.handle('folio', async (request) => {
      const url = new URL(request.url)
      // folio://book/<id> (range requests supported)
      if (url.host === 'book') {
        const id = decodeURIComponent(url.pathname.replace(/^\//, ''))
        const path = /^[\w-]+$/.test(id) ? store.bookPath(id) : null
        if (path && existsSync(path)) return fileResponse(path, request)
        return new Response('Not found', { status: 404 })
      }
      // folio://comic/<id>/<page>: a page of a comic, read from its file when it is shown
      if (url.host === 'comic') {
        const [id, page] = url.pathname.split('/').filter(Boolean)
        try {
          const { bytes, type } = await store.comicPage(id, Number(page))
          return new Response(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength), {
            headers: { 'Content-Type': type, 'Content-Length': String(bytes.length), 'Cache-Control': 'private, max-age=3600' }
          })
        } catch (err) {
          console.warn('A page of a comic could not be read', id, page, err)
          return new Response('Not found', { status: 404 })
        }
      }
      // folio://cover/<id>
      if (url.host === 'cover') {
        const id = decodeURIComponent(url.pathname.replace(/^\//, ''))
        if (/^[\w-]+$/.test(id)) {
          const path = store.coverPath(id)
          // (streamed like a book: file: URLs outside the app are refused, see guardSession)
          if (existsSync(path)) return fileResponse(path, request)
        }
      }
      return new Response('Not found', { status: 404 })
    })

    registerIpc()
    registerDataIpc()
    registerDictionaries(isTest, (states) => {
      for (const win of allWindows()) win.webContents.send(IPC.dictionariesChanged, states)
    })
    applyAppTheme()
    libraryWindow = createLibraryWindow()
    adoptOrphanedBooks()
    void sweepUnzipped()
    // a moment after the library window opens, so the check never slows the start
    updates.setAutomatic(store.getSettings().checkForUpdates, isTest ? 0 : 5000)

    nativeTheme.on('updated', () => {
      for (const win of allWindows()) win.webContents.send(IPC.settingsChanged, store.getSettings())
    })

    await openPending()
  })

  app.on('window-all-closed', () => {
    // (the app starts again by itself, or shows the library)
    if (syncSwitch?.unseen) return
    app.quit()
  })

  // Windows shutting down, restarting or signing out ends the app without before-quit: write
  // what waits (the progress read, the windows' sizes) while there is time.
  app.on('browser-window-created', (_event, win) => {
    win.on('session-end', () => {
      try {
        store?.flushAll()
      } catch (err) {
        console.error('Failed to flush library at the end of the session', err)
      }
    })
  })

  app.on('before-quit', (event) => {
    // a restore is replacing the library, or it moves: quit once that is done, never halfway
    // (books being copied are stopped, and their unfinished copies deleted)
    if (restoring || syncSwitch) {
      event.preventDefault()
      quitWhenDone = true
      syncSwitch?.stop.abort()
      return
    }
    try {
      // (the day's copies are made once the windows have closed: will-quit)
      store?.saveAll()
    } catch (err) {
      console.error('Failed to flush library on quit', err)
    }
  })

  // The windows close after before-quit, and save as they close (the place read, their size)
  // on timers the quit doesn't wait for: write it all once they are closed.
  app.on('will-quit', () => {
    void closeAllComics()
    try {
      store?.flushAll()
    } catch (err) {
      console.error('Failed to flush library on quit', err)
    }
  })
}
