import { expect, Page, test } from '@playwright/test'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { FIXTURES, launchApp } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// "Your data is safe and yours": what Pagewell does when the files holding a reader's
// books, highlights and notes can't be read or written, and the ways to take them along.

function tempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

async function bookCount(library: Page): Promise<number> {
  return library.evaluate(async () => (await window.folio.getLibrary()).books.length)
}

test.describe.serial('Pagewell your data is safe and yours', () => {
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
})
