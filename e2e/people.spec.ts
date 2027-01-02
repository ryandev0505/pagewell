import { expect, Locator, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { blackPng, launchApp, Launched, openReader, selectWords } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// Somebody's name pressed in a Chinese novel, and the card that says who it is.

const PEOPLE = ['林婉蘭', '陳大山', '許文清', '趙小虎', '沈月娥', '周明德', '吳阿財']
const LINES: ((a: string, b: string) => string)[] = [
  (a, b) => `${a}推門進來，看見${b}還坐在燈下，便說道：「雨下大了，今晚先別走。」`,
  (a) => `${a}笑道：「我等的人還沒到，走了豈不是白來一趟。」`,
  (a, b) => `屋裡靜了一會兒。${a}把燈撥亮，又問道：「他說過幾時來嗎？」${b}搖了搖頭。`,
  (a) => `${a}嘆道：「那就再等一等，橫豎天也快亮了。」`,
  (a, b) => `${a}聽了這話，半天沒有作聲。${b}說道：「你要是累了，就先去歇著。」`,
  (a) => `門外的狗叫了兩聲，${a}喝道：「誰在那裡？」沒有人答應。`
]
/** Some pages of talk among them, each of them in turn. */
const talk = (many: number, among = PEOPLE, from = 0): string[] =>
  Array.from({ length: many }, (_, i) => LINES[i % LINES.length](among[(from + i) % among.length], among[(from + i * 2 + 1) % among.length]))
const paragraphs = (lines: string[]): string => lines.map((line) => `<p>${line}</p>`).join('\n')

/** Ways a page's text is another than what its file has, each with a name in it. */
const ODD = `<p id="soft">門外，林\u00ad婉\u00ad蘭來了。</p>
<p id="ruby">門外，<ruby>林<rt>ㄌㄧㄣˊ</rt></ruby><ruby>婉<rt>ㄨㄢˇ</rt></ruby><ruby>蘭<rt>ㄌㄢˊ</rt></ruby>來了。</p>
<p id="mark">門外，許文清<a href="notes.xhtml#n1"><sup>1</sup></a>來了。</p>
<p id="inside">門外，許文<sup>[2]</sup>清來了。</p>
<p id="cut">門外，沈<b>月</b><i>娥</i>來了。</p>
<p id="wrapped">門外，趙小
      虎來了。</p>
<p id="spaced">門外，陳 大 山來了。</p>
<p id="initial"><img alt="周" src="p.png" style="float: left; height: 2em; width: 2em"/>明德來了。</p>
<p id="unknown">門外，林婉<img src="p.png" style="height: 1em; width: 1em"/>蘭來了。</p>
<p id="link">門外，<a href="c1.xhtml">陳大山</a>來了。</p>
<p id="broken">門外，周明<br/>德來了。</p>
<p id="indent">　　許文清來了。</p>
<p id="dashes">她等的人——林婉蘭——來了。</p>
<p id="run">吳阿財走了。
　　過了一會，陳大山來了。</p>
<div>桌上有一張紙<p>寫著三行字</p>墨還沒有乾</div>
<table><tr><td>初一</td><td>晴</td></tr></table>
<p id="after">到了最後，許文清來了。</p>`

/** What a book's styles hide: its print edition's words, a riddle's answer. (The last is seen: another style shows it.) */
const UNSEEN = `<p class="print">許文清就是兇手。</p><div style="display: none"><p>林婉蘭是公主。</p></div><p id="late" class="late">沈月娥早就死了。</p><p class="print web">周明德來了。</p>`
// (and a paragraph is on one page, whatever its size)
const STYLES = '.print { display: none } .web { display: block } @media (min-width: 1px) { p.late { visibility: hidden } } @media print { #after { display: none } } p { break-inside: avoid }'

const FILES: [name: string, title: string | null, body: string][] = [
  // (not in the contents)
  ['blurb', null, '<p>林婉蘭最後嫁給了許文清，兇手是陳大山。</p>'],
  ['preface', '推薦序', '<h2>推薦序</h2><p>這本書裡，林婉蘭其實是失散多年的公主。林婉蘭道：「原來如此。」</p>'],
  ['c1', '第一章 風雪夜歸人', `<h2>第一章 風雪夜歸人</h2><p>這位姑娘名叫林婉蘭，年方十九，是鎮上米行周掌櫃的女兒。</p>${paragraphs(talk(60))}`],
  ['c2', '第二章 舊信', `<h2>第二章 舊信</h2>${paragraphs(talk(60, PEOPLE, 3))}`],
  ['c3', '第三章 怪字', `<h2>第三章 怪字</h2>${UNSEEN}${ODD}${paragraphs(talk(24, PEOPLE, 1))}`],
  ['c4', '第四章 不速之客', `<h2>第四章 不速之客</h2><p>第二天，來了一個生人，叫做馬天佑。馬天佑道：「打擾了。」林婉蘭道：「請坐。」</p>${paragraphs(talk(18, [...PEOPLE, '馬天佑']))}`],
  // (the last words of the story are in the file of the notes, where the book was cut)
  ['notes', '註釋', '<p>天亮以後，馬天佑牽著馬走了。</p><h2 id="notes">註釋</h2><div id="n1"><p>許文清：陳大山的仇人，後來死於火災。</p></div>']
]

/** A short novel of our own, as its publisher might have made it. */
async function novel(title: string, language: string): Promise<string> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
  const items = FILES.map(([name]) => `<item id="${name}" href="${name}.xhtml" media-type="application/xhtml+xml"/>`).join('')
  zip.file(
    'c.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">${title}</dc:identifier><dc:title>${title}</dc:title><dc:language>${language}</dc:language></metadata><manifest>${items}<item id="p" href="p.png" media-type="image/png"/><item id="css" href="styles/book.css" media-type="text/css"/><item id="nav" href="nav.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine>${FILES.map(([name]) => `<itemref idref="${name}"/>`).join('')}</spine></package>`
  )
  const listed = FILES.filter(([, title]) => title)
  zip.file('nav.xhtml', `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>${listed.map(([name, title]) => `<li><a href="${name}.xhtml${name === 'notes' ? '#notes' : ''}">${title}</a></li>`).join('')}</ol></nav></body></html>`)
  for (const [name, title, body] of FILES) zip.file(`${name}.xhtml`, `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${title ?? ''}</title><link rel="stylesheet" type="text/css" href="styles/book.css"/></head><body>${body}</body></html>`)
  zip.file('p.png', blackPng(40))
  zip.file('styles/book.css', STYLES)
  const path = join(mkdtempSync(join(tmpdir(), 'pagewell-people-')), `${title}.epub`)
  writeFileSync(path, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }))
  return path
}

const BOOK = '風雪夜歸人'
/** (one whose file says it is in English: its dashes are held, its words hyphenated) */
const MISNAMED = '無名的書'
/** A novel as it is saved from the web: its blurb before chapter one, a scene with the end in it, and a word of the author's after it. */
const SAVED = '米行的女兒'
function saved(): string {
  const blurb = [...talk(60), '林婉蘭其實是失散多年的公主，最後嫁給了許文清。', '兇手是陳大山。']
  const text = [`《${SAVED}》`, '作者：某人', '', ...blurb, '', '第一章 風', ...talk(40), 'PS：下一章林婉蘭要嫁給許文清，求月票！', '', '第二章 雨', ...talk(40, PEOPLE, 2), '', '第三章 雪', ...talk(40, PEOPLE, 4)]
  const path = join(mkdtempSync(join(tmpdir(), 'pagewell-people-')), `${SAVED}.txt`)
  writeFileSync(path, text.join('\n'))
  return path
}

let ctx: Launched
test.beforeAll(async () => {
  ctx = await launchApp()
  await ctx.library.evaluate((p) => window.folio.importFiles(p), [await novel(BOOK, 'zh-TW'), await novel(MISNAMED, 'en'), saved()])
  await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(3)
})
test.afterAll(async () => {
  await ctx.app.close()
})

interface How {
  title?: string
  on?: boolean
  chinese?: object
  reader?: object
}

/** Opens the novel, its people known unless they aren't asked for. */
async function open({ title = BOOK, on = true, chinese = {}, reader = {} }: How = {}): Promise<Page> {
  await ctx.library.evaluate(
    async ({ title, on, chinese, reader }) => {
      await window.folio.updateSettings({ reader: { scrollMode: 'paged', background: 'light', ...reader, whoIsThis: on } } as any)
      const book = (await window.folio.getLibrary()).books.find((b) => b.title === title)!
      await window.folio.saveBookData(book.id, { chinese: { asked: true, ...chinese }, annotations: [], location: undefined } as any)
    },
    { title, on, chinese, reader }
  )
  const page = await openReader(ctx.app, ctx.library, title)
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(String(err)))
  ;(page as any).errors = errors
  await page.waitForFunction(() => {
    const s = (window as any).__folioReader?.useReader.getState()
    return s?.status === 'ready' && !!s.relocation
  })
  if (on) await known(page)
  return page
}

/** Waits until the book's people are known, and the names in the chapters shown. */
const known = (page: Page): Promise<unknown> =>
  page.waitForFunction(
    () => {
      const { useReader, getEngine } = (window as any).__folioReader
      const engine = getEngine()
      return useReader.getState().people > 0 && engine.rendition.getContents().every((c: any) => engine.names.names.get(c.sectionIndex)?.length)
    },
    null,
    { timeout: 30_000 }
  )

async function done(page: Page): Promise<void> {
  expect((page as any).errors).toEqual([])
  await page.close()
}

const state = (page: Page): Promise<any> =>
  page.evaluate(() => {
    const s = (window as any).__folioReader.useReader.getState()
    return { place: s.relocation?.location, person: s.person?.name ?? null, selection: s.selection?.text ?? null, panel: s.panel, annotation: !!s.activeAnnotation, chrome: s.chromeVisible }
  })

/** The place shown once the pages have come to rest. */
async function restsAt(page: Page): Promise<string> {
  let last = ''
  await expect
    .poll(async () => {
      const before = last
      last = String((await state(page)).place)
      return last === before
    }, { intervals: [300] })
    .toBe(true)
  return last
}

async function chapter(page: Page, name: string): Promise<void> {
  await page.evaluate((name) => (window as any).__folioReader.getEngine().goTo(`${name}.xhtml`), name)
  await restsAt(page)
}

/** Where a letter of some words on the page is in the window; the words `within` an element, `nth` of those in view. */
async function spot(page: Page, words: string, letter = 0, { within = 'body', nth = 0 } = {}): Promise<[number, number]> {
  const at = await page.waitForFunction(
    ({ words, letter, within, nth }) => {
      const room = (document.querySelector('.reader-viewport .epub-container') ?? document.querySelector('.reader-viewport')!).getBoundingClientRect()
      let n = 0
      for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
        const doc = frame.contentDocument
        const root = doc?.querySelector(within)
        if (!doc || !root) continue
        const over = frame.getBoundingClientRect()
        const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
          for (let i = node.data.indexOf(words); i >= 0; i = node.data.indexOf(words, i + 1)) {
            const range = doc.createRange()
            range.setStart(node, i + letter)
            range.setEnd(node, i + letter + 1)
            const r = range.getBoundingClientRect()
            const [x, y] = [over.left + r.left + r.width / 2, over.top + r.top + r.height / 2]
            // (in view, with nothing over it)
            if (r.width && x > room.left && x < room.right && y > room.top && y < room.bottom && document.elementFromPoint(x, y) === frame && n++ === nth) return [x, y]
          }
        }
      }
      return null
    },
    { words, letter, within, nth }
  )
  return (await at.jsonValue()) as [number, number]
}

/** The words that are marked as a name under the mouse, without the glosses among them. */
const marked = (page: Page): Promise<string | null> =>
  page.evaluate(() => {
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
      const names = (frame.contentWindow as any).CSS.highlights.get('folio-name')
      if (!names) continue
      const copy = [...names][0].cloneContents()
      for (const gloss of copy.querySelectorAll('rt, rp, sup')) gloss.remove()
      return copy.textContent.replace(/[\s\u00ad\u200b\u2060]/g, '')
    }
    return null
  })

/** Moves the mouse to a place, and says what is marked there. */
async function under(page: Page, at: [number, number]): Promise<string | null> {
  await page.mouse.move(at[0] + 3, at[1] - 2)
  await page.mouse.move(...at)
  await page.waitForTimeout(150)
  return marked(page)
}

const title = (page: Page) => page.locator('.person h2')

/** Makes the window another size, and says which it had. */
async function resize(page: Page, [width, height]: number[]): Promise<number[]> {
  const was = await ctx.app.evaluate(
    ({ BrowserWindow }, { url, size }) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === url)!
      const was = win.getContentSize()
      win.setContentSize(size[0], size[1])
      return was
    },
    { url: page.url(), size: [width, height] }
  )
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
  await restsAt(page)
  return was
}

test('without the setting nothing is read, listened to or marked', async () => {
  const page = await open({ on: false })
  await chapter(page, 'c1')
  await page.waitForTimeout(1500)
  expect(page.workers()).toHaveLength(0)
  const at = await spot(page, '林婉蘭')
  expect(await under(page, at)).toBeNull()
  await page.mouse.click(...at)
  await page.waitForTimeout(500)
  await expect(title(page)).toHaveCount(0)
  expect(await page.evaluate(() => (window as any).__folioReader.getEngine().people)).toBeNull()
  // switched on with the book open, and off again
  await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { whoIsThis: true } } as any))
  await known(page)
  expect(await under(page, at)).toBe('林婉蘭')
  expect(page.workers()).toHaveLength(1)
  await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { whoIsThis: false } } as any))
  await expect.poll(() => page.workers().length).toBe(0)
  expect(await marked(page)).toBeNull()
  expect(await under(page, [at[0] + 1, at[1] + 1])).toBeNull()
  await done(page)
})

test('what stands round the story is told from it', async () => {
  const page = await open()
  const files = await page.evaluate(async () => {
    const taken = await (window as any).__folioReader.getEngine().names.take(new AbortController().signal)
    return taken.map(({ text, kind, headings }: any) => ({ kind, apart: headings.map(([from, to]: [number, number]) => text.slice(from, to).trim()), starts: text.slice(0, 8) }))
  })
  expect(files.map(({ kind }: any) => kind)).toEqual(['other', 'other', 'story', 'story', 'story', 'story', 'story'])
  expect(files[2].apart).toEqual(['第一章風雪夜歸人'])
  // what the page doesn't show is in none of it
  const third = await page.evaluate(async () => (await (window as any).__folioReader.getEngine().names.take(new AbortController().signal))[4].text.slice(0, 40))
  expect(third).toMatch(/^第三章怪字\n周明德來了。\n門外，/)
  // a note of another file's mark, and the title over it; not the story before them
  expect(files[6]).toEqual({ kind: 'story', starts: '天亮以後，馬天佑', apart: ['註釋\n許文清：陳大山的仇人，後來死於火災。'] })
  await done(page)
})

test('a name pressed has a card of what came before it, and nothing of the preface', async () => {
  const page = await open()
  await chapter(page, 'c1')
  const at = await spot(page, '林婉蘭', 1)
  expect(await under(page, at)).toBe('林婉蘭')
  // (beside it, nothing)
  expect(await under(page, await spot(page, '姑娘'))).toBeNull()
  // the first time the story has it, whatever the blurb, the preface and the notes say
  await page.mouse.click(...at)
  await expect(title(page)).toHaveText('林婉蘭')
  await expect(page.locator('.person')).toContainText('這裡是第一次出現')
  await expect(page.locator('.person-line')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(title(page)).toHaveCount(0)

  await chapter(page, 'c4')
  await page.mouse.click(...(await spot(page, '林婉蘭')))
  await expect(title(page)).toHaveText('林婉蘭')
  const card = page.locator('.person')
  await expect(card).toContainText('第一章初次出現')
  await expect(card).toContainText('這位姑娘名叫林婉蘭，年方十九')
  for (const told of ['公主', '嫁給', '兇手', '火災', '馬天佑']) await expect(card).not.toContainText(told)
  await expect(card).toHaveAttribute('aria-label', '林婉蘭是誰？')
  // somebody they are seen with, and back
  const other = page.locator('.person-with button').first()
  const name = (await other.textContent())!
  await other.click()
  await expect(title(page)).toHaveText(name)
  await page.click('.person-back')
  await expect(title(page)).toHaveText('林婉蘭')
  // a sentence pressed is gone to, and the way back returns
  const was = (await state(page)).place
  await page.click('.person-line')
  await expect(title(page)).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => (window as any).__folioReader.useReader.getState().relocation?.chapterLabel)).toBe('第一章 風雪夜歸人')
  await spot(page, '這位姑娘名叫林婉蘭')
  await page.locator('.jump-history button, .jump-btn, [class*="jump"] button').first().click()
  await expect.poll(async () => (await state(page)).place).toBe(was)
  await done(page)
})

test('a card tells nothing of the blurb of a novel saved from the web, nor of what its author adds', async () => {
  const kindsIn = (page: Page): Promise<string[]> =>
    page.evaluate(async () => {
      const taken = await (window as any).__folioReader.getEngine().names.take(new AbortController().signal)
      return taken.map(({ text, kind, headings }: any) => `${kind} ${headings.map(([from, to]: [number, number]) => text.slice(from, to).trim().slice(0, 8)).join(', ')}`)
    })
  const simplified = await open({ title: SAVED, chinese: { simplified: true } })
  expect(await kindsIn(simplified)).toEqual(['other 米行的女儿', 'story 第一章风, PS：下一章林婉', 'story 第二章雨', 'story 第三章雪'])
  await done(simplified)
  const page = await open({ title: SAVED })
  expect(await kindsIn(page)).toEqual(['other 米行的女兒', 'story 第一章風, PS：下一章林婉', 'story 第二章雨', 'story 第三章雪'])
  await page.evaluate(() => (window as any).__folioReader.getEngine().goTo('text/ch0003.xhtml'))
  await restsAt(page)
  await page.mouse.click(...(await spot(page, '林婉蘭')))
  const card = page.locator('.person')
  await expect(card).toContainText('第一章初次出現')
  for (const told of ['公主', '嫁給', '兇手']) await expect(card).not.toContainText(told)
  await page.click('.person-places-all')
  await expect(page.locator('.person-places .person-line').first()).toBeVisible()
  for (const told of ['公主', '嫁給', '兇手']) await expect(card).not.toContainText(told)
  await done(page)
})

test('a card has one to three passages and the last scene, and the way to the rest where there are more', async () => {
  const page = await open()
  const lines = page.locator('.person-line')
  const all = page.locator('.person-places-all')
  // somebody just met: all there is
  await chapter(page, 'c4')
  await page.mouse.click(...(await spot(page, '馬天佑', 0, { nth: 1 })))
  await expect(title(page)).toHaveText('馬天佑')
  await expect(lines).toHaveCount(1)
  await expect(lines).toContainText('來了一個生人，叫做馬天佑')
  await expect(page.locator('.person')).not.toContainText('上次出現')
  await expect(all).toHaveCount(0)
  await page.waitForTimeout(350)
  await page.keyboard.press('Escape')
  await expect(title(page)).toHaveCount(0)
  // somebody met often: the first is the largest, and only the last scene says that it is that
  await page.mouse.click(...(await spot(page, '林婉蘭')))
  await expect(title(page)).toHaveText('林婉蘭')
  await expect(all).toBeVisible()
  const told = await lines.evaluateAll((els) =>
    els.map((el) => ({
      main: el.matches('.main'),
      last: el.textContent!.startsWith('上次出現'),
      size: parseFloat(getComputedStyle(el.querySelector('.person-words')!).fontSize),
      name: el.querySelector('b')!.textContent,
      chapter: el.querySelector('.person-chapter')!.textContent
    }))
  )
  expect(told.length).toBeGreaterThan(1)
  expect(told.length).toBeLessThanOrEqual(4)
  expect(told.map(({ main }) => main)).toEqual(told.map((_, i) => i === 0))
  for (const { size } of told.slice(1)) expect(size).toBeLessThan(told[0].size)
  expect(told.slice(0, -1).some(({ last }) => last)).toBe(false)
  expect(told.filter(({ last }) => !last).length).toBeLessThanOrEqual(3)
  for (const { name, chapter } of told) {
    expect(name).toContain('林婉蘭')
    expect(chapter).toMatch(/^第[一二三]章$/)
  }
  // how often is said once, with the way to all of them
  const times = await page.evaluate(async () => {
    const { useReader, getEngine } = (window as any).__folioReader
    const { name, place } = useReader.getState().person
    return (await getEngine().people.card(name, place)).times
  })
  await expect(page.locator('.person-head p > *')).toHaveText(['第一章初次出現', `提過 ${times} 次`, '看全部'])
  await expect(page.locator('.person-body')).not.toContainText(new RegExp(`${times}.*${times}`))
  await expect(all).toHaveAccessibleName('看全部提過的地方')
  await done(page)
})

test('a card that goes on past its edge fades there, and the way to all places is in view', async () => {
  const page = await open()
  const was = await resize(page, [560, 440])
  await chapter(page, 'c4')
  await page.mouse.click(...(await spot(page, '林婉蘭')))
  await expect(title(page)).toHaveText('林婉蘭')
  const body = page.locator('.person-body')
  const inView = (el: Locator): Promise<boolean> =>
    el.evaluate((el) => {
      const [a, b] = [el.getBoundingClientRect(), el.closest('.person-body')!.getBoundingClientRect()]
      return a.top >= b.top && a.bottom <= b.bottom && a.left >= b.left && a.right <= b.right
    })
  /** How much the text fades above and below, and how much of it there is past the edges. */
  const edges = (at: number): Promise<number[]> =>
    body.evaluate(async (el, at) => {
      el.scrollTop = at
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      return ['::before', '::after'].map((edge) => Number(getComputedStyle(el, edge).opacity))
    }, at)
  const hidden = await body.evaluate((el) => el.scrollHeight - el.clientHeight)
  expect(hidden).toBeGreaterThan(100)
  const all = page.locator('.person-places-all')
  expect(await inView(all)).toBe(true)
  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion })
    expect(await edges(0)).toEqual([0, 1])
    expect(await edges(hidden / 2)).toEqual([1, 1])
    // (the room under the last line is no more of it)
    expect(await edges(hidden - 16)).toEqual([1, 0])
    expect(await edges(hidden)).toEqual([1, 0])
  }
  await page.emulateMedia({ reducedMotion: null })
  // what the keys come to is clear of both edges, or stands above them where it is higher than that
  await edges(0)
  await all.focus()
  const last = page.locator('.person-with button').last()
  for (let i = 0; i < 20 && !(await last.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press('Tab')
    const clear = await page.evaluate(async () => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      const el = document.activeElement!
      const body = el.closest('.person-body')!
      const [a, b] = [el.getBoundingClientRect(), body.getBoundingClientRect()]
      const fades = (edge: string): boolean => Number(getComputedStyle(body, edge).opacity) > 0
      const over = Number(getComputedStyle(el).zIndex) > Number(getComputedStyle(body, '::after').zIndex)
      return over && (a.height > b.height - 64 || (a.top - b.top >= (fades('::before') ? 32 : 2) && b.bottom - a.bottom >= (fades('::after') ? 32 : 2)))
    })
    expect(clear).toBe(true)
  }
  await expect(last).toBeFocused()
  // in the colours of a contrast theme nothing is made paler
  await page.emulateMedia({ forcedColors: 'active' })
  expect(await body.evaluate((el) => ['::before', '::after'].map((edge) => getComputedStyle(el, edge).display))).toEqual(['none', 'none'])
  await page.emulateMedia({ forcedColors: null })
  // one that is all in view has neither
  await page.keyboard.press('Escape')
  await resize(page, was)
  await chapter(page, 'c4')
  await page.mouse.click(...(await spot(page, '馬天佑', 0, { nth: 1 })))
  await expect(title(page)).toHaveText('馬天佑')
  expect(await body.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
  expect(await edges(0)).toEqual([0, 0])
  await done(page)
})

test('the way to all places goes to a line of its own as a whole, under the words', async () => {
  const page = await open()
  await chapter(page, 'c4')
  await page.mouse.click(...(await spot(page, '林婉蘭')))
  await expect(title(page)).toHaveText('林婉蘭')
  const head = page.locator('.person-head p')
  /** Where each part of the line stands, and how high it is. */
  const parts = (): Promise<{ words: number; top: number; high: number }[]> =>
    head.evaluate((p) =>
      [...p.children].map((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const [words, box] = [range.getClientRects()[0], el.getBoundingClientRect()]
        return { words: Math.round(words.left), top: Math.round(words.top), high: Math.round(box.height) }
      })
    )
  const [first, , one] = await parts()
  expect(one.top).toBe(first.top)
  // (as where the chapter has a long title, or in English)
  await head.evaluate((p) => void (p.style.width = '200px'))
  const [words, , own] = await parts()
  expect(own.top).toBeGreaterThan(words.top)
  expect(own.words).toBe(words.words)
  expect(own.high).toBe(one.high)
  // and none of their other names is cut in two by the end of a line
  const names = ['唐御弟', '江流兒', '玄奘法師', '旃檀功德佛', '金蟬長老']
  const cut = await page.locator('.person-head').evaluate((head, names) => {
    const also = document.createElement('span')
    also.className = 'person-also'
    also.textContent = names.join('、')
    head.querySelector('h2')!.after(also)
    const range = document.createRange()
    return [200, 230, 260, 290, 320].flatMap((width) => {
      ;(head as HTMLElement).style.width = `${width}px`
      return names.filter((name) => {
        const at = also.textContent!.indexOf(name)
        range.setStart(also.firstChild!, at)
        range.setEnd(also.firstChild!, at + name.length)
        return range.getClientRects().length > 1
      })
    })
  }, names)
  expect(cut).toEqual([])
  await done(page)
})

test('every place somebody is named at is listed, the latest first, and gone to', async () => {
  const page = await open()
  await chapter(page, 'c4')
  const was = (await state(page)).place
  await page.mouse.click(...(await spot(page, '林婉蘭')))
  const list = page.locator('.person-places')
  const lines = list.locator('.person-line')
  const all = page.locator('.person-places-all')
  await all.click()
  await expect(lines.first()).toBeVisible()
  await expect(title(page)).toHaveCount(0)
  // the chapter scrolled through stays named at the edge, with nothing seen above it
  const above = await list.evaluate(async (el) => {
    el.scrollTop = 130
    await new Promise((done) => requestAnimationFrame(done))
    return el.querySelector('h3')!.getBoundingClientRect().top - el.getBoundingClientRect().top
  })
  expect(Math.abs(above)).toBeLessThanOrEqual(1)
  // (nor through it, where a line that has the focus is scrolled under it)
  await page.keyboard.press('Shift')
  await lines.nth(6).focus()
  expect(
    await list.evaluate(async (el) => {
      const line = document.activeElement!
      const name = line.closest('section')!.querySelector('h3')!
      el.scrollTop += line.getBoundingClientRect().top - el.getBoundingClientRect().top - 10
      await new Promise((done) => requestAnimationFrame(done))
      const at = name.getBoundingClientRect()
      return line.matches(':focus-visible') && document.elementFromPoint(at.left + 40, at.top + 20) === name
    })
  ).toBe(true)
  // some of them, and more as it is scrolled
  const wanted = await page.evaluate(async () => {
    const { useReader, getEngine } = (window as any).__folioReader
    const { name, place } = useReader.getState().person
    const places = await getEngine().people.places(name, place, 0, 10_000)
    return { places: places.map((q: any) => [q.place.chapter, q.place.at]), until: [place.chapter, place.at] }
  })
  expect(wanted.places.length).toBeGreaterThan(30)
  const before = (a: number[], b: number[]): boolean => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])
  for (const [i, place] of wanted.places.entries()) expect(before(place, i ? wanted.places[i - 1] : wanted.until)).toBe(true)
  expect(await lines.count()).toBeLessThan(wanted.places.length)
  await expect
    .poll(async () => {
      await list.evaluate((el) => el.scrollTo(0, el.scrollHeight))
      return lines.count()
    })
    .toBe(wanted.places.length)
  // under the chapters they are in
  await expect(list.locator('h3')).toHaveText(['第三章 怪字', '第二章 舊信', '第一章 風雪夜歸人'])
  for (const words of await lines.locator('.person-words').allTextContents()) expect(words).toContain('林婉蘭')
  for (const told of ['公主', '嫁給', '火災', '馬天佑']) await expect(list).not.toContainText(told)
  // back to the card, and to the list again, which starts at its top
  await page.click('.person-back')
  await expect(title(page)).toHaveText('林婉蘭')
  await all.click()
  await expect(lines.first()).toBeVisible()
  expect(await list.evaluate((el) => el.scrollTop)).toBe(0)
  // one pressed is gone to, with the way back
  await list.evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await expect(list.locator('h3', { hasText: '第二章' })).toHaveCount(1)
  const one = list.locator('section', { hasText: '第二章' }).locator('.person-line').first()
  const words = (await one.locator('.person-words').textContent())!.replace(/…/g, '')
  await one.click()
  await expect(page.locator('.person')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => (window as any).__folioReader.useReader.getState().relocation?.chapterLabel)).toBe('第二章 舊信')
  await spot(page, words.slice(0, 6))
  await page.locator('.jump-btn').first().click()
  await expect.poll(async () => (await state(page)).place).toBe(was)
  await done(page)
})

test('the keys go through the list of places, and Escape goes back to the card first', async () => {
  const page = await open()
  await chapter(page, 'c4')
  await page.mouse.click(...(await spot(page, '林婉蘭')))
  const lines = page.locator('.person-places .person-line')
  const all = page.locator('.person-places-all')
  await all.focus()
  await page.keyboard.press('Enter')
  await expect(lines.first()).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(lines.nth(1)).toBeFocused()
  await page.keyboard.press('PageDown')
  await expect(lines.nth(6)).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(lines.nth(5)).toBeFocused()
  // (the list is one stop of Tab's: the one come from is come back to)
  await page.keyboard.press('Shift+Tab')
  await expect(page.locator('.person-back')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(lines.nth(5)).toBeFocused()
  // the last of those there, and more come under it
  const some = await lines.count()
  await page.keyboard.press('End')
  await expect(lines.nth(some - 1)).toBeFocused()
  await expect.poll(() => lines.count()).toBeGreaterThan(some)
  await page.keyboard.press('ArrowDown')
  await expect(lines.nth(some)).toBeFocused()
  await page.keyboard.press('Home')
  await expect(lines.first()).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(title(page)).toHaveText('林婉蘭')
  await expect(all).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(lines.first()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('.person')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => (window as any).__folioReader.useReader.getState().relocation?.chapterLabel)).toBe('第三章 怪字')
  await chapter(page, 'c4')
  await page.mouse.click(...(await spot(page, '林婉蘭')))
  await expect(title(page)).toHaveText('林婉蘭')
  await page.waitForTimeout(350)
  await page.keyboard.press('Escape')
  await expect(page.locator('.person')).toHaveCount(0)
  await done(page)
})

test('the card is put away by a press elsewhere, on the same name, and a page turned', async () => {
  const page = await open()
  await chapter(page, 'c2')
  const at = await spot(page, '趙小虎')
  const press = async (): Promise<void> => {
    await page.mouse.click(...at)
    await expect(title(page)).toHaveText('趙小虎')
    // (a popover takes a loss of the focus in its first moments for the press that opened it)
    await page.waitForTimeout(350)
  }
  await press()
  await page.mouse.click(...at)
  await expect(title(page)).toHaveCount(0)
  await page.waitForTimeout(500)
  await expect(title(page)).toHaveCount(0)
  await press()
  // another name has its own card instead
  await page.mouse.click(...(await spot(page, '陳大山')))
  await expect(title(page)).toHaveText('陳大山')
  await page.waitForTimeout(350)
  await page.mouse.click(...(await spot(page, '便說道')))
  await expect(title(page)).toHaveCount(0)
  await press()
  await page.keyboard.press('PageDown')
  await expect(title(page)).toHaveCount(0)
  const on = await restsAt(page)
  // the search opened with its keys is there instead of it
  await page.mouse.click(...(await spot(page, '趙小虎')))
  await expect(title(page)).toHaveText('趙小虎')
  await page.keyboard.press('Control+f')
  await expect.poll(async () => (await state(page)).panel).toBe('search')
  await expect(title(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect.poll(async () => (await state(page)).panel).toBeNull()
  // a panel open over the page is put away by a press on a name, and nothing else
  await page.keyboard.press('Control+f')
  await expect.poll(async () => (await state(page)).panel).toBe('search')
  await page.waitForTimeout(350)
  await page.mouse.click(...(await spot(page, '林婉蘭')))
  await expect.poll(async () => (await state(page)).panel).toBeNull()
  await page.waitForTimeout(500)
  await expect(title(page)).toHaveCount(0)
  expect((await state(page)).place).toBe(on)
  await done(page)
})

for (const [how, options] of [
  ['as it is', {}],
  ['in Simplified characters', { chinese: { simplified: true } }],
  ['in vertical lines, on a dark page', { chinese: { vertical: true }, reader: { background: 'dark' } }],
  ['scrolled', { reader: { scrollMode: 'vertical' } }],
  ['in a book that says it is in English', { title: MISNAMED }]
] as [string, How][]) {
  test(`what is under the mouse is the very name, or none: ${how}`, async () => {
    const page = await open(options)
    await chapter(page, 'c3')
    const shown = (words: string): Promise<string> =>
      page.evaluate((words) => {
        const { converter } = (window as any).__folioReader.getEngine()
        return converter ? converter(words) : words
      }, words)
    // the last letter of each name, or the first of its parts that is a text of its own
    const ways: [id: string, words: string, letter: number, name: string | null][] = [
      ['soft', '蘭', 0, '林婉蘭'],
      ['ruby', '婉', 0, '林婉蘭'],
      ['ruby', 'ㄨㄢˇ', 1, null],
      ['mark', '許文清', 2, '許文清'],
      ['mark', '1', 0, null],
      ['inside', '清', 0, '許文清'],
      ['cut', '娥', 0, '沈月娥'],
      ['wrapped', '虎', 0, '趙小虎'],
      ['spaced', '大', 0, '陳大山'],
      ['initial', '德', 0, '明德'],
      ['unknown', '蘭', 0, null],
      ['unknown', '林', 0, null],
      ['link', '陳大山', 1, null],
      ['broken', '德', 0, null],
      ['indent', '　　許', 1, null],
      ['indent', '許', 0, '許文清'],
      ['dashes', '林婉蘭', 1, '林婉蘭'],
      ['dashes', '——', 1, null],
      ['run', '財', 0, '吳阿財'],
      ['after', '許文清', 0, '許文清'],
      ['after', '最後', 1, null]
    ]
    const said: Record<string, string | null> = {}
    const wanted: Record<string, string | null> = {}
    for (const [id, words, letter, name] of ways) {
      const place = `${id}: ${words}[${letter}]`
      wanted[place] = name && (await shown(name))
      await page.evaluate((id) => (window as any).__folioReader.getEngine().goTo(`c3.xhtml#${id}`), id)
      await restsAt(page)
      said[place] = await under(page, await spot(page, await shown(words), letter, { within: `#${id}` }))
    }
    expect(said).toEqual(wanted)
    await done(page)
  })
}

test('each letter of a page has the name it is in, and no other', async () => {
  const page = await open()
  for (const name of ['c1', 'c3', 'c4']) {
    await chapter(page, name)
    const { letters, named, wrong } = await page.evaluate((people) => {
      const engine = (window as any).__folioReader.getEngine()
      const room = document.querySelector('.reader-viewport')!.getBoundingClientRect()
      const wrong: string[] = []
      let letters = 0
      let named = 0
      for (const contents of engine.rendition.getContents()) {
        const doc = contents.document as Document
        const over = contents.window.frameElement.getBoundingClientRect()
        const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
          for (let i = 0; i < node.length; i++) {
            const range = doc.createRange()
            range.setStart(node, i)
            range.setEnd(node, i + 1)
            const r = range.getBoundingClientRect()
            const [x, y] = [r.left + r.width / 2, r.top + r.height / 2]
            if (!r.width || over.left + x < room.left || over.left + x > room.right) continue
            letters++
            const found = engine.names.nameAt(contents, x, y)
            // (by the text round it, in a paragraph with nothing odd in it)
            const plain = !node.parentElement!.closest('[id]')
            const there = plain && people.some((who: string) => [0, 1, 2].some((k) => node!.data.startsWith(who, i - k) && i - k >= 0))
            if (plain && there !== !!found) wrong.push(`${node.data.slice(Math.max(0, i - 4), i + 4)}: ${found?.mention.name}`)
            if (!found) continue
            named++
            if (!found.range.isPointInRange(node, i)) wrong.push(`${found.mention.name} isn't at ${node.data.slice(i, i + 4)}`)
          }
        }
      }
      return { letters, named, wrong }
    }, [...PEOPLE, '馬天佑'])
    expect(wrong).toEqual([])
    expect(named).toBeGreaterThan(20)
    expect(letters).toBeGreaterThan(named)
  }
  await done(page)
})

test('links, highlights, selections and a double-click go first', async () => {
  const page = await open()
  // a link goes where it goes
  await chapter(page, 'c3')
  await page.evaluate(() => (window as any).__folioReader.getEngine().goTo('c3.xhtml#link'))
  await restsAt(page)
  await page.mouse.click(...(await spot(page, '陳大山', 0, { within: '#link' })))
  await expect.poll(() => page.evaluate(() => (window as any).__folioReader.useReader.getState().relocation?.chapterLabel)).toBe('第一章 風雪夜歸人')
  await restsAt(page)
  await expect(title(page)).toHaveCount(0)
  // words dragged over are selected
  const from = await spot(page, '林婉蘭', 0, { nth: 1 })
  // (by the protocol: Playwright's own waits for an answer that a page in a sandboxed frame never gives)
  const cdp = await page.context().newCDPSession(page)
  const mouse = (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, buttons: number): Promise<unknown> =>
    cdp.send('Input.dispatchMouseEvent', { type, x, y: from[1], button: 'left', buttons, clickCount: 1 })
  await mouse('mousePressed', from[0] - 6, 1)
  for (let i = 1; i <= 8; i++) await mouse('mouseMoved', from[0] - 6 + i * 6, 1)
  await mouse('mouseReleased', from[0] + 42, 0)
  await expect(page.locator('.selection-menu')).toBeVisible()
  await page.waitForTimeout(400)
  await expect(title(page)).toHaveCount(0)
  // a double-click selects the word, and no card comes for the first half of it
  await page.mouse.click(...(await spot(page, '推門')))
  await expect(page.locator('.selection-menu')).toHaveCount(0)
  const cards = page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        // (the frames in which one is seen)
        let n = 0
        const until = performance.now() + 1500
        const look = (): void => {
          const card = document.querySelector('.person')
          if (card && Number(getComputedStyle(card).opacity) > 0) n++
          if (performance.now() < until) requestAnimationFrame(look)
          else resolve(n)
        }
        look()
      })
  )
  // (at a hand's pace: an eighth of a second between the presses)
  await page.mouse.move(...(await spot(page, '許文清', 1)))
  for (const clickCount of [1, 2]) {
    await page.mouse.down({ clickCount })
    await page.mouse.up({ clickCount })
    await page.waitForTimeout(125)
  }
  await expect.poll(async () => (await state(page)).selection).toBeTruthy()
  expect(await cards).toBe(0)
  await expect(title(page)).toHaveCount(0)
  // a highlight opens its menu, and isn't marked as a name
  await page.keyboard.press('Escape')
  await page.mouse.click(...(await spot(page, '推門')))
  await selectWords(page, () => {
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
      const doc = frame.contentDocument!
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        const i = node.data.indexOf('沈月娥')
        if (i < 0) continue
        const range = doc.createRange()
        range.setStart(node, i)
        range.setEnd(node, i + 3)
        return range
      }
    }
    return null
  })
  await page.click('.sel-color >> nth=0')
  await expect(page.locator('.selection-menu')).toHaveCount(0)
  const painted = await spot(page, '沈月娥', 1)
  expect(await under(page, painted)).toBeNull()
  await page.mouse.click(...painted)
  await expect.poll(async () => (await state(page)).annotation).toBe(true)
  await page.waitForTimeout(400)
  await expect(title(page)).toHaveCount(0)
  await done(page)
})

test('reading aloud goes on as the name in its sentence is pressed', async () => {
  const page = await open()
  await chapter(page, 'c1')
  await page.evaluate(() => (window as any).__folioReader.readAloud.useFakeVoices({ msPerChar: 400 }))
  await page.keyboard.press('Control+Shift+U')
  await expect(page.locator('g[ref="folio-speech"] rect').first()).toBeAttached()
  await expect.poll(() => page.evaluate(() => (window as any).__folioReader.readAloud.spoken().map((u: any) => u.text ?? JSON.stringify(u)).join(''))).toContain('林婉蘭')
  await page.mouse.click(...(await spot(page, '林婉蘭')))
  await expect(title(page)).toHaveText('林婉蘭')
  expect(await page.evaluate(() => (window as any).__folioReader.readAloud.state().phase)).toBe('playing')
  await page.keyboard.press('Control+Shift+U')
  await done(page)
})

test('any words selected can be asked about, with the mouse and with the keys', async () => {
  const page = await open()
  await chapter(page, 'c4')
  const select = (words: string): Promise<string> =>
    selectWords(
      page,
      (words) => {
        for (const frame of document.querySelectorAll<HTMLIFrameElement>('.reader-viewport iframe')) {
          const doc = frame.contentDocument!
          const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
          for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
            const i = node.data.indexOf(words)
            if (i < 0) continue
            const range = doc.createRange()
            range.setStart(node, i)
            range.setEnd(node, i + words.length)
            return range
          }
        }
        return null
      },
      words
    )
  const ask = page.locator('.sel-actions button', { hasText: '這是誰？' })
  await select('生人')
  await ask.click()
  await expect(title(page)).toHaveText('生人')
  await expect(page.locator('.person')).toContainText('前面還沒有提過')
  await page.waitForTimeout(350)
  await page.keyboard.press('Escape')
  await expect(title(page)).toHaveCount(0)
  // a sentence is nobody's name
  await select('第二天，來了')
  await expect(ask).toHaveCount(0)
  // by the keys, the card has them: Tab goes round in it, and Escape gives them back to the page
  await select('陳大山')
  const at = await spot(page, '陳大山')
  await page.mouse.click(at[0], at[1], { button: 'right' })
  const item = page.locator('.menu-item', { hasText: '這是誰？' })
  await expect(item).toBeVisible()
  for (let i = 0; i < 30 && !(await item.evaluate((el) => el.matches('.active, .highlighted, :focus, [data-active]'))); i++) await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(title(page)).toHaveText('陳大山')
  await expect(page.locator('.person-body')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.locator('.person-places-all')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.locator('.person-line').first()).toBeFocused()
  await page.locator('.person-with button').first().focus()
  const next = (await page.locator('.person-with button').first().textContent())!
  await page.keyboard.press('Enter')
  await expect(title(page)).toHaveText(next)
  await expect(page.locator('.person-body')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(title(page)).toHaveCount(0)
  await done(page)
})

test('a name pressed as the page comes to rest keeps its card, and one scrolled away loses it', async () => {
  const page = await open({ reader: { scrollMode: 'vertical' } })
  await chapter(page, 'c2')
  const at = await spot(page, '陳大山', 0, { nth: 1 })
  // (where the page has been scrolled to is told of a quarter of a second after)
  const toldOf = page.evaluate(
    () =>
      new Promise<string | null>((resolve) => {
        const { useReader } = (window as any).__folioReader
        const stop = useReader.subscribe((s: any, was: any) => s.relocation?.location !== was.relocation?.location && was.person && (stop(), resolve(was.person.name)))
        setTimeout(() => resolve(null), 3000)
      })
  )
  await page.keyboard.press('ArrowDown')
  await page.mouse.click(at[0], at[1] - 80)
  expect(await toldOf).toBe('陳大山')
  await expect(title(page)).toHaveText('陳大山')
  await page.waitForTimeout(400)
  await expect(title(page)).toHaveText('陳大山')
  await page.mouse.move(...(await spot(page, '說道')))
  await page.mouse.wheel(0, 360)
  await expect(title(page)).toHaveCount(0)
  await done(page)
})

for (const [how, options] of [['two pages', {}], ['vertical lines', { chinese: { vertical: true } }], ['scrolled', { reader: { scrollMode: 'vertical' } }]] as [string, How][]) {
  test(`where the pages in view end in the book's text: ${how}`, async () => {
    const page = await open(options)
    await chapter(page, 'c2')
    if (how !== 'scrolled') {
      await page.keyboard.press('PageDown')
      await restsAt(page)
    }
    const { text, seen, index } = await page.evaluate(async () => {
      const engine = (window as any).__folioReader.getEngine()
      const end = engine.endOfPage()
      const contents = engine.rendition.getContents().find((c: any) => c.sectionIndex === end.chapter)
      return { index: end.chapter, text: engine.names.textOf(contents).text.slice(0, end.at).replace(/\n/g, ''), seen: engine.visibleText().replace(/\s/g, '') }
    })
    expect(index).toBe(3)
    expect(text.length).toBeGreaterThan(80)
    // (a scrolled page's text in view is told by whole paragraphs)
    if (how === 'scrolled') expect(seen).toContain(text.slice(-12))
    else expect(seen.slice(-12)).toBe(text.slice(-12))
    await done(page)
  })
}

test('a name the reader says is none is no longer one, until it is taken back; two books keep their own', async () => {
  const page = await open()
  const other = await open({ title: MISNAMED })
  for (const reader of [page, other]) await chapter(reader, 'c2')
  const at = await spot(page, '沈月娥')
  expect(await under(page, at)).toBe('沈月娥')
  const people = (): Promise<number> => page.evaluate(() => (window as any).__folioReader.useReader.getState().people)
  const all = await people()
  const said = (names: string[]): Promise<void> => page.evaluate((names) => (window as any).__folioReader.getEngine().setNotNames(names), names)
  await said(['沈月娥'])
  await expect.poll(() => under(page, at)).toBeNull()
  await expect.poll(() => marked(page)).toBeNull()
  // (found they still are: a book of few people is a novel whoever is taken out)
  expect(await people()).toBe(all)
  // (the others go on)
  await expect.poll(async () => under(page, await spot(page, '陳大山'))).toBe('陳大山')
  expect(await under(other, await spot(other, '沈月娥'))).toBe('沈月娥')
  await other.mouse.click(...(await spot(other, '沈月娥')))
  await expect(title(other)).toHaveText('沈月娥')
  await said([])
  await expect.poll(() => under(page, at)).toBe('沈月娥')
  await done(other)
  await done(page)
})

test('a book whose Worker has come to an end has no people any more, and its page is as any other', async () => {
  const page = await open({ on: false })
  // (to have hold of the Worker)
  await page.evaluate(() => {
    const w = window as any
    const Real = w.Worker
    w.Worker = class extends Real {
      constructor(...args: any[]) {
        super(...args)
        w.theWorker = this
      }
    }
  })
  await ctx.library.evaluate(() => window.folio.updateSettings({ reader: { whoIsThis: true } } as any))
  await known(page)
  await chapter(page, 'c2')
  const at = await spot(page, '林婉蘭', 1)
  expect(await under(page, at)).toBe('林婉蘭')
  const stage = (await page.locator('.reader-stage').boundingBox())!
  let middle = at
  for (let nth = 0; Math.abs((middle[0] - stage.x) / stage.width - 0.5) > 0.22; nth++) middle = await spot(page, PEOPLE[nth % PEOPLE.length], 1, { nth: Math.floor(nth / PEOPLE.length) })
  await page.evaluate(() => (window as any).theWorker.dispatchEvent(new ErrorEvent('error', { message: 'out of memory' })))
  await expect.poll(() => page.evaluate(() => (window as any).__folioReader.useReader.getState().people)).toBe(0)
  expect(await marked(page)).toBeNull()
  expect(await under(page, [at[0] + 1, at[1] + 1])).toBeNull()
  // (and a tap on what was one shows the toolbar, as it does on any words)
  await page.evaluate(() => (window as any).__folioReader.useReader.setState({ chromeVisible: false }))
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: middle[0], y: middle[1] }] })
  await page.waitForTimeout(60)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect.poll(async () => (await state(page)).chrome).toBe(true)
  await expect(title(page)).toHaveCount(0)
  await done(page)
})

test('a finger on a name in the middle opens the card; the sides turn the page', async () => {
  const page = await open()
  await chapter(page, 'c1')
  const cdp = await page.context().newCDPSession(page)
  const tap = async (x: number, y: number): Promise<void> => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    await page.waitForTimeout(60)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await page.keyboard.press('PageDown')
  const first = await restsAt(page)
  const stage = (await page.locator('.reader-stage').boundingBox())!
  /** a name in the middle of the page, or at its right side; or else other words */
  const where = async (words: string, side: boolean): Promise<[number, number]> => {
    for (let nth = 0; ; nth++) {
      const at = await spot(page, words, 1, { nth })
      const share = (at[0] - stage.x) / stage.width
      if (side ? share > 0.77 : share > 0.27 && share < 0.73) return at
    }
  }
  const names = async (side: boolean): Promise<[number, number]> => {
    const found = await Promise.race(PEOPLE.map((who) => where(who, side).catch(() => new Promise<never>(() => undefined))))
    return found
  }
  await page.evaluate(() => (window as any).__folioReader.useReader.setState({ chromeVisible: false }))
  await tap(...(await names(false)))
  await expect(title(page)).toHaveCount(1)
  expect(await state(page)).toMatchObject({ place: first, chrome: false })
  await page.waitForTimeout(350)
  // the next tap puts it away, and does no more
  await tap(...(await names(false)))
  await expect(title(page)).toHaveCount(0)
  await page.waitForTimeout(400)
  await expect(title(page)).toHaveCount(0)
  // on other words it shows the toolbar, as ever
  await tap(...(await where('說道', false)))
  await expect.poll(async () => (await state(page)).chrome).toBe(true)
  // at the side a name is the side's
  await tap(...(await names(true)))
  await expect.poll(async () => (await state(page)).place).not.toBe(first)
  await restsAt(page)
  await expect(title(page)).toHaveCount(0)
  await done(page)
})

test('the characters changed with the book open have their own names', async () => {
  const page = await open()
  await chapter(page, 'c1')
  for (const [patch, name] of [[{ simplified: true }, '许文清'], [{ simplified: false }, '許文清'], [{ simplified: true }, '许文清']] as const) {
    await page.evaluate((patch) => {
      const { useReader } = (window as any).__folioReader
      useReader.setState((s: any) => ({ data: { ...s.data, chinese: { ...s.data.chinese, ...patch } } }))
    }, patch)
    await spot(page, name)
    await known(page)
    await expect.poll(async () => under(page, await spot(page, name))).toBe(name)
  }
  await page.mouse.click(...(await spot(page, '许文清', 0, { nth: 1 })))
  await expect(title(page)).toHaveText('许文清')
  expect(page.workers()).toHaveLength(1)
  await done(page)
})

test('closed or changed at any moment, the book leaves nothing behind', async () => {
  for (const wait of [0, 150, 600, 1100, 1250, 1400]) {
    const page = await open({ on: false })
    await page.evaluate(() => (window as any).__folioReader.getEngine().knowPeople(true))
    await page.waitForTimeout(wait)
    // (its characters change while it is read, and again)
    await page.evaluate(() => {
      const { useReader } = (window as any).__folioReader
      for (const simplified of [true, false]) useReader.setState((s: any) => ({ data: { ...s.data, chinese: { ...s.data.chinese, simplified } } }))
    })
    await page.waitForTimeout(wait / 4)
    const engine = await page.evaluateHandle(() => (window as any).__folioReader.getEngine())
    await engine.evaluate((e: any) => e.destroy())
    await expect.poll(() => page.workers().length).toBe(0)
    await page.waitForTimeout(300)
    expect(page.workers()).toHaveLength(0)
    await done(page)
  }
})
