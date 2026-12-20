import { expect, Page, test } from '@playwright/test'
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
