import { expect, Page, test } from '@playwright/test'
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { buildFixture, type Release, serveRelease, writeReleaseFile } from './dictionary-fixture'
import { importFixtures, launchApp, Launched, openReader, selectWords } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Opens a book, with the questions a first opening asks already answered. */
async function open(ctx: Launched, title: string, chinese: object = {}): Promise<Page> {
  await ctx.library.evaluate(
    async ({ title, chinese }) => {
      const book = (await window.folio.getLibrary()).books.find((b) => b.title === title)!
      await window.folio.saveBookData(book.id, { chinese: { asked: true, ...chinese } })
    },
    { title, chinese }
  )
  const page = await openReader(ctx.app, ctx.library, title)
  await page.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
  await page.waitForFunction(() => !!(window as any).__folioReader.useReader.getState().relocation, null, { timeout: 30_000 })
  return page
}

/** Goes to a phrase of the book and selects a part of it (all of it, if none is given). */
async function select(page: Page, phrase: string, part = phrase): Promise<void> {
  await page.evaluate(async (phrase) => {
    const { getEngine, useReader } = (window as any).__folioReader
    getEngine().clearSelection()
    useReader.setState({ lookup: null, selection: null })
    const found: any[] = []
    await getEngine().search(phrase, (r: any[]) => void found.splice(0, found.length, ...r), new AbortController().signal)
    if (!found.length) throw new Error(`not in the book: ${phrase}`)
    await getEngine().goTo(found[0].location)
  }, phrase)
  const told = await selectWords(
    page,
    ({ phrase, part }) => {
      // the page holds soft hyphens and joiners the reader put in
      const pattern = (s: string): RegExp => new RegExp([...s].join('[\\u00ad\\u200b\\u2060]*'))
      for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
        const doc = frame.contentDocument!
        const at = frame.getBoundingClientRect()
        const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const whole = pattern(phrase).exec(node.nodeValue!)
          if (!whole) continue
          const inner = pattern(part).exec(whole[0])!
          const range = doc.createRange()
          range.setStart(node, whole.index + inner.index)
          range.setEnd(node, whole.index + inner.index + inner[0].length)
          const r = range.getBoundingClientRect()
          if (at.left + r.left >= 0 && at.left + r.right <= innerWidth) return range
        }
      }
      return null
    },
    { phrase, part }
  )
  expect(told).toBe(part)
}

/** A Chinese book with notes at the foot of its chapter: one in Chinese, one in English, one with ruby. */
async function notedBook(): Promise<string> {
  const mark = (n: number): string => `<a id="m${n}" epub:type="noteref" href="#n${n}"><sup>${n}</sup></a>`
  const text = `<p>覆載群生仰至仁。${mark(1)}今夫天下之人牧，未有不嗜殺人者也。${mark(2)}如有不嗜殺人者，則天下之民皆引領而望之矣。${mark(3)}</p>`
  const notes = `<aside epub:type="footnote" id="n1"><p>使萬物生長，故曰發明萬物皆成善。</p></aside><aside epub:type="footnote" id="n2"><p>Here it is a look, the countenance of a king who listens.</p></aside><aside epub:type="footnote" id="n3"><p><ruby>花<rt>ㄏㄨㄚ</rt></ruby><ruby>瓣<rt>ㄅㄢˋ</rt></ruby>落。</p></aside>`
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="b.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  zip.file('b.opf', '<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">noted</dc:identifier><dc:title>有註釋的書</dc:title><dc:language>zh-TW</dc:language></metadata><manifest><item id="c" href="c.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c"/></spine></package>')
  zip.file('c.xhtml', `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>一</title></head><body><h2>第一章</h2>${text}${'<p>如有不嗜殺人者，則天下之民皆引領而望之矣。</p>'.repeat(30)}${notes}</body></html>`)
  const path = join(mkdtempSync(join(tmpdir(), 'pagewell-noted-')), 'noted.epub')
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer', mimeType: 'application/epub+zip' }))
  return path
}

const command = (page: Page) => page.locator('.sel-actions button', { hasText: /^(查字典|查词典|Look up)$/ })

/** Selects, and presses Look up in the selection's menu. */
async function lookUp(page: Page, phrase: string, part = phrase): Promise<void> {
  await select(page, phrase, part)
  await command(page).click()
  await expect(page.locator('.dict')).toBeVisible()
}

/** Whether the slip lies over the words looked up, once it has slid in. */
async function coversWord(page: Page): Promise<boolean> {
  await page.locator('.dict').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  return page.evaluate(() => {
    const slip = document.querySelector('.dict')!.getBoundingClientRect()
    const { rect } = (window as any).__folioReader.useReader.getState().lookup.anchor
    return slip.left < rect.right - 1 && slip.right > rect.left + 1 && slip.top < rect.bottom - 1 && slip.bottom > rect.top + 1
  })
}

/** Whether the sense marked as the line being read is wholly in view in its entry. */
const markInView = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const body = document.querySelector('.dict-body')!.getBoundingClientRect()
    const mark = document.querySelector('.dict-sense.here')!.getBoundingClientRect()
    return mark.top >= body.top && mark.bottom <= body.bottom + 1
  })

const focused = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null
    return el?.tagName === 'IFRAME' ? 'the page' : el?.classList.contains('dict-body') ? 'the entry' : el?.closest('.dict') ? (el.textContent ?? '') : 'elsewhere'
  })

test.describe.serial('Looking a word up (1.10)', () => {
  let ctx: Launched
  let release: Release
  let packed: Map<string, Buffer>
  let reader: Page
  const kept = (): string[] => {
    const dir = join(ctx.userData, 'dictionaries')
    return existsSync(dir) ? readdirSync(dir).sort() : []
  }
  const online = (on: boolean): Promise<void> => ctx.app.evaluate(({ net }, on) => void (net.isOnline = () => on), on)

  test.beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), 'pagewell-dictionaries-'))
    const fixture = buildFixture(dir)
    packed = fixture.packed
    release = await serveRelease(packed)
    ctx = await launchApp(undefined, { PAGEWELL_DICTIONARIES: writeReleaseFile(join(dir, 'release.json'), release.address, fixture.files) })
    await importFixtures(ctx.library, ['xiyouji.epub', 'xiyouji-simplified.epub', 'alice.epub', 'sample.pdf'])
    reader = await open(ctx, '西遊記')
  })
  test.afterAll(async () => {
    await ctx.app.close()
    await release.close()
  })

  test('the first time, offers the dictionary, and downloads nothing until asked to', async () => {
    await lookUp(reader, '發明萬物', '發明')
    const offer = reader.locator('.dict-offer')
    await expect(offer).toContainText('下載國語辭典')
    await expect(offer).toContainText('教育部《重編國語辭典修訂本》')
    await expect(offer).toContainText('禁止改作')
    await expect(offer.locator('dd').nth(1)).toHaveText(/^下載 .+，占用 16 KB$/)
    expect(release.asked).toEqual([])
    expect(kept()).toEqual([])
    expect(await coversWord(reader)).toBe(false)
  })

  test('follows the release where its hosts send it, and nowhere else', async () => {
    const offer = reader.locator('.dict-offer')
    const elsewhere = await serveRelease(packed)
    // (the very file, from a host that isn't one of the release's)
    release.redirect = elsewhere.address
    await offer.getByRole('button', { name: '下載', exact: true }).click()
    await expect(offer.getByRole('alert')).toContainText('連不上 GitHub')
    expect(release.asked).toEqual(['test-zh.db.br'])
    expect(elsewhere.asked).toEqual([])
    expect(kept()).toEqual([])
    await elsewhere.close()

    release.redirect = `${release.address}moved/`
    await offer.getByRole('button', { name: '重試' }).click()
    await expect(reader.locator('.dict-body h2')).toHaveText('發明')
    expect(release.asked).toHaveLength(3)
    release.redirect = null
    await ctx.library.evaluate(() => window.folio.removeDictionary('zh'))
    await expect(offer.getByRole('button', { name: '下載', exact: true })).toBeVisible()
  })

  test('says so without a network, when GitHub has no answer, and when the file is damaged; and tries again', async () => {
    const offer = reader.locator('.dict-offer')
    await online(false)
    release.answer = 'gone'
    await offer.getByRole('button', { name: '下載', exact: true }).click()
    await expect(offer.getByRole('alert')).toHaveText('沒有網路連線。連上網路後，再試一次。')
    await online(true)
    release.answer = 'missing'
    await offer.getByRole('button', { name: '重試' }).click()
    await expect(offer.getByRole('alert')).toHaveText('現在連不上 GitHub。請檢查網路連線，或過一會兒再試一次。')
    release.answer = 'damaged'
    await offer.getByRole('button', { name: '重試' }).click()
    await expect(offer.getByRole('alert')).toContainText('字典檔不完整')
    expect(kept()).toEqual([])
  })

  test('shows how much has come, and can be cancelled', async () => {
    const offer = reader.locator('.dict-offer')
    release.answer = 'slow'
    await offer.getByRole('button', { name: '重試' }).click()
    await expect.poll(async () => Number(await offer.getByRole('progressbar').getAttribute('aria-valuenow'))).toBeGreaterThan(30)
    expect(kept()).toEqual(['test-zh.db.part'])
    await offer.getByRole('button', { name: '取消' }).click()
    await expect(offer.getByRole('button', { name: '下載', exact: true })).toBeVisible()
    await expect(offer.getByRole('alert')).toHaveCount(0)
    expect(kept()).toEqual([])
  })

  test('downloads it, then shows the entry: whole, in its order, with the line being read marked', async () => {
    release.answer = 'file'
    await reader.locator('.dict-offer').getByRole('button', { name: '下載', exact: true }).click()
    const entry = reader.locator('.dict-body')
    await expect(entry.locator('h2')).toHaveText('發明')
    await expect(entry.locator('.dict-sounds')).toContainText('fā míng')
    await expect(entry.locator('.dict-sense')).toHaveText([/^1\.想出前所未有的東西。$/, /^2\.使物生長。/, /^3\.說明道理。$/])
    await expect(entry.locator('.dict-sense.here')).toContainText('覆載群生仰至仁，發明萬物皆成善。')
    await expect.poll(() => markInView(reader)).toBe(true)
    await expect(reader.locator('.dict-credit')).toHaveText('測試用的國語字典，網址：http://dict.example/')
    expect(kept()).toEqual(['test-zh.db'])
    expect(await coversWord(reader)).toBe(false)
  })

  test('from then on asks the network for nothing', async () => {
    const asked = release.asked.length
    await lookUp(reader, '白雲浮玉', '雲')
    await expect(reader.locator('.dict-body h2')).toHaveText('雲')
    await expect(reader.locator('.dict-strokes')).toHaveText('雨部 12 畫')
    // a Traditional page is taken at its word: 云 is not offered
    await expect(reader.locator('.dict-choices')).toHaveCount(0)
    expect(release.asked.length).toBe(asked)
  })

  test('offers the words of a phrase that has no entry, the longest first', async () => {
    // (in this window the phrase begins at the foot of one page and ends at the head of the next)
    await lookUp(reader, '美猴王')
    const choices = reader.locator('.dict-choices')
    await expect(choices).toContainText('字典裡沒有「美猴王」，可以查：')
    await expect(choices.locator('button')).toHaveText(['猴王', '猴', '王'])
    await choices.getByRole('button', { name: '猴王' }).click()
    await expect(reader.locator('.dict-body h2')).toHaveText('猴王')
    await expect(reader.locator('.dict-related')).toHaveText([/相似詞\s*猴首/, /相反詞\s*小猴/])
    await expect(choices.getByRole('button', { name: '猴王' })).toHaveAttribute('aria-pressed', 'true')
    expect(await coversWord(reader)).toBe(false)
    // a phrase with nothing in it to look up: the web is offered instead
    await lookUp(reader, '東勝神洲')
    await expect(reader.locator('.dict-nothing')).toContainText('字典裡沒有「東勝神洲」')
    await expect(reader.locator('.dict-nothing').getByRole('button')).toHaveText('在網路上搜尋')
  })

  test('is in the right-click menu too, and not offered for a sentence', async () => {
    await select(reader, '發明萬物', '發明')
    const at = await reader.evaluate(() => {
      const r = (window as any).__folioReader.useReader.getState().selection.clientRect
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })
    await reader.mouse.click(at.x, at.y, { button: 'right' })
    await reader.locator('.menu').getByText('查字典', { exact: true }).click()
    await expect(reader.locator('.dict-body h2')).toHaveText('發明')

    await select(reader, '覆載群生仰至仁，發明萬物皆成善')
    await expect(command(reader)).toHaveCount(0)
    await reader.keyboard.press('d')
    await expect(reader.locator('.dict')).toHaveCount(0)
  })

  test('works by keyboard alone once something is selected', async () => {
    // (the page has the focus before its words are selected, as it has for a reader: given to it
    // more than 300 ms after, it is a click on the page to the selection's menu, which goes)
    await reader.evaluate(() => document.querySelector<HTMLIFrameElement>('.reader-viewport iframe')!.contentWindow!.focus())
    await select(reader, '美猴王')
    await reader.keyboard.press('d')
    await expect(reader.locator('.dict-choices')).toBeVisible()
    // the first of the words offered
    await expect.poll(() => focused(reader)).toBe('猴王')
    await reader.keyboard.press('Enter')
    await expect(reader.locator('.dict-body h2')).toHaveText('猴王')
    const round: string[] = []
    for (let i = 0; i < 5; i++) {
      await reader.keyboard.press('Tab')
      round.push(await focused(reader))
    }
    expect(round).toEqual(['猴', '王', 'the entry', '測試用的國語字典，網址：http://dict.example/', '猴王'])
    // the arrows scroll the entry, not the book
    const place = await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)
    await reader.keyboard.press('ArrowDown')
    await reader.keyboard.press('Escape')
    await expect(reader.locator('.dict')).toHaveCount(0)
    expect(await focused(reader)).toBe('the page')
    expect(await reader.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)).toBe(place)
    // nothing is left marked on the page
    expect(await reader.evaluate(() => [...document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')].every((f) => f.contentDocument!.getSelection()!.isCollapsed))).toBe(true)
  })

  test('stays when the page tells of the same selection once more', async () => {
    await lookUp(reader, '發明萬物', '發明')
    await reader.evaluate(() => {
      for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
        const selection = frame.contentDocument!.getSelection()!
        if (selection.isCollapsed) continue
        const range = selection.getRangeAt(0).cloneRange()
        selection.removeAllRanges()
        selection.addRange(range)
      }
    })
    // (told of 250 ms after the selection last changed)
    await reader.waitForTimeout(600)
    await expect(reader.locator('.dict-body h2')).toHaveText('發明')
    // other words take its place
    await select(reader, '美猴王')
    await expect(reader.locator('.dict')).toHaveCount(0)
  })

  test('is put away when the page turns', async () => {
    await lookUp(reader, '發明萬物', '發明')
    await reader.evaluate(() => void (window as any).__folioReader.getEngine().next())
    await expect(reader.locator('.dict')).toHaveCount(0)
  })

  test('takes the colours of a dark page', async () => {
    const setPage = (background: string): Promise<void> =>
      ctx.library.evaluate(async (background) => {
        const { settings } = await window.folio.getLibrary()
        await window.folio.updateSettings({ reader: { ...settings.reader, background } } as any)
      }, background)
    await setPage('dark')
    await expect(reader.locator('.reader-root')).toHaveClass(/-dark/)
    await lookUp(reader, '發明萬物', '發明')
    const luminance = await reader.evaluate(() => {
      const light = (css: string): number => {
        const c = document.createElement('canvas').getContext('2d')!
        c.fillStyle = css
        c.fillRect(0, 0, 1, 1)
        const [r, g, b] = c.getImageData(0, 0, 1, 1).data
        return (r + g + b) / 3
      }
      const slip = getComputedStyle(document.querySelector('.dict')!)
      const head = getComputedStyle(document.querySelector('.dict-head')!)
      return { slip: light(slip.backgroundColor), head: light(head.backgroundColor), ink: light(slip.color) }
    })
    expect(luminance.slip).toBeLessThan(70)
    expect(luminance.head).toBe(luminance.slip)
    expect(luminance.ink).toBeGreaterThan(180)
    await setPage('light')
    await expect(reader.locator('.reader-root')).toHaveClass(/-light/)
    await reader.close()
  })

  test('opens beside the column in vertical text', async () => {
    const page = await open(ctx, '西遊記', { vertical: true })
    await lookUp(page, '發明萬物', '發明')
    await expect(page.locator('.dict-body h2')).toHaveText('發明')
    const { slip, anchor } = await page.evaluate(() => {
      const r = document.querySelector('.dict')!.getBoundingClientRect()
      const { anchor } = (window as any).__folioReader.useReader.getState().lookup
      return { slip: { left: r.left, right: r.right }, anchor: { flow: anchor.flow, left: anchor.line.left, right: anchor.line.right } }
    })
    expect(anchor.flow).toBe('vertical-rl')
    expect(slip.left >= anchor.right - 1 || slip.right <= anchor.left + 1).toBe(true)
    await expect.poll(() => markInView(page)).toBe(true)
    await page.close()
    await ctx.library.evaluate(async () => {
      const book = (await window.folio.getLibrary()).books.find((b) => b.title === '西遊記')!
      await window.folio.saveBookData(book.id, { chinese: { asked: true } })
    })
  })

  test('finds a Simplified word in its line, and offers what else it may be', async () => {
    const page = await open(ctx, '西游记')
    await lookUp(page, '白云浮玉', '云')
    await expect(page.locator('.dict-body h2')).toHaveText('雲')
    await expect(page.locator('.dict-choices button')).toHaveText(['雲', '云'])
    await page.locator('.dict-choices button', { hasText: '云' }).click()
    await expect(page.locator('.dict-body h2')).toHaveText('云')

    await lookUp(page, '发明万物', '发明')
    await expect(page.locator('.dict-body h2')).toHaveText('發明')
    await expect(page.locator('.dict-sense.here')).toContainText('發明萬物皆成善')
    await page.close()
  })

  test('has its own dictionary for English, and shows a word’s own entry before the one it is a form of', async () => {
    let page = await open(ctx, "Alice's Adventures in Wonderland")
    await lookUp(page, 'she saw maps', 'saw')
    const offer = page.locator('.dict-offer')
    await expect(offer).toContainText('下載英漢字典')
    await expect(offer).toContainText('MIT')
    await offer.getByRole('button', { name: '下載', exact: true }).click()
    await expect(page.locator('.dict-entry h2')).toHaveText(['saw', 'see'])
    await expect(page.locator('.dict-form')).toHaveText('saw：see 的過去式')
    // glosses in the interface's characters, over the English
    await expect(page.locator('.dict-glosses').first()).toContainText('鋸子')
    await lookUp(page, 'mice and rabbits', 'rabbits')
    await expect(page.locator('.dict-entry h2')).toHaveText(['rabbit'])
    await expect(page.locator('.dict-form')).toHaveText('rabbits：rabbit 的複數')
    await lookUp(page, 'White Rabbit')
    await expect(page.locator('.dict-choices button')).toHaveText(['White', 'Rabbit'])

    // how a word is said is set in the slip's own font: θ and ŋ came from Times New Roman
    await lookUp(page, 'few things', 'things')
    await expect(page.locator('.dict-phonetic')).toHaveText('/ˈθiŋ/')
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('DOM.enable')
    await cdp.send('CSS.enable')
    const glyphs = async (): Promise<{ own: number; other: number }> => {
      const { root } = await cdp.send('DOM.getDocument')
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '.dict-phonetic' })
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })
      const own = fonts.find((f) => f.familyName === 'Charis SIL')?.glyphCount ?? 0
      // (Charis SIL's files have no Greek: θ is Palatino Linotype's, or Source Serif 4's)
      const greek = fonts.find((f) => /^(Palatino Linotype|Source Serif 4)/.test(f.familyName))?.glyphCount ?? 0
      return { own: own + greek, other: fonts.reduce((sum, f) => sum + f.glyphCount, 0) - own - greek }
    }
    // all but the stress mark, which none of the files has
    await expect.poll(glyphs).toEqual({ own: 5, other: 1 })
    await cdp.detach()
    await page.close()

    // an English interface reads the English first
    await ctx.library.evaluate(() => window.folio.updateSettings({ language: 'en' }))
    page = await open(ctx, "Alice's Adventures in Wonderland")
    await lookUp(page, 'mice and rabbits', 'rabbits')
    await expect(page.locator('.dict-form')).toHaveText('rabbits: plural of rabbit')
    expect(await page.locator('.dict-entry > div').evaluateAll((els) => els.map((el) => el.className))).toEqual(['dict-definitions', 'dict-glosses'])
    await page.close()
    await ctx.library.evaluate(() => window.folio.updateSettings({ language: 'zh-TW' }))
  })

  test('looks up the words of a note in the note’s place, and goes back to it', async () => {
    await ctx.library.evaluate(async (path) => window.folio.importFiles([path]), await notedBook())
    await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.every((b) => b.metadataReady))).toBe(true)
    let page = await open(ctx, '有註釋的書')
    const note = page.locator('.book-note')
    const entry = page.locator('.dict')
    const menu = page.locator('.note-words button')
    /** Opens a note and double-clicks a word of it. */
    const choose = async (n: number, word: string): Promise<void> => {
      await page.frameLocator('.reader-viewport iframe').locator(`#m${n}`).click()
      await expect(page.locator('.book-note')).toBeVisible()
      await chooseIn(word)
    }
    const chooseIn = async (word: string, button: 'left' | 'right' = 'left'): Promise<void> => {
      await page.locator('.book-note').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
      const at = await page.evaluate((word) => {
        const texts = document.createTreeWalker(document.querySelector('.book-note-text')!, NodeFilter.SHOW_TEXT)
        const text = texts.nextNode() as Text
        const range = document.createRange()
        range.setStart(text, text.data.indexOf(word))
        range.setEnd(text, text.data.indexOf(word) + word.length)
        const { x, y, width, height } = range.getBoundingClientRect()
        return { x: x + width / 4, y: y + height / 2 }
      }, word)
      if (button === 'left') await page.mouse.dblclick(at.x, at.y)
      else await page.mouse.click(at.x, at.y, { button })
      await expect.poll(() => page.evaluate(() => document.getSelection()!.toString().trim())).toBe(word)
    }

    // by the menu over the word: the entry is beside the mark's line, where the note was
    await choose(1, '發明')
    await expect(menu).toHaveText(['查字典', '複製'])
    await expect(page.locator('.note-words')).toHaveAttribute('aria-label', '選取的文字')
    await menu.first().click()
    await expect(page.locator('.dict-body h2')).toHaveText('發明')
    await expect(note).toBeHidden()
    expect(await coversWord(page)).toBe(false)
    // (the sense its line uses is told by the words round it, in the note)
    await expect(page.locator('.dict-sense.here')).toContainText('發明萬物皆成善')
    // Esc puts one away at a time: the entry, then the note
    await page.keyboard.press('Escape')
    await expect(entry).toHaveCount(0)
    await expect(note).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(note).toHaveCount(0)

    // by the D key, in English, and back by the button; a press on the page puts both away
    await choose(2, 'countenance')
    await page.keyboard.press('d')
    await expect(page.locator('.dict-body h2')).toHaveText('countenance')
    // (the entry has the focus: the way back lies over none of the ring round it, nor does the headword)
    const ring = await page.evaluate(() => {
      const [back, body, head] = ['.dict-back', '.dict-body', '.dict-head'].map((part) => document.querySelector(part)!)
      const { borderTopWidth, backgroundClip } = getComputedStyle(head)
      return { focused: document.activeElement === body, room: body.getBoundingClientRect().top >= back.getBoundingClientRect().bottom, head: [borderTopWidth, backgroundClip] }
    })
    expect(ring).toEqual({ focused: true, room: true, head: ['2px', 'padding-box'] })
    await page.locator('.dict-back').click()
    await expect(note).toBeVisible()
    await page.keyboard.press('d')
    await expect(entry).toBeVisible()
    await page.locator('.reader-viewport iframe').click({ position: { x: 40, y: 500 } })
    await expect(entry).toHaveCount(0)
    await expect(note).toHaveCount(0)

    // by a right click; Esc puts that menu away first, then the one over the word
    await choose(1, '發明')
    await expect(menu).toHaveCount(2)
    await chooseIn('發明', 'right')
    await expect(page.locator('.menu .menu-item')).toHaveText(['查字典', '複製'])
    await page.keyboard.press('Escape')
    await expect(page.locator('.menu')).toHaveCount(0)
    await expect(note).toBeVisible()
    await chooseIn('發明', 'right')
    await page.locator('.menu .menu-item').first().click()
    await expect(page.locator('.dict-body h2')).toHaveText('發明')
    await page.keyboard.press('Escape')
    await expect(note).toBeVisible()

    // (not the real clipboard)
    await page.evaluate(() => (navigator.clipboard.writeText = async (text) => void ((window as any).__copied = text)))
    await chooseIn('萬物')
    await menu.last().click()
    expect(await page.evaluate(() => (window as any).__copied)).toBe('萬物')
    await expect(note).toBeVisible()
    await page.keyboard.press('Escape')
    // copied from the keyboard as from the menu, without the readings of its characters
    await page.frameLocator('.reader-viewport iframe').locator('#m3').click()
    await expect(note).toContainText('落')
    const copied = await page.evaluate(() => {
      const text = document.querySelector('.book-note-text')!
      document.getSelection()!.selectAllChildren(text.querySelector('p') ?? text)
      const e = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })
      text.dispatchEvent(e)
      return [e.defaultPrevented, e.clipboardData!.getData('text/plain')]
    })
    expect(copied).toEqual([true, '花瓣落。'])
    await page.close()

    // scrolled, and in vertical lines
    for (const how of ['scrolled', 'vertical'] as const) {
      await ctx.library.evaluate((mode) => window.folio.updateSettings({ reader: { scrollMode: mode } } as never), how === 'scrolled' ? 'vertical' : 'paged')
      page = await open(ctx, '有註釋的書', how === 'vertical' ? { vertical: true } : {})
      await choose(1, '發明')
      await page.keyboard.press('d')
      await expect(page.locator('.dict-body h2'), how).toHaveText('發明')
      expect(await coversWord(page), how).toBe(false)
      await page.keyboard.press('Escape')
      await expect(page.locator('.book-note'), how).toBeVisible()
      await page.close()
    }
  })

  test('in Simplified Chinese offers the English dictionary alone, and the Chinese one again when the language is changed back', async () => {
    const { library } = ctx
    const speak = (language: 'zh-TW' | 'zh-CN'): Promise<unknown> => library.evaluate((language) => window.folio.updateSettings({ language }), language)
    const chineseOne = /教育部|國語|国语|辞典|重編|重编/
    expect(kept()).toEqual(['test-en.db', 'test-zh.db'])
    const page = await open(ctx, '西遊記')
    await lookUp(page, '發明萬物', '發明')
    await expect(page.locator('.dict-body h2')).toHaveText('發明')

    // an entry that is open goes as the language changes
    await speak('zh-CN')
    await expect(page.locator('.dict')).toHaveCount(0)
    expect(await page.evaluate(() => (window as any).__folioReader.useReader.getState().lookup)).toBeNull()
    // Chinese words keep the other commands
    await select(page, '發明萬物', '發明')
    await expect(page.locator('.sel-actions')).toContainText('复制')
    await expect(command(page)).toHaveCount(0)
    await page.keyboard.press('d')
    await page.waitForTimeout(300)
    await expect(page.locator('.dict')).toHaveCount(0)
    const at = await page.evaluate(() => {
      const r = (window as any).__folioReader.useReader.getState().selection.clientRect
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })
    await page.mouse.click(at.x, at.y, { button: 'right' })
    await expect(page.locator('.menu')).toContainText('复制')
    await expect(page.locator('.menu')).not.toContainText('查词典')
    await page.keyboard.press('Escape')

    // Settings lists the English dictionary
    await library.keyboard.press('Control+,')
    const english = library.locator('.settings-card', { hasText: 'ECDICT' })
    await expect(english).toContainText('已下载')
    await expect(library.locator('body')).not.toContainText(chineseOne)

    // the first English word offers the English dictionary, and names no other
    await english.getByRole('button', { name: /^移除/ }).click()
    await expect(english).not.toContainText('已下载')
    const alice = await open(ctx, "Alice's Adventures in Wonderland")
    await lookUp(alice, 'she saw maps', 'saw')
    await expect(alice.locator('.dict-offer')).toContainText('下载英汉词典')
    await expect(alice.locator('.dict-offer')).not.toContainText(chineseOne)
    await alice.locator('.dict-offer').getByRole('button', { name: '下载', exact: true }).click()
    await expect(alice.locator('.dict-glosses').first()).toContainText('锯子')
    await alice.close()
    // an English word in a Chinese book (the book has none: asked for as if one were selected)
    await page.evaluate(({ x, y }) => {
      const rect = new DOMRect(x - 10, y - 10, 20, 20)
      const lookup = { id: -1, dictionary: 'en', text: 'saw', before: '', after: '', anchor: { rect, line: rect, flow: 'horizontal' } }
      ;(window as any).__folioReader.useReader.setState({ selection: null, lookup })
    }, at)
    await expect(page.locator('.dict-glosses').first()).toContainText('锯子')

    // the Chinese one stayed on this PC: it is back with the language, without a download
    expect(kept()).toEqual(['test-en.db', 'test-zh.db'])
    const asked = release.asked.length
    await speak('zh-TW')
    // (the English entry stays, its glosses in the characters of the interface)
    await expect(page.locator('.dict-glosses').first()).toContainText('鋸子')
    await expect(library.locator('.settings-card', { hasText: '重編國語辭典修訂本' })).toContainText('已下載')
    await lookUp(page, '發明萬物', '發明')
    await expect(page.locator('.dict-body h2')).toHaveText('發明')
    expect(release.asked.length).toBe(asked)
    await page.close()
  })

  test('looks words up in a PDF too', async () => {
    const page = await openReader(ctx.app, ctx.library, 'Sample PDF')
    await page.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
    await page.evaluate(async () => {
      const { getEngine } = (window as any).__folioReader
      const found: any[] = []
      await getEngine().search('White Rabbit', (r: any[]) => void found.splice(0, found.length, ...r), new AbortController().signal)
      await getEngine().goTo(found[0].location)
    })
    const word = (): Promise<{ x: number; y: number } | null> =>
      page.evaluate(() => {
        for (const span of document.querySelectorAll('.textLayer span')) {
          const node = span.firstChild
          const at = node?.nodeType === 3 ? node.nodeValue!.indexOf('Rabbit') : -1
          if (at < 0) continue
          const range = document.createRange()
          range.setStart(node!, at)
          range.setEnd(node!, at + 6)
          const r = range.getBoundingClientRect()
          if (r.left > 0 && r.right < innerWidth && r.top > 60 && r.bottom < innerHeight - 40) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
        }
        return null
      })
    await expect.poll(word, { timeout: 30_000 }).not.toBeNull()
    // (the page slides in: take the word once it has stopped)
    await page.waitForTimeout(800)
    const at = (await word())!
    await page.mouse.dblclick(at.x, at.y)
    await command(page).click()
    await expect(page.locator('.dict-entry h2')).toHaveText(['rabbit'])
    expect(await coversWord(page)).toBe(false)
    await page.close()
  })

  test('Settings shows the dictionaries on this PC, their licence, and removes one', async () => {
    const { library } = ctx
    expect(kept()).toEqual(['test-en.db', 'test-zh.db'])
    await library.keyboard.press('Control+,')
    const card = library.locator('.settings-card', { hasText: '重編國語辭典修訂本' })
    await expect(card).toContainText('已下載，占用 16 KB')
    await card.getByRole('button', { name: /^檢視授權條款/ }).click()
    await expect(library.locator('.legal-dialog')).toContainText('The licence of the test dictionary.')
    await library.keyboard.press('Escape')
    await expect(library.locator('.legal-dialog')).toHaveCount(0)

    await card.getByRole('button', { name: /^移除/ }).click()
    await expect(card).toContainText('占用 16 KB')
    await expect(card).not.toContainText('已下載')
    expect(kept()).toEqual(['test-en.db'])
    await expect(library.locator('.settings-card', { hasText: 'ECDICT' })).toContainText('已下載')

    // gone from the books too, and can be had again from here
    const page = await open(ctx, '西遊記')
    await lookUp(page, '發明萬物', '發明')
    await expect(page.locator('.dict-offer')).toBeVisible()
    await card.getByRole('button', { name: /^下載/ }).click()
    await expect(card).toContainText('已下載')
    // the slip that was offering it has the entry now
    await expect(page.locator('.dict-body h2')).toHaveText('發明')
    await page.close()
  })
})
