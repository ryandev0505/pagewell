import { expect, Page, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { importFixtures, launchApp, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// A library shared by two PCs (C2): the reader saves each change to highlights and bookmarks
// on its own, so a delete is a delete and nothing else is taken away with it.

async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
  await page.waitForFunction(() => !!(window as any).__folioReader.useReader.getState().relocation, null, { timeout: 30_000 })
}

test('a highlight and a bookmark deleted in the reader stay deleted, and what they were is kept', async () => {
  const { app, library } = await launchApp()
  try {
    await importFixtures(library, ['alice.epub'])
    const id = await library.evaluate(async () => {
      const book = (await window.folio.getLibrary()).books[0]
      const day = new Date(2026, 11, 20, 9).getTime()
      const mark = (n: string, text: string, note?: string): any => ({
        id: n,
        color: 'yellow',
        cfi: `epubcfi(/6/8!/4/${n === 'h1' ? 2 : 4},/1:0,/1:20)`,
        text,
        ...(note ? { note } : {}),
        chapter: 'Down the Rabbit-Hole',
        progress: 0.1,
        createdAt: day,
        updatedAt: day
      })
      await window.folio.saveBookData(book.id, {
        annotations: [mark('h1', 'Down, down, down.', 'a note of mine'), mark('h2', 'Would the fall never come to an end?')],
        bookmarks: [
          { id: 'b1', cfi: 'epubcfi(/6/8!/4/2/1:0)', excerpt: 'first', createdAt: day },
          { id: 'b2', cfi: 'epubcfi(/6/10!/4/2/1:0)', excerpt: 'second', createdAt: day }
        ]
      })
      return book.id
    })

    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    await reader.click('button[aria-label="筆記與書籤"]')
    const notes = reader.locator('.notes-sidebar')
    // (a card's delete button shows when the pointer is on the card)
    const card = notes.locator('.note-card', { hasText: 'Down, down, down.' })
    await card.hover()
    await card.locator('.note-card-delete').click()
    await expect(notes.locator('.note-card')).toHaveCount(1)
    await notes.locator('[role="tab"][data-tab="bookmarks"]').click()
    const row = notes.locator('.bm-row', { hasText: 'first' })
    await row.hover()
    await row.locator('.bm-delete').click()
    await expect(notes.locator('.bm-row')).toHaveCount(1)
    await reader.close()

    const saved = await library.evaluate((book) => window.folio.getBookData(book), id)
    expect(saved.annotations.map((a) => a.id)).toEqual(['h2'])
    expect(saved.bookmarks.map((b) => b.id)).toEqual(['b2'])
    // kept as deleted, the note with it: a copy of them on another PC doesn't bring them back
    expect(saved.deleted?.map((d) => `${d.list}/${d.id}`).sort()).toEqual(['annotations/h1', 'bookmarks/b1'])
    expect((saved.deleted?.find((d) => d.id === 'h1')?.item as any)?.note).toBe('a note of mine')

    // a list sent whole (as 1.10 sent them) adds, and deletes nothing it leaves out
    await library.evaluate((book) => window.folio.saveBookData(book, { annotations: [] }), id)
    const again = await openReader(app, library, 'Alice')
    await waitReady(again)
    const shown = await again.evaluate(() => {
      const data = (window as any).__folioReader.useReader.getState().data
      return { annotations: data.annotations.map((a: any) => a.id), bookmarks: data.bookmarks.map((b: any) => b.id) }
    })
    expect(shown).toEqual({ annotations: ['h2'], bookmarks: ['b2'] })
    await again.close()
  } finally {
    await app.close()
  }
})

test('two PCs on one synced folder: changes made at the same moment are all kept, and a removal stays', async () => {
  const cloud = mkdtempSync(join(tmpdir(), 'pagewell-e2e-cloud-'))
  const shared = join(cloud, 'Pagewell Library')
  mkdirSync(shared)
  const profile = (name: string): string => {
    const dir = mkdtempSync(join(tmpdir(), `pagewell-e2e-sync-${name}-`))
    writeFileSync(join(dir, 'library-location.json'), JSON.stringify({ path: shared }))
    return dir
  }
  const a = await launchApp(profile('a'))
  let b: Awaited<ReturnType<typeof launchApp>> | undefined
  try {
    await importFixtures(a.library, ['alice.epub', 'xiyouji.epub'])
    await a.library.waitForTimeout(1000)
    b = await launchApp(profile('b'))
    const second = b
    await expect.poll(async () => (await second.library.evaluate(() => window.folio.getLibrary())).books.length).toBe(2)
    const state = async (page: Page): Promise<{ books: string[]; collections: string[] }> =>
      page.evaluate(async () => {
        const s = await window.folio.getLibrary()
        return { books: s.books.map((x) => x.title).sort(), collections: s.collections.map((c) => c.name).sort() }
      })
    // each PC makes a collection, the second this many ms after the first
    for (const delay of [0, 150, 300]) {
      await a.library.evaluate((n) => window.folio.createCollection(n, []), `A ${delay}`)
      await a.library.waitForTimeout(delay)
      await second.library.evaluate((n) => window.folio.createCollection(n, []), `B ${delay}`)
    }
    const all = ['A 0', 'A 150', 'A 300', 'B 0', 'B 150', 'B 300']
    for (const page of [a.library, second.library]) await expect.poll(async () => (await state(page)).collections, { timeout: 15_000 }).toEqual(all)
    // a book removed on A while B saves a change: it stays removed on both
    await a.library.evaluate(async () => window.folio.removeBooks([(await window.folio.getLibrary()).books.find((x) => /alice/i.test(x.title))!.id]))
    await second.library.evaluate(() => window.folio.createCollection('B after', []))
    for (const page of [a.library, second.library]) {
      await expect.poll(async () => (await state(page)).books, { timeout: 15_000 }).toEqual(['西遊記'])
      await expect.poll(async () => (await state(page)).collections, { timeout: 15_000 }).toContain('B after')
    }
    await a.library.waitForTimeout(2000)
    expect((await state(second.library)).books).toEqual(['西遊記'])
  } finally {
    await a.app.close()
    await b?.app.close()
  }
})

test('a PC with an older Pagewell writing the synced library is told of, once', async () => {
  const cloud = mkdtempSync(join(tmpdir(), 'pagewell-e2e-cloud-'))
  const shared = join(cloud, 'Pagewell Library')
  mkdirSync(shared)
  const userData = mkdtempSync(join(tmpdir(), 'pagewell-e2e-older-'))
  writeFileSync(join(userData, 'library-location.json'), JSON.stringify({ path: shared }))
  const { app, library } = await launchApp(userData)
  try {
    await importFixtures(library, ['alice.epub'])
    await library.waitForTimeout(1500)
    const notice = library.locator('.info-bar[data-notice="olderPagewell"]')
    await expect(notice).toHaveCount(0)
    // Pagewell 1.10 on another PC renames the book and writes library.json as it does, without what it doesn't know
    const file = JSON.parse(readFileSync(join(shared, 'library.json'), 'utf8'))
    delete file.sync
    file.books[0].title = 'Renamed on 1.10'
    writeFileSync(join(shared, 'library.json'), JSON.stringify(file))
    await expect(notice).toBeVisible({ timeout: 15_000 })
    await expect(notice).toContainText('另一台電腦用的是較舊的頁頁')
    await expect.poll(async () => (await library.evaluate(() => window.folio.getLibrary())).books[0].title).toBe('Renamed on 1.10')
    await notice.locator('button[aria-label="關閉"]').click()
    await expect(notice).toHaveCount(0)
  } finally {
    await app.close()
  }
})
