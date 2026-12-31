import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { closeAllComics, comicContents } from '../src/main/comic'
import { comicsIn, isOfPictures, zipComic } from '../src/main/comic-folder'
import { LibraryStore } from '../src/main/library-store'

/** A picture's header, which is all that is read of it here. */
function png(width: number, height: number): Buffer {
  const b = Buffer.alloc(33)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b)
  b.writeUInt32BE(13, 8)
  b.write('IHDR', 12, 'latin1')
  b.writeUInt32BE(width, 16)
  b.writeUInt32BE(height, 20)
  return b
}

const pages = (folder: string, count = 3): string[] => Array.from({ length: count }, (_, i) => `${folder ? `${folder}/` : ''}${i + 1}.png`)

describe('the comics in a folder of pictures', () => {
  const titles = (...folders: (string | [string, number])[]): string[] =>
    comicsIn('C:\\漫畫\\海賊王', folders.flatMap((f) => (typeof f === 'string' ? pages(f) : pages(...f)))).map((c) => `${c.title}: ${c.pictures.length}`)

  it('is one, with the folders in it for its chapters', () => {
    expect(titles('')).toEqual(['海賊王: 3'])
    expect(titles('images')).toEqual(['海賊王: 3'])
    for (const chapters of [
      ['第1話', '第2話', '第10話'],
      ['第1話 羅馬和平', '第2話 女劍士', '番外'],
      ['第一章', '第二章'],
      ['第1話', '特典'],
      ['01', '02', '03'],
      ['ch1', 'ch2'],
      ['Chapter 1 Romance Dawn', 'Chapter 2'],
      ['海賊王 001', '海賊王 002'],
      ['正篇', '番外篇']
    ]) {
      expect([chapters, titles(...chapters)]).toEqual([chapters, [`海賊王: ${chapters.length * 3}`]])
    }
    // (chapters, however long)
    expect(titles(['第1話', 150], ['第2話', 150])).toEqual(['海賊王: 300'])
    // (pages beside the folders)
    expect(titles('', '海賊王', '火影忍者')).toEqual(['海賊王: 9'])
  })

  it('are its volumes, each a book', () => {
    expect(titles('第1卷', '第2卷', '第10卷')).toEqual(['海賊王 第1卷: 3', '海賊王 第2卷: 3', '海賊王 第10卷: 3'])
    expect(titles('海賊王 上冊', '海賊王 下冊')).toEqual(['海賊王 上冊: 3', '海賊王 下冊: 3'])
    expect(titles('卷一', '卷二')).toEqual(['海賊王 卷一: 3', '海賊王 卷二: 3'])
    expect(titles('Vol.1', 'Vol.2')).toEqual(['海賊王 Vol.1: 3', '海賊王 Vol.2: 3'])
    expect(titles('v01', 'v02')).toEqual(['海賊王 v01: 3', '海賊王 v02: 3'])
    // (numbered only, with as many pages as a volume has)
    expect(titles(['01', 190], ['02', 210])).toEqual(['海賊王 01: 190', '海賊王 02: 210'])
    // a volume's own chapters stay in it
    expect(comicsIn('C:\\海賊王', [...pages('第1卷/第1話'), ...pages('第1卷/第2話'), ...pages('第2卷/第3話')]).map((c) => [c.folder, c.pictures.length])).toEqual([
      ['C:\\海賊王\\第1卷', 6],
      ['C:\\海賊王\\第2卷', 3]
    ])
  })

  it('are comics of their own when they have nothing to do with each other', () => {
    const all = comicsIn('C:\\漫畫', [...pages('海賊王/第1話'), ...pages('海賊王/第2話'), ...pages('火影忍者'), ...pages('一拳超人/第1卷'), ...pages('一拳超人/第2卷'), 'cover.jpg'])
    expect(all.map((c) => `${c.title}: ${c.pictures.length}`)).toEqual(['一拳超人 第1卷: 3', '一拳超人 第2卷: 3', '火影忍者: 3', '海賊王: 6'].sort((a, b) => all.findIndex((c) => a.startsWith(c.title)) - all.findIndex((c) => b.startsWith(c.title))))
    expect(all.find((c) => c.title === '海賊王')?.folder).toBe('C:\\漫畫\\海賊王')
    expect(comicsIn('C:\\漫畫', [...pages('海賊王 1-10'), ...pages('火影忍者 1-72')]).map((c) => c.title).sort()).toEqual(['海賊王 1-10', '火影忍者 1-72'].sort())
  })

  it('are looked for only in a folder that is for pictures', () => {
    const of = (folder: string, pictures: number, others = 0): boolean => isOfPictures(folder, { pictures: pages('', pictures), infos: [], others })
    expect([of('D:\\漫畫\\海賊王', 30), of('D:\\漫畫\\海賊王', 30, 2), of('D:\\海賊王', 1)]).toEqual([true, true, true])
    // a folder everything ends up in, a drive, a program's or a project's folder, none at all
    for (const folder of ['C:\\Users\\me\\Downloads', 'C:\\Users\\me\\OneDrive\\圖片', 'E:\\', 'E:\\DCIM']) expect([folder, of(folder, 900)]).toEqual([folder, false])
    expect([of('D:\\game', 30, 30), of('D:\\文章', 1, 1), of('D:\\novels', 0)]).toEqual([false, false, false])
  })
})

describe('a folder of pictures dropped on the library', () => {
  let dir: string
  let store: LibraryStore
  const { TEMP, TMP, TMPDIR } = process.env
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'pagewell-pictures-'))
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
  const put = (name: string, data: Buffer | string = 'x'): void => {
    mkdirSync(dirname(join(dir, name)), { recursive: true })
    writeFileSync(join(dir, name), data)
  }
  const page = (n: number): Buffer => png(100 + n, 200)

  it('is added as a comic, its pages in order, and is known when it comes again', async () => {
    for (const [i, name] of ['第1話/1.png', '第1話/2.png', '第1話/10.png', '第2話/1.png'].entries()) put(`海賊王/${name}`, page(i))
    put('海賊王/ComicInfo.xml', '<ComicInfo><Writer>尾田</Writer></ComicInfo>')
    put('海賊王/Thumbs.db')
    put('海賊王/漢化說明.txt', '請支持正版')
    const before = readdirSync(join(dir, '海賊王'), { recursive: true }).map((name) => [name, statSync(join(dir, '海賊王', String(name))).mtimeMs])
    const { added, rejected } = await store.importFiles([join(dir, '海賊王')])
    expect(rejected).toEqual([])
    expect(added.map((b) => [b.title, b.format, b.originalPath])).toEqual([['海賊王', 'comic', join(dir, '海賊王')]])
    const { pages: found, comicInfo } = await comicContents(join(dir, 'library', 'books', added[0].fileName))
    expect(found.map((p) => [p.width, p.folder])).toEqual([[100, '第1話'], [101, '第1話'], [102, '第1話'], [103, '第2話']])
    expect(comicInfo).toContain('尾田')
    // the folder is as it was, and nothing is left behind
    expect(readdirSync(join(dir, '海賊王'), { recursive: true }).map((name) => [name, statSync(join(dir, '海賊王', String(name))).mtimeMs])).toEqual(before)
    expect(readdirSync(join(dir, 'temp'))).toEqual([])
    await new Promise((resolve) => setTimeout(resolve, 2100))
    const again = await store.importFiles([join(dir, '海賊王')])
    expect([again.added.length, again.duplicates.map((b) => b.title)]).toEqual([0, ['海賊王']])
  })

  it('may hold several comics', async () => {
    for (const name of ['一拳超人', '火影忍者']) for (const n of [1, 2]) put(`漫畫/${name}/${n}.png`, page(n + name.length))
    put('漫畫/火影忍者/ComicInfo.xml', '<ComicInfo/>')
    const { added, duplicates } = await store.importFiles([join(dir, '漫畫')])
    expect([...added, ...duplicates].map((b) => [b.title, b.originalPath]).sort()).toEqual(['一拳超人', '火影忍者'].map((name) => [name, join(dir, '漫畫', name)]))
  })

  it('has its books added, not the pictures beside them', async () => {
    put('小說/夜行.txt', '他推開門，外面下著雨。'.repeat(500))
    for (const n of [1, 2, 3, 4, 5, 6]) put(`小說/插圖/${n}.png`, page(n))
    put('詩/a.txt', '床前明月光')
    put('詩/b.txt', '疑是地上霜')
    put('詩/月.png', page(1))
    const { added, rejected } = await store.importFiles([join(dir, '小說'), join(dir, '詩')])
    expect(rejected).toEqual([])
    expect(added.map((b) => `${b.title}.${b.format}`).sort()).toEqual(['a.txt', 'b.txt', '夜行.txt'])
  })

  it('says why, when its pictures are no comic or can’t be read', async () => {
    put('Downloads/1.png', page(1))
    put('mixed/1.png', page(1))
    put('mixed/a.docx')
    put('fake/1.png', 'this is no picture')
    const [downloads, mixed, fake] = ['Downloads', 'mixed', 'fake'].map((name) => join(dir, name))
    const { added, reasons } = await store.importFiles([downloads, mixed, fake])
    expect(reasons).toEqual({ [downloads]: 'pictureFolder', [mixed]: 'pictureFolder' })
    // (a picture that can't be shown says so on its page, as in a CBZ)
    expect(added.map((b) => b.title)).toEqual(['fake'])
    expect(readdirSync(join(dir, 'temp'))).toEqual([])
  })

  it('is put in a file that depends on its pictures alone', async () => {
    put('a/1.png', page(1))
    const zips = []
    for (let i = 0; i < 2; i++) {
      const zip = await zipComic({ title: 'a: b?', folder: join(dir, 'a'), pictures: ['1.png'] })
      zips.push(readFileSync(zip!.path))
      expect(zip!.path).toMatch(/[\\/]a b\.cbz$/)
      await zip!.remove()
    }
    expect(zips[0].equals(zips[1])).toBe(true)
    expect(await zipComic({ title: 'a', folder: join(dir, 'a'), pictures: Array.from({ length: 10_001 }, () => '1.png') })).toBeNull()
    await expect(zipComic({ title: 'a', folder: join(dir, 'a'), pictures: ['gone.png'] })).rejects.toThrow()
    expect(readdirSync(join(dir, 'temp'))).toEqual([])
  })
})
