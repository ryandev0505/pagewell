// Scanned pages in a folder, as comics are often kept. A folder of them that the reader drops
// on the library is put in a CBZ, as if they had zipped it, and that is added; the folder
// stays as it is.
import { mkdtemp, rm, stat } from 'fs/promises'
import { tmpdir } from 'os'
import { basename, join } from 'path'
import { COMIC_LIMITS, inPageOrder } from './comic'
import { ABOUT, COVER, fileNameFor, SHORT, UNZIP_FOLDER } from './zipped-books'
import { writeZip } from './zip'

/** A comic in a folder. */
export interface FolderComic {
  title: string
  /** where its pictures are */
  folder: string
  /** their names there, with the folders they are in (1話/001.jpg) */
  pictures: string[]
}

/** What a dropped folder holds beside books, by the names in it, each with its folders. */
export interface FolderPictures {
  pictures: string[]
  /** ComicInfo.xml, which says what the comic is */
  infos: string[]
  /** files that are no books, no pictures, nor what Windows and those who scan comics leave there */
  others: number
}

/** Folders that everything ends up in: the pictures there are no comic, and may be thousands. */
const EVERYTHING = /^([a-z]:[\\/]?|downloads?|desktop|documents|pictures|photos|camera roll|screenshots|dcim|onedrive|下載|下载|桌面|文件|文档|圖片|图片|相片|照片|螢幕擷取畫面|屏幕截图)$/i

/** Whether the pictures are what a folder is for. */
export const isOfPictures = (folder: string, { pictures, others }: FolderPictures): boolean =>
  pictures.length > 0 && others * 4 <= pictures.length && !EVERYTHING.test(basename(folder) || folder)

/**
 * Whether the texts in a folder of pictures are only words about them: a note or two, or a
 * translation of each page. Any other text is a book, and the pictures are what comes with it.
 */
export async function areNotes(folder: string, texts: string[], pictures: string[]): Promise<boolean> {
  const withoutExtension = (path: string): string => path.replace(/\.[^.\\/]*$/, '').toLowerCase()
  const pages = new Set(pictures.map((name) => withoutExtension(join(folder, name))))
  for (const path of texts) {
    if (ABOUT.test(basename(path).slice(0, -4)) || pages.has(withoutExtension(path))) continue
    if (texts.length > 2 || pictures.length < 5 || (await stat(path)).size >= SHORT) return false
  }
  return true
}

const NUMERALS = '〇零一二兩两三四五六七八九十廿卅百千'
const UNITS = '話话回章節节卷巻冊册集部期篇編编'
/** The number in a folder's name, what comes before it, and what it counts: 海賊王 第3卷, 第十話, 卷一, Vol. 2, 03, 上冊. */
const NUMBER = new RegExp(`^(.*?)(?:第\\s*)?(?:\\p{Nd}+|[${NUMERALS}]+(?=\\s*[${UNITS}])|(?<=[第卷])[${NUMERALS}]+|[上中下](?=[${UNITS}]?$))\\s*([${UNITS}]?)`, 'u')
const VOLUME = /^[卷巻冊册]$|卷$|(?<![a-z])(v|vol|volume|book)[. _-]*$/i
const CHAPTER = /^[話话回章節节]$|(?<![a-z])(c|ch|chap|chapter|ep|episode)[. _-]*$/i
/** What comes with chapters, with no number of its own. */
const EXTRA = /^(番外|特典|特別|特别|外傳|外传|正篇|本篇|彩頁|彩页|封面|附錄|附录|extras?|omake|covers?)/i
/** Pages a chapter hasn't, and a volume has. */
const PAGES_OF_A_VOLUME = 100

/**
 * The comics in a folder of pictures. Folders in it may be the chapters of one comic (第1話,
 * 第2話), its volumes, each a book of its own (第1卷, or 01 with as many pages as a volume), or
 * comics that have nothing to do with each other (海賊王, 火影忍者).
 */
export function comicsIn(folder: string, pictures: string[], title = basename(folder)): FolderComic[] {
  const one = [{ title, folder, pictures }]
  const inside = new Map<string, string[]>()
  for (const name of pictures) {
    const cut = name.indexOf('/')
    if (cut < 0) {
      if (!COVER.test(name)) return one
      continue
    }
    const sub = name.slice(0, cut)
    const names = inside.get(sub)
    if (names) names.push(name.slice(cut + 1))
    else inside.set(sub, [name.slice(cut + 1)])
  }
  if (inside.size < 2) return one
  const subs = inPageOrder([...inside.keys()], (sub) => sub)
  const numbers = subs.map((sub) => NUMBER.exec(sub)).filter((found) => found !== null)
  const before = numbers.map((found) => found[1].trim().toLowerCase())
  const alike = Math.max(0, ...before.map((words) => before.filter((other) => other === words).length))
  const counted = numbers.some((found) => !found[1].trim() && found[2])
  if (alike * 2 <= subs.length && !counted && !subs.some((sub) => EXTRA.test(sub))) {
    return subs.flatMap((sub) => comicsIn(join(folder, sub), inside.get(sub)!))
  }
  const says = (kind: RegExp): boolean => numbers.some((found) => kind.test(found[2]) || kind.test(found[1]))
  if (says(CHAPTER) || !(says(VOLUME) || pictures.length / subs.length >= PAGES_OF_A_VOLUME)) return one
  return subs.map((sub) => ({
    // (第1卷 says nothing by itself)
    title: NUMBER.exec(sub)?.[1].trim().replace(VOLUME, '') ? sub : `${title} ${sub}`,
    folder: join(folder, sub),
    pictures: inside.get(sub)!
  }))
}

/**
 * A folder's comic in a CBZ of its own, until `remove`; or null when it has more, or larger,
 * pictures than a comic may. The same pictures make the same file, so that a folder dropped
 * again is known.
 */
export async function zipComic(comic: FolderComic, infos: string[] = []): Promise<{ path: string; remove: () => Promise<void> } | null> {
  const names = [...infos, ...inPageOrder(comic.pictures, (name) => name)]
  if (names.length > COMIC_LIMITS.entries) return null
  let total = 0
  for (const name of names) total += (await stat(join(comic.folder, name))).size
  if (total > COMIC_LIMITS.total) return null
  const temp = await mkdtemp(join(tmpdir(), UNZIP_FOLDER))
  const remove = (): Promise<void> => rm(temp, { recursive: true, force: true, maxRetries: 3 }).catch((err) => console.warn('Could not remove', temp, err))
  try {
    const path = join(temp, fileNameFor(`${comic.title}.cbz`))
    await writeZip(path, names.map((name) => ({ name, file: join(comic.folder, name) })), { date: new Date(1980, 0, 1) })
    return { path, remove }
  } catch (err) {
    await remove()
    throw err
  }
}
