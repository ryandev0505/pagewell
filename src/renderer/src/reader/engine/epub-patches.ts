/**
 * Runtime fixes for epub.js 0.3.93.
 *
 * Mapping.splitTextNodeIntoRanges trims the text before computing word offsets
 * but applies those offsets to the untrimmed node, so page-start CFIs point a
 * few characters too early (often onto the previous page). It also treats a
 * whole CJK paragraph — which has no spaces — as a single word, so the start
 * of a page in a Chinese book resolves to the start of the paragraph on the
 * previous page. Restoring a saved position then shows the wrong page.
 *
 * The replacement splits on real offsets and yields one range per CJK char.
 */
import EpubCFI from 'epubjs/src/epubcfi'
import DefaultViewManager from 'epubjs/src/managers/default'
import Mapping from 'epubjs/src/mapping'
import { rawOffset, SHY, visibleOffset } from './hyphenation'
import { tokenOffsets } from './text-ranges'

function splitTextNodeIntoRanges(node: Node): Range[] {
  const doc = node.ownerDocument!
  if (node.nodeType !== Node.TEXT_NODE) {
    const range = doc.createRange()
    range.selectNodeContents(node)
    return [range]
  }
  const ranges = tokenOffsets(node.textContent ?? '').map(([start, end]) => {
    const range = doc.createRange()
    range.setStart(node, start)
    range.setEnd(node, end)
    return range
  })
  if (!ranges.length) {
    const range = doc.createRange()
    range.selectNodeContents(node)
    return [range]
  }
  return ranges
}

/**
 * DefaultViewManager.next only scrolls to the next spread when
 * `scrollLeft + offsetWidth + delta <= scrollWidth`. The spread width (delta)
 * is fractional at many window sizes / display scalings, so on the last spread
 * of a section that test can fail by less than a pixel and the final pages are
 * unreachable (next() silently does nothing). The same test with 2px of slack
 * for that rounding (offsetWidth is an integer, delta and scrollWidth are not).
 */
interface PagedManager {
  views: { length: number }
  isPaginated: boolean
  settings: { axis?: string; direction?: string }
  container: HTMLElement
  layout: { delta: number }
  scrollLeft: number
  scrollBy(x: number, y: number, silent: boolean): void
  next(): Promise<void> | undefined
}

export function nextSpreadAvailable(scrollLeft: number, offsetWidth: number, delta: number, scrollWidth: number): boolean {
  return delta > 0 && scrollLeft + offsetWidth + delta <= scrollWidth + 2
}

function patchNextSpread(): void {
  const proto = (DefaultViewManager as unknown as { prototype: PagedManager }).prototype
  const original = proto.next
  proto.next = function (this: PagedManager) {
    const dir = this.settings.direction
    const c = this.container
    if (this.views.length && this.isPaginated && this.settings.axis === 'horizontal' && (!dir || dir === 'ltr')) {
      if (nextSpreadAvailable(c.scrollLeft, c.offsetWidth, this.layout.delta, c.scrollWidth)) {
        this.scrollLeft = c.scrollLeft
        this.scrollBy(this.layout.delta, 0, true)
        return undefined
      }
    }
    return original.call(this)
  }
}

/**
 * Auto-hyphenation inserts soft hyphens into rendered text (hyphenation.ts).
 * CFI text offsets are counted without them and mapped back when resolved, so
 * a CFI is the same whether or not the page was hyphenated.
 */
interface CfiProto {
  pathTo(node: Node, offset: number | null | undefined, ignoreClass?: string): unknown
  toRange(doc?: Document, ignoreClass?: string): Range | null
}

function patchSoftHyphenOffsets(): void {
  const proto = (EpubCFI as unknown as { prototype: CfiProto }).prototype
  const pathTo = proto.pathTo
  proto.pathTo = function (this: CfiProto, node, offset, ignoreClass) {
    if (node && node.nodeType === Node.TEXT_NODE && offset != null && offset >= 0) {
      const data = (node as Text).data
      if (data.includes(SHY)) offset = visibleOffset(data, offset)
    }
    return pathTo.call(this, node, offset, ignoreClass)
  }
  const toRange = proto.toRange
  proto.toRange = function (this: CfiProto, doc, ignoreClass) {
    const range = toRange.call(this, doc, ignoreClass)
    if (!range) return range
    const fix = (node: Node, offset: number): number =>
      node.nodeType === Node.TEXT_NODE && (node as Text).data.includes(SHY) ? rawOffset((node as Text).data, offset) : offset
    const { startContainer, startOffset, endContainer, endOffset } = range
    const start = fix(startContainer, startOffset)
    const end = fix(endContainer, endOffset)
    if (start !== startOffset || end !== endOffset) {
      range.setEnd(endContainer, end)
      range.setStart(startContainer, start)
    }
    return range
  }
}

let applied = false

export function applyEpubPatches(): void {
  if (applied) return
  applied = true
  patchNextSpread()
  patchSoftHyphenOffsets()
  ;(Mapping as unknown as { prototype: { splitTextNodeIntoRanges: typeof splitTextNodeIntoRanges } }).prototype.splitTextNodeIntoRanges =
    splitTextNodeIntoRanges
}
