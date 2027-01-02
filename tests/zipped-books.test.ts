import { spawnSync } from 'child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { basename, join } from 'path'
import JSZip from 'jszip'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeAllComics } from '../src/main/comic'
import { LibraryStore } from '../src/main/library-store'
import { codePageOf, fileNameFor, LIMITS, namesOf, sweepUnzipped, ZippedBooks } from '../src/main/zipped-books'
import { workSince } from './work'

// Novels are handed out in zips, by the one or the dozen. The zips are made here.

const FIXTURES = join(__dirname, '..', 'e2e', 'fixtures')
const PICTURE = readFileSync(join(__dirname, '..', 'resources', 'icon.png'))
const NOVEL = '第一章 夜行\n\n　　他推開門，外面下著雨。\n\n'.repeat(200)
const LONG = '他推開門，外面下著雨。'.repeat(3000)
const EPUB = readFileSync(join(FIXTURES, 'poems.epub'))
const pictures = (count: number): Record<string, Buffer> => Object.fromEntries(Array.from({ length: count }, (_, i) => [`圖/${i + 1}.png`, PICTURE]))

let dir: string
let store: LibraryStore
const { TEMP, TMP, TMPDIR } = process.env
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-zipped-'))
  // (a folder for temporary files that nothing else writes to, to see what is left in it)
  mkdirSync(join(dir, 'temp'))
  Object.assign(process.env, { TEMP: join(dir, 'temp'), TMP: join(dir, 'temp'), TMPDIR: join(dir, 'temp') })
  store = new LibraryStore(join(dir, 'library'))
})
afterEach(async () => {
  for (const [name, was] of Object.entries({ TEMP, TMP, TMPDIR })) {
    if (was === undefined) delete process.env[name]
    else process.env[name] = was
  }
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
/** Changes the first entry of the zip's directory: `at` is where in it, of two bytes or four. */
const marked = (at: number, value: number, bytes: 2 | 4, name = '') => (zip: Buffer): Buffer => {
  const last = name ? zip.lastIndexOf(name) - 46 : zip.indexOf(Buffer.from('PK\x01\x02', 'latin1'))
  zip.writeUIntLE(value, last + at, bytes)
  return zip
}
/** What is added of a zip, or why nothing is. */
async function titlesOf(name: string, files: Record<string, Buffer | string>, change?: (zip: Buffer) => Buffer): Promise<string[]> {
  const { added, reasons } = await new LibraryStore(mkdtempSync(join(dir, 'library-'))).importFiles([await zipOf(name, files, change)])
  return [...added.map((b) => `${b.title}.${b.format}`), ...Object.entries(reasons ?? {}).map(([path, reason]) => `${basename(path)}: ${reason}`)]
}
/** The folders zips are taken apart in, now. */
const folders = (): string[] => readdirSync(tmpdir())

describe('a zip of books', () => {
  it('is added as the books in it, in folders or not; what else is there is left', async () => {
    const zip = await zipOf('合集.zip', { '第一部.txt': NOVEL, '下/第二部.txt': `${NOVEL}完`, 'poems.epub': EPUB, 'readme.txt': NOVEL, '說明.txt': NOVEL, '小記.txt': 'short', 'cover.png': PICTURE, '__MACOSX/._第一部.txt': NOVEL, 'notes.docx': 'x' })
    const { added, rejected } = await store.importFiles([zip])
    expect(rejected).toEqual([])
    expect(added.map((b) => [b.title, b.format])).toEqual([['poems', 'epub'], ['第一部', 'txt'], ['第二部', 'txt']])
    expect((await store.readBookFile(added[1].id)).toString()).toBe(NOVEL)
    // (where it came from is remembered, not where it was taken out)
    expect(added[1].originalPath).toBe(join(zip, '第一部.txt'))
    expect(folders()).toEqual([])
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

  it('has names that read as either in the code page its text is in, or the reader’s language', async () => {
    // 红楼梦 in GBK, which as Big5 is three characters as well
    const [stand, hex] = ['xxxxxx', 'baecc2a5c3ce']
    const gbk = Buffer.from('b5dad2bbd5c220d5e7cabfd2fec3cebbc3caabcdb7a3a8cac7ced2c3c7b5c4a3a9', 'hex')
    const words = Buffer.concat(Array.from({ length: 200 }, () => gbk))
    const taken = async (text: Buffer | string, simplified: boolean): Promise<string[]> => {
      const zip = await ZippedBooks.open(await zipOf('one.zip', { [`${stand}.txt`]: text }, renamed(stand, hex)), simplified)
      if (!zip || 'refused' in zip) throw new Error('no books')
      await zip.close()
      return zip.books.map((b) => b.name)
    }
    expect(await taken(words, false)).toEqual(['红楼梦.txt'])
    expect(await taken('贾宝玉说这个妹妹我见过的。'.repeat(500), false)).toEqual(['红楼梦.txt'])
    expect(await taken('x'.repeat(9000), true)).toEqual(['红楼梦.txt'])
    expect(await taken('x'.repeat(9000), false)).not.toEqual(['红楼梦.txt'])
    expect([codePageOf(Buffer.from('這個人說的話')), codePageOf(Buffer.from('这个人说的话')), codePageOf(Buffer.from('plain')), codePageOf(Buffer.from('\ufeff這個人說的話', 'utf16le'))]).toEqual(['big5', 'gbk', undefined, 'big5'])
  })

  it('has its books in the order of their names, as a reader counts', async () => {
    expect(await titlesOf('order.zip', { '第10部.txt': `${NOVEL}10`, '第2部.txt': `${NOVEL}2`, '第1部.txt': `${NOVEL}1` })).toEqual(['第1部.txt', '第2部.txt', '第10部.txt'])
  })

  it('is what most of it is: a novel with pictures, a comic with a file beside it, a program', async () => {
    expect(await titlesOf('novel.zip', { '小說.txt': LONG, ...pictures(8), 'readme.txt': 'hi' })).toEqual(['小說.txt'])
    expect(await titlesOf('pages.zip', { ...pictures(30), '更多.pdf': '%PDF-1.4', 'bgm.mp3': 'ID3' })).toEqual(['pages.comic'])
    // (a translation of each page, a word about them, what they are sold with)
    const translated = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`圖/${i + 1}.txt`, NOVEL.slice(0, 1500)]))
    expect(await titlesOf('pages.zip', { ...pictures(20), ...translated })).toEqual(['pages.comic'])
    expect(await titlesOf('page.zip', { ...pictures(1), '翻譯.txt': '一句話' })).toEqual(['page.comic'])
    expect(await titlesOf('pages.zip', { ...pictures(8), '更多.pdf': '%PDF' })).toEqual(['pages.comic'])
    expect(await titlesOf('pages.zip', { ...pictures(10), '後記.txt': LONG.slice(0, 20_000) })).toEqual(['pages.comic'])
    expect(await titlesOf('covers.zip', { '1.pdf': '%PDF1', '1.jpg': PICTURE, 'cover.jpg': PICTURE })).toEqual(['1.pdf'])
    // a picture book read aloud, page by page; an audiobook, and a PDF, with a few pictures
    const recorded = Object.fromEntries(Array.from({ length: 16 }, (_, i) => [`${i + 1}.mp3`, `ID3${i}`]))
    expect(await titlesOf('aloud.zip', { ...pictures(16), ...recorded })).toEqual(['aloud.comic'])
    const large = Buffer.alloc(30 * PICTURE.length, '%PDF')
    expect(await titlesOf('audio.zip', { '沙丘.m4b': large, 'back.png': PICTURE, 'disc.png': PICTURE })).toEqual(['沙丘.audio'])
    expect(await titlesOf('text.zip', { '課本.pdf': large, 'back.png': PICTURE, '掃碼.png': PICTURE })).toEqual(['課本.pdf'])
    // (covers and a few words are no book)
    expect(await titlesOf('covers.zip', { '1/cover.png': PICTURE, '2/cover.png': PICTURE, 'list.txt': '第一集' })).toEqual(['covers.comic'])
    expect(await titlesOf('light.zip', { 'poems.epub': EPUB, ...pictures(8) })).toEqual(['poems.epub'])
    expect(await titlesOf('tool.zip', { 'tool.exe': 'MZ', 'manual.pdf': '%PDF', 'beep.ogg': 'Ogg', 'license.txt': LONG })).toEqual(['tool.zip: zipOfProgram'])
    expect(await titlesOf('tool.zip', { 'tool.exe': 'MZ', 'license.txt': LONG })).toEqual(['tool.zip: zipNoBooks'])
    expect(await titlesOf('advert.zip', { '小說.txt': LONG, '更多小說.exe': 'MZ' })).toEqual(['小說.txt'])
    // (a title that starts as a file about files does)
    expect(await titlesOf('bond.zip', { 'Licence to Kill.txt': LONG, 'LICENSE.txt': LONG })).toEqual(['Licence to Kill.txt'])
  })

  it('is looked through at once, whatever its names are made of', async () => {
    const started = process.cpuUsage()
    expect(await titlesOf('digits.zip', { [`readme${'1'.repeat(60)}x.txt`]: LONG, 'readme 2024.txt': LONG })).toEqual([`readme${'1'.repeat(60)}x.txt`])
    expect(workSince(started)).toBeLessThan(2000)
  })

  it('keeps short texts when they are all there is, or the chapters of a book', async () => {
    expect(await titlesOf('poem.zip', { '靜夜思.txt': '床前明月光' })).toEqual(['靜夜思.txt'])
    const chapters = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`第${n}章.txt`, `${n % 2 ? NOVEL : '短'}${n}`]))
    expect(await titlesOf('chapters.zip', chapters)).toHaveLength(5)
    expect(await titlesOf('novel.zip', { '小說.txt': NOVEL, '第2章.txt': '短的', '推薦.txt': '請多支持' })).toEqual(['小說.txt', '第2章.txt'])
  })

  it('of an EPUB that was unpacked is that EPUB', async () => {
    const files: Record<string, Buffer> = {}
    for (const file of Object.values((await JSZip.loadAsync(EPUB)).files)) if (!file.dir) files[file.name] = await file.async('nodebuffer')
    expect(await titlesOf('詩集.zip', { ...files, ...pictures(3) })).toEqual(['詩集.epub'])
    // (its folder was zipped, as Windows and macOS do)
    const inFolder = Object.fromEntries(Object.entries({ ...files, 'OEBPS/1.png': PICTURE, 'OEBPS/1.mp3': 'ID3' }).map(([name, data]) => [`詩/${name}`, data]))
    expect(await titlesOf('詩集.zip', { ...inFolder, '__MACOSX/詩/._mimetype': 'x', '.DS_Store': 'x' })).toEqual(['詩集.epub'])
    expect(await titlesOf('two.zip', { ...inFolder, 'poems.epub': EPUB })).toEqual(['poems.epub', '1.audio'])
  })

  it('is told from a comic, a program, a backup and one FB2 book', async () => {
    const comic = await zipOf('comic.zip', { '1.png': PICTURE, '2.png': PICTURE, '掃圖說明.txt': NOVEL })
    const fb2 = await zipOf('tale.zip', { 'tale.fb2': '<FictionBook/>', 'readme.txt': 'hello' })
    const program = await zipOf('tool.zip', { 'tool.exe': 'MZ', 'manual.txt': NOVEL })
    const { added, reasons } = await store.importFiles([comic, fb2, program])
    expect(added.map((b) => [b.title, b.format])).toEqual([['comic', 'comic'], ['tale', 'fb2']])
    expect(reasons).toEqual({ [program]: 'zipOfProgram' })
  })

  it('is passed over in a folder, as a folder of downloads has many', async () => {
    mkdirSync(join(dir, 'downloads'))
    await zipOf(join('downloads', 'novels.zip'), { 'a.txt': NOVEL })
    expect((await store.importFiles([join(dir, 'downloads')])).added).toEqual([])
  })

  it('that is locked, damaged or too large says so, adds nothing and leaves nothing', async () => {
    const lock = marked(8, 0x0801, 2)
    const locked = await zipOf('locked.zip', { 'a.txt': NOVEL }, lock)
    const lockedComic = await zipOf('locked-comic.zip', { '1.png': PICTURE }, lock)
    const damaged = await zipOf('damaged.zip', { 'a.txt': NOVEL }, marked(16, 1, 4))
    const claims = await zipOf('claims.zip', { 'a.txt': NOVEL }, marked(24, LIMITS.text + 1, 4))
    // (a small zip that would fill the disk)
    const blown = await zipOf('blown.zip', { 'a.epub': Buffer.alloc(LIMITS.text + 1) })
    const rare = await zipOf('rare.zip', { 'a.txt': NOVEL }, marked(10, 9, 2))
    const inside = await zipOf('inside.zip', { '第一部.rar': 'Rar!', '第二部.zip': 'PK' })
    const { added, reasons } = await store.importFiles([locked, lockedComic, damaged, claims, blown, rare, inside])
    expect(added).toEqual([])
    expect(reasons).toEqual({
      [locked]: 'zipLocked',
      [lockedComic]: 'zipLocked',
      [join(damaged, 'a.txt')]: 'unreadable',
      [claims]: 'zipTooLarge',
      [blown]: 'zipTooLarge',
      [rare]: 'zipMethod',
      [inside]: 'zipOfArchives'
    })
    expect(folders()).toEqual([])
  })

  it('with a damaged book in it gives the others, and names that one', async () => {
    expect(await titlesOf('two.zip', { 'a.txt': `${NOVEL}a`, 'b.txt': `${NOVEL}b` }, marked(10, 9, 2))).toEqual(['b.txt', 'a.txt: zipMethod'])
    expect(await titlesOf('three.zip', { 'a.txt': `${NOVEL}a`, 'b.txt': `${NOVEL}b`, 'c.txt': `${NOVEL}c` }, marked(16, 1, 4, 'b.txt'))).toEqual(['a.txt', 'c.txt', 'b.txt: unreadable'])
  })

  it('takes one book out at a time; what an app that ended has left goes at the next start', async () => {
    const zip = await ZippedBooks.open(await zipOf('two.zip', { 'a.txt': `${NOVEL}a`, 'b.txt': `${NOVEL}b` }), false)
    if (!zip || 'refused' in zip) throw new Error('no books')
    for (const book of zip.books) {
      await zip.take(book)
      expect(folders()).toHaveLength(1)
    }
    await zip.close()
    expect(folders()).toEqual([])
    // one of an app that ended, one of an app at work, and one of an app at work that is two days old
    const ended = spawnSync(process.execPath, ['-e', '']).pid
    const [left, fresh, old] = [ended, process.pid, process.pid].map((pid) => mkdtempSync(join(tmpdir(), `pagewell-unzip-${pid}-`)))
    writeFileSync(join(left, 'a.txt'), NOVEL)
    writeFileSync(join(old, 'a.txt'), NOVEL)
    const twoDaysAgo = Date.now() / 1000 - 2 * 24 * 60 * 60
    utimesSync(old, twoDaysAgo, twoDaysAgo)
    await sweepUnzipped()
    expect(folders()).toEqual([basename(fresh)])
  })

  it('writes no file outside its folder, whatever the names in it', async () => {
    const zip = await zipOf('evil.zip', { '../../up.txt': NOVEL, 'C:\\temp\\abs.txt': NOVEL, 'in/../../out.txt': NOVEL, '/root.txt': `${NOVEL}1`, 'CON.txt': `${NOVEL}2`, 'who? me:a*b.txt': `${NOVEL}3`, [`${'長'.repeat(300)}.txt`]: `${NOVEL}4` })
    const opened = await ZippedBooks.open(zip, false)
    if (!opened || 'refused' in opened) throw new Error('no books')
    const taken: string[] = []
    for (const book of opened.books) {
      const path = await opened.take(book)
      expect(basename(join(path, '..'))).toMatch(/^pagewell-unzip-\d+-\w+$/)
      expect(join(path, '..', '..')).toBe(tmpdir())
      expect(readdirSync(join(path, '..'))).toEqual([basename(path)])
      taken.push(basename(path))
    }
    await opened.close()
    expect(taken.sort()).toEqual(['root.txt', '_CON.txt', 'who me a b.txt', `${'長'.repeat(100)}.txt`].sort())
  })

  it('gives each book a name Windows takes', () => {
    for (const [name, kept] of [['夜行.epub', '夜行.epub'], ['dots... .TXT', 'dots.txt'], ['nul.txt', '_nul.txt'], ['.txt', '_.txt'], ['tale.fb2.zip', 'tale.fb2.zip'], ['a/b\\c|d.pdf', 'a b c d.pdf'], ['com1.old.txt', '_com1.old.txt'], ['gpj.\u202etxt.epub', 'gpj.txt.epub']]) expect(fileNameFor(name)).toBe(kept)
  })
})
