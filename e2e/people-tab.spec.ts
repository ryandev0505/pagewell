import { expect, Locator, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import type { BookData } from '../src/shared/types'
import { blackPng, importFixtures, launchApp, Launched, openReader, selectWords } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// The people met so far in a novel, in the notes pane; the words the reader says are no names; and
// the hint, once, that a name can be pressed.

/** A novel with no more than six people, and a page that is a picture, in a file without a space, between its chapters. */
const SIX = ['林若蘭', '陳大山', '許文清', '趙小滿', '王翠花', '李國強']
async function sixPeople(): Promise<string> {
  const lines = ['$說：「今天的天氣真好，我們出去走走。」', '$問道：「你昨天去了哪裡？」', '$笑著說：「沒有關係，明天再來。」', '「我不知道。」$低聲說。', '$站起來，看著窗外的雨，說道：「快回家吧。」']
  const pages = (from: number): string => Array.from({ length: 70 }, (_, i) => `<p>${lines[i % lines.length].replace('$', SIX[(from + i * i) % SIX.length])}</p>`).join('\n')
  const files: Record<string, string> = { c1: `<h2>第一章</h2>${pages(0)}`, picture: '<div><img src="p.png" alt=""/></div>', c2: `<h2>第二章</h2>${pages(1)}` }
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  const ids = Object.keys(files)
  zip.file(
    'c.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">six</dc:identifier><dc:title>六個人</dc:title><dc:language>zh-TW</dc:language></metadata><manifest>${ids.map((id) => `<item id="${id}" href="${id}.xhtml" media-type="application/xhtml+xml"/>`).join('')}<item id="p" href="p.png" media-type="image/png"/><item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine>${ids.map((id) => `<itemref idref="${id}"/>`).join('')}</spine></package>`
  )
  zip.file('nav.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="c1.xhtml">第一章</a></li><li><a href="c2.xhtml">第二章</a></li></ol></nav></body></html>')
  for (const [id, body] of Object.entries(files)) zip.file(`${id}.xhtml`, `<html xmlns="http://www.w3.org/1999/xhtml"><head><title></title></head><body>${body}</body></html>`)
  zip.file('p.png', blackPng(60))
  const path = join(mkdtempSync(join(tmpdir(), 'pagewell-six-')), 'six.epub')
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer' }))
  return path
}

let ctx: Launched
test.beforeAll(async () => {
  ctx = await launchApp()
  await importFixtures(ctx.library, ['xiyouji.epub', 'alice.epub'])
  await ctx.library.evaluate((path) => window.folio.importFiles([path]), await sixPeople())
  await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.map((b) => b.title))).toContain('六個人')
  await ctx.library.evaluate(() => window.folio.updateSettings({ peopleHinted: true }))
  await whoIsThis(true)
})
test.afterAll(() => ctx?.app.close())

const whoIsThis = (on: boolean): Promise<unknown> =>
  ctx.library.evaluate(async (whoIsThis) => window.folio.updateSettings({ reader: { ...(await window.folio.getLibrary()).settings.reader, whoIsThis } }), on)

/** The people of the book open in a window; `data`: what is kept of the book is that, and no more. */
async function open(title = '西遊記', data: Partial<BookData> | null = {}, people = 20): Promise<Page> {
  if (data) {
    await ctx.library.evaluate(
      async ({ title, data }) => {
        const { id } = (await window.folio.getLibrary()).books.find((b) => b.title.includes(title))!
        const { notNames } = await window.folio.getBookData(id)
        const back = Object.fromEntries(Object.keys(notNames ?? {}).map((name) => [name, { at: 1, out: true as const }]))
        await window.folio.saveBookData(id, { location: undefined, progress: 0, chinese: { asked: true }, notNames: back, ...data })
      },
      { title, data }
    )
  }
  const page = await openReader(ctx.app, ctx.library, title)
  await page.waitForFunction(() => !!(window as any).__folioReader?.useReader.getState().relocation, null, { timeout: 60_000 })
  if (people) await expect.poll(() => state(page, 'people'), { timeout: 60_000 }).toBeGreaterThanOrEqual(people)
  return page
}
const state = <T = any>(page: Page, key: string): Promise<T> => page.evaluate((key) => (window as any).__folioReader.useReader.getState()[key], key)
const dataOf = (page: Page): Promise<BookData> => page.evaluate(() => window.folio.getBookData((window as any).__folioReader.useReader.getState().bookId))

const tab = (page: Page): Locator => page.locator('.notes-tabs [data-tab="people"]')
const rows = (page: Page): Locator => page.locator('.people-list:not(.ahead) li button')
const row = (page: Page, name: string): Locator => page.locator(`.people-list:not(.ahead) li button[data-name="${name}"]`)
const names = (page: Page): Promise<string[]> => rows(page).locator('.people-name').allTextContents()
const card = (page: Page): Locator => page.locator('.popover.person')
async function openTab(page: Page): Promise<void> {
  if (!(await state(page, 'notesOpen'))) await page.keyboard.press('Control+Shift+N')
  await tab(page).click()
  await still(page)
}
/** Waits until the page has been laid out beside the pane, and stays (a card is put away as it moves). */
async function still(page: Page): Promise<void> {
  const place = async (): Promise<string> => (await state(page, 'relocation')).location
  await page.waitForTimeout(500)
  await expect
    .poll(async () => {
      const was = await place()
      await page.waitForTimeout(700)
      return (await place()) === was
    })
    .toBe(true)
}

/** Goes to a part of the book, and waits until the list is of that page. */
async function goTo(page: Page, progress: number): Promise<void> {
  await page.evaluate(async (progress) => (window as any).__folioReader.getEngine().goToProgress(progress), progress)
  await expect.poll(async () => JSON.stringify(await names(page)) === JSON.stringify(await metHere(page)), { timeout: 15_000 }).toBe(true)
}
/** Shows the book in the other characters; `seen` has the tabs chosen from then on, on every frame, and whether somebody is listed. */
const inSimplified = (page: Page, simplified: boolean): Promise<void> =>
  page.evaluate((simplified) => {
    const { useReader } = (window as any).__folioReader
    const { data } = useReader.getState()
    const seen = ((window as any).seen = new Set<string>())
    const look = (): void => {
      if ((window as any).seen !== seen) return
      seen.add(`${document.querySelector('.notes-tabs [aria-selected="true"]')?.getAttribute('data-tab')}${document.querySelector('.people-list') ? '' : ', nobody'}`)
      requestAnimationFrame(look)
    }
    look()
    useReader.setState({ data: { ...data, chinese: { ...data.chinese, simplified } } })
  }, simplified)
/** Asks who somebody is, or any words, as from the page. */
const askWho = (page: Page, name: string): Promise<void> =>
  page.evaluate((name) => {
    const { getEngine, useReader } = (window as any).__folioReader
    const box = new DOMRect(700, 300, 40, 20)
    useReader.setState({ person: { name, place: getEngine().endOfPage(), anchor: { rect: box, line: box, flow: 'horizontal' } } })
  }, name)
const metHere = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const engine = (window as any).__folioReader.getEngine()
    const until = engine.endOfPage()
    // (on its way there)
    return until ? (await engine.people.met(until)).map((m: any) => m.name) : ['?']
  })

test('lists those met up to the end of the page in view, and at no moment anybody who comes later', async () => {
  const page = await open()
  await openTab(page)
  // (on every frame from now on: who is listed, and comes in only after the end of the page)
  await page.evaluate(async () => {
    const engine = (window as any).__folioReader.getEngine()
    const first = new Map<string, any>((await engine.people.met({ chapter: 9999, at: 0 })).map((m: any) => [m.name, m.first]))
    const late = ((window as any).late = [] as string[])
    const look = (): void => {
      const until = engine.endOfPage()
      for (const el of document.querySelectorAll<HTMLElement>('.people-list:not(.ahead) [data-name]')) {
        const at = first.get(el.dataset.name!)
        if (until && at && (at.chapter > until.chapter || (at.chapter === until.chapter && at.at >= until.at))) late.push(el.dataset.name!)
      }
      requestAnimationFrame(look)
    }
    look()
  })
  const listed: Record<string, number> = {}
  for (const progress of [0.6, 0.1, 0.9, 0.3, 0.02]) {
    await goTo(page, progress)
    listed[progress] = await rows(page).count()
  }
  expect(listed['0.9']).toBeGreaterThan(listed['0.3'])
  expect(listed['0.3']).toBeGreaterThan(listed['0.1'])
  // the pages turned, forward and back, and the list goes with them
  await goTo(page, 0.1)
  for (const way of ['next', 'next', 'next', 'prev', 'prev', 'prev', 'prev']) {
    await page.evaluate((way) => (window as any).__folioReader.getEngine()[way](), way)
    await page.waitForTimeout(150)
  }
  await expect.poll(async () => JSON.stringify(await names(page)) === JSON.stringify(await metHere(page))).toBe(true)
  expect(await page.evaluate(() => (window as any).late)).toEqual([])
  // the most mentioned first; before the story begins, nobody
  const times = (await rows(page).locator('.people-times').allTextContents()).map(Number)
  expect(times).toEqual([...times].sort((a, b) => b - a))
  expect(Math.min(...times)).toBeGreaterThanOrEqual(2)
  await page.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0))
  await expect(page.locator('.people-tab .panel-empty')).toContainText('還沒有人出場')
  await expect(rows(page)).toHaveCount(0)
  await page.close()
})

test('goes by the keys alone, and Enter opens a card that gives the focus back', async () => {
  const page = await open()
  await page.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0.3))
  await page.keyboard.press('Control+Shift+N')
  // (opened with a key, the pane has the focus at its tab)
  await expect(page.locator('.notes-tabs [data-tab="notes"]')).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(tab(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(rows(page).first()).toBeVisible()
  await still(page)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(rows(page).first()).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(rows(page).nth(2)).toBeFocused()
  await page.keyboard.press('End')
  await expect(rows(page).last()).toBeFocused()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowDown')
  await expect(rows(page).nth(1)).toBeFocused()
  const [name, place] = [(await names(page))[1], await state(page, 'relocation')]
  await expect(rows(page).nth(1)).toHaveAccessibleName(new RegExp(`^${name}，提過 \\d+ 次$`))
  await page.keyboard.press('Enter')
  await expect(card(page).locator('h2')).toHaveText(name)
  expect(await card(page).evaluate((el) => el.contains(document.activeElement))).toBe(true)
  // beside the pane, not over the list
  const [pane, slip] = [await page.locator('.notes-sidebar').boundingBox(), await card(page).boundingBox()]
  expect(slip!.x).toBeGreaterThanOrEqual(pane!.x + pane!.width)
  await page.keyboard.press('Escape')
  await expect(card(page)).toHaveCount(0)
  await expect(rows(page).nth(1)).toBeFocused()
  // one stop for Tab: the next is out of the list
  await page.keyboard.press('Tab')
  expect(await page.evaluate(() => !!document.activeElement?.closest('.people-list'))).toBe(false)
  expect((await state(page, 'relocation')).location).toBe(place.location)
  // pressed with the mouse, the list leaves the keys with the page
  await rows(page).nth(4).click()
  await expect(card(page)).toBeVisible()
  expect(await card(page).evaluate((el) => el.contains(document.activeElement))).toBe(false)
  await page.keyboard.press('ArrowRight')
  await expect(card(page)).toHaveCount(0)
  await expect.poll(async () => (await state(page, 'relocation')).location).not.toBe(place.location)
  await page.close()
})

test('a card opened on the page leads to the list, with them marked and in view', async () => {
  const page = await open()
  await page.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0.6))
  await still(page)
  // somebody far down the list, who is asked about on the page (by another of their names, if they have one)
  const [name, main] = await page.evaluate(async () => {
    const { getEngine, useReader } = (window as any).__folioReader
    const engine = getEngine()
    const until = engine.endOfPage()
    const met = (await engine.people.met(until)).map((m: any) => m.name)
    const cards = await Promise.all(met.slice(40, 90).map((name: string) => engine.people.card(name, until)))
    const { also, name: main } = cards.find((c: any) => c.also.length) ?? cards[0]
    const box = new DOMRect(500, 300, 40, 20)
    useReader.setState({ person: { name: also[0] ?? main, place: until, anchor: { rect: box, line: box, flow: 'horizontal' } } })
    return [also[0] ?? main, main]
  })
  await expect(card(page).locator('h2')).toHaveText(name)
  await card(page).getByRole('button', { name: '出場過的人' }).click()
  await expect(card(page)).toHaveCount(0)
  await expect(tab(page)).toHaveAttribute('aria-selected', 'true')
  await expect(row(page, main)).toHaveAttribute('aria-current', 'true')
  await expect(page.locator('.people-list [aria-current]')).toHaveCount(1)
  await still(page)
  const [pane, box] = [await page.locator('.notes-scroll').boundingBox(), await row(page, main).boundingBox()]
  expect(box!.y).toBeGreaterThan(pane!.y)
  expect(box!.y + box!.height).toBeLessThan(pane!.y + pane!.height)
  // pressed as soon as it is there, a row has its card, and keeps it as the page settles beside the pane
  await page.evaluate(() => (window as any).__folioReader.useReader.setState({ notesOpen: false }))
  await still(page)
  await askWho(page, main)
  await card(page).getByRole('button', { name: '出場過的人' }).click()
  await rows(page).first().click()
  await expect(card(page)).toBeVisible()
  await still(page)
  await expect(card(page)).toBeVisible()
  // (it goes with the pane it was opened from)
  await page.evaluate(() => (window as any).__folioReader.useReader.setState({ notesOpen: false }))
  await expect(card(page)).toHaveCount(0)
  await still(page)
  await askWho(page, main)
  await card(page).getByRole('button', { name: '出場過的人' }).click()
  // (with the mouse, the keys stay with the page)
  expect(await page.evaluate(() => !!document.activeElement?.closest('.notes-sidebar'))).toBe(false)
  // their card from here has no way to where it was opened, and the mark goes
  await row(page, main).click()
  await expect(card(page).getByRole('button', { name: '更多' })).toBeVisible()
  await expect(card(page).getByRole('button', { name: '出場過的人' })).toHaveCount(0)
  await expect(page.locator('.people-list [aria-current]')).toHaveCount(0)
  // with the keys: the focus goes along, from another tab of the pane
  await page.keyboard.press('Escape')
  await page.locator('.notes-tabs [data-tab="bookmarks"]').click()
  await page.evaluate((name) => {
    const { getEngine, useReader } = (window as any).__folioReader
    const box = new DOMRect(700, 300, 40, 20)
    useReader.setState({ person: { name, place: getEngine().endOfPage(), anchor: { rect: box, line: box, flow: 'horizontal' }, byKeyboard: true } })
  }, main)
  await card(page).getByRole('button', { name: '出場過的人' }).focus()
  await page.keyboard.press('Enter')
  await expect(row(page, main)).toBeFocused()
  // in an interface of the other characters, the card's own words have a font that has them
  const fonts = (): Promise<string[]> => card(page).evaluate((el) => ['.person-body h2', '.person-foot'].map((part) => getComputedStyle(el.querySelector(part)!).fontFamily))
  await row(page, main).click()
  await expect(card(page)).toBeVisible()
  expect(new Set(await fonts()).size).toBe(1)
  await ctx.library.evaluate(() => window.folio.updateSettings({ language: 'zh-CN' }))
  await expect(card(page).locator('.person-foot')).toContainText('只看此处之前的内容')
  expect(new Set(await fonts()).size).toBe(2)
  await ctx.library.evaluate(() => window.folio.updateSettings({ language: 'zh-TW' }))
  await page.close()
})

test('a card opened from the list has its foot in the lowest window, and its text scrolls', async () => {
  const page = await open()
  await openTab(page)
  await goTo(page, 0.4)
  const url = page.url()
  await ctx.app.evaluate(({ BrowserWindow }, url) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === url)!.setContentSize(560, 440), url)
  await expect.poll(() => page.evaluate(() => innerHeight)).toBeLessThan(450)
  await still(page)
  let scrolled = 0
  for (let n = 0; n < 5; n++) {
    await rows(page).nth(n).click()
    await expect(card(page)).toBeVisible()
    // (it is narrow here, and longer for it: known once it is drawn so)
    await expect.poll(() => card(page).evaluate((el) => innerHeight - el.querySelector('.person-foot')!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(0)
    if (await card(page).evaluate((el) => el.querySelector('.person-body')!.scrollHeight > el.querySelector('.person-body')!.clientHeight)) scrolled++
    await page.keyboard.press('Escape')
    await page.evaluate(() => (window as any).__folioReader.useReader.setState({ person: null }))
  }
  expect(scrolled).toBeGreaterThan(0)
  await page.close()
})

test('a novel of six people is one still with some taken out, and with all of them', async () => {
  let page = await open('六個人', {}, 6)
  await openTab(page)
  await goTo(page, 1)
  const all = await names(page)
  expect([...all].sort()).toEqual([...SIX].sort())
  /** Takes out the one who has the focus, with the keys. */
  const takeOut = async (name: string): Promise<void> => {
    await expect(row(page, name)).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(card(page).locator('h2')).toHaveText(name)
    await card(page).getByRole('button', { name: '更多' }).focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(row(page, name)).toHaveCount(0)
  }
  await rows(page).first().focus()
  await takeOut(all[0])
  // (the next one in its place has the focus then)
  await takeOut(all[1])
  await page.close()
  page = await open('六個人', null, 6)
  await openTab(page)
  await goTo(page, 1)
  expect(await names(page)).toEqual(all.slice(2))
  await rows(page).first().focus()
  for (const name of all.slice(2)) await takeOut(name)
  // with nobody left the tab stays, and the keys are at the way back
  await expect(tab(page)).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.people-tab')).toContainText('還沒有人出場')
  await expect(page.locator('.people-not li')).toHaveCount(6)
  await expect(page.locator('.people-not button').first()).toBeFocused()
  // the message's way back, with the keys, leads to their row
  await page.locator('.toast').getByRole('button', { name: '復原' }).focus()
  await page.keyboard.press('Enter')
  await expect(row(page, all[5])).toBeFocused()
  for (const name of all.slice(0, 5)) await page.getByRole('button', { name: `恢復「${name}」為人名` }).click()
  await expect.poll(() => names(page)).toEqual(all)
  await page.close()
})

test('a name put back with the keys has them on its own row, or on that of who it is', async () => {
  const page = await open()
  await openTab(page)
  await goTo(page, 0.3)
  const takeWithKeys = async (name: string): Promise<void> => {
    await card(page).getByRole('button', { name: '更多' }).focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect.poll(async () => Object.keys((await dataOf(page)).notNames ?? {})).toContain(name)
    await expect(row(page, name)).toHaveCount(0)
  }
  const undo = async (): Promise<void> => {
    await page.locator('.toast').getByRole('button', { name: '復原' }).focus()
    await page.keyboard.press('Enter')
  }
  const also = (name: string): Promise<string[]> =>
    page.evaluate(async (name) => {
      const engine = (window as any).__folioReader.getEngine()
      return (await engine.people.card(name, engine.endOfPage())).also
    }, name)
  const name = '八戒'
  const others = await also(name)
  await row(page, name).focus()
  await page.keyboard.press('Enter')
  await expect(card(page).locator('h2')).toHaveText(name)
  await takeWithKeys(name)
  // (another name of theirs has a row meanwhile)
  await expect.poll(async () => (await names(page)).some((one) => others.includes(one))).toBe(true)
  await undo()
  await expect(row(page, name)).toBeFocused()
  await expect(page.locator('.people-list [aria-current]')).toHaveCount(1)
  // one without a row, from the page
  const other = others[0]
  await expect(row(page, other)).toHaveCount(0)
  await askWho(page, other)
  await expect(card(page).locator('h2')).toHaveText(other)
  await takeWithKeys(other)
  await undo()
  await expect(row(page, name)).toBeFocused()
  await page.close()
})

test('the keys are left to a reader who has gone on before the list is there', async () => {
  const page = await open()
  await openTab(page)
  await goTo(page, 0.3)
  // (the list comes late, as from a long book on a slow PC)
  const late = (ms: number): Promise<void> =>
    page.evaluate((ms) => {
      const { people } = (window as any).__folioReader.getEngine()
      const met = ((window as any).met ??= people.met)
      people.met = async (until: any) => {
        if (ms) await new Promise((done) => setTimeout(done, ms))
        return met(until)
      }
    }, ms)
  const name = '三藏'
  const marked = page.locator('.people-list:not(.ahead) [aria-current]')
  const search = page.locator('.search-field input')
  const notesTab = page.locator('.notes-tabs [data-tab="notes"]')
  /** What leads to their row with the keys: a word put back, and the way from their card, to another tab and to a pane that is shut. */
  const ways = {
    undo: async () => {
      await row(page, name).focus()
      await page.keyboard.press('Enter')
      await card(page).getByRole('button', { name: '更多' }).focus()
      await page.keyboard.press('Enter')
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('Enter')
      await expect(row(page, name)).toHaveCount(0)
      await late(900)
      await page.locator('.toast').getByRole('button', { name: '復原' }).focus()
    },
    card: async (from?: () => Promise<void>) => {
      await page.locator('.notes-tabs [data-tab="bookmarks"]').click()
      await late(900)
      await from?.()
      await askWho(page, name)
      await card(page).getByRole('button', { name: '出場過的人' }).focus()
    },
    shut: async () => {
      await page.evaluate(() => (window as any).__folioReader.useReader.setState({ notesOpen: false }))
      await still(page)
      await late(900)
      await askWho(page, name)
      await card(page).getByRole('button', { name: '出場過的人' }).focus()
    }
  }
  /** What a reader does next, and where the keys are then. */
  const next: [goOn: () => Promise<void>, keys: Locator][] = [
    [() => page.keyboard.press('Control+f'), search],
    [() => notesTab.focus(), notesTab],
    // (one of the keys for two at a time is nothing yet)
    [() => page.keyboard.press('Control'), row(page, name)],
    [() => Promise.resolve(), row(page, name)]
  ]
  for (const lead of Object.values(ways))
    for (const [goOn, keys] of next) {
      await lead()
      await page.keyboard.press('Enter')
      await goOn()
      await expect(marked).toHaveCount(0)
      if (keys === search) await page.keyboard.type('ab')
      // (they are marked, wherever the keys are)
      await expect(marked).toHaveAttribute('data-name', name)
      await expect(keys).toBeFocused()
      if (keys === search) {
        await page.keyboard.type('cd')
        await expect(search).toHaveValue('abcd')
        await search.fill('')
        await page.keyboard.press('Escape')
        await expect(search).toHaveCount(0)
      }
      await late(0)
    }
  // pressed with the mouse meanwhile, a place beside the list takes no keys, and gives none
  await ways.undo()
  await page.keyboard.press('Enter')
  await page.locator('.people-order').click()
  await expect(marked).toHaveAttribute('data-name', name)
  expect(await page.evaluate(() => !!document.activeElement?.closest('.people-list [aria-current]'))).toBe(false)
  // (on the book's page too, where the keys were already)
  await late(0)
  await ways.card(() => page.evaluate(() => document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')!.focus()))
  await page.keyboard.press('Enter')
  const inPage = (): Promise<boolean> => page.evaluate(() => document.activeElement!.matches('.reader-viewport iframe'))
  expect(await inPage()).toBe(true)
  await page.evaluate(() => {
    const { body } = document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')!.contentDocument!
    body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  })
  await expect(marked).toHaveAttribute('data-name', name)
  expect(await inPage()).toBe(true)
  // gone on to another row, with the keys: the list stays where they are
  await late(0)
  await ways.undo()
  await page.keyboard.press('Enter')
  await rows(page).first().focus()
  await page.keyboard.press('End')
  const there = await page.evaluate(() => (document.activeElement as HTMLElement).dataset.name!)
  await expect(marked).toHaveAttribute('data-name', name)
  await expect(row(page, there)).toBeFocused()
  await expect(row(page, there)).toBeInViewport()
  await page.close()
})

test('a page that is a picture has those met before it', async () => {
  const page = await open('六個人', {}, 6)
  await openTab(page)
  await goTo(page, 1)
  const [later, met] = await page.evaluate(async () => {
    const engine = (window as any).__folioReader.getEngine()
    const said = (list: any[]): string[] => list.map((m) => `${m.name}${m.times}`)
    const both = [said(await engine.people.met(engine.endOfPage())), said(await engine.people.met({ chapter: 1, at: 0 }))]
    await engine.goTo('picture.xhtml')
    return both
  })
  expect(met.length).toBeGreaterThan(2)
  expect(met).not.toEqual(later)
  await expect.poll(async () => (await rows(page).allTextContents()).map((text) => text.replace(/\s/g, ''))).toEqual(met)
  await page.close()
})

test('a row leads nowhere while the list is of a page further on, and to their card once it is of this one', async () => {
  const page = await open()
  await openTab(page)
  /** Goes back from the middle of the book, and presses a row before the list is of that page, which it is `ms` later; up to where a card then tells. */
  const pressEarly = async (ms: number, who: (names: string[]) => string): Promise<unknown> => {
    await goTo(page, 0.5)
    const name = who(await names(page))
    await page.evaluate((ms) => {
      const { getEngine, useReader } = (window as any).__folioReader
      const { people } = getEngine()
      const met = ((window as any).met = people.met)
      people.met = (until: unknown) => new Promise((done) => setTimeout(() => done(met(until)), ms))
      useReader.setState({ person: null })
      const opened = ((window as any).opened = [] as unknown[])
      useReader.subscribe((s: any, was: any) => s.person && s.person !== was.person && opened.push(s.person.place))
      void getEngine().goToProgress(0.1)
    }, ms)
    await expect(page.locator('.people-list.ahead')).toHaveCount(1)
    await page.evaluate((name) => document.querySelector<HTMLElement>(`.people-list li button[data-name="${name}"]`)!.click(), name)
    expect(await page.evaluate(() => (window as any).opened)).toEqual([])
    await expect(rows(page).first()).toBeVisible()
    await page.waitForTimeout(300)
    const [opened, end] = await page.evaluate(() => [(window as any).opened, (window as any).__folioReader.getEngine().endOfPage()])
    await page.evaluate(() => ((window as any).__folioReader.getEngine().people.met = (window as any).met))
    expect(opened).toEqual(opened.length ? [end] : [])
    return opened.length
  }
  expect(await pressEarly(2500, ([first]) => first)).toBe(0)
  expect(await pressEarly(400, ([first]) => first)).toBe(1)
  await expect(card(page)).toBeVisible()
  // (somebody who hasn't come by here)
  const here = await names(page)
  expect(await pressEarly(400, (all) => all.find((name) => !here.includes(name))!)).toBe(0)
  await rows(page).first().click()
  await expect(card(page)).toBeVisible()
  // ...and only of somebody is there to say that the word is no name
  await expect(card(page).getByRole('button', { name: '更多' })).toBeVisible()
  await page.keyboard.press('Escape')
  await askWho(page, '如何')
  await expect(card(page).locator('h2')).toHaveText('如何')
  await page.waitForTimeout(3000)
  await expect(card(page).locator('.person-more')).toBeHidden()
  await page.close()
})

test('a word said to be no name is none at once, in the list and on the page, and stays so', async () => {
  let page = await open()
  await openTab(page)
  await goTo(page, 0.3)
  const known = await names(page)
  const word = known[3]
  const onPages = (): Promise<boolean> =>
    page.evaluate(async (word) => {
      const { people } = (window as any).__folioReader.getEngine()
      for (let i = 0; i < 12; i++) if ((await people.mentions(i)).some((m: any) => m.name === word)) return true
      return false
    }, word)
  expect(await onPages()).toBe(true)
  const say = async (word: string): Promise<void> => {
    await row(page, word).click()
    await card(page).getByRole('button', { name: '更多' }).click()
    await page.getByRole('menuitem', { name: '這不是人名' }).click()
    await expect(card(page)).toHaveCount(0)
    await expect(row(page, word)).toHaveCount(0)
  }
  await say(word)
  expect(await onPages()).toBe(false)
  await expect(page.locator('.people-not li')).toHaveText(new RegExp(word))
  // the message's way back
  await expect(page.locator('.toast')).toContainText(`「${word}」不再當作人名`)
  await page.locator('.toast').getByRole('button', { name: '復原' }).click()
  await expect(row(page, word)).toHaveCount(1)
  await expect(page.locator('.people-not')).toHaveCount(0)
  expect(await onPages()).toBe(true)
  // said of two, kept with the book, and none when it is opened again
  await say(word)
  await say(known[5])
  await expect.poll(async () => Object.entries((await dataOf(page)).notNames ?? {}).filter(([, { out }]) => !out).map(([name]) => name).sort()).toEqual([word, known[5]].sort())
  await page.close()
  page = await open('西遊記', null)
  await openTab(page)
  await goTo(page, 0.3)
  expect(await names(page)).not.toContain(word)
  // taken for a name again from the foot of the list, with the keys
  const back = page.getByRole('button', { name: `恢復「${word}」為人名` })
  await back.focus()
  await page.keyboard.press('Enter')
  await expect(row(page, word)).toHaveCount(1)
  await expect(page.getByRole('button', { name: `恢復「${known[5]}」為人名` })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('.people-not')).toHaveCount(0)
  await expect.poll(() => names(page)).toEqual(known)
  await page.close()
})

test('a word said to be no name on another PC goes from here, and one shown in the other characters too', async () => {
  const page = await open()
  await openTab(page)
  await goTo(page, 0.3)
  // (names of the book that Simplified characters write otherwise, those that are found)
  const known = await names(page)
  const [[word, simplified], [, another]] = [['劉洪', '刘洪'], ['如來', '如来'], ['大聖', '大圣'], ['魏徵', '魏征'], ['齊天', '齐天']].filter(([name]) => known.includes(name))
  // (as the library tells of a file another PC has changed)
  const data = await dataOf(page)
  await ctx.app.evaluate(
    ({ BrowserWindow }, { id, data }) => {
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send('event:bookdata-changed', id, data)
    },
    { id: await state<string>(page, 'bookId'), data: { ...data, notNames: { ...data.notNames, [word]: { at: Date.now() + 5 } } } }
  )
  await expect(row(page, word)).toHaveCount(0)
  await expect(page.locator('.people-not li')).toHaveText(new RegExp(word))
  // the same word in the other characters
  await inSimplified(page, true)
  await expect.poll(() => names(page), { timeout: 60_000 }).toContain(another)
  expect(await names(page)).not.toContain(simplified)
  expect(await page.evaluate(() => [...(window as any).seen].sort())).toEqual(['people', 'people, nobody'])
  await page.getByRole('button', { name: `恢復「${word}」為人名` }).click()
  await expect(row(page, simplified)).toHaveCount(1)
  // (and with no word under the list that the tab would stay for)
  await inSimplified(page, false)
  await expect.poll(() => names(page), { timeout: 60_000 }).toContain(word)
  expect(await page.evaluate(() => [...(window as any).seen].sort())).toEqual(['people', 'people, nobody'])
  await page.close()
})

test('a book without people has its notes pane as it was, and so has every book with the switch off', async () => {
  const alice = await open('Alice', {}, 0)
  await alice.keyboard.press('Control+Shift+N')
  await expect(alice.locator('.notes-tabs [role="tab"]')).toHaveText(['畫線與筆記', '書籤'])
  await alice.close()

  const page = await open()
  await openTab(page)
  await expect(tab(page)).toHaveAttribute('aria-selected', 'true')
  await goTo(page, 0.3)
  await rows(page).first().click()
  await expect(page.locator('.popover.person')).toBeVisible()
  const settings = ctx.library.locator('.settings-page')
  await ctx.library.evaluate(() => window.folio.openSettings())
  const card = settings.locator('.settings-card', { hasText: '點人名看這是誰' })
  await expect(card.getByRole('switch')).toBeChecked()
  await card.getByRole('switch').click()
  await expect(page.locator('.popover.person')).toHaveCount(0)
  // (the tab goes, and the notes are there in its place)
  await expect(page.locator('.notes-tabs [role="tab"]')).toHaveText(['畫線與筆記', '書籤'])
  await expect(page.locator('.notes-tabs [data-tab="notes"]')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.notes-sidebar')).toContainText('沒有畫線或筆記')
  expect(await page.evaluate(() => (window as any).__folioReader.getEngine().people)).toBeNull()
  await card.getByRole('switch').click()
  await expect(tab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 60_000 })
  await page.close()
})

test('the hint comes once: as the second chapter is read, when nothing else asks for the reader', async () => {
  await ctx.library.evaluate(() => window.folio.updateSettings({ peopleHinted: false }))
  const page = await open()
  const hint = page.getByTestId('people-hint')
  const hinted = (): Promise<boolean | undefined> => ctx.library.evaluate(async () => (await window.folio.getLibrary()).settings.peopleHinted)
  const chapter = async (n: number): Promise<void> => {
    await page.evaluate(async (n) => {
      const { getEngine, useReader } = (window as any).__folioReader
      const all: any[] = []
      const walk = (items: any[]): void => items.forEach((item) => (all.push(item), walk(item.children)))
      walk(useReader.getState().toc)
      await getEngine().goToToc(all.filter((item) => /^第.{1,3}回/.test(item.label))[n - 1])
      getEngine().next()
    }, n)
    await page.waitForTimeout(400)
  }
  // in the first chapter there is nobody to look back on
  await chapter(1)
  await page.waitForTimeout(2500)
  await expect(hint).toHaveCount(0)
  // a voice reads the book, words are selected, something is open over the page: not now
  await chapter(2)
  await page.evaluate(() => (window as any).__folioReader.readAloud.useFakeVoices({}))
  await page.locator('.read-aloud-btn').click()
  await expect(page.locator('.read-aloud-bar')).toBeVisible()
  await page.waitForTimeout(2200)
  await expect(hint).toHaveCount(0)
  await page.locator('.read-aloud-btn').click()
  await expect(page.locator('.read-aloud-bar')).toHaveCount(0)
  await selectWords(page, () => {
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
      const doc = frame.contentDocument!
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeValue!.trim().length < 20) continue
        const range = doc.createRange()
        range.setStart(node, 10)
        range.setEnd(node, 12)
        const at = frame.getBoundingClientRect().left + range.getBoundingClientRect().left
        if (at > 0 && at < innerWidth) return range
      }
    }
    return null
  })
  await page.waitForTimeout(2200)
  await expect(hint).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+f')
  await page.waitForTimeout(2200)
  await expect(hint).toHaveCount(0)
  expect(await hinted()).toBe(false)
  await page.keyboard.press('Escape')
  await expect(hint).toContainText('點人名，可以看這個人是誰，不會劇透。', { timeout: 10_000 })
  await expect.poll(hinted).toBe(true)
  // in the footer, under the page, where the chapter's name goes
  expect(await hint.evaluate((el) => !!el.closest('.reader-footer'))).toBe(true)
  // it stays as the page is turned, and goes with the chapter
  await page.evaluate(() => (window as any).__folioReader.getEngine().next())
  await page.waitForTimeout(500)
  await expect(hint).toBeVisible()
  await chapter(3)
  await expect(hint).toHaveCount(0)
  await page.waitForTimeout(2500)
  await expect(hint).toHaveCount(0)
  await page.close()
  // never again, in this book or another
  const again = await open('西遊記', null)
  await again.waitForTimeout(2500)
  await expect(again.getByTestId('people-hint')).toHaveCount(0)
  await again.close()
})
