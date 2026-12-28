import { expect, Page, test } from '@playwright/test'
import type { InstalledFont } from '../src/shared/types'
import { importFixtures, launchApp, Launched, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// The fonts installed on this PC, in the reading settings' font list. Courier New comes with every
// Windows; what other PCs have is stood in for by the list the main process gives.

let ctx: Launched
test.beforeEach(async () => {
  ctx = await launchApp()
})
test.afterEach(async () => {
  await ctx.app.close()
})

async function open(title: string): Promise<Page> {
  const reader = await openReader(ctx.app, ctx.library, title)
  await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
  await reader.waitForFunction(() => !!(window as any).__folioReader.useReader.getState().relocation, null, { timeout: 30_000 })
  return reader
}

/** The fonts the page's text is set in, as CSS lists them, and the width of ten letters i of it, in ems: 6.0 in Courier New alone. */
async function pageType(reader: Page): Promise<{ family: string; tenLetters: number }> {
  return reader.evaluate(() => {
    for (const iframe of document.querySelectorAll('.reader-viewport iframe')) {
      const doc = (iframe as HTMLIFrameElement).contentDocument
      const text = doc?.querySelector('p, div')
      if (!doc || !text) continue
      const probe = doc.createElement('span')
      probe.textContent = 'iiiiiiiiii'
      probe.style.cssText = 'position:absolute;letter-spacing:0;text-indent:0;white-space:nowrap'
      text.appendChild(probe)
      const css = getComputedStyle(probe)
      const family = css.fontFamily
      const tenLetters = Math.round((10 * probe.getBoundingClientRect().width) / parseFloat(css.fontSize)) / 10
      probe.remove()
      return { family, tenLetters }
    }
    return { family: '', tenLetters: 0 }
  })
}

const chooseFont = (key: string, style: 'typeStyle' | 'chineseTypeStyle' = 'typeStyle', name = 'classic'): Promise<unknown> =>
  ctx.library.evaluate(
    async ([k, s, n]) => {
      const { settings } = await window.folio.getLibrary()
      await window.folio.updateSettings({ reader: { ...settings.reader, [s]: n, customizations: { [n]: { fontFamily: k } } } as any })
    },
    [key, style, name] as const
  )

const keptFont = (name: string): Promise<string | undefined> =>
  ctx.library.evaluate(async (n) => (await window.folio.getLibrary()).settings.reader.customizations[n as 'ming']?.fontFamily, name)

/** What the main process says is installed, after a while: these fonts, all there are, or an error. */
const installed = (fonts: InstalledFont[] | null, after = 0): Promise<void> =>
  ctx.app.evaluate(
    ({ ipcMain }, [list, ms]) => {
      ipcMain.removeHandler('app:installed-fonts')
      ipcMain.handle('app:installed-fonts', async () => {
        await new Promise((resolve) => setTimeout(resolve, ms))
        if (!list) throw new Error('no fonts today')
        return { fonts: list, whole: true }
      })
    },
    [fonts, after] as const
  )

const courier: InstalledFont = { family: 'Courier New', names: {}, hant: false, hans: false, han: false, vertical: false, bitmaps: [] }

test('a font installed on this PC sets the book, at the place it was read to', async () => {
  await importFixtures(ctx.library, ['alice.epub'])
  const reader = await open('Alice')
  for (let i = 0; i < 6; i++) {
    const before = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)
    await reader.keyboard.press('ArrowRight')
    await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)).not.toBe(before)
  }
  const place = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.place)
  await reader.click('button[aria-label="閱讀設定"]')
  await reader.click('.rp-expander')
  // ours first, then those of this PC, without the ones in the list already
  // (the first look at the PC's font files, which a slow disk takes its time over)
  await expect(reader.locator('.rp-fonts-head')).toHaveText('本機字型', { timeout: 60_000 })
  await expect(reader.locator('.rp-font[data-font="local:Georgia"]')).toHaveCount(0)
  const font = reader.locator('.rp-font[data-font="local:Courier New"]')
  await expect(font).toHaveText('Courier New')
  await font.click()
  await expect(font).toHaveAttribute('aria-selected', 'true')
  await expect.poll(async () => (await pageType(reader)).tenLetters).toBe(6)
  expect((await pageType(reader)).family).toMatch(/^"Courier New", /)
  await expect(reader.locator('.rp-font-note')).toHaveCount(0)
  expect(await keptFont('book')).toBe('local:Courier New')
  await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.place)).toBe(place)
})

test('the first page is laid out in the installed font, not laid out again once it is found', async () => {
  await installed([courier], 800)
  await importFixtures(ctx.library, ['alice.epub'])
  await chooseFont('local:Courier New')
  // every font the page's own style has named since the window opened
  await ctx.app.context().addInitScript(() => {
    ;(window as any).__fonts = []
    const look = (): void => {
      for (const f of document.querySelectorAll('.reader-viewport iframe')) {
        const css = [...((f as HTMLIFrameElement).contentDocument?.querySelectorAll('style') ?? [])].map((el) => el.textContent).join('\n')
        const font = /cite \{ font-family: ([^,;]+)/.exec(css)?.[1]
        if (font && !(window as any).__fonts.includes(font)) (window as any).__fonts.push(font)
      }
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  const reader = await open('Alice')
  await expect.poll(async () => (await pageType(reader)).tenLetters).toBe(6)
  await reader.waitForTimeout(1200)
  expect(await reader.evaluate(() => (window as any).__fonts)).toEqual(['"Courier New"'])
})

test("a font this PC hasn't got shows the type style's own, says so, and stays chosen", async () => {
  await importFixtures(ctx.library, ['alice.epub'])
  await chooseFont('local:No Such Font')
  const reader = await open('Alice')
  await expect.poll(async () => (await pageType(reader)).family).toMatch(/^Georgia, /)
  await reader.click('button[aria-label="閱讀設定"]')
  await expect(reader.locator('.rp-font-note')).toHaveText('這台電腦沒有「No Such Font」，先用「Georgia」顯示。在有這個字型的電腦上，會照樣用它。')
  await reader.click('.rp-expander')
  await expect(reader.locator('.rp-font.selected')).toHaveAttribute('data-font', 'georgia')
  // another change to the type style leaves the choice of font as it was
  await reader.click('.rp-toggle:has-text("粗體") button')
  await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).settings.reader.customizations.classic)).toEqual({
    fontFamily: 'local:No Such Font',
    bold: true
  })
  // a library can hold any name: what can be seen of it, up to a length, and inside the pane
  await chooseFont(`local:\u202e${'W'.repeat(400)}`)
  await expect(reader.locator('.rp-font-note')).toHaveText(`這台電腦沒有「${'W'.repeat(100)}」，先用「Georgia」顯示。在有這個字型的電腦上，會照樣用它。`)
  expect(await reader.locator('.rp-font-note').evaluate((note) => note.scrollWidth - note.clientWidth)).toBe(0)
  // one that is here, chosen in another window (or on another PC), is shown at once
  await chooseFont('local:Courier New')
  await expect.poll(async () => (await pageType(reader)).tenLetters).toBe(6)
  await expect(reader.locator('.rp-font-note')).toHaveCount(0)
})

test('without a list of fonts the book opens and the settings show our own, until there is one', async () => {
  await installed(null)
  await importFixtures(ctx.library, ['alice.epub'])
  await chooseFont('local:Courier New')
  const reader = await open('Alice')
  await expect.poll(async () => (await pageType(reader)).family).toMatch(/^Georgia, /)
  await reader.click('button[aria-label="閱讀設定"]')
  await reader.click('.rp-expander')
  await expect.poll(() => reader.locator('.rp-font').count()).toBe(16)
  await reader.waitForTimeout(500)
  await expect(reader.locator('.rp-fonts-installed')).toHaveCount(0)
  await expect(reader.locator('.toast')).toHaveCount(0)
  // it isn't known whether this PC has the font, so nothing says it hasn't
  await expect(reader.locator('.rp-font-note')).toHaveCount(0)
  // the list is asked for again when the settings are opened again, and the page takes the font
  await installed([courier])
  await reader.click('.rp-close')
  await reader.click('button[aria-label="閱讀設定"]')
  await expect.poll(async () => (await pageType(reader)).tenLetters).toBe(6)
  await reader.click('.rp-expander')
  await expect(reader.locator('.rp-font.selected')).toHaveAttribute('data-font', 'local:Courier New')
})

test('a Chinese font without punctuation for vertical lines sets horizontal ones only', async () => {
  await installed([{ ...courier, names: { 'zh-TW': '橫排體' }, han: true, hant: true }])
  await importFixtures(ctx.library, ['xiyouji.epub'])
  await chooseFont('local:Courier New', 'chineseTypeStyle', 'ming')
  const reader = await open('西遊記')
  await expect.poll(async () => (await pageType(reader)).family).toContain('"Courier New"')
  await reader.click('button[aria-label="閱讀設定"]')
  await expect(reader.locator('.rp-font-note')).toHaveCount(0)
  await reader.locator('.reading-pane .rp-toggle:has-text("直排") button').click()
  await expect(reader.locator('.rp-font-note')).toHaveText('「橫排體」沒有直排用的標點，直排時用「思源宋體」顯示。')
  await expect.poll(async () => (await pageType(reader)).family).not.toContain('Courier New')
  await reader.locator('.reading-pane .rp-toggle:has-text("直排") button').click()
  await expect.poll(async () => (await pageType(reader)).family).toContain('"Courier New"')
})

test('the keyboard goes along the font list, one stop for the Tab key', async () => {
  await importFixtures(ctx.library, ['alice.epub'])
  await chooseFont('local:Courier New')
  const reader = await open('Alice')
  await reader.click('button[aria-label="閱讀設定"]')
  await reader.click('.rp-expander')
  await expect(reader.locator('.rp-font.selected')).toHaveAttribute('data-font', 'local:Courier New')
  // the font in use is in sight in the list
  await expect
    .poll(() =>
      reader.evaluate(() => {
        const box = document.querySelector('.rp-fonts')!.getBoundingClientRect()
        const row = document.querySelector('.rp-font.selected')!.getBoundingClientRect()
        return row.top >= box.top && row.bottom <= box.bottom
      })
    )
    .toBe(true)
  const focused = (): Promise<string | undefined> => reader.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.font)
  await reader.focus('.rp-expander')
  await reader.keyboard.press('Tab')
  expect(await focused()).toBe('local:Courier New')
  await reader.keyboard.press('Home')
  expect(await focused()).toBe('original')
  await reader.keyboard.press('ArrowDown')
  expect(await focused()).toBe('georgia')
  await reader.keyboard.press('ArrowUp')
  await reader.keyboard.press('ArrowUp')
  expect(await focused()).toBe('original')
  await reader.keyboard.press('End')
  expect(await focused()).toMatch(/^local:/)
  // a page of the list at a time: as many as are in sight
  const page = await reader.evaluate(() => Math.floor(document.querySelector('.rp-fonts')!.clientHeight / document.querySelector<HTMLElement>('.rp-font')!.offsetHeight))
  expect(page).toBeGreaterThan(3)
  const keys = await reader.locator('.rp-font').evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.font))
  await reader.keyboard.press('PageDown')
  expect(await focused()).toBe(keys.at(-1))
  await reader.keyboard.press('Home')
  await reader.keyboard.press('PageDown')
  await reader.keyboard.press('PageDown')
  expect(await focused()).toBe(keys[2 * page])
  await reader.keyboard.press('PageUp')
  expect(await focused()).toBe(keys[page])
  await reader.keyboard.press('PageUp')
  await reader.keyboard.press('PageUp')
  expect(await focused()).toBe('original')
  // a letter, and a word with a space in it, go to the font so named; the book isn't turned, nor a font chosen
  const place = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.place)
  await reader.keyboard.press('s')
  expect(await focused()).toBe('segoe')
  await reader.waitForTimeout(800)
  await reader.keyboard.type('courier n')
  expect(await focused()).toBe('local:Courier New')
  await reader.keyboard.press('Home')
  await reader.keyboard.type('times n')
  expect(await focused()).toBe('times')
  await expect(reader.locator('.rp-font.selected')).toHaveAttribute('data-font', 'local:Courier New')
  expect(await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.place)).toBe(place)
  // Space where no name has one: it chooses, straight after typing too
  await reader.keyboard.press('Home')
  await reader.keyboard.type('pal')
  expect(await focused()).toBe('palatino')
  await reader.keyboard.press('Space')
  await expect(reader.locator('.rp-font.selected')).toHaveAttribute('data-font', 'palatino')
  await reader.keyboard.press('Home')
  await reader.keyboard.press('ArrowDown')
  await reader.keyboard.press('Enter')
  await expect(reader.locator('.rp-font.selected')).toHaveAttribute('data-font', 'georgia')
  await reader.keyboard.press('Tab')
  expect(await focused()).toBeUndefined()
})
