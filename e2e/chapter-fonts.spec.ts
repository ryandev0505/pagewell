import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { importFixtures, launchApp, Launched, openReader, slowWindows } from './launch'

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
// they are (stand-in.ts): each page is given its own font before it is painted, and the rest while
// the reader is idle. Here that waits until it is let, and the chapter stays in the blank.

/** In each window opened from now on: what draws the rest of a chapter waits for __rest(). */
const holdTheRest = (run: Launched): Promise<void> =>
  run.app.context().addInitScript(() => {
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

/** Opens the only book there is, its Chinese shown so. */
async function openIt(run: Launched, chinese = {}): Promise<Page> {
  const id = await run.library.evaluate(async (chinese) => {
    const [{ id }] = (await window.folio.getLibrary()).books
    await window.folio.saveBookData(id, { chinese: { asked: true, ...chinese } } as never)
    return id
  }, chinese)
  const [page] = await Promise.all([run.app.waitForEvent('window', (p) => p.url().includes(id)), run.library.evaluate((id) => window.folio.openBook(id), id)])
  await page.waitForFunction(() => {
    const s = (window as any).__folioReader?.useReader.getState()
    return s?.status === 'ready' && !!s.relocation
  }, null, { timeout: 60_000 })
  return page
}

const inBold = (run: Launched): Promise<unknown> => run.library.evaluate(() => window.folio.updateSettings({ reader: { customizations: { book: { bold: true } } } } as never))

/** How many elements of the chapter shown are set by the rules of the blank (stand-in.ts). */
const setApart = (page: Page): Promise<number> => page.evaluate(() => (window as any).__folioReader.getEngine().rendition.getContents()[0].document.querySelectorAll('[data-folio-set]').length)

for (const [title, file, chinese] of [
  ['西遊記', 'xiyouji.epub', {}],
  ['西遊記, in vertical lines', 'xiyouji.epub', { vertical: true }],
  ['西遊記, in Simplified', 'xiyouji-simplified.epub', {}]
] as const) {
  test(`a long chapter is laid out in a blank as it is in its own font, and no page is seen in it: ${title}`, async () => {
    const run: Launched = await launchApp()
    try {
      await importFixtures(run.library, [file])
      await holdTheRest(run)
      const page = await openIt(run, chinese)
      const state = (): Promise<{ location: string; place: string; boxes: string[]; seen: number; seenBlank: string[]; unseenBlank: number; notPlain: string[] }> =>
        page.evaluate(async () => {
          // (looked at between two frames: a page just moved is drawn in the next)
          await new Promise((done) => requestAnimationFrame(() => setTimeout(done)))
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
          const notPlain: string[] = []
          let [seen, unseenBlank] = [0, 0]
          for (let node = texts.nextNode(); node; node = texts.nextNode()) {
            range.selectNodeContents(node)
            const own = Array.from(range.getClientRects())
            // (a line of bold text, in many files, is a 64th of a pixel longer at times)
            boxes.push(...own.map((box) => [box.left, box.top, box.width, box.height].map((n) => n.toFixed(1)).join()))
            if (!/\p{Script=Han}/u.test(node.nodeValue!)) continue
            const { fontFamily, fontWeight } = getComputedStyle(node.parentElement!)
            const inBlank = fontFamily.includes('Blank')
            const inView = own.some((box) => box.right + frame.left > room.left && box.left + frame.left < room.right && box.bottom + frame.top > room.top && box.top + frame.top < room.bottom)
            if (inView) seen++
            if (inBlank && inView) seenBlank.push(node.nodeValue!.slice(0, 20))
            if (inBlank && !inView) unseenBlank++
            if (inBlank && fontWeight !== '400') notPlain.push(node.nodeValue!.slice(0, 20))
          }
          return { location, place, boxes, seen, seenBlank, unseenBlank, notPlain }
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
      // all the rest of it is in the blank meanwhile, but what is in another weight
      expect(now.unseenBlank).toBeGreaterThan(100)
      expect(now.notPlain).toEqual([])
      const inTheBlank = now
      await page.evaluate(() => (window as any).__rest())
      await expect.poll(async () => (now = await state()).unseenBlank, { timeout: 30_000 }).toBe(0)
      expect(now.seenBlank).toEqual([])
      expect(now.boxes.length).toBeGreaterThan(1000)
      expect(now.boxes, 'where its text is').toEqual(inTheBlank.boxes)
      expect([now.location, now.place]).toEqual([inTheBlank.location, inTheBlank.place])
      // ...and nothing is left of it on the chapter
      await expect.poll(() => page.evaluate(() => (window as any).__folioReader.getEngine().rendition.getContents()[0].document.adoptedStyleSheets.length)).toBe(0)
      expect(await setApart(page)).toBe(0)
      await page.close()
    } finally {
      await run.app.close()
    }
  })
}

// What counts is what is painted: a page in the blank for one frame was seen as an empty one (a tenth
// of a second of it on a slow PC), and no look between two frames found it.
for (const bold of [false, true]) {
  test(`no page of a long chapter is painted empty, however it is turned to, on a slow PC${bold ? ': in bold' : ''}`, async () => {
    // (frames can be had from a window drawn off screen alone)
    const run: Launched = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
    try {
      await importFixtures(run.library, ['xiyouji.epub'])
      if (bold) await inBold(run)
      await holdTheRest(run)
      await slowWindows(run.app, 4)
      // the dark points in the middle of each frame, clear of the bars
      await run.app.evaluate(({ app }) => {
        const g = globalThis as any
        g.__painted = []
        app.on('web-contents-created', (_event, contents) =>
          contents.on('paint', (_event, _dirty, image) => {
            const { width, height } = image.getSize()
            const points = image.toBitmap()
            let ink = 0
            for (let y = Math.round(height * 0.15); y < height * 0.85; y += 2) {
              for (let x = Math.round(width * 0.08); x < width * 0.92; x += 2) {
                const i = (y * width + x) * 4
                if (points[i] + points[i + 1] + points[i + 2] < 380) ink++
              }
            }
            g.__painted.push(ink)
          })
        )
      })
      const page = await openIt(run)
      const painted = (from = 0): Promise<number[]> => run.app.evaluate((_electron, from) => (globalThis as any).__painted.slice(from), from)
      /** The page once another than before has been painted, and stands still: as it was painted last. */
      const settled = async (before?: number): Promise<number> => {
        if (before !== undefined) await expect.poll(async () => (await painted()).at(-1)).not.toBe(before)
        let [count, still] = [0, 0]
        while (still < 4) {
          await page.waitForTimeout(50)
          const { length } = await painted()
          still = length === count ? still + 1 : 0
          count = length
        }
        return (await painted()).at(-1)!
      }
      const { x, y, width, height } = (await page.locator('.reader-viewport').boundingBox())!
      const cdp = await page.context().newCDPSession(page)
      const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number): Promise<unknown> =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x: x + width * at, y: y + height / 2 }] })
      const swipe = async (): Promise<void> => {
        await touch('touchStart', 0.7)
        for (const at of [0.6, 0.5, 0.4, 0.3]) await touch('touchMove', at)
        await touch('touchEnd')
      }
      const jump = (share: number): Promise<void> =>
        page.evaluate((share) => {
          const engine = (window as any).__folioReader.getEngine()
          const contents = engine.rendition.getContents()[0]
          const paragraphs = contents.document.querySelectorAll('p')
          void engine.goTo(contents.cfiFromNode(paragraphs[Math.floor(share * paragraphs.length)]))
        }, share)
      const moves: [string, () => Promise<unknown>][] = [
        ...Array.from({ length: 7 }, (_, i): [string, () => Promise<unknown>] => [`key ${i + 1}`, () => page.keyboard.press('ArrowRight')]),
        ...[0.3, 0.55, 0.2, 0.7, 0.45, 0.85, 0.15].map((share): [string, () => Promise<unknown>] => [`jump to ${share}`, () => jump(share)]),
        ...Array.from({ length: 6 }, (_, i): [string, () => Promise<unknown>] => [`swipe ${i + 1}`, swipe])
      ]
      const wrong: string[] = []
      let was = await settled()
      // (each page gone to below has about as much on it as the first, and one in the blank next to nothing)
      const least = was / 3
      expect(least).toBeGreaterThan(500)
      for (const [name, move] of moves) {
        const { length } = await painted()
        const place = await page.evaluate(() => (window as any).__folioReader.useReader.getState().relocation.location)
        await move()
        await page.waitForFunction((place) => (window as any).__folioReader.useReader.getState().relocation.location !== place, place)
        const now = await settled(was)
        expect(now, name).toBeGreaterThan(least)
        // (the page left, then the one turned to, and nothing between them)
        const others = (await painted(length)).filter((ink) => Math.abs(ink - was) > 30 && Math.abs(ink - now) > 30)
        if (others.length) wrong.push(`${name}: ${others.join(', ')} between ${was} and ${now}`)
        was = now
      }
      expect(wrong).toEqual([])
      // bold text never stands in the blank; the rest has done so all along
      if (bold) expect(await setApart(page)).toBe(0)
      else expect(await setApart(page)).toBeGreaterThan(100)
      // ...nor as it is given its own font, pages being turned fast meanwhile
      const { length } = await painted()
      await page.evaluate(() => (window as any).__rest())
      for (let i = 0; i < 8; i++) {
        await page.keyboard.press(i % 4 === 3 ? 'ArrowLeft' : 'ArrowRight')
        await page.waitForTimeout(120)
      }
      await settled()
      expect(Math.min(...(await painted(length)))).toBeGreaterThan(least)
      await page.close()
    } finally {
      await run.app.close()
    }
  })
}

// A page is shown after five seconds, its fonts there or not. When they came after all, the chapter
// was put in the blank then, and its page stayed empty.
test('a font that takes long to come leaves no page empty', async () => {
  const run: Launched = await launchApp()
  try {
    await importFixtures(run.library, ['xiyouji.epub'])
    await run.app.evaluate(({ session }) => {
      session.defaultSession.webRequest.onBeforeRequest(({ url }, done) => {
        if (!/han-400/.test(url)) return done({})
        ;(globalThis as any).__held = true
        setTimeout(() => done({}), 7000)
      })
    })
    const page = await openIt(run)
    expect(await run.app.evaluate(() => (globalThis as any).__held)).toBe(true)
    /** The fonts that the characters in view are set in, and whether the chapter's own has come. */
    const seen = (): Promise<{ blank: boolean; own: boolean }> =>
      page.evaluate(() => {
        const { document: doc } = (window as any).__folioReader.getEngine().rendition.getContents()[0]
        const room = document.querySelector('.reader-viewport .epub-container')!.getBoundingClientRect()
        const frame = doc.defaultView.frameElement.getBoundingClientRect()
        const inView = [...doc.querySelectorAll('p')].filter((p) => /\p{Script=Han}/u.test(p.textContent) && [...p.getClientRects()].some((box) => box.right + frame.left > room.left && box.left + frame.left < room.right))
        return { blank: !inView.length || inView.some((p) => getComputedStyle(p).fontFamily.includes('Blank')), own: [...doc.fonts].some((face: any) => face.weight === '400' && face.status === 'loaded' && /4E00/i.test(face.unicodeRange)) }
      })
    expect((await seen()).blank).toBe(false)
    await expect.poll(async () => (await seen()).own).toBe(true)
    await page.waitForTimeout(500)
    expect((await seen()).blank).toBe(false)
    expect(await setApart(page)).toBe(0)
    await page.close()
  } finally {
    await run.app.close()
  }
})

// What a style sheet puts in, the blank would stand in for too, and nothing in the text tells of it.
// A first letter set some lines high has the room of what is drawn of it, and of a blank that is none.
test('only plain text of a chapter stands in the blank', async () => {
  const run: Launched = await launchApp()
  try {
    const text = (i: number): string => part(1).slice(i % 20, (i % 20) + 40).repeat(5)
    const chapter = (style: string, body = ''): string => `<html xmlns="http://www.w3.org/1999/xhtml" lang="zh-TW"><head><title>大字</title><style>${style}</style></head><body>${body}${Array.from({ length: 30 }, (_, i) => `<p class="opens">${text(i)}</p>`).join('')}</body></html>`
    const odd = [
      ['.a { --w: "變數"; } .a::before { content: var(--w); }', `<p class="a odd">${text(1)}</p>`],
      ['.b { counter-increment: b; } .b::after { content: counter(b, cjk-ideographic); }', `<p class="b odd">${text(2)}</p>`],
      ['.c { &::before { content: "巢狀"; } }', `<p class="c odd">${text(3)}</p>`],
      ['.d { display: list-item; list-style: cjk-ideographic inside; }', `<div class="d odd">${text(4)}</div>`],
      ['q { quotes: "書" "云"; }', `<p><q class="odd">${text(5)}</q></p>`],
      ['.e::first-letter { font-weight: bold; }', `<div class="e"><p class="odd">${text(6)}</p></div>`],
      ['.f { font-weight: 500; }', `<p class="f odd">${text(7)}</p>`],
      ['@keyframes moves { from { margin-left: 9em; } } .j { animation: moves 1s; }', `<p class="j odd">${text(13)}</p>`],
      ['', `<p>${text(8)}<b class="odd">${text(9)}</b><img class="odd" src="none.png" alt="圖中文字"/></p>`],
      ['.g { height: 1em; }', `<p class="g out">${text(10)}</p>`]
    ]
    // (a box that scrolls by itself was painted blank as its bar was dragged, which takes no frame of the page's)
    // (and to go through very many paragraphs in every frame, and lay them all out again in parts, took longer than it saved)
    const boxes = [['color: inherit', '<p>天地玄黃</p>'.repeat(1100)], ['height: 5em; overflow-y: scroll', text(11)], ['overflow-x: auto', `<div><p>${text(12)}</p></div>`], ['width: 9em', '<textarea rows="2"></textarea>']]
    await run.library.evaluate((file) => window.folio.importFiles([file]), await bookOf('大字', [
      chapter('.opens::first-letter { initial-letter: 3; }'),
      chapter(odd.map(([style]) => style).join(' '), `<h1 style="height: 60em">大字</h1>${odd.map(([, body]) => body).join('')}`),
      ...boxes.map(([style, body]) => chapter(`.box { ${style}; }`, `<div class="box">${body}</div>`))
    ]))
    await expect.poll(() => run.library.evaluate(async () => (await window.folio.getLibrary()).books.every((b) => b.metadataReady))).toBe(true)
    await holdTheRest(run)
    const page = await openIt(run)
    expect(await setApart(page)).toBe(0)
    const blank = (of: string): Promise<boolean[]> =>
      page.evaluate((of) => [...(window as any).__folioReader.getEngine().rendition.getContents()[0].document.querySelectorAll(of)].map((el) => getComputedStyle(el).fontFamily.includes('Blank')), of)
    for (const n of boxes.keys()) {
      await page.evaluate((n) => (window as any).__folioReader.getEngine().goTo(`${n}.xhtml`), n + 2)
      await expect.poll(async () => (await blank('.box')).length, { message: boxes[n][0] }).toBe(1)
      expect(await setApart(page), boxes[n][0]).toBe(0)
    }
    // (the chapter between, whose first page is one heading)
    await page.evaluate(() => (window as any).__folioReader.getEngine().goTo('1.xhtml'))
    await expect.poll(async () => (await blank('.opens')).filter(Boolean).length).toBeGreaterThan(10)
    expect(await blank('.odd')).toEqual(Array(10).fill(false))
    // (text that runs out of its element can be on any page)
    expect(await blank('.out')).toEqual([false])
    await page.close()
  } finally {
    await run.app.close()
  }
})
