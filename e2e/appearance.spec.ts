import { expect, Page, test } from '@playwright/test'
import { importFixtures, launchApp, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

/** The page's background, as [r, g, b]. */
async function pageColor(reader: Page): Promise<number[]> {
  const css = await reader.evaluate(() => getComputedStyle(document.body).backgroundColor)
  return (css.match(/\d+/g) ?? []).slice(0, 3).map(Number)
}
const isDark = (rgb: number[]): boolean => rgb.reduce((a, b) => a + b, 0) < 3 * 96

test('an Automatic page follows Pagewell between dark and light', async () => {
  // the app's own colour scheme, not Playwright's light one; set explicitly, so the PC's
  // Windows theme doesn't matter
  const { app, library } = await launchApp(undefined, {}, { systemColors: true })
  try {
    await importFixtures(library, ['alice.epub'])
    await library.evaluate(() => window.folio.updateSettings({ appearance: 'dark', reader: { background: 'auto' } as any }))
    const reader = await openReader(app, library, 'Alice')
    await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
    await expect.poll(async () => isDark(await pageColor(reader))).toBe(true)
    // and live, without reopening the book
    await library.evaluate(() => window.folio.updateSettings({ appearance: 'light' }))
    await expect.poll(async () => isDark(await pageColor(reader))).toBe(false)
  } finally {
    await app.close()
  }
})
