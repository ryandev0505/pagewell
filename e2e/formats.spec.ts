// Comics (CBZ, and a ZIP of pictures): added, opened, read, and opened again.
import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { importFixtures, launchApp, Launched } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

let dir = ''
test.beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-e2e-formats-'))
})
test.afterAll(() => rmSync(dir, { recursive: true, force: true }))

const bookFrom = (opened: Launched, file: string): Promise<any> =>
  opened.library.evaluate(async (name) => (await window.folio.getLibrary()).books.find((b) => b.originalPath?.endsWith(name)), file)

/** The reader window of the book imported from a file of this name, ready to read. */
async function openFile(opened: Launched, file: string): Promise<Page> {
  const { id } = await bookFrom(opened, file)
  const [page] = await Promise.all([
    opened.app.waitForEvent('window', (p) => p.url().includes(id)),
    opened.library.evaluate((bookId) => window.folio.openBook(bookId), id)
  ])
  await ready(page)
  return page
}

async function ready(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const s = (window as any).__folioReader?.useReader.getState()
      return s?.status === 'ready' && !!s.relocation
    },
    null,
    { timeout: 60_000 }
  )
}

/** Closes a reader as its user does (the place read is saved), and waits until it is gone. */
async function close(page: Page): Promise<void> {
  const closed = page.waitForEvent('close')
  await page.evaluate(() => window.folio.closeWindow()).catch(() => undefined)
  await closed
}

async function addFiles(opened: Launched, paths: string[]): Promise<any> {
  const result = await opened.library.evaluate((p) => window.folio.importFiles(p), paths)
  await expect
    .poll(() => opened.library.evaluate(async () => (await window.folio.getLibrary()).books.every((b) => b.metadataReady)), { timeout: 30_000 })
    .toBe(true)
  return result
}

interface Shown {
  /** the picture, by its place in the comic, from 1; "6a" and "6b" are the halves of a wide one */
  page: string
  left: number
  right: number
  loaded: boolean
}

/** The pages of a comic in view, from left to right. */
async function pictures(page: Page): Promise<Shown[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')]
      .map((frame) => {
        const img = frame.contentDocument?.querySelector('img')
        const body = frame.contentDocument?.body
        if (!img || !body) return null
        const at = frame.getBoundingClientRect()
        const box = body.getBoundingClientRect()
        // a half is of a picture twice as wide as its page: the left half starts where the picture does
        const half = img.offsetWidth > body.offsetWidth ? (img.offsetLeft === 0 ? 'a' : 'b') : ''
        return {
          page: `${Number(img.src.split('/').pop()) + 1}${half}`,
          left: at.left + box.left,
          right: at.left + box.left + box.width,
          loaded: img.complete && img.naturalWidth > 0
        }
      })
      .filter((p) => p !== null)
      .sort((a, b) => a.left - b.left)
  )
}
const inView = async (page: Page): Promise<string> => (await pictures(page)).map((p) => p.page).join(' ')
/** Waits until the place read is at this page of the book (a moment after its page is in view), so it is what is saved. */
const placeAt = (page: Page, n: number): Promise<void> =>
  expect.poll(() => page.evaluate(() => (window as any).__folioReader.useReader.getState().relocation?.pageLeft)).toBe(n)
const turn = (page: Page, key: string, pages: string): Promise<void> =>
  page.keyboard.press(key).then(() => expect.poll(() => inView(page)).toBe(pages))

test.describe.serial('Pagewell comics', () => {
  let opened: Launched

  test.beforeAll(async () => {
    opened = await launchApp()
    await importFixtures(opened.library, ['manga.cbz', 'paper-moon.zip', 'fixed.epub'])
  })
  test.afterAll(async () => opened?.app.close())

  test('a CBZ and a ZIP of pictures are added with a title and a cover; a zip of anything else is refused', async () => {
    expect(await bookFrom(opened, 'manga.cbz')).toMatchObject({ title: '紙月亮 3', author: '林小頁', language: 'zh-TW', format: 'comic', hasCover: true })
    expect(await bookFrom(opened, 'paper-moon.zip')).toMatchObject({ title: 'paper-moon', author: '', format: 'comic', hasCover: true })

    const docs = join(dir, 'docs.zip')
    writeFileSync(docs, await new JSZip().file('readme.txt', 'no comic').generateAsync({ type: 'nodebuffer' }))
    const result = await addFiles(opened, [docs])
    expect(result).toMatchObject({ added: [], rejected: [docs], reasons: { [docs]: 'unsupported' } })

    // the library tells comics from books to read
    const { library } = opened
    await library.click('.nav-item:has-text("全部")')
    await expect(library.getByText('固定版面測試本').first()).toBeVisible()
await library.locator('.chip-group .chip', { hasText: '漫畫' }).click()
    await expect(library.getByText('固定版面測試本')).toHaveCount(0)
    await expect(library.getByText('紙月亮 3').first()).toBeVisible()
    await library.evaluate(() => window.folio.updateSettings({ libraryView: 'list' }))
    await expect(library.locator('.book-list .bl-kind')).toHaveText(['格式', '漫畫', '漫畫'])
    await library.evaluate(() => window.folio.updateSettings({ libraryView: 'grid' }))
  })

  test('a manga reads right to left, its pages in the order of their numbers, and opens where it was left', async () => {
    const reader = await openFile(opened, 'manga.cbz')
    await expect.poll(() => inView(reader)).toBe('1')
    const stage = (await reader.locator('.reader-viewport').boundingBox())!
    const fold = stage.x + stage.width / 2

    await turn(reader, 'ArrowLeft', '3 2')
    const [third, second] = await pictures(reader)
    expect(third.right).toBeCloseTo(fold, 0)
    expect(second.left).toBeCloseTo(fold, 0)
    await expect.poll(async () => (await pictures(reader)).every((p) => p.loaded)).toBe(true)
    await turn(reader, 'ArrowLeft', '5 4')

    // a drawing across two pages is shown across the fold, each half at the size of a page
    await turn(reader, 'ArrowLeft', '6a 6b')
    const [left, right] = await pictures(reader)
    expect(left.right).toBeCloseTo(fold, 0)
    expect(right.left).toBeCloseTo(fold, 0)
    expect(right.right - right.left).toBeCloseTo(second.right - second.left, 0)

    // page 10 comes after page 9
    await turn(reader, 'ArrowLeft', '8 7')
    await turn(reader, 'ArrowLeft', '10 9')
    // (the drawing across two pages counts as two)
    await placeAt(reader, 10)
    await close(reader)
    const again = await openFile(opened, 'manga.cbz')
    await expect.poll(() => inView(again)).toBe('10 9')
    await turn(again, 'ArrowRight', '8 7')
    await close(again)
  })

  test('the reader chooses which way a comic’s pages turn, and it stays with that comic', async () => {
    const reader = await openFile(opened, 'paper-moon.zip')
    // nothing says it is a manga: it reads left to right, its chapters by their folders
    await expect.poll(() => inView(reader)).toBe('1')
    await turn(reader, 'ArrowRight', '2 3')
    await placeAt(reader, 2)
    await reader.click('button[aria-label="目錄"]')
    await expect(reader.locator('.toc-row')).toHaveText([/Paper Moon/, /Chapter 2/, /Chapter 10/])
    await reader.keyboard.press('Escape')

    await reader.click('button[aria-label="閱讀設定"]')
    const toggle = reader.locator('.reading-pane .rp-toggle:has-text("從右往左翻") button')
    await toggle.click()
    // the same pages, the other way round, with the pane still open
    await expect.poll(() => inView(reader)).toBe('3 2')
    await ready(reader)
    await expect(toggle).toHaveAttribute('aria-checked', 'true')
    await reader.keyboard.press('Escape')
    await turn(reader, 'ArrowLeft', '5 4')
    await placeAt(reader, 4)
    await close(reader)

    const again = await openFile(opened, 'paper-moon.zip')
    await expect.poll(() => inView(again)).toBe('5 4')
    await turn(again, 'ArrowRight', '3 2')
    await close(again)
    // the manga beside it, and a book of fixed pages in EPUB, go on as they say themselves
    for (const file of ['manga.cbz', 'fixed.epub']) {
      const other = await openFile(opened, file)
      expect(await other.evaluate(() => (window as any).__folioReader.useReader.getState().rtlBook)).toBe(true)
      await close(other)
    }
  })

  test('one page at a time, a drawing across two pages is read half by half', async () => {
    const reader = await openFile(opened, 'manga.cbz')
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goToPage(5))
    await reader.click('button[aria-label="閱讀設定"]')
    const twoPages = reader.locator('.reading-pane .rp-toggle:has-text("兩頁並排") button')
    await twoPages.click()
    await expect.poll(async () => (await pictures(reader)).length).toBe(1)
    await reader.keyboard.press('Escape')
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goToPage(5))
    await expect.poll(() => inView(reader)).toBe('5')
    // its right half first, as the book reads
    await turn(reader, 'ArrowLeft', '6b')
    await turn(reader, 'ArrowLeft', '6a')
    await turn(reader, 'ArrowLeft', '7')
    await reader.click('button[aria-label="閱讀設定"]')
    await twoPages.click()
    await expect.poll(async () => (await pictures(reader)).length).toBe(2)
    await close(reader)
  })
})
