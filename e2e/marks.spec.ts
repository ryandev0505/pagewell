import { expect, Page, test } from '@playwright/test'
import { importFixtures, launchApp, openReader } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

// A highlight and an underline over several paragraphs, as they are drawn. The paragraph between
// the first and the last was one solid block, and an underline a red box round every line of it.

interface Drawn {
  boxes: { width: number; height: number; stroke: string }[]
  /** how far each line stands from the foot of its words' box, or in vertical text from its right side */
  lines: { across: number; down: number; from: number; stroke: string }[]
  /** more than the height of a line of the text (its width, where the lines are vertical), and less than two */
  line: number
}

/** Marks the text from the third letter of a paragraph to the third of the one two further on. */
async function marked(page: Page, color: string): Promise<Drawn> {
  await page.evaluate((color) => {
    const engine = (window as any).__folioReader.getEngine()
    const contents = engine.rendition.getContents()[0]
    const paragraphs = [...contents.document.querySelectorAll('p')].filter((p: any) => p.textContent.trim().length > 60 && p.firstChild.nodeType === 3) as HTMLElement[]
    const range = contents.document.createRange()
    range.setStart(paragraphs[0].firstChild!, 3)
    range.setEnd(paragraphs[2].firstChild!, 3)
    engine.setAnnotations([{ id: color, color, cfi: contents.cfiFromRange(range), text: '', createdAt: 1, progress: 0 }])
  }, color)
  await expect(page.locator(`.reader-viewport g[data-id="${color}"] rect`).first()).toBeAttached()
  return page.evaluate((color) => {
    const contents = (window as any).__folioReader.getEngine().rendition.getContents()[0]
    const parts = [...document.querySelectorAll(`.reader-viewport g[data-id="${color}"] > *`)]
    const vertical = getComputedStyle(contents.document.body).writingMode.startsWith('vertical')
    let box = new DOMRect()
    const boxes: Drawn['boxes'] = []
    const lines: Drawn['lines'] = []
    for (const part of parts) {
      const at = part.getBoundingClientRect()
      const stroke = getComputedStyle(part).stroke
      if (part.localName === 'rect') {
        box = at
        boxes.push({ width: at.width, height: at.height, stroke })
      } else lines.push({ across: at.width, down: at.height, from: vertical ? box.right - at.right : box.bottom - at.bottom, stroke })
    }
    // (twice the size of its type is more than a line's box, and less than two)
    return { boxes, lines, line: 2 * parseFloat(contents.window.getComputedStyle(contents.document.querySelector('p')).fontSize) }
  }, color)
}

for (const [file, title, vertical] of [
  ['alice.epub', 'Alice', false],
  ['vertical.epub', '西遊記', true]
] as const) {
  test(`marks are on the words, line by line: ${vertical ? 'vertical lines' : 'across the page'}`, async () => {
    const { app, library } = await launchApp()
    try {
      await importFixtures(library, [file])
      const reader = await openReader(app, library, title)
      await reader.waitForFunction(() => (window as any).__folioReader?.useReader.getState().relocation)
      await reader.evaluate(() => (window as any).__folioReader.getEngine().goToProgress(0.4))
      await reader.waitForTimeout(800)
      const thickness = (box: { width: number; height: number }): number => (vertical ? box.width : box.height)

      const highlight = await marked(reader, 'yellow')
      expect(highlight.boxes.length).toBeGreaterThan(3)
      for (const box of highlight.boxes) expect(thickness(box)).toBeLessThan(highlight.line)

      const underline = await marked(reader, 'underline')
      expect(underline.boxes).toHaveLength(highlight.boxes.length)
      expect(new Set(underline.boxes.map((box) => box.stroke))).toEqual(new Set(['none']))
      expect(underline.lines).toHaveLength(underline.boxes.length)
      for (const [i, line] of underline.lines.entries()) {
        expect(line.stroke).toBe('rgb(216, 72, 59)')
        expect(Math.abs(line.from)).toBeLessThanOrEqual(2)
        expect(vertical ? line.down : line.across).toBeCloseTo(vertical ? underline.boxes[i].height : underline.boxes[i].width, -1)
      }

      // a line is under the words, and none between them and the readings over them
      await reader.evaluate(() => {
        const engine = (window as any).__folioReader.getEngine()
        const contents = engine.rendition.getContents()[0]
        const p = [...contents.document.querySelectorAll('p')].find((p: any) => p.textContent.trim().length > 60 && p.firstChild.nodeType === 3) as HTMLElement
        const ruby = contents.document.createElement('ruby')
        ruby.innerHTML = '漢字<rt>ㄏㄢˋㄗˋ</rt>'
        p.prepend(ruby)
        const range = contents.document.createRange()
        range.setStart(ruby.firstChild, 0)
        range.setEnd(ruby.nextSibling, 3)
        engine.setAnnotations([{ id: 'ruby', color: 'underline', cfi: contents.cfiFromRange(range), text: '', createdAt: 1, progress: 0 }])
      })
      const ruby = reader.locator('.reader-viewport g[data-id="ruby"]')
      await expect(ruby.locator('rect')).toHaveCount(3)
      await expect(ruby.locator('line')).toHaveCount(2)
    } finally {
      await app.close()
    }
  })
}
