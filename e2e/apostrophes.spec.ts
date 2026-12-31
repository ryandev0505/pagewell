import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { launchApp, Launched, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// The apostrophe of an English word in a Chinese book (apostrophes.ts): narrow, beside its
// letters, in every Chinese font and direction, and the Chinese marks around it as they were;
// and ’, the book's own, in everything taken from the page.

const TRADITIONAL = [
  '他說：「It’s a long way，the boys’ book……」——然後就停住了。「不，」她搖搖頭（真的），「你沒有聽懂。」',
  '「第 27 頁，『三打白骨精』。」又說：「那本 Alice’s Adventures<a id="r1" href="#n1" epub:type="noteref">1</a>，我還沒讀完……」又說：『好』。',
  '注一：她把 It’s 唸成『It is』。'
]
const SIMPLIFIED = [
  '他说：“It’s a long way……”——然后就停住了。“不，”她摇摇头（真的），“你没有听懂。”',
  '“第 27 页，‘三打白骨精’。”又说：“那本 Alice’s Adventures<a id="r1" href="#n1" epub:type="noteref">1</a>，我还没读完……”又说：“‘好’。”',
  '注一：她把 It’s 念成 ‘It is’。'
]

async function makeBook(title: string, language: string, texts: string[], css = ''): Promise<string> {
  const [first, second, note] = texts
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  )
  zip.file(
    'c.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">${title}</dc:identifier><dc:title>${title}</dc:title><dc:language>${language}</dc:language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="n" href="n.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>`
  )
  zip.file('n.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml">一</a></li></ol></nav></body></html>')
  zip.file(
    'a.xhtml',
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${language}"><head><title>一</title><style>${css}</style></head><body><p>${first}</p><p>${second}</p><aside id="n1" epub:type="footnote"><p>${note}</p></aside></body></html>`
  )
  const file = join(mkdtempSync(join(tmpdir(), 'pagewell-e2e-')), `${title}.epub`)
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}

let ctx: Launched
test.beforeAll(async () => {
  ctx = await launchApp()
  const files = [
    await makeBook('繁體書', 'zh-TW', TRADITIONAL),
    await makeBook('简体书', 'zh-CN', SIMPLIFIED),
    await makeBook('新細明體書', 'zh-TW', TRADITIONAL, 'p { font-family: PMingLiU, serif }'),
    await makeBook('Times 書', 'zh-TW', TRADITIONAL, 'p { font-family: "Times New Roman", PMingLiU, serif }'),
    await makeBook(
      '注号书',
      'zh-CN',
      [
        '歌里唱：‘It’s a small <i>world’</i><sup>1</sup>。又唱：‘Twinkle,<br/>little star’ he sang。',
        '那本 It’s 与 <i>Alice’s <b>Bob’s</b> Adventures</i>，<code>it’s</code>’s 值。',
        '夏威夷'
      ],
      'p { font-family: SimSun, serif }'
    ),
    await makeBook('夏威夷', 'zh-TW', ['他說 Hawaiʼi，又說 It’s fine。', 'Qurʼan', '注'])
  ]
  await ctx.library.evaluate((p) => window.folio.importFiles(p), files)
  await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(6)
})
test.afterAll(async () => {
  await ctx.app.close()
})

/** Opens a book in a font (original: the publisher's), across or down, in the interface of its characters. */
async function open(title: string, { font = 'notoserif', vertical = false, simplified = false } = {}): Promise<Page> {
  await ctx.library.evaluate(
    async ([t, f, v, s]) => {
      const book = (await window.folio.getLibrary()).books.find((b) => b.title === t)!
      await window.folio.saveBookData(book.id, { chinese: { vertical: v, asked: true }, annotations: [] } as any)
      const style = f === 'original' ? 'book' : 'ming'
      await window.folio.updateSettings({ language: s ? 'zh-CN' : 'zh-TW', reader: { chineseTypeStyle: style, customizations: { [style]: { fontFamily: f, characterSpacing: 0 } } } } as any)
    },
    [title, font, vertical, simplified] as const
  )
  const reader = await openReader(ctx.app, ctx.library, title)
  await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
  await reader.waitForFunction(() => !!(window as any).__folioReader.useReader.getState().relocation, null, { timeout: 30_000 })
  await reader.evaluate(() => (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement).contentDocument!.fonts.ready)
  return reader
}

const setFont = (font: string): Promise<unknown> =>
  ctx.library.evaluate((f) => {
    const style = f === 'original' ? 'book' : 'ming'
    return window.folio.updateSettings({ reader: { chineseTypeStyle: style, customizations: { [style]: { fontFamily: f, characterSpacing: 0 } } } } as any)
  }, font)

/** The font the page is set in, by the engine; an installed one stands behind the style's name (ming/local:…). */
const pageFont = (reader: Page): Promise<string> => reader.evaluate(() => (window as any).__folioReader.getEngine().settings.fontFamily.replace(/^\w+\//, ''))

/** Changes the font, and waits for the page to be set in it: a page of its own, not the one that was there. */
async function changeFont(reader: Page, font: string): Promise<void> {
  if ((await pageFont(reader)) === font) return
  await reader.evaluate(() => ((document.querySelector('.reader-viewport iframe') as any).contentDocument.__before = true))
  await setFont(font)
  await expect.poll(() => pageFont(reader), { message: font }).toBe(font)
  await expect
    .poll(() =>
      reader.evaluate(() => {
        const doc = (document.querySelector('.reader-viewport iframe') as any)?.contentDocument
        return !!doc?.querySelector('p') && !doc.__before && !(window as any).__folioReader.getEngine().rendition.q.running
      })
    )
    .toBe(true)
}

interface Measured {
  font: string
  /** the room of each English apostrophe, in ems */
  apostrophes: number[]
  /** the room of each pair of Chinese marks on the page as it is, and with the change undone */
  shown: Record<string, number>
  before: Record<string, number>
}

/** Measures the page: its apostrophes, and the Chinese marks beside each other with the change and without. */
async function measure(reader: Page, vertical: boolean): Promise<Measured> {
  return reader.evaluate((down) => {
    const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement).contentDocument!
    const ps = [...doc.querySelectorAll('p')]
    const room = (p: Element, find: RegExp): (number | null)[] => {
      const out: (number | null)[] = []
      const walker = doc.createTreeWalker(p, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        for (const m of node.data.matchAll(find)) {
          const range = doc.createRange()
          range.setStart(node, m.index)
          range.setEnd(node, m.index + m[0].length)
          // (on one line: a pair parted by a line's end has no room of its own)
          const rects = [...range.getClientRects()]
          const across = rects.map((r) => (down ? r.left : r.top))
          if (Math.max(...across) - Math.min(...across) > 8) {
            out.push(null)
            continue
          }
          const box = range.getBoundingClientRect()
          out.push(Math.round((100 * (down ? box.height : box.width)) / parseFloat(getComputedStyle(p).fontSize)) / 100)
        }
      }
      return out
    }
    const pairs = (): Record<string, number> => {
      const out: Record<string, number> = {}
      ps.forEach((p, i) => {
        // the paragraph set from its start and on one long line, so that nothing but the marks is measured
        const was = p.getAttribute('style')
        p.style.setProperty('text-align', 'start', 'important')
        for (const find of [/），/g, /：[「“]/g, /[」”]。/g, /。[」”]/g, /，[」”]/g, /[』’]。/g]) for (const [k, w] of room(p, find).entries()) if (w !== null) out[`${i} ${find.source} ${k}`] = w
        if (was === null) p.removeAttribute('style')
        else p.setAttribute('style', was)
      })
      return out
    }
    const apostrophes = ps.flatMap((p) => room(p, /(?<=[A-Za-z])[’ʼ](?=[a-z]| [a-z])/g)).filter((w) => w !== null)
    const shown = pairs()
    // undone: ’ again, in the fonts the text had
    const kept = ps.map((p) => p.innerHTML)
    const fonts = ps.map((p) => p.style.fontFamily)
    for (const p of ps) {
      const own = p.style.fontFamily.replace(/^"Folio Apostrophe (Serif|Sans)", /, '')
      if (own) p.style.setProperty('font-family', own, 'important')
      const walker = doc.createTreeWalker(p, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) node.data = node.data.replace(/ʼ/g, '’')
    }
    const before = pairs()
    ps.forEach((p, i) => {
      p.innerHTML = kept[i]
      if (fonts[i]) p.style.setProperty('font-family', fonts[i], 'important')
    })
    return { font: getComputedStyle(ps[0]).fontFamily, apostrophes, shown, before }
  }, vertical)
}

for (const simplified of [false, true]) {
  for (const vertical of [false, true]) {
    test(`an English apostrophe is narrow and Chinese marks stay as they were: ${simplified ? 'Simplified' : 'Traditional'}, ${vertical ? 'vertical' : 'horizontal'}`, async () => {
      const reader = await open(simplified ? '简体书' : '繁體書', { vertical, simplified })
      for (const font of ['notoserif', 'notosans', 'mingliu', 'kai', 'jhenghei', 'huninn', 'original', 'charis', 'georgia', 'inter', 'local:NSimSun']) {
        await changeFont(reader, font)
        await expect
          .poll(async () => {
            const m = await measure(reader, vertical).catch(() => null)
            // It’s, Alice’s and the note's It’s; the boys’ book in the chapter that has no ‘’
            return m && m.apostrophes.length === (simplified ? 3 : 4) && m.apostrophes.every((w) => w > 0.1 && w < 0.45) ? 'narrow' : JSON.stringify(m?.apostrophes)
          }, { message: font })
          .toBe('narrow')
        await reader.evaluate(() => (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement).contentDocument!.fonts.ready)
        const { font: family, shown, before } = await measure(reader, vertical)
        // (新宋体 comes with Windows, in the file of 宋体)
        if (font.startsWith('local:') && (await ctx.library.evaluate(async () => (await window.folio.installedFonts()).fonts.some((f) => f.family === 'NSimSun')))) expect(family).toContain('NSimSun')
        // (the lines end elsewhere with narrow apostrophes: the pairs that are on one line in both)
        const both = Object.keys(shown).filter((pair) => pair in before)
        expect(both.length, font).toBeGreaterThan(3)
        for (const pair of both) expect(shown[pair], `${font}: ${pair}`).toBe(before[pair])
      }
      await reader.close()
    })
  }
}

test("a publisher's Chinese font gets the narrow apostrophe, and a Latin one keeps its own", async () => {
  let reader = await open('新細明體書', { font: 'original' })
  await expect.poll(async () => (await measure(reader, false)).apostrophes.every((w) => w < 0.45)).toBe(true)
  expect((await measure(reader, false)).font).toMatch(/^"Folio Apostrophe Serif", PMingLiU/)
  await reader.close()
  reader = await open('Times 書', { font: 'original' })
  await expect.poll(async () => (await measure(reader, false)).font).toMatch(/^"Times New Roman"/)
  expect(await reader.evaluate(() => (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement).contentDocument!.body.textContent)).not.toContain('ʼ')
  await reader.close()
})

const bodyText = (reader: Page): Promise<string> =>
  reader.evaluate(() => (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement).contentDocument!.body.textContent ?? '')

test('a closing mark before a note’s number stays one, and an apostrophe is found in every element', async () => {
  let reader = await open('注号书', { font: 'original', simplified: true })
  await expect.poll(() => bodyText(reader)).toContain('‘Itʼs a small world’1。又唱：‘Twinkle,little star’ he sang。')
  expect(await bodyText(reader)).toContain('那本 Itʼs 与 Aliceʼs Bobʼs Adventures，it’sʼs 值。')
  const { apostrophes } = await measure(reader, false)
  expect(apostrophes.length).toBeGreaterThan(3)
  // (star’ he: the closing mark that is followed as an apostrophe may be)
  expect(apostrophes.filter((w) => w < 0.45)).toHaveLength(4)
  await reader.close()
  reader = await open('注号书', { font: 'original', simplified: true, vertical: true })
  await expect.poll(() => bodyText(reader)).toContain('『Itʼs a small world』1。又唱：『Twinkle,little star』 he sang。')
  await reader.close()
})

test('a chapter with a ʼ of its own is left as it is, and gives it as it is', async () => {
  const reader = await open('夏威夷')
  expect(await bodyText(reader)).toContain('他說 Hawaiʼi，又說 It’s fine。')
  expect((await select(reader, '他說 Hawai', '又說')).text).toBe('他說 Hawaiʼi，又說')
  await reader.close()
})

/** Selects words on the page, as the mouse does, and gives what the reader took. */
async function select(reader: Page, from: string, to: string): Promise<any> {
  await reader.evaluate(
    ([a, b]) => {
      const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement).contentDocument!
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
      const range = doc.createRange()
      let started = false
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        const text = a.includes('ʼ') || b.includes('ʼ') ? node.data : node.data.replace(/ʼ/g, '’')
        const start = text.indexOf(a)
        if (!started && start >= 0) {
          range.setStart(node, start)
          started = true
        }
        const end = started ? text.indexOf(b, node === range.startContainer ? range.startOffset : 0) : -1
        if (end >= 0) {
          range.setEnd(node, end + b.length)
          break
        }
      }
      const selection = doc.getSelection()!
      selection.removeAllRanges()
      selection.addRange(range)
    },
    [from, to]
  )
  await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().selection?.text ?? '')).toContain(from.slice(0, 4))
  return reader.evaluate(() => {
    const s = (window as any).__folioReader.useReader.getState().selection
    return { text: s.text, before: s.around?.before, after: s.around?.after, cfi: s.cfi }
  })
}

test("text taken from the page has the book's ’: selected, copied, highlighted, looked up, read aloud", async () => {
  const reader = await open('繁體書')
  const shown = await reader.evaluate(() => (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement).contentDocument!.body.textContent)
  expect(shown).toContain('Itʼs')

  const taken = await select(reader, 'It’s a long', 'way')
  expect(taken.text).toBe('It’s a long way')
  // Ctrl+C: what the page puts on the clipboard (an event of our own: the PC's clipboard is left alone)
  const copied = await reader.evaluate(() => {
    const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement).contentDocument!
    const event = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })
    doc.body.dispatchEvent(event)
    return { text: event.clipboardData!.getData('text/plain'), html: event.clipboardData!.getData('text/html'), ours: event.defaultPrevented }
  })
  expect(copied).toEqual({ text: 'It’s a long way', html: 'It’s a long way', ours: true })
  // Copy in the selection's menu
  await reader.evaluate(() => {
    ;(window as any).__written = []
    navigator.clipboard.writeText = async (text: string) => void (window as any).__written.push(text)
  })
  await expect(reader.locator('.selection-menu')).toBeVisible()
  await reader.locator('.selection-menu').getByText('複製', { exact: true }).first().click()
  await expect.poll(() => reader.evaluate(() => (window as any).__written)).toEqual(['It’s a long way'])

  // looked up, with the words around it that pick the sense
  const word = await select(reader, 'Adventures', 'Adventures')
  expect(word.before).toContain('Alice’s')
  expect(`${word.before}${word.after}`).not.toContain('ʼ')

  // the mouse let go inside a word at an apostrophe: the word, as before, without it
  await reader.evaluate(() => {
    const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement).contentDocument!
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
    let node = walker.nextNode() as Text
    while (!node.data.includes('boysʼ')) node = walker.nextNode() as Text
    const at = node.data.indexOf('boysʼ')
    doc.getSelection()!.setBaseAndExtent(node, at, node, at + 2)
    doc.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  })
  await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().selection?.text)).toBe('boys')

  // …and a double click there
  const at = await reader.evaluate(() => {
    const frame = document.querySelector('.reader-viewport iframe') as HTMLIFrameElement
    const doc = frame.contentDocument!
    doc.getSelection()!.removeAllRanges()
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
    let node = walker.nextNode() as Text
    while (!node.data.includes('boysʼ')) node = walker.nextNode() as Text
    const range = doc.createRange()
    range.setStart(node, node.data.indexOf('boysʼ'))
    range.setEnd(node, node.data.indexOf('boysʼ') + 4)
    const [r, f] = [range.getClientRects()[0], frame.getBoundingClientRect()]
    return { x: f.left + r.left + r.width / 2, y: f.top + r.top + r.height / 2 }
  })
  await reader.mouse.dblclick(at.x, at.y)
  await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().selection?.text)).toBe('boys')

  // ...and on a half of a word that a hyphen joins: all of it
  const half = await reader.evaluate(() => {
    const frame = document.querySelector('.reader-viewport iframe') as HTMLIFrameElement
    const doc = frame.contentDocument!
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
    let node = walker.nextNode() as Text
    while (!node.data.includes('Adventures')) node = walker.nextNode() as Text
    const at = node.data.indexOf('Adventures')
    node.data = `${node.data.slice(0, at)}good-natured ${node.data.slice(at)}`
    const range = doc.createRange()
    range.setStart(node, at + 5)
    range.setEnd(node, at + 12)
    const [r, f] = [range.getClientRects()[0], frame.getBoundingClientRect()]
    return { x: f.left + r.left + r.width / 2, y: f.top + r.top + r.height / 2, node: node.data }
  })
  await reader.mouse.dblclick(half.x, half.y)
  await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().selection?.text)).toBe('good-natured')
  await reader.evaluate(() => {
    const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement).contentDocument!
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) if (node.data.includes('good-natured ')) node.data = node.data.replace('good-natured ', '')
  })

  // highlighted: kept, and exported, with ’
  const part = await select(reader, 'Alice’s Adv', 'entures')
  await reader.evaluate(() => {
    const color = document.querySelector<HTMLButtonElement>('.selection-menu .sel-color')
    color!.click()
  })
  const kept = (): Promise<any[]> => ctx.library.evaluate(async () => Object.values(await window.folio.getAllAnnotations()).flat())
  await expect.poll(async () => (await kept()).map((a) => a.text)).toEqual(['Alice’s Adventures'])
  expect((await kept())[0].cfi).toBe(part.cfi)
  // what is in view (a page read to a listener, and what a test sees)
  expect(await reader.evaluate(() => (window as any).__folioReader.getEngine().visibleText())).toContain('It’s a long way')
  // read aloud
  await reader.evaluate(() => {
    const { readAloud } = (window as any).__folioReader
    readAloud.useFakeVoices({})
    readAloud.start({ page: true })
  })
  await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.readAloud.spoken().map((s: any) => s.text).join(''))).toContain('It’s a long way')
  expect(await reader.evaluate(() => (window as any).__folioReader.readAloud.spoken().map((s: any) => s.text).join(''))).not.toContain('ʼ')
  await reader.evaluate(() => (window as any).__folioReader.readAloud.stop())
  // found by the search, in the book's own words
  const found = await reader.evaluate(async () => {
    const out: any[] = []
    await (window as any).__folioReader.getEngine().search('Alice’s', (r: any) => out.push(...[r].flat()), new AbortController().signal)
    return out.map((r) => r.excerpt)
  })
  expect(found.length).toBeGreaterThan(0)
  expect(found.join('')).not.toContain('ʼ')
  await reader.close()
})

test('a place and a highlight made before keep their words', async () => {
  await setFont('notoserif')
  // the CFIs of f908a2c: the offsets of the book's own text
  const [place, mark] = ['epubcfi(/6/2!/4/4/1:24)', 'epubcfi(/6/2!/4/4,/1:24,/1:31)']
  const id = await ctx.library.evaluate(async ([p, m]) => {
    const book = (await window.folio.getLibrary()).books.find((b) => b.title === '繁體書')!
    await window.folio.saveBookData(book.id, { location: p, annotations: [{ id: 'k', color: 'yellow', cfi: m, text: 'Alice’s', createdAt: 1, updatedAt: 1 }] } as any)
    return book.id
  }, [place, mark])
  const [reader] = await Promise.all([ctx.app.waitForEvent('window', (p) => p.url().includes(id)), ctx.library.evaluate((b) => window.folio.openBook(b), id)])
  await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().status === 'ready', null, { timeout: 60_000 })
  const words = await reader.evaluate(([m]) => {
    const contents = (window as any).__folioReader.getEngine().rendition.getContents()[0]
    return contents.range(m).toString()
  }, [mark])
  expect(words).toBe('Aliceʼs')
  await expect(reader.locator('g[data-epubcfi]').first()).toBeAttached()
  await reader.close()
})

test('a note in its slip has the narrow apostrophe, and is copied with ’', async () => {
  const reader = await open('繁體書')
  await reader.frameLocator('.reader-viewport iframe').first().locator('#r1').click()
  const text = reader.locator('.book-note-text')
  await expect(text).toContainText('她把 Itʼs 唸成『It is』。')
  const copied = await reader.evaluate(() => {
    const note = document.querySelector('.book-note-text')!
    document.getSelection()!.selectAllChildren(note)
    const event = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })
    note.dispatchEvent(event)
    return event.clipboardData!.getData('text/plain')
  })
  expect(copied).toContain('她把 It’s 唸成')
  expect(copied).not.toContain('ʼ')
  await reader.close()
})

test('a quote card has the narrow apostrophe, across and down', async () => {
  const reader = await open('繁體書')
  await select(reader, '他說：「It’s a long', 'way')
  await reader.click('.sel-actions button:has-text("做成卡片")')
  const quote = reader.locator('.card-dialog .qc-quote')
  await expect(quote).toHaveText(/Itʼs a long way/)
  /** The room of the apostrophe on the card, in ems, along its lines. */
  const room = (vertical: boolean): Promise<number> =>
    quote.evaluate(async (el, down) => {
      await document.fonts.ready
      const node = [...el.childNodes].find((n) => n.nodeType === 3 && n.textContent!.includes('ʼ')) as Text
      const at = node.data.indexOf('ʼ')
      const range = document.createRange()
      const box = (from: number, to: number): number => {
        range.setStart(node, from)
        range.setEnd(node, to)
        const r = range.getBoundingClientRect()
        return down ? r.height : r.width
      }
      // (against the letter before it: the dialog shows the card smaller than it is)
      return box(at, at + 1) / box(at - 1, at)
    }, vertical)
  for (const [direction, vertical] of [['橫排', false], ['直排', true]] as const) {
    await reader.locator(`.card-dialog [role="radio"][aria-label="${direction}"]`).click()
    await expect.poll(() => quote.evaluate((el) => getComputedStyle(el).writingMode)).toBe(vertical ? 'vertical-rl' : 'horizontal-tb')
    // narrower than the t before it, where a mark a character wide is some three times as wide
    await expect.poll(() => room(vertical)).toBeLessThan(1)
  }
  await reader.close()
})
