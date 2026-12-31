import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join } from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { closeAllComics, comicContents } from '../src/main/comic'
import { areNotes, comicsBeside, type ComicPlan, fits, type Found, isOfPictures, planOf, plansOf, zipComic } from '../src/main/comic-folder'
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

/** Folders, each with this many pictures; '' is the folder itself. */
type Tree = Record<string, number>
const picturesOf = (tree: Tree): Found[] =>
  Object.entries(tree).flatMap(([folder, count]) => Array.from({ length: count }, (_, i) => ({ name: `${folder ? `${folder}/` : ''}${i + 1}.png`, size: 300_000 })))
const each = (names: string[], count: number): Tree => Object.fromEntries(names.map((name) => [name, count]))
const from = (first: number, last: number, name: (n: number) => string): string[] => Array.from({ length: last - first + 1 }, (_, i) => name(first + i))
const looksLike = ({ suggested, one, apart }: ComicPlan): string[] => (suggested === 'one' ? [one] : apart).map((comic) => comic.title)

describe('the comics in folders of pictures', () => {
  const titles = (folder: string, tree: Tree): string[] => looksLike(planOf(`D:\\${folder}`, picturesOf(tree)))

  it('look like one, with the folders for its chapters', () => {
    for (const chapters of [
      from(1, 30, (n) => `第${n}話`),
      from(1, 30, (n) => `第${n}話 冒險${n}`),
      ['第一章', '第二章', '第三章'],
      from(1, 30, (n) => String(n).padStart(3, '0')),
      from(1, 30, (n) => `${n} 標題`),
      from(1, 30, (n) => `Chapter ${n}`),
      from(1, 30, (n) => `Vol.${Math.ceil(n / 10)} Ch.${n} - Title`),
      from(1, 30, (n) => `v0${Math.ceil(n / 10)}c${n}`),
      from(1, 30, (n) => `第${Math.ceil(n / 10)}卷 第${n}話`),
      from(1, 30, (n) => `Group${n % 3}_Chapter ${n}`),
      from(1, 30, (n) => `海賊王 第${n}話`),
      ['第1話', '第2話', '番外篇', '特典'],
      ['正篇', '番外篇']
    ]) {
      expect([chapters[0], titles('海賊王', each(chapters, 20))]).toEqual([chapters[0], ['海賊王']])
    }
    // (nothing to ask when they are all in one folder, however deep)
    const deep = planOf('D:\\新增資料夾', picturesOf({ '海賊王/images': 20 }))
    expect([deep.plain, deep.one.title, deep.one.folder]).toEqual([true, '海賊王', 'D:\\新增資料夾\\海賊王\\images'])
    const extras = planOf('D:\\海賊王', picturesOf({ '': 20, 特典: 4 }))
    expect([extras.plain, extras.apart]).toEqual([true, [extras.one]])
    // too long for one book: in as few as can be read
    for (const pages of [18, 20, 25]) {
      const long = planOf('D:\\海賊王', picturesOf(each(from(1, 1000, (n) => `第${n}話`), pages)))
      expect([fits(long.one), long.suggested, long.apart.every(fits), long.apart.length]).toEqual([false, 'apart', true, Math.ceil((1000 * pages) / 9999)])
    }
    expect(titles('海賊王', each(from(1, 1000, (n) => `第${n}話`), 18))).toEqual(['海賊王 第1話–第555話', '海賊王 第556話–第1000話'])
  })

  it('look like its volumes, each a book', () => {
    for (const [volumes, title, pages] of [
      [from(1, 10, (n) => `第${n}卷`), '海賊王 第1卷', 190],
      [['卷一', '卷二'], '海賊王 卷一', 190],
      [['上冊', '下冊'], '海賊王 上冊', 190],
      [from(1, 10, (n) => `Vol.${n}`), '海賊王 Vol.1', 190],
      [from(1, 10, (n) => `One Piece v0${n} (Digital)`), 'One Piece v01 (Digital)', 190],
      // (numbered only: as many pages as a volume has)
      [from(1, 10, (n) => String(n).padStart(2, '0')), '海賊王 01', 190],
      [from(1, 10, (n) => `第${n}集`), '海賊王 第1集', 190],
      [['001-100', '101-200'], '海賊王 001-100', 2000],
      // (a number in the title is not the volume's)
      [from(1, 10, (n) => `20世紀少年 第${n}卷`), '20世紀少年 第1卷', 95],
      [from(1, 10, (n) => `2024年${n}號`), '海賊王 2024年1號', 450]
    ] as [string[], string, number][]) {
      const found = titles('海賊王', each(volumes, pages))
      expect([found.length, found[0]]).toEqual([volumes.length, title])
    }
    // a series that goes on: its volumes, and the chapters since
    expect(titles('海賊王', { ...each(['第1卷', '第2卷'], 190), ...each(['第11話', '第12話'], 20) })).toEqual(['海賊王 第1卷', '海賊王 第2卷', '海賊王 第11話–第12話'])
    expect(titles('海賊王', { ...each(['單行本/第1卷', '單行本/第2卷'], 190), ...each(['番外/第1話', '番外/第2話'], 20) })).toEqual(['海賊王 番外', '海賊王 單行本 第1卷', '海賊王 單行本 第2卷'].sort((a, b) => Number(b.includes('單')) - Number(a.includes('單'))))
    expect(titles('JOJO', each(['第1部/第1卷', '第1部/第2卷', '第2部/第3卷', '第2部/第4卷'], 190))).toEqual(['JOJO 第1部 第1卷', 'JOJO 第1部 第2卷', 'JOJO 第2部 第3卷', 'JOJO 第2部 第4卷'])
    // a volume keeps its chapters; a page that ended up beside the volumes is none
    expect(titles('海賊王', { ...each(['第1卷/第1話', '第1卷/第2話', '第2卷/第3話'], 60), '': 1 })).toEqual(['海賊王 第1卷', '海賊王 第2卷'])
  })

  it('look like comics of their own when they have nothing to do with each other', () => {
    const sorted = (folder: string, tree: Tree): string[] => titles(folder, tree).sort()
    expect(sorted('漫畫', { ...each(['海賊王/第1話', '海賊王/第2話', '火影忍者'], 20), ...each(['一拳超人/第1卷', '一拳超人/第2卷'], 190) })).toEqual(['一拳超人 第1卷', '一拳超人 第2卷', '海賊王', '火影忍者'].sort())
    expect(sorted('漫畫', { ...each(from(1, 10, (n) => `海賊王 第${n}話`), 20), ...each(from(1, 5, (n) => `火影忍者 第${n}話`), 20) })).toEqual(['海賊王', '火影忍者'].sort())
    for (const [works, pages] of [
      [['(C97) [社] 山', '(C98) [社] 川', '(C97) [社] 草'], 30],
      [['2481000', '2481037', '2481111'], 30],
      [['2024-01-10 山', '2024-02-11 川'], 30],
      [['Akira', 'Cover Girl', 'Extra Work'], 40],
      [['一期一會', '特別的你', '海賊王'], 200],
      [['01 海賊王', '02 火影忍者'], 600]
    ] as [string[], number][]) {
      expect(sorted('漫畫', each(works, pages))).toEqual([...works].sort())
    }
  })

  it('dropped together are looked at as the folder they came from', () => {
    const drop = (place: string, tree: Tree): ComicPlan[] => plansOf(Object.entries(tree).map(([name, count]) => ({ folder: `${place}\\${name}`, pictures: picturesOf({ '': count }) })))
    const [chapters] = drop('D:\\鬼滅之刃', each(['第1話', '第2話'], 20))
    expect([chapters.plain, looksLike(chapters)]).toEqual([false, ['鬼滅之刃']])
    // three comics are three comics
    const [three] = drop('D:\\漫畫', each(['甲', '乙', '丙'], 20))
    expect([three.plain, looksLike(three).sort()]).toEqual([true, ['甲', '乙', '丙'].sort()])
    // (a folder everything ends up in gives no title)
    expect(looksLike(drop('C:\\Users\\me\\Downloads', each(['第1卷', '第2卷'], 190))[0])).toEqual(['第1卷', '第2卷'])
    expect(drop('C:\\Users\\me\\Downloads', each(['第1話', '第2話'], 20))[0].one.title).toBe('第1話')
    expect(plansOf([{ folder: 'D:\\a\\甲', pictures: picturesOf({ '': 3 }) }, { folder: 'E:\\乙', pictures: picturesOf({ '': 3 }) }]).map(looksLike)).toEqual([['甲'], ['乙']])
  })

  it('are looked for only in a folder that is for pictures', () => {
    expect([isOfPictures('D:\\漫畫\\海賊王', 30, 0), isOfPictures('D:\\海賊王', 30, 2), isOfPictures('D:\\海賊王', 1, 0)]).toEqual([true, true, true])
    // a folder everything ends up in, a drive, a program's or a project's folder, none at all
    for (const folder of ['C:\\Users\\me\\Downloads', 'C:\\Users\\me\\OneDrive\\圖片', 'E:\\', 'E:\\DCIM', '\\\\NAS\\photo', 'D:\\手機照片']) expect([folder, isOfPictures(folder, 900, 0)]).toEqual([folder, false])
    expect([isOfPictures('D:\\game', 30, 30), isOfPictures('D:\\文章', 1, 1), isOfPictures('D:\\novels', 0, 0)]).toEqual([false, false, false])
  })

  it('have notes beside them, where the texts are no books', () => {
    const notes = (texts: Record<string, number>, tree: Tree): boolean => areNotes(Object.entries(texts).map(([name, size]) => ({ name, size })), picturesOf(tree))
    expect(notes({}, { '': 1 })).toBe(true)
    expect(notes({ '說明.txt': 900, '更多漫畫.txt': 100 }, { '': 30 })).toBe(true)
    expect(notes({ '第1話/更多漫畫.txt': 100, '第2話/更多漫畫.txt': 100, '第3話/更多漫畫.txt': 100 }, each(['第1話', '第2話', '第3話'], 20))).toBe(true)
    expect(notes(Object.fromEntries(from(1, 20, (n) => `${n}.txt`).map((name) => [name, 300])), { '': 20 })).toBe(true)
    // a novel with a cover of its name, its chapters with a picture each, one about 說明
    expect(notes({ '三體.txt': 900_000 }, { '': 1 })).toBe(false)
    expect(notes(Object.fromEntries(from(1, 12, (n) => `${n}.txt`).map((name) => [name, 9000])), { '': 12 })).toBe(false)
    expect(notes({ '相對論說明.txt': 300_000 }, { '': 30 })).toBe(false)
    // a short one with a folder of photos beside it; a story with drawings; poems
    expect(notes({ '微小說.txt': 3000 }, { 照片: 30 })).toBe(true)
    expect(notes({ '小說/微小說.txt': 3000 }, { 照片: 30 })).toBe(false)
    expect(notes({ '短篇.txt': 3800 }, { '': 6 })).toBe(false)
    expect(notes({ 'a.txt': 20, 'b.txt': 20 }, { '': 5 })).toBe(false)
  })
})

describe('the comics beside the books of a folder', () => {
  const beside = (books: string[], tree: Tree): string[] => comicsBeside(books, picturesOf(tree).map(({ name }) => name))

  it('are the outermost folders with a comic’s worth of pages and no book in them', () => {
    expect(beside(['設定集.pdf'], { '死神/第1話': 15, '死神/第2話': 15, 火影忍者: 30 })).toEqual(['死神', '火影忍者'])
    // (volumes beside a book in a folder with them are told apart)
    expect(beside(['死神/設定集.pdf'], { '死神/第1卷': 180, '死神/第2卷': 180 })).toEqual(['死神/第1卷', '死神/第2卷'])
  })

  it('are not covers, a few illustrations, or the pictures that lie with a book', () => {
    expect(beside(['作者/書一/書一.epub', '作者/書二/書二.epub'], { '作者/書一': 1, '作者/書二': 1 })).toEqual([])
    expect(beside(['夜行.txt'], { 插圖: 6 })).toEqual([])
    expect(beside(['掃描.pdf'], { '': 200 })).toEqual([])
    expect(beside(['書/書.epub'], { 書: 200 })).toEqual([])
    // a novel's pictures, photographs, and the covers of books that could not be read
    expect(beside(['夜行.html.txt'], { images: 40, 插圖: 40, 'backup/Photos': 40 }).filter((folder) => folder !== 'backup')).toEqual([])
    expect(comicsBeside(['a.epub'], from(1, 30, (n) => `作者/書${n}/cover.jpg`))).toEqual([])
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
    put('海賊王/第1話/ComicInfo.xml', '<ComicInfo><Title>第一話</Title></ComicInfo>')
    put('海賊王/Thumbs.db')
    put('海賊王/漢化說明.txt', '請支持正版')
    const before = readdirSync(join(dir, '海賊王'), { recursive: true }).map((name) => [name, statSync(join(dir, '海賊王', String(name))).mtimeMs])
    // (there are folders in it: the reader says what they are)
    const { question, ...first } = await store.importFiles([join(dir, '海賊王')])
    expect(first).toMatchObject({ added: [], duplicates: [], rejected: [] })
    expect(question).toEqual({ folders: [join(dir, '海賊王')], names: ['海賊王'], pictures: 4, bytes: 4 * page(0).length, apart: ['海賊王 第1話', '海賊王 第2話'], one: true, suggested: 'one' })
    const { added, rejected } = await store.importFiles(question!.folders, 'one')
    expect(rejected).toEqual([])
    expect(added.map((b) => [b.title, b.format, b.originalPath])).toEqual([['海賊王', 'comic', join(dir, '海賊王')]])
    const { pages: found, comicInfo } = await comicContents(join(dir, 'library', 'books', added[0].fileName))
    expect(found.map((p) => [p.width, p.folder])).toEqual([[100, '第1話'], [101, '第1話'], [102, '第1話'], [103, '第2話']])
    expect(comicInfo).toContain('尾田')
    // the folder is as it was, and nothing is left behind
    expect(readdirSync(join(dir, '海賊王'), { recursive: true }).map((name) => [name, statSync(join(dir, '海賊王', String(name))).mtimeMs])).toEqual(before)
    expect(readdirSync(join(dir, 'temp'))).toEqual([])
    const again = await store.importFiles([join(dir, '海賊王')], 'one')
    expect([again.added.length, again.duplicates.map((b) => b.title)]).toEqual([0, ['海賊王']])
    expect((await store.importFiles([join(dir, '海賊王')], 'apart')).added.map((b) => b.title)).toEqual(['海賊王 第1話', '海賊王 第2話'])
  })

  it('may hold several comics', async () => {
    for (const name of ['一拳超人', '火影忍者']) for (const n of [1, 2]) put(`漫畫/${name}/${n}.png`, page(n + name.length))
    put('漫畫/火影忍者/ComicInfo.xml', '<ComicInfo/>')
    const { added, duplicates } = await store.importFiles([join(dir, '漫畫')], 'apart')
    expect([...added, ...duplicates].map((b) => [b.title, b.originalPath]).sort()).toEqual(['一拳超人', '火影忍者'].map((name) => [name, join(dir, '漫畫', name)]))
  })

  it('is asked about before gigabytes are copied, other files being added meanwhile', async () => {
    put('相機備份/1.png', page(1))
    truncateSync(join(dir, '相機備份', '1.png'), 600 * 1024 * 1024)
    put('夜行.txt', '他推開門')
    const { added, question } = await store.importFiles([join(dir, '相機備份'), join(dir, '夜行.txt')])
    expect(added.map((b) => b.title)).toEqual(['夜行'])
    expect(question).toEqual({ folders: [join(dir, '相機備份')], names: ['相機備份'], pictures: 1, bytes: 600 * 1024 * 1024, apart: ['相機備份'], one: false, suggested: 'apart' })
  })

  it('from several places, each is what it looks like; one that is gone by the answer says so', async () => {
    for (const n of [1, 2]) for (const m of [1, 2]) {
      put(`甲/海賊王/第${n}話/${m}.png`, page(n * 10 + m))
      put(`乙/死神/第${n}卷/${m}.png`, page(n * 10 + m + 5))
    }
    put('丙/貓/1.png', page(1))
    const dropped = ['甲\\海賊王', '乙\\死神', '丙\\貓'].map((name) => join(dir, name))
    const { question } = await store.importFiles(dropped)
    expect(question).toMatchObject({ names: ['海賊王', '死神', '貓'], apart: ['海賊王', '死神 第1卷', '死神 第2卷', '貓'], one: false, suggested: 'apart' })
    rmSync(join(dir, '丙'), { recursive: true })
    const { added, reasons } = await store.importFiles(question!.folders, 'apart')
    expect(added.map((b) => b.title)).toEqual(['海賊王', '死神 第1卷', '死神 第2卷'])
    expect(reasons).toEqual({ [dropped[2]]: 'unreadable' })
  })

  it('has its books added, not the pictures beside them', async () => {
    put('小說/夜行.txt', '他推開門，外面下著雨。'.repeat(500))
    for (const n of [1, 2, 3, 4, 5, 6]) put(`小說/插圖/${n}.png`, page(n))
    put('三體/三體.txt', '紅岸基地。'.repeat(2000))
    put('三體/三體.png', page(9))
    put('詩/a.txt', '床前明月光')
    put('詩/b.txt', '疑是地上霜')
    put('詩/月.png', page(1))
    const { added, rejected } = await store.importFiles(['小說', '三體', '詩'].map((name) => join(dir, name)))
    expect(rejected).toEqual([])
    expect(added.map((b) => `${b.title}.${b.format}`).sort()).toEqual(['a.txt', 'b.txt', '三體.txt', '夜行.txt'])
  })

  it('says which comics beside its books were not added', async () => {
    put('收藏/設定集.txt', '紅岸基地。'.repeat(2000))
    for (let n = 0; n < 24; n++) put(`收藏/死神/${n}.png`, page(n))
    const { added, reasons, question } = await store.importFiles([join(dir, '收藏')])
    expect([added.map((b) => b.title), reasons, question]).toEqual([['設定集'], { [join(dir, '收藏', '死神')]: 'comicBeside' }, undefined])
    // ...which are, dropped by themselves, as it says
    expect((await store.importFiles([join(dir, '收藏', '死神')])).added.map((b) => b.title)).toEqual(['死神'])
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
    for (const time of ['2026-12-31', '2027-01-01']) {
      vi.useFakeTimers({ toFake: ['Date'], now: new Date(time) })
      const zip = await zipComic({ title: 'a: b?', folder: join(dir, 'a'), pictures: [{ name: '1.png', size: 33 }] })
      zips.push(readFileSync(zip.path))
      expect(zip.path).toMatch(/[\\/]a b\.cbz$/)
      await zip.remove()
    }
    vi.useRealTimers()
    expect(zips[0].equals(zips[1])).toBe(true)
    await expect(zipComic({ title: 'a', folder: join(dir, 'a'), pictures: [{ name: 'gone.png', size: 1 }] })).rejects.toThrow()
    expect(readdirSync(join(dir, 'temp'))).toEqual([])
  })
})
