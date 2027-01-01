import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { crc32, deflateRawSync } from 'zlib'
import { DOMParser } from '@xmldom/xmldom'
import JSZip from 'jszip'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { closeAllComics, COMIC_LIMITS, comicContents, comicPage, comicPages, inPageOrder, isComic, isPageName, isZippedFb2, zippedFb2 } from '../src/main/comic'
import { imageSize, isOversized, LARGEST_AREA } from '../src/shared/image-size'
import { LibraryStore } from '../src/main/library-store'
import type { ZipEntry } from '../src/main/zip'
import { bookExtension, formatOfFile } from '../src/shared/types'
import { cleanComicName, comicMetadata, comicToEpub, madePages } from '../src/renderer/src/lib/comic'
import type { ParseXml } from '../src/renderer/src/lib/xml'
import { publishedLayout } from '../src/renderer/src/reader/published-layout'

const FIXTURES = join(__dirname, '..', 'e2e', 'fixtures')
const parse = ((text: string, type: string) => new DOMParser().parseFromString(text, type)) as unknown as ParseXml

let dir = ''
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-comic-'))
})
afterAll(async () => {
  await closeAllComics()
  rmSync(dir, { recursive: true, force: true })
})

/** A PNG's header, saying it is this large. */
function png(width: number, height: number): Buffer {
  const b = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b)
  b.writeUInt32BE(13, 8)
  b.write('IHDR', 12, 'latin1')
  b.writeUInt32BE(width, 16)
  b.writeUInt32BE(height, 20)
  return b
}

function write(name: string, bytes: Buffer): string {
  const path = join(dir, name)
  writeFileSync(path, bytes)
  return path
}

async function zipOf(name: string, files: Record<string, Buffer | string>, compression: 'STORE' | 'DEFLATE' = 'STORE'): Promise<string> {
  const zip = new JSZip()
  for (const [path, data] of Object.entries(files)) zip.file(path, data, { createFolders: false })
  return write(name, await zip.generateAsync({ type: 'nodebuffer', compression }))
}

/** A zip of entries that all hold the same data, deflated once (and each with bytes of its own). */
function deflated(names: string[], data: Buffer): Buffer {
  const body = deflateRawSync(data)
  const fields = Buffer.alloc(26)
  fields.writeUInt16LE(20, 0)
  fields.writeUInt16LE(8, 4)
  fields.writeUInt32LE(crc32(data) >>> 0, 10)
  fields.writeUInt32LE(body.length, 14)
  fields.writeUInt32LE(data.length, 18)
  const files: Buffer[] = []
  const directory: Buffer[] = []
  let at = 0
  for (const name of names) {
    fields.writeUInt16LE(name.length, 22)
    const file = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), fields, Buffer.from(name), body])
    const where = Buffer.alloc(14)
    where.writeUInt32LE(at, 10)
    directory.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), fields, where, Buffer.from(name))
    // (the fields are written over for the next entry)
    directory[directory.length - 3] = Buffer.from(fields)
    files.push(file)
    at += file.length
  }
  const central = Buffer.concat(directory)
  const end = Buffer.alloc(22)
  end.set([0x50, 0x4b, 5, 6])
  end.writeUInt16LE(names.length, 8)
  end.writeUInt16LE(names.length, 10)
  end.writeUInt32LE(central.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...files, central, end])
}

/** Where each entry of the zip's central directory starts. */
function directoryEntries(bytes: Buffer): number[] {
  const signature = Buffer.from([0x50, 0x4b, 1, 2])
  const at: number[] = []
  for (let i = bytes.indexOf(signature); i >= 0; i = bytes.indexOf(signature, i + 4)) at.push(i)
  return at
}

describe('a comic’s file', () => {
  it('is told by its extension; a zipped FB2 is an FB2', () => {
    expect(formatOfFile('One Piece 01.CBZ')).toBe('comic')
    expect(formatOfFile('scans.zip')).toBe('comic')
    expect(formatOfFile('book.fb2')).toBe('fb2')
    expect(formatOfFile('book.FB2.zip')).toBe('fb2')
    expect(bookExtension('a.b.FB2.ZIP')).toBe('.fb2.zip')
    expect(bookExtension('a.b.CBZ')).toBe('.cbz')
    expect(formatOfFile('readme')).toBeNull()
    expect(formatOfFile('notes.docx')).toBeNull()
  })

  it('has its pictures as pages, and nothing a zip carries along', () => {
    for (const name of ['1.jpg', 'a/b/02.JPEG', '第1話/001.png', 'x.webp', 'a\\b.gif']) expect(isPageName(name), name).toBe(true)
    for (const name of ['__MACOSX/._1.jpg', '._1.jpg', '.thumbs/1.jpg', 'Thumbs.db', 'ComicInfo.xml', 'a.svg', 'a.avif', 'folder.jpg/']) {
      expect(isPageName(name), name).toBe(false)
    }
  })

  it('has no page whose name climbs out of the folder', () => {
    for (const name of ['../1.jpg', 'a/../../1.jpg', '..\\1.jpg', '/../1.jpg', './../1.jpg', 'C:\\1.jpg', 'c:/1.jpg', '/C:/1.jpg']) {
      expect(isPageName(name), name).toBe(false)
    }
  })

  it('takes a "/" or "./" in front of its names as its own folder (Pepper&Carrot: /001.jpg)', async () => {
    for (const name of ['/001.jpg', './001.jpg', '.\\a\\001.jpg', '//a/./001.jpg']) expect(isPageName(name), name).toBe(true)
    for (const name of ['/__MACOSX/1.jpg', './.thumbs/1.jpg']) expect(isPageName(name), name).toBe(false)
    const path = await zipOf('rooted.cbz', { '/010.png': png(30, 40), './002.png': png(20, 40), '001.png': png(10, 40), '/ComicInfo.xml': '<ComicInfo><Title>Rooted</Title></ComicInfo>' })
    expect(await isComic(path)).toBe(true)
    const { pages, comicInfo } = await comicContents(path)
    expect(pages).toEqual([10, 20, 30].map((width) => ({ width, height: 40, folder: '' })))
    expect(comicInfo).toContain('Rooted')
  })

  it('is read in the order people number pages', () => {
    const sorted = (names: string[]): string[] => inPageOrder(names, (name) => name)
    expect(sorted(['page10.jpg', 'page2.jpg', 'page1.jpg'])).toEqual(['page1.jpg', 'page2.jpg', 'page10.jpg'])
    expect(sorted(['第10話/1.jpg', '第2話/10.jpg', '第2話/9.jpg'])).toEqual(['第2話/9.jpg', '第2話/10.jpg', '第10話/1.jpg'])
    expect(sorted(['v1/ch2/1.png', 'v1/1.png', 'v1/cover.png', 'v1/ch1/1.png'])).toEqual(['v1/cover.png', 'v1/1.png', 'v1/ch1/1.png', 'v1/ch2/1.png'])
    expect(sorted(['Ch 1 extra/1.png', 'Ch 1/1.png'])).toEqual(['Ch 1/1.png', 'Ch 1 extra/1.png'])
    // a scanner's second and later pages have a number, the first has none
    expect(sorted(['scan (10).jpg', 'scan (2).jpg', 'scan.jpg', 'scan (2).png'])).toEqual(['scan.jpg', 'scan (2).jpg', 'scan (2).png', 'scan (10).jpg'])
    // numbered in Chinese
    const numerals = ['一', '二', '三', '九', '十', '十一', '二十', '二十一', '九十九', '一百', '一百零五', '一百二十']
    const pages = numerals.map((n) => `第${n}頁.jpg`)
    expect(sorted([...pages].reverse())).toEqual(pages)
    const chapters = numerals.map((n) => `第${n}话/1.jpg`)
    expect(sorted([...chapters].reverse())).toEqual(chapters)
    expect(sorted(['十.jpg', '兩.jpg', '一.jpg'])).toEqual(['一.jpg', '兩.jpg', '十.jpg'])
    expect(sorted(['二〇一〇.jpg', '二〇〇九.jpg'])).toEqual(['二〇〇九.jpg', '二〇一〇.jpg'])
    for (const ordered of [
      // two numbers side by side stay two
      ['卷一1.jpg', '卷一2.jpg', '卷一10.jpg', '卷二1.jpg', '卷二2.jpg', '卷十1.jpg'],
      ['1一.jpg', '1二.jpg', '1十.jpg', '2一.jpg'],
      // twenty and thirty in one character
      ['十九.jpg', '廿.jpg', '廿一.jpg', '廿九.jpg', '卅.jpg', '卅一.jpg', '四十.jpg'],
      ['第一百廿一頁.jpg', '第一百廿二頁.jpg', '第一百三十頁.jpg'],
      // a thing in two or three parts
      ['上/1.jpg', '中/1.jpg', '下/1.jpg'],
      ['水滸傳上冊.jpg', '水滸傳中冊.jpg', '水滸傳下冊.jpg'],
      ['前編 1.jpg', '前編 2.jpg', '中編 1.jpg', '後編 1.jpg'],
      ['前篇.jpg', '中篇.jpg', '后篇.jpg'],
      ['上期.jpg', '中期.jpg', '下期.jpg'],
      ['上1.jpg', '上10.jpg', '中1.jpg', '下1.jpg'],
      ['第一話上.jpg', '第一話中.jpg', '第一話下.jpg', '第二話上.jpg'],
      // (the same characters in other words are only characters)
      ['前言.jpg', '封面.jpg', '序.jpg', '後記.jpg']
    ]) {
      expect(sorted([...ordered].reverse())).toEqual(ordered)
    }
  })

  it('has one order for its pages, whichever two are compared first', () => {
    const bits = ['一', '二', '十', '廿', '〇', '1', '2', '10', '01', 'a', '.', ' ', '(2)', '第', '上', '中', '下', '前', '後', '冊', '海', '/', 'e']
    const names = new Set<string>()
    let seed = 7
    const next = (n: number): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n
    while (names.size < 120) {
      const name = Array.from({ length: 1 + next(5) }, () => bits[next(bits.length)]).join('') + '.jpg'
      // (/1.jpg and 1.jpg are one name)
      names.add(name.split('/').filter(Boolean).join('/'))
    }
    const sorted = (some: string[]): string[] => inPageOrder(some, (name) => name)
    const pages = sorted([...names])
    const wrong: string[] = []
    pages.forEach((a, i) => pages.slice(i + 1).forEach((b) => sorted([b, a])[0] !== a && wrong.push(`${a} ${b}`)))
    expect(wrong).toEqual([])
    // (names made to take long are put in order at once)
    const started = performance.now()
    expect(sorted(Array.from({ length: 250 }, (_, i) => `${'一1'.repeat(15_000)}${i}.png`))).toHaveLength(250)
    expect(performance.now() - started).toBeLessThan(2000)
  })

  it('gives its pages with their sizes, and its ComicInfo.xml', async () => {
    const { pages, comicInfo } = await comicContents(join(FIXTURES, 'manga.cbz'))
    expect(pages).toHaveLength(11)
    expect(pages.map((p) => p.width)).toEqual([480, 480, 480, 480, 480, 960, 480, 480, 480, 480, 480])
    expect(pages[0]).toEqual({ width: 480, height: 690, folder: '' })
    expect(comicInfo).toContain('<Series>紙月亮</Series>')
    const folders = await comicContents(join(FIXTURES, 'paper-moon.zip'))
    const [two, ten] = ['Paper Moon/Chapter 2', 'Paper Moon/Chapter 10']
    expect(folders.pages.map((p) => p.folder)).toEqual(['Paper Moon', two, two, ten, ten])
    expect(folders.comicInfo).toBeUndefined()
  })

  it('gives a page’s bytes and its kind from them, whatever its name says', async () => {
    const path = await zipOf('kinds.cbz', { '1.jpg': png(10, 20), '2.png': 'not a picture at all' }, 'DEFLATE')
    const first = await comicPage(path, 0)
    expect(first.type).toBe('image/png')
    expect(first.bytes.equals(png(10, 20))).toBe(true)
    await expect(comicPage(path, 1)).rejects.toThrow('not a picture')
    await expect(comicPage(path, 2)).rejects.toThrow('No page 2')
    expect((await comicContents(path)).pages).toEqual([{ width: 10, height: 20, folder: '' }, { folder: '' }])
  })

  it('gives the size of a picture that deflates to next to nothing', async () => {
    const path = await zipOf('white.cbz', { '1.bmp': Buffer.concat([Buffer.from('BM'), Buffer.alloc(16), Buffer.from([0x20, 3, 0, 0, 0x58, 2, 0, 0]), Buffer.alloc(30_000_000)]) }, 'DEFLATE')
    expect((await comicContents(path)).pages[0]).toMatchObject({ width: 800, height: 600 })
  })

  it('is read again when another file takes its place', async () => {
    const path = await zipOf('swap.cbz', { '1.png': png(10, 20) })
    expect((await comicContents(path)).pages).toHaveLength(1)
    await zipOf('swap.cbz', { '1.png': png(10, 20), '2.png': png(30, 40) })
    expect((await comicContents(path)).pages).toHaveLength(2)
  })

  it('keeps two names apart that are not in UTF-8', async () => {
    // 第一話/1.png and 第二話/1.png in Big5, as an older Windows in Taiwan writes them
    const big5 = [[0xb2, 0xc4, 0xa4, 0x40, 0xb8, 0xdc], [0xb2, 0xc4, 0xa4, 0x47, 0xb8, 0xdc]].map((folder) => Buffer.from(folder))
    const zip = new JSZip()
    zip.file('abcdef/1.png', png(10, 20), { createFolders: false })
    zip.file('ghijkl/1.png', png(30, 40), { createFolders: false })
    const bytes = await zip.generateAsync({ type: 'nodebuffer' })
    for (const [i, folder] of ['abcdef', 'ghijkl'].entries()) {
      for (let at = bytes.indexOf(folder); at >= 0; at = bytes.indexOf(folder)) big5[i].copy(bytes, at)
    }
    // (folders whose names can't be read name no chapters)
    expect((await comicContents(write('big5.zip', bytes))).pages).toEqual([{ width: 10, height: 20 }, { width: 30, height: 40 }])
  })
})

describe('a crafted zip', () => {
  it('with more entries than a comic has is refused', async () => {
    const bytes = await new JSZip().file('1.png', png(1, 2)).generateAsync({ type: 'nodebuffer' })
    const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
    bytes.writeUInt16LE(COMIC_LIMITS.entries + 1, end + 8)
    bytes.writeUInt16LE(COMIC_LIMITS.entries + 1, end + 10)
    const path = write('many.cbz', bytes)
    await expect(comicContents(path)).rejects.toThrow('Too many files')
    expect(await isComic(path)).toBe(false)
  })

  it('whose pictures say they are too large, alone or together, is refused', () => {
    const entry = (name: string, size: number): ZipEntry => ({ name, size, method: 8, flags: 0, utf8Name: true, crc: 0, compressedSize: 1, headerOffset: 0 })
    expect(comicPages([entry('1.png', COMIC_LIMITS.page + 1), entry('2.png', 5)]).map((e) => e.name)).toEqual(['2.png'])
    const many = Array.from({ length: COMIC_LIMITS.total / COMIC_LIMITS.page + 1 }, (_, i) => entry(`${i}.png`, COMIC_LIMITS.page))
    expect(() => comicPages(many)).toThrow('too large')
  })

  it('with a picture that inflates past the size it gives stops there', async () => {
    const zip = await new JSZip().file('1.png', Buffer.alloc(50 * 1024 * 1024)).generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
    // it says it holds 1,000 bytes
    zip.writeUInt32LE(1000, directoryEntries(zip)[0] + 24)
    const path = write('bomb.cbz', zip)
    await expect(comicPage(path, 0)).rejects.toThrow('larger than 1000 bytes')
    // ...and looking for its size inflates no more than a little of it
    expect((await comicContents(path)).pages).toEqual([{ folder: '' }])
  })

  it('with thousands of pictures whose headers never end is refused, and soon', async () => {
    // JPEGs that go on with one empty segment after another, where their size should come
    const endless = Buffer.alloc(2 * 1024 * 1024)
    for (let i = 2; i + 4 <= endless.length; i += 4) endless.set([0xff, 0xec, 0, 2], i)
    endless.set([0xff, 0xd8])
    const path = write('endless.cbz', deflated(Array.from({ length: 1500 }, (_, i) => `${i}.jpg`), endless))
    // (the work, not the time: on a busy PC the pictures wait long for their turn to be inflated)
    const before = process.cpuUsage()
    await expect(comicContents(path)).rejects.toThrow('too much reading')
    expect(await isComic(path)).toBe(false)
    const { user, system } = process.cpuUsage(before)
    // (the sizes of all 1,500 would take two gigabytes of inflating, twice)
    expect((user + system) / 1000).toBeLessThan(5000)
  })

  it('is told from a long comic, whose pictures have previews in front of their sizes', async () => {
    const preview = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe2, 0x50, 0x00]), Buffer.alloc(0x5000 - 2, 'preview ')])
    const jpeg = Buffer.concat([preview, Buffer.from([0xff, 0xc0, 0, 17, 8, 0x03, 0x20, 0x02, 0x58, 3, 0, 0, 0]), Buffer.alloc(1000)])
    const names = Array.from({ length: 1000 }, (_, i) => `${i}.jpg`)
    const { pages } = await comicContents(write('long.cbz', deflated(names, jpeg)))
    expect(pages).toHaveLength(1000)
    expect(pages.every((p) => p.width === 600 && p.height === 800)).toBe(true)
  })

  it('with a picture that claims to be too large does not show it', async () => {
    const path = await zipOf('vast.cbz', { '1.png': png(800, 1200), '2.png': png(100_000, 100_000), '3.png': png(20_000, 5_001) })
    expect((await comicContents(path)).pages).toEqual([{ width: 800, height: 1200, folder: '' }, { folder: '' }, { folder: '' }])
    await expect(comicPage(path, 1)).rejects.toThrow('too large a picture')
    await expect(comicPage(path, 2)).rejects.toThrow('too large a picture')
    expect((await comicPage(path, 0)).type).toBe('image/png')
  })

  it('with a picture that does not say how large it is does not show it', async () => {
    // a JPEG and a PNG cut off before their sizes; laid out when the comic opens, never decoded
    const files = { '1.jpg': Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xc0, 0, 17, 8]), '2.png': png(8, 9).subarray(0, 20), '3.png': png(8, 9) }
    const path = await zipOf('cut.cbz', files)
    expect((await comicContents(path)).pages).toEqual([{ folder: '' }, { folder: '' }, { width: 8, height: 9, folder: '' }])
    for (const page of [0, 1]) await expect(comicPage(path, page)).rejects.toThrow('does not say how large it is')
    expect((await comicPage(path, 2)).type).toBe('image/png')
  })

  it('with an encrypted picture has no such page', async () => {
    const zip = await new JSZip().file('1.png', png(1, 2)).file('2.png', png(3, 4)).generateAsync({ type: 'nodebuffer' })
    const second = directoryEntries(zip)[1]
    zip.writeUInt16LE(zip.readUInt16LE(second + 8) | 1, second + 8)
    expect((await comicContents(write('locked.cbz', zip))).pages).toHaveLength(1)
  })

  it('leaves out a ComicInfo.xml larger than any is', async () => {
    const path = await zipOf('info.cbz', { '1.png': png(1, 2), 'ComicInfo.xml': ' '.repeat(COMIC_LIMITS.comicInfo + 1) }, 'DEFLATE')
    expect((await comicContents(path)).comicInfo).toBeUndefined()
  })
})

describe('adding zips to the library', () => {
  it('takes comics and zipped FB2 books, and refuses other zips', async () => {
    const store = new LibraryStore(join(dir, 'library'))
    mkdirSync(join(dir, 'novels'))
    const docs = await zipOf('docs.zip', { 'readme.txt': 'hello' })
    const broken = write('broken.cbz', Buffer.from('this is no zip'))
    const fb2 = await zipOf('tale.fb2.zip', { 'tale.fb2': '<FictionBook/>' })
    const wrong = await zipOf('empty.fb2.zip', { 'tale.docx': 'hello' })
    // in a folder, a zip that is no comic is passed over like any other file
    await zipOf(join('novels', 'photos.zip'), { 'a.png': png(1, 2) })
    await zipOf(join('novels', 'backup.zip'), { 'a.txt': 'hello' })
    const result = await store.importFiles([docs, broken, fb2, wrong, join(dir, 'novels')])
    expect(result.rejected).toEqual([docs, broken, wrong])
    expect(result.reasons).toEqual({ [docs]: 'zipNoBooks', [broken]: 'unreadable', [wrong]: 'zipNoBooks' })
    expect(result.added.map((b) => [b.title, b.format])).toEqual([['tale', 'fb2'], ['photos', 'comic']])
    const [tale, photos] = result.added
    expect(tale.fileName).toBe(`${tale.id}.fb2.zip`)
    expect((await store.readBookFile(tale.id)).toString()).toBe('<FictionBook/>')
    expect((await store.comicContents(photos.id)).pages).toHaveLength(1)
    await expect(store.comicContents(tale.id)).rejects.toThrow('Not a comic')
    // (its file, held open while it is read, can still be removed)
    await store.removeBooks([photos.id])
    expect(store.getBook(photos.id)).toBeUndefined()
  })

  it('says of each comic in a folder that could not be added why, and passes over what is no book', async () => {
    const store = new LibraryStore(join(dir, 'library-mixed'))
    const folder = join(dir, 'mixed')
    mkdirSync(join(folder, 'more'), { recursive: true })
    await zipOf(join('mixed', 'good.cbz'), { '1.png': png(1, 2) })
    const empty = await zipOf(join('mixed', 'empty.cbz'), { 'readme.txt': 'hello' })
    const broken = write(join('mixed', 'broken.cbz'), Buffer.from('not a zip'))
    const rar = write(join('mixed', 'more', 'scan.CBR'), Buffer.from('Rar!'))
    // archives of other kinds called .cbz, and a download that stopped halfway
    const rar5 = write(join('mixed', 'rar5.cbz'), Buffer.from('Rar!\x1a\x07\x01\x00 and the rest', 'latin1'))
    const seven = write(join('mixed', 'seven.cbz'), Buffer.from('7z\xbc\xaf\x27\x1c and the rest', 'latin1'))
    const half = write(join('mixed', 'half.cbz'), readFileSync(join(FIXTURES, 'manga.cbz')).subarray(0, 20_000))
    const nothing = write(join('mixed', 'nothing.cbz'), Buffer.alloc(0))
    write(join('mixed', 'notes.docx'), Buffer.from('notes'))
    await zipOf(join('mixed', 'fonts.zip'), { 'a.ttf': 'font' })
    const result = await store.importFiles([folder])
    expect(result.added.map((b) => b.title)).toEqual(['good'])
    expect(result.reasons).toEqual({
      [empty]: 'noPictures',
      [broken]: 'unreadable',
      [half]: 'unreadable',
      [nothing]: 'empty',
      [rar]: 'comicArchive',
      [rar5]: 'comicArchive',
      [seven]: 'comicArchive'
    })
    expect(result.rejected).toHaveLength(7)
    // picked by itself too
    expect((await store.importFiles([rar])).reasons).toEqual({ [rar]: 'comicArchive' })
    // a folder that gave nothing at all says so
    const fonts = join(dir, 'fonts')
    mkdirSync(fonts)
    await zipOf(join('fonts', 'fonts.zip'), { 'a.ttf': 'font' })
    expect((await store.importFiles([fonts])).reasons).toEqual({ [fonts]: 'noBooks' })
  })

  it('adds a CBR that is a zip of pictures as the comic it is, and still turns a real RAR away', async () => {
    const store = new LibraryStore(join(dir, 'library-cbr'))
    // (many comics are zips named .cbr; and other names for comic archives)
    const zipped = await zipOf('zipped.cbr', { '1.png': png(1, 2), '2.png': png(1, 2) })
    const shouting = await zipOf('SHOUTING.CB7', { '1.png': png(1, 2) })
    const words = await zipOf('words.cbr', { 'readme.txt': 'hello' })
    const rar = write('real.cbr', Buffer.from('Rar!\x1a\x07\x01\x00 and the rest', 'latin1'))
    const tar = write('real.cbt', Buffer.from('a tar of pictures'))
    const empty = write('empty.cbr', Buffer.alloc(0))
    const result = await store.importFiles([zipped, shouting, words, rar, tar, empty])
    expect(result.added.map((b) => [b.title, b.format])).toEqual([
      ['zipped', 'comic'],
      ['SHOUTING', 'comic']
    ])
    // kept as what it is, and opened as one
    const [comic] = result.added
    expect(comic.fileName).toBe(`${comic.id}.cbz`)
    expect((await store.comicContents(comic.id)).pages).toHaveLength(2)
    // (an empty file is no archive to convert)
    expect(result.reasons).toEqual({ [words]: 'noPictures', [rar]: 'comicArchive', [tar]: 'comicArchive', [empty]: 'empty' })
    // from a folder too
    const folder = join(dir, 'cbr-folder')
    mkdirSync(folder)
    await zipOf(join('cbr-folder', 'in-folder.cbr'), { 'a.jpg': png(1, 2) })
    expect((await store.importFiles([folder])).added.map((b) => b.title)).toEqual(['in-folder'])
  })

  it('reads the FB2 in a zip, and only an FB2 whose name stays in it', async () => {
    const path = await zipOf('tale2.fb2.zip', { 'b1.fb2': 'one', '__MACOSX/._b1.fb2': 'x', 'cover.jpg': 'x' }, 'DEFLATE')
    expect(await isZippedFb2(path)).toBe(true)
    expect((await zippedFb2(path)).toString()).toBe('one')
    expect(await isZippedFb2(await zipOf('up.fb2.zip', { '../a.fb2': 'x' }))).toBe(false)
  })

  it('takes a plain zip with one FB2 in it for that book, and a zip of several for each of them', async () => {
    const store = new LibraryStore(join(dir, 'library-fb2'))
    const one = await zipOf('12345.zip', { 'tale.fb2': '<FictionBook/>', 'cover.png': png(1, 2) })
    const many = await zipOf('library.zip', { 'a.fb2': 'a', 'b.fb2': 'b' })
    const { added, rejected } = await store.importFiles([one, many])
    expect(rejected).toEqual([])
    expect(added.map((b) => [b.title, b.format, b.fileName])).toEqual([
      ['12345', 'fb2', `${added[0].id}.fb2.zip`],
      ['a', 'fb2', `${added[1].id}.fb2`],
      ['b', 'fb2', `${added[2].id}.fb2`]
    ])
    expect((await store.readBookFile(added[0].id)).toString()).toBe('<FictionBook/>')
  })

  it('says why a file can’t be read, and not that it is no comic', async () => {
    await expect(isComic(join(dir, 'gone.cbz'))).rejects.toThrow('ENOENT')
  })
})

describe('imageSize', () => {
  const bytes = (...parts: (number[] | string)[]): Uint8Array =>
    Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)))
  const zeros = (n: number): number[] => new Array<number>(n).fill(0)
  // a progressive JPEG's frame: 600 × 800
  const frame = [0xff, 0xc2, 0, 17, 8, 0x03, 0x20, 0x02, 0x58, 3, 0, 0, 0]

  it('reads a JPEG past what comes before its size', () => {
    // (a marker may have more than one ff in front)
    expect(imageSize(bytes([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xff], frame))).toEqual({ width: 600, height: 800 })
    // its Huffman tables (C4) are no frame, and nothing after the image data is
    expect(imageSize(bytes([0xff, 0xd8, 0xff, 0xc4, 0, 4, 9, 9], frame))).toEqual({ width: 600, height: 800 })
    expect(imageSize(bytes([0xff, 0xd8, 0xff, 0xda, 0, 4, 9, 9], frame))).toBeUndefined()
  })

  it('turns a JPEG as its EXIF orientation does', () => {
    const exif = (orientation: number): number[] => {
      const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0]
      return [0xff, 0xe1, 0, 2 + 6 + tiff.length, 0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff]
    }
    expect(imageSize(bytes([0xff, 0xd8], exif(6), frame))).toEqual({ width: 800, height: 600 })
    expect(imageSize(bytes([0xff, 0xd8], exif(3), frame))).toEqual({ width: 600, height: 800 })
  })

  it('reads PNG, GIF, BMP and the three kinds of WebP', () => {
    const size = { width: 800, height: 600 }
    expect(imageSize(png(800, 600))).toEqual(size)
    expect(imageSize(bytes('GIF89a', [0x20, 3, 0x58, 2, 0, 0, 0], [0x2c, 0, 0, 0, 0, 0x20, 3, 0x58, 2, 0]))).toEqual(size)
    const bmp = Buffer.alloc(54)
    bmp.write('BM')
    bmp.writeInt32LE(800, 18)
    bmp.writeInt32LE(-600, 22) // its rows from the top down
    expect(imageSize(bmp)).toEqual(size)
    const old = Buffer.alloc(40, 1)
    old.write('BM')
    old.writeUInt32LE(12, 14)
    old.writeUInt16LE(800, 18)
    old.writeUInt16LE(600, 20)
    expect(imageSize(old)).toEqual(size)
    const webp = (chunk: string, rest: number[]): Uint8Array => bytes('RIFF', zeros(4), 'WEBP', chunk, zeros(4), rest, zeros(16))
    expect(imageSize(webp('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 0x20, 3, 0x58, 2]))).toEqual(size)
    expect(imageSize(webp('VP8L', [0x2f, 0x1f, 0xc3, 0x95, 0]))).toEqual(size)
    expect(imageSize(webp('VP8X', [0, 0, 0, 0, 0x1f, 3, 0, 0x57, 2, 0]))).toEqual(size)
  })

  it('passes over stray and padding bytes between the parts of a JPEG, as libjpeg does', () => {
    const comment = [0xff, 0xfe, 0, 4, 0x41, 0x42]
    // zeros and other bytes after a segment; a marker with three ff in front; a stuffed ff 00
    expect(imageSize(bytes([0xff, 0xd8], comment, [0, 0, 0x20, 0xff, 0x00, 7], comment, [0xff, 0xff], frame))).toEqual({ width: 600, height: 800 })
    // ...but not into the data of the image
    expect(imageSize(bytes([0xff, 0xd8], comment, [0, 0, 0xff, 0xda, 0, 4, 9, 9], frame))).toBeUndefined()
  })

  it('takes a GIF for as large as its first frame, when that is larger than its screen', () => {
    const colours = zeros(6) // of two
    const frameOf = (width: number, height: number): number[] => [0x2c, 0, 0, 0, 0, width & 255, width >> 8, height & 255, height >> 8, 0]
    const gif = (...rest: number[][]): Uint8Array => bytes('GIF89a', [10, 0, 10, 0, 0x80, 0, 0], colours, ...rest)
    const pause = [0x21, 0xf9, 4, 0, 0, 0, 0, 0]
    expect(imageSize(gif(pause, frameOf(10, 8)))).toEqual({ width: 10, height: 10 })
    expect(imageSize(gif(pause, frameOf(65_535, 65_535)))).toEqual({ width: 65_535, height: 65_535 })
    expect(imageSize(gif(pause))).toBeUndefined()
  })

  it('knows a picture larger than any page, by its sides or its area', () => {
    expect(isOversized({ width: 1600, height: 40_000 })).toBe(false)
    expect(isOversized({ width: 100_000, height: 100_000 })).toBe(true)
    expect(isOversized({ width: 10_000, height: LARGEST_AREA / 10_000 + 1 })).toBe(true)
    expect(isOversized({ width: 100_001, height: 1 })).toBe(true)
  })

  it('gives nothing for a header cut short or a size of nothing', () => {
    expect(imageSize(png(0, 100))).toBeUndefined()
    const jpeg = bytes([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff], frame)
    for (let n = 0; n <= jpeg.length; n++) expect(imageSize(jpeg.subarray(0, n))).toBeUndefined()
    for (let n = 0; n < 24; n++) expect(imageSize(png(5, 5).subarray(0, n))).toBeUndefined()
  })
})

describe('comicMetadata', () => {
  const info = (inner: string): string => `<ComicInfo xmlns:xsd="http://www.w3.org/2001/XMLSchema">${inner}</ComicInfo>`

  it('takes the title, writer and direction from ComicInfo.xml', () => {
    const manga =
      '<Title>Romance Dawn</Title><Series>One Piece</Series><Number>1</Number><Writer>Eiichiro Oda</Writer><Manga>YesAndRightToLeft</Manga><LanguageISO>en</LanguageISO>'
    expect(comicMetadata('file', `<?xml version="1.0"?>${info(manga)}`, parse)).toMatchObject({
      title: 'One Piece 1',
      author: 'Eiichiro Oda',
      language: 'en',
      rightToLeft: true
    })
    const noWriter = info('<Series>Akira</Series><Volume>2</Volume><Penciller>Otomo</Penciller><Manga>Yes</Manga>')
    expect(comicMetadata('file', noWriter, parse)).toMatchObject({ title: 'Akira 2', author: 'Otomo', rightToLeft: false })
    expect(comicMetadata('file', info('<Title>Maus &amp; me</Title>'), parse).title).toBe('Maus & me')
  })

  it('turns a Japanese comic right to left, and one that says nothing left to right', () => {
    expect(comicMetadata('file', info('<LanguageISO>ja</LanguageISO>'), parse).rightToLeft).toBe(true)
    expect(comicMetadata('file', info('<LanguageISO>zh</LanguageISO><Manga>No</Manga>'), parse).rightToLeft).toBe(false)
    expect(comicMetadata('Some_Comic', undefined, parse)).toMatchObject({ title: 'Some Comic', rightToLeft: false })
  })

  it('expands no entity of a crafted ComicInfo.xml', () => {
    const bomb = `<!DOCTYPE ComicInfo [<!ENTITY a "ha"><!ENTITY b "&a;&a;&a;&a;">]>${info('<Title>&b;</Title><Writer>x</Writer>')}`
    expect(comicMetadata('file', bomb, parse)).toMatchObject({ title: '&b;', author: 'x' })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(comicMetadata('file', '<!DOCTYPE ComicInfo [', parse).title).toBe('file')
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('cleanComicName', () => {
  it('leaves out what releases add to a name, and keeps what tells books apart', () => {
    const names = {
      '[Group]_Akira_v01_(1984)_(Digital)_[EN]': 'Akira v01',
      'Saga 012 (2013) (digital) (Son of Ultron-Empire)': 'Saga 012',
      '海賊王 (第1卷)': '海賊王 (第1卷)',
      '紅樓夢(上)': '紅樓夢(上)',
      'Akira (Vol. 1)': 'Akira (Vol. 1)',
      'Batman (2016-2019)': 'Batman',
      '[漢化組] 紙月亮 03': '紙月亮 03',
      '[Only a tag]': '[Only a tag]',
      '(2020)': '(2020)'
    }
    for (const [name, title] of Object.entries(names)) expect(cleanComicName(name), name).toBe(title)
  })
})

describe('the book a comic is read as', () => {
  const tall = { width: 800, height: 1200, folder: '' }
  const spread = { width: 1600, height: 1200, folder: '' }

  it('cuts a drawing across two pages at the fold, the half read first first', () => {
    const halves = (rightToLeft: boolean): unknown[] => madePages([tall, spread, tall], rightToLeft).pages.map((p) => [p.name, p.width, p.side])
    expect(halves(true)).toEqual([
      ['page0001', 800, undefined],
      ['page0002-1', 800, 'right'],
      ['page0002-2', 800, 'left'],
      ['page0003', 800, undefined]
    ])
    expect(halves(false)[1]).toEqual(['page0002-1', 800, 'left'])
  })

  it('leaves the pages of a comic of wide pages whole, one at a time', async () => {
    const { pages, wide } = madePages([spread, spread, tall], false)
    expect(wide).toBe(true)
    expect(pages.map((p) => p.side)).toEqual([undefined, undefined, undefined])
    const epub = await comicToEpub('id', { pages: [spread, spread] }, { title: 't', rightToLeft: false })
    expect(await publishedLayout(epub)).toEqual({ vertical: false, fixed: true, rightToLeft: false, onePage: true })
  })

  it('gives a picture of unknown size the size most pages have', () => {
    const pages = madePages([tall, { folder: '' }, { width: 700, height: 1200 }, tall], false).pages
    expect(pages[1]).toMatchObject({ width: 800, height: 1200 })
    expect(madePages([{}], false).pages[0]).toMatchObject({ width: 1000, height: 1500 })
  })

  it('names its pictures by where they are served, its chapters by their folders, and turns as told', async () => {
    const contents = await comicContents(join(FIXTURES, 'paper-moon.zip'))
    const epub = await comicToEpub('book-id', contents, { title: '<b>"紙" & 月亮</b>', author: 'A', rightToLeft: true })
    const zip = await JSZip.loadAsync(epub)
    const text = (name: string): Promise<string> => zip.file(`OEBPS/${name}`)!.async('string')
    expect(await text('page0002.xhtml')).toContain('<img src="folio://comic/book-id/1" alt=""/>')
    expect([...(await text('nav.xhtml')).matchAll(/href="([^"]+)">([^<]+)/g)].map((m) => [m[1], m[2]])).toEqual([
      ['page0001.xhtml', 'Paper Moon'],
      ['page0002.xhtml', 'Chapter 2'],
      ['page0004.xhtml', 'Chapter 10']
    ])
    expect(await text('content.opf')).toContain('<dc:title>&lt;b&gt;&quot;紙&quot; &amp; 月亮&lt;/b&gt;</dc:title>')
    expect(await publishedLayout(epub)).toEqual({ vertical: false, fixed: true, rightToLeft: true })
    // the pictures stay in the comic's file
    expect(epub.byteLength).toBeLessThan(10_000)
  })
})
