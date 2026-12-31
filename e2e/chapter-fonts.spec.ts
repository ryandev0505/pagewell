import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { launchApp, Launched, openReader } from './launch'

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
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  )
  const chapters = [0, 1, 2, 3]
  zip.file(
    'c.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">mixed</dc:identifier><dc:title>字型混用</dc:title><dc:language>zh-TW</dc:language></metadata><manifest>${chapters.map((n) => `<item id="f${n}" href="${n}.xhtml" media-type="application/xhtml+xml"/>`).join('')}<item id="n" href="n.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine>${chapters.map((n) => `<itemref idref="f${n}"/>`).join('')}</spine></package>`
  )
  zip.file(
    'n.xhtml',
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>${chapters.map((n) => `<li><a href="${n}.xhtml">第${n + 1}章</a></li>`).join('')}</ol></nav></body></html>`
  )
  for (const n of chapters) {
    zip.file(
      `${n}.xhtml`,
      // the epigraph has a font of its own; nothing else names one, and one line is the style sheet's
      `<html xmlns="http://www.w3.org/1999/xhtml" lang="zh-TW"><head><title>${n}</title><style>.own { font-family: DFKai-SB, 標楷體, cursive; } #made::before { content: "${MADE[n]}"; } #p1 { font-weight: 300; } #p2 { font-weight: 600; } #p3::first-letter { font-weight: bold; } #p4::first-line { font-weight: bold; } #p5::before { content: "註："; font-weight: bold; } #p6::before { content: "鷓鴣"; font-weight: 300; } #p7:hover { font-weight: bold; } #label { font-weight: bold; } #label p { font-weight: normal; } #label::before { content: attr(data-label); }</style></head><body><p class="own">${part(n).slice(0, 12)}</p><h2 id="head">${part(n).slice(12, 24)}</h2><div id="made"></div><div id="label" data-label="蠟燭"><p>人</p></div><p id="later">蝙蝠蟋蟀蜻蜓</p>${Array.from({ length: 24 }, (_, i) => `<p id="p${i}">${part(n).slice(i, i + 40).repeat(5)}</p>`).join('')}</body></html>`
    )
  }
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
