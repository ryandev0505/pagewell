// A page that ends without being closed leaves a line in logs\gone.log, and in a test run a dump in
// Crashpad\reports. A test's profile goes when its app has closed, once the run is known to have
// gone as expected (profiles.ts).
import { expect, test } from '@playwright/test'
import { existsSync, readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { importFixtures, launchApp, openReader, tidyProfiles } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

const LINE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z \S+ (\S+) (\S+) 0x[0-9A-F]{8}$/

test('a page that ends without being closed is noted, by its kind alone, and a crash leaves a dump', async () => {
  const { app, library, userData } = await launchApp()
  try {
    await importFixtures(library, ['alice.epub'])
    const reader = await openReader(app, library, 'Alice')
    const bookId = await library.evaluate(async () => (await window.folio.getLibrary()).books[0].id)
    const log = join(userData, 'logs', 'gone.log')
    const lines = (): string[] => (existsSync(log) ? readFileSync(log, 'utf8').trimEnd().split('\n') : [])

    // a page that crashes (as a fault in the browser would): its line, and its dump
    const crashed = reader.waitForEvent('crash')
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=reader'))!
      void win.webContents.loadURL('chrome://crash').catch(() => undefined)
    })
    await crashed
    await expect.poll(lines).toHaveLength(1)
    expect(lines()[0]).toMatch(LINE)
    expect(lines()[0].match(LINE)!.slice(1)).toEqual(['reader', 'crashed'])
    // (nothing of the book or of where it is)
    expect(lines()[0]).not.toContain(bookId)
    expect(lines()[0]).not.toMatch(/Alice|Wonderland|pagewell-e2e|\\/i)
    const reports = join(userData, 'Crashpad', 'reports')
    await expect.poll(() => (existsSync(reports) ? readdirSync(reports).filter((f) => f.endsWith('.dmp')).length : 0)).toBe(1)

    // a page ended from outside (as Windows ends one short of memory): its line too
    await app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('window=library'))!.webContents.forcefullyCrashRenderer()
    })
    await expect.poll(lines).toHaveLength(2)
    expect(lines()[1]).toMatch(LINE)
    expect(lines()[1].match(LINE)![1]).toBe('library')
  } finally {
    await app.close()
  }
})

test.describe.serial('the profile of a test', () => {
  let profile = ''

  test('stays while its test is under way, its app closed', async () => {
    const { app, userData } = await launchApp()
    profile = userData
    await app.close()
    tidyProfiles()
    expect(existsSync(profile)).toBe(true)
  })

  test('goes once that test has passed', async () => {
    expect(profile).not.toBe('')
    tidyProfiles()
    expect(existsSync(profile)).toBe(false)
  })
})

// (an error as a window is drawn takes all of it away: the library was an empty window, for a book without an author)
test('a window that could not be drawn says so, and comes back', async () => {
  const { app, library } = await launchApp()
  try {
    await importFixtures(library, ['alice.epub'])
    const reader = await openReader(app, library, 'Alice')
    await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().relocation)
    await reader.evaluate(() => (window as any).__folioReader.useReader.setState({ panel: 'toc', toc: undefined }))
    await expect(reader.locator('.window-failed')).toContainText('這個視窗出了問題')
    await reader.click('.window-failed button')
    await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().relocation)
    await expect(reader.locator('.window-failed')).toHaveCount(0)
  } finally {
    await app.close()
  }
})
