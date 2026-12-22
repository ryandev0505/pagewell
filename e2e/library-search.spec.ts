import { expect, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { launchApp } from './launch'

// The search in the title bar, as it is typed: with a keyboard's apostrophe, and in the Chinese
// characters the reader writes, which need not be the ones of the title.

test('the library and the free books are found in either kind of Chinese characters', async () => {
  const { app, library } = await launchApp()
  try {
    // Offline: the catalogue has one Chinese book, and finds a title only as it is written there
    await app.evaluate(({ session }) => {
      const asked: string[] = ((globalThis as unknown as { __asked: string[] }).__asked = [])
      const dream = {
        id: 24264,
        title: '紅樓夢',
        authors: [{ name: 'Cao, Xueqin' }],
        languages: ['zh'],
        formats: { 'application/epub+zip': 'https://www.gutenberg.org/ebooks/24264.epub3.images' }
      }
      for (const ses of [session.defaultSession, session.fromPartition('store-net')]) {
        ses.protocol.handle('https', (req) => {
          const url = new URL(req.url)
          const typed = url.searchParams.get('search')
          if (typed) asked.push(typed)
          const results = typed && dream.title.includes(typed) ? [dream] : []
          return new Response(JSON.stringify({ results, books: [] }), { headers: { 'content-type': 'application/json' } })
        })
      }
    })
    const folder = mkdtempSync(join(tmpdir(), 'pagewell-e2e-'))
    const files = ['三体', '城南舊事', 'The Reader’s Year'].map((title) => join(folder, `${title}.txt`))
    for (const [i, file] of files.entries()) writeFileSync(file, `Book ${i + 1}.\n\nThe end.\n`)
    await library.evaluate((paths) => window.folio.importFiles(paths), files)
    await expect.poll(() => library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(3)

    const own = library.locator('.search-section .book-tile')
    for (const [typed, found] of [
      ['三體', '三体'],
      ['城南旧事', '城南舊事'],
      ["reader's", 'The Reader’s Year']
    ]) {
      await library.fill('#library-search', typed)
      await expect(own, typed).toHaveCount(1)
      await expect(own, typed).toContainText(found)
    }
    await library.fill('#library-search', '紅樓')
    await expect(own).toHaveCount(0)

    // the catalogue is asked for the title as it writes it, and shows its book once
    for (const typed of ['红楼梦', '紅樓夢']) {
      await library.fill('#library-search', typed)
      await expect.poll(() => app.evaluate(() => (globalThis as unknown as { __asked: string[] }).__asked), { message: typed }).toContain(typed)
      await expect(library.locator('.search-view .store-tile'), typed).toHaveCount(1)
      await expect(library.locator('.search-view .store-tile'), typed).toContainText('紅樓夢')
    }
    // no other catalogue query is asked twice over
    await library.fill('#library-search', 'dreams')
    const asked = (): Promise<string[]> => app.evaluate(() => (globalThis as unknown as { __asked: string[] }).__asked)
    await expect.poll(async () => (await asked()).filter((t) => t === 'dreams').length).toBe(1)
  } finally {
    await app.close()
  }
})
