import { BrowserWindow, BrowserWindowConstructorOptions } from 'electron'
import { CARD_SIZES, QuoteCardSpec } from '../shared/quote-card'

/**
 * Renders a quote card to a PNG at its exact pixel size. The card page (the renderer's
 * `window=card` route, the same component as the preview in the reader) loads in an
 * off-screen window; the DevTools protocol sets the page to the card's size and takes
 * the picture, so neither the screen size nor the display scaling limits it.
 */
export async function renderCardPng(
  spec: QuoteCardSpec,
  options: BrowserWindowConstructorOptions,
  load: (win: BrowserWindow) => void
): Promise<Buffer> {
  const { width, height } = CARD_SIZES[spec.size]
  const win = new BrowserWindow({
    ...options,
    show: false,
    width: 540,
    height: 675,
    webPreferences: { ...options.webPreferences, offscreen: true }
  })
  try {
    await new Promise<void>((resolve, reject) => {
      win.webContents.once('did-finish-load', () => resolve())
      win.webContents.once('did-fail-load', (_e, _code, description) => reject(new Error(description)))
      load(win)
    })
    const dbg = win.webContents.debugger
    dbg.attach('1.3')
    try {
      await dbg.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
      // the card page is a lazily loaded part of the renderer: wait for it to be there
      await win.webContents.executeJavaScript(`new Promise((resolve, reject) => {
        const start = Date.now()
        const check = () => {
          if (typeof window.__renderCard === 'function') resolve()
          else if (Date.now() - start > 15000) reject(new Error('the card page did not load'))
          else setTimeout(check, 25)
        }
        check()
      })`)
      // resolves once the fonts are in and the quote is fitted to the card
      await win.webContents.executeJavaScript(`window.__renderCard(${JSON.stringify(spec)})`)
      const shot = (await dbg.sendCommand('Page.captureScreenshot', {
        format: 'png',
        clip: { x: 0, y: 0, width, height, scale: 1 },
        captureBeyondViewport: true
      })) as { data: string }
      return Buffer.from(shot.data, 'base64')
    } finally {
      dbg.detach()
    }
  } finally {
    win.destroy()
  }
}
