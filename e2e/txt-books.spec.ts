// Plain-text novels: opened, read, and opened again after the app has learnt to read them better.
import { expect, Page, test } from '@playwright/test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { splitChapters } from '../src/renderer/src/lib/txt'
import type { BookData } from '../src/shared/types'
import { launchApp, Launched, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

let dir = ''
let ctx: Launched
/** the library, in a folder another PC shares */
let folder = ''
test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-e2e-txt-'))
  folder = join(dir, 'Pagewell Library')
  const profile = join(dir, 'profile')
  for (const made of [folder, profile]) mkdirSync(made)
  writeFileSync(join(profile, 'library-location.json'), JSON.stringify({ path: folder }))
  ctx = await launchApp(profile)
})
test.afterAll(async () => {
  await ctx?.app.close()
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
})

/** Adds a text to the library, under a title of its own; its id. */
async function add(title: string, text: string | Uint8Array): Promise<string> {
  const file = join(dir, `${title}.txt`)
  writeFileSync(file, text)
  await ctx.library.evaluate((path) => window.folio.importFiles([path]), file)
  await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.every((b) => b.metadataReady)), { timeout: 30_000 }).toBe(true)
  return ctx.library.evaluate(async (path) => (await window.folio.getLibrary()).books.find((b) => b.originalPath === path)!.id, file)
}

async function open(title: string): Promise<Page> {
  const reader = await openReader(ctx.app, ctx.library, title)
  await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready' && !!(window as any).__folioReader.useReader.getState().relocation, null, { timeout: 60_000 })
  return reader
}

async function close(reader: Page): Promise<void> {
  const closed = reader.waitForEvent('close')
  await reader.evaluate(() => window.folio.closeWindow()).catch(() => undefined)
  await closed
}

const dataOf = (id: string): Promise<BookData> => ctx.library.evaluate((book) => window.folio.getBookData(book), id)
/** The text on the page a CFI starts at, from there on. */
const textAt = (reader: Page, cfi: string): Promise<string> =>
  reader.evaluate((at) => {
    for (const contents of (window as any).__folioReader.getEngine().rendition.getContents()) {
      const range = contents.sectionIndex === Number(/^epubcfi\(\/6\/(\d+)/.exec(at)![1]) / 2 - 1 && contents.range(at)
      if (range) return range.startContainer.textContent.slice(range.startOffset)
    }
    return ''
  }, cfi)

const NAMES = ['雪夜歸人', '斷劍', '河邊的火光', '驛站', '故人來', '第一把鑰匙', '城門之下', '無名書', '燈市', '雨落長安', '北行', '棋局']
const TITLES = NAMES.map((name, i) => `第${i + 1}章${name}`)
const NOVEL = TITLES.map((title, c) =>
  [title, '', ...Array.from({ length: 30 }, (_, i) => `　　他走了 ${(c + 1) * 100 + i} 步，「雪還在下。」燈籠搖搖晃晃，火把的光從樹影間透了過來，一點、兩點、十幾點，往河邊去了。`)].join('\n')
).join('\n\n')

const mark = { color: 'yellow' as const, createdAt: 1, updatedAt: 1 }
/** The CFIs that 1.10 gave places in a text, by their words: in its chapters as that version made them (第 1 部分, …). */
function kept(text: string): (words: string, length?: number) => string {
  const before = splitChapters(text, { bookTitle: '青禾行', partLabel: (n) => `第 ${n} 部分`, asBefore: true })
  expect(before.length).toBeLessThan(8)
  return (words, length = 0) => {
    const chapter = before.findIndex((c) => c.paragraphs.some((p) => p.includes(words)))
    const paragraph = before[chapter].paragraphs.findIndex((p) => p.includes(words))
    const at = before[chapter].paragraphs[paragraph].indexOf(words)
    const element = `epubcfi(/6/${2 * chapter + 2}!/4/${2 * paragraph + 4}`
    return length ? `${element},/1:${at},/1:${at + length})` : `${element}/1:${at})`
  }
}

test('a novel read when its chapters weren’t found is where it was left, its highlights on their words', async () => {
  const id = await add('青禾行', NOVEL)
  const cfi = kept(NOVEL)
  await ctx.library.evaluate(
    ([book, data]) => window.folio.saveBookData(book, data),
    [
      id,
      {
        location: cfi('他走了 1012 步'),
        progress: 0.8,
        locationsVersion: 4,
        annotations: [
          { ...mark, id: 'its own words', cfi: cfi('1013 步', 6), text: '1013 步' },
          // words that are in every paragraph: only where they were tells which
          { ...mark, id: 'words of many', cfi: cfi('1014 步').replace(/\/1:(\d+)\)/, (_, at) => `,/1:${Number(at) + 8},/1:${Number(at) + 12})`), text: '雪還在下' }
        ],
        bookmarks: [{ id: 'page', cfi: cfi('他走了 305 步'), excerpt: '他走了 305 步，「雪還在下。」', createdAt: 1 }]
      }
    ] as const
  )
  const { placeAt } = await dataOf(id)

  let reader = await open('青禾行')
  try {
    const kept = await reader.evaluate(() => {
      const { data, toc } = (window as any).__folioReader.useReader.getState()
      return { data: data as BookData, toc: toc.map((item: any) => item.label.trim()) as string[] }
    })
    expect(kept.toc).toEqual(TITLES)
    // where it was left, in the tenth chapter now
    expect(kept.data.location).toMatch(/^epubcfi\(\/6\/20\[c2-10\]!/)
    expect(await textAt(reader, kept.data.location!)).toMatch(/^他走了 1012 步/)
    await expect(reader.locator('.footer-chapter')).toHaveText('第10章雨落長安')
    // the highlights are found there, not looked for, and drawn; and so it is saved
    await expect
      .poll(async () => (await dataOf(id)).annotations.map((a) => [a.id, !!a.anchoredIn, a.lostIn]), { timeout: 30_000 })
      .toEqual([['its own words', true, undefined], ['words of many', true, undefined]])
    const saved = await dataOf(id)
    expect(await textAt(reader, saved.annotations[0].cfi!.replace(/,\/1:(\d+),.*$/, '/1:$1)'))).toMatch(/^1013 步/)
    expect(await textAt(reader, saved.annotations[1].cfi!.replace(/,\/1:(\d+),.*$/, '/1:$1)'))).toMatch(/^雪還在下/)
    expect(saved.annotations[1].cfi!.replace(/,\/1:.*$/, '')).toBe(saved.annotations[0].cfi!.replace(/(\d+),\/1:.*$/, (_, step) => String(Number(step) + 2)))
    await expect.poll(async () => (await dataOf(id)).bookmarks[0].cfi, { timeout: 30_000 }).toMatch(/^epubcfi\(\/6\/6\[c2-3\]!\/4\/14\//)
    // the reader went nowhere: another PC that has read on since is still the later one
    expect(saved.placeAt).toBe(placeAt)

    await close(reader)
    reader = await open('青禾行')
    expect(await reader.evaluate(() => (window as any).__folioReader.useReader.getState().data.location)).toBe(kept.data.location)
    expect((await dataOf(id)).annotations).toEqual(saved.annotations)
  } finally {
    await close(reader)
  }
})

test('a novel with bytes missing, headed by its title and author, opens at its first chapter in its own characters', async () => {
  const bytes = Buffer.from(`《北行記》\n作者：雪落無聲\n====================\n\n${NOVEL}`)
  // the last two bytes of a character lost, in the second chapter
  const at = bytes.indexOf('步', bytes.indexOf('他走了 205 步')) + 1
  const id = await add('download-0205', Buffer.concat([bytes.subarray(0, at), bytes.subarray(at + 2)]))
  const book = await ctx.library.evaluate(async (bookId) => (await window.folio.getLibrary()).books.find((b) => b.id === bookId), id)
  expect(book).toMatchObject({ title: '北行記', author: '雪落無聲', language: 'zh' })
  const reader = await open('北行記')
  try {
    const { toc, first } = await reader.evaluate(() => {
      const { toc, relocation } = (window as any).__folioReader.useReader.getState()
      const [page] = (window as any).__folioReader.getEngine().rendition.getContents()
      return { toc: toc.map((item: any) => item.label.trim()), first: relocation.atStart && page.document.querySelector('h2').textContent }
    })
    expect(toc).toEqual(TITLES)
    expect(first).toBe(TITLES[0])
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goTo('epubcfi(/6/4[c2-2]!/4/14/1:0)'))
    await expect.poll(() => textAt(reader, 'epubcfi(/6/4[c2-2]!/4/14/1:0)')).toMatch(/^他走了 205 \ufffd，「雪還在下。」/)
  } finally {
    await close(reader)
  }
})

test('what a PC with the version before kept, while the book is open here, is on its words here too', async () => {
  // (its paragraphs begin with spaces as a web page writes them, which that version showed)
  const text = NOVEL.replaceAll('　　他走了', '&nbsp;&nbsp;他走了')
  const id = await add('另一台', text)
  const cfi = kept(text)
  const file = join(folder, 'data', `${id}.json`)
  const onDisk = (): BookData => {
    try {
      return JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      return { annotations: [], bookmarks: [] } // (not written yet)
    }
  }
  const reader = await open('另一台')
  try {
    await reader.evaluate(() => (window as any).__folioReader.getEngine().next())
    await expect.poll(() => onDisk().location ?? '', { timeout: 30_000 }).toContain('[c2-1]')
    const theirs = {
      annotations: [{ ...mark, id: 'theirs', cfi: cfi('&nbsp;&nbsp;他走了 1013 步', 20), text: '&nbsp;&nbsp;他走了 1013' }],
      bookmarks: [{ id: 'page', cfi: cfi('&nbsp;&nbsp;他走了 1020 步'), excerpt: '&nbsp;&nbsp;他走了 1020 步，「雪還在下。」燈籠', createdAt: 1 }]
    }
    writeFileSync(file, JSON.stringify({ ...onDisk(), ...theirs, location: cfi('他走了 1012 步'), progress: 0.8, placeAt: Date.now() + 1000 }))
    // the place: offered, and gone to, where its words are
    await expect(reader.getByTestId('read-on')).toBeVisible({ timeout: 30_000 })
    await reader.getByTestId('read-on').locator('.accent').click()
    await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().data.location), { timeout: 30_000 }).toContain('[c2-10]')
    expect(await textAt(reader, await reader.evaluate(() => (window as any).__folioReader.useReader.getState().data.location))).toMatch(/^他走了 1012 步/)
    // the highlight and the bookmark: known to be there, and saved so
    await expect.poll(() => onDisk().annotations[0]?.cfi, { timeout: 30_000 }).toContain('[c2-10]')
    const { annotations, bookmarks } = onDisk()
    expect(annotations[0]).toMatchObject({ quote: { exact: '他走了 1013' }, chapter: '第10章雨落長安', anchoredIn: expect.stringMatching(/\/\d+$/) })
    expect(annotations[0].lostIn).toBeUndefined()
    expect(await textAt(reader, annotations[0].cfi!.replace(/,\/1:(\d+),.*$/, '/1:$1)'))).toMatch(/^他走了 1013 步/)
    expect(bookmarks[0].quote!.exact).toMatch(/^他走了 1020 步，「雪還在下。」/)
    await reader.waitForTimeout(1500)
    expect(await reader.evaluate(() => (window as any).__folioReader.useReader.getState().data.annotations.map((a: any) => a.lostIn))).toEqual([undefined])
  } finally {
    await close(reader)
  }
})

test('another copy of the file, opened once, takes no place from the one they were kept in', async () => {
  const text = `${NOVEL}\n　　往後的事，留待下一卷。`
  const id = await add('兩種版本', text)
  const cfi = kept(text)
  const places = {
    location: cfi('他走了 1012 步'),
    progress: 0.8,
    annotations: [{ ...mark, id: 'its own words', cfi: cfi('1013 步', 6), text: '1013 步' }],
    bookmarks: [{ id: 'page', cfi: cfi('他走了 305 步'), excerpt: '他走了 305 步，「雪還在下。」', createdAt: 1 }]
  }
  await ctx.library.evaluate(([book, data]) => window.folio.saveBookData(book, data), [id, places] as const)
  const books = join(folder, 'books')
  const book = join(books, readdirSync(books).find((name) => name.startsWith(id))!)
  // (the cloud's client brings the file before the library says that it is another)
  writeFileSync(book, `編者的話\n　　這是新版的序言。\n\n${text.replaceAll('1013 步', '一千步')}`)
  let reader = await open('兩種版本')
  await reader.waitForTimeout(3000)
  await close(reader)
  await expect.poll(() => dataOf(id)).toMatchObject(places)
  writeFileSync(book, text)
  reader = await open('兩種版本')
  try {
    const { location, annotations } = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().data as BookData)
    expect(await textAt(reader, location!)).toMatch(/^他走了 1012 步/)
    expect(await textAt(reader, annotations[0].cfi!.replace(/,\/1:(\d+),.*$/, '/1:$1)'))).toMatch(/^1013 步/)
  } finally {
    await close(reader)
  }
})
