import { expect, Locator, Page, test } from '@playwright/test'
import { importFixtures, launchApp, Launched, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
  await page.waitForFunction(() => !!(window as any).__folioReader.useReader.getState().relocation, null, { timeout: 30_000 })
}

/** Whether the focus is inside the element. */
function holdsFocus(el: Locator): Promise<boolean> {
  return el.evaluate((box) => box.contains(document.activeElement))
}

/** Presses each key, and checks after each that the focus is still inside the element. */
async function tabsStayIn(page: Page, el: Locator, keys: string[]): Promise<void> {
  for (const key of keys) {
    await page.keyboard.press(key)
    expect(await holdsFocus(el), key).toBe(true)
  }
}

/** A system colour as the page computes it ('Highlight' → 'rgb(…)'). */
function systemColour(page: Page, name: string): Promise<string> {
  return page.evaluate((n) => {
    const probe = document.createElement('div')
    probe.style.cssText = `forced-color-adjust: none; color: ${n}`
    document.body.append(probe)
    const c = getComputedStyle(probe).color
    probe.remove()
    return c
  }, name)
}

/** The share of an element's pixels within a little of a colour, from a screenshot decoded in the page. */
async function share(page: Page, el: Locator, rgb: string): Promise<number> {
  const png = (await el.screenshot()).toString('base64')
  return page.evaluate(
    async ({ png, rgb }) => {
      const [r, g, b] = rgb.match(/\d+/g)!.map(Number)
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob())
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(bitmap, 0, 0)
      const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data
      let near = 0
      for (let i = 0; i < data.length; i += 4) {
        if (Math.abs(data[i] - r) + Math.abs(data[i + 1] - g) + Math.abs(data[i + 2] - b) < 40) near++
      }
      return near / (data.length / 4)
    },
    { png, rgb }
  )
}

test.describe.serial('Pagewell copy and accessibility (1.9)', () => {
  let ctx: Launched

  test.beforeAll(async () => {
    ctx = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
    await importFixtures(ctx.library, ['alice.epub', 'xiyouji.epub'])
  })

  test.afterAll(async () => {
    await ctx?.app.close()
  })

  test('a dialog takes the focus, keeps Tab inside, is named by its title and gives the focus back', async () => {
    const { library } = ctx
    await library.click('nav >> text="全部"')
    const tile = library.locator('.book-tile').first()
    await tile.focus()
    await library.keyboard.press('Delete')
    const dialog = library.locator('.dialog[role="alertdialog"]')
    await expect(dialog).toBeVisible()
    await expect(dialog).toHaveAttribute('aria-modal', 'true')
    const named = await dialog.evaluate((d) => ({
      name: document.getElementById(d.getAttribute('aria-labelledby')!)?.textContent,
      description: document.getElementById(d.getAttribute('aria-describedby')!)?.textContent
    }))
    expect(named.name).toMatch(/^要從書櫃移除《.+》嗎？$/)
    expect(named.description).toContain('畫線')
    expect(await holdsFocus(dialog)).toBe(true)
    await tabsStayIn(library, dialog, ['Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab'])
    await library.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(tile).toBeFocused()
    expect(await library.evaluate(async () => (await window.folio.getLibrary()).books.length)).toBe(2)
  })

  test('the app’s name is never split between two lines', async () => {
    const { library } = ctx
    await library.keyboard.press('Control+,')
    await expect(library.locator('.settings-page')).toBeVisible()
    // the Sync switch asks first; its text names 頁頁
    const sync = library.locator('.settings-card', { hasText: '同步' }).locator('.toggle').first()
    await sync.click()
    const dialog = library.locator('.dialog[role="alertdialog"]')
    await expect(dialog).toBeVisible()
    const names = dialog.locator('.app-name')
    await expect(names).toHaveText(['頁頁'])
    expect(await names.evaluate((n) => ({ rects: n.getClientRects().length, wrap: getComputedStyle(n).whiteSpace }))).toEqual({ rects: 1, wrap: 'nowrap' })
    // and a dialog's title is set to wrap evenly
    await expect(dialog.locator('h3')).toHaveCSS('text-wrap-style', 'balance')
    await library.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  })

  test('a drop-down list shows the focus ring when a key brings the focus to it', async () => {
    const { library } = ctx
    const combo = library.locator('.settings-page .combo').first()
    await combo.focus()
    await library.keyboard.press('Shift+Tab')
    await library.keyboard.press('Tab')
    await expect(combo).toBeFocused()
    await expect(combo).toHaveCSS('outline-style', 'solid')
    await expect(combo).toHaveCSS('outline-width', '2px')
  })

  test('in a Windows contrast theme, switches and the place that is open stay visible', async () => {
    const { library } = ctx
    await library.keyboard.press('Control+,')
    await expect(library.locator('.settings-page')).toBeVisible()
    await library.emulateMedia({ forcedColors: 'active' })
    try {
      const highlight = await systemColour(library, 'Highlight')
      const buttonText = await systemColour(library, 'ButtonText')
      // a switch: the track, and its knob in another colour; on, the track in Highlight
      // (the look of "on" is set on the element: a click could start Sync)
      const off = library.locator('.settings-page .toggle:not(.on)').first()
      await expect(off).toBeVisible()
      expect(await off.evaluate((t) => getComputedStyle(t, '::after').backgroundColor)).toBe(buttonText)
      expect(await share(library, off, buttonText)).toBeGreaterThan(0.1)
      const on = await off.evaluate((t) => {
        // (without its fade, which would still show the old colour)
        ;(t as HTMLElement).style.transition = 'none'
        t.classList.add('on')
        const look = { track: getComputedStyle(t).backgroundColor, knob: getComputedStyle(t, '::after').backgroundColor }
        t.classList.remove('on')
        ;(t as HTMLElement).style.transition = ''
        return look
      })
      expect(on.track).toBe(highlight)
      expect(on.knob).not.toBe(highlight)
      // the place in the sidebar that is open
      const selected = library.locator('.nav-item.selected')
      expect(await selected.evaluate((n) => getComputedStyle(n, '::before').backgroundColor)).toBe(highlight)
      // the item of a menu that the keys are on
      await library.click('nav >> text="全部"')
      await library.locator('.book-tile').first().click({ button: 'right' })
      await library.keyboard.press('ArrowDown')
      const item = library.locator('.menu-item.active')
      await expect(item).toHaveCSS('background-color', highlight)
      await expect(item).toHaveCSS('color', await systemColour(library, 'HighlightText'))
      await library.keyboard.press('Escape')
    } finally {
      await library.emulateMedia({ forcedColors: 'none' })
    }
  })

  test('in the reader, a contrast theme keeps the papers, the slider and the chosen style in sight', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    await reader.emulateMedia({ forcedColors: 'active' })
    try {
      await reader.click('button[aria-label="閱讀設定"]')
      const pane = reader.locator('.reading-pane')
      await expect(pane).toBeVisible()
      const highlight = await systemColour(reader, 'Highlight')
      // the text-size slider is drawn: a line and a knob (unstyled, both vanish)
      const slider = pane.locator('input.slider').first()
      expect(await share(reader, slider, highlight)).toBeGreaterThan(0.01)
      expect(await share(reader, slider, await systemColour(reader, 'ButtonText'))).toBeGreaterThan(0.01)
      // the papers keep their colours (kraft is the brown one)
      const kraft = pane.locator('.paper-swatch[data-paper="kraft"] .paper-sheet')
      const kraftBg = await kraft.evaluate((s) => getComputedStyle(s).backgroundColor)
      expect(kraftBg).not.toBe(await systemColour(reader, 'Canvas'))
      // the chosen type style is outlined in Highlight
      await expect(pane.locator('.type-item.selected')).toHaveCSS('outline-color', highlight)
      await reader.keyboard.press('Escape')
    } finally {
      await reader.emulateMedia({ forcedColors: 'none' })
      await reader.close()
    }
  })

  test('Contents, Reading settings and the notes opened from the keyboard take the focus and give it back', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)

    // Contents: the chapter being read has the focus; Tab goes round inside; Esc goes back
    const tocButton = reader.locator('button[aria-label="目錄"]')
    await expect(tocButton).toHaveAttribute('aria-expanded', 'false')
    await tocButton.click()
    await reader.click('.toc-row:has-text("CHAPTER III.")')
    await expect.poll(() => reader.locator('.reader-footer').textContent()).toContain('CHAPTER III')
    await tocButton.focus()
    await reader.keyboard.press('Enter')
    const toc = reader.locator('.toc-panel')
    await expect(toc).toBeVisible()
    await expect(toc).toHaveAttribute('aria-label', '目錄')
    await expect(tocButton).toHaveAttribute('aria-expanded', 'true')
    await expect(tocButton).toHaveAttribute('aria-controls', 'toc-panel')
    await expect.poll(() => holdsFocus(toc)).toBe(true)
    expect(await reader.evaluate(() => document.activeElement!.hasAttribute('data-current'))).toBe(true)
    await tabsStayIn(reader, toc, ['Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab'])
    await reader.keyboard.press('Escape')
    await expect(toc).toHaveCount(0)
    await expect(tocButton).toBeFocused()
    // ...with its ring, in a toolbar that stays in view
    await expect(tocButton).toHaveCSS('outline-style', 'solid')

    // Reading settings
    const settingsButton = reader.locator('button[aria-label="閱讀設定"]')
    await settingsButton.focus()
    await reader.keyboard.press('Enter')
    const pane = reader.locator('.reading-pane')
    await expect(pane).toBeVisible()
    await expect.poll(() => holdsFocus(pane)).toBe(true)
    await tabsStayIn(reader, pane, ['Shift+Tab', 'Tab', 'Tab', 'Tab'])
    // the text-size slider, reached by key, shows the ring
    const slider = pane.locator('input.slider').first()
    await slider.focus()
    await expect(slider).toHaveCSS('outline-style', 'solid')
    await reader.keyboard.press('Escape')
    await expect(pane).toHaveCount(0)
    await expect(settingsButton).toBeFocused()

    // the notes pane, which stays open while you read: the focus on its tab, Esc puts it away
    const notesButton = reader.locator('button[aria-label="筆記與書籤"]')
    await notesButton.focus()
    await reader.keyboard.press('Enter')
    const notes = reader.locator('.notes-sidebar')
    await expect(notes).toHaveAttribute('aria-label', '筆記與書籤')
    await expect(notes.locator('[role="tab"][aria-selected="true"]')).toBeFocused()
    await reader.keyboard.press('Escape')
    await expect(notes).toHaveCount(0)
    await expect(notesButton).toBeFocused()
    await reader.close()
  })

  test('opened with the mouse, Contents leaves the keys with the page', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    const place = (): Promise<string> => reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)
    await reader.click('button[aria-label="目錄"]')
    const toc = reader.locator('.toc-panel')
    await expect(toc).toBeVisible()
    expect(await holdsFocus(toc)).toBe(false)
    const here = await place()
    await reader.keyboard.press('ArrowRight')
    await expect.poll(place).not.toBe(here)
    await expect(toc).toHaveCount(0)
    await reader.close()
  })

  test('the quote card maker takes the focus, keeps Tab inside and gives it back to the page', async () => {
    const { app, library } = ctx
    const reader = await openReader(app, library, 'Alice')
    await waitReady(reader)
    await reader.evaluate(() => (window as any).__folioReader.useReader.setState({ cardDraft: { id: 1, quote: 'Alice was beginning to get very tired' } }))
    const dialog = reader.locator('.card-dialog')
    await expect(dialog).toBeVisible()
    await expect.poll(() => holdsFocus(dialog)).toBe(true)
    await tabsStayIn(reader, dialog, Array(14).fill('Tab'))
    await tabsStayIn(reader, dialog, Array(3).fill('Shift+Tab'))
    await reader.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    expect(await holdsFocus(reader.locator('.reader-root'))).toBe(false)
    await reader.close()
  })
})
