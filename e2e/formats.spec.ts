// Comics (CBZ, and a ZIP or a folder of pictures) and FB2 books: added, opened, read, and opened again.
import { expect, Page, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { PAPER_COLORS, PAPERS } from '../src/shared/reader-themes'
import { blackPng, FIXTURES, importFixtures, launchApp, Launched } from './launch'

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

/** The pages of a comic in view, from left to right (a page is hidden until it is in its place). */
async function pictures(page: Page): Promise<Shown[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')]
      .map((frame) => {
        const img = frame.contentDocument?.querySelector('img')
        const body = frame.contentDocument?.body
        if (!img || !body || getComputedStyle(frame).visibility !== 'visible') return null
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
    expect(result).toMatchObject({ added: [], rejected: [docs], reasons: { [docs]: 'zipNoBooks' } })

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
    // (pulled with the mouse, a page is no picture to be dropped in another window)
    const dragged = await reader.evaluate(() => {
      const frames = [...document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')]
      return frames.flatMap((f) => [...f.contentDocument!.images].map((img) => getComputedStyle(img).getPropertyValue('-webkit-user-drag')))
    })
    expect(new Set(dragged)).toEqual(new Set(['none']))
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

  test('its footer counts its pages, and what is left of a chapter only when it has chapters', async () => {
    const manga = await openFile(opened, 'manga.cbz')
    await expect(manga.getByTestId('page-number')).toHaveText(/^\d+ \/ 12$/)
    await expect(manga.locator('.footer-left')).toHaveCount(0)
    await close(manga)
    const reader = await openFile(opened, 'paper-moon.zip')
    await expect(reader.locator('.footer-left')).toHaveText(/^本章/)
    await close(reader)
  })

  test('the paper shows beside its pages, light or dark, and the text of a page stays black', async () => {
    const original = await opened.library.evaluate(async () => (await window.folio.getLibrary()).settings.reader)
    const set = (reader: object): Promise<unknown> => opened.library.evaluate((r) => window.folio.updateSettings({ reader: r } as never), reader)
    try {
      for (const file of ['manga.cbz', 'fixed.epub']) {
        const page = await openFile(opened, file)
        for (const background of ['light', 'dark'] as const) {
          for (const paper of PAPERS) {
            await set({ paper, background })
            const wanted = [1, 3, 5].map((i) => parseInt(PAPER_COLORS[paper][background].bg.slice(i, i + 2), 16))
            // a pixel beside the first page in view, in its frame, as it is painted
            await expect
              .poll(
                async () => {
                  const at = await page.evaluate(() => {
                    const frame = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')!
                    const body = frame.contentDocument!.body.getBoundingClientRect()
                    const box = frame.getBoundingClientRect()
                    // on the side with more room, halfway between the page and the end of its frame
                    const room = [body.left, box.width - body.right]
                    return { x: box.left + (room[0] > room[1] ? body.left / 2 : body.right + room[1] / 2), y: box.top + box.height / 2, room: Math.max(...room) }
                  })
                  if (at.room < 20) return `no room beside the page: ${at.room}`
                  const pixel = await pixelAt(page, at.x, at.y)
                  // (the rice paper's fibres are a few shades off it)
                  return pixel.every((c, i) => Math.abs(c - wanted[i]) <= 12) ? 'paper' : `${file}, ${paper}, ${background}: ${pixel} for ${wanted}`
                },
                { timeout: 5000 }
              )
              .toBe('paper')
          }
        }
        const text = await page.evaluate(() => getComputedStyle(document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')!.contentDocument!.body).color)
        expect(text).toBe('rgb(0, 0, 0)')
        await close(page)
      }
    } finally {
      await set({ paper: original.paper, background: original.background })
    }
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

  test('a comic’s pages are enlarged at the pointer, read through as they are turned, and stay as large in it', async () => {
    const fontSize = (): Promise<number> => opened.library.evaluate(async () => (await window.folio.getLibrary()).settings.reader.fontSize)
    const typeWas = await fontSize()
    const reader = await openFile(opened, 'paper-moon.zip')
    await reader.keyboard.press('Home')
    await expect.poll(() => inView(reader)).toContain('1')
    /** page 1, where it is drawn; how far the window is moved over it, and can be; what is said of it */
    const look = (): Promise<{ left: number; top: number; width: number; down: number; most: number; zoom: number; page: number }> =>
      reader.evaluate(() => {
        const frame = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')
        const view = document.querySelector('.epub-container')!
        const { pageZoom, relocation } = (window as any).__folioReader.useReader.getState()
        // (none while one page takes another's place)
        if (!frame?.contentDocument?.body) return { left: 0, top: 0, width: 0, down: 0, most: 0, zoom: pageZoom, page: 0 }
        const [at, page] = [frame.getBoundingClientRect(), frame.contentDocument.body.getBoundingClientRect()]
        return { left: at.left + page.left, top: at.top + page.top, width: page.width, down: view.scrollTop, most: view.scrollHeight - view.clientHeight, zoom: pageZoom, page: relocation.pageLeft }
      })
    const before = await look()
    expect(before).toMatchObject({ zoom: 100, most: 0, page: 1 })

    // what the pointer is at stays under it (a third down the page, in its middle)
    const point = { x: before.left + before.width / 2, y: before.top + before.width / 2 }
    await reader.mouse.move(point.x, point.y)
    await reader.keyboard.down('Control')
    for (let i = 0; i < 6; i++) {
      await reader.mouse.wheel(0, -120)
      await reader.waitForTimeout(80)
    }
    await reader.keyboard.up('Control')
    await expect.poll(async () => (await look()).zoom).toBe(231)
    const after = await look()
    expect(after.width / before.width).toBeCloseTo(2.31, 1)
    expect((point.y - after.top) / after.width).toBeCloseTo(0.5, 1)
    // (the type of the reader's other books was enlarged instead, unseen)
    expect(await fontSize()).toBe(typeWas)

    // the page is read to its end before the next is turned to, which begins at its top
    await reader.keyboard.press('PageDown')
    await expect.poll(async () => (await look()).down).toBeGreaterThan(after.down)
    expect((await look()).page).toBe(1)
    for (let turns = 0; (await look()).page === 1 && turns < 12; turns++) {
      await reader.keyboard.press('PageDown')
      await reader.waitForTimeout(400)
    }
    expect(await look()).toMatchObject({ page: 2, down: 0, zoom: 231 })
    // ...and back to the end of the one before
    await reader.keyboard.press('PageUp')
    await expect.poll(async () => (await look()).page).toBe(1)
    const back = await look()
    expect(back.down).toBeCloseTo(back.most, -1)
    await close(reader)

    const again = await openFile(opened, 'paper-moon.zip')
    await expect.poll(async () => (await again.evaluate(() => (window as any).__folioReader.useReader.getState())).pageZoom).toBe(231)
    await again.click('button[aria-label="閱讀設定"]')
    await expect(again.locator('.reading-pane .rp-value').first()).toHaveText('231%')
    await again.click('.rp-zoom button:has-text("符合")')
    await again.keyboard.press('Escape')
    await expect.poll(() => again.evaluate(() => document.querySelector('.epub-container')!.scrollHeight - document.querySelector('.epub-container')!.clientHeight)).toBe(0)
    await close(again)
  })

  test('both pages of an enlarged spread are read through before the next', async () => {
    const reader = await openFile(opened, 'manga.cbz')
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goToPage(2))
    await placeAt(reader, 2)
    // (a little wider than the window, the two of them: the second was passed over, cut as it was)
    await reader.evaluate(() => {
      const [engine, view] = [(window as any).__folioReader.getEngine(), document.querySelector('.epub-container')!]
      while (view.scrollWidth < view.clientWidth * 1.05) engine.zoom(1)
    })
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goToPage(4))
    await placeAt(reader, 4)
    /** which tenths of each page's width are in the window */
    const tenths = (): Promise<[string, number[]][]> =>
      reader.evaluate(() => {
        const view = document.querySelector('.epub-container')!
        const { left } = view.getBoundingClientRect()
        return [...document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')].map((frame): [string, number[]] => {
          const box = frame.contentDocument!.body.getBoundingClientRect()
          const from = frame.getBoundingClientRect().left + box.left - left
          // (a page's margin can be cut)
          const [cut, width] = [view.clientWidth * 0.03, view.clientWidth]
          const inWindow = (at: number): boolean => at >= -cut && at <= width + cut
          return [frame.contentDocument!.title, Array.from({ length: 10 }, (_, i) => i).filter((i) => inWindow(from + (i * box.width) / 10) && inWindow(from + ((i + 1) * box.width) / 10))]
        })
      })
    const page = (): Promise<number> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.pageLeft)
    const seen = new Map<string, Set<number>>()
    for (let turns = 0; (await page()) === 4 && turns < 12; turns++) {
      for (const [title, parts] of await tenths()) for (const part of parts) seen.set(title, (seen.get(title) ?? new Set()).add(part))
      await reader.keyboard.press('PageDown')
      await reader.waitForTimeout(400)
    }
    expect([...seen.values()].map((parts) => parts.size)).toEqual([10, 10])
    await reader.evaluate(() => (window as any).__folioReader.getEngine().zoomToFit())
    await close(reader)
  })

  test('a bookmark in a comic is named by its page, under its chapter when it has one, with how far in it is', async () => {
    const manga = await openFile(opened, 'manga.cbz')
    await manga.evaluate(() => (window as any).__folioReader.getEngine().goToPage(8))
    await placeAt(manga, 8)
    await manga.keyboard.press('Control+d')
    await manga.keyboard.press('Control+Shift+D')
    await expect(manga.locator('.bm-chapter')).toHaveText('第 8 頁')
    await expect(manga.locator('.bm-excerpt')).toHaveCount(0)
    // (seven of its twelve pages are before it)
    await expect(manga.locator('.bm-page')).toHaveText('58%')
    // from elsewhere it leads back there
    await manga.evaluate(() => (window as any).__folioReader.getEngine().goToPage(1))
    await placeAt(manga, 1)
    await manga.locator('.bm-main').click()
    await placeAt(manga, 8)
    await close(manga)

    const chapters = await openFile(opened, 'paper-moon.zip')
    await chapters.evaluate(() => (window as any).__folioReader.getEngine().goToPage(4))
    await placeAt(chapters, 4)
    await chapters.keyboard.press('Control+d')
    await chapters.keyboard.press('Control+Shift+D')
    await expect(chapters.locator('.bm-chapter')).toHaveText('Chapter 10')
    await expect(chapters.locator('.bm-excerpt')).toHaveText('第 4 頁')
    await close(chapters)
  })

  test('a comic has page numbers to search for, and no markup', async () => {
    const reader = await openFile(opened, 'paper-moon.zip')
    await reader.keyboard.press('Control+f')
    const field = reader.locator('.search-panel input')
    await expect(field).toHaveAttribute('placeholder', '輸入頁碼')
    for (const words of ['position', '100']) {
      await field.fill(words)
      await field.press('Enter')
      await expect(reader.locator('.search-status')).toContainText('輸入 1 到 5 的頁碼')
      // (longer than a search waits before it starts)
      await reader.waitForTimeout(600)
      await expect(reader.locator('.search-panel .result-row')).toHaveCount(0)
    }
    await field.fill('4')
    await expect(reader.locator('.search-panel .result-row')).toHaveText(['前往第 4 頁'])
    await expect(reader.locator('.search-status')).toHaveCount(0)
    await field.press('Enter')
    await expect.poll(() => inView(reader)).toContain('4')
    await close(reader)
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

test('a folder of pictures dropped on the library is a comic: one book or several, as the reader says', async () => {
  const folder = join(dir, 'Paper Moon')
  for (const entry of Object.values((await JSZip.loadAsync(readFileSync(join(FIXTURES, 'paper-moon.zip')))).files)) {
    if (entry.dir) mkdirSync(join(dir, entry.name), { recursive: true })
    else writeFileSync(join(dir, entry.name), await entry.async('nodebuffer'))
  }
  const opened = await launchApp()
  const { library } = opened
  try {
    const devtools = await library.context().newCDPSession(library)
    const drop = async (path: string): Promise<void> => {
      for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
        await devtools.send('Input.dispatchDragEvent', { type, x: 600, y: 400, data: { items: [], files: [path], dragOperationsMask: 1 } })
      }
    }
    const titles = (): Promise<string[]> => library.evaluate(async () => (await window.folio.getLibrary()).books.map((b) => b.title).sort())
    const dialog = library.locator('.dialog')

    // (the library takes what is dropped once it is there)
    await expect(library.locator('.welcome')).toBeVisible()
    // pages in one folder are one book: nothing to ask
    await drop(join(folder, 'Chapter 2'))
    await expect.poll(titles).toEqual(['Chapter 2'])
    await expect(dialog).toHaveCount(0)

    // with folders in it: not added until the reader has said how
    await drop(folder)
    await expect(dialog.locator('p')).toContainText('「Paper Moon」有 5 張圖片')
    await expect(dialog.getByRole('radio', { name: '合成一本' })).toBeChecked()
    await library.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    expect(await titles()).toEqual(['Chapter 2'])
    await drop(folder)
    await expect(dialog.getByRole('radio', { name: '合成一本' })).toBeFocused()
    await library.keyboard.press('Enter')
    await expect.poll(titles).toEqual(['Chapter 2', 'Paper Moon'])

    // its folders are its chapters
    await expect.poll(() => bookFrom(opened, 'Paper Moon')).toMatchObject({ format: 'comic', hasCover: true, metadataReady: true })
    const reader = await openFile(opened, 'Paper Moon')
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goToPage(4))
    await placeAt(reader, 4)
    expect((await pictures(reader)).every((page) => page.loaded)).toBe(true)
    await expect(reader.getByText('Chapter 10').first()).toBeVisible()
    await reader.close()

    // or each a book: the one that is there already is known. (A folder dropped meanwhile is asked about next.)
    await drop(folder)
    await expect(dialog.locator('p')).toContainText('「Paper Moon」有 5 張圖片')
    const second = join(dir, 'Second')
    for (const name of ['第1卷', '第2卷']) {
      mkdirSync(join(second, name), { recursive: true })
      writeFileSync(join(second, name, '1.png'), readFileSync(join(folder, 'cover.png')))
    }
    await drop(second)
    await library.waitForTimeout(500)
    await dialog.getByText('分成 2 本').click()
    await dialog.getByRole('button', { name: '加入' }).click()
    await expect(library.locator('.toast')).toHaveText('已加入 1 本書；1 本已在書櫃')
    expect(await titles()).toEqual(['Chapter 2', 'Paper Moon', 'Paper Moon Chapter 10'])
    await expect(dialog.locator('p')).toContainText('「Second」有 2 張圖片')
    await expect(dialog.getByRole('radio', { name: '分成 2 本' })).toBeChecked()
    await library.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)

    // while a book's details are edited, the question waits: the keys are for those
    await library.click('nav >> text="全部"')
    await library.locator('.book-tile', { hasText: 'Chapter 10' }).click({ button: 'right' })
    await library.click('.menu .menu-item:has-text("編輯資訊…")')
    const title = library.locator('.book-info-dialog input[aria-label="書名"]')
    await title.fill('第十章')
    await drop(second)
    await library.waitForTimeout(500)
    await expect(dialog).toHaveCount(1)
    await expect(title).toBeFocused()
    await library.keyboard.press('Enter')
    await expect(dialog.locator('p')).toContainText('「Second」有 2 張圖片')
    await library.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    expect(await titles()).toEqual(['Chapter 2', 'Paper Moon', '第十章'])
  } finally {
    await opened.app.close()
  }
})

test('a comic removed from the library while it is read: its window goes first, and its file with it', async () => {
  const opened = await launchApp()
  try {
    await importFixtures(opened.library, ['manga.cbz'])
    const { id, fileName } = await bookFrom(opened, 'manga.cbz')
    const page = await openFile(opened, 'manga.cbz')
    const books = join(opened.userData, 'library', 'books')
    // whether the file is still there as the window closes
    await opened.app.evaluate(({ BrowserWindow }, [bookId, file]) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes(bookId))!
      const { existsSync } = process.getBuiltinModule('fs')
      win.once('closed', () => ((globalThis as any).pagewellFileAtClose = existsSync(file)))
    }, [id, join(books, fileName)])
    // (on the way to the next pages as it is removed)
    await page.keyboard.press('ArrowLeft')
    const left = await opened.library.evaluate(async (bookId) => {
      await window.folio.removeBooks([bookId])
      return (await window.folio.getLibrary()).books.length
    }, id)
    expect(left).toBe(0)
    expect(page.isClosed()).toBe(true)
    expect(await opened.app.evaluate(() => (globalThis as any).pagewellFileAtClose)).toBe(true)
    expect(readdirSync(books)).not.toContain(fileName)
    expect(readdirSync(join(opened.userData, 'library', 'data'))).not.toContain(`${id}.json`)
  } finally {
    await opened.app.close()
  }
})

/** A page of a book made for a test: its file's name, what is in its <body>, and its own <head> and attributes of <body>. */
type MadePage = [name: string, body: string, head?: string, attributes?: string]

/** Writes an EPUB of these pages (fixed ones are shown one at a time), and gives its path. */
async function epub(
  name: string,
  pages: MadePage[],
  { head = '', files = {}, fixed = false, vertical = false }: { head?: string; files?: Record<string, Buffer | string>; fixed?: boolean; vertical?: boolean } = {}
): Promise<string> {
  const lines = vertical ? '<style>html { writing-mode: vertical-rl; -epub-writing-mode: vertical-rl }</style>' : ''
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip')
  zip.file('META-INF/container.xml', '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/b.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  for (const [id, body, own = '', attributes = ''] of pages) {
    zip.file(`OEBPS/${id}.xhtml`, `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${id}</title>${lines}${head}${own}</head><body ${attributes}>${body}</body></html>`)
  }
  const types: Record<string, string> = { png: 'image/png', css: 'text/css' }
  for (const [path, data] of Object.entries(files)) zip.file(`OEBPS/${path}`, data)
  const items = [
    ...Object.keys(files).map((path, i) => `<item id="f${i}" href="${path}" media-type="${types[path.split('.').pop()!]}"/>`),
    ...pages.map(([id]) => `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`)
  ]
  zip.file(
    'OEBPS/b.opf',
    `<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${name}</dc:identifier><dc:title>${name}</dc:title><dc:language>${vertical ? 'ja' : 'en'}</dc:language>${fixed ? '<meta property="rendition:layout">pre-paginated</meta><meta property="rendition:spread">none</meta>' : ''}</metadata><manifest>${items.join('')}</manifest><spine${vertical ? ' page-progression-direction="rtl"' : ''}>${pages.map(([id]) => `<itemref idref="${id}"/>`).join('')}</spine></package>`
  )
  const path = join(dir, name)
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
  return path
}

/** The colour painted at a point of a window. */
async function pixelAt(page: Page, x: number, y: number): Promise<number[]> {
  const png = (await page.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString('base64')
  return page.evaluate(async (data) => {
    const img = new Image()
    img.src = `data:image/png;base64,${data}`
    await img.decode()
    const ctx = document.createElement('canvas').getContext('2d')!
    ctx.drawImage(img, 0, 0)
    return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3)
  }, png)
}

// a page whose own styles clear its ground (a reset does) was black text on the dark paper
test('a fixed page stands on white whatever ground its book gives it, and the dark paper beside it', async () => {
  const WHITE = [255, 255, 255]
  const CREAM = [255, 233, 168]
  const BLUE = [136, 170, 204]
  // each page's styles, or its <body>'s; what is painted in its corner, where a picture is, and in its middle
  const grounds: [string, string, number[], number[]][] = [
    ['given none', '', WHITE, WHITE],
    ['a reset', 'html, body, p { margin: 0; padding: 0; background: transparent }', WHITE, WHITE],
    ['none', 'body { margin: 0; background: none !important }', WHITE, WHITE],
    ['a picture that does not cover it', 'body { margin: 0; background: url(dot.png) no-repeat }', BLUE, WHITE],
    ['white on html', 'html { background: #fff } body { margin: 0; background: transparent }', WHITE, WHITE],
    ['white on both', 'html, body { background: #fff }', WHITE, WHITE],
    ['a colour on html', 'html { background: #ffe9a8 }', CREAM, CREAM],
    ['a colour on body', 'body { background: #ffe9a8 }', CREAM, CREAM],
    ['a colour in its markup', 'style="background: #ffe9a8"', CREAM, CREAM],
    ['a clear one in its markup', 'style="background: transparent"', WHITE, WHITE]
  ]
  const opened = await launchApp()
  try {
    const text = '<p style="position: absolute; left: 60px; top: 60px">Page</p>'
    const pages = grounds.map(([, css], i): MadePage => (css.startsWith('style=') ? [`p${i + 1}`, text, '', css] : [`p${i + 1}`, text, `<style>${css}</style>`]))
    const dot = blackPng(60, 60, undefined, [136, 170, 204])
    await addFiles(opened, [await epub('grounds.epub', pages, { head: '<meta name="viewport" content="width=600, height=800"/>', files: { 'dot.png': dot }, fixed: true })])
    await opened.library.evaluate(() => window.folio.updateSettings({ reader: { background: 'dark', paper: 'white' } } as never))
    const reader = await openFile(opened, 'grounds.epub')
    for (const [i, [name, , corner, middle]] of grounds.entries()) {
      await reader.evaluate((n) => (window as any).__folioReader.getEngine().goToPage(n), i + 1)
      await placeAt(reader, i + 1)
      const box = await reader.evaluate(() => {
        const frame = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')!
        const at = frame.getBoundingClientRect()
        const body = frame.contentDocument!.body.getBoundingClientRect()
        return { left: at.left + body.left, right: at.left + body.right, top: at.top + body.top, bottom: at.top + body.bottom }
      })
      const painted = async (x: number, y: number): Promise<number[]> => pixelAt(reader, Math.round(x), Math.round(y))
      await expect.poll(() => painted(box.left + 12, box.top + 12), { message: `${name}, its corner` }).toEqual(corner)
      expect(await painted((box.left + box.right) / 2, (box.top + box.bottom) * 0.7), `${name}, its middle`).toEqual(middle)
      for (const beside of [box.left - 4, box.right + 4]) expect(await painted(beside, (box.top + box.bottom) / 2), `${name}, beside it`).toEqual([29, 29, 29])
    }
    // the text is as the book has it: black
    expect(await reader.evaluate(() => getComputedStyle(document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')!.contentDocument!.querySelector('p')!).color)).toBe('rgb(0, 0, 0)')
    await close(reader)
  } finally {
    await opened.app.close()
  }
})

test('an enlarged page is shown where a link, a search and reading aloud lead, its marks on their words', async () => {
  const opened = await launchApp()
  try {
    const at = (top: number, id: string, words: string): string => `<p id="${id}" style="position: absolute; left: 300px; top: ${top}px; margin: 0">${words}</p>`
    const pages = [1, 2, 3].map((n): MadePage => [`p${n}`, `<p><a href="p2.xhtml#foot2">to the foot</a></p>${at(300, `middle${n}`, `Marked words ${n}`)}${at(740, `foot${n}`, `needle${n} at the foot`)}`])
    await addFiles(opened, [await epub('enlarged.epub', pages, { head: '<meta name="viewport" content="width=600, height=800"/>', fixed: true })])
    const reader = await openFile(opened, 'enlarged.epub')
    const enlarge = (steps: number): Promise<void> =>
      reader.evaluate((steps) => {
        const engine = (window as any).__folioReader.getEngine()
        for (let i = 0; i < Math.abs(steps); i++) engine.zoom(Math.sign(steps))
      }, steps)
    /** where words are drawn, and the window they are to be in */
    const box = (id: string): Promise<{ left: number; top: number; width: number; inWindow: boolean } | null> =>
      reader.evaluate((id) => {
        const frame = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')
        const words = frame?.contentDocument?.getElementById(id)
        if (!frame || !words) return null
        const [from, window, range] = [frame.getBoundingClientRect(), document.querySelector('.epub-container')!.getBoundingClientRect(), frame.contentDocument!.createRange()]
        range.selectNodeContents(words)
        const { left, top, right, bottom, width } = range.getBoundingClientRect()
        return { left: from.left + left, top: from.top + top, width, inWindow: from.left + left >= window.left && from.left + right <= window.right && from.top + top >= window.top && from.top + bottom <= window.bottom }
      }, id)

    await enlarge(6)
    expect((await box('foot1'))!.inWindow).toBe(false)
    await reader.frameLocator('.reader-viewport iframe').getByText('to the foot').click()
    await expect.poll(async () => (await box('foot2'))?.inWindow).toBe(true)

    await reader.keyboard.press('Control+f')
    await reader.fill('.search-panel input', 'needle3')
    await reader.locator('.result-row').first().click()
    await expect.poll(async () => (await box('foot3'))?.inWindow).toBe(true)
    await reader.keyboard.press('Escape')

    // read aloud, a page is moved to the words, and not loaded again
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goToPage(1))
    await placeAt(reader, 1)
    await expect.poll(async () => (await box('foot1'))?.inWindow).toBe(false)
    const same = await reader.evaluate(async () => {
      const frame = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')!
      const range = frame.contentDocument!.createRange()
      range.selectNodeContents(frame.contentDocument!.getElementById('foot1')!)
      const engine = (window as any).__folioReader.getEngine()
      await engine.showReadingPlace(range, engine.rendition.getContents()[0].cfiFromRange(range))
      return frame.isConnected
    })
    expect(same).toBe(true)
    expect((await box('foot1'))!.inWindow).toBe(true)

    await reader.evaluate(() => {
      const engine = (window as any).__folioReader.getEngine()
      const contents = engine.rendition.getContents()[0]
      const range = contents.document.createRange()
      range.selectNodeContents(contents.document.getElementById('middle1').firstChild)
      engine.setAnnotations([{ id: 'h', color: 'yellow', cfi: contents.cfiFromRange(range), text: '', createdAt: 1, progress: 0 }])
    })
    for (const steps of [0, -2, 1, -5]) {
      await enlarge(steps)
      const words = (await box('middle1'))!
      const mark = (await reader.locator('.reader-viewport g[data-id="h"] rect').boundingBox())!
      expect(Math.abs(mark.x - words.left), `${steps} steps: across`).toBeLessThan(2)
      expect(Math.abs(mark.y - words.top), `${steps} steps: down`).toBeLessThan(2)
      expect(Math.abs(mark.width - words.width), `${steps} steps: its width`).toBeLessThan(2)
    }
    await close(reader)
  } finally {
    await opened.app.close()
  }
})

// such a page was laid out without its white (and was black text on the dark paper)
test('a fixed page that does not say its size stands on white too', async () => {
  const opened = await launchApp()
  try {
    const text = '<p style="margin: 60px">Page</p>'
    const pages: MadePage[] = [
      ['unsized', text],
      ['device', text, '<meta name="viewport" content="width=device-width, initial-scale=1"/>']
    ]
    await addFiles(opened, [await epub('unsized.epub', pages, { fixed: true })])
    await opened.library.evaluate(() => window.folio.updateSettings({ reader: { background: 'dark', paper: 'white' } } as never))
    const reader = await openFile(opened, 'unsized.epub')
    for (const [i, [name]] of pages.entries()) {
      await reader.evaluate((n) => (window as any).__folioReader.getEngine().goToPage(n), i + 1)
      await placeAt(reader, i + 1)
      const frame = await reader.evaluate(() => document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')!.getBoundingClientRect().toJSON())
      const painted = async (x: number, y: number): Promise<number[]> => pixelAt(reader, Math.round(frame.left + x), Math.round(frame.top + y))
      await expect.poll(() => painted(20, 20), { message: `${name}, its corner` }).toEqual([255, 255, 255])
      expect(await painted(frame.width / 2, frame.height * 0.7), `${name}, its middle`).toEqual([255, 255, 255])
    }
    await close(reader)
  } finally {
    await opened.app.close()
  }
})

// a search looked through the whole of a chapter's file: its title, its styles, its scripts
test('a search finds the text a book shows, and none of what it does not', async () => {
  const opened = await launchApp()
  try {
    const head =
      '<meta name="viewport" content="width=600, height=800"/><link rel="stylesheet" type="text/css" href="styles/book.css"/><style>.quibble-style { color: #222 } .inked { visibility: hidden }</style><script>var quibble = 1</script>'
    const css = '.quibble { color: #111 } .gone { display: none } p.gone.back { display: block } @media print { .shown { display: none } } @media amzn-kf8 { p { display: none } }'
    const body = (n: number): string =>
      `<h1 id="quibble-${n}">Chapter ${n}</h1><p class="shown">A first quibble, in a line of its own ${n}.</p><p class="gone">quibble gone</p><p class="gone back">quibble back</p>` +
      '<p class="inked">quibble unseen</p><div style="display: none"><p>quibble <b>inline</b></p></div><p hidden="hidden">quibble hidden</p><script>/* quibble */</script><style>.quibble-too { color: red }</style>' +
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><title>quibble drawing</title><rect width="5" height="5"/></svg><p>The <em>last</em> Quibble.</p>'
    const pages: [string, string][] = [1, 2].map((n) => [`quibble${n}`, body(n)])
    const files = { 'styles/book.css': css }
    await addFiles(opened, [await epub('flowing.epub', pages, { head, files }), await epub('fixed-text.epub', pages, { head, files, fixed: true })])
    for (const file of ['flowing.epub', 'fixed-text.epub']) {
      const reader = await openFile(opened, file)
      await reader.keyboard.press('Control+f')
      await reader.fill('.search-panel input', 'quibble')
      await expect(reader.locator('.search-status')).toHaveText('6 個結果')
      const found = ['A first quibble, in a line of its own 1.', 'quibble back', 'The last Quibble.', 'A first quibble, in a line of its own 2.', 'quibble back', 'The last Quibble.']
      await expect(reader.locator('.result-excerpt')).toHaveText(found)
      // ...and what is chosen is on the page shown
      await reader.locator('.result-row').last().click()
      await expect.poll(() => reader.evaluate(() => document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')?.contentDocument?.title)).toBe('quibble2')
      await close(reader)
    }
  } finally {
    await opened.app.close()
  }
})

test('a search leaves out no text that a book shows, however its styles say so', async () => {
  // each chapter holds its own word; whether its page shows it, as the browser has it
  const chapters: [word: string, head: string, body: string, shown: boolean][] = [
    ['plainly', '', '<p>plainly</p>', true],
    ['printlink', '<link rel="stylesheet" media="print" type="text/css" href="hide.css"/>', '<p class="screen">printlink</p>', true],
    ['kindlelink', '<link rel="stylesheet" media="amzn-mobi" type="text/css" href="hide.css"/>', '<p class="screen">kindlelink</p>', true],
    ['screenlink', '<link rel="stylesheet" media="screen" type="text/css" href="hide.css"/>', '<p class="screen">screenlink</p>', false],
    ['alternate', '<link rel="alternate stylesheet" title="Night" type="text/css" href="hide.css"/>', '<p class="screen">alternate</p>', true],
    ['printstyle', '<style media="print">.screen { display: none }</style>', '<p class="screen">printstyle</p>', true],
    ['revealed', '<style>.v { visibility: hidden } .v b { visibility: visible }</style>', '<p class="v">Under <b>revealed</b></p>', true],
    ['attribute', '<style>[hidden].on { display: block }</style>', '<p class="on" hidden="hidden">attribute</p>', true],
    ['notweight', '<style>.a:not(.b) { display: none } .c.d { display: block }</style>', '<p class="a c d">notweight</p>', true],
    ['whereweight', '<style>:where(.a.b.c) { display: none } p.a { display: block }</style>', '<p class="a b c">whereweight</p>', true],
    ['isweight', '<style>:is(.a, #none) { display: none } p.a.b { display: block }</style>', '<p class="a b">isweight</p>', false],
    ['supported', '<style>.x { display: none } @supports (display: block) { .x { display: block } }</style>', '<p class="x">supported</p>', true],
    ['contents', '<style>.x { display: contents }</style>', '<p><span class="x">contents</span></p>', true],
    ['rubytext', '', '<p><ruby>漢字<rp>(</rp><rt>rubytext</rt><rp>)</rp></ruby></p>', true],
    ['drawing', '', '<p>Words.</p><svg xmlns="http://www.w3.org/2000/svg" width="300" height="60"><title>svgname</title><text x="10" y="40">drawing</text></svg><p>More than forty letters of text stand here, so it is no picture page.</p>', true],
    ['svgname', '', '<p>Nothing.</p>', false],
    ['missing', '<link rel="stylesheet" type="text/css" href="not-in-the-book.css"/>', '<p>missing</p>', true]
  ]
  const opened = await launchApp()
  try {
    await addFiles(opened, [
      await epub('cascade.epub', chapters.map(([word, head, body], i): MadePage => [`c${i + 1}`, body, head]), { files: { 'hide.css': '.screen { display: none }' } })
    ])
    const reader = await openFile(opened, 'cascade.epub')
    const refused: string[] = []
    reader.on('console', (m) => /Refused|could not/.test(m.text()) && refused.push(m.text()))
    for (const [word, , , shown] of chapters) {
      const found = await reader.evaluate(async (query) => {
        let results: any[] = []
        const unread = await (window as any).__folioReader.getEngine().search(query, (r: any[]) => (results = r), new AbortController().signal)
        return [results.length, unread ?? 0]
      }, word)
      expect(found, word).toEqual([shown ? 1 : 0, 0])
    }
    expect(refused).toEqual([])
    // the frame it asks in is gone
    expect(await reader.evaluate(() => document.querySelectorAll('body > iframe').length)).toBe(0)
    await close(reader)
  } finally {
    await opened.app.close()
  }
})

// a word typed and Enter pressed at once: the first search, given up, took the chapter away
// that the second was reading, and "Thames" was not to be found
test('a search finds the same whatever is read at the same time', async () => {
  const opened = await launchApp()
  try {
    const text = (n: number): string => `<h1>Chapter ${n}</h1>${`<p>The Thames, and ${'other words '.repeat(60)}.</p>`.repeat(20)}`
    const css = Array.from({ length: 200 }, (_, i) => `.r${i} p { color: #${(i % 10).toString().repeat(3)} }`).join('\n')
    const chapters = Array.from({ length: 6 }, (_, i): MadePage => [`c${i + 1}`, text(i + 1), '<link rel="stylesheet" type="text/css" href="long.css"/>'])
    await addFiles(opened, [await epub('rivers.epub', chapters, { files: { 'long.css': css } })])
    const reader = await openFile(opened, 'rivers.epub')
    const counts = await reader.evaluate(async () => {
      const engine = (window as any).__folioReader.getEngine()
      const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
      const search = (signal: AbortSignal): Promise<number> => {
        let n = 0
        return engine.search('Thames', (r: unknown[]) => (n = r.length), signal).then(() => n)
      }
      const found: number[] = []
      for (const gap of [0, 1, 2, 3, 4, 6, 8, 12, 20]) {
        const given = new AbortController()
        const first = search(given.signal)
        await wait(gap)
        given.abort()
        found.push(await search(new AbortController().signal))
        await first
        // ...or while the book is measured
        const measured = engine.book.locations.generate(1600)
        await wait(gap)
        found.push(await search(new AbortController().signal))
        await measured
      }
      return [...new Set(found)]
    })
    expect(counts).toEqual([120])

    // as a reader does it, with Enter just after the search has begun by itself
    await reader.keyboard.press('Control+f')
    const status = reader.locator('.search-status')
    for (const gap of [345, 350, 355, 360, 370]) {
      await reader.fill('.search-panel input', '')
      await reader.fill('.search-panel input', 'Thames')
      await reader.evaluate((ms) => new Promise<void>((done) => setTimeout(() => {
        document.querySelector('.search-panel input')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
        done()
      }, ms)), gap)
      await expect(status, `Enter after ${gap} ms`).toHaveText('120 個結果')
    }

    // a chapter that can't be read is said so, and not taken for one without the word
    await reader.evaluate(() => {
      const { book } = (window as any).__folioReader.getEngine()
      const load = book.load.bind(book)
      book.load = (path: string) => (path.includes('c2') ? Promise.reject(new Error('damaged')) : load(path))
    })
    await reader.fill('.search-panel input', 'the Thames')
    await expect(reader.locator('.search-unread')).toHaveText('這本書有 1 個部分讀不到，沒有搜尋')
    await expect(status.last()).toHaveText('100 個結果')
    await close(reader)
  } finally {
    await opened.app.close()
  }
})

// War and Peace from tolstoy.ru has such a page, and EPUBs do: a tall picture took the whole
// page, and the line under it was cut in half at the foot
test('a picture on a page of its own leaves room for the short caption under it', async () => {
  const opened = await launchApp()
  try {
    const picture = blackPng(600, 900, 0x99)
    const tale = (body: string): string =>
      `<?xml version="1.0"?><FictionBook xmlns:l="http://www.w3.org/1999/xlink"><description><title-info><book-title>Plates</book-title></title-info></description><body>${body}</body><binary id="p.png" content-type="image/png">${picture.toString('base64')}</binary></FictionBook>`
    const long = `<p>${'Words and more words. '.repeat(400)}</p>`
    writeFileSync(join(dir, 'captioned.fb2'), tale(`<section><image l:href="#p.png"/><p><emphasis>Life size</emphasis></p></section><section>${long}</section>`))
    const pages: [string, string][] = [
      ['cover', '<h1 style="display:none">Cover</h1><img src="p.png" alt=""/>'],
      ['plate', '<div><img src="p.png" alt=""/></div><p>第一圖　書房一角</p>'],
      ['text', long]
    ]
    await addFiles(opened, [join(dir, 'captioned.fb2'), await epub('captioned.epub', pages, { files: { 'p.png': picture } })])

    /** Where the picture and its caption are on the page shown, and how tall the page is. */
    const placed = (page: Page): Promise<{ top: number; bottom: number; caption: number[] | null; page: number } | null> =>
      page.evaluate(() => {
        const doc = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')?.contentDocument
        const img = doc?.querySelector('img')
        if (!doc || !img?.naturalWidth) return null
        const box = img.getBoundingClientRect()
        const words = doc.querySelector('p')?.getBoundingClientRect()
        return { top: Math.round(box.top), bottom: Math.round(box.bottom), caption: words ? [Math.round(words.top), Math.round(words.bottom)] : null, page: doc.defaultView!.innerHeight }
      })
    const whole = async (page: Page): Promise<void> => {
      await expect.poll(async () => (await placed(page))?.caption?.length).toBe(2)
      const { top, bottom, caption, page: height } = (await placed(page))!
      expect(top).toBeGreaterThanOrEqual(0)
      expect(caption![0]).toBeGreaterThanOrEqual(bottom)
      expect(caption![1]).toBeLessThanOrEqual(height)
      // still a plate: most of the page is the picture
      expect(bottom - top).toBeGreaterThan(height * 0.7)
    }
    const fb2 = await openFile(opened, 'captioned.fb2')
    await whole(fb2)
    await close(fb2)

    const reader = await openFile(opened, 'captioned.epub')
    // a cover with a heading that isn't shown has the page to itself
    await expect.poll(async () => (await placed(reader))?.caption).toBeNull()
    const cover = (await placed(reader))!
    expect(cover.bottom - cover.top).toBeGreaterThanOrEqual(cover.page - 42)
    await reader.keyboard.press('ArrowRight')
    await whole(reader)
    await close(reader)
  } finally {
    await opened.app.close()
  }
})

/** Covers with a heading for screen readers, hidden each in its way; then pages whose text is seen. */
const HIDDEN_HEADINGS: MadePage[] = [
  ['bare', '<img src="p.png" alt=""/>'],
  ['undisplayed', '<h1>Cover</h1><img src="p.png" alt=""/>', '<style>h1 { display: none }</style>'],
  ['moved', '<section><h1>The Great Book</h1><p>By An Author</p><img src="p.png" alt=""/></section>', '<style>h1, p { position: absolute; left: -999em }</style>'],
  ['indented', '<h1>Cover</h1><img src="p.png" alt=""/>', '<style>h1 { text-indent: -9999px; white-space: nowrap; overflow: hidden; height: 1px; margin: 0 }</style>'],
  ['clipped', '<h1 class="sr">Cover</h1><img src="p.png" alt=""/>', '<style>.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap }</style>'],
  ['inset', '<h1>Cover</h1><img src="p.png" alt=""/>', '<style>h1 { position: absolute; clip-path: inset(50%) }</style>'],
  ['clear', '<h1>Cover</h1><img src="p.png" alt=""/>', '<style>h1 { position: absolute; opacity: 0 }</style>'],
  ['sizeless', '<h1>Cover</h1><img src="p.png" alt=""/>', '<style>h1 { font-size: 0; margin: 0 }</style>'],
  ['unseen', '<h1>Cover</h1><img src="p.png" alt=""/>', '<style>h1 { position: absolute; visibility: hidden }</style>']
]
const CAPTIONS: MadePage[] = [
  ['under', '<div><img src="p.png" alt=""/></div><p>A caption under it</p>'],
  ['pale', '<div><img src="p.png" alt=""/></div><p style="opacity: 0.6">A pale caption</p>'],
  ['over', '<p>A heading over it</p><div><img src="p.png" alt=""/></div>']
]

/** The picture of the page shown, and its text when it has some to see, in the window's pixels, and the page's room. */
async function pictureAndText(reader: Page, page: string): Promise<{ picture: DOMRect; text: DOMRect | null; room: DOMRect }> {
  await reader.evaluate((href) => (window as any).__folioReader.getEngine().goTo(href), `${page}.xhtml`)
  const look = (): Promise<any> =>
    reader.evaluate((title) => {
      const frame = [...document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')].find((f) => f.contentDocument?.title === title && getComputedStyle(f).visibility === 'visible')
      const img = frame?.contentDocument?.querySelector('img')
      if (!frame || !img?.naturalWidth) return null
      const at = frame.getBoundingClientRect()
      const placed = (box: DOMRect): object => ({ left: box.left + at.left, right: box.right + at.left, top: box.top + at.top, bottom: box.bottom + at.top, width: box.width, height: box.height })
      const p = img.ownerDocument.querySelector('p')
      return { picture: placed(img.getBoundingClientRect()), text: p && placed(p.getBoundingClientRect()), room: document.querySelector('.reader-viewport')!.getBoundingClientRect().toJSON() }
    }, page)
  await expect.poll(look, { message: page }).not.toBeNull()
  // (laid out once more when its picture is in)
  await reader.waitForTimeout(300)
  return look()
}

test('a cover fills its page whatever its heading for screen readers is hidden by; a caption that is seen has room', async () => {
  const opened = await launchApp()
  try {
    const files = { 'p.png': blackPng(900, 1200, 0x99) }
    const long: MadePage = ['text', `<p>${'Words and more words. '.repeat(400)}</p>`]
    await addFiles(opened, [await epub('covers.epub', [...HIDDEN_HEADINGS, ...CAPTIONS, long], { files })])
    const reader = await openFile(opened, 'covers.epub')
    for (const [name] of HIDDEN_HEADINGS) {
      const { picture, room } = await pictureAndText(reader, name)
      expect(picture.height, name).toBeGreaterThanOrEqual(room.height - 42)
      expect(picture.bottom, name).toBeLessThanOrEqual(room.bottom)
    }
    for (const [name] of CAPTIONS) {
      const { picture, text, room } = await pictureAndText(reader, name)
      expect(Math.min(picture.top, text!.top), name).toBeGreaterThanOrEqual(room.top)
      expect(Math.max(picture.bottom, text!.bottom), name).toBeLessThanOrEqual(room.bottom)
      expect(picture.height, name).toBeGreaterThan(room.height * 0.7)
    }
    await close(reader)
  } finally {
    await opened.app.close()
  }
})

test('in vertical lines too a cover fills its page and is whole, and a caption that is seen has room', async () => {
  const opened = await launchApp()
  try {
    const files = { 'p.png': blackPng(900, 1200, 0x99), 'wide.png': blackPng(2400, 700, 0x99) }
    const wide: MadePage = ['wide', '<img src="wide.png" alt=""/>']
    const longest: MadePage = ['longest', `<figure><img src="p.png" alt=""/><figcaption><p>${'四十字的圖說要折成兩行'.repeat(4).slice(0, 40)}</p></figcaption></figure>`]
    const long: MadePage = ['text', `<p>${'縦書きの長い文章。'.repeat(600)}</p>`]
    await addFiles(opened, [await epub('tategaki.epub', [...HIDDEN_HEADINGS, wide, ...CAPTIONS, longest, long], { files, vertical: true })])
    const reader = await openFile(opened, 'tategaki.epub')
    expect(await reader.evaluate(() => (window as any).__folioReader.getEngine().vertical)).toBe(true)
    const inside = (box: DOMRect, room: DOMRect, name: string): void => {
      expect(box.top, name).toBeGreaterThanOrEqual(room.top)
      expect(box.bottom, name).toBeLessThanOrEqual(room.bottom)
      expect(box.left, name).toBeGreaterThanOrEqual(room.left)
      expect(box.right, name).toBeLessThanOrEqual(room.right)
    }
    const covered = async (name: string): Promise<void> => {
      const { picture, room } = await pictureAndText(reader, name)
      inside(picture, room, name)
      // (the page keeps some room clear: 20px at its sides, a 24th of its width at the top and the bottom)
      const full = name === 'wide' ? picture.width / (room.width - 40) : picture.height / (room.height - room.width / 12)
      expect(full, name).toBeCloseTo(1, 2)
      // in its own proportions, in the middle
      expect(picture.width / picture.height, name).toBeCloseTo(name === 'wide' ? 2400 / 700 : 900 / 1200, 2)
      expect((picture.left + picture.right) / 2, name).toBeCloseTo((room.left + room.right) / 2, -1)
    }
    // (the caption is a vertical line beside the picture, which keeps its height)
    const captioned = async (name: string): Promise<void> => {
      const { picture, text, room } = await pictureAndText(reader, name)
      inside(picture, room, name)
      inside(text!, room, name)
      expect(text!.right <= picture.left + 1 || text!.left >= picture.right - 1, name).toBe(true)
      expect(picture.height / (room.height - room.width / 12), name).toBeCloseTo(1, 2)
    }
    for (const [name] of [...HIDDEN_HEADINGS, wide]) await covered(name)
    for (const [name] of [...CAPTIONS, longest]) await captioned(name)
    // ...and in another window
    const before = (await pictureAndText(reader, 'under')).room.height
    await opened.app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))!
      win.setBounds({ ...win.getBounds(), width: 1000, height: 560 })
    })
    await expect.poll(async () => (await pictureAndText(reader, 'under')).room.height).toBeLessThan(before - 50)
    await captioned('under')
    await covered(HIDDEN_HEADINGS[0][0])
    await close(reader)
  } finally {
    await opened.app.close()
  }
})

test.describe.serial('Pagewell FB2 books', () => {
  let opened: Launched

  /** The text of the pages in view. */
  const text = (page: Page): Promise<string> =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')].map((f) => f.contentDocument?.body.textContent ?? '').join(' ')
    )
  const goTo = async (page: Page, chapter: string): Promise<void> => {
    await page.click('button[aria-label="目錄"]')
    await page.click(`.toc-row:has-text("${chapter}")`)
    await expect.poll(() => page.evaluate(() => (window as any).__folioReader.useReader.getState().relocation?.chapterLabel)).toContain(chapter)
  }

  test.beforeAll(async () => {
    opened = await launchApp()
    // zipped on its own, as FB2 libraries hand them out; and one with a tag left open and an
    // entity of its own, which an XML parser stops at
    const zipped = join(dir, 'tale.fb2.zip')
    const tale = `<?xml version="1.0"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info><book-title>Zipped Tale</book-title><lang>en</lang></title-info></description><body><section><title><p>One</p></title><p>The whole tale.</p></section></body></FictionBook>`
    writeFileSync(zipped, await new JSZip().file('tale.fb2', tale).generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
    const faulty = join(dir, 'faulty.fb2')
    writeFileSync(
      faulty,
      `<?xml version="1.0"?><!DOCTYPE FictionBook [<!ENTITY a "boom"><!ENTITY b "&a;&a;&a;">]><FictionBook xmlns:l="http://www.w3.org/1999/xlink"><description><title-info><book-title>Faulty Tale</book-title></title-info></description><body><section><title><p>One</p></title><p>First <emphasis>words</p><p>&b; R&D</p><image l:href="#none"/><p>Last words.<script>document.title='run'</script></p></section><section><title><p>Two</p></title><p>The end.</p></section></body></FictionBook>`
    )
    // as War and Peace is laid out, with 60 chapters, and one that goes on nine levels further
    const titled = (title: string, inside: string): string => `<section><title><p>${title}</p></title>${inside}</section>`
    const chapters = Array.from({ length: 60 }, (_, i) => titled(`Chapter ${i + 1}`, `<p>The text of ${i + 1}.</p>`)).join('')
    const deep = Array.from({ length: 9 }, (_, i) => i).reduceRight((inside, i) => titled(`A scene ${i + 5} levels deep`, inside), '<p>The end.</p>')
    const volumes = join(dir, 'volumes.fb2')
    writeFileSync(
      volumes,
      `<?xml version="1.0"?><FictionBook><description><title-info><book-title>Volumes</book-title></title-info></description><body>${titled('The Novel', titled('Volume One', titled('Part One', chapters + titled('Last Chapter', deep))))}</body></FictionBook>`
    )
    await addFiles(opened, [join(FIXTURES, 'chekhov.fb2'), zipped, faulty, volumes])
  })
  test.afterAll(async () => opened?.app.close())

  test('the title, author and cover come from the file, zipped or not', async () => {
    expect(await bookFrom(opened, 'chekhov.fb2')).toMatchObject({ title: 'Толстый и тонкий', author: 'Антон Павлович Чехов', language: 'ru', format: 'fb2', hasCover: true })
    expect(await bookFrom(opened, 'tale.fb2.zip')).toMatchObject({ title: 'Zipped Tale', format: 'fb2' })
    const reader = await openFile(opened, 'tale.fb2.zip')
    expect(await text(reader)).toContain('The whole tale.')
    // a highlight made before 1.11 is given its words, as in any other book
    const { id } = await bookFrom(opened, 'tale.fb2.zip')
    const cfi = await reader.evaluate(() => {
      const [contents] = (window as any).__folioReader.getEngine().rendition.getContents()
      const node = [...contents.document.querySelectorAll('p')].find((p: Element) => p.textContent === 'The whole tale.').firstChild
      const range = contents.document.createRange()
      range.setStart(node, 4)
      range.setEnd(node, 9)
      return contents.cfiFromRange(range)
    })
    await close(reader)
    await opened.library.evaluate(([id, cfi]) => window.folio.saveBookData(id, { annotations: [{ id: 'whole', cfi, text: 'whole', color: 'yellow', createdAt: 1, updatedAt: 1 }] } as never), [id, cfi] as const)
    const again = await openFile(opened, 'tale.fb2.zip')
    await expect.poll(async () => ((await opened.library.evaluate((id) => window.folio.getBookData(id), id)) as any).annotations[0].quote?.exact).toBe('whole')
    await close(again)
  })

  test('its chapters, pictures and notes are read as an EPUB’s are, and its place is kept', async () => {
    const reader = await openFile(opened, 'chekhov.fb2')
    await goTo(reader, 'На вокзале')
    // in the encoding the file names (windows-1251)
    expect(await text(reader)).toContain('встретились два приятеля: один толстый, другой тонкий')
    const picture = await reader.evaluate(() => {
      const img = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')!.contentDocument!.querySelector('img')!
      return { alt: img.alt, width: img.naturalWidth }
    })
    expect(picture).toEqual({ alt: 'Фонарь на платформе', width: 240 })

    // a note opens over the page, without its number
    const mark = reader.frameLocator('.reader-viewport iframe').locator('a', { hasText: '[1]' })
    await mark.click()
    const slip = reader.locator('.book-note')
    await expect(slip).toContainText('Дорога между Петербургом и Москвой')
    await expect(slip).not.toContainText(/^\s*1/)
    await reader.keyboard.press('Escape')

    await goTo(reader, 'Две звезды')
    await close(reader)
    const again = await openFile(opened, 'chekhov.fb2')
    await expect.poll(() => text(again)).toContain('Ну, как живешь, друг?')
    await close(again)
  })

  test('a Russian book is set in the page’s own font, a stressed letter with its mark', async () => {
    // the Russian came in 思源宋體, lighter and wider than the figures and the Latin letters beside
    // it, and its stress marks stood after their letters (a letter and its mark are drawn from
    // one font, or the mark is out of place)
    const reader = await openFile(opened, 'chekhov.fb2')
    await goTo(reader, 'На вокзале')
    const cdp = await reader.context().newCDPSession(reader)
    await cdp.send('DOM.enable')
    await cdp.send('CSS.enable')
    const faces = async (): Promise<string[]> => {
      const marked = await reader.evaluate(() => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const p = [...(frame.contentDocument?.querySelectorAll('p') ?? [])].find((el) => el.textContent?.includes('ученик III класса'))
          if (!p) continue
          if (!p.id) p.append(' что\u0301')
          p.id = 'russian-probe'
          return true
        }
        return false
      })
      if (!marked) return []
      const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true })
      const find = (node: any): number | null => {
        if (node.attributes?.includes('russian-probe')) return node.nodeId
        for (const child of [...(node.children ?? []), ...(node.contentDocument ? [node.contentDocument] : [])]) {
          const found = find(child)
          if (found) return found
        }
        return null
      }
      const nodeId = find(root)
      if (!nodeId) return []
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })
      return fonts.map((f: { familyName: string }) => f.familyName)
    }
    await expect.poll(faces, { timeout: 20_000 }).toEqual(['Charis SIL'])
    await cdp.detach()
    await close(reader)
  })

  test('a stress mark stands on its letter in each of the fonts', async () => {
    // (after its letter in Inter, whose Cyrillic has the mark but no place for it: Что´)
    const past = await opened.library.evaluate(async () => {
      const ctx = document.createElement('canvas').getContext('2d')!
      const found: string[] = []
      for (const family of ['Folio Charis', 'Folio Crimson', 'Folio Source Serif', 'Folio Inter', 'Folio Fira Sans']) {
        for (const style of ['', 'italic ', 'bold ', 'italic bold ']) {
          ctx.font = `${style}100px '${family}', sans-serif`
          await document.fonts.load(ctx.font, 'аеиоуыэюя\u0301')
          for (const letter of 'аеиоуыэюяАЕИОУЫЭЮЯ') {
            // how far the ink goes to the right of the letter's: 11 at most in place, 21 and more after it
            const ink = ctx.measureText(`${letter}\u0301`).actualBoundingBoxRight - ctx.measureText(letter).actualBoundingBoxRight
            if (ink > 16) found.push(`${family} ${style}${letter}: ${Math.round(ink)}`)
          }
        }
      }
      return found
    })
    expect(past).toEqual([])
  })

  test('its contents hold every chapter, however deep, in a panel that has room for them', async () => {
    const reader = await openFile(opened, 'volumes.fb2')
    await reader.mouse.move(300, 20)
    await reader.click('button[aria-label="目錄"]')
    const rows = reader.locator('#toc-panel .toc-row')
    await expect(rows).toHaveCount(3 + 61 + 9)
    // each level is set in, down to one that still leaves its label room
    const last = rows.last()
    await last.scrollIntoViewIfNeeded()
    await expect(last).toHaveText(/A scene 13 levels deep/)
    const room = await reader.locator('#toc-panel .panel-scroll').evaluate((el) => {
      const left = (row: Element): number => row.querySelector('.toc-label')!.getBoundingClientRect().left - el.getBoundingClientRect().left
      const all = [...el.querySelectorAll('.toc-row')]
      return { sideways: el.scrollWidth - el.clientWidth, first: left(all[0]), chapter: left(all[3]), last: left(all[all.length - 1]), width: el.clientWidth }
    })
    expect(room.sideways).toBe(0)
    expect(room.chapter).toBeGreaterThan(room.first + 40)
    expect(room.last).toBeLessThan(room.width / 3)
    await rows.filter({ hasText: 'Chapter 57' }).click()
    await expect.poll(() => text(reader)).toContain('The text of 57.')
    await close(reader)
  })

  test('a book with faults in its markup is read to its end, and nothing in it runs or expands', async () => {
    const reader = await openFile(opened, 'faulty.fb2')
    const shown = await text(reader)
    expect(shown).toContain('First words')
    expect(shown).toContain('&b; R&D')
    expect(shown).not.toContain('boom')
    expect(shown).toContain('Last words.')
    expect(await reader.title()).toContain('Faulty Tale')
    expect(await reader.evaluate(() => document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')!.contentDocument!.querySelector('script'))).toBeNull()
    await goTo(reader, 'Two')
    expect(await text(reader)).toContain('The end.')
    await close(reader)
  })
})

/** The fixture's sound, as an MP3 of its own in the test's folder, under a tag of these frames (ID3v2.4). */
const fixture = readFileSync(join(FIXTURES, 'tagged-audiobook.mp3'))
const sevenBits = (n: number): number[] => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]
const frame = (id: string, body: Buffer, flags = 0): Buffer => Buffer.concat([Buffer.from(id), Buffer.from([...sevenBits(body.length), 0, flags]), body])
const text = (words: string): Buffer => Buffer.concat([Buffer.from([3]), Buffer.from(words)])
function book(name: string, ...frames: Buffer[]): string {
  const sound = fixture.subarray(10 + ((fixture[6] << 21) | (fixture[7] << 14) | (fixture[8] << 7) | fixture[9]))
  const body = Buffer.concat(frames)
  writeFileSync(join(dir, name), Buffer.concat([Buffer.from('ID3\x04\0\0', 'latin1'), Buffer.from(sevenBits(body.length)), body, sound]))
  return join(dir, name)
}

test.describe.serial('Pagewell audiobook tags', () => {
  test('the files of one audiobook have its title, each with its part, in order, in the library and the player', async () => {
    const album = 'Lun Yu (The Analects of Confucius and his disciples) - read in Chinese'
    const files = ['Book 01', 'Book 02', 'Book 10'].map((part) => book(`${part}.mp3`, frame('TIT2', text(part)), frame('TPE1', text('Confucius')), frame('TALB', text(album))))
    const opened = await launchApp()
    try {
      const { library } = opened
      await addFiles(opened, files)
      await library.click('nav >> text="全部"')
      const tiles = library.locator('.book-tile')
      await expect(tiles.locator('.tile-author')).toHaveText(['Book 01 · Confucius', 'Book 02 · Confucius', 'Book 10 · Confucius'])
      await expect(tiles.locator('.tile-title')).toHaveText([album, album, album])
      // in the list too, where a long title leaves room for the part
      await library.evaluate(() => window.folio.updateSettings({ libraryView: 'list' }))
      await library.evaluate(() => document.documentElement.style.setProperty('width', '900px'))
      const parts = library.locator('.book-list .bl-part')
      await expect(parts).toHaveText(['Book 01', 'Book 02', 'Book 10'])
      expect(await parts.evaluateAll((all) => all.map((el) => el.scrollWidth <= el.clientWidth))).toEqual([true, true, true])
      const { id } = await bookFrom(opened, 'Book 10.mp3')
      const [player] = await Promise.all([
        opened.app.waitForEvent('window', (p) => p.url().includes(id)),
        library.evaluate((bookId) => window.folio.openBook(bookId), id)
      ])
      await expect(player.locator('.audio-title')).toHaveText(album)
      await expect(player.locator('.audio-part')).toHaveText('Book 10')
      await expect(player.locator('.audio-author')).toHaveText('Confucius')
    } finally {
      await opened.app.close()
    }
  })

  test('an MP3’s title, author and cover come from its tags', async () => {
    const opened = await launchApp()
    try {
      const refused: string[] = []
      opened.library.on('console', (m) => /CORS|tag extraction failed/.test(m.text()) && refused.push(m.text()))
      await importFixtures(opened.library, ['tagged-audiobook.mp3'])
      const book = await bookFrom(opened, 'tagged-audiobook.mp3')
      expect(book).toMatchObject({ title: '海上的月亮', author: '林小頁', format: 'audio', hasCover: true })
      expect(book.duration).toBeGreaterThan(5)
      expect(refused).toEqual([])
      // the cover is the picture in the tag: square, a moon on a dark sky
      const cover = opened.library.locator('.book-cover img').first()
      await expect(cover).toBeVisible()
      expect(await cover.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([300, 300])
      // a book's page still can't read another book's file: the address gives no one leave to
      const read = await opened.library.evaluate(
        (id) => fetch(window.folio.bookFileUrl(id)).then(() => 'read', () => 'refused'),
        book.id
      )
      expect(read).toBe('refused')
    } finally {
      await opened.app.close()
    }
  })

  test('a cover unsynchronised is read, and a crafted tag gives no long title and no vast cover', async () => {
    const picture = (image: Buffer): Buffer => Buffer.concat([Buffer.from('\0image/png\0\x03\0', 'latin1'), image])
    // the fixture's own cover, with a 00 after each FF
    const cover = picture(fixture.subarray(fixture.indexOf('\x89PNG', 0, 'latin1'), fixture.indexOf('IEND', 0, 'latin1') + 8))
    const unsynchronised = Buffer.from([...cover].flatMap((b) => (b === 0xff ? [b, 0] : [b])))
    expect(unsynchronised.length).toBeGreaterThan(cover.length)
    const opened = await launchApp()
    try {
      await opened.library.evaluate(
        (paths) => window.folio.importFiles(paths),
        [
          book('unsynchronised.mp3', frame('TIT2', text('Moon')), frame('APIC', unsynchronised, 0x02)),
          book('crafted.mp3', frame('TIT2', text(`A\n\n  tale ${'x'.repeat(2_000_000)}`)), frame('APIC', picture(blackPng(12_000))))
        ]
      )
      await expect.poll(async () => opened.library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length), { timeout: 30_000 }).toBe(2)
      expect(await bookFrom(opened, 'unsynchronised.mp3')).toMatchObject({ title: 'Moon', hasCover: true })
      const crafted = await bookFrom(opened, 'crafted.mp3')
      expect(crafted).toMatchObject({ hasCover: false })
      expect(crafted.title).toMatch(/^A tale x{293}$/)
    } finally {
      await opened.app.close()
    }
  })
})
