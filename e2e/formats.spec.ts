// Comics (CBZ, and a ZIP of pictures) and FB2 books: added, opened, read, and opened again.
import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { FIXTURES, importFixtures, launchApp, Launched } from './launch'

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
    await addFiles(opened, [join(FIXTURES, 'chekhov.fb2'), zipped, faulty])
  })
  test.afterAll(async () => opened?.app.close())

  test('the title, author and cover come from the file, zipped or not', async () => {
    expect(await bookFrom(opened, 'chekhov.fb2')).toMatchObject({ title: 'Толстый и тонкий', author: 'Антон Павлович Чехов', language: 'ru', format: 'fb2', hasCover: true })
    expect(await bookFrom(opened, 'tale.fb2.zip')).toMatchObject({ title: 'Zipped Tale', format: 'fb2' })
    const reader = await openFile(opened, 'tale.fb2.zip')
    expect(await text(reader)).toContain('The whole tale.')
    await close(reader)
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

test.describe.serial('Pagewell audiobook tags', () => {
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
})
