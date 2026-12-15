// Writes the comics of the tests, their pages drawn here:
// - e2e/fixtures/manga.cbz: eleven pictures that read right to left (ComicInfo.xml says so),
//   the sixth a drawing across two pages; stored out of order as page1, page10, page11,
//   page2…, with what zips carry along that is no page (__MACOSX, Thumbs.db)
// - e2e/fixtures/paper-moon.zip: a ZIP of pictures and nothing else: a cover and two
//   chapters in folders of their own, the second in a folder numbered 10
// Run with: node scripts/make-comics.mjs
import { writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import JSZip from 'jszip'
import { inNumber, png } from './png.mjs'

const fixtures = join(dirname(fileURLToPath(import.meta.url)), '..', 'e2e', 'fixtures')
const WIDTH = 480
const HEIGHT = 690
const INK = [28, 26, 30]
const PAPER = [252, 251, 247]

/** A panel's scene: a sky in bands, a sun or moon, and two ranges of hills. */
function scene(x, y, [left, top, right, bottom], seed, tint) {
  const w = right - left
  const h = bottom - top
  const u = (x - left) / w
  const v = (y - top) / h
  const ridge = (base, size, wave) => base + size * Math.sin(u * wave + seed) + size * 0.4 * Math.sin(u * wave * 2.7 + seed * 2)
  if (v > ridge(0.82, 0.05, 5)) return INK
  if (v > ridge(0.64, 0.07, 7)) return tint.map((c) => Math.round(c * 0.55))
  const sun = Math.hypot(x - (left + w * (0.25 + 0.5 * ((seed * 0.37) % 1))), y - (top + h * 0.32))
  if (sun < Math.min(w, h) * 0.17) return PAPER
  // halftone dots, denser towards the top, as screentone is
  const dot = Math.hypot((x % 8) - 4, (y % 8) - 4)
  if (dot < 3.2 * (0.75 - v)) return tint.map((c) => Math.round(c * 0.7))
  return tint
}

const LAYOUTS = [
  [[0, 0, 1, 0.42], [0, 0.42, 0.45, 1], [0.45, 0.42, 1, 1]],
  [[0, 0, 0.6, 0.36], [0.6, 0, 1, 0.36], [0, 0.36, 1, 0.7], [0, 0.7, 1, 1]],
  [[0, 0, 1, 0.3], [0, 0.3, 0.5, 0.66], [0.5, 0.3, 1, 0.66], [0, 0.66, 1, 1]]
]

/** A page: panels on paper, its number in a balloon. `across`: one drawing over two pages. */
function page(n, tint, { across = false, cover = false } = {}) {
  const width = across ? WIDTH * 2 : WIDTH
  const margin = across || cover ? 0 : 26
  const panels = (across || cover ? [[0, 0, 1, 1]] : LAYOUTS[n % LAYOUTS.length]).map(([l, t, r, b]) => {
    const gap = margin ? 5 : 0
    const w = width - 2 * margin
    const h = HEIGHT - 2 * margin
    return [margin + l * w + gap, margin + t * h + gap, margin + r * w - gap, margin + b * h - gap]
  })
  const [bx, by] = across ? [width * 0.75, HEIGHT * 0.2] : cover ? [width / 2, HEIGHT * 0.36] : [(panels[0][0] + panels[0][2]) / 2, (panels[0][1] + panels[0][3]) / 2]
  return png(width, HEIGHT, (x, y) => {
    const balloon = Math.hypot((x - bx) / 1.35, y - by)
    if (inNumber(n, bx, by, 9, x, y)) return INK
    if (balloon < 58) return [255, 255, 255]
    if (balloon < 62) return INK
    const panel = panels.findIndex(([l, t, r, b]) => x >= l && x < r && y >= t && y < b)
    if (panel < 0) return PAPER
    const [l, t, r, b] = panels[panel]
    if (margin && (x - l < 3 || r - x < 3 || y - t < 3 || b - y < 3)) return INK
    return scene(x, y, panels[panel], n * 1.7 + panel, tint)
  })
}

const GREY = [196, 196, 200]
const pages = Array.from({ length: 11 }, (_, i) => {
  const n = i + 1
  return { name: `page${n}.png`, data: page(n, n === 1 ? [226, 120, 88] : GREY, { across: n === 6, cover: n === 1 }) }
}).sort((a, b) => (a.name < b.name ? -1 : 1))

const manga = new JSZip()
for (const { name, data } of pages) manga.file(name, data)
manga.file('__MACOSX/._page1.png', Buffer.from([0, 5, 22, 7, 0, 2, 0, 0]))
manga.file('Thumbs.db', Buffer.alloc(64, 1))
manga.file(
  'ComicInfo.xml',
  `<?xml version="1.0" encoding="utf-8"?>
<ComicInfo xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Title>山的另一邊</Title>
  <Series>紙月亮</Series>
  <Number>3</Number>
  <Writer>林小頁</Writer>
  <Summary>為頁頁的測試畫的漫畫。</Summary>
  <LanguageISO>zh-TW</LanguageISO>
  <Manga>YesAndRightToLeft</Manga>
</ComicInfo>
`
)

const folders = new JSZip()
const TINTS = [[120, 150, 196], [150, 186, 160], [212, 178, 120]]
folders.file('Paper Moon/cover.png', page(1, TINTS[0], { cover: true }))
for (const [chapter, first] of [['Chapter 10', 4], ['Chapter 2', 2]]) {
  for (const n of [first, first + 1]) folders.file(`Paper Moon/${chapter}/${n}.png`, page(n, TINTS[n % 3]))
}

for (const [name, zip] of [['manga.cbz', manga], ['paper-moon.zip', folders]]) {
  // (entries dated alike, so the same script writes the same file)
  for (const file of Object.values(zip.files)) file.date = new Date('2026-12-15T00:00:00Z')
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' })
  writeFileSync(join(fixtures, name), buffer)
  console.log(`wrote ${name} (${Math.round(buffer.length / 1024)} KB)`)
}
