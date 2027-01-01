import { expect, Page, test } from '@playwright/test'
import { execFileSync, spawn } from 'child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { FIXTURES, importFixtures, launchApp, openReader } from './launch'
import { restoreLibrary, writeBackup } from '../src/main/backup'
import { LibraryStore } from '../src/main/library-store'

/* eslint-disable @typescript-eslint/no-explicit-any */

// "Your data is safe and yours": what Pagewell does when the files holding a reader's
// books, highlights and notes can't be read or written, and the ways to take them along.

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

const libraryFile = (userData: string): string => join(userData, 'library', 'library.json')
const dataFile = (userData: string, id: string): string => join(userData, 'library', 'data', `${id}.json`)

/** A profile with Alice, three highlights (one with a note) under two chapters, and a bookmark. */
async function seedAlice(userData: string): Promise<string> {
  const { app, library } = await launchApp(userData)
  try {
    await importFixtures(library, ['alice.epub'])
    return await library.evaluate(async () => {
      const id = (await window.folio.getLibrary()).books[0].id
      const day = new Date(2026, 11, 13, 9).getTime()
      await window.folio.saveBookData(id, {
        location: 'epubcfi(/6/8!/4/2/1:0)',
        progress: 0.2,
        // (on their words: a highlight whose CFI holds other words is looked for elsewhere)
        annotations: [
          { id: 'h1', color: 'yellow', cfi: 'epubcfi(/6/6!/4/2[pgepubid00003]/18,/1:1,/1:18)', text: 'Down, down, down.', chapter: 'Down the Rabbit-Hole', progress: 0.1, createdAt: day, updatedAt: day },
          { id: 'h2', color: 'blue', cfi: 'epubcfi(/6/6!/4/2[pgepubid00003]/18,/1:19,/3:16)', text: 'Would the fall never come to an end?', note: '她一直往下掉', chapter: 'Down the Rabbit-Hole', progress: 0.11, createdAt: day, updatedAt: day },
          { id: 'h3', color: 'underline', cfi: 'epubcfi(/6/8!/4/2[pgepubid00004]/4,/1:2,/1:26)', text: 'Curiouser and curiouser!', chapter: 'The Pool of Tears', progress: 0.2, createdAt: day, updatedAt: day }
        ],
        bookmarks: [{ id: 'b1', cfi: 'epubcfi(/6/8!/4/2/1:0)', createdAt: day }]
      })
      await window.folio.createCollection('Favourites', [id])
      return id
    })
  } finally {
    await app.close()
  }
}

/** Settings in the library window (Ctrl+,), once the library is showing. */
async function openSettings(library: Page): Promise<void> {
  await expect(library.locator('.page-title')).toBeVisible()
  // pressed the moment the page shows: the shortcuts must already work then
  await library.keyboard.press('Control+,')
  await expect(library.locator('.settings-page')).toBeVisible()
}

async function bookCount(library: Page): Promise<number> {
  return library.evaluate(async () => (await window.folio.getLibrary()).books.length)
}

/** Holds a file open with no sharing, as a sync client, a backup tool or antivirus can. */
function lockFile(path: string, seconds: number): Promise<() => Promise<void>> {
  return new Promise((resolve) => {
    const ps = spawn(
      'powershell',
      ['-NoProfile', '-Command', `$f=[IO.File]::Open('${path}','Open','Read','None'); Write-Output locked; Start-Sleep ${seconds}; $f.Close()`],
      { windowsHide: true }
    )
    const released = new Promise<void>((done) => ps.once('exit', () => done()))
    ps.stdout.on('data', (d) => {
      if (String(d).includes('locked')) resolve(() => released)
    })
  })
}

test.describe.serial('Pagewell your data is safe and yours', () => {
  test('a damaged highlights file is kept, not wiped, and the reader says so', async () => {
    const userData = tempDir('pagewell-e2e-data-')
    const id = await seedAlice(userData)
    const file = dataFile(userData, id)
    const good = readFileSync(file, 'utf8')
    const torn = good.slice(0, good.length >> 1)
    writeFileSync(file, torn)

    const { app, library } = await launchApp(userData)
    try {
      const reader = await openReader(app, library, 'Alice')
      const notice = reader.locator('.reader-notice[data-issue="damaged"]')
      await expect(notice).toBeVisible({ timeout: 60_000 })
      await expect(notice).toContainText('這本書的畫線與筆記檔案已損毀')
      await expect(notice).toContainText('不會儲存')
      // the highlights come back from the copy kept of them
      const shown = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().data.annotations.length)
      expect(shown).toBe(3)
      // the reader turns pages and closes the book: nothing is written over the file
      await reader.keyboard.press('ArrowRight')
      await reader.waitForTimeout(800)
      await reader.evaluate(() => window.folio.closeWindow())
      await library.waitForTimeout(1000)
    } finally {
      await app.close()
    }
    expect(existsSync(file)).toBe(false)
    const kept = readdirSync(join(userData, 'library', 'data')).filter((f) => f.startsWith(`${id}.json.corrupt-`))
    expect(kept).toHaveLength(1)
    expect(readFileSync(join(userData, 'library', 'data', kept[0]), 'utf8')).toBe(torn)

    // the next start reads the good copy and saves again
    const again = await launchApp(userData)
    try {
      const data = await again.library.evaluate((bookId) => window.folio.getBookData(bookId), id)
      expect(data.annotations.map((a: any) => a.id)).toEqual(['h1', 'h2', 'h3'])
      expect(data.bookmarks).toHaveLength(1)
      expect(await again.library.evaluate((bookId) => window.folio.getBookDataIssue(bookId), id)).toBeNull()
    } finally {
      await again.app.close()
    }
    rmSync(userData, { recursive: true, force: true })
  })

  test('a damaged library.json is restored from its copy, with a message', async () => {
    const userData = tempDir('pagewell-e2e-library-')
    await seedAlice(userData)
    {
      // a second session: more books
      const { app, library } = await launchApp(userData)
      await importFixtures(library, ['alice.epub', 'xiyouji.epub', 'sample.pdf'])
      await app.close()
    }
    writeFileSync(libraryFile(userData), readFileSync(libraryFile(userData), 'utf8').slice(0, 300))
    let launched = await launchApp(userData)
    try {
      const notice = launched.library.locator('.info-bar[data-notice="recovered"]')
      await expect(notice).toBeVisible()
      await expect(notice).toContainText('書櫃檔案已損毀，已從備份還原')
      await expect(notice).toContainText('3 本書')
      expect(await bookCount(launched.library)).toBe(3)
      const state = await launched.library.evaluate(() => window.folio.getLibrary())
      expect(state.collections.map((c: any) => c.name)).toEqual(['Favourites'])
      // the notice can be closed
      await notice.locator('button[aria-label="關閉"]').click()
      await expect(notice).toHaveCount(0)
    } finally {
      await launched.app.close()
    }
    expect(readdirSync(join(userData, 'library')).filter((f) => f.startsWith('library.json.corrupt-'))).toHaveLength(1)

    // valid JSON of the wrong shape: the same, and the backup isn't overwritten with it
    writeFileSync(libraryFile(userData), '[]')
    launched = await launchApp(userData)
    try {
      await expect(launched.library.locator('.info-bar[data-notice="recovered"]')).toBeVisible()
      expect(await bookCount(launched.library)).toBe(3)
    } finally {
      await launched.app.close()
    }
    // neither copy was replaced by it: the last session start's, and the day's (the newest)
    expect(JSON.parse(readFileSync(`${libraryFile(userData)}.bak`, 'utf8')).books.length).toBeGreaterThan(0)
    const days = readdirSync(join(userData, 'backups')).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    expect(JSON.parse(readFileSync(join(userData, 'backups', days.sort().pop()!, 'library.json'), 'utf8')).books).toHaveLength(3)
    rmSync(userData, { recursive: true, force: true })
  })

  test('a library file held by another program opens read-only and is never written over', async () => {
    test.skip(process.platform !== 'win32', 'locks a file the Windows way')
    const userData = tempDir('pagewell-e2e-locked-')
    await seedAlice(userData)
    const before = readFileSync(libraryFile(userData), 'utf8')
    const released = await lockFile(libraryFile(userData), 15)
    const { app, library } = await launchApp(userData)
    try {
      const notice = library.locator('.info-bar[data-notice="readOnly"]')
      await expect(notice).toBeVisible()
      await expect(notice).toContainText('無法開啟書櫃檔案')
      // the copy from the last session is shown meanwhile
      expect(await bookCount(library)).toBe(1)
      await library.evaluate(async () => {
        const state = await window.folio.getLibrary()
        await window.folio.updateBook(state.books[0].id, { finished: true })
        await window.folio.createCollection('Made while locked', [])
      })
      // (its Finished page has the years all the same)
      await library.click('nav >> text="已讀完"')
      await expect(library.locator('.timeline-year h2')).toHaveText([String(new Date().getFullYear())])
      await library.waitForTimeout(800)
    } finally {
      await app.close()
    }
    await released()
    expect(readFileSync(libraryFile(userData), 'utf8')).toBe(before)
    rmSync(userData, { recursive: true, force: true })
  })

  test('a folder of books is added with its subfolders, and each file that is not says why', async () => {
    const userData = tempDir('pagewell-e2e-folder-')
    const src = tempDir('pagewell-e2e-folder-src-')
    const folder = join(src, '金庸 全集（修訂版）')
    mkdirSync(join(folder, '第二部', '外傳'), { recursive: true })
    copyFileSync(join(FIXTURES, 'alice.epub'), join(folder, 'alice.epub'))
    copyFileSync(join(FIXTURES, 'xiyouji.epub'), join(folder, '第二部', 'xiyouji.epub'))
    copyFileSync(join(FIXTURES, 'hongloumeng.txt'), join(folder, '第二部', '外傳', 'hongloumeng.txt'))
    writeFileSync(join(folder, 'cover.jpg'), 'not a book, passed over')
    writeFileSync(join(src, 'notes.docx'), 'docx')
    mkdirSync(join(src, 'empty'))
    const { app, library } = await launchApp(userData)
    try {
      await app.evaluate((_electron, paths) => {
        process.env.PAGEWELL_IMPORT_PATHS = paths
      }, JSON.stringify([folder, join(src, 'notes.docx'), join(src, 'empty'), join(src, 'gone.epub')]))
      // Add books (Ctrl+O), with the files chosen, once the library is showing
      await expect(library.locator('.page-title')).toBeVisible()
      await library.keyboard.press('Control+O')
      await expect(library.locator('.toast')).toHaveText(
        '已加入 3 本書；3 個檔案無法加入：notes.docx（不支援的格式）、empty（資料夾裡沒有書）、gone.epub（無法讀取）'
      )
      expect(await bookCount(library)).toBe(3)
    } finally {
      await app.close()
      rmSync(src, { recursive: true, force: true })
    }
    rmSync(userData, { recursive: true, force: true })
  })

  test('a library that cannot be written shows a lasting banner, and a book it cannot add says why', async () => {
    test.skip(process.platform !== 'win32', 'denies writing the Windows way')
    const userData = tempDir('pagewell-e2e-readonly-')
    await seedAlice(userData)
    const root = join(userData, 'library')
    const user = process.env.USERNAME!
    // a deny entry, of writing only: granting just read and run didn't stop the CI runner
    // (an administrator) from writing, and denying W denies reading too (it holds SYNCHRONIZE)
    execFileSync('icacls', [root, '/deny', `${user}:(OI)(CI)(WD,AD,WEA,WA,DE,DC)`], { stdio: 'ignore' })
    try {
      const { app, library } = await launchApp(userData)
      try {
        await library.evaluate(async () => {
          const state = await window.folio.getLibrary()
          await window.folio.updateBook(state.books[0].id, { finished: true })
        })
        const banner = library.locator('.info-bar[data-notice="save"]')
        await expect(banner).toBeVisible()
        await expect(banner).toContainText('無法儲存變更')
        await expect(banner).toContainText('沒有寫入書櫃資料夾的權限')
        // no close button: it stays until a save works
        await expect(banner.locator('button[aria-label="關閉"]')).toHaveCount(0)
        await app.evaluate((_electron, paths) => {
          process.env.PAGEWELL_IMPORT_PATHS = paths
        }, JSON.stringify([join(FIXTURES, 'xiyouji.epub')]))
        await expect(library.locator('.page-title')).toBeVisible()
        await library.keyboard.press('Control+O')
        await expect(library.locator('.toast')).toHaveText('1 個檔案無法加入：xiyouji.epub（沒有權限）')
      } finally {
        await app.close()
      }
    } finally {
      execFileSync('icacls', [root, '/remove:d', user, '/T'], { stdio: 'ignore' })
      execFileSync('icacls', [root, '/reset', '/T'], { stdio: 'ignore' })
    }
    rmSync(userData, { recursive: true, force: true })
  })

  test('books copied in an import cut short come back at the next start', async () => {
    const userData = tempDir('pagewell-e2e-adopt-')
    const src = tempDir('pagewell-e2e-adopt-src-')
    const files = Array.from({ length: 25 }, (_, i) => {
      const path = join(src, `網路小說 第${i + 1}部.txt`)
      writeFileSync(path, `網路小說 第${i + 1}部\n\n${'正文。'.repeat(200 + i)}`)
      return path
    })
    {
      const { app, library } = await launchApp(userData)
      await library.evaluate((paths) => window.folio.importFiles(paths), files)
      await app.close()
    }
    // library.json as a crash leaves it: the last five books copied but not recorded
    const json = JSON.parse(readFileSync(libraryFile(userData), 'utf8'))
    const lost = json.books.slice(0, 5).map((b: any) => b.id)
    json.books = json.books.slice(5)
    writeFileSync(libraryFile(userData), JSON.stringify(json))
    writeFileSync(join(userData, 'library', 'books', 'cut-short.txt.part'), '網路')
    const { app, library } = await launchApp(userData)
    try {
      await expect(library.locator('.info-bar[data-notice="adopted"]')).toContainText('找回了 5 本書')
      expect(await bookCount(library)).toBe(25)
      const ids = await library.evaluate(async () => (await window.folio.getLibrary()).books.map((b) => b.id))
      expect(ids).toEqual(expect.arrayContaining(lost))
      // adding the same files again adds no copies
      const again = await library.evaluate((paths) => window.folio.importFiles(paths), files)
      expect([again.added.length, again.duplicates.length]).toEqual([0, 25])
      expect(readdirSync(join(userData, 'library', 'books'))).toHaveLength(25)
    } finally {
      await app.close()
      rmSync(src, { recursive: true, force: true })
    }
    rmSync(userData, { recursive: true, force: true })
  })

  test('a book whose file is missing says so, and its file can be found again or the book removed', async () => {
    const userData = tempDir('pagewell-e2e-missing-')
    const id = await seedAlice(userData)
    const record = JSON.parse(readFileSync(libraryFile(userData), 'utf8')).books[0]
    rmSync(join(userData, 'library', 'books', record.fileName))
    const { app, library } = await launchApp(userData)
    try {
      let reader = await openReader(app, library, 'Alice')
      const overlay = reader.locator('[data-testid="missing-file"]')
      await expect(overlay).toBeVisible({ timeout: 30_000 })
      await expect(overlay).toContainText('找不到這本書的檔案')
      await expect(overlay).not.toContainText('損毀')
      // a file of another format isn't taken
      await app.evaluate((_electron, path) => {
        process.env.PAGEWELL_LOCATE_FILE = path
      }, join(FIXTURES, 'sample.pdf'))
      await overlay.locator('button:has-text("找出檔案…")').click()
      await expect(reader.locator('.toast')).toContainText('這個檔案和這本書的格式不同')
      await expect(overlay).toBeVisible()
      expect(existsSync(join(userData, 'library', 'books', record.fileName))).toBe(false)
      await app.evaluate((_electron, path) => {
        process.env.PAGEWELL_LOCATE_FILE = path
      }, join(FIXTURES, 'alice.epub'))
      await overlay.locator('button:has-text("找出檔案…")').click()
      // the book opens with the file found
      await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
      expect(existsSync(join(userData, 'library', 'books', record.fileName))).toBe(true)
      // closed for good before the book is opened again (an open window is reused)
      const gone = reader.waitForEvent('close')
      await reader.evaluate(() => window.folio.closeWindow())
      await gone

      // gone again: this time the reader removes the book
      rmSync(join(userData, 'library', 'books', record.fileName))
      reader = await openReader(app, library, 'Alice')
      await reader.locator('[data-testid="missing-file"] button:has-text("從書櫃移除")').click()
      const closed = reader.waitForEvent('close')
      await reader.locator('.dialog button.primary').click()
      await closed
      expect(await bookCount(library)).toBe(0)
    } finally {
      await app.close()
    }
    void id
    rmSync(userData, { recursive: true, force: true })
  })

  test('a sync folder that cannot be reached shows a banner, not an empty library', async () => {
    const userData = tempDir('pagewell-e2e-syncaway-')
    const away = join(tempDir('pagewell-e2e-cloud-'), 'Pagewell Library')
    writeFileSync(join(userData, 'library-location.json'), JSON.stringify({ path: away }))
    const { app, library } = await launchApp(userData)
    try {
      const banner = library.locator('.info-bar[data-notice="sync"]')
      await expect(banner).toBeVisible()
      await expect(banner).toContainText('無法存取同步資料夾')
      await expect(banner).toContainText(away)
      await expect(library.locator('.lib-content')).toContainText('同步資料夾可以存取時，你的書會顯示在這裡。')
      await expect(library.locator('.welcome')).toHaveCount(0)
    } finally {
      await app.close()
    }
    rmSync(userData, { recursive: true, force: true })
  })

  test('restoring a library in a sync folder warns about Pagewell on other PCs first', async () => {
    const userData = tempDir('pagewell-e2e-syncrestore-')
    const cloud = tempDir('pagewell-e2e-syncrestore-cloud-')
    const shared = join(cloud, 'Pagewell Library')
    mkdirSync(shared)
    writeFileSync(join(userData, 'library-location.json'), JSON.stringify({ path: shared }))
    const { app, library } = await launchApp(userData)
    try {
      await importFixtures(library, ['alice.epub'])
      await app.evaluate((_electron, dir) => {
        process.env.PAGEWELL_BACKUP_DIR = dir
      }, cloud)
      await openSettings(library)
      await library.locator('.settings-card:has-text("備份書櫃") button').click()
      await expect(library.locator('.toast')).toContainText('已備份到')
      const zip = readdirSync(cloud).find((f) => f.endsWith('.zip'))!
      await app.evaluate((_electron, path) => {
        process.env.PAGEWELL_RESTORE_FILE = path
      }, join(cloud, zip))
      await library.locator('.settings-card:has-text("從備份還原") button').click()
      const dialog = library.locator('.dialog')
      await expect(dialog).toContainText('這個書櫃在同步資料夾裡。請先關閉其他電腦上的頁頁')
      await dialog.locator('button:has-text("取消")').click()
      await expect(dialog).toHaveCount(0)
      expect(await bookCount(library)).toBe(1)
    } finally {
      await app.close()
      rmSync(cloud, { recursive: true, force: true })
    }
    rmSync(userData, { recursive: true, force: true })
  })

  test('a restore cut short after the library moved aside is finished at the next start', async () => {
    const userData = tempDir('pagewell-e2e-cutshort-')
    await seedAlice(userData)
    const root = join(userData, 'library')
    const zip = join(userData, 'backup.zip')
    // a backup of Alice; then another book; then a restore that stops as a crash would
    const store = new LibraryStore(root, 'zh-TW')
    await writeBackup(zip, { app: 'Pagewell', version: 'x', createdAt: Date.now(), books: 1, includesBooks: true }, store.backupSources(true))
    await store.importFiles([join(FIXTURES, 'xiyouji.epub')])
    await store.close()
    await expect(restoreLibrary(zip, root, { journal: join(userData, 'restore-journal.json'), crashAt: 'aside' })).rejects.toThrow()
    expect(existsSync(root)).toBe(false)

    const { app, library } = await launchApp(userData)
    try {
      await expect(library.locator('.info-bar[data-notice="restored"]')).toContainText('還原了 1 本書')
      expect(await bookCount(library)).toBe(1)
      const data = await library.evaluate(async () => window.folio.getBookData((await window.folio.getLibrary()).books[0].id))
      expect(data.annotations).toHaveLength(3)
    } finally {
      await app.close()
    }
    expect(existsSync(join(userData, 'restore-journal.json'))).toBe(false)
    expect(readdirSync(userData).filter((f) => f.startsWith('library.before-restore-'))).toHaveLength(1)
    rmSync(userData, { recursive: true, force: true })
  })

  test('Settings warns that uninstalling the Microsoft Store version deletes the library', async () => {
    const userData = tempDir('pagewell-e2e-store-')
    const { app, library } = await launchApp(userData, { PAGEWELL_STORE_APP: '1' })
    try {
      await openSettings(library)
      const card = library.locator('.settings-card:has-text("書櫃位置")')
      await expect(card).toContainText('從 Microsoft Store 安裝的頁頁解除安裝或重設時，這個資料夾會一併刪除。')
    } finally {
      await app.close()
    }
    rmSync(userData, { recursive: true, force: true })
  })

  test.describe.serial('export, backup and restore', () => {
    let userData = ''
    let out = ''
    let id = ''
    let opened: Awaited<ReturnType<typeof launchApp>>

    test.beforeAll(async () => {
      userData = tempDir('pagewell-e2e-export-')
      out = tempDir('pagewell-e2e-export-out-')
      id = await seedAlice(userData)
      opened = await launchApp(userData)
    })

    test.afterAll(async () => {
      await opened?.app.close()
      rmSync(userData, { recursive: true, force: true })
      rmSync(out, { recursive: true, force: true })
    })

    test("a book's highlights and notes, to a Markdown file and to the clipboard", async () => {
      const { app, library } = opened
      const reader = await openReader(app, library, 'Alice')
      await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
      const file = join(out, 'alice.md')
      await app.evaluate((_electron, path) => {
        process.env.PAGEWELL_SAVE_PATH = path
      }, file)
      await reader.locator('.tb-btn[aria-label="筆記與書籤"]').click()
      await reader.locator('.notes-export:has-text("匯出…")').click()
      await reader.locator('.menu-item:has-text("Markdown 檔案…")').click()
      await expect(reader.locator('.toast')).toContainText('已匯出到「alice.md」')
      const md = readFileSync(file, 'utf8')
      expect(md).toContain("# Alice's Adventures in Wonderland")
      expect(md).toContain('Lewis Carroll')
      expect(md).toContain('## Down the Rabbit-Hole\n\n> Down, down, down.\n\n*黃色 · 2026年12月13日*')
      expect(md).toContain('> Would the fall never come to an end?\n\n**筆記**：她一直往下掉\n\n*藍色 · 2026年12月13日*')
      expect(md).toContain('## The Pool of Tears\n\n> Curiouser and curiouser!\n\n*底線 · 2026年12月13日*')

      // plain text, to the clipboard, from the More menu
      await reader.locator('.more-btn').click()
      await reader.locator('.menu-item:has-text("匯出畫線與筆記…")').click()
      await expect(reader.locator('.menu .menu-header')).toHaveText('匯出畫線與筆記')
      await reader.locator('.menu-item:has-text("複製為純文字")').click()
      await expect(reader.locator('.toast')).toContainText('已複製 3 則畫線')
      const copied = await app.evaluate(() => (globalThis as { __pagewellClipboard?: string }).__pagewellClipboard)
      expect(copied).toContain('「Would the fall never come to an end?」\n筆記：她一直往下掉\n藍色 · 2026年12月13日')

      // a file that can't be written says so, rather than nothing at all
      await app.evaluate((_electron, path) => {
        process.env.PAGEWELL_SAVE_PATH = path
      }, join(out, 'no such folder', 'alice.md'))
      await reader.locator('.more-btn').click()
      await reader.locator('.menu-item:has-text("匯出畫線與筆記…")').click()
      await reader.locator('.menu-item:has-text("Markdown 檔案…")').click()
      await expect(reader.locator('.toast')).toHaveText('無法匯出：發生錯誤')
      await reader.evaluate(() => window.folio.closeWindow())
    })

    test('every book’s highlights and notes in one file, from Settings', async () => {
      const { app, library } = opened
      const file = join(out, 'all.md')
      await app.evaluate((_electron, path) => {
        process.env.PAGEWELL_SAVE_PATH = path
      }, file)
      await openSettings(library)
      await library.locator('.settings-card:has-text("匯出所有畫線與筆記") button').click()
      await library.locator('.menu-item:has-text("Markdown 檔案…")').click()
      await expect(library.locator('.toast')).toContainText('已匯出到「all.md」')
      const md = readFileSync(file, 'utf8')
      expect(md).toMatch(/^# 我的畫線與筆記\n\n\*\d{4}年\d{1,2}月\d{1,2}日 從頁頁匯出\*\n/)
      expect(md).toContain("## Alice's Adventures in Wonderland\n\nLewis Carroll\n\n### Down the Rabbit-Hole")

      // a read-only file is not written over, and the reader is told why
      chmodSync(file, 0o444)
      try {
        await library.locator('.settings-card:has-text("匯出所有畫線與筆記") button').click()
        await library.locator('.menu-item:has-text("Markdown 檔案…")').click()
        await expect(library.locator('.toast')).toHaveText('無法匯出：沒有權限')
        expect(readFileSync(file, 'utf8')).toBe(md)
      } finally {
        chmodSync(file, 0o666)
      }
    })

    test('Settings says where the library is', async () => {
      await openSettings(opened.library)
      const card = opened.library.locator('.settings-card:has-text("書櫃位置")')
      await expect(card).toContainText(join(userData, 'library'))
      await expect(card).toContainText('解除安裝頁頁不會刪除這個資料夾。')
    })

    test('the library backed up to a zip, then restored, with the library before kept aside', async () => {
      const { app, library } = opened
      await app.evaluate((_electron, dir) => {
        process.env.PAGEWELL_BACKUP_DIR = dir
      }, out)
      await openSettings(library)
      await library.locator('.settings-card:has-text("備份書櫃") button').click()
      await expect(library.locator('.toast')).toContainText('已備份到「Pagewell-backup-')
      const zipName = readdirSync(out).find((f) => f.startsWith('Pagewell-backup-') && f.endsWith('.zip'))!
      const zip = await JSZip.loadAsync(readFileSync(join(out, zipName)))
      const record = JSON.parse(await zip.file('library.json')!.async('string')).books[0]
      expect(Object.keys(zip.files).sort()).toEqual(
        ['books/' + record.fileName, `covers/${id}.jpg`, `data/${id}.json`, 'library.json', 'pagewell-backup.json'].sort()
      )
      expect(JSON.parse(await zip.file(`data/${id}.json`)!.async('string')).annotations).toHaveLength(3)
      expect(JSON.parse(await zip.file('pagewell-backup.json')!.async('string'))).toMatchObject({ app: 'Pagewell', books: 1, includesBooks: true })

      // the reader loses the book, then restores the backup
      await library.evaluate((bookId) => window.folio.removeBooks([bookId]), id)
      expect(await bookCount(library)).toBe(0)
      await app.evaluate((_electron, path) => {
        process.env.PAGEWELL_RESTORE_FILE = path
      }, join(out, zipName))
      await library.locator('.settings-card:has-text("從備份還原") button').click()
      const dialog = library.locator('.dialog')
      await expect(dialog).toContainText('的備份取代目前的書櫃嗎？')
      await expect(dialog).toContainText('備份裡有 1 本書，包含書籍檔案')
      await dialog.locator('button.primary').click()
      // the library window starts again on the restored library
      await expect(library.locator('.info-bar[data-notice="restored"]')).toContainText('還原了 1 本書', { timeout: 30_000 })
      expect(await bookCount(library)).toBe(1)
      const data = await library.evaluate((bookId) => window.folio.getBookData(bookId), id)
      expect(data.annotations).toHaveLength(3)
      const state = await library.evaluate(() => window.folio.getLibrary())
      expect(state.collections.map((c: any) => [c.name, c.bookIds])).toEqual([['Favourites', [id]]])
      const aside = readdirSync(userData).filter((f) => f.startsWith('library.before-restore-'))
      expect(aside).toHaveLength(1)
      // the library before the restore, without the book, is kept as it was
      expect(JSON.parse(readFileSync(join(userData, aside[0], 'library.json'), 'utf8')).books).toHaveLength(0)
      // and the book opens
      const reader = await openReader(app, library, 'Alice')
      await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
      await reader.evaluate(() => window.folio.closeWindow())
    })

    test('a backup is restored while a comic is being read, and right after', async () => {
      const { app, library } = opened
      await library.evaluate((p) => window.folio.importFiles([p]), join(FIXTURES, 'manga.cbz'))
      await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.every((b) => b.metadataReady))).toBe(true)
      const reader = await openReader(app, library, '紙月亮')
      // its pages are drawn, read from its file one at a time
      await expect
        .poll(() => reader.evaluate(() => [...document.querySelectorAll('iframe')].some((f) => (f.contentDocument?.querySelector('img')?.naturalWidth ?? 0) > 0)))
        .toBe(true)
      const zipName = readdirSync(out).find((f) => f.startsWith('Pagewell-backup-') && f.endsWith('.zip'))!
      await app.evaluate((_electron, path) => {
        process.env.PAGEWELL_RESTORE_FILE = path
      }, join(out, zipName))
      const before = readdirSync(userData).filter((f) => f.startsWith('library.before-restore-')).length
      await openSettings(library)
      // (the notice of the restore before this one is still there: the page has to be a new one)
      await library.evaluate(() => void ((window as any).__beforeRestore = true))
      await library.locator('.settings-card:has-text("從備份還原") button').click()
      await library.locator('.dialog button.primary').click()
      await expect.poll(() => readdirSync(userData).filter((f) => f.startsWith('library.before-restore-')).length, { timeout: 30_000 }).toBe(before + 1)
      await library.waitForFunction(() => !(window as any).__beforeRestore)
      // the backup has Alice alone; the library with the comic is kept aside
      await expect.poll(() => bookCount(library)).toBe(1)
      await expect(library.locator('.info-bar[data-notice="restored"]')).toContainText('還原了 1 本書')
    })

    test('a zip that is not a backup is refused, and nothing changes', async () => {
      const { app, library } = opened
      const other = join(out, 'photos.zip')
      const zip = new JSZip()
      zip.file('photo.jpg', 'jpg')
      writeFileSync(other, await zip.generateAsync({ type: 'nodebuffer' }))
      await app.evaluate((_electron, path) => {
        process.env.PAGEWELL_RESTORE_FILE = path
      }, other)
      await openSettings(library)
      await library.locator('.settings-card:has-text("從備份還原") button').click()
      await expect(library.locator('.toast')).toContainText('無法還原：這不是頁頁的備份檔')
      expect(await bookCount(library)).toBe(1)
    })
  })
})
