import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { importFixtures, launchApp, Launched, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// The Chinese faces are the window's, lent to each chapter (lent-fonts.ts), and a chapter isn't
// told when such a face has loaded. In a book whose first paragraph names a font of its own, all
// the rest was drawn in the font it had fallen back to, and stayed in it.

const TEXT = '天地玄黃宇宙洪荒日月盈昃辰宿列張寒來暑往秋收冬藏閏餘成歲律呂調陽雲騰致雨露結為霜金生麗水玉出崑岡劍號巨闕珠稱夜光果珍李柰菜重芥薑海鹹河淡鱗潛羽翔龍師火帝鳥官人皇始制文字乃服衣裳推位讓國有虞陶唐弔民伐罪周發殷湯坐朝問道垂拱平章愛育黎首臣伏戎羌遐邇壹體率賓歸王鳴鳳在竹白駒食場化被草木賴及萬方'
/** ...and words its style sheet puts in, which its text doesn't have. */
const MADE = ['鬱鬱蒼蒼', '鸚鵡學舌', '鑿壁偷光', '魑魅魍魎']
/** Each chapter has characters of its own: their slices of the font aren't loaded before. (Its lighter and bolder parts take them from another font than the rest: regular-faces.mjs.) */
const part = (n: number): string => TEXT.slice(n * 32, n * 32 + 64)

async function mixedBook(): Promise<string> {
  // the epigraph has a font of its own; nothing else names one, and one line is the style sheet's
  return bookOf('字型混用', [0, 1, 2, 3].map((n) =>
    `<html xmlns="http://www.w3.org/1999/xhtml" lang="zh-TW"><head><title>${n}</title><style>.own { font-family: DFKai-SB, 標楷體, cursive; } #made::before { content: "${MADE[n]}"; } #p1 { font-weight: 300; } #p2 { font-weight: 600; } #p3::first-letter { font-weight: bold; } #p4::first-line { font-weight: bold; } #p5::before { content: "註："; font-weight: bold; } #p6::before { content: "鷓鴣"; font-weight: 300; } #p7:hover { font-weight: bold; } #label { font-weight: bold; } #label p { font-weight: normal; } #label::before { content: attr(data-label); }</style></head><body><p class="own">${part(n).slice(0, 12)}</p><h2 id="head">${part(n).slice(12, 24)}</h2><div id="made"></div><div id="label" data-label="蠟燭"><p>人</p></div><p id="later">蝙蝠蟋蟀蜻蜓</p>${Array.from({ length: 24 }, (_, i) => `<p id="p${i}">${part(n).slice(i, i + 40).repeat(5)}</p>`).join('')}</body></html>`
  ))
}

/** An EPUB of these chapters, as a file. */
async function bookOf(title: string, chapters: string[]): Promise<string> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  )
  zip.file(
    'c.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">mixed</dc:identifier><dc:title>${title}</dc:title><dc:language>zh-TW</dc:language></metadata><manifest>${chapters.map((_, n) => `<item id="f${n}" href="${n}.xhtml" media-type="application/xhtml+xml"/>`).join('')}<item id="n" href="n.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine>${chapters.map((_, n) => `<itemref idref="f${n}"/>`).join('')}</spine></package>`
  )
  zip.file(
    'n.xhtml',
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>${chapters.map((_, n) => `<li><a href="${n}.xhtml">第${n + 1}章</a></li>`).join('')}</ol></nav></body></html>`
  )
  chapters.forEach((chapter, n) => zip.file(`${n}.xhtml`, chapter))
  const file = join(mkdtempSync(join(tmpdir(), 'pagewell-mixed-')), 'mixed.epub')
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}

/** The fonts the parts of the chapter shown are drawn in, but its epigraph: how many characters in each. */
async function drawnIn(page: Page, index: number): Promise<Record<string, number>> {
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('DOM.enable')
    await cdp.send('CSS.enable')
    const frame = await page.evaluate((n) => (window as any).__folioReader.getEngine().rendition.manager.views.all().find((v: any) => v.section.index === n).iframe.id as string, index)
    const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true })
    /** (as if the pointer were on it) */
    const pointedAt = async (node: any): Promise<void> => {
      if (node.attributes?.includes('p7')) await cdp.send('CSS.forcePseudoState', { nodeId: node.nodeId, forcedPseudoClasses: ['hover'] })
      for (const child of [...(node.children ?? []), ...(node.contentDocument ? [node.contentDocument] : [])]) await pointedAt(child)
    }
    await pointedAt(root)
    const count: Record<string, number> = {}
    const walk = async (node: any, inside: boolean): Promise<void> => {
      const attributes: string[] = node.attributes ?? []
      const id = attributes[attributes.indexOf('id') + 1]
      if (inside && attributes.includes('id') && /^(p\d+|head|made|label|later)$/.test(id)) {
        for (const nodeId of [node.nodeId, ...(node.pseudoElements ?? []).map((p: any) => p.nodeId)]) {
          for (const f of (await cdp.send('CSS.getPlatformFontsForNode', { nodeId })).fonts) count[f.familyName] = (count[f.familyName] ?? 0) + f.glyphCount
        }
      }
      for (const child of node.children ?? []) await walk(child, inside)
      if (node.contentDocument) await walk(node.contentDocument, id === frame)
    }
    await walk(root, false)
    return count
  } finally {
    await cdp.detach()
  }
}

for (const scrollMode of ['paged', 'vertical']) {
  test(`every part of a chapter is drawn in its font, whichever its first paragraph names: ${scrollMode === 'paged' ? 'pages' : 'the scrolling view'}`, async () => {
    const run: Launched = await launchApp()
    try {
      await run.library.evaluate((mode) => window.folio.updateSettings({ reader: { scrollMode: mode } } as never), scrollMode)
      await run.library.evaluate((file) => window.folio.importFiles([file]), await mixedBook())
      await expect.poll(() => run.library.evaluate(async () => (await window.folio.getLibrary()).books.every((b) => b.metadataReady))).toBe(true)
      const reader = await openReader(run.app, run.library, '字型混用')
      await reader.waitForFunction(() => {
        const state = (window as any).__folioReader?.useReader.getState()
        return state?.relocation && state.toc.length >= 4
      })
      for (const n of [0, 1, 2, 3]) {
        await reader.evaluate((n) => {
          const { getEngine, useReader } = (window as any).__folioReader
          return getEngine().goToToc(useReader.getState().toc[n])
        }, n)
        await reader.waitForTimeout(600)
        const fonts = await drawnIn(reader, n)
        // (the bundled font calls itself by its thinnest weight)
        expect(Object.keys(fonts), `chapter ${n + 1}`).toEqual(['Noto Serif TC ExtraLight'])
        // ...and its frame has room for all of it
        if (scrollMode === 'paged') {
          const [frame, text] = await reader.evaluate((n) => {
            const view = (window as any).__folioReader.getEngine().rendition.manager.views.all().find((v: any) => v.section.index === n)
            const last = view.contents.document.querySelector('#p23').getClientRects()
            return [view.iframe.offsetWidth, last[last.length - 1].right]
          }, n)
          expect(text).toBeLessThanOrEqual(frame)
          expect(text).toBeGreaterThan(frame - (await reader.locator('.reader-viewport').boundingBox())!.width)
        }
      }
      // a weight that changes with the chapter open, as where a style sheet has lighter type for the dark
      await reader.evaluate(() => {
        const view = (window as any).__folioReader.getEngine().rendition.manager.views.all().find((v: any) => v.section.index === 3)
        view.contents.document.querySelector('#later').style.fontWeight = '300'
      })
      await reader.waitForTimeout(600)
      expect(Object.keys(await drawnIn(reader, 3)), 'chapter 4, with a line made lighter').toEqual(['Noto Serif TC ExtraLight'])
      // another type style, chosen with chapters open: every part of all of them changes (scrolled,
      // two wait for the same faces)
      await run.library.evaluate(() => window.folio.updateSettings({ reader: { typeStyle: 'hei' } } as never))
      const open = (): Promise<number[]> => reader.evaluate(() => (window as any).__folioReader.getEngine().rendition.manager.views.all().filter((v: any) => v.contents).map((v: any) => v.section.index))
      await expect.poll(async () => Object.keys(await drawnIn(reader, 3)), { timeout: 10_000 }).toEqual(['Noto Sans TC Thin'])
      await reader.waitForTimeout(500)
      if (scrollMode === 'vertical') expect((await open()).length).toBeGreaterThan(1)
      for (const n of await open()) expect(Object.keys(await drawnIn(reader, n)), `chapter ${n + 1}, in the other style`).toEqual(['Noto Sans TC Thin'])
      await reader.close()
    } finally {
      await run.app.close()
    }
  })
}

// A long Chinese chapter is laid out in a font with one blank for all of its characters, as wide as
// they are (stand-in.ts): each page is given its own font before it is seen, and the rest while the
// reader is idle. Here that waits until it is let, and the chapter stays in the blank.
for (const [title, file, chinese, style] of [
  ['西遊記', 'xiyouji.epub', {}, {}],
  ['西遊記, in vertical lines', 'xiyouji.epub', { vertical: true }, {}],
  ['西遊記, in Simplified', 'xiyouji-simplified.epub', {}, {}],
  // (each page needs other files of the bold font, which come as it is turned to)
  ['西遊記, in bold', 'xiyouji.epub', {}, { bold: true }]
] as const) {
  test(`a long chapter is laid out in a blank as it is in its own font, and no page is seen in it: ${title}`, async () => {
    const run: Launched = await launchApp()
    try {
      await importFixtures(run.library, [file])
      await run.library.evaluate((book) => window.folio.updateSettings({ reader: { customizations: { book } } } as never), style)
      const id = await run.library.evaluate(async (chinese) => {
        const [{ id }] = (await window.folio.getLibrary()).books
        await window.folio.saveBookData(id, { chinese: { asked: true, ...chinese } } as never)
        return id
      }, chinese)
      await run.app.context().addInitScript(() => {
        const w = window as any
        const idle = window.requestIdleCallback.bind(window)
        const waiting: (() => void)[] = []
        w.__rest = () => {
          window.requestIdleCallback = idle
          for (const go of waiting) go()
        }
        // (the page count waits its turn with another limit)
        window.requestIdleCallback = (done, options) => (options?.timeout === 500 ? waiting.push(() => idle(done, options)) : idle(done, options))
      })
      const [page] = await Promise.all([run.app.waitForEvent('window', (p) => p.url().includes(id)), run.library.evaluate((id) => window.folio.openBook(id), id)])
      const state = (): Promise<{ location: string; place: string; boxes: string[]; blank: boolean; seen: number; seenBlank: string[]; unseenBlank: number }> =>
        page.evaluate(() => {
          const engine = (window as any).__folioReader.getEngine()
          const { location, place } = (window as any).__folioReader.useReader.getState().relocation
          const contents = engine.rendition.getContents()[0]
          const doc: Document = contents.document
          const frame = contents.window.frameElement.getBoundingClientRect()
          const room = document.querySelector('.reader-viewport .epub-container')!.getBoundingClientRect()
          const texts = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
          const range = doc.createRange()
          const boxes: string[] = []
          const seenBlank: string[] = []
          let [seen, unseenBlank] = [0, 0]
          for (let node = texts.nextNode(); node; node = texts.nextNode()) {
            range.selectNodeContents(node)
            const own = Array.from(range.getClientRects())
            // (a line of bold text, in many files, is a 64th of a pixel longer at times)
            boxes.push(...own.map((box) => [box.left, box.top, box.width, box.height].map((n) => n.toFixed(1)).join()))
            if (!/\p{Script=Han}/u.test(node.nodeValue!)) continue
            const inBlank = getComputedStyle(node.parentElement!).fontFamily.includes('Blank')
            const inView = own.some((box) => box.right + frame.left > room.left && box.left + frame.left < room.right && box.bottom + frame.top > room.top && box.top + frame.top < room.bottom)
            if (inView) seen++
            if (inBlank && inView) seenBlank.push(node.nodeValue!.slice(0, 20))
            if (inBlank && !inView) unseenBlank++
          }
          return { location, place, boxes, blank: /--folio-blank/.test(doc.documentElement.getAttribute('style') ?? ''), seen, seenBlank, unseenBlank }
        })
      await page.waitForFunction(() => {
        const s = (window as any).__folioReader?.useReader.getState()
        return s?.status === 'ready' && !!s.relocation
      })
      // the page it opens at, others turned to, and one gone to in the chapter
      let now = await state()
      const check = (where: string): void => {
        expect(now.seen, where).toBeGreaterThan(0)
        expect(now.seenBlank, where).toEqual([])
      }
      check('as it opens')
      const go = async (where: string, move: () => Promise<unknown>): Promise<void> => {
        const from = now.location
        await move()
        await expect.poll(async () => (now = await state()).location, { message: where }).not.toBe(from)
        check(where)
      }
      const on = 'vertical' in chinese ? 'ArrowLeft' : 'ArrowRight'
      for (const turn of [1, 2, 3]) await go(`after ${turn} turns`, () => page.keyboard.press(on))
      await go('further on in the chapter', () => page.evaluate(() => {
        const engine = (window as any).__folioReader.getEngine()
        const contents = engine.rendition.getContents()[0]
        return engine.goTo(contents.cfiFromNode(contents.document.querySelectorAll('p')[150]))
      }))
      // all the rest of it is in the blank meanwhile
      expect(now.blank).toBe(true)
      expect(now.unseenBlank).toBeGreaterThan(100)
      const inTheBlank = now
      await page.evaluate(() => (window as any).__rest())
      await expect.poll(async () => (now = await state()).blank, { timeout: 30_000 }).toBe(false)
      expect(now.seenBlank.length + now.unseenBlank).toBe(0)
      expect(now.boxes.length).toBeGreaterThan(1000)
      expect(now.boxes, 'where its text is').toEqual(inTheBlank.boxes)
      expect([now.location, now.place]).toEqual([inTheBlank.location, inTheBlank.place])
      // ...and nothing is left of it on the chapter
      expect(await page.evaluate(() => (window as any).__folioReader.getEngine().rendition.getContents()[0].document.querySelectorAll('[style*="Folio"]').length)).toBe(0)
      await page.close()
    } finally {
      await run.app.close()
    }
  })
}

// A first letter set some lines high has the room of what is drawn of it, and of a blank that is none.
test('a chapter whose paragraphs open with a large letter is not laid out in a blank', async () => {
  const run: Launched = await launchApp()
  try {
    const chapter = (style: string): string => `<html xmlns="http://www.w3.org/1999/xhtml" lang="zh-TW"><head><title>大字</title><style>${style}</style></head><body>${Array.from({ length: 30 }, (_, i) => `<p class="opens">${part(1).slice(i, i + 40).repeat(5)}</p>`).join('')}</body></html>`
    await run.library.evaluate((file) => window.folio.importFiles([file]), await bookOf('大字', [chapter('.opens::first-letter { initial-letter: 3; }'), chapter('')]))
    await expect.poll(() => run.library.evaluate(async () => (await window.folio.getLibrary()).books.every((b) => b.metadataReady))).toBe(true)
    await run.app.context().addInitScript(() => {
      window.requestIdleCallback = () => 0
    })
    const reader = await openReader(run.app, run.library, '大字')
    const inBlank = (n: number): Promise<boolean | undefined> =>
      reader.evaluate((n) => {
        const { getEngine, useReader } = (window as any).__folioReader ?? {}
        const view = useReader?.getState().relocation && getEngine().rendition.manager.views.all().find((v: any) => v.section.index === n)
        return view?.contents ? /--folio-blank/.test(view.contents.document.documentElement.getAttribute('style') ?? '') : undefined
      }, n)
    await expect.poll(() => inBlank(0)).toBe(false)
    // (another of its length is)
    await reader.evaluate(() => (window as any).__folioReader.getEngine().goTo('1.xhtml'))
    await expect.poll(() => inBlank(1)).toBe(true)
    await reader.close()
  } finally {
    await run.app.close()
  }
})
