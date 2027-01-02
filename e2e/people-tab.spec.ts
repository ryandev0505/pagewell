import { expect, Locator, Page, test } from '@playwright/test'
import type { BookData } from '../src/shared/types'
import { importFixtures, launchApp, Launched, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// The people met so far in a novel, in the notes pane.

let ctx: Launched
test.beforeAll(async () => {
  ctx = await launchApp()
  await importFixtures(ctx.library, ['xiyouji.epub', 'alice.epub'])
  await whoIsThis(true)
})
test.afterAll(() => ctx?.app.close())

const whoIsThis = (on: boolean): Promise<unknown> =>
  ctx.library.evaluate(async (whoIsThis) => window.folio.updateSettings({ reader: { ...(await window.folio.getLibrary()).settings.reader, whoIsThis } }), on)

/** The people of the book open in a window; `data`: what is kept of the book is that, and no more. */
async function open(title = '西遊記', data: Partial<BookData> | null = {}, people = true): Promise<Page> {
  if (data) {
    await ctx.library.evaluate(
      async ({ title, data }) => {
        const { id } = (await window.folio.getLibrary()).books.find((b) => b.title.includes(title))!
        await window.folio.saveBookData(id, { location: undefined, progress: 0, chinese: { asked: true }, ...data })
      },
      { title, data }
    )
  }
  const page = await openReader(ctx.app, ctx.library, title)
  await page.waitForFunction(() => !!(window as any).__folioReader?.useReader.getState().relocation, null, { timeout: 60_000 })
  if (people) await expect.poll(() => state(page, 'people'), { timeout: 60_000 }).toBeGreaterThan(20)
  return page
}
const state = <T = any>(page: Page, key: string): Promise<T> => page.evaluate((key) => (window as any).__folioReader.useReader.getState()[key], key)

const tab = (page: Page): Locator => page.locator('.notes-tabs [data-tab="people"]')
const rows = (page: Page): Locator => page.locator('.people-list:not(.ahead) li button')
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

test('a book without people has its notes pane as it was, and so has every book with the switch off', async () => {
  const alice = await open('Alice', {}, false)
  await alice.keyboard.press('Control+Shift+N')
  await expect(alice.locator('.notes-tabs [role="tab"]')).toHaveText(['畫線與筆記', '書籤'])
  await alice.close()

  const page = await open()
  await openTab(page)
  await expect(tab(page)).toHaveAttribute('aria-selected', 'true')
  const settings = ctx.library.locator('.settings-page')
  await ctx.library.evaluate(() => window.folio.openSettings())
  const card = settings.locator('.settings-card', { hasText: '點人名看這是誰' })
  await expect(card.getByRole('switch')).toBeChecked()
  await card.getByRole('switch').click()
  // (the tab goes, and the notes are there in its place)
  await expect(page.locator('.notes-tabs [role="tab"]')).toHaveText(['畫線與筆記', '書籤'])
  await expect(page.locator('.notes-tabs [data-tab="notes"]')).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.notes-sidebar')).toContainText('沒有畫線或筆記')
  expect(await page.evaluate(() => (window as any).__folioReader.getEngine().people)).toBeNull()
  await card.getByRole('switch').click()
  await expect(tab(page)).toHaveAttribute('aria-selected', 'true', { timeout: 60_000 })
  await page.close()
})
