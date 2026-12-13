import { expect, Locator, Page, test } from '@playwright/test'
import { importFixtures, launchApp, Launched, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

async function waitReady(page: Page): Promise<void> {
  await page.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
  await page.waitForFunction(() => !!(window as any).__folioReader.useReader.getState().relocation, null, { timeout: 30_000 })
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

})
