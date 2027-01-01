import { expect, Page, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { importFixtures, launchApp, Launched, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// What a window saves as it closes. The library is in a folder two PCs share (sync on), and
// the test plays the other PC: it writes a book's data file, as the cloud's client does. A
// window left open at an old page used to save that page again on closing, over the place
// read to since on the other PC. The place a reader stops at must be saved all the same.

let ctx: Launched
let folder: string

interface Place {
  location: string
  progress: number
}

test.describe('The place saved as a window closes', () => {
  test.beforeAll(async () => {
    const userData = mkdtempSync(join(tmpdir(), 'pagewell-e2e-'))
    folder = join(mkdtempSync(join(tmpdir(), 'pagewell-e2e-')), 'Pagewell Library')
    mkdirSync(folder)
    writeFileSync(join(userData, 'library-location.json'), JSON.stringify({ path: folder }))
    ctx = await launchApp(userData)
    await importFixtures(ctx.library, ['alice.epub', 'sample.pdf', 'tone-audiobook.wav'])
    expect((await ctx.library.evaluate(() => window.folio.getSyncInfo())).enabled).toBe(true)
  })

  test.afterAll(async () => {
    await ctx?.app.close()
    for (const dir of [ctx?.userData, folder && dirname(folder)]) if (dir) rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  })

  const bookId = (title: string): Promise<string> => ctx.library.evaluate(async (t) => (await window.folio.getLibrary()).books.find((b) => b.title.includes(t))!.id, title)
  const kept = (id: string): Promise<Place> =>
    ctx.library.evaluate(async (book) => {
      const { location, progress } = await window.folio.getBookData(book)
      return { location: location!, progress: progress! }
    }, id)
  const onDisk = (id: string): any => {
    try {
      return JSON.parse(readFileSync(join(folder, 'data', `${id}.json`), 'utf8'))
    } catch {
      return {} // (not written yet)
    }
  }

  /** The other PC reads on to a place, and its file comes: this PC has taken it in. */
  async function readOnElsewhere(id: string, place: Place): Promise<void> {
    await expect.poll(() => onDisk(id).location, 'saved here first').toBe((await kept(id)).location)
    writeFileSync(join(folder, 'data', `${id}.json`), JSON.stringify({ ...onDisk(id), ...place }))
    await expect.poll(async () => (await kept(id)).location).toBe(place.location)
  }

  /** Closes a book's window as its X does, and waits for what it saves. */
  async function closeWindow(page: Page, id: string): Promise<void> {
    const closed = page.waitForEvent('close')
    await ctx.app.evaluate(({ BrowserWindow }, book) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes(book))!.close(), id)
    await closed
    await ctx.library.waitForTimeout(1000)
  }

  /** Opens a book that reports its place, and waits until it is still. */
  async function open(title: string): Promise<Page> {
    const reader = await openReader(ctx.app, ctx.library, title)
    await reader.waitForFunction(() => {
      const state = (window as any).__folioReader?.useReader.getState()
      return state?.status === 'ready' && state.relocation
    })
    await reader.waitForTimeout(1500)
    return reader
  }
  const shown = (reader: Page): Promise<Place> =>
    reader.evaluate(() => {
      const { location, progress } = (window as any).__folioReader.useReader.getState().data
      return { location, progress }
    })
  async function turn(reader: Page, key: string): Promise<Place> {
    const { location } = await shown(reader)
    await reader.keyboard.press(key)
    await expect.poll(async () => (await shown(reader)).location).not.toBe(location)
    await reader.waitForTimeout(400)
    return shown(reader)
  }

  for (const [title, name] of [['Wonderland', 'an EPUB'], ['Sample PDF', 'a PDF']]) {
    test(`${name}: a window left at an old page doesn't take back the place read to on another PC`, async () => {
      const id = await bookId(title)
      const reader = await open(title)
      for (let i = 0; i < 3; i++) await turn(reader, 'ArrowRight')
      const later = await shown(reader)
      for (let i = 0; i < 2; i++) await turn(reader, 'ArrowLeft')
      const old = await shown(reader)
      expect(old.location).not.toBe(later.location)
      await readOnElsewhere(id, later)
      expect(await shown(reader)).toEqual(old)
      await closeWindow(reader, id)
      expect(onDisk(id)).toMatchObject(later)
      expect(await kept(id)).toEqual(later)
      const again = await open(title)
      expect((await shown(again)).location).toBe(later.location)
      await closeWindow(again, id)
    })

    test(`${name}: a window only laid out anew doesn't take back that place either; the reader going on in it does`, async () => {
      const id = await bookId(title)
      const setReader = (reader: Record<string, unknown>): Promise<unknown> => ctx.library.evaluate((patch) => window.folio.updateSettings({ reader: patch } as any), reader)
      const size = (width: number, height: number): Promise<void> =>
        ctx.app.evaluate(({ BrowserWindow }, to) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes(to.id))!.setContentSize(to.width, to.height), { id, width, height })
      const reader = await open(title)
      await size(1000, 700)
      await reader.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0))
      await reader.waitForTimeout(800)
      for (let i = 0; i < 3; i++) await turn(reader, 'ArrowRight')
      const later = await shown(reader)
      for (let i = 0; i < 2; i++) await turn(reader, 'ArrowLeft')
      await readOnElsewhere(id, later)
      const { placeAt } = onDisk(id)
      const changes: [string, () => Promise<unknown>][] = [
        ['a smaller window', () => size(700, 620)],
        ['a wider one', () => size(1200, 700)],
        ['larger type', () => setReader({ fontSize: 130 })],
        ['scrolling', () => setReader({ scrollMode: 'vertical' })],
        ['pages', () => setReader({ scrollMode: 'paged' })],
        ['one page, not two', () => setReader({ multipleColumns: false })]
      ]
      for (const [what, change] of changes) {
        await change()
        await reader.waitForTimeout(1200)
        expect(await kept(id), what).toEqual(later)
      }
      expect(onDisk(id).placeAt).toBe(placeAt)
      const on = await turn(reader, 'ArrowRight')
      await expect.poll(() => kept(id)).toEqual(on)
      await expect.poll(() => onDisk(id).placeAt).toBeGreaterThan(placeAt)
      await setReader({ fontSize: 100, multipleColumns: true })
      await closeWindow(reader, id)
    })

    test(`${name}: a window left open offers the place read to on another PC, and the way back`, async () => {
      const id = await bookId(title)
      const reader = await open(title)
      const offer = reader.getByTestId('read-on')
      await reader.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0.5))
      await reader.waitForTimeout(800)
      const later = await shown(reader)
      await reader.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0))
      await expect.poll(async () => (await shown(reader)).location).not.toBe(later.location)
      const old = await turn(reader, 'ArrowRight')
      await expect(offer).toHaveCount(0)
      await readOnElsewhere(id, { ...later, placeAt: Date.now() + 1000 } as Place)
      await expect(offer.locator('.zh-prompt-text')).toHaveText(`另一台電腦讀到 ${Math.round(later.progress * 100)}%`)
      expect(await shown(reader)).toEqual(old)
      await offer.getByRole('button', { name: '前往' }).click()
      await expect.poll(async () => (await shown(reader)).location).toBe(later.location)
      await expect(offer).toHaveCount(0)
      await reader.click('.jump-btn.left')
      await expect.poll(async () => (await shown(reader)).location).toBe(old.location)
      // read on once more there, and the reader stays here (a page turned ends the way back, which has the offer's place)
      await turn(reader, 'ArrowRight')
      await expect(reader.locator('.jump-btn')).toHaveCount(0)
      await readOnElsewhere(id, { ...later, placeAt: Date.now() + 5000 } as Place)
      await offer.getByRole('button', { name: '關閉' }).click()
      await expect(offer).toHaveCount(0)
      await closeWindow(reader, id)
      expect(onDisk(id)).toMatchObject(later)
      // a page that scrolls ends above it
      const setReader = (patch: Record<string, unknown>): Promise<unknown> => ctx.library.evaluate((r) => window.folio.updateSettings({ reader: r } as any), patch)
      await setReader({ scrollMode: 'vertical' })
      const scrolled = await open(title)
      await readOnElsewhere(id, { ...old, placeAt: Date.now() + 9000 } as Place)
      const box = (selector: string): Promise<{ top: number; bottom: number }> =>
        scrolled.evaluate((s) => {
          const { top, bottom } = document.querySelector(s)!.getBoundingClientRect()
          return { top, bottom }
        }, selector)
      await expect(scrolled.getByTestId('read-on')).toBeVisible()
      await expect.poll(async () => (await box('.epub-container, .pdf-scroller')).bottom - (await box('.reader-footer')).top).toBeLessThanOrEqual(0)
      await scrolled.getByTestId('read-on').getByRole('button', { name: '前往' }).click()
      await expect.poll(async () => (await shown(scrolled)).location).toBe(old.location)
      await setReader({ scrollMode: 'paged' })
      await closeWindow(scrolled, id)
    })

    test(`${name}: a page turned and the window closed at once is where the book opens again`, async () => {
      const id = await bookId(title)
      // (two turns: the second page's save waits a moment, behind the first's)
      for (const turns of [1, 2]) {
        const reader = await open(title)
        await reader.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0))
        // (there, before the page it turns from is noted: the book may have opened at the next one)
        await expect.poll(async () => (await shown(reader)).progress).toBe(0)
        await turn(reader, 'ArrowRight')
        const closed = reader.waitForEvent('close')
        // closed in the moment the window knows of the page, which it leaves word of
        await reader.evaluate((n) => {
          const { useReader, getEngine } = (window as any).__folioReader
          let left = n
          useReader.subscribe((now: any, was: any) => {
            if (now.data.location === was.data.location) return
            if (--left) return void setTimeout(() => getEngine().next(), 0)
            const { location, progress } = now.data
            localStorage.setItem('closedAt', JSON.stringify({ location, progress }))
            window.folio.closeWindow()
          })
          void getEngine().next()
        }, turns)
        await closed
        await ctx.library.waitForTimeout(1000)
        const stop = await ctx.library.evaluate(() => JSON.parse(localStorage.getItem('closedAt')!))
        expect(await kept(id), `${turns} turned`).toEqual(stop)
        expect(onDisk(id)).toMatchObject(stop)
      }
    })
  }

  test('gone to another place, and the window closed before its page is there, the book opens at it', async () => {
    const id = await bookId('Wonderland')
    const setReader = (reader: Record<string, unknown>): Promise<unknown> => ctx.library.evaluate((patch) => window.folio.updateSettings({ reader: patch } as any), reader)
    const page = (reader: Page): Promise<string> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)
    const go = (reader: Page, way: string, close = false): Promise<void> =>
      reader.evaluate(
        ([way, close]) => {
          const engine = (window as any).__folioReader.getEngine()
          const entry = engine.getToc().at(-2)
          void (way === 'the contents' ? engine.goToToc(entry) : engine.goToProgress(way === 'the start' ? 0 : 0.7))
          if (close) window.folio.closeWindow()
        },
        [way, close] as const
      )
    for (const scrollMode of ['paged', 'vertical']) {
      await setReader({ scrollMode })
      for (const way of ['the contents', 'the progress bar']) {
        const reader = await open('Wonderland')
        await go(reader, way)
        await reader.waitForTimeout(1500)
        const there = { at: await page(reader), ...(await shown(reader)) }
        await go(reader, 'the start')
        await expect.poll(async () => (await shown(reader)).progress).toBeLessThan(0.1)
        await reader.waitForTimeout(1000)
        const closed = reader.waitForEvent('close')
        await go(reader, way, true)
        await closed
        await ctx.library.waitForTimeout(1000)
        expect((await kept(id)).progress, `${scrollMode}, by ${way}`).toBeCloseTo(there.progress, 1)
        const again = await open('Wonderland')
        expect(await page(again), `${scrollMode}, by ${way}`).toBe(there.at)
        await closeWindow(again, id)
      }
    }
    await setReader({ scrollMode: 'paged' })
  })

  test('files of the other PC that came the moment before a window closes are not written over', async () => {
    const id = await bookId('Wonderland')
    const reader = await open('Wonderland')
    await turn(reader, 'ArrowRight')
    const later = await turn(reader, 'ArrowRight')
    const old = await turn(reader, 'ArrowLeft')
    await expect.poll(() => onDisk(id).location).toBe(old.location)
    // (library.json has how far the book is read within READING_SAVE_MS of the turns)
    const libraryFile = join(folder, 'library.json')
    await reader.waitForTimeout(11_000)
    const mark = { id: 'theirs', color: 'yellow', cfi: 'epubcfi(/6/4!/4/2,/1:0,/1:4)', text: 'theirs', createdAt: 1, updatedAt: 1 }
    const data = JSON.stringify({ ...onDisk(id), ...later, annotations: [mark] })
    const library = readFileSync(libraryFile, 'utf8').replace('Lewis Carroll', 'Changed on the other PC')
    expect(library).toContain('Changed on the other PC')
    // (the time read, counted every 15 s in a window with the focus, waits to be saved; no
    // hidden window has it)
    const secondsRead = (text: string): number => Object.values(JSON.parse(text).stats.days as Record<string, number>).reduce((a, b) => a + b, 0)
    await reader.evaluate((book) => window.folio.addReadingTime(15, book), id)
    writeFileSync(join(folder, 'data', `${id}.json`), data)
    writeFileSync(libraryFile, library)
    await closeWindow(reader, id)
    expect(readFileSync(join(folder, 'data', `${id}.json`), 'utf8')).toBe(data)
    const now = readFileSync(libraryFile, 'utf8')
    expect(JSON.parse(now).books).toEqual(JSON.parse(library).books)
    expect(secondsRead(now)).toBeGreaterThanOrEqual(secondsRead(library) + 15)
    expect(await kept(id)).toEqual(later)
    // the shelf follows the book's own data
    expect(await ctx.library.evaluate(async (book) => (await window.folio.getLibrary()).books.find((b) => b.id === book)!.progress, id)).toBe(later.progress)
  })

  test('a highlight that comes from the other PC while a book is being opened is shown, and stays', async () => {
    const id = await bookId('Wonderland')
    const words = (name: string, at: number): any => ({ id: name, color: 'yellow', cfi: `epubcfi(/6/4!/4/2,/1:${at},/1:${at + 4})`, text: name, createdAt: 1, updatedAt: 1 })
    await ctx.library.evaluate(([book, annotations]) => window.folio.saveBookData(book, { annotations }), [id, [words('mine', 0)]] as const)
    await expect.poll(() => onDisk(id).annotations?.map((a: { id: string }) => a.id)).toEqual(['mine'])
    // the book's file is slow to come (a large one, or a slow disk) until the test lets it
    await ctx.app.evaluate(({ ipcMain }) => {
      const handlers = (ipcMain as any)._invokeHandlers as Map<string, (...args: unknown[]) => unknown>
      const read = handlers.get('library:read-book')!
      handlers.set('library:read-book', async (...args) => {
        await new Promise<void>((resolve) => ((globalThis as any).letItCome = resolve))
        handlers.set('library:read-book', read)
        return read(...args)
      })
    })
    const opening = open('Wonderland')
    await expect.poll(() => ctx.app.evaluate(() => !!(globalThis as any).letItCome)).toBe(true)
    writeFileSync(join(folder, 'data', `${id}.json`), JSON.stringify({ ...onDisk(id), annotations: [words('mine', 0), words('theirs', 5)] }))
    await expect.poll(() => ctx.library.evaluate(async (book) => (await window.folio.getBookData(book)).annotations.length, id)).toBe(2)
    await ctx.app.evaluate(() => (globalThis as any).letItCome())
    const reader = await opening
    expect(await reader.evaluate(() => (window as any).__folioReader.useReader.getState().data.annotations.map((a: { id: string }) => a.id))).toEqual(['mine', 'theirs'])
    // (and with the next change of the reader's, which saves the list as this window has it)
    await reader.evaluate(() => (window as any).__folioReader.useReader.setState({ notesOpen: true, notesTab: 'notes' }))
    const card = reader.locator('.note-card', { hasText: 'mine' })
    await card.hover()
    await card.getByRole('button', { name: '移除畫線' }).click()
    await closeWindow(reader, id)
    expect(onDisk(id).annotations.map((a: { id: string }) => a.id)).toEqual(['theirs'])
  })

  test('a bookmark made while the book’s new file is on its way is known by the file it was made in', async () => {
    const id = await bookId('Wonderland')
    const hashNow = (): Promise<string> => ctx.library.evaluate(async (book) => (await window.folio.getLibrary()).books.find((b) => b.id === book)!.hash, id)
    /** The other PC gives the book another file: library.json says so before the file is here. */
    const giveFile = (hash: string): Promise<void> =>
      expect
        .poll(async () => {
          const library = JSON.parse(readFileSync(join(folder, 'library.json'), 'utf8'))
          library.books.find((b: { id: string }) => b.id === id).hash = hash
          writeFileSync(join(folder, 'library.json'), JSON.stringify(library))
          await ctx.library.waitForTimeout(700)
          return hashNow()
        })
        .toBe(hash)
    const own = await hashNow()
    await giveFile('f'.repeat(40))
    const reader = await open('Wonderland')
    // (a page with words on it: the cover has none)
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0.5))
    await expect.poll(async () => (await shown(reader)).progress).toBeGreaterThan(0.4)
    await reader.waitForTimeout(400)
    await reader.locator('.bookmark-btn').click()
    await expect.poll(() => onDisk(id).bookmarks?.at(-1)?.quote?.exact.length).toBeGreaterThan(10)
    expect(onDisk(id).bookmarks.at(-1).anchoredIn.split('/')[0]).toBe(own)
    await reader.locator('.bookmark-btn').click()
    await closeWindow(reader, id)
    await giveFile(own)
  })

  test('a highlight made as the window closes is kept, though the page was not turned', async () => {
    const id = await bookId('Wonderland')
    const reader = await open('Wonderland')
    const closed = reader.waitForEvent('close')
    await reader.evaluate((book) => {
      const now = Date.now()
      void window.folio.saveBookData(book, { annotations: [{ id: 'last', color: 'yellow', cfi: 'epubcfi(/6/4!/4/2,/1:0,/1:4)', text: 'last', createdAt: now, updatedAt: now }] })
      window.folio.closeWindow()
    }, id)
    await closed
    await ctx.library.waitForTimeout(1000)
    expect(onDisk(id).annotations.map((a: { id: string }) => a.id)).toEqual(['last'])
  })

  // How far a book is read hangs on where its story ends, which is looked for as it opens. Where it was
  // gone to meanwhile was told only after that, and never if the window was closed before.
  test('a book closed before it is known where its story ends is kept at the place gone to, and is finished at its end', async () => {
    const id = await bookId('Wonderland')
    const first = await open('Wonderland')
    await first.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0.42))
    const left = await turn(first, 'ArrowRight')
    const pages: Place[] = []
    for (let i = 0; i < 3; i++) pages.push(await turn(first, 'ArrowRight'))
    await closeWindow(first, id)
    // from now on the end of the story is never found
    await ctx.app.context().addInitScript(() => {
      if (!localStorage.getItem('endNotFound')) return
      const wait = setInterval(() => {
        const engine = (window as any).__folioReader?.getEngine()
        if (!engine) return
        clearInterval(wait)
        engine.locateStoryEnd = () => new Promise(() => undefined)
      }, 1)
    })
    await ctx.library.evaluate(() => localStorage.setItem('endNotFound', '1'))
    const finished = (): Promise<boolean> => ctx.library.evaluate(async (book) => !!(await window.folio.getLibrary()).books.find((b) => b.id === book)!.finished, id)
    const again = async (): Promise<Page> => {
      await ctx.library.evaluate(([book, place]) => window.folio.saveBookData(book, place), [id, left] as const)
      await ctx.library.evaluate((book) => window.folio.updateBook(book, { finished: false }), id)
      const reader = await openReader(ctx.app, ctx.library, 'Wonderland')
      await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready')
      return reader
    }
    try {
      const turned = await again()
      for (const { location } of pages) {
        await turned.keyboard.press('ArrowRight')
        await turned.waitForFunction((cfi) => (window as any).__folioReader.getEngine().location?.start.cfi === cfi, location)
      }
      const named = await turned.evaluate(() => document.querySelector('.footer-count')?.textContent)
      await closeWindow(turned, id)
      const { location, progress } = await kept(id)
      expect(location).toBe(pages[2].location)
      expect(progress).toBeCloseTo(pages[2].progress, 6)
      // (no number was named for it that could be another a moment later)
      expect(named).toBe('')

      const ended = await again()
      await ended.keyboard.press('End')
      await ended.waitForFunction(() => (window as any).__folioReader.getEngine().rendition.location?.atEnd)
      await ended.waitForTimeout(300)
      expect(await ended.evaluate(() => (window as any).__folioReader.useReader.getState().jump?.back?.location), 'the way back').toBe(left.location)
      await closeWindow(ended, id)
      expect(await finished()).toBe(true)
      expect((await kept(id)).progress).toBe(1)
    } finally {
      await ctx.library.evaluate((book) => {
        localStorage.removeItem('endNotFound')
        return window.folio.updateBook(book, { finished: false })
      }, id)
    }
  })

  test.describe('a note being typed', () => {
    const highlight = (id: string, more: Record<string, unknown> = {}): any => ({ id, color: 'yellow', cfi: 'epubcfi(/6/4!/4/2,/1:0,/1:4)', text: id, createdAt: 1, updatedAt: 1, ...more })
    const notes = (id: string): Record<string, string | undefined> => Object.fromEntries((onDisk(id).annotations ?? []).map((a: any) => [a.id, a.note]))
    /** The book open with these highlights, and the note of the first being written. */
    async function editing(id: string, ...annotations: any[]): Promise<Page> {
      await ctx.library.evaluate(([book, list]) => window.folio.saveBookData(book, { annotations: list }), [id, annotations] as const)
      await expect.poll(() => Object.keys(notes(id))).toEqual(annotations.map((a) => a.id))
      const reader = await open('Wonderland')
      await reader.evaluate((first) => (window as any).__folioReader.useReader.setState({ noteEditor: { id: first, rect: new DOMRect(300, 200, 40, 20) } }), annotations[0].id)
      await expect(reader.locator('.note-editor textarea')).toBeFocused()
      return reader
    }

    test('is kept when the window closes', async () => {
      const id = await bookId('Wonderland')
      const reader = await editing(id, highlight('new'), highlight('other', { note: 'as it was' }))
      await reader.keyboard.type('half a thought')
      await closeWindow(reader, id)
      expect(notes(id)).toEqual({ new: 'half a thought', other: 'as it was' })
    })

    test('is kept with what another PC wrote in the moment before', async () => {
      const id = await bookId('Wonderland')
      const reader = await editing(id, highlight('mine'))
      await reader.keyboard.type('half a thought')
      writeFileSync(join(folder, 'data', `${id}.json`), JSON.stringify({ ...onDisk(id), annotations: [highlight('mine'), highlight('theirs', { note: 'from the other PC' })] }))
      await closeWindow(reader, id)
      expect(notes(id)).toEqual({ mine: 'half a thought', theirs: 'from the other PC' })
    })

    test('takes no note away when the window closes on an empty box, or on one nothing was typed in', async () => {
      const id = await bookId('Wonderland')
      const emptied = await editing(id, highlight('mine', { note: 'as it was' }))
      await emptied.keyboard.press('Control+A')
      await emptied.keyboard.press('Delete')
      await closeWindow(emptied, id)
      expect(notes(id)).toEqual({ mine: 'as it was' })
      const untouched = await editing(id, highlight('mine', { note: 'as it was' }))
      writeFileSync(join(folder, 'data', `${id}.json`), JSON.stringify({ ...onDisk(id), annotations: [highlight('mine', { note: 'changed on the other PC', updatedAt: 2 })] }))
      await expect.poll(() => untouched.evaluate(() => (window as any).__folioReader.useReader.getState().data.annotations[0].note)).toBe('changed on the other PC')
      await closeWindow(untouched, id)
      expect(notes(id)).toEqual({ mine: 'changed on the other PC' })
    })

    test('is kept when the app quits', async () => {
      const id = await bookId('Wonderland')
      const reader = await editing(id, highlight('new'))
      await reader.keyboard.type('half a thought')
      await ctx.app.close()
      expect(notes(id)).toEqual({ new: 'half a thought' })
      ctx = await launchApp(ctx.userData)
    })
  })

  test('an audiobook: a paused player doesn’t take back the place listened to on another PC; one moved is saved', async () => {
    const id = await bookId('tone-audiobook')
    const seek = (player: Page, to: number): Promise<void> =>
      player.evaluate(async (seconds) => {
        const audio = document.querySelector('audio')!
        audio.currentTime = seconds
        await new Promise((r) => setTimeout(r, 300))
      }, to)
    const player = await openReader(ctx.app, ctx.library, 'tone-audiobook')
    await player.click('button[aria-label="播放"]')
    await expect.poll(() => player.evaluate(() => document.querySelector('audio')?.currentTime ?? 0)).toBeGreaterThan(1)
    await player.click('button[aria-label="暫停"]')
    await expect.poll(async () => Number((await kept(id)).location ?? 0)).toBeGreaterThan(0)
    await readOnElsewhere(id, { location: '3', progress: 0.5 })
    await closeWindow(player, id)
    expect(onDisk(id)).toMatchObject({ location: '3', progress: 0.5 })
    // paused, and moved to another second
    const again = await openReader(ctx.app, ctx.library, 'tone-audiobook')
    await expect.poll(() => again.evaluate(() => document.querySelector('audio')?.currentTime)).toBe(3)
    await seek(again, 2)
    await closeWindow(again, id)
    expect(onDisk(id).location).toBe('2')
  })

  /** Ten minutes of nothing, as a WAV of 8,000 bytes a second. */
  function silence(): Buffer {
    const bytes = 600 * 8000
    const wav = Buffer.alloc(44 + bytes, 0x80)
    wav.write('RIFF', 0, 'latin1')
    wav.writeUInt32LE(36 + bytes, 4)
    wav.write('WAVEfmt ', 8, 'latin1')
    wav.writeUInt32LE(16, 16)
    for (const [i, n] of [1, 1, 8000, 0, 8000, 0, 1, 8].entries()) wav.writeUInt16LE(n, 20 + i * 2)
    wav.write('data', 36, 'latin1')
    wav.writeUInt32LE(bytes, 40)
    return wav
  }
  const shownAt = (player: Page): Promise<number> => player.evaluate(() => Math.floor(document.querySelector('audio')?.currentTime ?? -1))

  test('an audiobook: a paused player offers the place listened to on another PC, and the way back', async () => {
    const file = join(dirname(folder), 'silence.wav')
    writeFileSync(file, silence())
    await ctx.library.evaluate((path) => window.folio.importFiles([path]), file)
    const id = await bookId('silence')
    await ctx.library.evaluate((book) => window.folio.saveBookData(book, { location: '65', progress: 0.1 }), id)
    const player = await openReader(ctx.app, ctx.library, 'silence')
    await expect.poll(() => shownAt(player)).toBe(65)
    const notice = player.getByTestId('listen-on')
    const hold = (key: string): Promise<void> => player.keyboard.down(key).then(() => player.keyboard.down(key)).then(() => player.keyboard.up(key))
    await expect(notice).toHaveCount(0)
    await readOnElsewhere(id, { location: '310', progress: 0.52, placeAt: Date.now() + 1000 } as Place)
    await expect(notice).toContainText('另一台電腦聽到 5:10')
    expect(await shownAt(player)).toBe(65)
    await notice.getByRole('button', { name: '前往' }).click()
    await expect.poll(() => shownAt(player)).toBe(310)
    await expect(notice).toContainText('已跳到另一台電腦聽到的地方')
    await notice.getByRole('button', { name: '返回' }).click()
    await expect.poll(() => shownAt(player)).toBe(65)
    await expect(notice).toHaveCount(0)
    await expect.poll(() => onDisk(id).location).toBe('65')
    // two clicks go there, not there and back; nor does Enter held down, and Space presses the button
    for (const [n, press] of [() => notice.getByRole('button', { name: '前往' }).dblclick(), () => hold('Enter'), () => player.keyboard.press('Space')].entries()) {
      const to = 320 + n * 40
      await readOnElsewhere(id, { location: String(to), progress: to / 600, placeAt: Date.now() + 1000 } as Place)
      await expect(notice).toContainText(`5:${to - 300}`.replace('5:60', '6:00').replace('5:100', '6:40'))
      await notice.getByRole('button', { name: '前往' }).focus()
      await press()
      await expect.poll(() => shownAt(player)).toBe(to)
      await player.waitForTimeout(300)
      expect(await player.evaluate(() => document.querySelector('audio')!.paused)).toBe(true)
      expect(await shownAt(player)).toBe(to)
      await expect.poll(() => onDisk(id).location).toBe(String(to))
      await notice.getByRole('button', { name: '返回' }).click()
      await expect.poll(() => shownAt(player)).toBe(65)
      await expect.poll(() => onDisk(id).location).toBe('65')
    }
    // gone there with the mouse, Space plays on from there
    await readOnElsewhere(id, { location: '310', progress: 0.52, placeAt: Date.now() + 1000 } as Place)
    await notice.getByRole('button', { name: '前往' }).click()
    await player.keyboard.press('Space')
    await expect.poll(() => shownAt(player)).toBeGreaterThan(311)
    await player.keyboard.press('Space')
    await expect.poll(() => player.evaluate(() => document.querySelector('audio')!.paused)).toBe(true)
    // a move made while paused is kept at once
    await player.evaluate(() => void (document.querySelector('audio')!.currentTime = 90))
    await expect.poll(() => onDisk(id).location).toBe('90')
    // once more, and the window is closed without an answer: that place is kept
    await readOnElsewhere(id, { location: '400', progress: 0.67, placeAt: Date.now() + 5000 } as Place)
    await expect(notice).toContainText('6:40')
    await closeWindow(player, id)
    expect(onDisk(id).location).toBe('400')
  })

  /** A book in chapters, open at 1:05 of the first, whose streams come as `net` says. */
  async function inChapters(name: string): Promise<{ id: string; player: Page; net: { slow: number; gone: boolean } }> {
    const wav = silence()
    const net = { slow: 0, gone: false }
    await ctx.app.context().unroute('https://archive.org/**')
    await ctx.app.context().route('https://archive.org/**', async (route) => {
      await new Promise((r) => setTimeout(r, net.slow))
      if (net.gone) return route.abort()
      const [, from = '0', to = ''] = /bytes=(\d*)-(\d*)/.exec(route.request().headers().range ?? '') ?? []
      const [start, end] = [Number(from), to ? Number(to) : wav.length - 1]
      const headers = { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${wav.length}` }
      await route.fulfill({ status: 206, headers, body: wav.subarray(start, end + 1) })
    })
    const id = await ctx.library.evaluate(async (title) => {
      // (the second is listed as shorter than it is)
      const tracks = [600, 100, 600].map((duration, i) => ({ title: `Part ${i + 1}`, url: `https://archive.org/download/test/${i + 1}.wav`, duration }))
      return (await window.folio.storeGet({ kind: 'audiobook', source: `test:${title}`, title, author: '', tracks })).book.id
    }, name)
    await ctx.library.evaluate((book) => window.folio.saveBookData(book, { location: '0:65', progress: 0.03 }), id)
    const player = await openReader(ctx.app, ctx.library, name)
    await expect.poll(() => shownAt(player)).toBe(65)
    return { id, player, net }
  }
  const loaded = (player: Page): Promise<void> => expect.poll(() => player.evaluate(() => document.querySelector('audio')!.readyState)).toBeGreaterThan(0)
  const paused = (player: Page): Promise<boolean> => player.evaluate(() => document.querySelector('audio')!.paused)
  const plays = (player: Page): Promise<void> =>
    expect.poll(() => player.evaluate(() => !document.querySelector('audio')!.paused && document.querySelector('audio')!.currentTime > 0.5)).toBe(true)

  test('an audiobook in chapters: the offer leads to another chapter, and back', async () => {
    const { id, player, net } = await inChapters('In three chapters')
    const chapter = player.getByTestId('audio-chapter')
    const notice = player.getByTestId('listen-on')
    await readOnElsewhere(id, { location: '2:310', progress: 0.84, placeAt: Date.now() + 1000 } as Place)
    await expect(notice).toContainText('另一台電腦聽到第 3 章 5:10')
    await expect(chapter).toContainText('Part 1')
    await notice.getByRole('button', { name: '前往' }).click()
    await expect(chapter).toContainText('Part 3')
    await expect.poll(() => shownAt(player)).toBe(310)
    expect(await paused(player)).toBe(true)
    // (the way back stays, as the player tells of where it is now)
    await player.waitForTimeout(500)
    await notice.getByRole('button', { name: '返回' }).click()
    await expect(chapter).toContainText('Part 1')
    await expect.poll(() => shownAt(player)).toBe(65)
    await expect.poll(() => onDisk(id)).toMatchObject({ location: '0:65', progress: 0.03 })
    await readOnElsewhere(id, { location: '1:310', progress: 0.5, placeAt: Date.now() + 1000 } as Place)
    await notice.getByRole('button', { name: '前往' }).click()
    await expect.poll(() => shownAt(player)).toBe(310)
    await expect.poll(() => onDisk(id).location).toBe('1:310')
    await notice.getByRole('button', { name: '返回' }).click()
    await expect.poll(() => shownAt(player)).toBe(65)
    // the other PC heard it to its end: there, not at the start of its last chapter
    await readOnElsewhere(id, { location: '2:600', progress: 1, placeAt: Date.now() + 1000 } as Place)
    await notice.getByRole('button', { name: '前往' }).click()
    await expect.poll(() => shownAt(player)).toBe(599)
    await notice.getByRole('button', { name: '返回' }).click()
    await expect.poll(() => shownAt(player)).toBe(65)
    await closeWindow(player, id)
    // gone to before the sound is loaded, it starts there
    await ctx.library.evaluate((book) => window.folio.saveBookData(book, { location: '0:65', progress: 0.03 }), id)
    net.slow = 4000
    const again = await openReader(ctx.app, ctx.library, 'In three chapters')
    await expect(again.getByTestId('audio-chapter')).toContainText('Part 1')
    await readOnElsewhere(id, { location: '0:310', progress: 0.17, placeAt: Date.now() + 1000 } as Place)
    await again.getByTestId('listen-on').getByRole('button', { name: '前往' }).click()
    expect(await again.evaluate(() => document.querySelector('audio')!.readyState)).toBe(0)
    await expect.poll(() => shownAt(again)).toBe(310)
    await closeWindow(again, id)
    expect(onDisk(id).location).toBe('0:310')
  })

  test('an audiobook in chapters: one that comes by itself plays, unless it is paused as it is loaded', async () => {
    const { id, player, net } = await inChapters('In chapters that come')
    const chapter = player.getByTestId('audio-chapter')
    // there and back before the other chapter is loaded, a book that plays goes on
    await player.click('button[aria-label="播放"]')
    net.slow = 1500
    await player.click('button[aria-label="下一章"]')
    await player.click('button[aria-label="上一章"]')
    await expect(chapter).toContainText('Part 1')
    await plays(player)
    // the next chapter comes by itself, with the button for it: pressed, by the mouse or a key, while it is loaded, the book stays paused
    for (const press of [undefined, () => player.click('button[aria-label="暫停"]'), () => player.keyboard.press('Control+.')]) {
      if (await paused(player)) await player.click('button[aria-label="播放"]')
      await player.evaluate(() => void (document.querySelector('audio')!.currentTime = 599.5))
      await expect.poll(() => player.evaluate(() => document.querySelector('audio')!.readyState)).toBe(0)
      await expect(player.locator('button[aria-label="暫停"]')).toBeVisible()
      await press?.()
      await loaded(player)
      await player.waitForTimeout(500)
      expect(await paused(player)).toBe(!!press)
      await player.evaluate(() => document.querySelector('audio')!.pause())
      await player.click('button[aria-label="上一章"]')
      await loaded(player)
    }
    await closeWindow(player, id)
  })

  test('an audiobook in chapters: one that can’t be reached says so, and plays once it can', async () => {
    const { id, player, net } = await inChapters('In chapters that fail')
    const notice = player.getByTestId('listen-on')
    // it stops, and the reader is told where the other PC is
    await player.click('button[aria-label="播放"]')
    net.gone = true
    await player.click('button[aria-label="下一章"]')
    await expect(player.locator('button[aria-label="播放"]')).toBeVisible()
    await expect(player.locator('.toast')).toContainText('連不上這一章')
    await readOnElsewhere(id, { location: '0:310', progress: 0.17, placeAt: Date.now() + 1000 } as Place)
    await expect(notice).toContainText('另一台電腦聽到第 1 章 5:10')
    // (the message doesn't cover it)
    const bottom = await player.locator('.toast').evaluate((el) => el.getBoundingClientRect().bottom)
    expect(bottom).toBeLessThanOrEqual(await notice.evaluate((el) => el.getBoundingClientRect().top))
    // once it is there again, the button plays it
    await notice.getByRole('button', { name: '關閉' }).click()
    net.gone = false
    await player.click('button[aria-label="播放"]')
    await plays(player)
    // broken off in the middle of a chapter, it goes on from there
    await player.evaluate(() => {
      const audio = document.querySelector('audio')!
      audio.currentTime = 120
    })
    await expect.poll(async () => (await kept(id)).location).toMatch(/^1:12\d$/)
    net.gone = true
    await player.evaluate(() => document.querySelector('audio')!.load())
    await expect(player.locator('button[aria-label="播放"]')).toBeVisible()
    net.gone = false
    await player.click('button[aria-label="播放"]')
    await expect.poll(() => shownAt(player)).toBeGreaterThanOrEqual(120)
    await player.click('button[aria-label="暫停"]')
    await closeWindow(player, id)
    // heard to its end, and opened without a connection: its last chapter starts anew, as with one
    await ctx.library.evaluate((book) => window.folio.saveBookData(book, { location: '2:600', progress: 1 }), id)
    net.gone = true
    const again = await openReader(ctx.app, ctx.library, 'In chapters that fail')
    await expect(again.locator('.toast')).toContainText('連不上這一章')
    net.gone = false
    await again.click('button[aria-label="播放"]')
    await plays(again)
    expect(await shownAt(again)).toBeLessThan(60)
    await closeWindow(again, id)
  })
})
