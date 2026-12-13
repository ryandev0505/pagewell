import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LibraryStore } from '../src/main/library-store'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-samples-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('a sample from Free books (1.8)', () => {
  it('becomes a book like any other, with its place and notes', () => {
    const book = {
      id: 'b1',
      title: '西遊記',
      author: '吳承恩',
      format: 'epub',
      fileName: 'b1.epub',
      fileSize: 10,
      hash: 'x',
      addedAt: 1,
      lastOpenedAt: 2,
      progress: 0.1,
      finished: false,
      wantToRead: false,
      hasCover: false,
      coverVersion: 0,
      metadataReady: true,
      sample: true,
      source: 'gutenberg:23962',
      order: 0
    }
    writeFileSync(join(dir, 'library.json'), JSON.stringify({ version: 1, books: [book], collections: [], settings: {}, stats: { days: {} } }))
    mkdirSync(join(dir, 'data'))
    const data = { location: 'epubcfi(/6/8!/4/2/1:0)', progress: 0.1, annotations: [{ id: 'a', color: 'yellow', cfi: 'x', text: '石猴', createdAt: 1, updatedAt: 1 }], bookmarks: [] }
    writeFileSync(join(dir, 'data', 'b1.json'), JSON.stringify(data))

    const store = new LibraryStore(dir)
    const loaded = store.getBook('b1')!
    expect('sample' in loaded).toBe(false)
    expect(loaded).toMatchObject({ title: '西遊記', progress: 0.1, source: 'gutenberg:23962', lastOpenedAt: 2 })
    expect(store.getBookData('b1')).toMatchObject({ location: data.location, annotations: [{ text: '石猴' }] })
    // and it is saved so, for another PC reading the same library too
    store.flushAll()
    expect(JSON.parse(readFileSync(join(dir, 'library.json'), 'utf8')).books[0]).not.toHaveProperty('sample')
  })

  it("can't be marked as one again", async () => {
    const store = new LibraryStore(dir)
    const file = join(dir, 'book.epub')
    writeFileSync(file, 'epub-bytes')
    const { added } = await store.importFiles([file])
    store.updateBook(added[0].id, { sample: true } as never)
    expect(store.getBook(added[0].id)).not.toHaveProperty('sample')
  })
})
