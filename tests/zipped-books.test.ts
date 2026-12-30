import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { basename, join } from 'path'
import JSZip from 'jszip'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeAllComics } from '../src/main/comic'
import { LibraryStore } from '../src/main/library-store'
import { fileNameFor, LIMITS, namesOf, Unzipped } from '../src/main/zipped-books'

// Novels are handed out in zips, by the one or the dozen. The zips are made here.

const FIXTURES = join(__dirname, '..', 'e2e', 'fixtures')
const PICTURE = readFileSync(join(__dirname, '..', 'resources', 'icon.png'))
const NOVEL = '第一章 夜行\n\n　　他推開門，外面下著雨。\n\n'.repeat(200)
const EPUB = readFileSync(join(FIXTURES, 'poems.epub'))

let dir: string
let store: LibraryStore
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-zipped-'))
  store = new LibraryStore(join(dir, 'library'))
})
afterEach(async () => {
  await closeAllComics()
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
})

async function zipOf(name: string, files: Record<string, Buffer | string>, change: (zip: Buffer) => Buffer = (zip) => zip): Promise<string> {
  const zip = new JSZip()
  for (const [path, data] of Object.entries(files)) zip.file(path, data, { createFolders: false })
  writeFileSync(join(dir, name), change(await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })))
  return join(dir, name)
}
/** Gives an entry, wherever its name stands in the zip, another name of as many bytes. */
const renamed = (from: string, hex: string) => (zip: Buffer): Buffer => {
  const to = Buffer.from(hex, 'hex')
  expect(to).toHaveLength(from.length)
  for (let at = zip.indexOf(from); at >= 0; at = zip.indexOf(from, at + 1)) to.copy(zip, at)
  return zip
}
/** The folders zips are taken apart in, now. */
const folders = (): string[] => readdirSync(tmpdir()).filter((n) => n.startsWith('pagewell-unzip-'))

describe('a zip of books', () => {
  it('is added as the books in it, in folders or not; what else is there is left', async () => {
    const before = folders()
    const zip = await zipOf('合集.zip', { '第一部.txt': NOVEL, '下/第二部.txt': `${NOVEL}完`, 'poems.epub': EPUB, 'readme.txt': NOVEL, '說明.txt': NOVEL, '小記.txt': 'short', 'cover.png': PICTURE, '__MACOSX/._第一部.txt': NOVEL, 'notes.docx': 'x' })
    const { added, rejected } = await store.importFiles([zip])
    expect(rejected).toEqual([])
    expect(added.map((b) => [b.title, b.format])).toEqual([['第一部', 'txt'], ['第二部', 'txt'], ['poems', 'epub']])
    expect((await store.readBookFile(added[0].id)).toString()).toBe(NOVEL)
    // (where it came from is remembered, not where it was taken out)
    expect(added[0].originalPath).toBe(join(zip, '第一部.txt'))
    expect(folders()).toEqual(before)
    // once more: they are there
    const again = await store.importFiles([zip])
    expect([again.added.length, again.duplicates.length]).toEqual([0, 3])
  })

  it('has its names in Big5 or GBK, as Windows wrote them', async () => {
    const names = [
      ['神鵰俠侶', 'afabf3e7ab4cab51'],
      ['射鵰英雄傳 第一部', 'ae67f3e7ad5eb6afb6c720b2c4a440b3a1'],
      ['《海邊的卡夫卡》', 'a16daefcc3e4aabaa564a4d2a564a16e'],
      ['論語', 'bdd7bb79'],
      ['诡秘之主', 'b9eec3d8d6aed6f7'],
      ['《斗破苍穹》全本', 'a1b6b6b7c6c6b2d4f1b7a1b7c8abb1be'],
      ['三体', 'c8fdcce5'],
      ['活着', 'bbeed7c5']
    ]
    for (const [title, hex] of names) {
      const stand = 'x'.repeat(hex.length / 2)
      const zip = await zipOf('old.zip', { [`${stand}.txt`]: `${NOVEL}${title}` }, renamed(stand, hex))
      const { added } = await store.importFiles([zip])
      expect(added.map((b) => b.title)).toEqual([title])
    }
    expect(namesOf([{ name: 'plain.txt', utf8Name: true }, { name: 'caf\u00e9.txt', utf8Name: false }])).toEqual(['plain.txt', 'caf\u00e9.txt'])
  })

  it('is told from a comic, a program, a backup and one FB2 book', async () => {
    const comic = await zipOf('comic.zip', { '1.png': PICTURE, '2.png': PICTURE, '掃圖說明.txt': NOVEL })
    const fb2 = await zipOf('tale.zip', { 'tale.fb2': '<FictionBook/>', 'readme.txt': 'hello' })
    const program = await zipOf('tool.zip', { 'tool.exe': 'MZ', 'manual.txt': NOVEL })
    const { added, reasons } = await store.importFiles([comic, fb2, program])
    expect(added.map((b) => [b.title, b.format])).toEqual([['comic', 'comic'], ['tale', 'fb2']])
    expect(reasons).toEqual({ [program]: 'zipNoBooks' })
  })

  it('is passed over in a folder, as a folder of downloads has many', async () => {
    mkdirSync(join(dir, 'downloads'))
    await zipOf(join('downloads', 'novels.zip'), { 'a.txt': NOVEL })
    expect((await store.importFiles([join(dir, 'downloads')])).added).toEqual([])
  })

  it('that is locked, damaged or too large says so, adds nothing and leaves nothing', async () => {
    const before = folders()
    const lock = (zip: Buffer): Buffer => {
      const at = zip.indexOf(Buffer.from('PK\x01\x02', 'latin1'))
      zip.writeUInt16LE(zip.readUInt16LE(at + 8) | 1, at + 8)
      return zip
    }
    const locked = await zipOf('locked.zip', { 'a.txt': NOVEL }, lock)
    const lockedComic = await zipOf('locked-comic.zip', { '1.png': PICTURE }, lock)
    const damaged = await zipOf('damaged.zip', { 'a.txt': NOVEL }, (zip) => {
      const at = zip.indexOf(Buffer.from('PK\x01\x02', 'latin1'))
      zip.writeUInt32LE(1, at + 16)
      return zip
    })
    const claims = await zipOf('claims.zip', { 'a.txt': NOVEL }, (zip) => {
      const at = zip.indexOf(Buffer.from('PK\x01\x02', 'latin1'))
      zip.writeUInt32LE(LIMITS.book + 1, at + 24)
      return zip
    })
    const { added, reasons } = await store.importFiles([locked, lockedComic, damaged, claims])
    expect(added).toEqual([])
    expect(reasons).toEqual({ [locked]: 'zipLocked', [lockedComic]: 'zipLocked', [damaged]: 'unreadable', [claims]: 'zipTooLarge' })
    expect(folders()).toEqual(before)
  })

  it('writes no file outside its folder, whatever the names in it', async () => {
    const zip = await zipOf('evil.zip', { '../../up.txt': NOVEL, 'C:\\temp\\abs.txt': NOVEL, 'in/../../out.txt': NOVEL, '/root.txt': `${NOVEL}1`, 'CON.txt': `${NOVEL}2`, 'who? me:a*b.txt': `${NOVEL}3`, [`${'長'.repeat(300)}.txt`]: `${NOVEL}4` })
    const unzipped = new Unzipped()
    const books = await unzipped.books(zip)
    if (!books || 'refused' in books) throw new Error('no books')
    expect(books.map((b) => basename(b.path))).toEqual(['root.txt', '_CON.txt', 'who me a b.txt', `${'長'.repeat(100)}.txt`])
    const [folder] = folders().map((n) => join(tmpdir(), n)).filter((f) => books[0].path.startsWith(f))
    for (const { path } of books) expect(path.startsWith(join(folder, ''))).toBe(true)
    await unzipped.remove()
    expect(readdirSync(tmpdir())).not.toContain(basename(folder))
  })

  it('gives each book a name Windows takes', () => {
    for (const [name, kept] of [['夜行.epub', '夜行.epub'], ['dots... .TXT', 'dots.txt'], ['nul.txt', '_nul.txt'], ['.txt', '_.txt'], ['tale.fb2.zip', 'tale.fb2.zip'], ['a/b\\c|d.pdf', 'a b c d.pdf'], ['com1.old.txt', '_com1.old.txt']]) expect(fileNameFor(name)).toBe(kept)
  })
})
