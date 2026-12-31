import { expect, Page, test } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { createServer } from 'http'
import type { AddressInfo } from 'net'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { blackPng, FIXTURES, importFixtures, launchApp, Launched, openReader, overlap, ROOT, selectWords, textUnder } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

let ctx: Launched

async function readerState(page: Page): Promise<any> {
  return page.evaluate(() => {
    const s = (window as any).__folioReader.useReader.getState()
    return { status: s.status, relocation: s.relocation, toc: s.toc, data: s.data, panel: s.panel }
  })
}

async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, {
    timeout: 60_000
  })
  await page.waitForFunction(() => !!(window as any).__folioReader.useReader.getState().relocation, null, {
    timeout: 30_000
  })
}

/**
 * Waits until the page has been still for a while, and says where it is: the reading area's size
 * and the place shown the same at two looks 400 ms apart, with nothing left for epub.js to do. A
 * page set again for a new size of window or type moves meanwhile, and a click on it or a turn of
 * it can go with it, as a reader would see; a reader waits for the page, and so does a test.
 * (Until the page set again is drawn, the place is still the one the page before it was at.)
 */
async function pageStill(page: Page): Promise<string> {
  const look = (): Promise<{ place: string; page: string; busy: boolean }> =>
    page.evaluate(() => {
      const stage = document.querySelector('.reader-viewport')!
      const { useReader, getEngine } = (window as any).__folioReader
      const place = useReader.getState().relocation?.location ?? ''
      return { place, page: `${stage.clientWidth}×${stage.clientHeight}×${place}`, busy: !!getEngine()?.rendition?.q?.running }
    })
  let last = { place: '', page: '', busy: true }
  await expect
    .poll(async () => {
      const was = last
      last = await look()
      return !was.busy && !last.busy && !!last.place && was.page === last.page
    }, { intervals: [400] })
    .toBe(true)
  return last.place
}

const typeSize = (page: Page): Promise<number> => page.evaluate(() => (window as any).__folioReader.getEngine().settings.fontSize)
const stageBox = async (page: Page): Promise<{ width: number; height: number }> => (await page.locator('.reader-viewport').boundingBox())!

async function bookByTitle(title: string): Promise<any> {
  return ctx.library.evaluate(async (t) => {
    const state = await window.folio.getLibrary()
    return state.books.find((b: any) => b.title.includes(t))
  }, title)
}

test.describe.serial('Pagewell', () => {
  test.beforeAll(async () => {
    ctx = await launchApp()
  })

  test.afterAll(async () => {
    await ctx?.app.close()
  })

  test('imports books and extracts metadata and covers', async () => {
    const { library } = ctx
    await expect(library.locator('.empty-state h2')).toBeVisible()
    await importFixtures(library, ['alice.epub', 'xiyouji.epub', 'sample.pdf', 'hongloumeng.txt'])
    const alice = await bookByTitle('Alice')
    expect(alice.author).toBe('Lewis Carroll')
    expect(alice.hasCover).toBe(true)
    const pdf = await bookByTitle('Sample PDF')
    expect(pdf.format).toBe('pdf')
    expect(pdf.hasCover).toBe(true)
    expect(pdf.pageCount).toBe(14)
    const xiyouji = await bookByTitle('西遊記')
    expect(xiyouji.language).toMatch(/zh/)
    // Project Gutenberg's placeholder (the title over coloured shapes) is no cover...
    expect(xiyouji.hasCover).toBe(false)

    // duplicate import is detected
    const dup = await library.evaluate((p) => window.folio.importFiles(p), [
      join(FIXTURES, 'alice.epub')
    ])
    expect(dup.added).toHaveLength(0)
    expect(dup.duplicates).toHaveLength(1)

    await library.click('nav >> text="全部"')
    await expect(library.locator('.book-tile')).toHaveCount(4)
    // ...so Pagewell draws one: a thread-bound book with the title on its slip; a Latin
    // title gets a cloth binding
    await expect(library.locator(`.book-tile[data-book-id="${xiyouji.id}"] .gc-thread .gc-slip-title`)).toHaveText('西遊記')
    // a Gutenberg classic carries its author in Chinese, not in pinyin (Cheng'en Wu)
    expect(xiyouji.author).toBe('吳承恩')
    // a TXT file named hongloumeng.txt: its title and author come from Gutenberg's header
    const txt = await bookByTitle('紅樓夢')
    expect(txt.format).toBe('txt')
    expect(txt.author).toBe('曹雪芹')
    await expect(library.locator(`.book-tile[data-book-id="${txt.id}"] .gc-thread .gc-slip-title`)).toHaveText('紅樓夢')
    await library.click('nav >> text="全部"')
    await library.click('.chip-group .chip[data-key="pdfs"]')
    await expect(library.locator('.book-tile')).toHaveCount(1)
    // Ctrl+F focuses the search box in the title bar; typing shows the Search page
    await library.keyboard.press('Control+F')
    await expect(library.locator('#library-search')).toBeFocused()
    await library.fill('#library-search', '西遊')
    await expect(library.locator('.search-section .book-tile')).toHaveCount(1)
    await library.fill('#library-search', 'Sample PDF')
    await expect(library.locator('.search-section .book-tile')).toHaveCount(1)
    await library.fill('#library-search', '')
    await library.click('nav >> text="全部"')
    await expect(library.locator('.book-tile')).toHaveCount(4)
  })

  test("Edit info: a book's title, author and cover", async () => {
    const { library } = ctx
    await library.click('nav >> text="全部"')
    const book = await bookByTitle('紅樓夢')
    const tile = library.locator(`.book-tile[data-book-id="${book.id}"]`)
    const openDialog = async (): Promise<void> => {
      await tile.click({ button: 'right' })
      await library.click('.menu .menu-item:has-text("編輯資訊…")')
      await expect(library.locator('.book-info-dialog')).toBeVisible()
    }

    await openDialog()
    await library.fill('.book-info-dialog input[aria-label="書名"]', '紅樓夢（庚辰本）')
    await library.fill('.book-info-dialog input[aria-label="作者"]', '曹霑')
    await library.setInputFiles('[data-testid="cover-file"]', join(ROOT, 'resources', 'icon.png'))
    await expect(library.locator('.book-info-dialog .book-info-cover img')).toBeVisible()
    await library.click('.book-info-dialog button:has-text("儲存")')
    await expect(library.locator('.book-info-dialog')).toHaveCount(0)
    await expect.poll(async () => {
      const b = await bookByTitle('紅樓夢')
      return [b.title, b.author, b.hasCover]
    }).toEqual(['紅樓夢（庚辰本）', '曹霑', true])
    await expect(tile.locator('img')).toBeVisible()

    // back to the cover Pagewell draws, and the title as it was
    await openDialog()
    await library.click('.book-info-dialog button:has-text("改用頁頁畫的封面")')
    await expect(library.locator('.book-info-dialog .gc-slip-title')).toHaveText('紅樓夢（庚辰本）')
    await library.fill('.book-info-dialog input[aria-label="書名"]', '紅樓夢')
    await library.fill('.book-info-dialog input[aria-label="作者"]', '曹雪芹')
    await library.keyboard.press('Enter')
    await expect.poll(async () => (await bookByTitle('紅樓夢')).hasCover).toBe(false)
    await expect(tile.locator('.gc-slip-title')).toHaveText('紅樓夢')

    // a web novel that names no author: this window failed, and all of the library with it
    const novel = join(mkdtempSync(join(tmpdir(), 'pagewell-novel-')), '一口氣讀完.txt')
    writeFileSync(novel, `第一章 開始\n${'他推開門，外面下著雨。'.repeat(30)}\n`)
    await library.evaluate((path) => window.folio.importFiles([path]), novel)
    await expect.poll(async () => (await bookByTitle('一口氣讀完'))?.metadataReady).toBe(true)
    const novelId = (await bookByTitle('一口氣讀完')).id
    await library.locator(`.book-tile[data-book-id="${novelId}"]`).click({ button: 'right' })
    await library.click('.menu .menu-item:has-text("編輯資訊…")')
    await expect(library.locator('.book-info-dialog input[aria-label="作者"]')).toHaveValue('')
    await library.keyboard.press('Escape')
    await library.evaluate((id) => window.folio.removeBooks([id]), novelId)

    // Escape leaves the book as it was
    await openDialog()
    await library.fill('.book-info-dialog input[aria-label="書名"]', '別的書名')
    await library.keyboard.press('Escape')
    await expect(library.locator('.book-info-dialog')).toHaveCount(0)
    expect((await bookByTitle('紅樓夢')).title).toBe('紅樓夢')
  })

  test('Windows title bar: native caption buttons, Pagewell colours, Settings page', async () => {
    const { app, library } = ctx
    // Windows draws minimize / maximize / close at the right (window controls overlay)
    const overlay = (page: Page): Promise<{ visible: boolean; x: number; width: number; inner: number }> =>
      page.evaluate(() => {
        const wco = (navigator as any).windowControlsOverlay
        const r = wco.getTitlebarAreaRect()
        return { visible: wco.visible, x: r.x, width: r.width, inner: window.innerWidth }
      })
    const lib = await overlay(library)
    expect(lib.visible).toBe(true)
    expect(lib.inner - (lib.x + lib.width)).toBeGreaterThan(100)
    // the title bar search box stays clear of them
    const search = await library.locator('#library-search').boundingBox()
    expect(search!.x + search!.width).toBeLessThan(lib.x + lib.width)
    // Pagewell's own colours, not the desktop's: ink for controls, vermilion for what is marked, paper behind
    const colours = await library.evaluate(() => {
      const style = getComputedStyle(document.documentElement)
      return { accent: style.getPropertyValue('--accent').trim(), seal: style.getPropertyValue('--seal').trim(), body: getComputedStyle(document.body).backgroundColor }
    })
    expect(colours).toEqual({ accent: '#2f2b28', seal: '#b13a2c', body: 'rgb(238, 234, 228)' })
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=library'))!.getBackgroundColor().toLowerCase())).toBe('#eeeae4')
    // Settings is a page of the navigation pane (Ctrl+,)
    await library.keyboard.press('Control+,')
    await expect(library.locator('.settings-page')).toBeVisible()
    await expect(library.locator('.nav-footer .nav-item.selected')).toHaveCount(1)
    await library.click('nav >> text="全部"')
    await expect(library.locator('.settings-page')).toHaveCount(0)

    // the reader: a command bar in the title bar. Back and the book title at the
    // left, the commands at the right, ending before the caption buttons
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    const rd = await overlay(reader)
    expect(rd.visible).toBe(true)
    const back = await reader.locator('.reader-toolbar .back-btn').boundingBox()
    const title = await reader.locator('.reader-toolbar .tb-title').boundingBox()
    const commands = await reader.locator('.reader-toolbar .tb-commands').boundingBox()
    expect(back!.x + back!.width).toBeLessThanOrEqual(title!.x + 1)
    expect(title!.x).toBeLessThan(commands!.x)
    expect(commands!.x + commands!.width).toBeLessThanOrEqual(rd.x + rd.width)
    await reader.click('button[aria-label="回到書櫃"]')
    await expect
      .poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getFocusedWindow()?.webContents.getURL() ?? ''))
      .not.toContain('window=reader')
    await reader.close()
  })

  test('About in Settings: licence, third-party notices, source code', async () => {
    const { library } = ctx
    await library.keyboard.press('Control+,')
    const settings = library.locator('.settings-page')
    await expect(settings).toContainText('GPL-3.0-or-later')
    await expect(settings).toContainText('Copyright © 2026 ryandev0505')
    await expect(settings).toContainText('https://github.com/ryandev0505/pagewell')
    // the Chinese name is 頁頁; the English interface and the product say Pagewell
    await expect(settings).toContainText('頁頁 Pagewell')
    await expect(library.locator('.app-titlebar-brand')).toHaveText('頁頁')
    expect(await library.title()).toBe('頁頁')
    await library.evaluate(() => window.folio.updateSettings({ language: 'en' }))
    await expect(library.locator('.app-titlebar-brand')).toHaveText('Pagewell')
    await expect.poll(() => library.title()).toBe('Pagewell')
    await library.evaluate(() => window.folio.updateSettings({ language: 'zh-TW' }))
    await expect(library.locator('.app-titlebar-brand')).toHaveText('頁頁')
    // the full licence and the notices are read from the copies that ship with the app
    const dialog = library.locator('.legal-dialog')
    await settings.getByRole('button', { name: '檢視授權條款' }).click()
    await expect(dialog.locator('.legal-text')).toContainText('GNU GENERAL PUBLIC LICENSE')
    await library.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await settings.getByRole('button', { name: '檢視', exact: true }).click()
    await expect(dialog.locator('.legal-text')).toContainText('pdfjs-dist')
    await dialog.getByRole('button', { name: '關閉' }).click()
    await expect(dialog).toHaveCount(0)
    // updates (not checked: the test run gives no release server) and feedback
    await expect(settings.locator('.settings-card', { hasText: '自動檢查更新' }).getByRole('switch')).toBeChecked()
    await expect(settings.locator('.settings-card', { hasText: '檢查是否有新版本' })).toBeVisible()
    await expect(settings.getByRole('button', { name: '回報問題' })).toBeVisible()
    await expect(settings.getByRole('button', { name: '提出建議' })).toBeVisible()
    await library.click('nav >> text="全部"')
  })

  test('collections and want-to-read', async () => {
    const { library } = ctx
    const alice = await bookByTitle('Alice')
    const id = await library.evaluate(async (bookId) => (await window.folio.createCollection('經典', [bookId])).id, alice.id)
    await library.click('nav >> text="經典"')
    await expect(library.locator('.book-tile')).toHaveCount(1)
    await library.evaluate((bookId) => window.folio.updateBook(bookId, { wantToRead: true }), alice.id)
    await library.click('nav >> text="想讀"')
    await expect(library.locator('.book-tile')).toHaveCount(1)
    await library.evaluate((cid) => window.folio.deleteCollection(cid), id)
    await expect(library.locator('nav >> text="經典"')).toHaveCount(0)
  })

  test('EPUB: paginated reading, appearance, highlight, bookmark, scrolling view', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    const toc = (await readerState(reader)).toc
    expect(toc.length).toBeGreaterThan(10)

    // the book opens on its cover: a page that is one picture spans the two-page spread
    // and sits in its middle, rather than on the left page with the right one blank
    const coverOffset = (): Promise<number> =>
      reader.evaluate(() => {
        const vp = document.querySelector('.reader-viewport')!.getBoundingClientRect()
        for (const f of document.querySelectorAll('.reader-viewport iframe')) {
          const doc = (f as HTMLIFrameElement).contentDocument
          // the drawn picture: an <img>, or the <image> inside a cover <svg>
          const el = doc?.querySelector('body svg image') ?? doc?.querySelector('body img, body svg')
          if (!el) continue
          const fr = f.getBoundingClientRect()
          const pic = el.getBoundingClientRect()
          if (fr.left + pic.right <= vp.left || fr.left + pic.left >= vp.right) continue
          // off the middle of the page, across it or down it
          return Math.max(
            Math.abs(fr.left + pic.left + pic.width / 2 - (vp.left + vp.width / 2)),
            Math.abs(fr.top + pic.top + pic.height / 2 - (vp.top + vp.height / 2))
          )
        }
        return 9999
      })
    await expect.poll(coverOffset).toBeLessThan(12)
    // ...on the page's paper: Project Gutenberg's stylesheet sets a cover on a grey slab
    const coverGround = (): Promise<string> =>
      reader.evaluate(() => {
        for (const f of document.querySelectorAll('.reader-viewport iframe')) {
          const slab = (f as HTMLIFrameElement).contentDocument?.querySelector('.x-ebookmaker-cover')
          if (slab) return getComputedStyle(slab).backgroundColor
        }
        return 'no cover'
      })
    await expect.poll(coverGround).toBe('rgba(0, 0, 0, 0)')

    // jump to chapter 1 via the TOC popover
    await reader.click('button[aria-label="目錄"]')
    await reader.click('.toc-row:has-text("CHAPTER I.")')
    // (the jump is done when the reader reports the chapter: a slow PC takes longer than a sleep)
    await expect.poll(async () => (await readerState(reader)).relocation?.chapterLabel ?? '').toContain('CHAPTER I.')
    await reader.waitForTimeout(300)
    const before = (await readerState(reader)).relocation
    expect(before.chapterLabel).toContain('CHAPTER I.')

    // Auto-hyphenation is on by default: soft hyphens from the TeX
    // patterns in the visible chapter (the hidden pagination frame is excluded)
    await expect
      .poll(() =>
        reader.evaluate(() =>
          [...document.querySelectorAll('.reader-viewport iframe')].some((f) => {
            const body = (f as HTMLIFrameElement).contentDocument?.body
            return !!body?.hasAttribute('data-folio-hyphenated') && (body.textContent ?? '').includes(String.fromCharCode(173))
          })
        )
      )
      .toBe(true)

    await reader.keyboard.press('ArrowRight')
    await expect.poll(async () => (await readerState(reader)).relocation.location).not.toBe(before.location)

    // paper, type style and text size in the Reading settings pane
    await reader.click('button[aria-label="閱讀設定"]')
    const pane = reader.locator('.reading-pane')
    await expect(pane).toBeVisible()
    await pane.locator('.paper-swatch[aria-label="牛皮紙"]').click()
    await expect(reader.locator('.reader-root')).toHaveClass(/paper-kraft-light/)
    // the paper doesn't change the text, the type style doesn't change the paper
    expect(await reader.evaluate(() => (window as any).__folioReader.getEngine()?.settings?.fontFamily ?? '')).toBe('original')
    await pane.locator('.type-item[aria-label="典雅"]').click()
    // a type style brings its own text layout (Elegant: Palatino, wider line spacing)
    await expect
      .poll(() => reader.evaluate(() => (window as any).__folioReader.getEngine()?.settings?.fontFamily ?? ''))
      .toBe('palatino')
    await expect(reader.locator('.reader-root')).toHaveClass(/paper-kraft-light/)
    // the page: light / dark / automatic
    await pane.locator('button[role="radio"][aria-label="深色"]').click()
    await expect(reader.locator('.reader-root')).toHaveClass(/paper-kraft-dark/)
    await pane.locator('button[role="radio"][aria-label="淺色"]').click()
    await expect(reader.locator('.reader-root')).toHaveClass(/paper-kraft-light/)
    await pane.locator('.rp-size-step.large').click()
    await expect.poll(async () => ctx.library.evaluate(async () => (await window.folio.getLibrary()).settings.reader.fontSize)).toBe(110)
    await reader.keyboard.press('Escape')
    // the page laid out again at the new size and shown at the reader's place, as a reader sees
    // it (meanwhile the new page lies hidden at its chapter's start, a page off on a slow PC)
    await expect
      .poll(() =>
        reader.evaluate(() => {
          const engine = (window as any).__folioReader.getEngine()
          return engine.settings.fontSize === 110 && !!engine.place && engine.inView(engine.place)
        })
      )
      .toBe(true)

    // highlight the first paragraph of the visible page
    const selectFirstParagraph = (): Promise<string> => selectWords(reader, () => {
      // (words on the page in view: not in a frame still hidden, nor on a page beside it)
      const view = document.querySelector('.reader-viewport')!.getBoundingClientRect()
      for (const iframe of document.querySelectorAll('.reader-viewport iframe')) {
        const doc = (iframe as HTMLIFrameElement).contentDocument
        const win = (iframe as HTMLIFrameElement).contentWindow
        if (!doc || !win || getComputedStyle(iframe).visibility === 'hidden') continue
        const p = [...doc.querySelectorAll('p')].find((el) => {
          const r = el.getBoundingClientRect()
          const fr = iframe.getBoundingClientRect()
          return (el.textContent ?? '').length > 60 && fr.left + r.left >= view.left && fr.left + r.left < view.right
        })
        const node = p && document.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode()
        if (!node) continue
        const range = doc.createRange()
        range.setStart(node, 0)
        range.setEnd(node, Math.min(30, node.textContent!.length))
        return range
      }
      return null
    })
    await selectFirstParagraph()
    await reader.click('.sel-color >> nth=2')
    await expect.poll(async () => (await readerState(reader)).data.annotations.length).toBe(1)
    await expect(reader.locator('svg g.folio-hl, g[ref="folio-hl"]').first()).toBeAttached()

    // click the highlight → add a note (typing right away must go into the note)
    const mark = await reader.locator('g[ref="folio-hl"]').first().boundingBox()
    expect(mark).not.toBeNull()
    await reader.mouse.click(mark!.x + 4, mark!.y + mark!.height / 2)
    await expect(reader.locator('.selection-menu')).toBeVisible()
    const pageBeforeNote = (await readerState(reader)).relocation.location
    await reader.click('.sel-actions button:has-text("加入筆記")')
    await reader.keyboard.type('Remember this passage.')
    await reader.click('.note-actions .btn')
    await expect.poll(async () => (await readerState(reader)).data.annotations[0].note).toBe('Remember this passage.')
    expect((await readerState(reader)).relocation.location).toBe(pageBeforeNote)

    // re-highlighting the same words recolours instead of stacking a second mark
    await selectFirstParagraph()
    await reader.click('.sel-color >> nth=3')
    await expect.poll(async () => (await readerState(reader)).data.annotations.map((a: any) => a.color)).toEqual(['blue'])
    await expect.poll(() => reader.locator('g[ref="folio-hl"]').count()).toBe(1)

    // typography changes re-render the chapter without duplicating marks, and the mark is
    // drawn again over its words (hyphenation rewrites the text after epub.js puts marks in)
    for (const size of ['.rp-size-step.large', '.rp-size-step.small']) {
      const was = await typeSize(reader)
      await reader.click('button[aria-label="閱讀設定"]')
      await reader.click(size)
      await reader.keyboard.press('Escape')
      // (the new size at the page, and the page set in it)
      await expect.poll(() => typeSize(reader)).not.toBe(was)
      await pageStill(reader)
      expect(await reader.locator('g[ref="folio-hl"]').count()).toBe(1)
      const drawn = await reader.locator('g[ref="folio-hl"]').first().boundingBox()
      expect(drawn?.width ?? 0).toBeGreaterThan(20)
    }
    // ...and opens its menu when clicked
    const redrawn = await reader.locator('g[ref="folio-hl"]').first().boundingBox()
    await reader.mouse.click(redrawn!.x + 4, redrawn!.y + redrawn!.height / 2)
    await expect(reader.locator('.selection-menu')).toBeVisible()
    await reader.keyboard.press('Escape')
    await expect(reader.locator('.selection-menu')).toHaveCount(0)

    // bookmark
    await reader.click('.bookmark-btn')
    await expect(reader.locator('.bookmark-btn')).toHaveClass(/on/)
    await expect.poll(async () => (await readerState(reader)).data.bookmarks.length).toBe(1)

    // search
    await reader.click('button[aria-label="搜尋"]')
    await reader.fill('.search-panel input', 'Cheshire')
    await expect(reader.locator('.result-row').first()).toBeVisible({ timeout: 30_000 })
    await reader.keyboard.press('Escape')

    // scrolling view: one continuous vertical scroller
    await reader.click('button[aria-label="閱讀設定"]')
    await reader.click('button[aria-label="垂直捲動"]')
    await reader.keyboard.press('Escape')
    await expect(reader.locator('.reader-root')).toHaveClass(/is-scrolled/)
    await reader.waitForTimeout(1500)
    const scroll = await reader.evaluate(() => {
      const el = document.querySelector('.reader-viewport .epub-container') as HTMLElement
      const before = el.scrollTop
      el.scrollBy({ top: 1200 })
      return { scrollable: el.scrollHeight > el.clientHeight * 1.5, before, after: el.scrollTop }
    })
    expect(scroll.scrollable).toBe(true)
    expect(scroll.after).toBeGreaterThan(scroll.before)

    // restore defaults for later tests
    await reader.click('button[aria-label="閱讀設定"]')
    await reader.click('button[aria-label="翻頁"]')
    await reader.click('.paper-swatch[aria-label="白紙"]')
    await reader.click('.type-item[aria-label="原書"]')
    await reader.click('.rp-size-step.small')
    await reader.keyboard.press('Escape')
    await reader.waitForTimeout(800)
    // (the reader's place: the top of the view scrolled to, partway down a page now)
    const saved = (await readerState(reader)).relocation.place
    await reader.close()

    // position, highlight and bookmark persist
    const data = await library.evaluate(async (t) => {
      const s = await window.folio.getLibrary()
      const b = s.books.find((x: any) => x.title.includes(t))!
      return { book: b, data: await window.folio.getBookData(b.id) }
    }, 'Alice')
    expect(data.book.progress).toBeGreaterThan(0)
    expect(data.data.location).toBe(saved)
    expect(data.data.annotations[0].color).toBe('blue')
    expect(data.data.annotations[0].note).toBe('Remember this passage.')
    expect(data.data.bookmarks).toHaveLength(1)

    const again = await openReader(ctx.app, library, 'Alice')
    await waitReady(again)
    await expect.poll(async () => (await readerState(again)).relocation.place).toBe(saved)
    await again.close()
  })

  test('PDF: page turning, scrolling view, search', async () => {
    const reader = await openReader(ctx.app, ctx.library, 'Sample PDF')
    await waitReady(reader)
    let r = (await readerState(reader)).relocation
    expect(r.totalPages).toBe(14)
    expect(r.pageLeft).toBe(1)
    await reader.keyboard.press('ArrowRight')
    await expect.poll(async () => (await readerState(reader)).relocation.pageLeft).toBeGreaterThan(1)

    await reader.click('button[aria-label="閱讀設定"]')
    await reader.click('button[aria-label="垂直捲動"]')
    await reader.keyboard.press('Escape')
    await expect(reader.locator('.pdf-scroller')).not.toHaveClass(/paginated/)
    // (of PDFs alone: the pages of books are turned as before)
    await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).settings.reader)).toMatchObject({ pdfScrollMode: 'vertical', scrollMode: 'paged' })
    await reader.evaluate(() => document.querySelector('.pdf-scroller')!.scrollBy({ top: 5000 }))
    await expect.poll(async () => (await readerState(reader)).relocation.pageLeft).toBeGreaterThan(3)

    await reader.click('button[aria-label="搜尋"]')
    await reader.fill('.search-panel input', 'golden key')
    await expect(reader.locator('.result-row').first()).toBeVisible({ timeout: 30_000 })
    await reader.keyboard.press('Escape')

    await reader.click('button[aria-label="閱讀設定"]')
    await reader.click('button[aria-label="翻頁"]')
    await reader.keyboard.press('Escape')
    r = (await readerState(reader)).relocation
    expect(r.location).toBeTruthy()
    await reader.close()
  })

  test('EPUB: jump history, page-number search, bookmarks panel, context menu, auto Finished', async () => {
    const reader = await openReader(ctx.app, ctx.library, 'Alice')
    await waitReady(reader)
    // locations are cached from the previous test, so page numbers are available
    await expect.poll(async () => (await readerState(reader)).relocation.pageLeft ?? 0).toBeGreaterThan(0)
    const start = (await readerState(reader)).relocation.location

    // Ctrl+T contents → jump → "Back to page N" (lower left) → "Return to page N" (lower right)
    await reader.keyboard.press('Control+t')
    await reader.click('.toc-row:has-text("CHAPTER V.")')
    await expect(reader.locator('.jump-btn.left')).toBeVisible()
    await reader.click('.jump-btn.left')
    await expect.poll(async () => (await readerState(reader)).relocation.location).toBe(start)
    await expect(reader.locator('.jump-btn.right')).toBeVisible()

    // the search field accepts a page number
    await reader.keyboard.press('Control+f')
    const showsPage = (page: number): Promise<void> =>
      expect
        .poll(async () => {
          const r = (await readerState(reader)).relocation
          return r.pageLeft <= page && page <= (r.pageRight ?? r.pageLeft)
        })
        .toBe(true)
    await reader.fill('.search-panel input', '20')
    await reader.click('.goto-row')
    await showsPage(20)
    // ...and Enter goes to it, as the row does
    await reader.keyboard.press('Control+f')
    await reader.fill('.search-panel input', '30')
    await expect(reader.locator('.goto-row')).toHaveText('前往第 30 頁')
    await reader.keyboard.press('Enter')
    await showsPage(30)
    await expect(reader.locator('.search-panel')).toHaveCount(0)

    // Shift+Ctrl+D shows the bookmarks: the notes pane on its Bookmarks tab, and again to close it
    await reader.keyboard.press('Control+Shift+D')
    await expect(reader.locator('.notes-sidebar [role="tab"][data-tab="bookmarks"]')).toHaveAttribute('aria-selected', 'true')
    await expect(reader.locator('.notes-sidebar .bm-row, .notes-sidebar .panel-empty').first()).toBeVisible()
    await reader.keyboard.press('Control+Shift+D')
    await expect(reader.locator('.notes-sidebar')).toHaveCount(0)

    // right-click selected text: colours, Underline, Add Note, Search, Translate…
    const point = await reader.evaluate(() => {
      for (const iframe of document.querySelectorAll('iframe')) {
        const doc = (iframe as HTMLIFrameElement).contentDocument
        const win = (iframe as HTMLIFrameElement).contentWindow
        if (!doc || !win) continue
        const fr = iframe.getBoundingClientRect()
        const p = [...doc.querySelectorAll('p')].find((el) => {
          const r = el.getBoundingClientRect()
          return (el.textContent ?? '').length > 80 && fr.left + r.left > 0 && fr.left + r.left < window.innerWidth / 2
        })
        const node = p && doc.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode()
        if (!node) continue
        const range = doc.createRange()
        range.setStart(node, 0)
        range.setEnd(node, Math.min(25, node.textContent!.length))
        win.getSelection()!.removeAllRanges()
        win.getSelection()!.addRange(range)
        const r = range.getBoundingClientRect()
        return { x: fr.left + r.left + Math.min(20, r.width / 2), y: fr.top + r.top + r.height / 2 }
      }
      return null
    })
    expect(point).not.toBeNull()
    const before = (await readerState(reader)).data.annotations.length
    await reader.mouse.click(point!.x, point!.y, { button: 'right' })
    await expect(reader.locator('.menu .menu-item:has-text("加入筆記")')).toBeVisible()
    await expect(reader.locator('.menu .menu-swatch')).toHaveCount(6)
    await expect(reader.locator('.menu .menu-item:has-text("翻譯")')).toBeVisible()
    await reader.click('.menu .menu-item:has-text("綠色")')
    await expect.poll(async () => (await readerState(reader)).data.annotations.length).toBe(before + 1)

    // "Start Speaking" reads the visible page text (whitespace collapsed, words intact)
    const pageText: string = await reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText())
    expect(pageText.length).toBeGreaterThan(200)
    expect(pageText).toMatch(/\b(was|she|this|said|as)\b/)
    expect(pageText).not.toMatch(/\s{2,}/)

    // reaching the end adds the book to Finished automatically
    await reader.keyboard.press('End')
    await expect.poll(async () => (await readerState(reader)).relocation.atEnd, { timeout: 20_000 }).toBe(true)
    await expect.poll(async () => (await bookByTitle('Alice')).finished, { timeout: 20_000 }).toBe(true)
    await ctx.library.evaluate(async () => {
      const s = await window.folio.getLibrary()
      const b = s.books.find((x: any) => x.title.includes('Alice'))!
      await window.folio.updateBook(b.id, { finished: false })
    })
    await reader.close()
  })

  test('EPUB: page numbers become exact after background pagination', async () => {
    const reader = await openReader(ctx.app, ctx.library, 'Alice')
    await waitReady(reader)
    // the book reopens on its last page (previous test); opening must not re-mark it Finished
    await reader.waitForTimeout(800)
    expect((await bookByTitle('Alice')).finished).toBe(false)
    await expect
      .poll(() => reader.evaluate(() => !!(window as any).__folioReader.getEngine()?.estimator?.complete), { timeout: 90_000 })
      .toBe(true)
    await reader.click('button[aria-label="目錄"]')
    await reader.click('.toc-row:has-text("CHAPTER I.")')
    await reader.waitForTimeout(600)
    const pages: number[] = []
    for (let i = 0; i < 30; i++) {
      const page = (await readerState(reader)).relocation.pageLeft
      pages.push(page)
      await reader.keyboard.press('ArrowRight')
      // the next page once it is shown: a slow runner can take longer than a fixed wait
      await expect.poll(async () => (await readerState(reader)).relocation.pageLeft, { timeout: 5_000 }).not.toBe(page)
    }
    const steps = pages.slice(1).map((p, i) => p - pages[i])
    // one spread forward = +2, or +1 when a chapter ended on a left-hand page
    expect(steps.filter((s) => s !== 1 && s !== 2), `pages: ${pages.join(",")}`).toEqual([])
    // the chapter list pages agree with where the chapters really start
    await reader.click('button[aria-label="目錄"]')
    const tocPage = Number(await reader.locator('.toc-row:has-text("CHAPTER III.") .toc-page').textContent())
    await reader.click('.toc-row:has-text("CHAPTER III.")')
    await expect.poll(async () => (await readerState(reader)).relocation.pageLeft).toBe(tocPage)
    await reader.close()
  })

  // A new size of type is counted again in the background. The footer showed the page
  // estimated meanwhile, and the count then moved it (Pride and Prejudice: 283, then 366);
  // the contents named estimated pages too
  test('EPUB: a page not counted yet is not named: how far the book is read, until it is', async () => {
    const reader = await openReader(ctx.app, ctx.library, 'Alice')
    await waitReady(reader)
    const count = reader.locator('.footer-count')
    await expect
      .poll(() => reader.evaluate(() => !!(window as any).__folioReader.getEngine()?.estimator?.complete), { timeout: 90_000 })
      .toBe(true)
    await reader.click('button[aria-label="目錄"]')
    await reader.click('.toc-row:has-text("CHAPTER V.")')
    await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toMatch(/^CHAPTER V\./)
    await expect(count).toHaveText(/^\d+ \/ \d+$/)
    // from the change of size on: what the footer shows, and at each move of the page,
    // whether its pages are counted and how many contents entries name a page
    await reader.evaluate(() => {
      const w = window as any
      const { useReader } = w.__folioReader
      w.__footer = []
      w.__moves = []
      const pages = (items: any[]): number => items.reduce((n, item) => n + (item.page ? 1 : 0) + pages(item.children ?? []), 0)
      w.__stop = useReader.subscribe((s: any, prev: any) => {
        if (s.relocation !== prev.relocation) w.__moves.push({ counted: s.relocation?.pagesCounted, tocPages: pages(s.toc) })
      })
      const footer = new MutationObserver(() => w.__footer.push(document.querySelector('.footer-count')?.textContent ?? ''))
      footer.observe(document.querySelector('.reader-footer')!, { subtree: true, childList: true, characterData: true })
    })
    try {
      await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { fontSize: 130 } } as never))
      // once counted in the new size, the page and the book's pages
      await expect
        .poll(() => reader.evaluate(() => ((window as any).__moves as any[]).at(-1)?.counted), { timeout: 90_000 })
        .toBe(true)
      await expect(count).toHaveText(/^\d+ \/ \d+$/)
      const { footer, moves } = await reader.evaluate(() => ({ footer: (window as any).__footer as string[], moves: (window as any).__moves as any[] }))
      // until then (the chapters before this one aren't counted in the new size): how far the
      // book is read, never a page number on its own, and no page in the contents. (A count
      // done before the page was first set again shows none of this, and passes.)
      expect(footer.filter((text) => /^\d+$/.test(text)), footer.join(' | ')).toEqual([])
      expect(moves.filter((m) => m.counted === false && m.tocPages > 0)).toEqual([])
      if (moves.some((m) => m.counted === false)) expect(footer.some((text) => /^\d+%$/.test(text)), footer.join(' | ')).toBe(true)
      else test.info().annotations.push({ type: 'note', description: 'the count was done before the page was set again' })
      expect(moves[moves.length - 1].tocPages).toBeGreaterThan(0)
    } finally {
      await reader.evaluate(() => (window as any).__stop?.())
      await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { fontSize: 100 } } as never))
    }
    await reader.close()
  })

  test('EPUB: resizing right after opening keeps the page rendered', async () => {
    const reader = await openReader(ctx.app, ctx.library, '西遊記')
    // Resize the moment the engine reports ready, before epub.js knows its location.
    await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, {
      timeout: 60_000,
      polling: 'raf'
    })
    await ctx.app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('reader'))!
      win.setBounds({ width: 820, height: 700 })
    })
    await reader.waitForTimeout(1500)
    const rendered = (): Promise<boolean> =>
      reader.evaluate(() =>
        [...document.querySelectorAll('.reader-viewport iframe')].some((f) => {
          const doc = (f as HTMLIFrameElement).contentDocument
          return !!doc && ((doc.body?.textContent ?? '').trim().length > 0 || !!doc.querySelector('img, svg, image'))
        })
      )
    await expect.poll(rendered, { timeout: 10_000 }).toBe(true)
    await reader.close()
  })

  test('EPUB: a selection made with the mouse keeps whole words', async () => {
    const reader = await openReader(ctx.app, ctx.library, 'Alice')
    await waitReady(reader)
    // select from inside one long word to inside a later one, and let go of the mouse
    const result = await reader.evaluate(() => {
      const SHY = /­/g
      for (const iframe of document.querySelectorAll('.reader-viewport iframe')) {
        const doc = (iframe as HTMLIFrameElement).contentDocument
        if (!doc) continue
        for (const p of doc.querySelectorAll('p')) {
          const node = doc.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode() as Text | null
          if (!node) continue
          const words = [...node.data.matchAll(/[A-Za-z­]{6,}/g)]
          if (words.length < 2) continue
          const range = doc.createRange()
          range.setStart(node, words[0].index! + 2)
          range.setEnd(node, words[1].index! + 3)
          const selection = doc.getSelection()!
          selection.removeAllRanges()
          selection.addRange(range)
          doc.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
          return { got: selection.toString().replace(SHY, ''), first: words[0][0].replace(SHY, ''), second: words[1][0].replace(SHY, '') }
        }
      }
      return null
    })
    expect(result).not.toBeNull()
    expect(result!.got.startsWith(result!.first)).toBe(true)
    expect(result!.got.endsWith(result!.second)).toBe(true)
    await reader.close()
  })

  test('Chinese: a double-click selects the word under it, on either half of its characters', async () => {
    const reader = await openReader(ctx.app, ctx.library, '西遊記')
    await waitReady(reader)
    // a word of two characters in the middle of the page, and the second half of its second one
    const target = await reader.evaluate(() => {
      const view = document.querySelector('.reader-viewport')!.getBoundingClientRect()
      const segmenter = new Intl.Segmenter('zh', { granularity: 'word' })
      for (const frame of document.querySelectorAll('.reader-viewport iframe')) {
        const doc = (frame as HTMLIFrameElement).contentDocument!
        const at = frame.getBoundingClientRect()
        const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          for (const { segment, index, isWordLike } of segmenter.segment(node.textContent ?? '')) {
            if (!isWordLike || !/^[\u4e00-\u9fff]{2}$/.test(segment)) continue
            const range = doc.createRange()
            range.setStart(node, index + 1)
            range.setEnd(node, index + 2)
            const r = range.getBoundingClientRect()
            const x = at.left + r.left + r.width * 0.8
            const y = at.top + r.top + r.height / 2
            if (x > view.left + view.width * 0.2 && x < view.right - view.width * 0.2 && y > view.top + 80 && y < view.bottom - 80) return { word: segment, x, y }
          }
        }
      }
      return null
    })
    expect(target).not.toBeNull()
    await reader.mouse.dblclick(target!.x, target!.y)
    // the browser alone would take the next word; the selection menu comes up on this one
    await expect(reader.locator('.sel-actions')).toBeVisible()
    const selected = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().selection?.text)
    expect(selected).toBe(target!.word)
    await reader.close()
  })

  test('Audiobooks: import, Audiobooks section, player with resume position', async () => {
    const { library, app } = ctx
    await importFixtures(library, ['tone-audiobook.wav'])
    const book = await bookByTitle('tone-audiobook')
    expect(book.format).toBe('audio')
    expect(book.duration).toBeGreaterThan(5)
    await library.click('nav >> text="全部"')
    await library.click('.chip-group .chip[data-key="audiobooks"]')
    await expect(library.locator('.book-tile')).toHaveCount(1)

    const player = await openReader(app, library, 'tone-audiobook')
    await expect(player.locator('.audio-root')).toBeVisible()
    await expect(player.locator('.audio-title')).toHaveText('tone-audiobook')
    await player.click('button[aria-label="播放"]')
    await expect.poll(() => player.evaluate(() => document.querySelector('audio')!.currentTime), { timeout: 10_000 }).toBeGreaterThan(1)
    await player.click('button[aria-label="暫停"]')
    await expect
      .poll(async () => Number((await library.evaluate((id) => window.folio.getBookData(id), book.id)).location ?? 0))
      .toBeGreaterThan(0)
    await player.close()
  })

  test('Reading fonts: adjust a type style with Windows and bundled fonts', async () => {
    const reader = await openReader(ctx.app, ctx.library, 'Alice')
    await waitReady(reader)
    await reader.click('button[aria-label="閱讀設定"]')
    await reader.click('.rp-expander')
    // (those installed on this PC follow: installed-fonts.spec.ts)
    const keys = await reader.locator('.rp-font:not([data-font^="local:"])').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.font))
    expect(keys).toEqual([
      'original',
      'georgia',
      'palatino',
      'times',
      'segoe',
      'charis',
      'crimson',
      'sourceserif',
      'inter',
      'fira',
      'jhenghei',
      'notoserif',
      'mingliu',
      'kai',
      'notosans',
      'huninn'
    ])
    await expect(reader.locator('.rp-font[data-font="original"]')).toHaveText('原書字型')
    const bodyFont = (family: string): Promise<{ family: string; loaded: boolean }> =>
      reader.evaluate((name) => {
        for (const iframe of document.querySelectorAll('.reader-viewport iframe')) {
          const doc = (iframe as HTMLIFrameElement).contentDocument
          const p = doc?.querySelector('p')
          if (!doc || !p) continue
          const loaded = [...doc.fonts].some((f) => f.family.replace(/["']/g, '') === name && f.status === 'loaded')
          return { family: getComputedStyle(p).fontFamily, loaded }
        }
        return { family: '', loaded: false }
      }, family)
    // a bundled (OFL) font is loaded inside the book's pages
    await reader.click('.rp-font[data-font="charis"]')
    await expect.poll(async () => (await bodyFont('Folio Charis')).loaded, { timeout: 15_000 }).toBe(true)
    expect((await bodyFont('Folio Charis')).family).toContain('Folio Charis')
    // a Windows font
    await reader.click('.rp-font[data-font="georgia"]')
    await expect.poll(async () => (await bodyFont('Georgia')).family, { timeout: 15_000 }).toMatch(/^Georgia/)
    // the change belongs to this type style only, which is marked as adjusted; Reset removes it
    await expect
      .poll(() => reader.evaluate(async () => (await window.folio.getLibrary()).settings.reader.customizations.book?.fontFamily))
      .toBe('georgia')
    await expect(reader.locator('.type-item[data-type="book"] .type-adjusted')).toBeVisible()
    await expect(reader.locator('.type-item[data-type="classic"] .type-adjusted')).toHaveCount(0)
    await reader.click('.rp-reset')
    await expect
      .poll(() => reader.evaluate(async () => (await window.folio.getLibrary()).settings.reader.customizations.book))
      .toBeUndefined()
    // Esc closes the pane
    await reader.keyboard.press('Escape')
    await expect(reader.locator('.reading-pane')).toHaveCount(0)
    await reader.close()
  })

  test('TXT: converted to chapters', async () => {
    const reader = await openReader(ctx.app, ctx.library, '紅樓夢')
    await waitReady(reader)
    const toc = (await readerState(reader)).toc as { label: string }[]
    expect(toc.length).toBeGreaterThan(100)
    // Project Gutenberg's notice is no chapter of the book's; its licence comes last
    expect(toc[0].label).toMatch(/^第一回/)
    expect(toc[toc.length - 1].label).toBe('The Project Gutenberg License')
    // the book opens at its text the first time, the notice a page back
    const shown = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText() as string)
    await expect.poll(shown).toContain('此開卷第一回也')
    expect(await shown()).not.toContain('Project Gutenberg')
    await reader.keyboard.press('ArrowLeft')
    await expect.poll(shown).toContain('The Project Gutenberg eBook of 紅樓夢')
    expect(await shown()).toContain('*** START OF THE PROJECT GUTENBERG EBOOK 紅樓夢 ***')
    // the last chapter ends with the book, not with the licence
    await reader.click('button[aria-label="目錄"]')
    await reader.click('.toc-row:has-text("第一二零回")')
    await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toMatch(/^第一二零回/)
    const lastChapter = await reader.evaluate(() => {
      const docs = [...document.querySelectorAll('.reader-viewport iframe')].map((f) => (f as HTMLIFrameElement).contentDocument)
      const doc = docs.find((d) => d?.querySelector('h2')?.textContent?.startsWith('第一二零回'))
      return doc?.body.textContent ?? ''
    })
    expect(lastChapter).toContain('休笑世人痴')
    expect(lastChapter).not.toContain('Project Gutenberg')
    await reader.close()
  })

  test('a book opened again is where it was left, when its text turns out to be Simplified', async () => {
    // The text is found to be in Simplified characters a moment after the book opens, which
    // sets the page again in their faces. Before epub.js had told where the page was, that
    // set it at the start of the book, and the place read to was lost.
    const reader = await openReader(ctx.app, ctx.library, '紅樓夢')
    await waitReady(reader)
    await reader.click('button[aria-label="目錄"]')
    await reader.click('.toc-row:has-text("第五十回")')
    await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toMatch(/^第五十回/)
    const saved = (await readerState(reader)).relocation.location
    await reader.close()
    const book = await bookByTitle('紅樓夢')
    await expect.poll(async () => (await ctx.library.evaluate((id) => window.folio.getBookData(id), book.id)).location).toBe(saved)
    const again = await openReader(ctx.app, ctx.library, '紅樓夢')
    await waitReady(again)
    await expect.poll(() => again.evaluate(() => (window as any).__folioReader.useReader.getState().simplifiedBook)).toBe(true)
    await again.waitForTimeout(1000)
    expect((await readerState(again)).relocation.location).toBe(saved)
    await again.close()
  })

  test('Chinese from Project Gutenberg: paragraphs set as a book, chapters found in the text', async () => {
    const reader = await openReader(ctx.app, ctx.library, '西遊記')
    await waitReady(reader)
    // the book's contents list only the licence; the chapters are found in the text
    const labels = async (): Promise<string[]> => ((await readerState(reader)).toc as { label: string }[]).map((t) => t.label)
    await expect.poll(async () => (await labels()).length, { timeout: 30_000 }).toBeGreaterThan(90)
    expect((await labels())[0]).toMatch(/^第一回\s+靈根育孕源流出/)
    await reader.click('button[aria-label="目錄"]')
    await reader.click('.toc-row >> nth=0')
    await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toMatch(/^第一回/)

    // one <p> held two paragraphs (…寒盡不知年。」 then a new line and a two-space indent)
    const paragraphs = await reader.evaluate(() => {
      const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement).contentDocument!
      const ps = [...doc.querySelectorAll('p')]
      const run = ps.find((p) => (p.textContent ?? '').includes('寒盡不知年'))!
      const body = ps.find((p) => (p.textContent ?? '').startsWith('蓋聞天地之數'))!
      const style = doc.defaultView!.getComputedStyle(body)
      return {
        ends: (run.textContent ?? '').trim().slice(-4),
        next: (run.nextElementSibling?.textContent ?? '').trim().slice(0, 4),
        indent: parseFloat(style.textIndent) / parseFloat(style.fontSize),
        gap: parseFloat(style.marginTop) + parseFloat(style.marginBottom),
        heading: doc.querySelector('[data-folio-heading]')?.textContent
      }
    })
    expect(paragraphs.ends).toBe('知年。」')
    expect(paragraphs.next).toBe('一朝天氣')
    // two characters' indent and no space between paragraphs, as a printed Chinese book
    expect(paragraphs.indent).toBeCloseTo(2, 1)
    expect(paragraphs.gap).toBe(0)
    // the heading keeps a gap between the chapter number and its title
    expect(paragraphs.heading).toMatch(/^第一回　/)
    await reader.close()
  })

  test('Chinese in a Latin font: the ellipsis sits in the middle of the line', async () => {
    // where the page's font puts …, measured on a canvas in the chapter (em fractions above
    // the baseline: a Latin ellipsis sits on it, ≈ 0.1; a Chinese one in the middle, ≈ 0.4)
    const ellipsis = (page: Page): Promise<{ family: string; up: number }> =>
      page.evaluate(async () => {
        // (between two layouts there may be no chapter)
        const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement | null)?.contentDocument
        if (!doc?.body || !doc.defaultView) return { family: '', up: 0 }
        const family = doc.defaultView.getComputedStyle(doc.body).fontFamily
        await doc.fonts.load(`100px ${family}`, '…')
        const canvas = doc.createElement('canvas').getContext('2d')!
        canvas.font = `100px ${family}`
        return { family, up: canvas.measureText('…').actualBoundingBoxAscent / 100 }
      })
    const { library } = ctx
    const before = await library.evaluate(async () => (await window.folio.getLibrary()).settings.reader)
    // a Chinese book is offered no Latin type style (1.9), but As published can be set in a Latin font
    const setFont = (fontFamily: string): Promise<unknown> =>
      library.evaluate(
        (f) => window.folio.updateSettings({ reader: { typeStyle: 'book', chineseTypeStyle: 'book', customizations: { book: { fontFamily: f } } } as any }),
        fontFamily
      )
    try {
      const reader = await openReader(ctx.app, library, '西遊記')
      await waitReady(reader)
      // the book's own fonts, else Charis; Georgia (with 新細明體), Palatino (with 標楷體), Inter
      for (const [font, latinFont] of [
        ['original', 'Folio Charis'],
        ['georgia', 'Georgia'],
        ['palatino', 'Palatino Linotype'],
        ['inter', 'Folio Inter']
      ]) {
        await setFont(font)
        await expect.poll(async () => (await ellipsis(reader)).family).toContain(latinFont)
        expect((await ellipsis(reader)).up, font).toBeGreaterThan(0.3)
      }
      await reader.close()
      // an English book keeps the Latin ellipsis
      await setFont('original')
      const alice = await openReader(ctx.app, library, 'Alice')
      await waitReady(alice)
      const latin = await ellipsis(alice)
      expect(latin.family).not.toContain('Punctuation')
      expect(latin.up).toBeLessThan(0.2)
      await alice.close()
    } finally {
      await library.evaluate((r) => window.folio.updateSettings({ reader: r } as any), before)
    }
  })

  test("Georgia sets Chinese in 新細明體, which tells it from 明體's 思源宋體", async () => {
    // 新細明體 comes with Traditional Chinese Windows; without it 書卷 falls back to 思源宋體
    test.skip(!existsSync('C:/Windows/Fonts/mingliu.ttc'), '新細明體 is not installed')
    // the outline of 永 as the page's font draws it, against each font alone
    const glyph = (page: Page, families: string[]): Promise<string[]> =>
      page.evaluate(async (list) => {
        const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement | null)?.contentDocument
        if (!doc?.body || !doc.defaultView) return []
        const page = doc.defaultView.getComputedStyle(doc.body).fontFamily
        const canvas = doc.createElement('canvas').getContext('2d')!
        const out: string[] = []
        for (const family of [page, ...list]) {
          await doc.fonts.load(`100px ${family}`, '永')
          canvas.font = `100px ${family}`
          const m = canvas.measureText('永')
          out.push([m.actualBoundingBoxLeft, m.actualBoundingBoxRight, m.actualBoundingBoxAscent, m.actualBoundingBoxDescent].map(Math.round).join(','))
        }
        return out
      }, families)
    const { library } = ctx
    const before = await library.evaluate(async () => (await window.folio.getLibrary()).settings.reader)
    const setReader = (patch: { typeStyle?: string; chineseTypeStyle?: string | null; fontSize?: number; customizations?: unknown }): Promise<unknown> =>
      library.evaluate((p) => window.folio.updateSettings({ reader: p as any }), patch)
    try {
      const reader = await openReader(ctx.app, library, '西遊記')
      await waitReady(reader)
      const fonts = ['PMingLiU', "'Folio Noto Serif TC'"]
      // (between two layouts there is no page to measure)
      const isMingLiU = async (): Promise<boolean> => { const [page, ming] = await glyph(reader, fonts); return !!page && page === ming }
      const isNoto = async (): Promise<boolean> => { const [page, , serif] = await glyph(reader, fonts); return !!page && page === serif }
      // (書卷 is offered to books in Latin letters since 1.9: a Chinese book takes Georgia as a font of its own)
      await setReader({ typeStyle: 'book', chineseTypeStyle: 'book', customizations: { book: { fontFamily: 'georgia' } }, fontSize: 100 })
      await expect.poll(async () => (await glyph(reader, fonts))[0] ?? '', { timeout: 15_000 }).not.toBe('')
      await expect.poll(isMingLiU).toBe(true)
      const [, mingliu, noto] = await glyph(reader, fonts)
      expect(mingliu).not.toBe(noto)
      // Windows draws 新細明體 from bitmaps at some sizes: 80% is 15 px on a 1× screen. There
      // the page is set at 17 px, drawn from outlines (70% is at 14); on a 1.5× screen (23 px)
      // at its own size.
      const cdp = await reader.context().newCDPSession(reader)
      const screen = (deviceScaleFactor: number): Promise<unknown> =>
        cdp.send('Emulation.setDeviceMetricsOverride', { width: 0, height: 0, deviceScaleFactor, mobile: false })
      const iframe = '.reader-viewport iframe'
      const screenPx = (): Promise<number> =>
        reader.evaluate((sel) => {
          const doc = (document.querySelector(sel) as HTMLIFrameElement | null)?.contentDocument
          return doc?.body ? parseFloat(getComputedStyle(doc.body).fontSize) * devicePixelRatio : 0
        }, iframe)
      // the share of grey among the pixels of Chinese drawn as the page draws it, at its size on
      // this screen: outlines are smoothed, bitmaps two-tone
      const smoothness = (): Promise<number> =>
        reader.evaluate(async (sel) => {
          const doc = (document.querySelector(sel) as HTMLIFrameElement | null)?.contentDocument
          if (!doc?.body || !doc.defaultView) return 0
          const { fontFamily, fontSize } = doc.defaultView.getComputedStyle(doc.body)
          const px = parseFloat(fontSize) * devicePixelRatio
          const text = '永說聞道天'
          await doc.fonts.load(`${px}px ${fontFamily}`, text)
          const canvas = doc.createElement('canvas')
          canvas.width = Math.ceil(px * 6)
          canvas.height = Math.ceil(px * 2)
          const c = canvas.getContext('2d')!
          c.fillStyle = '#fff'
          c.fillRect(0, 0, canvas.width, canvas.height)
          c.fillStyle = '#000'
          c.font = `${px}px ${fontFamily}`
          c.fillText(text, 0, Math.round(px * 1.4))
          const { data } = c.getImageData(0, 0, canvas.width, canvas.height)
          let dark = 0
          let grey = 0
          for (let i = 0; i < data.length; i += 4) {
            if (data[i] < 64) dark++
            else if (data[i] < 200) grey++
          }
          return grey / Math.max(1, grey + dark)
        }, iframe)
      await screen(1)
      await setReader({ fontSize: 80 })
      await expect.poll(screenPx).toBeCloseTo(17)
      await expect.poll(smoothness).toBeGreaterThan(0.25)
      // its characters at 17 px too
      const advance = await reader.evaluate(async (sel) => {
        const doc = (document.querySelector(sel) as HTMLIFrameElement).contentDocument!
        const { fontFamily, fontSize } = doc.defaultView!.getComputedStyle(doc.body)
        const c = doc.createElement('canvas').getContext('2d')!
        c.font = `${parseFloat(fontSize) * devicePixelRatio}px ${fontFamily}`
        return c.measureText('永').width
      }, iframe)
      expect(advance).toBeCloseTo(17, 0)
      expect(await isMingLiU()).toBe(true)
      await screen(1.5)
      await expect.poll(screenPx).toBeCloseTo(23.04)
      await expect.poll(isMingLiU).toBe(true)
      expect(await smoothness()).toBeGreaterThan(0.25)
      await cdp.send('Emulation.clearDeviceMetricsOverride')
      // 明體 keeps 思源宋體
      await setReader({ chineseTypeStyle: 'ming' })
      await expect.poll(isNoto).toBe(true)
      await reader.close()
    } finally {
      await setReader({ typeStyle: before.typeStyle, chineseTypeStyle: before.chineseTypeStyle ?? null, fontSize: before.fontSize, customizations: before.customizations })
    }
  })

  test('Chinese: a Simplified book shown in Traditional, searched in Traditional, highlights kept', async () => {
    const { app, library } = ctx
    await importFixtures(library, ['xiyouji-simplified.epub'])
    const reader = await openReader(app, library, '西游记')
    await waitReady(reader)
    const pageText = (): Promise<string> =>
      reader.evaluate(() =>
        [...document.querySelectorAll('.reader-viewport iframe')].map((f) => (f as HTMLIFrameElement).contentDocument?.body?.textContent ?? '').join('')
      )

    // asked once, under the page: no line of the book lies under the question, and it keeps
    // clear of the page number, in a wide window and in a narrow one
    const prompt = reader.locator('.zh-prompt')
    await expect(prompt).toBeVisible({ timeout: 20_000 })
    const resize = (width: number, height: number): Promise<void> =>
      app.evaluate(
        ({ BrowserWindow }, [w, h]) => {
          const win = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('window=reader'))!
          win.setBounds({ ...win.getBounds(), width: w, height: h })
        },
        [width, height]
      )
    const opened = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('window=reader'))!.getBounds()
    )
    for (const [w, h] of [[1280, 800], [560, 440]]) {
      await resize(w, h)
      await reader.waitForTimeout(1500)
      await expect.poll(() => textUnder(reader, '.zh-prompt'), { timeout: 10_000 }).toEqual([])
      expect(await overlap(reader, '.zh-prompt', '.footer-count')).toBe(false)
      for (const button of await prompt.locator('button').all()) await expect(button).toBeInViewport({ ratio: 1 })
    }
    await resize(opened.width, opened.height)
    await prompt.locator('button:has-text("以繁體顯示")').click()
    await expect(prompt).toHaveCount(0)
    await expect.poll(async () => (await readerState(reader)).data.chinese).toEqual({ traditional: true, asked: true })

    // a search typed in Traditional finds the Simplified text, and the page shows Traditional
    await reader.keyboard.press('Control+f')
    await reader.fill('.search-panel input', '東勝神洲')
    await expect(reader.locator('.result-row').first()).toBeVisible({ timeout: 20_000 })
    await expect(reader.locator('.result-row').first()).toContainText('東勝神洲')
    await reader.locator('.result-row').first().click()
    await reader.keyboard.press('Escape')
    await expect.poll(pageText, { timeout: 15_000 }).toContain('東勝神洲')
    expect(await pageText()).not.toContain('东胜神洲')

    // a highlight made on the Traditional page stays on the same words in Simplified
    await selectWords(reader, () => {
      for (const iframe of document.querySelectorAll('.reader-viewport iframe')) {
        const doc = (iframe as HTMLIFrameElement).contentDocument
        const win = (iframe as HTMLIFrameElement).contentWindow
        if (!doc || !win) continue
        const fr = iframe.getBoundingClientRect()
        const p = [...doc.querySelectorAll('p')].find((el) => {
          const r = el.getBoundingClientRect()
          return (el.textContent ?? '').includes('東勝神洲') && fr.left + r.left >= 0 && fr.left + r.left < window.innerWidth
        })
        const node = p && doc.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode()
        if (!node) continue
        const start = node.textContent!.indexOf('東勝神洲')
        if (start < 0) continue
        const range = doc.createRange()
        range.setStart(node, start)
        range.setEnd(node, start + 4)
        return range
      }
      return null
    })
    await reader.click('.sel-color >> nth=0')
    await expect.poll(async () => (await readerState(reader)).data.annotations.map((a: any) => a.text)).toEqual(['東勝神洲'])

    // the book's author is in the characters of the page too, as its title is: on a quote card,
    // over its contents, and in its exported notes
    const { id, author } = await bookByTitle('西游记')
    await library.evaluate((book) => window.folio.updateBook(book, { author: '吴承恩' }), id)
    await reader.evaluate(() => (window as any).__folioReader.useReader.setState({ cardDraft: { id: 1, quote: '東勝神洲' } }))
    await expect(reader.locator('.card-dialog .qc-head')).toHaveText('《西遊記》　吳承恩')
    await reader.keyboard.press('Escape')
    await reader.click('button[aria-label="目錄"]')
    await expect(reader.locator('.panel-book')).toHaveText('西遊記吳承恩')
    await reader.keyboard.press('Escape')
    await reader.locator('.tb-btn[aria-label="筆記與書籤"]').click()
    await reader.locator('.notes-export').click()
    await reader.locator('[role=menuitem]', { hasText: '複製為純文字' }).click()
    await expect.poll(() => app.evaluate(() => (globalThis as { __pagewellClipboard?: string }).__pagewellClipboard)).toContain('西遊記\n吳承恩')
    await reader.locator('.tb-btn[aria-label="筆記與書籤"]').click()
    await library.evaluate(([book, was]) => window.folio.updateBook(book, { author: was }), [id, author] as const)

    await reader.click('button[aria-label="閱讀設定"]')
    const pane = reader.locator('.reading-pane')
    await expect(pane.locator('.rp-chinese')).toBeVisible()
    await pane.locator('.rp-chinese .rp-toggle:has-text("以繁體顯示") button').click()
    await expect.poll(pageText, { timeout: 15_000 }).toContain('东胜神洲')
    const marked = (): Promise<string> =>
      reader.evaluate(() => {
        const s = (window as any).__folioReader.useReader.getState()
        const a = s.data.annotations[0]
        for (const iframe of document.querySelectorAll('.reader-viewport iframe')) {
          const contents = (window as any).__folioReader.getEngine().rendition.getContents().find((c: any) => c.document === (iframe as HTMLIFrameElement).contentDocument)
          if (!contents) continue
          try {
            return contents.range(a.cfi).toString()
          } catch {
            // not in this section
          }
        }
        return ''
      })
    await expect.poll(marked).toBe('东胜神洲')

    // the space between Chinese and Latin text can be turned off
    const spacing = (): Promise<string> =>
      reader.evaluate(() => {
        // the page may be re-rendering for a moment
        const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement | null)?.contentDocument
        const root = doc?.documentElement
        return root ? getComputedStyle(root).getPropertyValue('text-autospace') : ''
      })
    await expect.poll(spacing).toBe('normal')
    await pane.locator('.rp-chinese .rp-toggle:has-text("中英文間距") button').click()
    await expect.poll(spacing).toBe('no-autospace')
    await pane.locator('.rp-chinese .rp-toggle:has-text("中英文間距") button').click()

    // vertical text: set in vertical lines, pages turn right to left, the highlight stays
    await pane.locator('.rp-chinese .rp-toggle:has-text("直排") button').click()
    const writingMode = (): Promise<string> =>
      reader.evaluate(() => {
        const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement | null)?.contentDocument
        // the page may be re-rendering for a moment
        const root = doc?.documentElement
        return root ? getComputedStyle(root).writingMode : ''
      })
    await expect.poll(writingMode, { timeout: 15_000 }).toBe('vertical-rl')
    await expect(pane.locator('.segmented-pivot[aria-label="捲動方式"]')).toHaveCount(0)
    await expect.poll(marked, { timeout: 15_000 }).toBe('东胜神洲')
    await reader.keyboard.press('Escape')
    const before = await pageStill(reader)
    await reader.keyboard.press('ArrowLeft')
    await expect.poll(async () => (await readerState(reader)).relocation.location).not.toBe(before)
    const after = await pageStill(reader)
    // the left arrow went forward (page numbers can be refined meanwhile, so compare places)
    expect(await reader.evaluate(([a, b]) => (window as any).__folioReader.getEngine().cfiHelper.compare(a, b), [after, before])).toBe(1)
    await reader.keyboard.press('ArrowRight')
    await expect.poll(async () => (await readerState(reader)).relocation.location).toBe(before)

    // once the window has changed size, a jump within the file shown lands on a page, not
    // across the end of one and the top of the next (epub.js then lined vertical pages up
    // by their width)
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))!
      const bounds = win.getBounds()
      win.setBounds({ ...bounds, width: bounds.width - 80 })
    })
    await reader.waitForTimeout(1500)
    const resized = await pageStill(reader)
    await reader.click('button[aria-label="目錄"]')
    await reader.click('.toc-row >> nth=1')
    await expect.poll(async () => (await readerState(reader)).relocation.location).not.toBe(resized)
    await pageStill(reader)
    const page = await reader.evaluate(() => {
      const manager = (window as any).__folioReader.getEngine().rendition.manager
      return { top: manager.container.scrollTop as number, height: manager.layout.height as number }
    })
    expect(page.top).toBeGreaterThan(page.height)
    const off = page.top % page.height
    expect(Math.min(off, page.height - off)).toBeLessThan(1)
    await reader.close()
  })

  test('Quote card: a passage made into an image, copied and saved at the card size', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    await selectWords(reader, () => {
      for (const iframe of document.querySelectorAll('.reader-viewport iframe')) {
        const doc = (iframe as HTMLIFrameElement).contentDocument
        const win = (iframe as HTMLIFrameElement).contentWindow
        if (!doc || !win) continue
        const fr = iframe.getBoundingClientRect()
        const p = [...doc.querySelectorAll('p')].find((el) => {
          const r = el.getBoundingClientRect()
          return (el.textContent ?? '').length > 80 && fr.left + r.left >= 0 && fr.left + r.left < window.innerWidth
        })
        const node = p && doc.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode()
        if (!node) continue
        const range = doc.createRange()
        range.setStart(node, 0)
        range.setEnd(node, Math.min(60, node.textContent!.length))
        return range
      }
      return null
    })
    await reader.click('.sel-actions button:has-text("做成卡片")')
    const dialog = reader.locator('.card-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.qc-quote')).not.toBeEmpty()
    // a quote without Chinese has no vertical option
    await expect(dialog.locator('[role="radio"][aria-label="直排"]')).toHaveCount(0)
    await dialog.locator('[role="radio"][aria-label="方形 1:1"]').click()

    await dialog.locator('button:has-text("複製圖片")').click()
    await expect(reader.locator('.toast:has-text("已複製圖片")')).toBeVisible({ timeout: 20_000 })
    const copied = await app.evaluate(async ({ clipboard, nativeImage }) => {
      // an off-screen test run keeps the image out of the PC's clipboard
      const held = (globalThis as { __pagewellCard?: Buffer }).__pagewellCard
      if (held) return nativeImage.createFromBuffer(held).getSize()
      for (const item of await clipboard.read()) {
        if (!item.types.includes('image/png')) continue
        const blob = (await item.getType('image/png')) as Blob
        return nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer())).getSize()
      }
      return null
    })
    expect(copied).toEqual({ width: 1080, height: 1080 })

    const file = join(mkdtempSync(join(tmpdir(), 'pagewell-card-')), 'card.png')
    await app.evaluate((_electron, path) => {
      process.env.PAGEWELL_CARD_SAVE_PATH = path
    }, file)
    await dialog.locator('[role="radio"][aria-label="貼文 4:5"]').click()
    await dialog.locator('button:has-text("另存圖片")').click()
    await expect(reader.locator('.toast:has-text("已儲存圖片")')).toBeVisible({ timeout: 20_000 })
    const png = readFileSync(file)
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1080, 1350])

    await reader.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await reader.close()
  })

  test('Reading review: the year as a colophon, a calendar and the books finished, as an image', async () => {
    const { app, library } = ctx
    const alice = await bookByTitle('Alice')
    // twenty minutes of Alice today, and Alice finished today
    await library.evaluate((id) => window.folio.addReadingTime(1200, id), alice.id)
    await library.evaluate((id) => window.folio.updateBook(id, { finished: true, finishedAt: Date.now() }), alice.id)
    await library.click('.nav-item:has-text("首頁")')
    await library.click('[data-testid="open-review"]')
    const dialog = library.locator('.review-dialog')
    await expect(dialog).toBeVisible()
    const colophon = dialog.locator('.rc-colophon')
    await expect(colophon).toContainText('閱讀')
    await expect(colophon).toContainText('讀畢一冊')
    await expect(colophon).toContainText("最久《Alice's Adventures in Wonderland》")

    await dialog.locator('.review-tabs [role="radio"]:has-text("日曆")').click()
    await expect(dialog.locator('.rc-date.read').first()).toBeVisible()
    await dialog.locator('.review-tabs [role="radio"]:has-text("讀完的書")').click()
    await expect(dialog.locator('.rc-contents .ledger-main').first()).toContainText('Alice')

    // a month: the calendar is a month with dates
    await dialog.locator('.review-tabs [role="radio"]', { hasText: /^月$/ }).click()
    await dialog.locator('.review-tabs [role="radio"]:has-text("日曆")').click()
    await expect(dialog.locator('.rc-date.read')).toHaveCount(1)

    await dialog.locator('button:has-text("複製圖片")').click()
    await expect(library.locator('.toast:has-text("已複製圖片")')).toBeVisible({ timeout: 20_000 })
    const copied = await app.evaluate(async ({ clipboard, nativeImage }) => {
      const held = (globalThis as { __pagewellCard?: Buffer }).__pagewellCard
      if (held) return nativeImage.createFromBuffer(held).getSize()
      for (const item of await clipboard.read()) {
        if (!item.types.includes('image/png')) continue
        const blob = (await item.getType('image/png')) as Blob
        return nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer())).getSize()
      }
      return null
    })
    expect(copied).toEqual({ width: 1080, height: 1350 })
    await library.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  })

  test('简体中文: the interface, a Traditional book shown in Simplified, the review in Simplified', async () => {
    const { app, library } = ctx
    await library.keyboard.press('Control+,')
    await library.locator('select[aria-label="語言"]').selectOption('zh-CN')
    await expect(library.locator('.app-titlebar-brand')).toHaveText('页页')
    await expect(library.locator('select[aria-label="语言"]')).toBeVisible()
    expect(await library.evaluate(() => document.documentElement.lang)).toBe('zh-Hans')
    expect(await library.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--font-ui'))).toContain('Microsoft YaHei UI')
    await library.click('nav >> text="全部"')
    await expect(library.locator('.nav-item:has-text("首页")')).toBeVisible()
    const { typeStyle, chineseTypeStyle } = (await library.evaluate(() => window.folio.getLibrary())).settings.reader
    await library.evaluate(() => window.folio.updateSettings({ reader: { typeStyle: 'ming', chineseTypeStyle: 'ming' } } as never))

    // a Traditional book is offered in Simplified, once
    const reader = await openReader(app, library, '西遊記')
    await waitReady(reader)
    const prompt = reader.locator('.zh-prompt')
    await expect(prompt).toContainText('这本书是繁体中文', { timeout: 20_000 })
    await prompt.locator('button:has-text("以简体显示")').click()
    await expect(prompt).toHaveCount(0)
    await expect.poll(async () => (await readerState(reader)).data.chinese).toEqual({ simplified: true, asked: true })
    // set in the Simplified face of 思源宋體, the page marked as Simplified
    await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.getEngine().fontStack)).toContain('Folio Noto Serif SC')

    // a search typed in Simplified finds the Traditional text, and the page shows Simplified
    const pageText = (): Promise<string> =>
      reader.evaluate(() =>
        [...document.querySelectorAll('.reader-viewport iframe')].map((f) => (f as HTMLIFrameElement).contentDocument?.body?.textContent ?? '').join('')
      )
    await reader.keyboard.press('Control+f')
    await reader.fill('.search-panel input', '东胜神洲')
    await expect(reader.locator('.result-row').first()).toBeVisible({ timeout: 20_000 })
    await reader.locator('.result-row').first().click()
    await reader.keyboard.press('Escape')
    await expect.poll(pageText, { timeout: 15_000 }).toContain('东胜神洲')
    expect(await pageText()).not.toContain('東勝神洲')
    // with the quotation marks of a mainland edition
    expect(await pageText()).toContain('“')
    expect(await pageText()).not.toContain('「')
    expect(
      await reader.evaluate(() =>
        [...document.querySelectorAll('.reader-viewport iframe')].map((f) => (f as HTMLIFrameElement).contentDocument?.documentElement.lang)
      )
    ).toContain('zh-Hans')

    // Reading settings: the Simplified option, and the fonts by the faces they set
    await reader.click('button[aria-label="阅读设置"]')
    const pane = reader.locator('.reading-pane')
    await expect(pane.locator('.rp-chinese .rp-toggle:has-text("以简体显示")')).toBeVisible()
    await expect(pane.locator('.rp-chinese .rp-toggle:has-text("大陆用语")')).toBeVisible()
    await pane.locator('button:has-text("更多文字设置")').click()
    await expect(pane.locator('.rp-font[data-font="mingliu"]')).toHaveText('宋体')
    await expect(pane.locator('.rp-font[data-font="kai"]')).toHaveText('楷体')
    await reader.close()

    // the reading review in Simplified
    await library.click('.nav-item:has-text("首页")')
    await library.click('[data-testid="open-review"]')
    const dialog = library.locator('.review-dialog')
    await expect(dialog).toBeVisible()
    await expect(dialog.locator('.rc-title')).toContainText('阅读录')
    const colophon = dialog.locator('.rc-colophon')
    await expect(colophon).toContainText('读毕一册')
    await expect(colophon).toContainText('开卷')
    await expect(dialog.locator('.card.rc')).toHaveAttribute('lang', 'zh-Hans')
    await library.keyboard.press('Escape')

    await library.evaluate(
      ([style, chinese]) => window.folio.updateSettings({ language: 'zh-TW', reader: { typeStyle: style, chineseTypeStyle: chinese ?? null } } as never),
      [typeStyle, chineseTypeStyle] as const
    )
    await expect(library.locator('.app-titlebar-brand')).toHaveText('頁頁')
  })
})

test.describe.serial('Pagewell chapters in one file', () => {
  // Project Gutenberg's longer books put several chapters in one file, each starting at an
  // anchor; the footer, the pages left and the contents have to tell them apart
  test('the footer names the chapter a page is in, and the contents give each its own page', async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['alice-one-file.epub'])
      const reader = await openReader(app, library, 'Alice in One File')
      await waitReady(reader)
      const pages = async (): Promise<number[]> => ((await readerState(reader)).toc as { page?: number }[]).map((t) => t.page ?? 0)
      await expect.poll(async () => new Set(await pages()).size, { timeout: 30_000 }).toBe(3)
      const [first, second, third] = await pages()
      expect(first).toBeLessThan(second)
      expect(second).toBeLessThan(third)

      await reader.click('button[aria-label="目錄"]')
      await reader.click('.toc-row >> nth=1')
      await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toMatch(/^CHAPTER II\. /)
      // counted up to where chapter III starts, not to the end of the file
      const { relocation: atSecond, toc } = await readerState(reader)
      expect(atSecond.pagesLeftInChapter).toBe(toc[2].page - 1 - (atSecond.pageRight ?? atSecond.pageLeft))
      expect(atSecond.pagesLeftInChapter).toBeGreaterThan(0)
      // ...where it is set, not where its share of the file's text would put it: the contents
      // name the page the chapter just gone to starts on
      expect([atSecond.pageLeft, atSecond.pageRight]).toContain(toc[1].page)

      // a picture that loads late moves the chapters after it: their starts are measured again
      // where the page shows them (a tall block, put in before chapter III, stands in for it)
      const chapterIII = toc[2] as { page: number; target: string }
      await reader.evaluate((id) => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const anchor = frame.contentDocument?.getElementById(id)
          if (!anchor) continue
          const block = anchor.ownerDocument.createElement('div')
          block.style.height = `${3 * window.innerHeight}px`
          anchor.before(block)
          return
        }
      }, chapterIII.target.split('#')[1])
      await reader.keyboard.press('ArrowRight')
      await expect.poll(async () => (await readerState(reader)).toc[2].page, { timeout: 15_000 }).toBeGreaterThan(chapterIII.page)
      await reader.click('button[aria-label="目錄"]')
      await reader.click('.toc-row >> nth=2')
      await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toMatch(/^CHAPTER III\. /)
      const { relocation: atThird, toc: tocNow } = await readerState(reader)
      expect([atThird.pageLeft, atThird.pageRight]).toContain(tocNow[2].page)

      await reader.click('button[aria-label="目錄"]')
      await reader.click('.toc-row >> nth=0')
      await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toMatch(/^CHAPTER I\. /)
      await reader.keyboard.press('ArrowRight')
      await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toMatch(/^CHAPTER I\. /)

      // A start the page shown missed (here, one forgotten while another file is in view) is
      // looked for again by the count in the background: till then the contents name no page
      // for it, not one reckoned from its share of the text
      await reader.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(1))
      await expect.poll(async () => (await readerState(reader)).relocation.location).toMatch(/^epubcfi\(\/6\/4!/)
      const measuredII = (await readerState(reader)).toc[1].page
      await reader.evaluate(() => {
        const engine = (window as any).__folioReader.getEngine()
        const entry = engine.flatToc.find((e: any) => e.cfi && /^CHAPTER II\. /.test(e.item.label))
        engine.chapterStarts.delete(entry.cfi)
        engine.chapterStartsVersion++
      })
      await reader.keyboard.press('ArrowLeft')
      await expect.poll(async () => (await readerState(reader)).toc[1].page ?? null).toBeNull()
      await expect.poll(async () => (await readerState(reader)).toc[1].page, { timeout: 30_000 }).toBe(measuredII)
      expect((await readerState(reader)).relocation.location).toMatch(/^epubcfi\(\/6\/4!/)

      // From the licence, a jump loads the chapters' file afresh, and its fonts arrive after
      // the first layout: the page still has to be the one with chapter III's heading. The
      // faces are declared in a stylesheet the page's style imports; on a slow PC it comes
      // after the text is first laid out, so here it is held back on purpose.
      await app.evaluate(({ session }) => {
        session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
          if (/\/fonts\/folio-fonts[\w-]*\.css/.test(details.url)) setTimeout(() => callback({}), 300)
          else callback({})
        })
      })
      // ...asked for by each chapter, not taken from the cache
      const cdp = await reader.context().newCDPSession(reader)
      await cdp.send('Network.enable')
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
      await reader.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(1))
      // the licence, the book's second file
      await expect.poll(async () => (await readerState(reader)).relocation.location).toMatch(/^epubcfi\(\/6\/4!/)
      await reader.click('button[aria-label="目錄"]')
      await reader.click('.toc-row >> nth=2')
      await expect.poll(async () => (await readerState(reader)).relocation.location).toMatch(/^epubcfi\(\/6\/2!/)
      await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toMatch(/^CHAPTER III\. /)
      // ...and stays there once the text is set in its font
      await expect
        .poll(() =>
          reader.evaluate(() => {
            const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement).contentDocument!
            return [...(doc.fonts as unknown as Iterable<FontFace>)].some((f) => f.family === 'Folio Charis' && f.status === 'loaded') && doc.fonts.status === 'loaded'
          })
        )
        .toBe(true)
      await reader.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
      expect((await readerState(reader)).relocation.chapterLabel).toMatch(/^CHAPTER III\. /)
      const heading = await reader.evaluate(() => {
        const frame = document.querySelector('.reader-viewport iframe') as HTMLIFrameElement
        const viewport = (document.querySelector('.reader-viewport') as HTMLElement).getBoundingClientRect()
        const at = frame.contentDocument!.getElementById('chap03')!.getBoundingClientRect()
        return { x: frame.getBoundingClientRect().left + at.left - viewport.left, width: viewport.width }
      })
      expect(heading.x).toBeGreaterThanOrEqual(0)
      expect(heading.x).toBeLessThan(heading.width)
      await reader.close()
    } finally {
      await app.close()
    }
  })
})

test.describe.serial('Pagewell chapters found in a text', () => {
  // Project Gutenberg's classics made from plain text list only their licence in their
  // contents, and some run a chapter's heading on after the end of the one before
  // (封神演義, 儒林外史): the contents are found in the text, which the page keeps as it is
  test('a Chinese book from Project Gutenberg with a cover of its own opens at its first chapter, its chapters found in its text', async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['xiyouji-own-cover.epub'])
      const reader = await openReader(app, library, '西遊記')
      await waitReady(reader)
      const shown = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText() as string)
      // past its cover, Project Gutenberg's notice and its title page in English
      await expect.poll(shown).toContain('靈根育孕源流出')
      expect(await shown()).not.toMatch(/Xi You Ji|Project Gutenberg/)

      const toc = async (): Promise<{ label: string; target: string; page?: number }[]> => (await readerState(reader)).toc
      await expect.poll(async () => (await toc()).filter((t) => /^第.+回 /.test(t.label)).length, { timeout: 30_000 }).toBeGreaterThanOrEqual(18)
      const labels = (await toc()).map((t) => t.label)
      expect(labels[0]).toBe('Xi You Ji')
      expect(labels.slice(1, 3)).toEqual(['第一回 靈根育孕源流出 心性修持大道生', '第二回 悟徹菩提真妙理 斷魔歸本合元神'])
      expect(labels.at(-1)).toBe('THE FULL PROJECT GUTENBERG™ LICENSE')

      // a chapter gone to from the contents is on the page shown, which names the page the
      // contents give it; its heading is still the end of the chapter before's paragraph
      const fifth = (await toc()).findIndex((t) => t.label.startsWith('第五回'))
      await expect.poll(async () => (await toc())[fifth].page ?? 0, { timeout: 30_000 }).toBeGreaterThan(0)
      await reader.click('button[aria-label="目錄"]')
      await reader.click(`.toc-row >> nth=${fifth}`)
      await expect.poll(shown).toContain('第五回')
      const { relocation, toc: now } = await readerState(reader)
      expect([relocation.pageLeft, relocation.pageRight]).toContain(now[fifth].page)
      const heading = await reader.evaluate(() => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const p = [...(frame.contentDocument?.querySelectorAll('p') ?? [])].find((el) => el.textContent?.includes('第五回'))
          if (p) return { marked: p.hasAttribute('data-folio-heading'), before: p.textContent!.split('第五回')[0].trim().slice(-7) }
        }
        return null
      })
      expect(heading).toEqual({ marked: false, before: '且聽下回分解。' })
      await reader.close()
    } finally {
      await app.close()
    }
  })

  test("lists a book's own contents entries once, not again from its headings", async () => {
    // 第一部 and 第二部 are in the book's own contents (one at its heading, one at its file) and
    // are headings in its text: the chapters found there come between them, each part once
    const prose = '話說那人走到門前，看了一看，便回身去了。眾人都不知他的來歷，只得各自散了。'
    const part = (title: string, chapters: string[]): string =>
      `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" lang="zh-Hant"><head><title>${title}</title></head><body>` +
      `<h1 id="part">${title}</h1>${chapters.map((c) => `<h2>${c}</h2><p>${prose}</p><p>${prose}</p>`).join('')}</body></html>`
    const zip = new JSZip()
    zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
    zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
    zip.file(
      'OEBPS/content.opf',
      '<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">parts-twice</dc:identifier><dc:title>兩部之書</dc:title><dc:language>zh-TW</dc:language></metadata>' +
        '<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="p1" href="part1.xhtml" media-type="application/xhtml+xml"/><item id="p2" href="part2.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="p1"/><itemref idref="p2"/></spine></package>'
    )
    zip.file(
      'OEBPS/nav.xhtml',
      '<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目錄</title></head><body><nav epub:type="toc"><ol><li><a href="part1.xhtml#part">第一部</a></li><li><a href="part2.xhtml">第二部</a></li></ol></nav></body></html>'
    )
    zip.file('OEBPS/part1.xhtml', part('第一部', ['第一章 甲', '第二章 乙']))
    zip.file('OEBPS/part2.xhtml', part('第二部', ['第三章 丙', '第四章 丁']))
    const file = join(mkdtempSync(join(tmpdir(), 'pagewell-e2e-parts-')), 'parts.epub')
    writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
    const { app, library } = await launchApp()
    try {
      await library.evaluate((p) => window.folio.importFiles([p]), file)
      await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.some((b) => b.title === '兩部之書' && b.metadataReady))).toBe(true)
      const reader = await openReader(app, library, '兩部之書')
      await waitReady(reader)
      const labels = async (): Promise<string[]> => ((await readerState(reader)).toc as { label: string }[]).map((t) => t.label)
      await expect.poll(async () => (await labels()).length, { timeout: 30_000 }).toBeGreaterThan(2)
      expect(await labels()).toEqual(['第一部', '第一章 甲', '第二章 乙', '第二部', '第三章 丙', '第四章 丁'])
      await reader.close()
    } finally {
      await app.close()
    }
  })

  test('one whose next file after the cover has no notice opens at that file', async () => {
    // the text skips to the file after only past Project Gutenberg's notice; here the file after
    // the cover is a title page in Chinese, and the book opens there
    const zip = await JSZip.loadAsync(readFileSync(join(FIXTURES, 'xiyouji-own-cover.epub')))
    const page = await zip.file('OEBPS/title.xhtml')!.async('string')
    const body = page.indexOf('<body')
    zip.file('OEBPS/title.xhtml', `${page.slice(0, page.indexOf('>', body) + 1)}<p>西遊記</p><p>吳承恩　著</p></body></html>`)
    const opf = await zip.file('OEBPS/content.opf')!.async('string')
    zip.file('OEBPS/content.opf', opf.replace(/<dc:title>[^<]*</, '<dc:title>西遊記（題頁）<'))
    const file = join(mkdtempSync(join(tmpdir(), 'pagewell-e2e-title-page-')), 'title-page.epub')
    writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
    const { app, library } = await launchApp()
    try {
      await library.evaluate((p) => window.folio.importFiles([p]), file)
      await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.some((b) => b.title === '西遊記（題頁）' && b.metadataReady))).toBe(true)
      const reader = await openReader(app, library, '西遊記（題頁）')
      await waitReady(reader)
      const shown = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText() as string)
      await expect.poll(shown).toContain('吳承恩')
      expect(await shown()).not.toContain('靈根育孕源流出')
      await reader.close()
    } finally {
      await app.close()
    }
  })
})

test.describe.serial('Pagewell pictures', () => {
  // Project Gutenberg gives a figure a width (<div class="figcenter" style="width: 550px">);
  // narrower than the column and centred, its picture used to run on into the next page
  test('a picture keeps to a figure the book gives a width', async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['alice.epub'])
      const reader = await openReader(app, library, 'Alice')
      await waitReady(reader)
      // a page of text (the book opens on its cover, a page that is one picture)
      await reader.click('button[aria-label="目錄"]')
      await reader.click('.toc-row:has-text("CHAPTER I.")')
      await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toMatch(/^CHAPTER I\./)
      const edges = await reader.evaluate(() => {
        // the chapter shown, as epub.js laid it out (with its cap on pictures)
        const manager = (window as any).__folioReader.getEngine().rendition.manager
        const doc = manager.views.first().document as Document
        const column = manager.layout.columnWidth as number
        const figure = doc.createElement('div')
        figure.setAttribute('style', `width: ${Math.round(column) - 120}px; margin: 0 auto; text-align: center`)
        const picture = doc.createElement('img')
        picture.src = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="500"/>')}`
        figure.appendChild(picture)
        doc.body.insertBefore(figure, doc.body.firstChild)
        return new Promise<{ figure: number; picture: number; width: number }>((done) =>
          picture.addEventListener('load', () =>
            done({ figure: figure.getBoundingClientRect().right, picture: picture.getBoundingClientRect().right, width: picture.getBoundingClientRect().width })
          )
        )
      })
      expect(edges.width).toBeGreaterThan(100)
      expect(edges.picture).toBeLessThanOrEqual(edges.figure + 0.5)
      await reader.close()
    } finally {
      await app.close()
    }
  })

  // Project Gutenberg's large first letter: <span class="letra"> floated at 250%, with no
  // line height of its own, was a line box taller than the letter and held one line too many
  test("a chapter's large first letter takes the lines beside it and no more", async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['alice.epub'])
      const reader = await openReader(app, library, 'Alice')
      await waitReady(reader)
      await reader.click('button[aria-label="目錄"]')
      await reader.click('.toc-row:has-text("CHAPTER I.")')
      await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toMatch(/^CHAPTER I\./)
      const lines = await reader.evaluate(() => {
        const doc = (window as any).__folioReader.getEngine().rendition.manager.views.first().document as Document
        const p = doc.createElement('p')
        p.setAttribute('style', 'text-indent: 0')
        const letter = doc.createElement('span')
        letter.setAttribute('style', 'float: left; font-size: 250%; margin-top: -1%')
        letter.textContent = 'I'
        const text = doc.createTextNode(
          'T is a truth universally acknowledged, that a single man in possession of a good fortune must be in want of a wife. ' +
            'However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed.'
        )
        p.append(letter, text)
        doc.body.insertBefore(p, doc.body.firstChild)
        const range = doc.createRange()
        range.selectNodeContents(text)
        // the left edge of each line of the text, top to bottom
        const starts = new Map<number, number>()
        for (const rect of range.getClientRects()) {
          const top = Math.round(rect.top)
          starts.set(top, Math.min(starts.get(top) ?? Infinity, rect.left))
        }
        return { paragraph: p.getBoundingClientRect().left, starts: [...starts.entries()].sort((a, b) => a[0] - b[0]).map((e) => e[1]) }
      })
      // two lines beside the letter, the third at the margin
      expect(lines.starts[1]).toBeGreaterThan(lines.paragraph + 10)
      expect(lines.starts[2]).toBeLessThan(lines.paragraph + 1)
      await reader.close()
    } finally {
      await app.close()
    }
  })

  // Project Gutenberg's illustrations are drawn in black ink on white paper, which made a
  // white box on a tinted page
  test('a picture in one ink takes the paper of a light page; a colour picture and a dark page keep theirs', async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['pictures.epub'])
      await library.evaluate(() => window.folio.updateSettings({ reader: { paper: 'rice', background: 'light' } as any }))
      const reader = await openReader(app, library, 'Alice with Pictures')
      await waitReady(reader)
      // where on the page a picture's corner is (a little inside it, where its own paper is),
      // or its centre (in the drawing, ink), and whether the page shows it
      const place = (id: string, centre = false): Promise<{ x: number; y: number; shown: boolean }> =>
        reader.evaluate(
          ([pictureId, middle]) => {
            const frame = document.querySelector('.reader-viewport iframe') as HTMLIFrameElement | null
            const picture = frame?.contentDocument?.getElementById(pictureId as string)
            if (!frame || !picture) return { x: 0, y: 0, shown: false }
            const f = frame.getBoundingClientRect()
            const r = picture.getBoundingClientRect()
            return {
              x: Math.floor(f.left + r.left + (middle ? r.width / 2 : 6)),
              y: Math.floor(f.top + r.top + (middle ? r.height / 2 : 6)),
              shown:
                r.width > 100 && f.left + r.left >= 0 && f.left + r.right <= innerWidth && f.top + r.top >= 0 && f.top + r.bottom <= innerHeight
            }
          },
          [id, centre]
        )
      // A paper whose page is restyled and its fonts loaded again: a page turned before then
      // is placed in the text as laid out without them
      const paper = async (background: 'light' | 'dark'): Promise<void> => {
        await library.evaluate((b) => window.folio.updateSettings({ reader: { background: b } as any }), background)
        await expect
          .poll(() =>
            reader.evaluate(async (dark) => {
              const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement | null)?.contentDocument
              const style = doc?.getElementById('folio-reader-style') as HTMLStyleElement | null
              const rules = style?.sheet ? Array.from(style.sheet.cssRules) : []
              // CSSRule.IMPORT_RULE: the bundled fonts' stylesheet
              const imported = rules.length > 0 && rules.every((r) => r.type !== 3 || !!(r as CSSImportRule).styleSheet)
              if (!doc || !imported || style!.textContent!.includes('data-folio-ink') === dark) return false
              await doc.fonts.ready
              return true
            }, background === 'dark')
          )
          .toBe(true)
      }
      // the page a picture is on: a smaller window (as on CI) sets the two on different pages
      const turnTo = async (id: string): Promise<void> => {
        await reader.evaluate(async (pictureId) => {
          const rendition = (window as any).__folioReader.getEngine().rendition
          const view = rendition.manager.views.first()
          await rendition.display(view.section.cfiFromElement(view.document.getElementById(pictureId)))
        }, id)
        // ...and stays there (the page settles once its fonts are in)
        let last = ''
        await expect
          .poll(
            async () => {
              const now = JSON.stringify(await place(id))
              const settled = now === last && JSON.parse(now).shown
              last = now
              return settled
            },
            { message: `${id} is on the page`, intervals: [300] }
          )
          .toBe(true)
      }
      // what the page shows there
      const colourAt = async (id: string, centre = false): Promise<number[]> => {
        const at = await place(id, centre)
        const png = await reader.screenshot({ clip: { x: at.x, y: at.y, width: 2, height: 2 } })
        return app.evaluate(({ nativeImage }, data) => {
          const bgra = nativeImage.createFromBuffer(Buffer.from(data, 'base64')).toBitmap()
          return [bgra[2], bgra[1], bgra[0]]
        }, png.toString('base64'))
      }
      // rice paper is #f6f3ea, with fibres: the drawing's white is gone...
      await turnTo('drawing')
      await expect.poll(async () => (await colourAt('drawing'))[2], { timeout: 15_000 }).toBeLessThan(242)
      // ...and its black is the text's ink on this paper, #2c2a26, not a harsher black
      const ink = await colourAt('drawing', true)
      expect(Math.max(...ink.map((c, i) => Math.abs(c - [0x2c, 0x2a, 0x26][i])))).toBeLessThan(16)
      // the colour picture's white stays
      await turnTo('colour')
      expect(await colourAt('colour')).toEqual([255, 255, 255])
      // a dark paper keeps the picture (dimmed a little, as every picture there)
      await paper('dark')
      await turnTo('drawing')
      await expect.poll(async () => (await colourAt('drawing'))[0], { timeout: 15_000 }).toBeGreaterThan(190)
      // and a light one takes its paper again
      await paper('light')
      await turnTo('drawing')
      await expect.poll(async () => (await colourAt('drawing'))[2], { timeout: 15_000 }).toBeLessThan(242)
      await reader.close()
    } finally {
      await app.close()
    }
  })
})

test.describe.serial('Pagewell books as publishers make them', () => {
  // Standard Ebooks keeps the heading of its imprint for screen readers and moves it off the
  // page (position: absolute; left: -999em). epub.js measured the chapter out to it: the
  // imprint was followed by some fifty blank pages
  test('a heading moved off the page adds no blank pages', async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['published.epub'])
      const reader = await openReader(app, library, 'Alice as Published')
      await waitReady(reader)
      await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toBe('Imprint')
      const shown = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText() as string)
      await expect.poll(shown).toContain("made for Pagewell's tests")
      // the imprint is one page: the next is the chapter, with its text on it
      await reader.keyboard.press('ArrowRight')
      await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toMatch(/^CHAPTER I\./)
      await expect.poll(shown).toContain('Alice was beginning to get very tired')
      await reader.close()
    } finally {
      await app.close()
    }
  })

  // A link to a footnote or an endnote used to leave the page for the note, with no way
  // back but the note's own link
  test('a note opens at its mark; other links go where they point, with a way back', async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['published.epub'])
      const reader = await openReader(app, library, 'Alice as Published')
      await waitReady(reader)
      const chapter = async (): Promise<string> => (await readerState(reader)).relocation.chapterLabel ?? ''
      const goTo = (target: string): Promise<void> => reader.evaluate((t) => (window as any).__folioReader.getEngine().goTo(t), target)
      // a click on a link in the chapter shown (it need not be on the page in view)
      const follow = (id: string): Promise<void> =>
        reader.evaluate((linkId) => {
          for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
            const link = frame.contentDocument?.getElementById(linkId)
            if (link) return link.click()
          }
          throw new Error(`no link #${linkId}`)
        }, id)
      await goTo('chapter-1.xhtml')
      await expect.poll(chapter).toMatch(/^CHAPTER I\./)
      const page = reader.frameLocator('.reader-viewport iframe')
      const note = reader.locator('.book-note')
      const text = note.locator('.book-note-text')

      // a raised note number (as Standard Ebooks raise it: vertical-align, no <sup>; or as the
      // reader raises Project Gutenberg's [3]) leaves its line where the others are: its
      // paragraph is as tall as with the number on the baseline
      const raisedBy = (id: string): Promise<number | null> =>
        reader.evaluate((markId) => {
          for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
            const mark = frame.contentDocument?.getElementById(markId)
            const p = mark?.closest('p')
            if (!mark || !p) continue
            const height = (): number => [...p.getClientRects()].reduce((sum, r) => sum + r.height, 0)
            const raised = height()
            mark.style.verticalAlign = 'baseline'
            const level = height()
            mark.style.verticalAlign = ''
            return Math.round((raised - level) * 10) / 10
          }
          return null
        }, id)
      // (in the book's own line spacing, and in a type style's)
      const typeStyle = (await library.evaluate(() => window.folio.getLibrary())).settings.reader.typeStyle
      for (const style of ['book', 'classic', typeStyle]) {
        await library.evaluate((s) => window.folio.updateSettings({ reader: { typeStyle: s } } as never), style)
        for (const id of ['noteref-1', 'pg-noteref-3']) await expect.poll(() => raisedBy(id), { message: `${style} ${id}` }).toBe(0)
      }
      await expect.poll(chapter).toMatch(/^CHAPTER I\./)

      // a note's mark is set as a book sets one, not as a link on a web page: a raised figure in
      // the paper's ink (the white paper's), never underlined, whether the book marks it up as a
      // note or not (Project Gutenberg's [3])
      const look = (id: string): Promise<{ line: string; align: string; color: string } | null> =>
        reader.evaluate((linkId) => {
          for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
            const a = frame.contentDocument?.getElementById(linkId)
            if (!a) continue
            const style = getComputedStyle(a)
            return { line: style.textDecorationLine, align: style.verticalAlign, color: style.color }
          }
          return null
        }, id)
      for (const id of ['noteref-1', 'fnref-1', 'pg-noteref-3']) {
        expect(await look(id), id).toEqual({ line: 'none', align: 'super', color: 'rgb(11, 92, 173)' })
      }
      // ...while a link that goes elsewhere is still one (the note's own number links back)
      expect((await look('pg-backref-3'))?.line).toBe('underline')

      // The text under the slip that is being read: on the line of the mark, and with `after`,
      // the rest of its paragraph. The slip lay on the line after the mark's, over the rest of
      // the sentence, and in a small window over the mark's own line.
      const coveredAt = (id: string, after: boolean): Promise<string[]> =>
        reader.evaluate(
          ([markId, rest]) => {
            const slipBox = document.querySelector('.book-note')!.getBoundingClientRect()
            for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
              const doc = frame.contentDocument
              const mark = doc?.getElementById(markId)
              if (!doc || !mark) continue
              const at = frame.getBoundingClientRect()
              const m = mark.getBoundingClientRect()
              const middle = at.top + m.top + m.height / 2
              const covered: string[] = []
              const walker = doc.createTreeWalker(mark.closest('p')!, NodeFilter.SHOW_TEXT)
              for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                const following = !!(mark.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING)
                const range = doc.createRange()
                range.selectNodeContents(n)
                for (const q of range.getClientRects()) {
                  const top = at.top + q.top
                  const left = at.left + q.left
                  const read = (top <= middle && middle <= top + q.height) || (rest && following)
                  const under = left < slipBox.right && left + q.width > slipBox.left && top < slipBox.bottom && top + q.height > slipBox.top
                  if (read && under) covered.push((n.textContent ?? '').trim().slice(0, 12))
                }
              }
              return covered
            }
            return ['(no mark)']
          },
          [id, after] as const
        )

      // an endnote, in another file: its text without the link back, beside the line of its mark
      await page.locator('#noteref-1').click()
      await expect(text).toHaveText("Alice's sister is thought to be Lorina Liddell, the eldest of the three sisters the story was first told to.")
      const mark = await page.locator('#noteref-1').boundingBox()
      const slip = await note.boundingBox()
      // (with room above the line, it covers only what was read before it)
      expect(await coveredAt('noteref-1', true)).toEqual([])
      expect(slip!.x).toBeLessThan(mark!.x)
      expect(slip!.x + slip!.width).toBeGreaterThan(mark!.x)
      // ...and on the page of its mark, clear of the facing page
      const stage = await reader.locator('.reader-viewport').boundingBox()
      expect(slip!.x + slip!.width).toBeLessThanOrEqual(stage!.x + stage!.width / 2 + 1)
      expect(await chapter()).toMatch(/^CHAPTER I\./)
      await reader.keyboard.press('Escape')
      await expect(note).toHaveCount(0)
      // ...in a small window too, where the slip is made shorter rather than cover the line
      const resize = (size: number[] | null): Promise<number[]> =>
        app.evaluate(({ BrowserWindow }, to) => {
          const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))!
          const was = win.getContentSize()
          if (to) win.setContentSize(to[0], to[1])
          return was
        }, size)
      // The page at its size and still. A note followed while the page is set again (a new size
      // of window or type) is dropped with the page it was on: so a reader sees it, and a test
      // waits for the page as a reader does before following one.
      const stageSize = (): Promise<string> =>
        reader.evaluate(() => {
          const stage = document.querySelector('.reader-viewport')!
          return `${stage.clientWidth}×${stage.clientHeight}×${(window as any).__folioReader.useReader.getState().relocation.location}`
        })
      const stageStill = async (): Promise<void> => {
        let settledAt = ''
        await expect
          .poll(async () => {
            const [was, now] = [settledAt, (settledAt = await stageSize())]
            return was === now
          }, { intervals: [400] })
          .toBe(true)
      }
      const size = await resize([560, 460])
      try {
        await goTo('chapter-1.xhtml#noteref-1')
        await expect
          .poll(async () => {
            const box = await page.locator('#noteref-1').boundingBox()
            return !!box && box.x > 0 && box.x < 560
          })
          .toBe(true)
        await stageStill()
        await follow('noteref-1')
        await expect(text).toContainText('Lorina Liddell')
        expect(await coveredAt('noteref-1', false)).toEqual([])
        await reader.keyboard.press('Escape')
      } finally {
        await resize(size)
      }
      await expect.poll(chapter).toMatch(/^CHAPTER I\./)
      // (the window back at its size, and the page set in it)
      await expect.poll(async () => (await stageBox(reader)).width).toBeGreaterThan(560)
      await pageStill(reader)

      // a footnote in the chapter itself
      await page.locator('#fnref-1').click()
      await expect(text).toContainText('the White Rabbit is late for the Duchess')
      // a click on the page puts the slip away
      await page.locator('h2').click()
      await expect(note).toHaveCount(0)

      // a bracketed number without note markup (Project Gutenberg): the note, without its label
      await follow('pg-noteref-3')
      await expect(text).toHaveText(/^A note without EPUB's markup, as Project Gutenberg sets them/)
      await reader.keyboard.press('Escape')

      // a turn of the page puts the slip away with its page: by the wheel, as by the keys
      await goTo('chapter-1.xhtml')
      await expect.poll(chapter).toMatch(/^CHAPTER I\./)
      const turnedFrom = (await readerState(reader)).relocation.location
      await page.locator('#fnref-1').click()
      await expect(note).toHaveCount(1)
      const open = (await note.boundingBox())!
      const stageNow = (await reader.locator('.reader-viewport').boundingBox())!
      const awayX = open.x + open.width / 2 < stageNow.x + stageNow.width / 2 ? 0.85 : 0.15
      await reader.mouse.move(stageNow.x + stageNow.width * awayX, stageNow.y + stageNow.height / 2)
      await reader.mouse.wheel(0, 300)
      await expect.poll(async () => (await readerState(reader)).relocation.location).not.toBe(turnedFrom)
      await expect(note).toHaveCount(0)
      await reader.keyboard.press('ArrowLeft')
      await expect.poll(async () => (await readerState(reader)).relocation.location).toBe(turnedFrom)
      // ...and so does setting the page again, where its place stays the same: a window made
      // larger, another size of type (the slip stayed where the mark had been)
      await follow('fnref-1')
      await expect(note).toHaveCount(1)
      const windowSize = await resize(null)
      await resize([windowSize[0] + 40, windowSize[1]])
      await expect(note).toHaveCount(0)
      await resize(windowSize)
      // (the page back at its size and still: a slip opened while it changes is put away)
      await stageStill()
      await follow('fnref-1')
      await expect(note).toHaveCount(1)
      await library.evaluate(() => window.folio.updateSettings({ reader: { fontSize: 110 } } as never))
      await expect(note).toHaveCount(0)
      await library.evaluate(() => window.folio.updateSettings({ reader: { fontSize: 100 } } as never))
      // (the size set back at the page before it turns: a size that reaches the page just after a
      // turn shows the place the turn left, as it did before 1.10)
      await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.getEngine().settings.fontSize)).toBe(100)
      await goTo('chapter-1.xhtml')
      await expect.poll(chapter).toMatch(/^CHAPTER I\./)
      await stageStill()
      // a note read from another file while the page turns isn't shown where its mark was
      const turned = (await readerState(reader)).relocation.location
      await reader.evaluate(() => {
        const { getEngine } = (window as any).__folioReader
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const mark = frame.contentDocument?.getElementById('noteref-1')
          if (mark) {
            mark.click()
            getEngine().next()
            return
          }
        }
      })
      await expect.poll(async () => (await readerState(reader)).relocation.location).not.toBe(turned)
      await reader.waitForTimeout(500)
      await expect(note).toHaveCount(0)
      await reader.keyboard.press('ArrowLeft')
      await expect.poll(async () => (await readerState(reader)).relocation.location).toBe(turned)

      // from the keyboard: Enter on a mark opens its note with the focus on Go to note, which
      // the keys could not reach; Tab keeps to the slip, Esc gives the focus back to the page
      await page.locator('#noteref-1').focus()
      await reader.keyboard.press('Enter')
      await expect(note).toHaveCount(1)
      await expect(note.locator('.book-note-go')).toBeFocused()
      await reader.keyboard.press('Tab')
      expect(await note.evaluate((el) => el.contains(document.activeElement))).toBe(true)
      await reader.keyboard.press('Escape')
      await expect(note).toHaveCount(0)
      expect(await reader.evaluate(() => document.activeElement?.tagName)).toBe('IFRAME')
      // ...and opened with the mouse, the keys stay with the page
      await page.locator('#noteref-1').click()
      await expect(note).toHaveCount(1)
      expect(await note.evaluate((el) => el.contains(document.activeElement))).toBe(false)
      await reader.keyboard.press('Escape')
      await expect(note).toHaveCount(0)

      // Go to note opens the note where the book has it; the footer leads back
      const before = (await readerState(reader)).relocation.location
      await page.locator('#noteref-1').click()
      await note.locator('.book-note-go').click()
      await expect(note).toHaveCount(0)
      await expect.poll(chapter).toBe('Endnotes')
      await reader.click('.jump-btn.left')
      await expect.poll(async () => (await readerState(reader)).relocation.location).toBe(before)

      // a note's own number links back to the text: that is gone to, not shown as a note
      await follow('pg-backref-3')
      await expect(reader.locator('.jump-btn.left')).toBeVisible()
      await expect(note).toHaveCount(0)
      // (turning a page ends that way back: the next link starts its own)
      await reader.keyboard.press('ArrowRight')
      await expect(reader.locator('.jump-btn.left')).toHaveCount(0)
      // ...and so is any other link, with the way back in the footer
      await goTo('imprint.xhtml')
      await expect.poll(chapter).toBe('Imprint')
      await page.locator('#to-licence').click()
      await expect.poll(chapter).toBe('The Full Project Gutenberg License')
      await expect(note).toHaveCount(0)
      await reader.click('.jump-btn.left')
      await expect.poll(chapter).toBe('Imprint')
      await reader.close()
    } finally {
      await app.close()
    }
  })

  // The line of a note's mark was found by measuring every piece of text in its block: a
  // book whose paragraph holds tens of thousands of elements held the page up for as long
  test('a note opens at once beside its line, however much its paragraph holds', async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['published.epub'])
      const reader = await openReader(app, library, 'Alice as Published')
      await waitReady(reader)
      await reader.evaluate(() => (window as any).__folioReader.getEngine().goTo('chapter-1.xhtml#fnref-1'))
      await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toMatch(/^CHAPTER I\./)
      // 50,000 pieces of empty markup and white space right beside the mark, in its paragraph,
      // between it and the letters next to it; the pieces looked at and the text measured are
      // counted
      const added = await reader.evaluate(() => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const mark = frame.contentDocument?.getElementById('fnref-1')
          if (!mark) continue
          const doc = mark.ownerDocument
          const empty = (): DocumentFragment => {
            const pieces = doc.createDocumentFragment()
            for (let i = 0; i < 12_500; i++) pieces.append(doc.createElement('span'), doc.createTextNode(' '))
            return pieces
          }
          mark.before(empty())
          mark.after(empty())
          const win = frame.contentWindow as any
          const count = (proto: any, name: string, counter: string): void => {
            const own = proto[name]
            ;(window as any)[counter] = 0
            proto[name] = function (this: unknown, ...args: unknown[]) {
              ;(window as any)[counter]++
              return own.apply(this, args)
            }
          }
          count(win.Range.prototype, 'getClientRects', '__measured')
          count(win.TreeWalker.prototype, 'nextNode', '__walked')
          count(win.TreeWalker.prototype, 'previousNode', '__walked')
          return true
        }
        return false
      })
      expect(added).toBe(true)
      await reader.evaluate(() => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const mark = frame.contentDocument?.getElementById('fnref-1')
          if (mark) return mark.click()
        }
      })
      await expect(reader.locator('.book-note-text')).toContainText('the White Rabbit is late for the Duchess')
      // the slip opens on the mark's own box (no letter in reach), having looked at no more than
      // 64 pieces on each side and measured the mark's figure: not the 50,000 (before, every
      // piece of the paragraph was measured)
      const { measured, walked } = await reader.evaluate(() => ({ measured: (window as any).__measured, walked: (window as any).__walked }))
      expect(walked).toBeLessThanOrEqual(2 * 64 + 2)
      expect(measured).toBeLessThanOrEqual(4)
      await reader.close()
    } finally {
      await app.close()
    }
  })

  // A book made in vertical lines (its stylesheet sets the writing mode, its spine turns
  // pages right to left) that boxes <html> in, as IDPF's vertical sample does: the first
  // page was set askew and every page after it was blank
  test('a book made in vertical lines opens in them, and can be read in horizontal ones', async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['vertical.epub'])
      const reader = await openReader(app, library, '直排本')
      await waitReady(reader)
      const shown = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText() as string)
      const writingMode = (): Promise<string> =>
        reader.evaluate(() => {
          // the page may be re-rendering for a moment
          const root = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement | null)?.contentDocument?.documentElement
          return root ? getComputedStyle(root).writingMode : ''
        })
      const compare = (a: string, b: string): Promise<number> =>
        reader.evaluate(([x, y]) => (window as any).__folioReader.getEngine().cfiHelper.compare(x, y), [a, b])

      // it opens as Pagewell sets vertical text: the page's box, the text on the first page
      await expect.poll(writingMode).toBe('vertical-rl')
      await expect(reader.locator('.reader-root.is-vertical')).toHaveCount(1)
      await expect.poll(shown).toContain('蓋聞天地之數')
      // the left arrow goes on, to a page with text on it
      const first = await pageStill(reader)
      const firstPage = await shown()
      // ...the first page's text ends where the page does: its long first paragraph runs on
      expect(firstPage.length).toBeLessThan(1500)
      await reader.keyboard.press('ArrowLeft')
      await expect.poll(async () => (await readerState(reader)).relocation.location).not.toBe(first)
      const second = await pageStill(reader)
      expect(await compare(second, first)).toBe(1)
      await expect.poll(async () => (await shown()).length).toBeGreaterThan(200)
      // ...and the second page's starts where it does, not at the start of that paragraph
      const secondPage = await shown()
      expect(secondPage).not.toContain('蓋聞天地之數')
      expect(secondPage.length).toBeLessThan(1500)
      expect(firstPage.endsWith(secondPage.slice(0, 6))).toBe(false)
      await reader.keyboard.press('ArrowRight')
      await expect.poll(async () => (await readerState(reader)).relocation.location).toBe(first)

      // Reading settings turns it to horizontal lines, which read and turn left to right
      await reader.click('button[aria-label="閱讀設定"]')
      const toggle = reader.locator('.reading-pane .rp-toggle:has-text("直排") button')
      await expect(toggle).toHaveAttribute('aria-checked', 'true')
      await toggle.click()
      await expect.poll(writingMode, { timeout: 15_000 }).toBe('horizontal-tb')
      await expect(reader.locator('.reader-root.is-vertical')).toHaveCount(0)
      await reader.keyboard.press('Escape')
      await expect.poll(shown).toContain('蓋聞天地之數')
      const start = await pageStill(reader)
      await reader.keyboard.press('ArrowRight')
      await expect.poll(async () => (await readerState(reader)).relocation.location).not.toBe(start)
      expect(await compare(await pageStill(reader), start)).toBe(1)
      await expect.poll(async () => (await shown()).length).toBeGreaterThan(200)
      await reader.close()

      // the choice is kept: the book opens in horizontal lines again
      const again = await openReader(app, library, '直排本')
      await waitReady(again)
      const mode = (): Promise<string> =>
        again.evaluate(() => {
          const root = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement | null)?.contentDocument?.documentElement
          return root ? getComputedStyle(root).writingMode : ''
        })
      await expect.poll(mode).toBe('horizontal-tb')
      await again.close()
    } finally {
      await app.close()
    }
  })

  test('a page of vertical lines stays whole, in the middle, as the window changes size', async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['vertical.epub'])
      const reader = await openReader(app, library, '直排本')
      await waitReady(reader)
      await expect(reader.locator('.reader-root.is-vertical')).toHaveCount(1)
      // the space at each side of the page's lines, within the room the page is given
      const page = (): Promise<{ frame: number; room: number; left: number; right: number } | null> =>
        reader.evaluate(() => {
          const frame = document.querySelector('.reader-viewport iframe') as HTMLIFrameElement | null
          const doc = frame?.contentDocument
          const view = doc?.defaultView
          const host = document.querySelector('.epub-container')
          if (!frame || !doc?.body || !view || !host) return null
          const range = doc.createRange()
          range.selectNodeContents(doc.body)
          const lines = [...range.getClientRects()].filter((r) => r.width > 0 && r.bottom > 0 && r.top < view.innerHeight)
          if (!lines.length) return null
          const at = frame.getBoundingClientRect()
          const room = host.getBoundingClientRect()
          return {
            frame: Math.round(at.width),
            room: Math.round(room.width),
            left: Math.round(at.left + Math.min(...lines.map((r) => r.left)) - room.left),
            right: Math.round(room.right - (at.left + Math.max(...lines.map((r) => r.right))))
          }
        })
      const settled = async (): Promise<{ frame: number; room: number; left: number; right: number }> => {
        let last = ''
        for (let i = 0; i < 20; i++) {
          await reader.waitForTimeout(400)
          const now = JSON.stringify(await page())
          if (now !== 'null' && now === last) break
          last = now
        }
        return JSON.parse(last)
      }
      // The margins at the sides of a vertical page follow the window's width in steps (a
      // whole number of lines), a moment after the window: epub.js had laid the page out
      // for the width in between, and kept its frame at that. The page then stood off
      // centre, its last line cut at the left, until the next page was turned.
      for (const width of [820, 823, 900, 1000, 1024]) {
        await app.evaluate(
          ({ BrowserWindow }, w) => {
            const win = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('window=reader'))!
            win.setBounds({ ...win.getBounds(), width: w, height: 560 })
          },
          width
        )
        const at = await settled()
        expect(at.left, `left margin at ${width}: ${JSON.stringify(at)}`).toBeGreaterThanOrEqual(0)
        expect(Math.abs(at.left - at.right), `margins at ${width}: ${JSON.stringify(at)}`).toBeLessThanOrEqual(2)
      }
      await reader.close()
    } finally {
      await app.close()
    }
  })

  test('plain text wrapped at a fixed width, in Big5: each paragraph comes back whole', async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['laozi-big5.txt'])
      // 書名： and 作者： at the top of the file
      const book = await library.evaluate(async () => (await window.folio.getLibrary()).books[0])
      expect([book.title, book.author]).toEqual(['老子道德經', '老子'])
      const reader = await openReader(app, library, '老子')
      await waitReady(reader)
      const labels = ((await readerState(reader)).toc as { label: string }[]).map((t) => t.label)
      expect(labels).toContain('第十章')
      await reader.click('button[aria-label="目錄"]')
      await reader.click('.toc-row:has-text("第一章")')
      await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toBe('第一章')
      // The file ends every line after 34 characters: one after 同謂之, the next starting 玄。
      // Each line was a paragraph of its own, indented, the sentence cut in two.
      const paragraphs = (): Promise<string[]> =>
        reader.evaluate(() => {
          const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement | null)?.contentDocument
          return [...(doc?.querySelectorAll('p') ?? [])].map((p) => (p.textContent ?? '').trim())
        })
      await expect
        .poll(paragraphs)
        .toEqual([
          '道可道，非常道。名可名，非常名。無，名天地之始；有，名萬物之母。故常無，欲以觀其妙；常有，欲以觀其徼。此兩者，同出而異名，同謂之玄。玄之又玄，眾妙之門。'
        ])
      await reader.close()
    } finally {
      await app.close()
    }
  })

  // each new size lays a vertical book out twice, and the first chapter shown was taken away
  // while it waited for its fonts; epub.js then looked for a place in it
  test('a new text size in a vertical book leaves no error behind', async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['vertical.epub'])
      const reader = await openReader(app, library, '直排本')
      const errors: string[] = []
      reader.on('pageerror', (err) => errors.push(err.message))
      reader.on('console', (m) => /fonts not loaded/.test(m.text()) && errors.push(m.text()))
      await waitReady(reader)
      const shown = (): Promise<{ text: number; font: number }> =>
        reader.evaluate(() => {
          const doc = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')!.contentDocument!
          return { text: (doc.body.textContent ?? '').trim().length, font: parseFloat(doc.defaultView!.getComputedStyle(doc.documentElement).fontSize) }
        })
      const before = await shown()
      for (const fontSize of [120, 140, 110]) {
        await library.evaluate((size) => window.folio.updateSettings({ reader: { fontSize: size } } as never), fontSize)
        await reader.waitForTimeout(400)
      }
      // (a wait for fonts ends after five seconds at most)
      await reader.waitForTimeout(5500)
      expect(errors).toEqual([])
      // the page is there, in the last size
      const after = await shown()
      expect(after.text).toBe(before.text)
      expect(after.font / before.font).toBeCloseTo(1.1, 2)
    } finally {
      await app.close()
    }
  })

  test("a vertical book from the publishers' template: its cover and its plate fill the page, in the middle", async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['plates.epub'])
      const reader = await openReader(app, library, '插圖本')
      await waitReady(reader)
      await expect(reader.locator('.reader-root.is-vertical')).toHaveCount(1)
      // where the picture of the page in view is drawn: how far its middle is from the page's,
      // and how much of the page's height it takes
      const picture = (): Promise<{ dx: number; dy: number; height: number } | null> =>
        reader.evaluate(() => {
          const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement | null)?.contentDocument
          const image = doc?.querySelector('svg image')
          const view = doc?.defaultView
          if (!image || !view) return null
          const box = image.getBoundingClientRect()
          return {
            dx: Math.abs(box.left + box.width / 2 - view.innerWidth / 2),
            dy: Math.abs(box.top + box.height / 2 - view.innerHeight / 2),
            height: box.height / view.innerHeight
          }
        })
      const inTheMiddle = async (): Promise<void> => {
        await expect.poll(async () => (await picture())?.dx ?? 999, { timeout: 15_000 }).toBeLessThan(4)
        const at = (await picture())!
        expect(at.dy).toBeLessThan(4)
        expect(at.height).toBeGreaterThan(0.7)
      }
      // The book opens at its cover: an <svg> as large as the page. Among vertical lines it
      // took the picture's own width and stood at the right of the page.
      expect((await readerState(reader)).relocation.chapterLabel).toBe('封面')
      await inTheMiddle()
      // the plate, a page of its own between two chapters
      await reader.click('button[aria-label="目錄"]')
      await reader.click('.toc-row:has-text("插圖")')
      await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toBe('插圖')
      await inTheMiddle()
      // ...and in a smaller window, and when the book opens there again
      await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))!
        win.setBounds({ ...win.getBounds(), width: 820, height: 560 })
      })
      await reader.waitForTimeout(1500)
      await inTheMiddle()
      await reader.close()
      const again = await openReader(app, library, '插圖本')
      await waitReady(again)
      await expect.poll(async () => (await readerState(again)).relocation.chapterLabel ?? '').toBe('插圖')
      const reopened = await again.evaluate(() => {
        const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement | null)?.contentDocument
        const image = doc?.querySelector('svg image')
        const view = doc?.defaultView
        if (!image || !view) return null
        const box = image.getBoundingClientRect()
        return Math.abs(box.left + box.width / 2 - view.innerWidth / 2)
      })
      expect(reopened).not.toBeNull()
      expect(reopened!).toBeLessThan(4)
      await again.close()
    } finally {
      await app.close()
    }
  })

  test('a line of a listing longer than the page is carried over, in vertical lines and in horizontal ones', async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['plates.epub'])
      const reader = await openReader(app, library, '插圖本')
      await waitReady(reader)
      // the listing's text, as it is drawn: how many of its lines leave the listing's box
      const listing = (): Promise<{ outside: number; mode: string; align: string } | null> =>
        reader.evaluate(() => {
          const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement | null)?.contentDocument
          const pre = doc?.getElementById('listing')
          if (!doc || !pre) return null
          const box = pre.getBoundingClientRect()
          const range = doc.createRange()
          range.selectNodeContents(pre)
          const outside = [...range.getClientRects()].filter(
            (r) => r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1
          ).length
          const view = doc.defaultView!
          return { outside, mode: view.getComputedStyle(doc.documentElement).writingMode, align: view.getComputedStyle(pre).textAlign }
        })
      const toTheListing = async (): Promise<void> => {
        await reader.click('button[aria-label="目錄"]')
        await reader.click('.toc-row:has-text("製作說明")')
        await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toBe('製作說明')
      }
      // one line of some 240 characters: it ran down past the foot of the page. Carried
      // over, its lines are not spread to the measure as the book's justified text is.
      await toTheListing()
      await expect.poll(listing, { timeout: 15_000 }).toEqual({ outside: 0, mode: 'vertical-rl', align: 'start' })
      // in horizontal lines it ran across the next column and off the page
      await reader.click('button[aria-label="閱讀設定"]')
      await reader.locator('.reading-pane .rp-toggle:has-text("直排") button').click()
      await reader.keyboard.press('Escape')
      await expect(reader.locator('.reader-root.is-vertical')).toHaveCount(0)
      await toTheListing()
      await expect.poll(listing, { timeout: 15_000 }).toEqual({ outside: 0, mode: 'horizontal-tb', align: 'start' })
      await reader.close()
    } finally {
      await app.close()
    }
  })
})

test.describe.serial('Pagewell books of fixed pages', () => {
  // A comic or a picture book (rendition:layout pre-paginated) was given the reader's type
  // and page rules, which broke its pages, and one that turns right to left (a manga) could
  // not be turned at all
  test('pages are shown as made: two meeting at the fold, turned right to left, or one in the middle', async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['fixed.epub'])
      const reader = await openReader(app, library, '固定版面')
      await waitReady(reader)
      /** The pages in view, left to right: which page each is and its box in the window. */
      const pages = (): Promise<{ id: string; left: number; right: number; top: number; bottom: number }[]> =>
        reader.evaluate(() =>
          [...document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')]
            .map((frame) => {
              const sheet = frame.contentDocument?.querySelector('.sheet')
              const f = frame.getBoundingClientRect()
              const s = sheet?.getBoundingClientRect()
              return s ? { id: sheet!.id, left: f.left + s.left, right: f.left + s.right, top: f.top + s.top, bottom: f.top + s.bottom } : null
            })
            .filter((p) => p !== null)
            .sort((a, b) => a.left - b.left)
        )
      const ids = async (): Promise<string> => (await pages()).map((p) => p.id).join(' ')
      const stage = await reader.locator('.reader-viewport').boundingBox()
      const middle = stage!.x + stage!.width / 2
      const shape = (p: { left: number; right: number; top: number; bottom: number }): number => (p.right - p.left) / (p.bottom - p.top)

      // the cover says no side: alone, facing the page that follows, which in a book turning
      // right to left puts it on the left; drawn whole, in its own proportions
      await expect.poll(ids).toBe('p1')
      const [cover] = await pages()
      expect(shape(cover)).toBeCloseTo(600 / 800, 2)
      expect(cover.right).toBeCloseTo(middle, 0)
      expect(cover.top).toBeGreaterThanOrEqual(stage!.y - 1)
      expect(cover.bottom).toBeLessThanOrEqual(stage!.y + stage!.height + 1)
      // ...in the middle of the window's height
      expect(cover.top - stage!.y).toBeCloseTo(stage!.y + stage!.height - cover.bottom, 0)
      let state = await readerState(reader)
      expect([state.relocation.pageLeft, state.relocation.pageRight, state.relocation.totalPages]).toEqual([1, undefined, 5])

      // the left arrow goes on: page 3 on the left, page 2 on the right, meeting at the fold
      await reader.keyboard.press('ArrowLeft')
      await expect.poll(ids).toBe('p3 p2')
      const [third, second] = await pages()
      expect(third.right).toBeCloseTo(middle, 0)
      expect(second.left).toBeCloseTo(middle, 0)
      expect(shape(second)).toBeCloseTo(600 / 800, 2)
      expect(third.top).toBeCloseTo(second.top, 0)
      // (the page numbers follow the pages a moment later)
      await expect.poll(async () => (await readerState(reader)).relocation.pageLeft).toBe(2)
      state = await readerState(reader)
      expect([state.relocation.pageLeft, state.relocation.pageRight, state.relocation.totalPages]).toEqual([2, 3, 5])
      expect(state.relocation.chapterLabel).toBe('第一話')
      await reader.keyboard.press('ArrowLeft')
      await expect.poll(ids).toBe('p5 p4')
      // the last spread: the left arrow has nowhere to go, the right arrow goes back
      await reader.keyboard.press('ArrowLeft')
      await reader.waitForTimeout(400)
      expect(await ids()).toBe('p5 p4')
      await reader.keyboard.press('ArrowRight')
      await expect.poll(ids).toBe('p3 p2')
      // the arrows at the page's sides turn the same way
      await expect(reader.locator('.page-arrow.left')).toHaveAttribute('aria-label', '下一頁')
      // the contents open a chapter's spread
      await reader.click('button[aria-label="目錄"]')
      await reader.click('.toc-row:has-text("第二話")')
      await expect.poll(ids).toBe('p5 p4')

      // Reading settings: no type to set; pages can be shown one at a time, in the middle
      await reader.click('button[aria-label="閱讀設定"]')
      const pane = reader.locator('.reading-pane')
      await expect(pane.locator('.rp-fixed')).toBeVisible()
      await expect(pane.locator('.type-list')).toHaveCount(0)
      await expect(pane.locator('.rp-size')).toHaveCount(0)
      await pane.locator('.rp-toggle:has-text("兩頁並排") button').click()
      await reader.keyboard.press('Escape')
      await expect.poll(async () => (await pages()).length).toBe(1)
      const [single] = await pages()
      expect((single.left + single.right) / 2).toBeCloseTo(middle, 0)
      expect(shape(single)).toBeCloseTo(600 / 800, 2)
      // the right arrow goes back a page (wait for that page: between the two, for a moment
      // no page may be in view)
      const at = await ids()
      await reader.keyboard.press('ArrowRight')
      await expect.poll(ids).toBe(`p${Number(at.slice(1)) - 1}`)
      await reader.close()
    } finally {
      await app.close()
    }
  })

  test('its reader can turn the pages the other way, and the book remembers', async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['fixed.epub'])
      const open = async (): Promise<Page> => {
        const page = await openReader(app, library, '固定版面')
        await waitReady(page)
        return page
      }
      const ids = (page: Page): Promise<string> =>
        page.evaluate(() =>
          [...document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')]
            .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
            .map((frame) => frame.contentDocument?.querySelector('.sheet')?.id)
            .join(' ')
        )
      const reader = await open()
      await reader.keyboard.press('ArrowLeft')
      await expect.poll(() => ids(reader)).toBe('p3 p2')
      await expect.poll(async () => (await readerState(reader)).relocation.pageLeft).toBe(2)
      await reader.click('button[aria-label="閱讀設定"]')
      const toggle = reader.locator('.rp-toggle:has-text("從右往左翻") button')
      await expect(toggle).toHaveAttribute('aria-checked', 'true')
      await toggle.click()
      // page 2, on the side its book puts it, and the right arrow goes on
      await expect.poll(() => ids(reader)).toBe('p2')
      await waitReady(reader)
      await expect(toggle).toHaveAttribute('aria-checked', 'false')
      await expect(reader.locator('.page-arrow.right')).toHaveAttribute('aria-label', '下一頁')
      await reader.keyboard.press('Escape')
      await reader.keyboard.press('ArrowRight')
      await expect.poll(() => ids(reader)).toBe('p3 p4')
      await expect.poll(async () => (await readerState(reader)).relocation.pageLeft).toBe(3)
      const closed = reader.waitForEvent('close')
      await reader.evaluate(() => window.folio.closeWindow()).catch(() => undefined)
      await closed
      const again = await open()
      await expect.poll(() => ids(again)).toBe('p3 p4')
      await again.keyboard.press('ArrowLeft')
      await expect.poll(() => ids(again)).toBe('p2')
    } finally {
      await app.close()
    }
  })
})

test.describe.serial('Pagewell before its first book', () => {
  // an empty library was one sentence and a button: a reader without files to add (most who
  // find the app in the Store) had nothing to read
  test('an empty library offers classics to start with', async () => {
    const { app, library } = await launchApp()
    try {
      await expect(library.locator('.welcome .empty-state h2')).toHaveText('書櫃裡還沒有書')
      const tiles = library.locator('.welcome-row .store-tile')
      await expect(tiles).toHaveCount(6)
      await expect(tiles.first().locator('.store-tile-title')).toHaveText('西遊記')
      // a Chinese classic wears the thread-bound cover Pagewell draws, with its author's name in
      // type that can be read (at the cover's scale it was 7px), and whole
      await expect(tiles.first().locator('.gc-thread .gc-slip-title')).toHaveText('西遊記')
      const author = tiles.first().locator('.gc-thread-author')
      await expect(author).toHaveText('吳承恩')
      const authorType = await author.evaluate((el) => ({
        size: parseFloat(getComputedStyle(el).fontSize),
        cut: el.scrollHeight > el.clientHeight + 1
      }))
      expect(authorType.size).toBeGreaterThanOrEqual(11)
      expect(authorType.cut).toBe(false)
      // ...set in 思源宋體 alone, under the Simplified interface too: a character missing from
      // the Traditional face came from a system face with bitmaps (罗贯中: two bitmap, one outline)
      const cdp = await library.context().newCDPSession(library)
      await cdp.send('DOM.enable')
      await cdp.send('CSS.enable')
      const facesOfNames = async (): Promise<string[][]> => {
        const { root } = await cdp.send('DOM.getDocument', { depth: -1 })
        const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: '.welcome-row .gc-thread-author' })
        const faces: string[][] = []
        for (const nodeId of nodeIds) {
          const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })
          faces.push(fonts.map((f: { familyName: string }) => f.familyName))
        }
        return faces
      }
      for (const [language, face] of [['zh-TW', 'Noto Serif TC'], ['zh-CN', 'Noto Serif SC']]) {
        await library.evaluate((l) => window.folio.updateSettings({ language: l } as never), language)
        await expect(tiles.first().locator('.gc-thread')).toHaveAttribute('lang', language === 'zh-CN' ? 'zh-Hans' : 'zh-Hant')
        await expect.poll(facesOfNames, { message: language }).toEqual(Array(6).fill([expect.stringContaining(face)]))
      }
      await library.evaluate(() => window.folio.updateSettings({ language: 'zh-TW' }))
      // (a click on one downloads it and opens it: library-first-minute.spec.ts)
      // English classics under the English interface
      await library.evaluate(() => window.folio.updateSettings({ language: 'en' }))
      await expect(tiles.first().locator('.store-tile-title')).toHaveText('Pride and Prejudice')
      await expect(library.locator('.welcome-starters h2')).toHaveText('Or start with a classic')
      await library.evaluate(() => window.folio.updateSettings({ language: 'zh-TW' }))
      // the rest are in Free books
      await library.click('.welcome-starters .see-all')
      await expect(library.locator('.store-view')).toBeVisible()
      // with a book in it, the library shows its books
      await library.click('nav >> text="首頁"')
      await importFixtures(library, ['alice.epub'])
      await expect(library.locator('.welcome')).toHaveCount(0)
      await expect(library.locator('.home-view')).toBeVisible()

      // A classic from Free books has the cover Project Gutenberg draws for a book without
      // one (the title over coloured shapes). The library shows Pagewell's own instead, and
      // the book opens on its first page of text; the placeholder stays a page back.
      await importFixtures(library, ['alice.epub', 'xiyouji.epub'])
      const reader = await openReader(app, library, '西遊記')
      await waitReady(reader)
      const place = async (): Promise<string> => (await readerState(reader)).relocation?.location ?? ''
      const shown = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText() as string)
      await expect.poll(place).toMatch(/^epubcfi\(\/6\/4[!\[]/)
      // ...past Project Gutenberg's notice, which has pages of its own: the text starts a page
      await expect.poll(shown).toContain('第一回')
      expect(await shown()).not.toContain('Project Gutenberg')
      // no percentage is shown while it would be a guess from the number of files
      expect(await reader.locator('.reader-footer .footer-count').textContent()).not.toMatch(/^[1-9]\d?%$/)
      // In a shorter window the notice runs to a second page. The text still starts a left
      // page: it never shares a spread with the notice's last line.
      const tall = (await stageBox(reader)).height
      await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))!
        win.setBounds({ ...win.getBounds(), height: 520 })
      })
      // (the page set again in the shorter window before it is turned)
      await expect.poll(async () => (await stageBox(reader)).height).toBeLessThan(tall)
      await pageStill(reader)
      await expect.poll(shown).toContain('第一回')
      expect(await shown()).not.toContain('START OF THE PROJECT')
      // a page back is the notice's last line, on a page of its own; before it the rest of
      // the notice, and then the placeholder cover
      await reader.keyboard.press('ArrowLeft')
      await expect.poll(shown).toContain('*** START OF THE PROJECT GUTENBERG EBOOK')
      expect(await shown()).not.toContain('第一回')
      const notice: string[] = [await shown()]
      for (let i = 0; i < 4 && !/^epubcfi\(\/6\/2[!\[]/.test(await place()); i++) {
        const before = await place()
        await reader.keyboard.press('ArrowLeft')
        await expect.poll(place).not.toBe(before)
        notice.push(await shown())
      }
      expect(await place()).toMatch(/^epubcfi\(\/6\/2[!\[]/)
      expect(notice.join(' ')).toContain('The Project Gutenberg eBook of')
      await reader.close()
    } finally {
      await app.close()
    }
  })
})

test.describe.serial('Pagewell books it cannot open', () => {
  let dir = ''
  let opened: Launched

  /** An EPUB of one chapter, with the files given (the chapter's own among them, or not). */
  async function writeEpub(name: string, files: Record<string, string>): Promise<void> {
    const zip = new JSZip()
    zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
    zip.file(
      'META-INF/container.xml',
      '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
    )
    zip.file(
      'OEBPS/content.opf',
      `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${name}</dc:identifier><dc:title>${name}</dc:title><dc:language>en</dc:language></metadata><manifest><item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="ch1"/></spine></package>`
    )
    for (const [path, text] of Object.entries(files)) zip.file(path, text)
    writeFileSync(join(dir, `${name}.epub`), await zip.generateAsync({ type: 'nodebuffer' }))
  }

  /** What the reader says of a book it cannot open. */
  async function failure(title: string): Promise<string> {
    const reader = await openReader(opened.app, opened.library, title)
    await expect(reader.locator('.reader-overlay.error')).toBeVisible({ timeout: 20_000 })
    const text = (await reader.locator('.reader-overlay.error').textContent()) ?? ''
    await reader.close()
    return text
  }

  test.beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'pagewell-e2e-damaged-'))
    opened = await launchApp()
  })

  test.afterAll(async () => {
    await opened?.app.close()
    rmSync(dir, { recursive: true, force: true })
  })

  test('a damaged file says it cannot be opened', async () => {
    // bytes that are no zip, and a chapter the book lists but does not hold: each stayed at
    // "Opening…" for good
    writeFileSync(join(dir, 'Not a zip.epub'), Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 7919 + 13) % 251)))
    await writeEpub('Missing chapter', {})
    await opened.library.evaluate((paths) => window.folio.importFiles(paths), [join(dir, 'Not a zip.epub'), join(dir, 'Missing chapter.epub')])
    expect(await failure('Not a zip')).toContain('無法開啟這本書')
    expect(await failure('Missing chapter')).toContain('無法開啟這本書')
  })

  test('a book locked by DRM says why it cannot be opened', async () => {
    // its chapter encrypted, as a book bought from a store is sold (Adobe's DRM): the page
    // was the browser's report of the encrypted bytes
    await writeEpub('Locked by DRM', {
      'META-INF/encryption.xml':
        '<?xml version="1.0"?><encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/><enc:CipherData><enc:CipherReference URI="OEBPS/ch1.xhtml"/></enc:CipherData></enc:EncryptedData></encryption>',
      'META-INF/rights.xml': '<rights/>',
      'OEBPS/ch1.xhtml': String.fromCharCode(0x13, 0xa7, 0x81, 0xfe, 0x2026)
    })
    await opened.library.evaluate((paths) => window.folio.importFiles(paths), [join(dir, 'Locked by DRM.epub')])
    const said = await failure('Locked by DRM')
    expect(said).toContain('這本書有版權保護（DRM）')
    expect(said).toContain('購買這本書的書店')
  })

  test('a PDF locked by a password asks for it, and opens with it', async () => {
    // it was said to be damaged, and could not be read at all
    await opened.library.evaluate((paths) => window.folio.importFiles(paths), [join(FIXTURES, 'locked.pdf')])
    const reader = await openReader(opened.app, opened.library, 'locked')
    const dialog = reader.locator('.dialog')
    await expect(dialog).toContainText('這個 PDF 有密碼保護')
    await expect(dialog.locator('input')).toHaveAttribute('type', 'password')
    await dialog.locator('input').fill('wrong')
    await dialog.locator('button[type="submit"]').click()
    await expect(dialog).toContainText('密碼錯誤')
    await expect(dialog.locator('input')).toHaveValue('')
    await dialog.locator('input').fill('pagewell')
    await dialog.locator('button[type="submit"]').click()
    await waitReady(reader)
    expect((await readerState(reader)).relocation.totalPages).toBe(2)
    await reader.close()
    // opened, its title is read (the library could not read it without the password)
    await expect
      .poll(() => opened.library.evaluate(async () => (await window.folio.getLibrary()).books.some((b) => b.title === 'Pagewell Locked PDF')))
      .toBe(true)

    // without the password it says why it is not open, not that the file is damaged
    const again = await openReader(opened.app, opened.library, 'Pagewell Locked PDF')
    await again.locator('.dialog button[type="button"]').click()
    await expect(again.locator('.reader-overlay.error')).toBeVisible()
    await expect(again.locator('.reader-overlay.error')).toContainText('這個 PDF 有密碼保護')
    await expect(again.locator('.reader-overlay.error')).toContainText('沒有密碼就無法開啟')
    await again.close()
  })

  test('a book that cannot be opened does not hold up the ones added after it', async () => {
    // (the next book waited a minute for its title and cover)
    writeFileSync(join(dir, 'Broken.epub'), 'no zip at all')
    await opened.library.evaluate((paths) => window.folio.importFiles(paths), [join(dir, 'Broken.epub'), join(FIXTURES, 'alice.epub')])
    await expect
      .poll(() => opened.library.evaluate(async () => (await window.folio.getLibrary()).books.find((b) => b.originalPath?.endsWith('alice.epub'))?.author), { timeout: 15_000 })
      .toBe('Lewis Carroll')
  })
})

test.describe.serial('Pagewell home-made books', () => {
  let dir = ''
  let opened: Launched

  const chapter = (n: number, body = '', head = `<title>${n}</title>`): string =>
    `<?xml version="1.0" encoding="utf-8"?><!DOCTYPE html><html xmlns="http://www.w3.org/1999/xhtml"><head>${head}</head><body><p>始${n}。春風又綠江南岸。</p>${body}<p>明月何時照我還。終${n}。</p></body></html>`
  const NAV = `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>目錄</title></head><body><nav epub:type="toc"><ol><li><a href="ch1.xhtml">第一章</a></li><li><a href="ch2.xhtml">第二章</a></li><li><a href="ch3.xhtml">第三章</a></li></ol></nav></body></html>`

  /** A sound book of three chapters, with the files given in place of its own (null: left out). */
  async function writeBook(name: string, files: Record<string, string | null> = {}, opts: { title?: string; hrefs?: string[]; spine?: string; folder?: string } = {}): Promise<string> {
    const hrefs = opts.hrefs ?? ['ch1.xhtml', 'ch2.xhtml', 'ch3.xhtml']
    const all: Record<string, string | null> = {
      'META-INF/container.xml':
        '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
      'OEBPS/content.opf': `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${name}</dc:identifier><dc:title>${opts.title ?? name}</dc:title><dc:language>zh-TW</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>${hrefs.map((h, i) => `<item id="c${i + 1}" href="${h}" media-type="application/xhtml+xml"/>`).join('')}</manifest><spine>${opts.spine ?? '<itemref idref="c1"/><itemref idref="c2"/><itemref idref="c3"/>'}</spine></package>`,
      'OEBPS/nav.xhtml': NAV,
      'OEBPS/ch1.xhtml': chapter(1),
      'OEBPS/ch2.xhtml': chapter(2),
      'OEBPS/ch3.xhtml': chapter(3),
      ...files
    }
    const zip = new JSZip()
    for (const [path, text] of Object.entries(all)) if (text !== null) zip.file(`${opts.folder ?? ''}${path}`, text)
    const file = join(dir, `${name}.epub`)
    writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
    return file
  }

  async function importBooks(paths: string[]): Promise<void> {
    await opened.library.evaluate((p) => window.folio.importFiles(p), paths)
  }

  /** What a reader who turns every page of a book comes to see. */
  async function readThrough(title: string): Promise<string> {
    const reader = await openReader(opened.app, opened.library, title)
    await waitReady(reader)
    const shown = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText() as string)
    let text = await shown()
    for (let i = 0; i < 20 && !text.includes('終3'); i++) {
      await reader.keyboard.press('ArrowRight')
      await reader.waitForTimeout(250)
      text += ` ${await shown()}`
    }
    await reader.close()
    return text
  }
  /** Where each of the three chapters starts and ends. */
  const whole = (text: string): string => ['始1', '終1', '始2', '終2', '始3', '終3'].filter((m) => text.includes(m)).join(' ')
  const WHOLE = '始1 終1 始2 終2 始3 終3'

  test.beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'pagewell-e2e-homemade-'))
    opened = await launchApp()
  })

  test.afterAll(async () => {
    await opened?.app.close()
    rmSync(dir, { recursive: true, force: true })
  })

  test('a chapter with faults in its markup is shown whole', async () => {
    const faults: Record<string, string> = {
      // an entity XML does not know, an & of its own, a <br> left open, a control character
      'Nbsp 書': '<p>前&nbsp;後</p>',
      'Ampersand 書': '<p>AT&T</p>',
      'Open tag 書': '<p>一行<br>兩行</p>',
      'Control 書': `<p>有${String.fromCharCode(11)}字元</p>`
    }
    const paths = await Promise.all(Object.entries(faults).map(([name, body]) => writeBook(name, { 'OEBPS/ch2.xhtml': chapter(2, body, '<title/>') })))
    // XHTML in a file named .html: an empty <title/> took the whole chapter for the title
    paths.push(await writeBook('Html 書', { 'OEBPS/ch2.html': chapter(2, '<a id="x"/><p>中</p>', '<title/>') }, { hrefs: ['ch1.xhtml', 'ch2.html', 'ch3.xhtml'] }))
    await importBooks(paths)
    for (const name of [...Object.keys(faults), 'Html 書']) {
      const text = await readThrough(name)
      expect([name, whole(text)]).toEqual([name, WHOLE])
      expect(text).not.toContain('error on line')
    }
  })

  test('a book with a part missing or misnamed opens, and is read to its end', async () => {
    const books: [string, Promise<string>][] = [
      ['No contents 書', writeBook('No contents 書', { 'OEBPS/nav.xhtml': null })],
      // an & in the title makes the package document no XML
      ['春 & 秋', writeBook('Title 書', {}, { title: '春 & 秋' })],
      ['Other case 書', writeBook('Other case 書', {}, { hrefs: ['Ch1.xhtml', 'CH2.xhtml', 'ch3.XHTML'] })],
      ['In a folder 書', writeBook('In a folder 書', {}, { folder: 'mybook/' })],
      ['Spine 書', writeBook('Spine 書', {}, { spine: '<itemref idref="c1"/><itemref idref="nothing"/><itemref idref="c2"/><itemref idref="c3"/>' })]
    ]
    await importBooks(await Promise.all(books.map(([, path]) => path)))
    await expect.poll(() => opened.library.evaluate(async () => (await window.folio.getLibrary()).books.some((b) => b.title === '春 & 秋')), { timeout: 15_000 }).toBe(true)
    for (const [title] of books) expect([title, whole(await readThrough(title))]).toEqual([title, WHOLE])
  })

  for (const [name, what] of [
    ['Two of three 書', 'does not hold'],
    ['Two and a half 書', 'holds damaged']
  ]) test(`a chapter the book lists but ${what} holds nobody up, either way`, async () => {
    const DAMAGED = '這本書的這一部分已經損壞，無法顯示。'
    if (what === 'does not hold') await importBooks([await writeBook(name, { 'OEBPS/ch2.xhtml': null })])
    else {
      const file = await writeBook(name)
      const bytes = await (await JSZip.loadAsync(readFileSync(file))).generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
      const at = bytes.indexOf('OEBPS/ch2.xhtml') + 'OEBPS/ch2.xhtml'.length
      writeFileSync(file, bytes.fill(0xff, at + 2, at + 40))
      await importBooks([file])
    }
    const reader = await openReader(opened.app, opened.library, name)
    await waitReady(reader)
    const shown = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText() as string)
    /** Turns on to the next chapter that is there, or back: a damaged one has a page that says so. */
    const turn = async (key: string, to: string): Promise<void> => {
      if (what === 'holds damaged') {
        await reader.keyboard.press(key)
        await expect.poll(shown).toContain(DAMAGED)
      }
      await reader.keyboard.press(key)
      await expect.poll(shown).toContain(to)
    }
    await expect.poll(shown).toContain('終1')
    await turn('ArrowRight', '始3')
    // (a blank page stood where the chapter was to be)
    await turn('ArrowLeft', '終1')
    // a click on it in the contents leaves the page as it is, or shows what is wrong with it
    await reader.click('button[aria-label="目錄"]')
    await reader.click('.toc-row >> nth=1')
    await reader.waitForTimeout(800)
    expect(await shown()).toContain(what === 'holds damaged' ? DAMAGED : '終1')
    await reader.keyboard.press('Escape')
    await reader.keyboard.press('ArrowRight')
    await expect.poll(shown).toContain('始3')
    // the search goes through the others, and says when there was one it could not read
    await reader.click('button[aria-label="搜尋"]')
    await reader.fill('.search-panel input', '終')
    await expect(reader.locator('.search-status:not(.search-unread)')).toHaveText('2 個結果')
    await expect(reader.locator('.search-unread')).toHaveText(what === 'holds damaged' ? ['這本書有 1 個部分讀不到，沒有搜尋'] : [])
    await reader.close()
  })

  test('a book added to the library leaves none of its files in memory', async () => {
    const { library } = opened
    const file = await writeBook('Let go 書', { 'OEBPS/book.css': '@font-face { font-family: x; src: url(none.ttf) }' })
    const zip = await JSZip.loadAsync(readFileSync(file))
    const opf = await zip.file('OEBPS/content.opf')!.async('string')
    zip.file('OEBPS/content.opf', opf.replace('</manifest>', '<item id="p" href="p.png" media-type="image/png" properties="cover-image"/><item id="css" href="book.css" media-type="text/css"/></manifest>'))
    zip.file('OEBPS/p.png', blackPng(60))
    writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
    await library.evaluate(() => {
      const { createObjectURL, revokeObjectURL } = URL
      const seen = { made: 0, held: new Set<string>() }
      ;(window as any).__files = { seen, restore: () => Object.assign(URL, { createObjectURL, revokeObjectURL }) }
      URL.createObjectURL = (blob: Blob) => {
        const address = createObjectURL.call(URL, blob)
        seen.made++
        seen.held.add(address)
        return address
      }
      URL.revokeObjectURL = (address: string) => {
        seen.held.delete(address)
        revokeObjectURL.call(URL, address)
      }
    })
    await importBooks([file])
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.some((b) => b.title === 'Let go 書' && b.metadataReady && b.hasCover))).toBe(true)
    await expect.poll(() => library.evaluate(() => [(window as any).__files.seen.made > 0, (window as any).__files.seen.held.size])).toEqual([true, 0])
    await library.evaluate(() => (window as any).__files.restore())
  })

  // 11.png had the address of 1.png put into its own, and wasn't shown; and after a file that the
  // book lists and doesn't have, each picture was the one after it
  test('each picture of a book is its own, whatever the files are named and whichever is missing or unnamed', async () => {
    const names = ['none.png', '1.png', '2.png', 'damaged.png', '11.png', '21.png', '112.png', 'Pic 3.png']
    /** Each picture is as wide as its place in the list says. */
    const width = (name: string): number => 20 + 7 * names.indexOf(name)
    const text = 'The picture is in the file 1.png, and its styles in book.css.'
    const page = `<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>Pictures</title><style type="text/css">body > p#styled { color: rgb(200, 0, 0) }</style><link rel="stylesheet" type="text/css" href="book.css"/></head><body><p>${text}</p>${names.map((n) => `<p><img src="${n === 'Pic 3.png' ? './pic%203.PNG' : n}" alt="${n}"/></p>`).join('')}<p id="styled">Styled.</p></body></html>`
    const file = await writeBook('Pictures by number 書', { 'OEBPS/ch1.xhtml': page })
    const zip = await JSZip.loadAsync(readFileSync(file))
    const opf = await zip.file('OEBPS/content.opf')!.async('string')
    const listed = names.map((n, i) => `<item id="p${i}" href="${n.replace(' ', '%20')}" media-type="image/png"/>`).join('')
    zip.file('OEBPS/content.opf', opf.replace('</manifest>', `<item id="nothing" media-type="image/png"/><item id="percent" href="100%.css" media-type="text/css"/>${listed}<item id="css" href="book.css" media-type="text/css"/></manifest>`))
    zip.file('OEBPS/book.css', '#styled { background: url(11.png) }')
    for (const n of names) if (n !== 'none.png') zip.file(`OEBPS/${n}`, blackPng(width(n), 40))
    const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
    const at = bytes.indexOf('OEBPS/damaged.png') + 'OEBPS/damaged.png'.length
    writeFileSync(file, bytes.fill(0xff, at + 2, at + 40))
    await importBooks([file])
    const reader = await openReader(opened.app, opened.library, 'Pictures by number 書')
    await waitReady(reader)
    const shown = (): Promise<{ text: string; widths: Record<string, number>; styled: number; colour: string }> =>
      reader.evaluate(async () => {
        const doc = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')!.contentDocument!
        const picture = new Image()
        picture.src = /url\("(.*?)"\)/.exec(doc.defaultView!.getComputedStyle(doc.getElementById('styled')!).backgroundImage)?.[1] ?? ''
        await picture.decode().catch(() => undefined)
        return {
          text: doc.querySelector('p')!.textContent!.replace(/\u00ad/g, ''),
          widths: Object.fromEntries([...doc.images].map((img) => [img.alt, img.naturalWidth])),
          styled: picture.naturalWidth,
          // (a rule of the chapter's own, whose > came as &gt;)
          colour: doc.defaultView!.getComputedStyle(doc.getElementById('styled')!).color
        }
      })
    const whole = names.filter((n) => n !== 'none.png' && n !== 'damaged.png')
    await expect.poll(shown).toEqual({ text, widths: { ...Object.fromEntries(whole.map((n) => [n, width(n)])), 'none.png': 0, 'damaged.png': 0 }, styled: width('11.png'), colour: 'rgb(200, 0, 0)' })
    await reader.close()
  })
})

test.describe.serial('Pagewell hostile books', () => {
  test("a book can't load files from the PC or a network share", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pagewell-e2e-hostile-'))
    // a picture outside the app, which the book names by its file: URL
    const picture = join(dir, 'secret.png')
    writeFileSync(picture, readFileSync(join(ROOT, 'resources', 'icon.png')))
    const local = `file:///${picture.replace(/\\/g, '/')}`
    const chapter = `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>c</title></head><body>
      <p>Hostile book text.</p>
      <img id="local" src="${local}" alt=""/>
      <img id="share" src="file://pagewell-share.invalid/share/x.png" alt=""/>
      <iframe id="file" src="${local}"></iframe>
    </body></html>`
    const zip = new JSZip()
    zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
    zip.file(
      'META-INF/container.xml',
      '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
    )
    zip.file(
      'OEBPS/content.opf',
      '<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">hostile</dc:identifier><dc:title>Hostile</dc:title><dc:language>en</dc:language></metadata><manifest><item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="ch1"/></spine></package>'
    )
    zip.file('OEBPS/ch1.xhtml', chapter)
    writeFileSync(join(dir, 'hostile.epub'), await zip.generateAsync({ type: 'nodebuffer' }))
    const { app, library } = await launchApp()
    try {
      await library.evaluate((p) => window.folio.importFiles(p), [join(dir, 'hostile.epub')])
      await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.some((b) => b.metadataReady && b.title === 'Hostile'))).toBe(true)
      const reader = await openReader(app, library, 'Hostile')
      await waitReady(reader)
      const shown = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText() as string)
      await expect.poll(shown).toContain('Hostile book text.')
      // (give the loads time to fail or, without the guard, to arrive)
      await reader.waitForTimeout(1500)
      const loaded = await reader.evaluate(() => {
        const doc = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')?.contentDocument
        const width = (id: string): number => (doc?.getElementById(id) as HTMLImageElement | null)?.naturalWidth ?? -1
        let framed = ''
        try {
          framed = (doc?.getElementById('file') as HTMLIFrameElement | null)?.contentDocument?.body?.innerHTML ?? ''
        } catch {
          framed = ''
        }
        return { local: width('local'), share: width('share'), framed: framed.length }
      })
      expect(loaded).toEqual({ local: 0, share: 0, framed: 0 })
      await reader.close()
    } finally {
      await app.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

test.describe.serial('Pagewell Kindle books', () => {
  // AZW3 (KF8), a .mobi carrying both MOBI and KF8 (as Calibre and kindlegen make them), and an
  // old MOBI, all made by Calibre from alice-one-file.epub; pictures and vertical lines too
  const KINDLE = ['alice.azw3', 'alice.mobi', 'alice-old.mobi', 'pictures.azw3', 'pictures-old.mobi', 'vertical.azw3']
  const CHAPTERS = ['CHAPTER I. Down the Rabbit-Hole', 'CHAPTER II. The Pool of Tears', 'CHAPTER III. A Caucus-Race and a Long Tale']
  let dir = ''
  let opened: Launched

  /** The reader window of the book imported from a file of this name. */
  async function openFile(name: string): Promise<Page> {
    const id = await opened.library.evaluate(
      async (n) => (await window.folio.getLibrary()).books.find((b) => b.originalPath?.endsWith(n))?.id,
      name
    )
    if (!id) throw new Error(`no book from ${name}`)
    const [page] = await Promise.all([
      opened.app.waitForEvent('window', (p) => p.url().includes(id)),
      opened.library.evaluate((bookId) => window.folio.openBook(bookId), id)
    ])
    await page.waitForLoadState('domcontentloaded')
    return page
  }

  const bookFrom = async (name: string): Promise<any> =>
    opened.library.evaluate(async (n) => (await window.folio.getLibrary()).books.find((b) => b.originalPath?.endsWith(n)), name)

  test.beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'pagewell-e2e-kindle-'))
    // a book sold with DRM (its text marked encrypted), and a Kindle book in KFX
    const locked = readFileSync(join(FIXTURES, 'alice.azw3'))
    locked.writeUInt16BE(2, locked.readUInt32BE(78) + 12)
    writeFileSync(join(dir, 'Locked Alice.azw3'), locked)
    writeFileSync(join(dir, 'Kfx book.azw'), Buffer.concat([Buffer.from('CONT'), Buffer.alloc(200)]))
    opened = await launchApp()
    await importFixtures(opened.library, KINDLE)
    await opened.library.evaluate((p) => window.folio.importFiles(p), [join(dir, 'Locked Alice.azw3'), join(dir, 'Kfx book.azw')])
    await expect
      .poll(async () => opened.library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length), { timeout: 30_000 })
      .toBe(KINDLE.length + 2)
  })

  test.afterAll(async () => {
    await opened?.app.close()
    rmSync(dir, { recursive: true, force: true })
  })

  test('MOBI and AZW3: the title, author and cover come from the file, the list names the format', async () => {
    for (const name of ['alice.azw3', 'alice.mobi', 'alice-old.mobi']) {
      expect(await bookFrom(name)).toMatchObject({ title: 'Alice in One File', author: 'Lewis Carroll', format: 'mobi' })
    }
    expect((await bookFrom('alice.azw3')).hasCover).toBe(true)
    expect((await bookFrom('alice.mobi')).hasCover).toBe(true)
    expect((await bookFrom('alice-old.mobi')).hasCover).toBeFalsy()
    expect(await bookFrom('vertical.azw3')).toMatchObject({ title: '西遊記（直排本）', author: '吳承恩', language: 'zh' })
    // a book locked by DRM still has its title in the library
    expect((await bookFrom('Locked Alice.azw3')).title).toBe('Alice in One File')
    await opened.library.evaluate(() => window.folio.updateSettings({ libraryView: 'list' }))
    await opened.library.getByRole('button', { name: '全部', exact: true }).click()
    await expect.poll(() => opened.library.locator('.book-list .bl-kind').allTextContents()).toEqual(expect.arrayContaining(['AZW3', 'MOBI', 'AZW']))
    await opened.library.evaluate(() => window.folio.updateSettings({ libraryView: 'grid' }))
  })

  test("opened as an EPUB is: the text, the contents, the book's own links", async () => {
    for (const name of ['alice.azw3', 'alice.mobi', 'alice-old.mobi']) {
      const reader = await openFile(name)
      await waitReady(reader)
      expect([name, ((await readerState(reader)).toc as { label: string }[]).map((item) => item.label)]).toEqual([name, CHAPTERS])
      const shown = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText() as string)
      await expect.poll(shown).toContain('Alice was beginning to get very tired')
      // the contents page the book carries at its end: its link goes to chapter II
      await reader.evaluate(() => (window as any).__folioReader.getEngine().goTo('part0005.xhtml'))
      const chapter = async (): Promise<string> => (await readerState(reader)).relocation.chapterLabel ?? ''
      await expect
        .poll(() =>
          reader.evaluate(() => {
            for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
              const link = [...(frame.contentDocument?.querySelectorAll('a') ?? [])].find((a) => a.textContent?.includes('The Pool of Tears'))
              if (link) {
                link.click()
                return true
              }
            }
            return false
          })
        )
        .toBe(true)
      await expect.poll(chapter).toMatch(/^CHAPTER II\./)
      await expect.poll(shown).toContain('Curiouser and curiouser')
      await reader.close()
    }
  })

  test('pictures in a MOBI and an AZW3 are shown', async () => {
    for (const name of ['pictures.azw3', 'pictures-old.mobi']) {
      const reader = await openFile(name)
      await waitReady(reader)
      const pictures = (): Promise<number[]> =>
        reader.evaluate(() =>
          [...document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')].flatMap((frame) =>
            [...(frame.contentDocument?.querySelectorAll('img') ?? [])].map((img) => img.naturalWidth)
          )
        )
      await expect.poll(async () => [name, (await pictures()).length]).toEqual([name, 2])
      expect((await pictures()).every((width) => width > 0)).toBe(true)
      await reader.close()
    }
  })

  test('a highlight and the place read are there when the book is opened again', async () => {
    const reader = await openFile('alice.azw3')
    await waitReady(reader)
    await reader.click('button[aria-label="目錄"]')
    await reader.click('.toc-row:has-text("CHAPTER II")')
    await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toMatch(/^CHAPTER II\./)
    await selectWords(reader, () => {
      for (const iframe of document.querySelectorAll('.reader-viewport iframe')) {
        const doc = (iframe as HTMLIFrameElement).contentDocument
        const win = (iframe as HTMLIFrameElement).contentWindow
        if (!doc || !win) continue
        const p = [...doc.querySelectorAll('p')].find((el) => {
          const r = el.getBoundingClientRect()
          const fr = iframe.getBoundingClientRect()
          return (el.textContent ?? '').length > 60 && fr.left + r.left >= 0 && fr.left + r.left < window.innerWidth
        })
        const node = p && document.createTreeWalker(p, NodeFilter.SHOW_TEXT).nextNode()
        if (!node) continue
        const range = doc.createRange()
        range.setStart(node, 0)
        range.setEnd(node, Math.min(30, node.textContent!.length))
        return range
      }
      return null
    })
    await reader.click('.sel-color >> nth=2')
    await expect.poll(async () => (await readerState(reader)).data.annotations.length).toBe(1)
    const marked = (await readerState(reader)).data.annotations[0].cfi
    await reader.waitForTimeout(800)
    const saved = (await readerState(reader)).relocation.location
    await reader.close()

    // the same file makes the same book: the place and the highlight point at the same words
    const again = await openFile('alice.azw3')
    await waitReady(again)
    await expect.poll(async () => (await readerState(again)).relocation.location).toBe(saved)
    expect((await readerState(again)).relocation.chapterLabel).toMatch(/^CHAPTER II\./)
    expect((await readerState(again)).data.annotations[0].cfi).toBe(marked)
    await expect(again.locator('svg g.folio-hl, g[ref="folio-hl"]').first()).toBeAttached()
    await again.close()
  })

  test('a Chinese AZW3 set in vertical lines opens in them', async () => {
    const reader = await openFile('vertical.azw3')
    await waitReady(reader)
    expect(await reader.evaluate(() => (window as any).__folioReader.useReader.getState().verticalBook)).toBe(true)
    const shown = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText() as string)
    await expect.poll(shown).toContain('蓋聞天地之數')
    await reader.close()
  })

  test('a Kindle book locked by DRM, or in KFX, says why it does not open', async () => {
    const failure = async (name: string): Promise<string> => {
      const reader = await openFile(name)
      await expect(reader.locator('.reader-overlay.error')).toBeVisible({ timeout: 20_000 })
      const text = (await reader.locator('.reader-overlay.error').textContent()) ?? ''
      await reader.close()
      return text
    }
    expect(await failure('Locked Alice.azw3')).toContain('版權保護')
    const kfx = await failure('Kfx book.azw')
    expect(kfx).toContain('頁頁無法開啟這種 Kindle 格式')
    expect(kfx).toContain('KFX')
  })
})

test.describe.serial('Pagewell sync folder', () => {
  test('a library kept in a cloud folder picks up changes made by another PC', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'pagewell-e2e-sync-'))
    const cloud = mkdtempSync(join(tmpdir(), 'pagewell-e2e-cloud-'))
    const shared = join(cloud, 'Pagewell Library')
    mkdirSync(shared)
    writeFileSync(join(userData, 'library-location.json'), JSON.stringify({ path: shared }))
    const launched = await launchApp(userData)
    const { app, library } = launched
    try {
      const info = await library.evaluate(() => window.folio.getSyncInfo())
      expect(info.enabled).toBe(true)
      expect(info.path).toBe(shared)
      await importFixtures(library, ['alice.epub'])
      const file = join(shared, 'library.json')
      await expect.poll(() => existsSync(file) && readFileSync(file, 'utf8').includes('Lewis Carroll')).toBe(true)
      await library.waitForTimeout(500)

      // Settings shows sync on, with the folder
      await library.keyboard.press('Control+,')
      await expect(library.locator('.settings-page button[role="switch"][aria-label*="同步"]')).toHaveAttribute('aria-checked', 'true')
      await expect(library.locator('.settings-page')).toContainText(shared)

      // "another PC" renames the book and adds a highlight-free bookmark
      const json = JSON.parse(readFileSync(file, 'utf8'))
      const id = json.books[0].id as string
      json.books[0].title = '愛麗絲（另一台電腦）'
      writeFileSync(file, JSON.stringify(json))
      await library.click('nav >> text="全部"')
      await expect(library.locator(`.book-tile[data-book-id="${id}"]`)).toHaveAttribute('title', /另一台電腦/)
      writeFileSync(join(shared, 'data', `${id}.json`), JSON.stringify({ annotations: [], bookmarks: [{ id: 'bm1', cfi: 'epubcfi(/6/8!/4/2/1:0)', createdAt: 1 }] }))
      await expect
        .poll(async () => (await library.evaluate((bookId) => window.folio.getBookData(bookId), id)).bookmarks.length)
        .toBe(1)
    } finally {
      await app.close()
      rmSync(cloud, { recursive: true, force: true })
    }
  })

  test('a highlight that is only in the copy a cloud drive put aside comes to the open book, and stays', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'pagewell-e2e-sync-'))
    const cloud = mkdtempSync(join(tmpdir(), 'pagewell-e2e-cloud-'))
    const shared = join(cloud, 'Pagewell Library')
    mkdirSync(shared)
    writeFileSync(join(userData, 'library-location.json'), JSON.stringify({ path: shared }))
    const { app, library } = await launchApp(userData)
    try {
      await importFixtures(library, ['alice.epub'])
      const reader = await openReader(app, library, 'Alice')
      await waitReady(reader)
      const id = await library.evaluate(async () => (await window.folio.getLibrary()).books[0].id)
      const quotes = (): Promise<string[]> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().data.annotations.map((a: any) => a.text))
      const highlight = (n: number): object => ({ id: `other${n}`, cfi: `epubcfi(/6/8!/4/${2 * n},/1:0,/1:4)`, text: `marked on PC ${n}`, color: 'pink', createdAt: n, updatedAt: n })
      writeFileSync(join(shared, 'data', `${id}-LAPTOP.json`), JSON.stringify({ location: 'epubcfi(/6/20)', annotations: [highlight(2)], bookmarks: [] }))
      await expect.poll(quotes, { timeout: 20_000 }).toEqual(['marked on PC 2'])
      // the place is this PC's, and what the window saves next keeps the highlight
      const before = (await readerState(reader)).relocation.location
      await reader.keyboard.press('ArrowRight')
      await expect.poll(async () => (await readerState(reader)).relocation.location).not.toBe(before)
      const saved = (): any => JSON.parse(readFileSync(join(shared, 'data', `${id}.json`), 'utf8'))
      await expect.poll(() => saved().location).toBe((await readerState(reader)).relocation.location)
      expect(saved().annotations.map((a: any) => a.text)).toEqual(['marked on PC 2'])
      await reader.close()
    } finally {
      await app.close()
      for (const dir of [userData, cloud]) rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
    }
  })
})

test.describe.serial('Pagewell upgrade from Folio', () => {
  test('the first start copies the library of Folio (the earlier name) and keeps the old folder', async () => {
    const root = mkdtempSync(join(tmpdir(), 'pagewell-e2e-upgrade-'))
    const oldLibrary = join(root, 'Folio', 'library', 'library.json')
    try {
      // a profile of the earlier version, with one book
      const old = await launchApp(join(root, 'Folio'))
      try {
        await importFixtures(old.library, ['alice.epub'])
        await expect.poll(() => existsSync(oldLibrary) && readFileSync(oldLibrary, 'utf8').includes('Lewis Carroll')).toBe(true)
      } finally {
        await old.app.close()
      }
      const before = readFileSync(oldLibrary, 'utf8')

      const { app, library } = await launchApp(join(root, 'Pagewell'))
      try {
        await expect(library.locator('.app-titlebar-brand')).toHaveText('頁頁')
        const books = await library.evaluate(async () => (await window.folio.getLibrary()).books.map((b) => b.title))
        expect(books).toEqual([expect.stringContaining('Alice')])
        const info = await library.evaluate(() => window.folio.getSyncInfo())
        expect(info.path).toBe(join(root, 'Pagewell', 'library'))
        // the book file came along, and the old folder is left as it was
        const { fileName } = JSON.parse(before).books[0]
        expect(existsSync(join(root, 'Pagewell', 'library', 'books', fileName))).toBe(true)
        expect(readFileSync(oldLibrary, 'utf8')).toBe(before)
      } finally {
        await app.close()
      }
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

test.describe.serial('Pagewell new versions', () => {
  // A stand-in for GitHub's "latest release" answer.
  let latestTag = 'v9.9.9'
  let requests = 0
  const server = createServer((_req, res) => {
    requests++
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({
        tag_name: latestTag,
        html_url: `https://github.com/ryandev0505/pagewell/releases/tag/${latestTag}`,
        draft: false,
        prerelease: false
      })
    )
  })
  let env: Record<string, string>

  test.beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    env = { PAGEWELL_UPDATE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/latest` }
  })
  test.afterAll(() => {
    server.close()
  })

  test('a new version shows a notice until it is closed', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'pagewell-update-'))
    const first = await launchApp(userData, env)
    try {
      const bar = first.library.locator('.info-bar')
      await expect(bar).toContainText('有新版本')
      await expect(bar).toContainText('頁頁 9.9.9 已推出。')
      await expect(bar.getByRole('button', { name: '下載' })).toBeVisible()
      // Settings tells it in its own card, with Download in place of Check for Updates
      await first.library.keyboard.press('Control+,')
      const card = first.library.locator('.settings-card', { hasText: '頁頁 9.9.9 已推出。' })
      await expect(card.getByRole('button', { name: '下載' })).toBeVisible()
      await expect(first.library.locator('.info-bar')).toHaveCount(0)
      await first.library.click('nav >> text="全部"')
      await bar.getByRole('button', { name: '關閉' }).click()
      await expect(bar).toHaveCount(0)
      await expect
        .poll(() => first.library.evaluate(async () => (await window.folio.getLibrary()).settings.dismissedUpdate))
        .toBe('9.9.9')
    } finally {
      await first.app.close()
    }

    // the closed version stays closed after a restart; a later one shows again
    const second = await launchApp(userData, env)
    try {
      await expect.poll(() => second.library.evaluate(async () => (await window.folio.getUpdateStatus()).state)).toBe('available')
      await expect(second.library.locator('.info-bar')).toHaveCount(0)
      latestTag = 'v9.10.0'
      await second.library.evaluate(() => window.folio.checkForUpdates())
      await expect(second.library.locator('.info-bar')).toContainText('頁頁 9.10.0 已推出。')
    } finally {
      await second.app.close()
    }
  })

  test('up to date, and not asked when turned off', async () => {
    latestTag = 'v0.0.1'
    const userData = mkdtempSync(join(tmpdir(), 'pagewell-update-'))
    const first = await launchApp(userData, env)
    try {
      await expect.poll(() => first.library.evaluate(async () => (await window.folio.getUpdateStatus()).state)).toBe('current')
      await expect(first.library.locator('.empty-state h2')).toBeVisible()
      await first.library.keyboard.press('Control+,')
      await expect(first.library.locator('.settings-card', { hasText: '已是最新版本。' })).toBeVisible()
      await expect(first.library.locator('.info-bar')).toHaveCount(0)
      await first.library.locator('.settings-card', { hasText: '自動檢查更新' }).getByRole('switch').click()
      await expect
        .poll(() => first.library.evaluate(async () => (await window.folio.getLibrary()).settings.checkForUpdates))
        .toBe(false)
    } finally {
      await first.app.close()
    }
    const before = requests
    const second = await launchApp(userData, env)
    try {
      await second.library.waitForTimeout(1500)
      expect(requests).toBe(before)
      expect((await second.library.evaluate(() => window.folio.getUpdateStatus())).state).toBe('idle')
    } finally {
      await second.app.close()
    }
  })
})

test.describe.serial('Pagewell in the Microsoft Store', () => {
  // PAGEWELL_STORE_APP=1 stands in for the Store version; opening the Store is only recorded
  const env = { PAGEWELL_STORE_APP: '1' }

  /** Selects a passage on the page shown and makes a quote card of it, copied. */
  async function makeCard(reader: Page): Promise<void> {
    await selectWords(reader, () => {
      for (const iframe of document.querySelectorAll('.reader-viewport iframe')) {
        const doc = (iframe as HTMLIFrameElement).contentDocument
        const win = (iframe as HTMLIFrameElement).contentWindow
        if (!doc || !win) continue
        const fr = iframe.getBoundingClientRect()
        const view = document.querySelector('.reader-viewport')!.getBoundingClientRect()
        // a text of some length that starts on the page shown
        const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
        let node: Node | null = null
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          if ((n.textContent ?? '').trim().length < 40) continue
          const probe = doc.createRange()
          probe.setStart(n, 0)
          probe.setEnd(n, 1)
          const r = probe.getBoundingClientRect()
          if (fr.left + r.left >= view.left && fr.left + r.left < view.right - 60 && fr.top + r.top >= view.top && fr.top + r.top < view.bottom - 60) {
            node = n
            break
          }
        }
        if (!node) continue
        const range = doc.createRange()
        range.setStart(node, 0)
        range.setEnd(node, Math.min(40, node.textContent!.length))
        return range
      }
      return null
    })
    await reader.click('.sel-actions button:has-text("做成卡片")')
    const dialog = reader.locator('.card-dialog')
    await dialog.locator('button:has-text("複製圖片")').click()
    await expect(reader.locator('.toast:has-text("已複製圖片")')).toBeVisible({ timeout: 20_000 })
    await reader.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  }

  /** Turns from the last page of a chapter into the next one. */
  async function endAChapter(reader: Page): Promise<void> {
    const state = (): Promise<any> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation)
    await expect.poll(async () => (await state())?.pagesLeftInChapter, { timeout: 60_000 }).toBeDefined()
    // the third chapter's start, then a page back: the second chapter's last page
    const third = await reader.evaluate(async () => {
      const { getEngine, useReader } = (window as any).__folioReader
      const toc = useReader.getState().toc as { label: string }[]
      const item = toc.find((t) => /CHAPTER III\b/.test(t.label)) ?? toc[4]
      await getEngine().goToToc(item)
      return item.label
    })
    // Wait for the jump itself: the place the book opened at may be any chapter (even the
    // second's last page, when the last run's final turn was not saved), and reading the
    // chapter before the jump lands makes the turns below finish too early.
    await expect.poll(async () => (await state())?.chapterLabel).toBe(third)
    const second = (await state()).chapterId
    await reader.keyboard.press('ArrowLeft')
    await expect.poll(async () => (await state())?.chapterId).not.toBe(second)
    await expect.poll(async () => (await state())?.pagesLeftInChapter).toBe(0)
    await reader.keyboard.press('ArrowRight')
    await expect.poll(async () => (await state())?.chapterId).toBe(second)
  }

  /** A library whose reading days are the given number of days before today. */
  function readOn(userData: string, daysBefore: number[]): void {
    const file = join(userData, 'library', 'library.json')
    const saved = JSON.parse(readFileSync(file, 'utf8'))
    const key = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    saved.stats = { days: Object.fromEntries(daysBefore.map((n) => [key(new Date(Date.now() - n * 86_400_000)), 900])) }
    writeFileSync(file, JSON.stringify(saved))
  }

  test('asks once, in the reader, right after a quote card; reading goes on meanwhile', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'pagewell-store-'))
    const first = await launchApp(userData, env)
    try {
      const { app, library } = first
      await expect(library.locator('.empty-state h2')).toBeVisible()
      // Settings › About offers a rating at any time
      await library.keyboard.press('Control+,')
      await expect(library.locator('.settings-card', { hasText: '在 Microsoft Store 評分' })).toBeVisible()
      await importFixtures(library, ['alice.epub'])
      // the library itself never asks, not even after a finished book (the old moment)
      const id = await library.evaluate(async () => (await window.folio.getLibrary()).books[0].id)
      await library.evaluate((bookId) => window.folio.updateBook(bookId, { finished: true }), id)
      await library.click('nav >> text="全部"')
      await expect(library.locator('.book-tile')).toHaveCount(1)
      await expect(library.locator('[data-testid="rating-ask"], [data-testid="rating-bar"]')).toHaveCount(0)
      await library.evaluate((bookId) => window.folio.updateBook(bookId, { finished: false }), id)

      const reader = await openReader(app, library, 'Alice')
      await waitReady(reader)
      // the first day, at the end of a chapter: not yet
      await endAChapter(reader)
      await reader.waitForTimeout(500)
      await expect(reader.locator('[data-testid="rating-ask"]')).toHaveCount(0)
      // a quote card made: now
      await makeCard(reader)
      const ask = reader.locator('[data-testid="rating-ask"]')
      await expect(ask).toContainText('喜歡頁頁嗎？')
      // it gates nothing: the pages turn under it
      const place = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)
      const here = await place()
      await reader.keyboard.press('ArrowRight')
      await expect.poll(place).not.toBe(here)
      await expect(ask).toBeVisible()
      await ask.getByRole('button', { name: '評分' }).click()
      await expect(ask).toHaveCount(0)
      expect(await app.evaluate(() => (globalThis as { pagewellStoreReviewOpened?: boolean }).pagewellStoreReviewOpened)).toBe(true)
      await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).settings.ratingAsked)).toBe(true)
      await reader.close()
    } finally {
      await first.app.close()
    }

    // never again
    const second = await launchApp(userData, env)
    try {
      const reader = await openReader(second.app, second.library, 'Alice')
      await waitReady(reader)
      await makeCard(reader)
      await reader.waitForTimeout(500)
      await expect(reader.locator('[data-testid="rating-ask"]')).toHaveCount(0)
      await reader.close()
    } finally {
      await second.app.close()
    }
  })

  test('asks on the third day of reading, at the end of a chapter; No thanks is an answer too', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'pagewell-store-'))
    const setup = await launchApp(userData, env)
    await importFixtures(setup.library, ['alice.epub'])
    await setup.app.close()
    // read yesterday only: today is the second day
    readOn(userData, [1])
    let run = await launchApp(userData, env)
    try {
      const reader = await openReader(run.app, run.library, 'Alice')
      await waitReady(reader)
      await endAChapter(reader)
      await reader.waitForTimeout(500)
      await expect(reader.locator('[data-testid="rating-ask"]')).toHaveCount(0)
    } finally {
      await run.app.close()
    }
    // read the day before yesterday too: today is the third day
    readOn(userData, [1, 2])
    run = await launchApp(userData, env)
    try {
      const reader = await openReader(run.app, run.library, 'Alice')
      await waitReady(reader)
      // not on opening, nor in the middle of a chapter
      await reader.waitForTimeout(500)
      const ask = reader.locator('[data-testid="rating-ask"]')
      await expect(ask).toHaveCount(0)
      await endAChapter(reader)
      await expect(ask).toBeVisible()
      // shown is asked: it counts before any answer
      await expect.poll(() => run.library.evaluate(async () => (await window.folio.getLibrary()).settings.ratingAsked)).toBe(true)
      await ask.getByRole('button', { name: '不用了' }).click()
      await expect(ask).toHaveCount(0)
      expect(await run.app.evaluate(() => (globalThis as { pagewellStoreReviewOpened?: boolean }).pagewellStoreReviewOpened)).toBeFalsy()
    } finally {
      await run.app.close()
    }
  })

  test('an ask left unanswered, the window closed on it, does not come back', async () => {
    const userData = mkdtempSync(join(tmpdir(), 'pagewell-store-'))
    const setup = await launchApp(userData, env)
    await importFixtures(setup.library, ['alice.epub'])
    await setup.app.close()
    readOn(userData, [1, 2])
    let run = await launchApp(userData, env)
    try {
      const reader = await openReader(run.app, run.library, 'Alice')
      await waitReady(reader)
      await endAChapter(reader)
      await expect(reader.locator('[data-testid="rating-ask"]')).toBeVisible()
      await reader.close()
    } finally {
      await run.app.close()
    }
    run = await launchApp(userData, env)
    try {
      const reader = await openReader(run.app, run.library, 'Alice')
      await waitReady(reader)
      await endAChapter(reader)
      await makeCard(reader)
      await reader.waitForTimeout(500)
      await expect(reader.locator('[data-testid="rating-ask"]')).toHaveCount(0)
    } finally {
      await run.app.close()
    }
  })

  test('the GitHub version never asks', async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, ['alice.epub'])
      const reader = await openReader(app, library, 'Alice')
      await waitReady(reader)
      // the end of a chapter, and a quote card: no ask
      await endAChapter(reader)
      await makeCard(reader)
      await reader.waitForTimeout(500)
      await expect(reader.locator('[data-testid="rating-ask"]')).toHaveCount(0)
      await reader.close()
      await library.keyboard.press('Control+,')
      await expect(library.locator('.settings-card', { hasText: '在 Microsoft Store 評分' })).toHaveCount(0)
    } finally {
      await app.close()
    }
  })
})

test.describe.serial('Pagewell free books while gutenberg.org is down', () => {
  test("covers and downloads come from the mirror when gutenberg.org doesn't answer", async () => {
    test.setTimeout(120_000)
    const { app, library } = await launchApp()
    try {
      // Offline: the catalogue lists Alice, www.gutenberg.org takes every request and never
      // answers, and Project Gutenberg's mirror has the book and its cover.
      const epub = readFileSync(join(FIXTURES, 'alice.epub')).toString('base64')
      await app.evaluate(({ session, nativeImage }, epubBase64) => {
        const g = globalThis as unknown as { __gutenbergAsked: number }
        g.__gutenbergAsked = 0
        const alice = {
          id: 11,
          title: "Alice's Adventures in Wonderland",
          authors: [{ name: 'Carroll, Lewis' }],
          languages: ['en'],
          formats: {
            'application/epub+zip': 'https://www.gutenberg.org/ebooks/11.epub3.images',
            'image/jpeg': 'https://www.gutenberg.org/cache/epub/11/pg11.cover.medium.jpg'
          }
        }
        const pixel = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
        const cover = nativeImage.createFromDataURL(`data:image/png;base64,${pixel}`).resize({ width: 120, height: 180 }).toJPEG(80)
        for (const ses of [session.defaultSession, session.fromPartition('store-net')]) {
          ses.protocol.handle('https', (req) => {
            const url = new URL(req.url)
            if (url.hostname === 'gutendex.com') {
              const results = url.search.includes('topic=') ? [] : [alice]
              return new Response(JSON.stringify({ results }), { headers: { 'content-type': 'application/json' } })
            }
            if (url.hostname === 'www.gutenberg.org') {
              g.__gutenbergAsked++
              return new Promise<Response>(() => undefined)
            }
            if (url.hostname === 'gutenberg.pglaf.org' && url.pathname === '/cache/epub/11/pg11-images-3.epub') {
              return new Response(Buffer.from(epubBase64, 'base64'), { headers: { 'content-type': 'application/epub+zip' } })
            }
            if (url.hostname === 'gutenberg.pglaf.org' && url.pathname === '/cache/epub/11/pg11.cover.medium.jpg') {
              return new Response(cover, { headers: { 'content-type': 'image/jpeg' } })
            }
            return new Response('not found', { status: 404 })
          })
        }
      }, epub)

      await library.click('nav >> text="免費書庫"')
      const tile = library.locator('[data-shelf="gutenberg-popular"] .store-tile', { hasText: "Alice's Adventures in Wonderland" })
      await expect(tile).toBeVisible({ timeout: 30_000 })
      // the cover gives up on gutenberg.org and shows the mirror's copy
      await expect
        .poll(
          () =>
            tile
              .locator('img')
              .evaluate((img: HTMLImageElement) => (img.complete && img.naturalWidth > 0 ? new URL(img.src).hostname : img.src)),
          { timeout: 30_000 }
        )
        .toBe('gutenberg.pglaf.org')
      // and so does the book, with its cover
      await tile.click()
      await library.click('.store-sheet [data-testid="store-get"]')
      await expect
        .poll(async () => (await library.evaluate(() => window.folio.getLibrary())).books.map((b) => b.hasCover), {
          timeout: 60_000
        })
        .toEqual([true])
      expect(await app.evaluate(() => (globalThis as unknown as { __gutenbergAsked: number }).__gutenbergAsked)).toBeGreaterThan(0)
    } finally {
      await app.close()
    }
  })
})

test.describe.serial('Pagewell free books (network)', () => {
  test('Free Books shelves load; a book downloads; LibriVox audiobooks stream', async () => {
    const online = await fetch('https://gutendex.com/books/?ids=11')
      .then((r) => r.ok)
      .catch(() => false)
    test.skip(!online, 'the Project Gutenberg catalogue is unreachable')
    // the books come from www.gutenberg.org, or from its PGLAF mirror while it is down
    const reachable = (url: string): Promise<boolean> =>
      fetch(url)
        .then((r) => r.ok)
        .catch(() => false)
    const downloads =
      (await reachable('https://www.gutenberg.org/')) ||
      (await reachable('https://gutenberg.pglaf.org/cache/epub/11/pg11.cover.medium.jpg'))
    test.skip(!downloads, 'neither gutenberg.org nor its mirror is reachable')
    test.setTimeout(300_000)
    const { app, library } = await launchApp()
    try {
      // the Free Books shelves load from the Gutendex catalogue
      await library.click('nav >> text="免費書庫"')
      const freeShelf = library.locator('[data-shelf="gutenberg-popular"] .store-tile')
      await expect(freeShelf.first()).toBeVisible({ timeout: 90_000 })
      // Read free downloads a classic into the library and opens it. Alice is on the popular
      // shelf and is a small file, so the download doesn't depend on how fast the server is today.
      const alice = library.locator('.store-tile', { hasText: "Alice's Adventures in Wonderland" })
      await expect(alice.first()).toBeVisible({ timeout: 90_000 })
      await alice.first().click()
      await expect(library.locator('.store-sheet')).toBeVisible()
      const [book] = await Promise.all([
        app.waitForEvent('window', { timeout: 120_000 }),
        library.click('.store-sheet [data-testid="store-get"]')
      ])
      expect(book.url()).toContain('window=reader')
      await expect(library.locator('.store-sheet')).toHaveCount(0)
      await book.close()
      await library.click('nav >> text="全部"')
      await expect(library.locator('.book-tile')).toHaveCount(1)

      // Get a LibriVox audiobook: it streams chapter by chapter in the player
      await library.click('nav >> text="免費書庫"')
      await library.click('.store-view .chip[data-key="audio"]')
      const librivox = library.locator('[data-shelf="librivox-classics"] .store-tile')
      await expect(librivox.first()).toBeVisible({ timeout: 90_000 })
      await librivox.first().click()
      const [player] = await Promise.all([
        app.waitForEvent('window', { timeout: 90_000 }),
        library.click('.store-sheet button.store-get:not(.secondary)')
      ])
      await expect(player.locator('[data-testid="audio-chapter"]')).toContainText(/^1\/\d+\S/, { timeout: 30_000 })
      expect(await player.evaluate(() => document.querySelector('audio')!.src)).toMatch(/^https:\/\/(www\.)?archive\.org\//)
      await player.click('button[aria-label="播放"]')
      await expect
        .poll(() => player.evaluate(() => document.querySelector('audio')!.currentTime), { timeout: 60_000 })
        .toBeGreaterThan(1)
      // the Next Chapter button keeps playing from the next chapter's start
      await player.click('button[aria-label="下一章"]')
      await expect(player.locator('[data-testid="audio-chapter"]')).toContainText(/^2\//)
      await player.click('button[aria-label="暫停"]').catch(() => undefined)
      await expect
        .poll(async () => {
          const lib = await library.evaluate(() => window.folio.getLibrary())
          const book = lib.books.find((b) => b.format === 'audio')
          return book ? (await library.evaluate((id) => window.folio.getBookData(id), book.id)).location : ''
        })
        .toMatch(/^1:\d+$/)
      await player.close()
    } finally {
      await app.close()
    }
  })
})

/**
 * Whether a paragraph's lines are a whole number of characters long at the page's scale: a
 * line of n full-width characters (n its width in characters) fits on one line of it, and
 * one of n + 1 doesn't. (A box a hair short of n characters, 20.999 em, wraps the n-th.)
 */
const wholeCharacters = (reader: Page, id: string): Promise<{ n: number; fits: boolean; next: boolean; width: string; scale: number } | null> =>
  reader.evaluate((i) => {
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
      const doc = frame.contentDocument
      const p = doc?.getElementById(i)
      if (!doc || !p) continue
      const style = frame.contentWindow!.getComputedStyle(p)
      const step = parseFloat(style.fontSize) + (parseFloat(style.letterSpacing) || 0)
      const n = Math.floor(parseFloat(style.width) / step + 0.05)
      const out = { n, fits: false, next: false, width: style.width, scale: Math.round(frame.contentWindow!.devicePixelRatio * 100) / 100 }
      for (const count of [n, n + 1]) {
        const probe = p.cloneNode(false) as HTMLElement
        probe.removeAttribute('id')
        probe.style.setProperty('text-indent', '0', 'important')
        probe.textContent = '永'.repeat(count)
        p.after(probe)
        const r = doc.createRange()
        r.selectNodeContents(probe)
        const lines = new Set([...r.getClientRects()].map((rect) => Math.round(rect.top))).size
        probe.remove()
        if (count === n) out.fits = lines === 1
        else out.next = lines > 1
      }
      return out
    }
    return null
  }, id)

/** Sets a page's zoom, as a screen scaled to 125% or 150% sets its pages. */
const zoom = (page: Page, factor: number): Promise<void> =>
  ctx.app.evaluate(
    ({ BrowserWindow }, [url, f]) => {
      BrowserWindow.getAllWindows()
        .find((w) => w.webContents.getURL() === url)
        ?.webContents.setZoomFactor(f as number)
    },
    [page.url(), factor] as const
  )

test.describe.serial('Pagewell typesetting', () => {
  // A Chinese book set as one, an English page that passes a typographer's glance, and a
  // story that ends before Project Gutenberg's licence (1.9). Nothing of it may move a mark.
  test.beforeAll(async () => {
    ctx = await launchApp()
    await importFixtures(ctx.library, ['xiyouji.epub', 'alice.epub', 'hongloumeng.txt'])
  })
  test.afterAll(async () => {
    await ctx.app.close()
  })

  const bookId = (title: string): Promise<string> =>
    ctx.library.evaluate(async (part) => (await window.folio.getLibrary()).books.find((b) => b.title.includes(part))!.id, title)

  /** What a mark covers on the page: its text (without the zero-width characters and soft hyphens the page adds), and whether it is drawn over it. */
  const markOnPage = (reader: Page, cfi: string): Promise<{ text: string; drawn: boolean }> =>
    reader.evaluate((range) => {
      const engine = (window as any).__folioReader.getEngine()
      for (const contents of engine.rendition.getContents()) {
        let r: Range | null = null
        try {
          r = contents.range(range)
        } catch {
          r = null
        }
        if (!r || !r.getClientRects().length) continue
        const frame = (contents.window.frameElement as HTMLElement).getBoundingClientRect()
        const first = r.getClientRects()[0]
        const x = frame.left + first.left + first.width / 2
        const y = frame.top + first.top + first.height / 2
        const drawn = [...document.querySelectorAll('g[ref="folio-hl"]')].some((g) => {
          const box = g.getBoundingClientRect()
          return (g as SVGGElement).dataset.epubcfi === range && box.width > 10 && x >= box.left - 2 && x <= box.right + 2 && y >= box.top - 2 && y <= box.bottom + 2
        })
        return { text: r.toString().replace(/[\s\u00ad\u200b\u2060]/g, ''), drawn }
      }
      return { text: '', drawn: false }
    }, cfi)

  test('highlights made before 1.9 still sit on the same words', async () => {
    const { app, library } = ctx
    // CFIs taken on 1.8.1 (3d786e9): across a line break the page now hides, around a
    // punctuation mark it now sets full width, over a gap between two marks it now closes,
    // and in English, where it now breaks fewer words
    const marks: Record<string, { cfi: string; text: string }[]> = {
      西遊記: [
        { cfi: 'epubcfi(/6/4!/4/128[id00043],/1:25,/3:12)', text: '急不能到晚。及黃昏時，卻與眾就寢，假合眼' },
        { cfi: 'epubcfi(/6/4!/4/10[id00003],/1:83,/1:93)', text: '而丑則雞鳴；寅不通光' },
        { cfi: 'epubcfi(/6/4!/4/200[id00077],/1:31,/1:39)', text: '敖欽道：「大哥' },
        // ...and one that starts at the opening mark of that pair, which keeps its place
        { cfi: 'epubcfi(/6/4!/4/200[id00077],/1:36,/1:39)', text: '「大哥' }
      ],
      Alice: [{ cfi: 'epubcfi(/6/6!/4/2[pgepubid00003]/6,/1:229,/1:289)', text: 'whensuddenlyaWhiteRabbitwithpinkeyesranclosebyher' }]
    }
    for (const [title, list] of Object.entries(marks)) {
      const id = await bookId(title)
      const now = Date.now()
      const annotations = list.map((m, i) => ({ id: `before-${i}`, color: 'yellow', cfi: m.cfi, text: m.text, createdAt: now, updatedAt: now }))
      await library.evaluate(([book, saved]) => window.folio.saveBookData(book, { annotations: saved } as any), [id, annotations] as const)
      const reader = await openReader(app, library, title)
      await waitReady(reader)
      for (const m of list) {
        await reader.evaluate((cfi) => (window as any).__folioReader.getEngine().goTo(cfi), m.cfi)
        await expect.poll(() => markOnPage(reader, m.cfi), { timeout: 20_000 }).toEqual({ text: m.text, drawn: true })
      }
      // a light page lays a pastel of the ink over the paper, multiplied: the text keeps its black
      // (1.8.1 drew the ink at two fifths, then at 45% opacity over the text: grey on yellow)
      const last = list[list.length - 1].cfi
      const ink = await reader.evaluate((cfi) => {
        const g = document.querySelector(`g[ref="folio-hl"][data-epubcfi="${cfi}"]`) as SVGGElement
        const box = g.querySelector('rect')!.getBoundingClientRect()
        return {
          fill: g.getAttribute('fill'),
          opacity: getComputedStyle(g).opacity,
          blend: getComputedStyle(g.ownerSVGElement!).mixBlendMode,
          clip: { x: box.left + 2, y: box.top + 2, width: box.width - 4, height: box.height - 4 }
        }
      }, last)
      expect({ ...ink, clip: undefined }).toEqual({ fill: '#ffe98f', opacity: '1', blend: 'multiply', clip: undefined })
      const shot = await reader.screenshot({ clip: ink.clip })
      const darkest = await reader.evaluate(async (png) => {
        const img = new Image()
        img.src = `data:image/png;base64,${png}`
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = img.width
        canvas.height = img.height
        const g = canvas.getContext('2d')!
        g.drawImage(img, 0, 0)
        const data = g.getImageData(0, 0, img.width, img.height).data
        let min = 765
        for (let i = 0; i < data.length; i += 4) min = Math.min(min, data[i] + data[i + 1] + data[i + 2])
        return min
      }, shot.toString('base64'))
      expect(darkest, 'the darkest pixel of the text under the highlight (R+G+B)').toBeLessThan(200)
      await reader.close()
    }
  })

  test('a Chinese book from Project Gutenberg is set as a Chinese book', async () => {
    const { app, library } = ctx
    await library.evaluate((id) => window.folio.saveBookData(id, { location: undefined } as any), await bookId('西遊記'))
    const reader = await openReader(app, library, '西遊記')
    await waitReady(reader)
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goTo('epubcfi(/6/4!/4/128[id00043],/1:25,/3:12)'))
    const page = (): Promise<any> =>
      reader.evaluate(() => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const doc = frame.contentDocument!
          const p = doc.getElementById('id00043')
          if (!p) continue
          const style = getComputedStyle(p)
          const soft = p.querySelector('br[data-folio-soft]')!
          const before = soft.previousSibling as Text
          const after = soft.nextSibling as Text
          const top = (node: Text, i: number): number => {
            const r = doc.createRange()
            r.setStart(node, i)
            r.setEnd(node, i + 1)
            return Math.round(r.getBoundingClientRect().top)
          }
          const heading = doc.querySelector('[data-folio-heading]')!
          return {
            lang: doc.documentElement.getAttribute('lang'),
            leading: Math.round((parseFloat(style.lineHeight) / parseFloat(style.fontSize)) * 100) / 100,
            align: style.textAlign,
            softBreakShown: getComputedStyle(soft).display !== 'none',
            // 及黃昏時 and the comma after the line break are on one line: the prose runs on
            commaOnItsLine: top(before, before.data.length - 1) === top(after, after.data.indexOf('，')),
            headingStartsPage: getComputedStyle(heading).breakBefore,
            orphans: style.orphans
          }
        }
        return null
      })
    await expect.poll(page, { timeout: 20_000 }).not.toBeNull()
    const set = await page()
    expect(set).toMatchObject({ lang: 'zh-Hant', align: 'justify', softBreakShown: false, commaOnItsLine: true, headingStartsPage: 'column', orphans: '1' })
    expect(set.leading).toBeGreaterThanOrEqual(1.7)
    // lines of whole characters, at any scale of the screen
    const base = (await wholeCharacters(reader, 'id00043'))!.scale
    for (const factor of [1, 1.25, 1.5]) {
      await zoom(reader, factor)
      // (once the chapter is laid out again at that scale)
      await expect.poll(async () => (await wholeCharacters(reader, 'id00043'))?.scale, { timeout: 20_000 }).toBe(base * factor)
      await reader.waitForTimeout(1500)
      await expect.poll(() => wholeCharacters(reader, 'id00043'), { timeout: 20_000, message: `zoom ${factor}` }).toMatchObject({ fits: true, next: true })
    }
    await zoom(reader, 1)
    // Big5's small semicolon is set as a book sets it
    expect(await reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText())).not.toMatch(/[﹐-﹞︰]/)

    // a Chinese book is offered the type styles made for Chinese text
    await reader.click('button[aria-label="閱讀設定"]')
    await expect.poll(() => reader.locator('.type-item').evaluateAll((items) => items.map((i) => i.getAttribute('data-type')))).toEqual(['book', 'ming', 'hei'])
    await reader.keyboard.press('Escape')
    await reader.close()

    // a new reader opens it on its first chapter, not on a credit line (Language: Chinese)
    await library.evaluate((id) => window.folio.saveBookData(id, { location: undefined } as any), await bookId('西遊記'))
    const again = await openReader(app, library, '西遊記')
    await waitReady(again)
    await expect.poll(async () => (await readerState(again)).relocation.chapterLabel ?? '').toMatch(/^第一回/)
    expect(await again.evaluate(() => (window as any).__folioReader.getEngine().visibleText())).not.toMatch(/^Language/)
    await again.close()
  })

  test('an English book is offered the styles for Latin letters, and a choice for it keeps the Chinese books’ style', async () => {
    const { app, library } = ctx
    await library.evaluate(() => window.folio.updateSettings({ reader: { typeStyle: 'ming', chineseTypeStyle: null } } as any))
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    await reader.click('button[aria-label="閱讀設定"]')
    const items = reader.locator('.type-item')
    await expect.poll(() => items.evaluateAll((list) => list.map((i) => i.getAttribute('data-type')))).toEqual(['book', 'classic', 'elegant', 'clear'])
    // 明體, chosen for every book before, sets an English book as Classic
    await expect(reader.locator('.type-item.selected')).toHaveAttribute('data-type', 'classic')
    await reader.click('.type-item[data-type="elegant"]')
    await expect
      .poll(async () => (await library.evaluate(() => window.folio.getLibrary())).settings.reader)
      .toMatchObject({ typeStyle: 'elegant', chineseTypeStyle: 'ming' })
    // the page follows Windows' dark mode on a fresh profile: Automatic comes first, and is chosen
    await expect(reader.locator('.segmented-pivot[aria-label="背景"] button').first()).toHaveText('自動')
    await expect(reader.locator('.segmented-pivot[aria-label="背景"] button').first()).toHaveAttribute('aria-checked', 'true')
    await reader.keyboard.press('Escape')
    await library.evaluate(() => window.folio.updateSettings({ reader: { typeStyle: 'book', chineseTypeStyle: 'book' } } as any))
    await reader.close()
  })

  test('an English page: words broken only where they should be, none in headings', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    const words = (): Promise<any> =>
      reader.evaluate(() => {
        const docs = [...document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')].map((f) => f.contentDocument!).filter((d) => d?.body)
        // each broken word, with the word before it
        const broken = docs.flatMap((d) => [...d.body.textContent!.matchAll(/(\S*)\s+(\S*\u00ad\S*)/g)].map((m) => ({ before: m[1], word: m[2] })))
        return {
          any: broken.length > 0,
          // no capitalised word in the middle of a sentence (a name), no compound, no break with fewer than three letters after it
          bad: broken
            .filter(({ before, word }) => (/^[^a-z]*[A-Z]/.test(word) && !/[.!?]["”’)]*$/.test(before)) || /-/.test(word) || /\u00ad[a-z]{1,2}(?![a-z\u00ad])/.test(word))
            .map(({ word }) => word)
            .slice(0, 5),
          inHeadings: docs.some((d) => [...d.querySelectorAll('h1, h2, h3, h4')].some((h) => (h.textContent ?? '').includes('\u00ad')))
        }
      })
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goTo('epubcfi(/6/6!/4/2[pgepubid00003]/6,/1:229,/1:289)'))
    await expect.poll(async () => (await words()).any, { timeout: 20_000 }).toBe(true)
    expect(await words()).toMatchObject({ bad: [], inHeadings: false })
    await reader.close()
  })

  test('an English page: a dash keeps to the word before it, and the words after it keep their places', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    // “Are you—are you fond—of—of dogs?”, as 1.9 (48bd6f2) placed it, before a word joiner
    // went in before each of those dashes; search, which reads the book's own text, finds it there
    const cfi = 'epubcfi(/6/8!/4/2[pgepubid00004]/48,/1:104,/1:119)'
    await reader.evaluate((c) => (window as any).__folioReader.getEngine().goTo(c), cfi)
    const words = (): Promise<any> =>
      reader.evaluate((c) => {
        const engine = (window as any).__folioReader.getEngine()
        for (const contents of engine.rendition.getContents()) {
          let r: Range | null = null
          try {
            r = contents.range(c)
          } catch {
            r = null
          }
          if (!r || r.startContainer.nodeType !== Node.TEXT_NODE) continue
          const node = r.startContainer as Text
          // the same words chosen on the page, as a reader chooses them: the place is the same
          const start = node.data.indexOf('fond')
          const chosen = contents.document.createRange()
          chosen.setStart(node, start)
          chosen.setEnd(node, node.data.indexOf('dogs', start) + 4)
          return {
            text: r.toString().replace(/[\u00ad\u2060]/g, ''),
            held: node.data.includes('you\u2060—are you fond\u2060—of\u2060—of'),
            again: contents.cfiFromRange(chosen)
          }
        }
        return null
      }, cfi)
    await expect.poll(words, { timeout: 20_000 }).toEqual({ text: 'fond—of—of dogs', held: true, again: cfi })
    // a selection of them gives their text as the book has it, without the joiners
    const selected = await selectWords(
      reader,
      (c) => {
        for (const contents of (window as any).__folioReader.getEngine().rendition.getContents()) {
          const r = contents.range(c)
          if (r) return r as Range
        }
        return null
      },
      cfi
    )
    expect(selected).toBe('fond—of—of dogs')
    await reader.evaluate(() => (window as any).__folioReader.getEngine().clearSelection())

    // No line of the chapter starts with a dash, at widths where 1.9 started two or three
    const dashesStartingLines = (): Promise<string> =>
      reader.evaluate(() => {
        let starts = 0
        let dashes = 0
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const doc = frame.contentDocument
          if (!doc?.body) continue
          const range = doc.createRange()
          const box = (node: Text, at: number): DOMRect | undefined => {
            range.setStart(node, at)
            range.setEnd(node, at + 1)
            return range.getClientRects()[0]
          }
          const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
          let prev: { node: Text; at: number } | null = null
          for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
            for (let i = 0; i < node.data.length; i++) {
              if (/[\s\u00ad\u2060]/.test(node.data[i])) continue
              if (node.data[i] === '—' && prev) {
                dashes++
                // the character before the dash on another line, or in another column
                const a = box(prev.node, prev.at)
                const b = box(node, i)
                if (a && b && (Math.abs(a.top + a.height / 2 - (b.top + b.height / 2)) > 4 || Math.abs(a.left - b.left) > 200)) starts++
              }
              prev = { node, at: i }
            }
          }
        }
        const frame = document.querySelector('.reader-viewport iframe')?.getBoundingClientRect().width ?? 0
        return `${starts} of ${dashes}, frame ${Math.round(frame)}`
      })
    const resize = (bounds: { width: number; height: number }): Promise<void> =>
      app.evaluate(({ BrowserWindow }, b) => {
        const win = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('window=reader'))!
        win.setBounds({ ...win.getBounds(), ...b })
      }, bounds)
    const was = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('window=reader'))!.getBounds())
    // (one page, and two side by side at two widths)
    let before = await dashesStartingLines()
    for (const width of [800, 950, 1025]) {
      await resize({ width, height: 760 })
      // laid out again a moment after the window changes: the page's width changes, then holds still
      let last = ''
      for (let i = 0; i < 25; i++) {
        await reader.waitForTimeout(400)
        const now = await dashesStartingLines()
        if (now === last && now.split('frame')[1] !== before.split('frame')[1]) break
        last = now
      }
      expect(last, `at ${width}`).toMatch(/^0 of [1-9]/)
      before = last
    }
    // (the window the next tests open is the size it was: its size is kept as it closes)
    await resize({ width: was.width, height: was.height })
    await reader.close()
  })

  test('a Chinese book that does not say it is in Chinese: its dashes and spaces are set as before', async () => {
    // 西遊記 without its language: the reader takes it for a book in Latin letters
    const zip = await JSZip.loadAsync(readFileSync(join(FIXTURES, 'xiyouji.epub')))
    const opf = Object.keys(zip.files).find((name) => name.endsWith('.opf'))!
    const pkg = await zip.file(opf)!.async('string')
    zip.file(opf, pkg.replace(/<dc:language>[^<]*<\/dc:language>/, '').replace(/<dc:title>[^<]*</, '<dc:title>Untagged journey<'))
    const file = join(mkdtempSync(join(tmpdir(), 'pagewell-e2e-untagged-')), 'untagged.epub')
    writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
    const { app, library } = await launchApp()
    try {
      await library.evaluate((p) => window.folio.importFiles([p]), file)
      await expect
        .poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.some((b) => b.title === 'Untagged journey' && b.metadataReady)))
        .toBe(true)
      const reader = await openReader(app, library, 'Untagged journey')
      await waitReady(reader)
      // “俗語云：‘蒼蠅包網兒——好大面皮。’”: nothing put in beside the dashes, and its spaces
      // as wide as the book sets them
      const location = await reader.evaluate(async () => {
        let found = ''
        await (window as any).__folioReader.getEngine().search('網兒——好', (list: any[]) => (found = found || list[0]?.location || ''), new AbortController().signal)
        return found
      })
      await reader.evaluate((c) => (window as any).__folioReader.getEngine().goTo(c), location)
      const dashes = (): Promise<any> =>
        reader.evaluate(() => {
          for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
            const body = frame.contentDocument?.body
            if (!body?.hasAttribute('data-folio-dashes')) continue
            const walker = frame.contentDocument!.createTreeWalker(body, NodeFilter.SHOW_TEXT)
            for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
              const at = node.data.indexOf('網兒')
              if (at >= 0) {
                const p = node.parentElement!.closest('p')!
                return {
                  text: node.data.slice(at, at + 9),
                  added: /[\u00a0\u200b\u2060]/.test(node.data),
                  justified: frame.contentWindow!.getComputedStyle(p).textAlign === 'justify',
                  spacing: p.hasAttribute('data-folio-justified') || frame.contentWindow!.getComputedStyle(p).wordSpacing !== '0px'
                }
              }
            }
          }
          return null
        })
      // (a paragraph its stylesheet justifies, whose word spaces would otherwise close up)
      await expect.poll(dashes, { timeout: 20_000 }).toEqual({ text: '網兒——好大面皮。', added: false, justified: true, spacing: false })
      await reader.close()
    } finally {
      await app.close()
    }
  })

  test('an English page: the word spaces of a justified paragraph close up a little, those of a heading stay', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goTo('epubcfi(/6/8!/4/2[pgepubid00004]/48,/1:104,/1:119)'))
    // a space where nothing widens it, at the end of a paragraph's last line, against the font's own
    const spaces = (): Promise<any> =>
      reader.evaluate(() => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const doc = frame.contentDocument
          const view = doc?.defaultView
          if (!doc?.body || !view) continue
          const heading = doc.querySelector('h2')
          if (!heading) continue
          const range = doc.createRange()
          // a space on a paragraph's last line, which is not justified
          let space: DOMRect | null = null
          let p: Element | undefined
          for (const para of doc.querySelectorAll('p[data-folio-justified]')) {
            range.selectNodeContents(para)
            const lines = [...range.getClientRects()]
            const lastLine = lines[lines.length - 1]
            if (lines.length < 2 || !lastLine) continue
            const walker = doc.createTreeWalker(para, NodeFilter.SHOW_TEXT)
            for (let node = walker.nextNode() as Text | null; node && !space; node = walker.nextNode() as Text | null) {
              for (let i = 0; i < node.data.length - 1 && !space; i++) {
                if (node.data[i] !== ' ') continue
                range.setStart(node, i)
                range.setEnd(node, i + 1)
                const box = range.getBoundingClientRect()
                if (box.width > 0 && Math.abs(box.top - lastLine.top) < 2 && box.left >= lastLine.left && box.right < lastLine.right) space = box
              }
            }
            if (space) {
              p = para
              break
            }
          }
          if (!p || !space) continue
          const size = parseFloat(view.getComputedStyle(p).fontSize)
          // the same space in the paragraph's font, where the paragraph's spacing does not reach
          const probe = doc.createElement('span')
          probe.style.cssText = 'position: absolute; word-spacing: normal; white-space: pre; text-indent: 0; padding: 0; margin: 0'
          probe.textContent = ' '
          p.append(probe)
          const own = probe.getBoundingClientRect().width
          probe.remove()
          return {
            spacing: Math.round((parseFloat(view.getComputedStyle(p).wordSpacing) / size) * 100) / 100,
            closed: Math.round((space.width / own) * 100) / 100,
            heading: heading.hasAttribute('data-folio-justified') || view.getComputedStyle(heading).wordSpacing !== '0px'
          }
        }
        return null
      })
    await expect.poll(spaces, { timeout: 20_000 }).toMatchObject({ spacing: -0.04, heading: false })
    // drawn about 85% as wide as the font's own space (Charis: 0.29em less 0.04em)
    const { closed } = await spaces()
    expect(closed).toBeGreaterThan(0.8)
    expect(closed).toBeLessThan(0.92)
    await reader.close()
  })

  test('the story’s last page is the book’s end: 100%, and Finished, before the licence', async () => {
    const { app, library } = ctx
    const id = await bookId('Alice')
    await library.evaluate((book) => window.folio.updateBook(book, { finished: false }), id)
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    await reader.evaluate(() => {
      const toc = (window as any).__folioReader.useReader.getState().toc
      return (window as any).__folioReader.getEngine().goToToc(toc.find((t: any) => /^CHAPTER XII\b/.test(t.label)))
    })
    await expect.poll(async () => (await readerState(reader)).relocation.chapterLabel ?? '').toMatch(/^CHAPTER XII\b/)
    for (let i = 0; i < 40 && !(await readerState(reader)).relocation.storyEnded; i++) {
      await reader.keyboard.press('ArrowRight')
      await reader.waitForTimeout(400)
    }
    const end = (await readerState(reader)).relocation
    expect(end).toMatchObject({ storyEnded: true, atEnd: false, progress: 1 })
    // ...and its last page: 174 / 174, not 174 / 194
    expect(end.totalPages).toBe(end.pageRight ?? end.pageLeft)
    // the licence after it, read on, counts the book's pages again: 175 / 194, not 175 / 175
    await reader.keyboard.press('ArrowRight')
    await expect.poll(async () => (await readerState(reader)).relocation.pageLeft).toBeGreaterThan(end.pageRight ?? end.pageLeft)
    const licence = (await readerState(reader)).relocation
    expect(licence.totalPages).toBeGreaterThan(licence.pageRight ?? licence.pageLeft)
    await reader.keyboard.press('ArrowLeft')
    await expect.poll(async () => (await readerState(reader)).relocation.pageLeft).toBe(end.pageLeft)
    // "THE END" is on the page; the licence is on the next
    expect(await reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText())).toContain('THE END')
    await expect
      .poll(async () => (await library.evaluate(() => window.folio.getLibrary())).books.find((b) => b.title.includes('Alice'))?.finished)
      .toBe(true)
    await expect(reader.locator('[data-testid="story-end"]')).toContainText('讀完了')
    // it stays when the chapter's name steps back while reading
    await reader.evaluate(() => document.querySelector('.reader-root')!.classList.add('chrome-idle'))
    await expect(reader.locator('[data-testid="story-end"]')).toHaveCSS('opacity', '1')
    await reader.close()
  })

  test('finding the end of the story lets go of the chapters it reads', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    // (measuring the book reads and lets go of every chapter: look for the end again after it)
    await expect.poll(async () => (await readerState(reader)).relocation.progressGuessed, { timeout: 20_000 }).toBe(false)
    const loaded = await reader.evaluate(async () => {
      const engine = (window as any).__folioReader.getEngine()
      const items = engine.book.spine.spineItems as { index: number; contents?: unknown }[]
      const before = items.filter((s) => s.contents).map((s) => s.index)
      await engine.locateStoryEnd()
      return { before, after: items.filter((s) => s.contents).map((s) => s.index), end: engine.storyEnd?.index }
    })
    // the licence's chapters, at the end of the book, are read and let go again
    expect(loaded.end).toBeGreaterThan(2)
    expect(loaded.after).toEqual(loaded.before)
    await reader.close()
  })

  test('a Traditional book with Simplified characters mixed in is asked about in so many words', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, '紅樓夢')
    await waitReady(reader)
    const prompt = reader.locator('.zh-prompt')
    await expect(prompt).toContainText('這本書夾雜簡體字，要統一以繁體顯示嗎？', { timeout: 20_000 })
    await expect(prompt.locator('button')).toHaveText(['統一為繁體', '保持原樣'])
    // ...and set in the Traditional faces meanwhile
    expect(await reader.evaluate(() => (window as any).__folioReader.getEngine().settings.script)).toBe('hant')
    // its sentences end with ． (此開卷第一回也．作者自云), which a Traditional face draws as a
    // middle dot: they show 。, and are found so
    const found = (query: string): Promise<string[]> =>
      reader.evaluate(async (q) => {
        let excerpts: string[] = []
        await (window as any).__folioReader.getEngine().search(q, (r: { excerpt: string }[]) => (excerpts = r.map((x) => x.excerpt)), new AbortController().signal)
        return excerpts
      }, query)
    expect((await found('此開卷第一回也。作者自云')).length).toBe(1)
    expect(await found('此開卷第一回也．作者自云')).toEqual([])
    await reader.close()
  })

  test('a reader of Simplified Chinese is offered a mixed book in Simplified, as a Traditional one', async () => {
    const { app, library } = ctx
    await library.evaluate(() => window.folio.updateSettings({ language: 'zh-CN' } as never))
    try {
      const reader = await openReader(app, library, '紅樓夢')
      await waitReady(reader)
      const prompt = reader.locator('.zh-prompt')
      await expect(prompt).toContainText('这本书是繁体中文，要以简体显示吗？', { timeout: 20_000 })
      await prompt.locator('button', { hasText: '以简体显示' }).click()
      await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.getEngine().settings.script)).toBe('hans')
      // ...and Reading settings offers it in Simplified, not in Traditional throughout
      await reader.click('button[aria-label="阅读设置"]')
      await expect(reader.locator('.rp-chinese')).toContainText('以简体显示')
      await expect(reader.locator('.rp-chinese')).not.toContainText('以繁体显示')
      await reader.close()
    } finally {
      await library.evaluate(() => window.folio.updateSettings({ language: 'zh-TW' } as never))
    }
  })

  /**
   * Opens 西遊記 shown in Simplified under the Simplified Chinese interface, in each type
   * style for Chinese books that sets it in 思源宋体 (As published, as a new reader has it,
   * and 明體), on 第四回, and runs `check`.
   */
  const inSimplified = async (check: (reader: Page, style: string) => Promise<void>): Promise<void> => {
    const { app, library } = ctx
    const id = await bookId('西遊記')
    const before = await library.evaluate(async () => (await window.folio.getLibrary()).settings.reader.chineseTypeStyle ?? null)
    await library.evaluate(() => window.folio.updateSettings({ language: 'zh-CN' } as never))
    await library.evaluate((book) => window.folio.saveBookData(book, { chinese: { simplified: true, asked: true } } as any), id)
    try {
      for (const style of ['book', 'ming']) {
        await library.evaluate((s) => window.folio.updateSettings({ reader: { chineseTypeStyle: s } as any }), style)
        const reader = await openReader(app, library, '西遊記')
        await waitReady(reader)
        await reader.click('button[aria-label="目录"]')
        await reader.click('.toc-row:has-text("第四回")')
        await check(reader, style)
        await reader.close()
      }
    } finally {
      await library.evaluate((book) => window.folio.saveBookData(book, { chinese: { asked: true }, location: undefined } as any), id)
      await library.evaluate((s) => window.folio.updateSettings({ language: 'zh-TW', reader: { chineseTypeStyle: s } } as never), before)
    }
  }

  test('a Traditional book shown in Simplified closes up its marks as a mainland book does', async () => {
    /** The middle width of a mark (the first character of `pair`) wherever 第四回 has the pair, in ems of its text; NaN where it has none. */
    const width = (reader: Page, pair: string): Promise<number> =>
      reader.evaluate((p) => {
        const widths: number[] = []
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const doc = frame.contentDocument
          if (!doc?.body?.textContent?.includes('弼马温')) continue
          const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
          const range = doc.createRange()
          for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
            const em = parseFloat(doc.defaultView!.getComputedStyle(node.parentElement!).fontSize)
            for (let i = node.data.indexOf(p); i >= 0; i = node.data.indexOf(p, i + 1)) {
              range.setStart(node, i)
              range.setEnd(node, i + 1)
              const box = range.getClientRects()[0]
              if (box) widths.push(box.width / em)
            }
          }
        }
        widths.sort((a, b) => a - b)
        return widths.length ? widths[widths.length >> 1] : NaN
      }, pair)
    await inSimplified(async (reader, style) => {
      // a mark before a closing quotation mark gives up the half of it that is space (是妖仙？”,
      // 怎么叫做‘未入流’？”), as does a colon before an opening one (玉帝垂帘问曰：“): they stood
      // a character apart. (Each mark is in the font's own design: 思源宋体's marks, all of
      // them from one file, as the font squeezes only marks it draws together.)
      for (const pair of ['？”', '！”', '：“', '’？', '。’']) {
        await expect.poll(() => width(reader, pair), { timeout: 20_000, message: `${style}: ${pair}` }).toBeLessThan(0.7)
      }
      // ‘’ quote as “” do, a character wide: 1.9 set them in the Latin font, a quarter of that
      await expect.poll(() => width(reader, '‘'), { timeout: 20_000, message: `${style}: ‘` }).toBeGreaterThan(0.9)
    })
  })

  test('a Traditional book shown in Simplified sets its rare characters in 思源宋体 too', async () => {
    await inSimplified(async (reader, style) => {
      // 第四回's horses (骅骝骐骥，騄駬纖離；… 駃騠銀騔): 駬 and 騠 are in none of the slices of
      // 思源宋体 the font package ships, and came from 宋体, thin and plain beside them
      const cdp = await reader.context().newCDPSession(reader)
      await cdp.send('DOM.enable')
      await cdp.send('CSS.enable')
      const faces = async (): Promise<string[]> => {
        const placed = await reader.evaluate(() => {
          for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
            const doc = frame.contentDocument
            const p = [...(doc?.querySelectorAll('p') ?? [])].find((el) => el.textContent?.includes('駃騠'))
            if (!p) continue
            // the two characters in a span of the paragraph's own type
            const span = doc!.getElementById('rare-probe') ?? p.appendChild(doc!.createElement('span'))
            span.id = 'rare-probe'
            span.textContent = '駬騠'
            return true
          }
          return false
        })
        if (!placed) return []
        const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true })
        const find = (node: any): number | null => {
          if (node.attributes?.includes('rare-probe')) return node.nodeId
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
      await expect.poll(faces, { timeout: 20_000, message: style }).toEqual([expect.stringContaining('Noto Serif SC')])
      await cdp.detach()
    })
  })
})

test.describe.serial('Pagewell typesetting of a publisher’s Chinese book', () => {
  // poems.epub: poems, an address, a quotation and a signature set off by margins, English with
  // curly quotes, code, and a list of names, as a publisher makes them (scripts/make-poems-epub.mjs)
  test.beforeAll(async () => {
    ctx = await launchApp()
    await importFixtures(ctx.library, ['poems.epub'])
  })
  test.afterAll(async () => {
    await ctx.app.close()
  })

  /** Opens the book on its first chapter in each type style for Chinese books, and runs `check`. */
  const inStyles = async (check: (reader: Page, style: string) => Promise<void>): Promise<void> => {
    const { app, library } = ctx
    const before = await library.evaluate(async () => (await window.folio.getLibrary()).settings.reader.chineseTypeStyle ?? null)
    try {
      for (const style of ['book', 'ming']) {
        await library.evaluate((s) => window.folio.updateSettings({ reader: { chineseTypeStyle: s } as any }), style)
        const reader = await openReader(app, library, '詩與信')
        await waitReady(reader)
        await check(reader, style)
        await reader.close()
      }
    } finally {
      await library.evaluate((s) => window.folio.updateSettings({ reader: { chineseTypeStyle: s } as any }), before)
    }
  }

  test('keeps the lines of its poems and its address', async () => {
    await inStyles(async (reader, style) => {
      const lines = (): Promise<Record<string, number> | null> =>
        reader.evaluate(() => {
          for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
            const doc = frame.contentDocument
            if (!doc?.getElementById('jingyesi')) continue
            const out: Record<string, number> = {}
            for (const id of ['jingyesi', 'kangqiao', 'jinliu', 'address']) {
              const tops = new Set<number>()
              for (const node of Array.from(doc.getElementById(id)!.childNodes)) {
                if (node.nodeType !== 3 || !(node.textContent ?? '').trim()) continue
                const r = doc.createRange()
                r.selectNodeContents(node)
                tops.add(Math.round(r.getClientRects()[0].top))
              }
              out[id] = tops.size
            }
            out.hidden = [...doc.querySelectorAll('br')].filter((br) => doc.defaultView!.getComputedStyle(br).display === 'none').length
            return out
          }
          return null
        })
      // 靜夜思 and 再別康橋 end their lines with ，；。, 金柳 and the address with nothing
      await expect.poll(lines, { timeout: 20_000, message: style }).toEqual({ jingyesi: 4, kangqiao: 4, jinliu: 4, address: 3, hidden: 0 })
    })
  })

  test('its poems are lines on a quote card too, and one with more than the card has room for runs on', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, '詩與信')
    await waitReady(reader)
    /** Selects a poem whole, on the page. */
    const choose = (id: string): Promise<string> =>
      selectWords(
        reader,
        (poem) => {
          for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
            const el = frame.contentDocument?.getElementById(poem)
            if (!el) continue
            const range = frame.contentDocument!.createRange()
            range.selectNodeContents(el)
            return range
          }
          return null
        },
        id
      )
    const card = reader.locator('.card-dialog .qc')
    /** The rows its quote stands in: where each begins, across the card and down it. */
    const rows = (): Promise<{ words: string[]; across: number; down: number; way?: string; inside: boolean }> =>
      card.evaluate(async (el) => {
        await document.fonts.ready
        const text = el.querySelector<HTMLElement>('.qc-text')!
        const [box, own] = [el.querySelector('.qc-box')!.getBoundingClientRect(), text.getBoundingClientRect()]
        const lines = [...el.querySelectorAll<HTMLElement>('.qc-quote .qc-line')]
        const rects = lines.flatMap((line) => {
          const range = document.createRange()
          range.selectNodeContents(line)
          return [...range.getClientRects()]
        })
        const places = (of: (r: DOMRect) => number): number => new Set(rects.map((r) => Math.round(of(r)))).size
        const inside = own.top >= box.top - 1 && own.bottom <= box.bottom + 1 && own.left >= box.left - 1 && own.right <= box.right + 1
        return { words: lines.map((line) => line.textContent!), across: places((r) => r.left), down: places((r) => r.top), way: text.dataset.lines, inside }
      })
    const turn = (label: string): Promise<void> => reader.locator(`.card-dialog [role="radio"][aria-label="${label}"]`).click()

    expect(await choose('jingyesi')).toBe('床前明月光，\n疑是地上霜。\n舉頭望明月，\n低頭思故鄉。')
    await reader.click('.sel-actions button:has-text("做成卡片")')
    const poem = ['床前明月光，', '疑是地上霜。', '舉頭望明月，', '低頭思故鄉。']
    await expect.poll(rows).toEqual({ words: poem, across: 1, down: 4, way: 'whole', inside: true })
    await turn('直排')
    await expect.poll(rows).toEqual({ words: poem, across: 4, down: 1, way: 'whole', inside: true })
    await reader.keyboard.press('Escape')

    // a highlight has kept its lines as well
    await choose('jinliu')
    await reader.locator('.sel-colors button').first().click()
    await reader.evaluate(() => (window as any).__folioReader.useReader.setState({ notesOpen: true, notesTab: 'notes' }))
    await reader.locator('.note-card').click({ button: 'right' })
    await reader.locator('[role=menuitem]', { hasText: '做成卡片' }).click()
    await expect.poll(async () => (await rows()).words).toEqual(['那河畔的金柳', '是夕陽中的新娘', '波光裡的艷影', '在我的心頭蕩漾'])
    await reader.keyboard.press('Escape')

    // thirty lines: a square card has no room for them, across or down
    await reader.evaluate(() => {
      const quote = Array.from({ length: 30 }, (_, i) => (i % 2 ? '疑是地上霜。' : '床前明月光，')).join('\n')
      ;(window as any).__folioReader.useReader.setState({ cardDraft: { id: 2, quote } })
    })
    for (const label of ['橫排', '直排']) {
      await turn(label)
      await turn('方形 1:1')
      await expect.poll(async () => ({ ...(await rows()), words: 0, across: 0, down: 0 })).toEqual({ words: 0, across: 0, down: 0, way: 'run-on', inside: true })
    }
    await reader.close()
  })

  test('the card maker fits a small window, its buttons in reach, and has no bar under its options', async () => {
    const { app, library } = ctx
    /** Whether a dialog and its buttons are in the window, what in it can be moved sideways, and the card's own size. */
    const look = (page: Page): Promise<{ inside: boolean; sideways: string[]; card: number[]; ratio: number }> =>
      page.evaluate(() => {
        const dialog = document.querySelector('.dialog')!
        const inside = [dialog, ...dialog.querySelectorAll('.dialog-buttons button'), dialog.querySelector('.card-preview')!].every((el) => {
          const r = el.getBoundingClientRect()
          return r.top >= 0 && r.left >= 0 && r.bottom <= innerHeight && r.right <= innerWidth
        })
        const sideways = [...dialog.querySelectorAll('.dialog-body, .dialog-body *:not(.card-preview, .card-preview *)')]
          .filter((el) => el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX))
          .map((el) => el.className)
        const [preview, card] = [dialog.querySelector('.card-preview')!, dialog.querySelector('.card-preview .card')!].map((el) => el.getBoundingClientRect())
        // (the card fills its frame, whatever the size of that)
        return { inside, sideways, card: [Math.round(preview.width), Math.round(preview.height)], ratio: Math.round((card.height / preview.height) * 100) / 100 }
      })
    const size = async (page: Page, width: number, height: number): Promise<void> => {
      await app.evaluate(({ BrowserWindow }, to) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === to.url)!.setContentSize(to.width, to.height), { url: page.url(), width, height })
      await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([width, height])
    }

    const reader = await openReader(app, library, '詩與信')
    await waitReady(reader)
    await reader.evaluate(() => (window as any).__folioReader.useReader.setState({ cardDraft: { id: 3, quote: '床前明月光，\n疑是地上霜。', note: '小時候背的第一首詩。' } }))
    for (const [width, height, card] of [[1200, 860, [352, 440]], [1093, 700, [352, 440]], [911, 640, [352, 440]], [911, 472], [560, 440]] as const) {
      await size(reader, width, height)
      for (const label of ['方形 1:1', '限時動態 9:16', '貼文 4:5']) {
        await reader.locator(`.card-dialog [role="radio"][aria-label="${label}"]`).click()
        await expect.poll(() => look(reader), `${width}×${height}, ${label}`).toMatchObject({ inside: true, sideways: [], ratio: 1 })
      }
      const shown = await look(reader)
      if (card) expect(shown.card).toEqual(card)
      // (large enough to judge the card by)
      expect(shown.card[1]).toBeGreaterThanOrEqual(200)
    }
    await reader.close()

    // a reading review's is laid out so too
    await library.evaluate((id) => window.folio.addReadingTime(1200, id), (await bookByTitle('詩與信')).id)
    await library.click('.nav-item:has-text("首頁")')
    await library.click('[data-testid="open-review"]')
    for (const [width, height, card] of [[1200, 800, [336, 420]], [760, 500]] as const) {
      await size(library, width, height)
      await expect.poll(() => look(library), `${width}×${height}`).toMatchObject({ inside: true, sideways: [], ratio: 1, ...(card ? { card } : {}) })
    }
    await library.keyboard.press('Escape')
  })

  test('keeps the margins its publisher sets beside a quotation and a signature', async () => {
    await inStyles(async (reader, style) => {
      const set = (): Promise<Record<string, number> | null> =>
        reader.evaluate(() => {
          for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
            const doc = frame.contentDocument
            if (!doc?.getElementById('quote')) continue
            const view = doc.defaultView!
            const em = parseFloat(view.getComputedStyle(doc.getElementById('prose')!).fontSize)
            const quote = view.getComputedStyle(doc.getElementById('quote')!)
            const sign = doc.getElementById('sign')!
            return {
              // in ems, and the signature's margin as a share of the column (the quotation's box and margins)
              quote: Math.round((parseFloat(quote.marginLeft) / em) * 10) / 10,
              quoteRight: Math.round((parseFloat(quote.marginRight) / em) * 10) / 10,
              sign: Math.round((parseFloat(view.getComputedStyle(sign).marginLeft) / (parseFloat(quote.width) + parseFloat(quote.marginLeft) + parseFloat(quote.marginRight))) * 100) / 100
            }
          }
          return null
        })
      await expect.poll(set, { timeout: 20_000, message: style }).not.toBeNull()
      const measured = (await set())!
      // a paragraph with no margins of its own is a whole number of characters wide, at any scale
      const base = (await wholeCharacters(reader, 'prose'))!.scale
      for (const factor of [1, 1.25, 1.5]) {
        await zoom(reader, factor)
        await expect.poll(async () => (await wholeCharacters(reader, 'prose'))?.scale, { timeout: 20_000 }).toBe(base * factor)
        await reader.waitForTimeout(1500)
        await expect.poll(() => wholeCharacters(reader, 'prose'), { timeout: 20_000, message: `${style}, zoom ${factor}` }).toMatchObject({ fits: true, next: true })
      }
      await zoom(reader, 1)
      // (明體 and 黑體 set every paragraph of a Chinese book flush, as they did in 1.8.1)
      if (style === 'book') expect(measured).toMatchObject({ quote: 4, quoteRight: 4, sign: 0.6 })
    })
  })

  test('sets the apostrophes and quotation marks of its English as English, and a Simplified book’s “” as Chinese', async () => {
    const { app, library } = ctx
    /** The width of the first `mark` on the page, in ems of its text. */
    const width = (reader: Page, mark: string): Promise<number | null> =>
      reader.evaluate((m) => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const doc = frame.contentDocument
          if (!doc?.body) continue
          const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
          for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
            const i = node.data.indexOf(m)
            if (i < 0) continue
            const r = doc.createRange()
            r.setStart(node, i)
            r.setEnd(node, i + 1)
            return Math.round((r.getBoundingClientRect().width / parseFloat(doc.defaultView!.getComputedStyle(node.parentElement!).fontSize)) * 100) / 100
          }
        }
        return null
      }, mark)
    // As published, a Traditional book: 他說：It’s a “good” day — isn’t it?
    const poems = await openReader(app, library, '詩與信')
    await waitReady(poems)
    await expect.poll(() => width(poems, '’'), { timeout: 20_000 }).not.toBeNull()
    expect(await width(poems, '’')).toBeLessThan(0.5)
    expect(await width(poems, '“')).toBeLessThan(0.6)
    await poems.close()
    // ...shown in Simplified, whose ‘’ are Chinese quotation marks a character wide: its English
    // keeps its apostrophes (It’s, not It’ s)
    const id = (await library.evaluate(() => window.folio.getLibrary())).books.find((b) => b.title === '詩與信')!.id
    await library.evaluate(() => window.folio.updateSettings({ language: 'zh-CN' } as never))
    await library.evaluate((book) => window.folio.saveBookData(book, { chinese: { simplified: true, asked: true } } as any), id)
    try {
      const shown = await openReader(app, library, '詩與信')
      await waitReady(shown)
      await expect.poll(() => shown.evaluate(() => (window as any).__folioReader.getEngine().settings.script)).toBe('hans')
      await expect.poll(() => width(shown, '’'), { timeout: 20_000 }).not.toBeNull()
      expect(await width(shown, '’')).toBeLessThan(0.5)
      await shown.close()
    } finally {
      await library.evaluate((book) => window.folio.saveBookData(book, { chinese: { asked: true } } as any), id)
      await library.evaluate(() => window.folio.updateSettings({ language: 'zh-TW' } as never))
    }
    // a Simplified book quotes with “”: a character wide, as a Chinese face sets them
    await importFixtures(library, ['poems.epub', 'xiyouji-simplified.epub'])
    const simplified = await openReader(app, library, '西游记')
    await waitReady(simplified)
    await expect.poll(() => width(simplified, '“'), { timeout: 20_000 }).toBeGreaterThan(0.9)
    await simplified.close()
  })

  test('keeps the ． that parts the names on a page of names', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, '詩與信')
    await waitReady(reader)
    await reader.evaluate(() => {
      const toc = (window as any).__folioReader.useReader.getState().toc
      return (window as any).__folioReader.getEngine().goToToc(toc.find((t: any) => t.label === '人物表'))
    })
    const anna = (): Promise<string | null> =>
      reader.evaluate(() => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const p = frame.contentDocument?.getElementById('anna')
          if (p) return p.textContent
        }
        return null
      })
    // (the book ends its sentences with 。: its ． are no full stops)
    await expect.poll(anna, { timeout: 20_000 }).toBe('安娜．卡列尼娜')
    await reader.close()
  })

  test('keeps the punctuation of its code as typed', async () => {
    const { app, library } = ctx
    await library.evaluate((id) => window.folio.saveBookData(id, { location: undefined } as any), (await library.evaluate(() => window.folio.getLibrary())).books.find((b) => b.title === '詩與信')!.id)
    const reader = await openReader(app, library, '詩與信')
    await waitReady(reader)
    const text = (id: string): Promise<string | null> =>
      reader.evaluate((i) => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const el = frame.contentDocument?.getElementById(i)
          if (el) return el.textContent
        }
        return null
      }, id)
    // (a comma between Chinese characters in its prose would be set full width)
    await expect.poll(() => text('code'), { timeout: 20_000 }).toBe('print("你好,世界");')
    await reader.close()
  })

  test('takes no paragraph that reads like a title (天下第一) for a heading, nor starts a page at it', async () => {
    const { app, library } = ctx
    await library.evaluate((id) => window.folio.saveBookData(id, { location: undefined } as any), (await library.evaluate(() => window.folio.getLibrary())).books.find((b) => b.title === '詩與信')!.id)
    const reader = await openReader(app, library, '詩與信')
    await waitReady(reader)
    const tianxia = (): Promise<{ heading: boolean; breakBefore: string } | null> =>
      reader.evaluate(() => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const p = frame.contentDocument?.getElementById('tianxia')
          if (p) return { heading: p.hasAttribute('data-folio-heading'), breakBefore: frame.contentWindow!.getComputedStyle(p).breakBefore }
        }
        return null
      })
    await expect.poll(tianxia, { timeout: 20_000 }).toEqual({ heading: false, breakBefore: 'auto' })
    await reader.close()
  })
})
