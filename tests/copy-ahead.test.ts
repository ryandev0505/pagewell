import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { copyAhead } from '../src/main/copy-ahead'
import { LibraryStore } from '../src/main/library-store'

let from: string
let to: string
let src: string

beforeEach(() => {
  from = mkdtempSync(join(tmpdir(), 'pagewell-from-'))
  to = mkdtempSync(join(tmpdir(), 'pagewell-to-'))
  src = mkdtempSync(join(tmpdir(), 'pagewell-src-'))
})
afterEach(() => {
  for (const d of [from, to, src]) rmSync(d, { recursive: true, force: true })
})

function file(name: string, content: string | Buffer): string {
  const path = join(src, name)
  writeFileSync(path, content)
  return path
}
const parts = (dir = join(to, 'books')): string[] => readdirSync(dir).filter((name) => name.endsWith('.part'))

/** A library with books, the first of them large, and an empty one it is to be merged into. */
async function libraries(books = 3): Promise<{ here: LibraryStore; there: LibraryStore; names: string[] }> {
  const here = new LibraryStore(from)
  const paths = Array.from({ length: books }, (_, i) => file(`Book ${i}.epub`, Buffer.alloc(i ? 1000 + i : 3_000_000, `book ${i} `)))
  const { added } = await here.importFiles(paths)
  here.flushAll()
  return { here, there: new LibraryStore(to), names: added.map((b) => b.fileName) }
}

describe('book files copied before two libraries are merged', () => {
  it('are taken by the merge as they are, and none is copied then', async () => {
    const { here, there, names } = await libraries()
    const told: number[] = []
    const ahead = await copyAhead(there.booksToTake(from), { onProgress: (done, total) => told.push(done / total) })
    // (named as unfinished copies until the merge has their books: no start would take them for books)
    expect(parts().sort()).toEqual(names.map((n) => `${n}.part`).sort())
    expect(told.at(-1)).toBe(1)
    expect(told).toEqual([...told].sort((a, b) => a - b))
    // a copy is known from one made by the merge by a mark put on it
    for (const part of parts()) utimesSync(join(to, 'books', part), 1000, 1000)
    const merged = new LibraryStore(to)
    expect(merged.mergeFrom(from, { takeSettings: true, ahead })).toBe(3)
    for (const name of names) {
      expect(readFileSync(join(to, 'books', name)).equals(readFileSync(join(from, 'books', name)))).toBe(true)
      expect(statSync(join(to, 'books', name)).mtimeMs).toBe(1000_000)
    }
    expect(parts()).toEqual([])
    expect(here.getState().books).toHaveLength(3)
  })

  it('a book added, removed or changed meanwhile: the merge has what is there then', async () => {
    const { here, there, names } = await libraries()
    const ahead = await copyAhead(there.booksToTake(from))
    await here.importFiles([file('Late.epub', 'added late')])
    const [removed, changed] = here.getState().books.filter((b) => b.title !== 'Late' && b.fileSize < 3_000_000)
    await here.removeBooks([removed.id])
    writeFileSync(join(from, 'books', changed.fileName), 'another file under its name')
    here.flushAll()
    const merged = new LibraryStore(to)
    expect(merged.mergeFrom(from, { takeSettings: true, ahead })).toBe(3)
    ahead.discard()
    const files = readdirSync(join(to, 'books'))
    expect(files).toHaveLength(3)
    expect(files).not.toContain(removed.fileName)
    expect(names).toContain(removed.fileName)
    expect(readFileSync(join(to, 'books', changed.fileName), 'utf8')).toBe('another file under its name')
  })

  it('a copy someone took away, or cut short, is made again by the merge', async () => {
    const { there, names } = await libraries()
    const ahead = await copyAhead(there.booksToTake(from))
    // (another PC that starts with this folder deletes unfinished copies)
    rmSync(join(to, 'books', `${names[0]}.part`))
    writeFileSync(join(to, 'books', `${names[1]}.part`), 'cut')
    expect(new LibraryStore(to).mergeFrom(from, { takeSettings: true, ahead })).toBe(3)
    for (const name of names) expect(readFileSync(join(to, 'books', name)).equals(readFileSync(join(from, 'books', name)))).toBe(true)
    expect(parts()).toEqual([])
  })

  it('a book both have already is not copied', async () => {
    const { here, there } = await libraries()
    await there.importFiles([file('Same.epub', readFileSync(join(from, 'books', here.getState().books[0].fileName)))])
    there.flushAll()
    expect(there.booksToTake(from)).toHaveLength(2)
  })

  it('cancelled, or failing, leaves nothing behind', async () => {
    const { there, names } = await libraries()
    const stop = new AbortController()
    const copying = copyAhead(there.booksToTake(from), { signal: stop.signal, onProgress: () => stop.abort() })
    await expect(copying).rejects.toMatchObject({ name: 'AbortError' })
    expect(readdirSync(join(to, 'books'))).toEqual([])
    // the last file can't be read
    const files = there.booksToTake(from)
    rmSync(join(from, 'books', names[2]))
    mkdirSync(join(from, 'books', names[2]))
    await expect(copyAhead(files)).rejects.toThrow()
    expect(readdirSync(join(to, 'books'))).toEqual([])
  })

  it('quitting meanwhile: what was copied goes at once', async () => {
    const { there } = await libraries()
    const ahead = await copyAhead(there.booksToTake(from))
    expect(parts()).toHaveLength(3)
    ahead.discard()
    expect(existsSync(join(to, 'books'))).toBe(true)
    expect(parts()).toEqual([])
  })
})
