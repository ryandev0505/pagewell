// Scanned pages in folders, as comics are often kept. Folders of them that the reader drops on
// the library are put in CBZs, as if they had zipped them, and those are added; the folders
// stay as they are. Which folders are chapters, volumes or comics of their own can only be
// guessed from their names and how much they hold: the reader is asked, with the guess for
// the answer (planOf, and PictureQuestion in types.ts).
import { rm } from 'fs/promises'
import { basename, dirname, join, relative } from 'path'
import { COMIC_LIMITS, inPageOrder } from './comic'
import { ABOUT, COVER, fileNameFor, newUnzipFolder, SHORT } from './zipped-books'
import { writeZip } from './zip'

/** A file in a folder, by its name with the folders it is in (第1話/001.jpg). */
export interface Found {
  name: string
  size: number
}

/** A comic in a folder: its pictures, named from there. */
export interface FolderComic {
  title: string
  folder: string
  pictures: Found[]
}

/** What the pictures of a folder can be: books apart, or one with the folders for its chapters. */
export interface ComicPlan {
  apart: FolderComic[]
  one: FolderComic
  /** which of them it looks like */
  suggested: 'apart' | 'one'
  /** nothing to ask about: one book, whichever way */
  plain: boolean
}

/** Folders that everything ends up in: the pictures there are no comic, and may be thousands. */
const EVERYTHING =
  /^([a-z]:[\\/]?|downloads?|desktop|documents|pictures|photos?|my pictures|camera( roll)?|screenshots|dcim|onedrive.*|dropbox|icloud.*|下載|下载|桌面|文件|文档|圖片|图片|我的圖片|我的图片|相片|照片|我的照片|手機照片|手机照片|相簿|相册|相機|相机|螢幕擷取畫面|截圖|截图|屏幕截图)$/i
const holdsEverything = (folder: string): boolean => EVERYTHING.test(basename(folder) || folder)

/** Whether the pictures are what a folder is for, by how many other files it has. */
export const isOfPictures = (folder: string, pictures: number, others: number): boolean => pictures > 0 && others * 4 <= pictures && !holdsEverything(folder)

/** Folders of a book's own pictures, beside it. */
const OF_A_BOOK = /^(images?|covers?|illustrations?|figures?|插圖|插图|配圖|配图|封面)$/i

/** With as many pages as this, a comic is there, and a text beside it may be about it. */
const PAGES_OF_A_COMIC = 20

/**
 * The folders beside a folder's books that look like comics, which are not added with them: each
 * has a comic's worth of pictures, and no book in it. (Pictures right beside a book come with it,
 * and so do those of a folder that is called images.)
 */
export function comicsBeside(books: string[], pictures: string[]): string[] {
  const foldersOf = (name: string): string[] => name.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'))
  const withBooks = new Set(books.flatMap(foldersOf))
  const pages = new Map<string, number>()
  for (const name of pictures) {
    if (COVER.test(basename(name))) continue
    const outermost = foldersOf(name).find((folder) => !withBooks.has(folder))
    if (outermost) pages.set(outermost, (pages.get(outermost) ?? 0) + 1)
  }
  return [...pages].filter(([folder, count]) => count >= PAGES_OF_A_COMIC && !holdsEverything(folder) && !OF_A_BOOK.test(basename(folder))).map(([folder]) => folder)
}

/**
 * Whether the texts in a folder of pictures are only words about them: a note or two, or a
 * translation of each page. Any other text is a book, and the pictures are what comes with it.
 */
export function areNotes(texts: Found[], pictures: Found[]): boolean {
  if (!texts.length) return true
  const withoutExtension = (name: string): string => name.replace(/\.[^./]*$/, '').toLowerCase()
  const pages = new Set(pictures.map(({ name }) => withoutExtension(name)))
  const folders = new Set(pictures.flatMap(({ name }) => name.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'))))
  const others = new Set<string>()
  for (const { name, size } of texts) {
    const folder = dirname(name)
    if (size >= SHORT || (folder !== '.' && !folders.has(folder))) return false
    if (!ABOUT.test(basename(name).slice(0, -4)) && !pages.has(withoutExtension(name))) others.add(basename(name))
  }
  // (the same note in each of its folders is one)
  return pictures.length >= (others.size ? PAGES_OF_A_COMIC : 1) && others.size <= 2
}

const NUMERAL = '(?:\\p{Nd}+|[〇零一二兩两三四五六七八九十廿卅百千]+)'
const CHAPTER = new RegExp(`(?:第\\s*)?${NUMERAL}\\s*[話话回章節节]|(?<![a-z])(?:c|ch|chap|chapter|ep|episode)[. _-]*\\p{Nd}`, 'iu')
const VOLUME = new RegExp(`(?:第\\s*)?${NUMERAL}\\s*[卷巻冊册]|卷\\s*${NUMERAL}|(?<![a-z])(?:v|vol|volume|book)[. _-]*\\p{Nd}|[上中下](?:[卷巻冊册]|$)`, 'iu')
/** A number that stands by itself, or counts what may be a chapter or a volume: 海賊王 01, 第3集, 2024年1號. */
const NUMBER = new RegExp(`第\\s*${NUMERAL}\\s*[集部期號号篇編编]|(?<![\\p{L}\\p{Nd}])\\p{Nd}+(?:(?=[集部期號号年月])|(?![\\p{L}\\p{Nd}]))`, 'u')
/** Numbers that say nothing of an order: a day, a gallery's number. */
const NO_ORDER = /^\d{4}[-._ ]?\d{2}[-._ ]?\d{2}(?!\d)|^\d{6,}$/
/** The fair a fanzine was sold at, (C97), and the group that translated a chapter, Group_Chapter 1. */
const IN_FRONT = /^\(C\d+\)\s*|^[^_]+_(?=(?:vol|ch)[a-z]*[. ]*\d)/i
/** What comes with chapters, with no number of its own. */
const EXTRA = /^(番外|特典|特別|特别|外傳|外传|正|本|彩頁|彩页|封面|附錄|附录|extras?|omake|covers?)(篇|編|编)?[\s\d]*$/i
/** Names that say nothing of what is in a folder. */
const NAMELESS = /^(images?|imgs?|pics?|pictures|scans?|pages?|jpe?g|png|webp|圖|图|圖片|图片|漫畫|漫画|comics?|manga|新增資料夾.*|新建文件夹.*|new folder.*)$/i
/** Parts of a series kept beside each other, which don't say whose they are. */
const PART = /^(單行本|单行本|連載|连载|完全版|愛藏版|爱藏版|本傳|本传|正傳|正传|外傳|外传|雜誌|杂志)$/
/** Pages a chapter hasn't, and a volume has. */
const PAGES_OF_A_VOLUME = 100

interface Sub {
  sub: string
  pictures: Found[]
  kind: 'chapter' | 'volume' | 'number' | 'extra' | 'work'
  /** what comes before its number: 海賊王 in 海賊王 第3卷 */
  before: string
  /** it has words of its own after a number that counts nothing: 01 海賊王 */
  named: boolean
}

function subOf(sub: string, pictures: Found[]): Sub {
  const name = sub.replace(IN_FRONT, '')
  const [chapter, volume, number] = [CHAPTER, VOLUME, NUMBER].map((mark) => (NO_ORDER.test(name) ? null : mark.exec(name)))
  const kind = chapter ? 'chapter' : volume ? 'volume' : EXTRA.test(name) ? 'extra' : number ? 'number' : 'work'
  const at = chapter || volume ? Math.min(chapter?.index ?? Infinity, volume?.index ?? Infinity) : (number?.index ?? 0)
  return { sub, pictures, kind, before: name.slice(0, at).replace(/[\s._-]+$/, ''), named: kind === 'number' && /\p{L}{2}/u.test(name.slice(at + number![0].length)) }
}

const titleIn = (title: string, { sub, before, kind, named }: Sub): string => (before || named || (kind === 'work' && !PART.test(sub)) || !title ? sub : `${title} ${sub}`)

function grouped<T>(items: T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const group = groups.get(keyOf(item))
    if (group) group.push(item)
    else groups.set(keyOf(item), [item])
  }
  return groups
}

/** Cuts the chapters of a comic too long for one book in as few as it takes. */
function inBooks(title: string, folder: string, subs: Sub[], alone: boolean): FolderComic[] {
  const books: { subs: Sub[]; count: number; size: number }[] = []
  for (const sub of subs) {
    const size = sub.pictures.reduce((sum, p) => sum + p.size, 0)
    const last = books.at(-1)
    if (last && last.count + sub.pictures.length < COMIC_LIMITS.entries && last.size + size <= COMIC_LIMITS.total) {
      last.subs.push(sub)
      last.count += sub.pictures.length
      last.size += size
    } else books.push({ subs: [sub], count: sub.pictures.length, size })
  }
  return books.map((book) => ({
    title: alone && books.length === 1 ? title : `${title} ${book.subs[0].sub}${book.subs.length > 1 ? `–${book.subs.at(-1)!.sub}` : ''}`.trim(),
    folder,
    pictures: book.subs.flatMap(({ sub, pictures }) => pictures.map((p) => ({ ...p, name: `${sub}/${p.name}` })))
  }))
}

/**
 * What the pictures in a folder can be, and look like. `title`: the folder's, or what its name is
 * part of. `ofVolume`: that is a volume's, which the only chapter in it adds nothing to.
 */
export function planOf(folder: string, pictures: Found[], title = basename(folder), ofVolume = false): ComicPlan {
  const inside = new Map<string, Found[]>()
  let beside = 0
  for (const { name, size } of pictures) {
    const cut = name.indexOf('/')
    if (cut < 0) {
      if (!COVER.test(name)) beside++
      continue
    }
    const sub = name.slice(0, cut)
    if (!inside.has(sub)) inside.set(sub, [])
    inside.get(sub)!.push({ name: name.slice(cut + 1), size })
  }
  const one = { title, folder, pictures }
  // (a picture or two that ended up beside the folders are no pages)
  if (!inside.size || beside * PAGES_OF_A_COMIC > pictures.length) return { apart: [one], one, suggested: 'one', plain: true }
  const subs = inPageOrder([...inside.keys()], (sub) => sub).map((sub) => subOf(sub, inside.get(sub)!))
  if (subs.length === 1) {
    const [only] = subs
    const says = !NAMELESS.test(only.sub) && !(ofVolume && only.kind === 'chapter')
    return planOf(join(folder, only.sub), only.pictures, !says ? title : NAMELESS.test(title) ? only.sub : titleIn(title, only), ofVolume)
  }

  // folders that are only numbered are chapters when there are several, no longer than chapters are
  for (const some of grouped(subs.filter((sub) => sub.kind === 'number'), (sub) => sub.before).values()) {
    const pages = some.reduce((sum, sub) => sum + sub.pictures.length, 0) / some.length
    if (some.length > 1 && pages < PAGES_OF_A_VOLUME) for (const sub of some) sub.kind = 'chapter'
  }
  // (extras go with the chapters, or are all there is)
  const withExtras = subs.some((sub) => sub.kind === 'chapter' && !sub.before) || subs.every((sub) => sub.kind === 'extra')
  const isChapter = ({ kind }: Sub): boolean => kind === 'chapter' || (kind === 'extra' && withExtras)
  const apart = subs.filter((sub) => !isChapter(sub))
  // the chapters of each comic, by what their names begin with; those that begin with nothing are this folder's
  const chapters = grouped(subs.filter(isChapter), (sub) => (sub.kind === 'extra' ? '' : sub.before))
  const alone = !apart.length && chapters.size === 1
  const books = [
    ...apart.flatMap((sub) => {
      const plan = planOf(join(folder, sub.sub), sub.pictures, titleIn(title, sub), sub.kind === 'volume')
      return plan.suggested === 'one' ? [plan.one] : plan.apart
    }),
    ...[...chapters].flatMap(([before, some]) => inBooks(before && !alone ? before : title, folder, some, alone || !!before))
  ]
  if (books.length > 1) return { apart: books, one, suggested: 'apart', plain: false }
  return { apart: subs.map((sub) => ({ title: titleIn(title, sub), folder: join(folder, sub.sub), pictures: sub.pictures })), one, suggested: 'one', plain: false }
}

/** Folders of pictures dropped together, each with its pictures: those from one place are looked at as that place. */
export function plansOf(dropped: { folder: string; pictures: Found[] }[]): ComicPlan[] {
  return [...grouped(dropped, ({ folder }) => dirname(folder))].map(([place, some]) => {
    if (some.length === 1) return planOf(some[0].folder, some[0].pictures)
    const name = basename(place)
    const plan = planOf(
      place,
      some.flatMap(({ folder, pictures }) => pictures.map((p) => ({ ...p, name: `${basename(folder)}/${p.name}` }))),
      holdsEverything(place) || NAMELESS.test(name) ? '' : name
    )
    if (!plan.one.title) plan.one = { ...plan.one, title: basename(some[0].folder) }
    // (each of them is a book, as they were dropped: nothing to ask)
    const asDropped = plan.suggested === 'apart' && plan.apart.length === some.length && some.every(({ pictures }) => pictures.every((p) => !p.name.includes('/')))
    return { ...plan, plain: asDropped }
  })
}

/** Whether a comic can be read as one book; there is room for its ComicInfo.xml. */
export const fits = ({ pictures }: FolderComic): boolean => pictures.length < COMIC_LIMITS.entries && pictures.reduce((sum, p) => sum + p.size, 0) <= COMIC_LIMITS.total

/**
 * A folder's comic in a CBZ of its own, until `remove`; `info`: its ComicInfo.xml, which says
 * what it is. The same pictures make the same file, so that a folder dropped again is known.
 */
export async function zipComic({ title, folder, pictures }: FolderComic, info?: string): Promise<{ path: string; remove: () => Promise<void> }> {
  const names = [...(info ? [relative(folder, info)] : []), ...inPageOrder(pictures, (p) => p.name).map((p) => p.name)]
  const temp = await newUnzipFolder()
  const remove = (): Promise<void> => rm(temp, { recursive: true, force: true, maxRetries: 3 }).catch((err) => console.warn('Could not remove', temp, err))
  try {
    const path = join(temp, fileNameFor(`${title}.cbz`))
    await writeZip(path, names.map((name) => ({ name, file: join(folder, name) })), { date: new Date(1980, 0, 1) })
    return { path, remove }
  } catch (err) {
    await remove()
    throw err
  }
}
