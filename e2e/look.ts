// Extra visual checks: dark library, English UI, narrow reader, dark panels.
import { join } from 'path'
import { importFixtures, launchApp, openReader, SHOTS } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */
async function main(): Promise<void> {
  const { app, library } = await launchApp()
  const errors: string[] = []
  library.on('pageerror', (e) => errors.push(e.message))
  try {
    await importFixtures(library, ['alice.epub', 'xiyouji.epub', 'sample.pdf', 'hongloumeng.txt'])
    await library.evaluate(async () => {
      const s = await window.folio.getLibrary()
      const pdf = s.books.find((b: any) => b.format === 'pdf')!
      const txt = s.books.find((b: any) => b.format === 'txt')!
      await window.folio.updateBook(pdf.id, { finished: true })
      await window.folio.updateBook(txt.id, { wantToRead: true })
      await window.folio.createCollection('經典名著', s.books.filter((b: any) => b.format !== 'pdf').map((b: any) => b.id))
      await window.folio.updateSettings({ appearance: 'dark' })
    })
    await library.waitForTimeout(600)
    await library.screenshot({ path: join(SHOTS, '70-library-dark-home.png') })
    await library.click('nav >> text="全部"')
    await library.waitForTimeout(400)
    await library.screenshot({ path: join(SHOTS, '71-library-dark-all.png') })
    await library.evaluate(() => window.folio.updateSettings({ appearance: 'light', language: 'en' }))
    await library.waitForTimeout(500)
    await library.screenshot({ path: join(SHOTS, '72-library-english.png') })
    await library.click('.tile-more >> nth=0')
    await library.hover('.menu-item:has-text("Add to Collection")')
    await library.waitForTimeout(300)
    await library.screenshot({ path: join(SHOTS, '73-library-submenu.png') })
    await library.keyboard.press('Escape')
    await library.evaluate(() => window.folio.updateSettings({ language: 'zh-TW' }))
    await library.waitForTimeout(300)
    await library.evaluate(() => {
      for (let i = 0; i < 20; i++) window.folio.addReadingTime(15)
    })
    await library.click('nav >> text="首頁"')
    await library.waitForTimeout(500)
    await library.evaluate(() => document.querySelector('.goals-shelf')?.scrollIntoView())
    await library.waitForTimeout(300)
    await library.screenshot({ path: join(SHOTS, '77-library-goals.png') })
    await library.click('nav >> text="已讀完"')
    await library.waitForTimeout(400)
    await library.screenshot({ path: join(SHOTS, '78-library-finished-timeline.png') })
    await library.keyboard.press('Control+,')
    await library.waitForTimeout(300)
    await library.screenshot({ path: join(SHOTS, '79-settings.png') })
    await importFixtures(library, ['tone-audiobook.wav'])
    await library.click('nav >> text="全部"')
    await library.click('.chip-group .chip[data-key="audiobooks"]')
    await library.waitForTimeout(400)
    await library.screenshot({ path: join(SHOTS, '79-library-audiobooks.png') })
    const player = await openReader(app, library, 'tone-audiobook')
    await player.waitForSelector('.audio-root')
    await player.waitForTimeout(800)
    await player.screenshot({ path: join(SHOTS, '79-audio-player.png') })
    await player.close()

    const r = await openReader(app, library, '西遊記')
    r.on('pageerror', (e) => errors.push(e.message))
    await r.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready')
    await r.setViewportSize({ width: 760, height: 900 })
    await r.waitForTimeout(1200)
    await r.mouse.move(380, 400)
    await r.screenshot({ path: join(SHOTS, '74-reader-narrow-single.png') })
    await r.click('button[aria-label="閱讀設定"]')
    await r.click('.reading-pane button[role="radio"][aria-label="深色"]')
    await r.click('.rp-expander')
    await r.click('.rp-font[data-font="kai"]')
    await r.waitForTimeout(1200)
    await r.screenshot({ path: join(SHOTS, '75-reader-dark-panel.png') })
    await r.keyboard.press('Escape')
    await r.click('button[aria-label="筆記與書籤"]')
    await r.waitForTimeout(800)
    await r.screenshot({ path: join(SHOTS, '76-reader-dark-notes.png') })
    await r.click('button[aria-label="筆記與書籤"]')
    await r.click('button[aria-label="閱讀設定"]')
    await r.click('.rp-reset')
    await r.click('.reading-pane button[role="radio"][aria-label="淺色"]')
    await r.close()
  } finally {
    await app.close()
  }
  console.log(errors.length ? errors.join('\n') : 'no page errors')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
