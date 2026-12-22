import { expect, Page, test } from '@playwright/test'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import JSZip from 'jszip'
import { launchApp, Launched, openReader, selectWords } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// Words selected in a book with a gloss beside each character (zhuyin in a children's book, pinyin):
// the words, without the glosses, in all that is made of them.

const GLOSSES: Record<string, string> = { 春: 'ㄔㄨㄣ', 天: 'ㄊㄧㄢ', 花: 'ㄏㄨㄚ', 瓣: 'ㄅㄢˋ', 不: 'ㄅㄨˋ', 知: 'ㄓ', 道: 'ㄉㄠˋ', 落: 'ㄌㄨㄛˋ', 發: 'ㄈㄚ', 明: 'ㄇㄧㄥˊ' }

/** Each character that has a gloss as a ruby of its own, with parentheses for a browser without ruby or without them. */
const ruby = (text: string, parentheses: boolean): string =>
  [...text].map((c) => (GLOSSES[c] ? `<ruby>${c}${parentheses ? '<rp>(</rp>' : ''}<rt>${GLOSSES[c]}</rt>${parentheses ? '<rp>)</rp>' : ''}</ruby>` : c)).join('')

async function makeBook(title: string, parentheses: boolean): Promise<string> {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  )
  zip.file(
    'c.opf',
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">${title}</dc:identifier><dc:title>${title}</dc:title><dc:language>zh-TW</dc:language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/><item id="n" href="n.xhtml" properties="nav" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>`
  )
  zip.file('n.xhtml', '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="a.xhtml">一</a></li></ol></nav></body></html>')
  zip.file(
    'a.xhtml',
    `<html xmlns="http://www.w3.org/1999/xhtml" lang="zh-TW"><head><title>一</title></head><body><p>${ruby('春天的花瓣，不知道落了多少。', parentheses)}</p>\n<p>${ruby('他發明了一種新的說法。', parentheses)}</p><p>沒有注音的一段。</p>
<p>床前${ruby('明', parentheses)}月光<br/>
  疑是地上霜</p><p>${ruby('春', parentheses)}眠不覺曉，<br style="display: none"/>處處聞啼鳥？　夜來風雨聲</p><table><tr><td>星期一</td><td>${ruby('花', parentheses)}開</td></tr><tr><td>星期二</td><td>放晴</td></tr></table>
<pre>${ruby('知', parentheses)} = 1
  y = 2</pre><p>仰望${ruby('天', parentheses)}上<span style="visibility: hidden">看不見</span><span style="-webkit-user-select: none; user-select: none">［頁12］</span>人間</p></body></html>`
  )
  const file = join(mkdtempSync(join(tmpdir(), 'pagewell-e2e-')), `${title}.epub`)
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  return file
}

let ctx: Launched
test.beforeAll(async () => {
  ctx = await launchApp()
  const files = [await makeBook('注音甲', true), await makeBook('注音乙', false)]
  await ctx.library.evaluate((p) => window.folio.importFiles(p), files)
  await expect.poll(() => ctx.library.evaluate(async () => (await window.folio.getLibrary()).books.filter((b) => b.metadataReady).length)).toBe(2)
})
test.afterAll(async () => {
  await ctx.app.close()
})

async function open(title: string, vertical: boolean): Promise<Page> {
  await ctx.library.evaluate(
    async ([t, v]) => {
      const book = (await window.folio.getLibrary()).books.find((b) => b.title === t)!
      await window.folio.saveBookData(book.id, { chinese: { vertical: v, asked: true }, annotations: [] } as any)
    },
    [title, vertical] as const
  )
  const reader = await openReader(ctx.app, ctx.library, title)
  await reader.waitForFunction(() => !!(window as any).__folioReader?.useReader.getState().relocation, null, { timeout: 60_000 })
  return reader
}

/** Selects from the first `from` of the book's words to the next `to` after it, glosses passed over. */
const select = (reader: Page, from: string, to: string): Promise<string> =>
  selectWords(
    reader,
    ([a, b]) => {
      const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement | null)?.contentDocument
      if (!doc?.body) return null
      const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
      const nodes: Text[] = []
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) if (!node.parentElement!.closest('rt, rp')) nodes.push(node)
      const start = nodes.findIndex((node) => node.data.includes(a))
      const end = nodes.findIndex((node, i) => i >= start && node.data.includes(b))
      if (start < 0 || end < 0) return null
      const range = doc.createRange()
      range.setStart(nodes[start], nodes[start].data.indexOf(a))
      range.setEnd(nodes[end], nodes[end].data.indexOf(b) + b.length)
      return range
    },
    [from, to] as const
  )

const around = (reader: Page): Promise<{ before: string; after: string }> =>
  reader.evaluate(() => {
    const { before, after } = (window as any).__folioReader.useReader.getState().selection.around
    return { before, after }
  })

for (const [title, vertical] of [['注音甲', false], ['注音甲', true], ['注音乙', false]] as const) {
  test(`words are taken without their glosses: ${title}, ${vertical ? 'vertical' : 'horizontal'}`, async () => {
    const reader = await open(title, vertical)
    expect(await select(reader, '花', '瓣')).toBe('花瓣')
    expect(await around(reader)).toEqual({ before: '春天的', after: '，不知道落了多少。' })
    // (just after a ruby the browser goes back to the start of the line)
    expect(await select(reader, '知', '道')).toBe('知道')
    expect(await select(reader, '的', '花')).toBe('的花')
    expect(await select(reader, '落', '明')).toBe('落了多少。\n他發明')
    // looked up, highlighted, and on a card
    expect(await select(reader, '發', '明')).toBe('發明')
    await expect(reader.locator('.sel-actions button', { hasText: '查字典' })).toBeVisible()
    await reader.click('.sel-color >> nth=0')
    await expect.poll(() => reader.evaluate(() => (window as any).__folioReader.useReader.getState().data.annotations.map((a: any) => a.text))).toEqual(['發明'])
    await select(reader, '花', '瓣')
    await reader.click('.sel-actions button:has-text("做成卡片")')
    await expect(reader.locator('.card-dialog .qc-quote')).toHaveText('花瓣')
    await reader.keyboard.press('Escape')
    // the lines of a poem, the cells of a table and a program's lines stay apart; what can't be seen or selected is not taken
    expect(await select(reader, '床前', '地上霜')).toBe('床前明月光\n疑是地上霜')
    // (a line's end that isn't shown is none, and a wide space stays wide)
    expect(await select(reader, '眠不覺', '夜來')).toBe('眠不覺曉，處處聞啼鳥？　夜來')
    expect(await select(reader, '星期一', '放晴')).toBe('星期一\t花開\n星期二\t放晴')
    expect(await select(reader, ' = 1', 'y = 2')).toBe('= 1\n  y = 2')
    expect(await select(reader, '仰望', '人間')).toBe('仰望天上人間')
    // copied from the keyboard as from the menu
    const copied = await reader.evaluate(() => {
      const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement).contentDocument!
      const e = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })
      doc.dispatchEvent(e)
      return [e.defaultPrevented, e.clipboardData!.getData('text/plain'), /ㄊ/.test(e.clipboardData!.getData('text/html'))]
    })
    expect(copied).toEqual([true, '仰望天上人間', false])
    // a paragraph with none is taken as it was
    expect(await select(reader, '沒有', '一段')).toBe('沒有注音的一段')
    // a gloss alone is still a gloss
    const gloss = await selectWords(reader, () => {
      const doc = (document.querySelector('.reader-viewport iframe') as HTMLIFrameElement).contentDocument!
      const range = doc.createRange()
      range.selectNodeContents(doc.querySelector('rt')!)
      return range
    })
    expect(gloss).toBe('ㄔㄨㄣ')
    await reader.close()
  })
}
