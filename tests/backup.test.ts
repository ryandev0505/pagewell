import { execFileSync } from 'child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  backupFileName,
  finishInterruptedRestore,
  freeFileName,
  readBackup,
  removeStaleStaging,
  RestoreBusyError,
  restoredPath,
  restoreLibrary,
  RestoreStuckError,
  writeBackup
} from '../src/main/backup'
import { LibraryStore } from '../src/main/library-store'
import { writeZip, ZipReader } from '../src/main/zip'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-zip-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('zip', () => {
  for (const zip64 of [false, true]) {
    it(`writes and reads back JSON, streamed files and Chinese names${zip64 ? ' (ZIP64 records)' : ''}`, async () => {
      const book = join(dir, '紅樓夢.txt')
      const bytes = Buffer.from(Array.from({ length: 3_000_000 }, (_, i) => (i * 7919) % 251))
      writeFileSync(book, bytes)
      writeFileSync(join(dir, 'empty.jpg'), '')
      const json = Buffer.from(JSON.stringify({ books: Array.from({ length: 200 }, (_, i) => ({ id: `b${i}`, title: '書名' })) }))
      const zip = join(dir, 'out.zip')
      await writeZip(
        zip,
        [
          { name: 'library.json', data: json },
          { name: 'books/紅樓夢.txt', file: book },
          { name: 'covers/empty.jpg', file: join(dir, 'empty.jpg') }
        ],
        { zip64 }
      )
      const reader = await ZipReader.open(zip)
      try {
        expect(reader.entries.map((e) => e.name)).toEqual(['library.json', 'books/紅樓夢.txt', 'covers/empty.jpg'])
        expect(reader.find('library.json')!.method).toBe(8) // JSON is deflated
        expect((await reader.read(reader.find('library.json')!)).equals(json)).toBe(true)
        await reader.extract(reader.find('books/紅樓夢.txt')!, join(dir, 'back.txt'))
        expect(readFileSync(join(dir, 'back.txt')).equals(bytes)).toBe(true)
        await reader.extract(reader.find('covers/empty.jpg')!, join(dir, 'back.jpg'))
        expect(readFileSync(join(dir, 'back.jpg')).length).toBe(0)
      } finally {
        await reader.close()
      }
      // Windows' own zip support opens it too, Chinese names included. (.NET reads the names
      // as Unicode; tar.exe prints them in the console's code page, which fails on an
      // English system.)
      if (process.platform === 'win32') {
        const script =
          '[Console]::OutputEncoding = [Text.Encoding]::UTF8; Add-Type -AssemblyName System.IO.Compression.FileSystem; ' +
          '$z = [IO.Compression.ZipFile]::OpenRead($env:PAGEWELL_ZIP); $z.Entries | ForEach-Object { $_.FullName }; $z.Dispose()'
        const listed = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
          encoding: 'utf8',
          env: { ...process.env, PAGEWELL_ZIP: zip }
        })
        expect(listed.split(/\r?\n/).filter(Boolean)).toEqual(['library.json', 'books/紅樓夢.txt', 'covers/empty.jpg'])
      }
      // (starting PowerShell takes seconds on a busy CI runner)
    }, 30_000)
  }

  it('finds damage instead of restoring it', async () => {
    const zip = join(dir, 'bad.zip')
    await writeZip(zip, [{ name: 'library.json', data: Buffer.from('{"books":[]}') }])
    const bytes = readFileSync(zip)
    bytes[30 + 'library.json'.length + 2] ^= 0xff // inside the entry's bytes
    writeFileSync(zip, bytes)
    const reader = await ZipReader.open(zip)
    await expect(reader.read(reader.entries[0])).rejects.toThrow()
    await reader.close()
    writeFileSync(join(dir, 'not.zip'), 'not a zip at all')
    await expect(ZipReader.open(join(dir, 'not.zip'))).rejects.toThrow('Not a zip')
  })
})

describe('backups', () => {
  it('are named by the time they were made, never over another', () => {
    expect(backupFileName(new Date(2026, 11, 13, 9, 5))).toBe('Pagewell-backup-2026-12-13-0905.zip')
    writeFileSync(join(dir, 'a.zip'), '')
    writeFileSync(join(dir, 'a-2.zip'), '')
    expect(freeFileName(dir, 'a.zip')).toBe('a-3.zip')
    expect(freeFileName(dir, 'b.zip')).toBe('b.zip')
  })

  it("restore only the library's own files, under their own names", () => {
    expect(restoredPath('library.json')).toBe('library.json')
    expect(restoredPath('data/0b6a-1.json')).toBe(join('data', '0b6a-1.json'))
    expect(restoredPath('covers/0b6a-1.jpg')).toBe(join('covers', '0b6a-1.jpg'))
    expect(restoredPath('books/0b6a-1.epub')).toBe(join('books', '0b6a-1.epub'))
    for (const bad of [
      '../library.json',
      'data/../../x.json',
      'books/../../evil.epub',
      'books/a\\b.epub',
      'books/x.exe',
      'books/..',
      'covers/a.png',
      'data/a.json.bak',
      'C:/Windows/x.json',
      'pagewell-backup.json',
      'library.json.corrupt-1'
    ]) {
      expect(restoredPath(bad), bad).toBeNull()
    }
  })

  it('round trip: a library backed up, changed, and restored, with the one before kept aside', async () => {
    const root = join(dir, 'library')
    const src = join(dir, 'src')
    mkdirSync(src)
    writeFileSync(join(src, 'a.epub'), 'book a')
    writeFileSync(join(src, 'b.epub'), 'book b')
    const store = new LibraryStore(root, 'en')
    const { added } = await store.importFiles([join(src, 'a.epub'), join(src, 'b.epub')])
    store.saveBookData(added[0].id, { annotations: [{ id: 'h', color: 'blue', text: 'q', createdAt: 1, updatedAt: 1 }] })
    await store.saveCover(added[0].id, new Uint8Array([1, 2, 3]))
    store.flushAll()

    const notesOnly = join(dir, 'notes-only.zip')
    await writeBackup(notesOnly, { app: 'Pagewell', version: '1.9.0', createdAt: 5, books: 2, includesBooks: false }, store.backupSources(false))
    const full = join(dir, 'full.zip')
    await writeBackup(full, { app: 'Pagewell', version: '1.9.0', createdAt: 6, books: 2, includesBooks: true }, store.backupSources(true))
    expect(await readBackup(full)).toMatchObject({ manifest: { createdAt: 6, books: 2, includesBooks: true } })
    expect(await readBackup(notesOnly)).toMatchObject({ manifest: { books: 2, includesBooks: false } })
    writeFileSync(join(dir, 'other.zip'), readFileSync(full).subarray(0, 100))
    expect(await readBackup(join(dir, 'other.zip'))).toEqual({ error: 'notBackup' })

    // the reader removes a book and its notes, then restores the backup without book files
    await store.removeBooks([added[0].id])
    store.flushAll()
    const aside = await restoreLibrary(notesOnly, root, { journal: join(dir, 'journal.json') })
    expect(existsSync(join(aside, 'library.json'))).toBe(true)
    const restored = new LibraryStore(root, 'en')
    expect(restored.getState().books.map((b) => b.id).sort()).toEqual(added.map((b) => b.id).sort())
    expect(restored.getBookData(added[0].id).annotations.map((a) => a.text)).toEqual(['q'])
    // (marked as restored: another PC sharing the library takes it as it is, C2)
    expect(restored.getBookData(added[0].id).restoredAt).toBeGreaterThan(0)
    expect(readFileSync(restored.coverPath(added[0].id))).toEqual(Buffer.from([1, 2, 3]))
    // the book still on this PC is taken from the library set aside; the removed one is not there
    expect((await restored.readBookFile(added[1].id)).toString()).toBe('book b')
    await expect(restored.readBookFile(added[0].id)).rejects.toThrow('BOOK_FILE_MISSING')

    // the full backup brings the book files too
    await restoreLibrary(full, root, { journal: join(dir, 'journal.json') })
    const again = new LibraryStore(root, 'en')
    expect((await again.readBookFile(added[0].id)).toString()).toBe('book a')
    expect(readdirSync(dir).filter((f) => f.startsWith('library.before-restore-'))).toHaveLength(2)
  })

  it('marks a restore after any restore the library has seen, whatever this clock says', async () => {
    const root = join(dir, 'library')
    const src = join(dir, 'src')
    mkdirSync(src)
    writeFileSync(join(src, 'a.epub'), 'book a')
    const store = new LibraryStore(root, 'en')
    const { added } = await store.importFiles([join(src, 'a.epub')])
    const id = added[0].id
    // restored before on another PC whose clock is a day ahead of this one's
    const ahead = Date.now() + 24 * 60 * 60 * 1000
    store.saveBookData(id, { annotations: [{ id: 'h', color: 'blue', text: 'q', createdAt: 1, updatedAt: 1 }], restoredAt: ahead })
    store.flushAll()
    const zip = join(dir, 'backup.zip')
    await writeBackup(zip, { app: 'Pagewell', version: '1.11.0', createdAt: 5, books: 1, includesBooks: false }, store.backupSources(false))
    await store.close()
    await restoreLibrary(zip, root, { journal: join(dir, 'journal.json') })
    // this restore is the later one, on every PC
    expect(new LibraryStore(root, 'en').getBookData(id).restoredAt).toBeGreaterThan(ahead)
  })

  it('can be restored right after a comic was read, whose file is kept open for its next page', async () => {
    const root = join(dir, 'library')
    const store = new LibraryStore(root, 'en')
    const { added } = await store.importFiles([join(__dirname, '..', 'e2e', 'fixtures', 'manga.cbz')])
    const backup = join(dir, 'full.zip')
    await writeBackup(backup, { app: 'Pagewell', version: '1.10.0', createdAt: 6, books: 1, includesBooks: true }, store.backupSources(true))
    await store.comicContents(added[0].id)
    // one page read, and another being read as the library closes
    expect((await store.comicPage(added[0].id, 0)).type).toBe('image/png')
    const late = store.comicPage(added[0].id, 1)
    await store.close()
    expect((await late).type).toBe('image/png')
    await expect(store.comicPage(added[0].id, 2)).rejects.toThrow('The library is closed')
    await restoreLibrary(backup, root, { journal: join(dir, 'journal.json') })
    const restored = new LibraryStore(root, 'en')
    expect((await restored.comicPage(added[0].id, 2)).type).toBe('image/png')
    await restored.close()
  })

  it('can be restored while the tags of an audiobook are read, which end with the library', async () => {
    const root = join(dir, 'library')
    const store = new LibraryStore(root, 'en')
    const { added } = await store.importFiles([join(__dirname, '..', 'e2e', 'fixtures', 'tagged-audiobook.mp3')])
    const backup = join(dir, 'full.zip')
    await writeBackup(backup, { app: 'Pagewell', version: '1.10.0', createdAt: 6, books: 1, includesBooks: true }, store.backupSources(true))
    let read = false
    const late = store.readBookHead(added[0].id, 1000).then((head) => {
      read = true
      return head
    })
    await store.close()
    expect(read).toBe(true) // waited for
    expect(Buffer.from(await late).toString('latin1', 0, 3)).toBe('ID3')
    await expect(store.readBookHead(added[0].id, 1000)).rejects.toThrow('The library is closed')
    await restoreLibrary(backup, root, { journal: join(dir, 'journal.json') })
    const restored = new LibraryStore(root, 'en')
    expect(await restored.readBookHead(added[0].id, 1000)).toHaveLength(1000)
    await restored.close()
  })

  it("leave out a book's notes that can't be read, rather than the copy this session shows", async () => {
    const root = join(dir, 'library')
    writeFileSync(join(dir, 'a.epub'), 'a')
    const first = new LibraryStore(root, 'en')
    const { added } = await first.importFiles([join(dir, 'a.epub')])
    const id = added[0].id
    first.saveBookData(id, { annotations: [{ id: 'h', color: 'yellow', text: 'q', createdAt: 1, updatedAt: 1 }] })
    first.flushAll()
    const data = join(root, 'data', `${id}.json`)
    rmSync(data)
    mkdirSync(data) // can't be read, as a locked or offline file can't
    const store = new LibraryStore(root, 'en')
    expect(store.getBookData(id).annotations).toEqual([]) // no copy to show
    const leftOut: string[] = []
    expect(store.backupSources(false, leftOut).map((s) => s.name)).toEqual(['library.json'])
    expect(leftOut).toEqual([id])

    // readable again: the file itself goes in, not what the session shows
    rmSync(data, { recursive: true })
    writeFileSync(data, JSON.stringify({ annotations: [{ id: 'h', color: 'yellow', text: 'q', createdAt: 1, updatedAt: 1 }], bookmarks: [] }))
    const again: string[] = []
    const entry = store.backupSources(false, again).find((s) => s.name === `data/${id}.json`)
    expect(JSON.parse(entry!.data!.toString()).annotations).toHaveLength(1)
    expect(again).toEqual([])
  })

  it('edits made while a restore runs never reach the restored library', async () => {
    const root = join(dir, 'library')
    const src = join(dir, 'src')
    mkdirSync(src)
    writeFileSync(join(src, 'Big.txt'), Buffer.alloc(30 * 1024 * 1024, 0x61))
    writeFileSync(join(src, 'Later.epub'), 'later')
    const store = new LibraryStore(root, 'en')
    const { added } = await store.importFiles([join(src, 'Big.txt')])
    store.flushAll()
    const zip = join(dir, 'b.zip')
    await writeBackup(zip, { app: 'Pagewell', version: 'x', createdAt: 1, books: 1, includesBooks: true }, store.backupSources(true))
    // after the backup the reader adds a book, then restores it (as the app does: the library closes first)
    await store.importFiles([join(src, 'Later.epub')])
    await store.close()
    const restoring = restoreLibrary(zip, root, { journal: join(dir, 'journal.json') })
    // the window is still live: an edit, an import and a quit's last save land on the closed library
    store.updateBook(added[0].id, { title: 'edited while restoring' })
    const late = await store.importFiles([join(src, 'Later.epub')])
    store.flushAll()
    await restoring
    await new Promise((r) => setTimeout(r, 400))
    expect(late.added).toEqual([])
    expect(new LibraryStore(root, 'en').getState().books.map((b) => b.title)).toEqual(['Big'])
  })
})

describe('a restore cut short', () => {
  let root: string
  let zip: string
  let journal: string

  /** A library of one book (Kept), backed up; then a second book (Later) is added. */
  beforeEach(async () => {
    root = join(dir, 'library')
    zip = join(dir, 'backup.zip')
    journal = join(dir, 'restore-journal.json')
    writeFileSync(join(dir, 'Kept.epub'), 'kept')
    writeFileSync(join(dir, 'Later.epub'), 'later')
    const store = new LibraryStore(root, 'en')
    await store.importFiles([join(dir, 'Kept.epub')])
    store.flushAll()
    await writeBackup(zip, { app: 'Pagewell', version: 'x', createdAt: 1, books: 1, includesBooks: true }, store.backupSources(true))
    await store.importFiles([join(dir, 'Later.epub')])
    await store.close()
  })

  const titles = (): string[] => new LibraryStore(root, 'en').getState().books.map((b) => b.title).sort()
  const folders = (): string[] => readdirSync(dir).filter((f) => f.startsWith('library')).map((f) => f.replace(/\d+$/, '#')).sort()
  const stopAt = (step: 'staged' | 'aside' | 'swapped'): Promise<string> => restoreLibrary(zip, root, { journal, crashAt: step })

  it('before the library moved: undone at the next start, the unpacked copy removed', async () => {
    await expect(stopAt('staged')).rejects.toThrow()
    expect(finishInterruptedRestore(journal)).toMatchObject({ outcome: 'undone' })
    expect(titles()).toEqual(['Kept', 'Later'])
    expect(folders()).toEqual(['library'])
    expect(existsSync(journal)).toBe(false)
  })

  it('after the library moved aside: finished at the next start, from the copy unpacked and checked whole', async () => {
    await expect(stopAt('aside')).rejects.toThrow()
    expect(existsSync(root)).toBe(false)
    expect(finishInterruptedRestore(journal)).toMatchObject({ outcome: 'finished', root })
    expect(titles()).toEqual(['Kept'])
    expect(folders()).toEqual(['library', 'library.before-restore-#'])
    expect(finishInterruptedRestore(journal)).toBeNull()
  })

  it('after the swap, before the journal was removed: nothing left to do', async () => {
    await expect(stopAt('swapped')).rejects.toThrow()
    expect(finishInterruptedRestore(journal)).toMatchObject({ outcome: 'finished' })
    expect(titles()).toEqual(['Kept'])
  })

  it('while unpacking (no journal yet): the library is untouched, and the next start removes the copy', async () => {
    const staging = `${root}.restoring-1797000000000`
    mkdirSync(join(staging, 'books'), { recursive: true })
    writeFileSync(join(staging, 'books', 'half.epub'), 'ha')
    expect(finishInterruptedRestore(journal)).toBeNull()
    removeStaleStaging(root)
    expect(folders()).toEqual(['library'])
    expect(titles()).toEqual(['Kept', 'Later'])
  })

  it('a library that cannot be moved aside: nothing changes', async () => {
    const busy = (from: string): void => {
      if (from === root) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' })
    }
    await expect(restoreLibrary(zip, root, { journal, rename: (a, b) => (busy(a), renameSync(a, b)) })).rejects.toBeInstanceOf(RestoreBusyError)
    expect(titles()).toEqual(['Kept', 'Later'])
    expect(folders()).toEqual(['library'])
    expect(existsSync(journal)).toBe(false)
  })

  it('a restored copy that cannot be moved in: the library goes back, whole', async () => {
    const rename = (from: string, to: string): void => {
      if (from.includes('.restoring-')) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' })
      renameSync(from, to)
    }
    await expect(restoreLibrary(zip, root, { journal, rename })).rejects.toBeInstanceOf(RestoreBusyError)
    expect(titles()).toEqual(['Kept', 'Later'])
    expect(folders()).toEqual(['library'])
    expect(existsSync(journal)).toBe(false)
  })

  it('neither can be moved: the journal stays, and the next start finishes the restore', async () => {
    const stuck = (from: string, to: string): void => {
      if (to === root) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' })
      renameSync(from, to)
    }
    const failure = await restoreLibrary(zip, root, { journal, rename: stuck }).catch((err: unknown) => err)
    expect(failure).toBeInstanceOf(RestoreStuckError)
    expect((failure as RestoreStuckError).aside).toMatch(/library\.before-restore-\d+$/)
    expect(existsSync(journal)).toBe(true)
    // the library from before is whole where the error says
    expect(readdirSync(join((failure as RestoreStuckError).aside, 'books'))).toHaveLength(2)
    // nothing writes in the meantime, not even the folder
    const frozen = new LibraryStore(root, 'en', { frozen: true })
    frozen.updateBook('x', { title: 'y' })
    frozen.flushAll()
    expect(existsSync(root)).toBe(false)
    expect(finishInterruptedRestore(journal, stuck)).toMatchObject({ outcome: 'stuck' })
    expect(finishInterruptedRestore(journal)).toMatchObject({ outcome: 'finished' })
    expect(titles()).toEqual(['Kept'])
  })
})
