// The release check of the Chinese classics shelf: `npx tsx e2e/classics-check.ts`
// (`--style ming` reads them in 明體, `--only 23962,24264` takes some, `--out file.json`
// keeps the numbers). Run it before each release, with `npm run build` first.
//
// Every book on the shelf (src/renderer/src/lib/classics.ts) is opened as a new reader
// would open it, with default settings, off screen (PAGEWELL_HIDDEN=1). For the page it
// opens on, its first chapter and a chapter from its middle, three spreads each, it counts
// - headings stranded at the foot of a page, their text on the next one;
// - lines that start with a closing punctuation mark (，。、」…);
// - pages that end a line or more short while their text runs on to the next page (not
//   before a new chapter, which starts a page of its own);
// and it lists the contents. A book whose contents name fewer than three chapters, or that
// opens on a line of Latin letters, is flagged.
//
// The books are downloaded once from Project Gutenberg into .cache/classics (not committed).
import type { ElectronApplication, Page } from '@playwright/test'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { launchApp, ROOT } from './launch'

/* eslint-disable @typescript-eslint/no-explicit-any */

const CACHE = join(ROOT, '.cache', 'classics')
const SHOWCASE = join(ROOT, '.cache', 'showcase')
const WIDTH = 1240
const HEIGHT = 820

/** The shelf's ebook numbers and titles, read from classics.ts so the check follows the shelf. */
function shelf(): { id: number; title: string }[] {
  const source = readFileSync(join(ROOT, 'src', 'renderer', 'src', 'lib', 'classics.ts'), 'utf8')
  const list = source.slice(source.indexOf('export const CHINESE_CLASSICS'))
  return [...list.matchAll(/c\((\d+), '([^']+)'/g)].map((m) => ({ id: Number(m[1]), title: m[2] }))
}

async function bookFile(id: number): Promise<string> {
  mkdirSync(CACHE, { recursive: true })
  const file = join(CACHE, `${id}.epub`)
  if (existsSync(file)) return file
  const shown = join(SHOWCASE, `${id}.epub`)
  if (existsSync(shown)) return shown
  for (const url of [`https://www.gutenberg.org/ebooks/${id}.epub3.images`, `https://gutenberg.pglaf.org/cache/epub/${id}/pg${id}-images-3.epub`]) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(90_000) })
      if (!res.ok) continue
      writeFileSync(file, Buffer.from(await res.arrayBuffer()))
      return file
    } catch {
      // the mirror next
    }
  }
  throw new Error(`could not download ${id}`)
}

async function importBooks(library: Page, paths: string[]): Promise<void> {
  await library.evaluate((p) => window.folio.importFiles(p), paths)
  const deadline = Date.now() + 300_000
  for (;;) {
    const done = await library.evaluate(async (n) => {
      const { books } = await window.folio.getLibrary()
      return books.length >= n && books.every((b) => b.metadataReady)
    }, paths.length)
    if (done) return
    if (Date.now() > deadline) throw new Error('import timed out')
    await library.waitForTimeout(500)
  }
}

async function openBook(app: ElectronApplication, library: Page, id: string): Promise<Page> {
  const [page] = await Promise.all([app.waitForEvent('window', (p) => p.url().includes(id)), library.evaluate((bookId) => window.folio.openBook(bookId), id)])
  await page.waitForLoadState('domcontentloaded')
  await app.evaluate(
    ({ BrowserWindow }, { url, width, height }) => {
      const win = BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === url)
      win?.setBounds({ x: 40, y: 40, width, height })
    },
    { url: page.url(), width: WIDTH, height: HEIGHT }
  )
  await page.waitForFunction(
    () => {
      const s = (window as any).__folioReader?.useReader.getState()
      return s && (s.status === 'error' || (s.status === 'ready' && !!s.relocation))
    },
    null,
    { timeout: 120_000 }
  )
  // the contents a Chinese book finds in its text (it reads every chapter), and the type settling
  let last = -1
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(1000)
    const n = await page.evaluate(() => ((window as any).__folioReader.useReader.getState().toc ?? []).length)
    if (n === last && i >= 2) break
    last = n
  }
  return page
}

/**
 * Measures the spread in view. Evaluated as a string, so nothing is transpiled into it.
 * Lines are grouped from the characters' boxes; a page is a column of the viewport.
 */
const MEASURE = String.raw`(() => {
  const CLOSING = '、。，．：；？！）〕］｝〉》」』】〙〗〟｠…‥”’';
  const HEADING = '[data-folio-heading], h1, h2, h3, h4, h5, h6';
  const vp = document.querySelector('.reader-viewport').getBoundingClientRect();
  const R = window.__folioReader; const eng = R.getEngine(); const rel = R.useReader.getState().relocation || {};
  const across = eng.pagesAcross || 1; const vertical = !!eng.vertical; const pw = vp.width / across;
  const out = { chapter: rel.chapterLabel || '', page: rel.pageLeft, lines: 0, closingStarts: [], stranded: [], short: [], latinFirst: '' };
  if (vertical) return out;
  const pageOf = (x) => Math.max(0, Math.min(across - 1, Math.floor((x - vp.left) / pw)));
  for (const f of document.querySelectorAll('.reader-viewport iframe')) {
    const fr = f.getBoundingClientRect(); const doc = f.contentDocument; if (!doc || !doc.body) continue;
    if (fr.right <= vp.left || fr.left >= vp.right) continue;
    const range = doc.createRange(); const chars = [];
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const pe = n.parentElement; if (!pe || pe.closest('script, style')) continue;
      const d = n.data;
      for (let i = 0; i < d.length; i++) {
        if (/[\s\u00ad\u200b\u2060]/.test(d[i])) continue;
        range.setStart(n, i); range.setEnd(n, i + 1);
        const r = range.getClientRects()[0]; if (!r || (!r.width && !r.height)) continue;
        const x = fr.left + r.left + r.width / 2; const y = fr.top + r.top + r.height / 2;
        const shown = x > vp.left && x < vp.right && y > vp.top && y < vp.bottom;
        const sup = !!pe.closest('sup, sub, rt') || getComputedStyle(pe).float !== 'none';
        chars.push({ ch: d[i], node: n, i, x, y, top: fr.top + r.top, bottom: fr.top + r.bottom, el: pe, shown, sup });
      }
    }
    const shown = chars.filter((c) => c.shown && !c.sup);
    const lines = [];
    for (const c of shown) {
      const p = pageOf(c.x); const last = lines[lines.length - 1];
      if (last && last.p === p && c.y >= last.top && c.y <= last.bottom) { last.chars.push(c); last.bottom = Math.max(last.bottom, c.bottom); }
      else lines.push({ p, top: c.top, bottom: c.bottom, chars: [c] });
    }
    out.lines += lines.length;
    for (const l of lines) {
      if (CLOSING.includes(l.chars[0].ch)) out.closingStarts.push(l.chars.slice(0, 12).map((c) => c.ch).join(''));
    }
    if (lines.length && !out.latinFirst) {
      const first = lines[0].chars.map((c) => c.ch).join('');
      if (/^[A-Za-z]/.test(first) && !/[㐀-鿿]/.test(first)) out.latinFirst = first.slice(0, 40);
    }
    // stranded headings: the heading's last line on one page, its text on a later one
    for (const h of doc.querySelectorAll(HEADING)) {
      const hc = chars.filter((c) => h.contains(c.el) && c.shown); if (!hc.length) continue;
      const after = chars.find((c) => !h.contains(c.el) && (h.compareDocumentPosition(c.el) & Node.DOCUMENT_POSITION_FOLLOWING));
      const hp = pageOf(hc[hc.length - 1].x);
      if (after && (after.x - vp.left) >= 0 && Math.floor((after.x - vp.left) / pw) > hp) out.stranded.push(h.textContent.trim().replace(/\s+/g, ' ').slice(0, 20));
    }
    // pages that end a line or more short while their text runs on
    const pitch = (() => { const gaps = []; for (let k = 1; k < lines.length; k++) if (lines[k].p === lines[k - 1].p) gaps.push(lines[k].top - lines[k - 1].top); gaps.sort((a, b) => a - b); return gaps[Math.floor(gaps.length / 2)] || 0; })();
    for (let p = 0; p < across && pitch; p++) {
      const ls = lines.filter((l) => l.p === p); if (!ls.length) continue;
      const lastLine = ls[ls.length - 1]; const lastChar = lastLine.chars[lastLine.chars.length - 1];
      const gap = vp.bottom - 20 - lastLine.bottom;
      if (gap < pitch - 1) continue;
      const k = chars.indexOf(lastChar); const next = chars.slice(k + 1).find((c) => !c.sup);
      if (!next) continue;
      const nextEl = next.el;
      if (nextEl.closest(HEADING)) continue;
      const block = nextEl.closest('p, div, li, blockquote, section, body');
      if (block && /column|page|always|left|right/.test(getComputedStyle(block).breakBefore)) continue;
      out.short.push({ page: p, lines: Math.round((gap / pitch) * 10) / 10, before: lastLine.chars.slice(-6).map((c) => c.ch).join(''), next: next.ch });
    }
  }
  return out;
})()`

interface Place {
  where: string
  chapter: string
  lines: number
  closingStarts: string[]
  stranded: string[]
  short: { page: number; lines: number; before: string; next: string }[]
  latinFirst: string
}

interface BookReport {
  id: number
  title: string
  contents: { count: number; chapters: number; sample: string[] }
  flags: string[]
  places: Place[]
}

/** The contents in reading order, nested entries after their parent (a string: see MEASURE). */
const FLAT_TOC = `(() => { const out = []; const stack = [...(window.__folioReader.useReader.getState().toc || [])].reverse();
  while (stack.length) { const it = stack.pop(); out.push(it); for (const kid of [...(it.children || [])].reverse()) stack.push(kid); }
  return out; })()`

async function tocItems(r: Page): Promise<{ label: string; index: number }[]> {
  return r.evaluate(`${FLAT_TOC}.map((it, index) => ({ label: String(it.label || '').trim(), index }))`)
}

async function goToEntry(r: Page, index: number): Promise<void> {
  await r.evaluate(`window.__folioReader.getEngine().goToToc(${FLAT_TOC}[${index}])`)
  await r.waitForTimeout(1800)
}

async function spreads(r: Page, where: string, count: number): Promise<Place[]> {
  const out: Place[] = []
  for (let i = 0; i < count; i++) {
    const m = (await r.evaluate(MEASURE)) as Omit<Place, 'where'>
    out.push({ where: i ? `${where}+${i}` : where, ...m })
    await r.evaluate(() => (window as any).__folioReader.getEngine().next())
    await r.waitForTimeout(900)
  }
  return out
}

/** A contents entry that is no chapter of the text: Project Gutenberg's licence or notice. */
const NOT_A_CHAPTER = /project gutenberg|license|licence/i

async function check(app: ElectronApplication, library: Page, bookId: string, id: number, title: string): Promise<BookReport> {
  const r = await openBook(app, library, bookId)
  const report: BookReport = { id, title, contents: { count: 0, chapters: 0, sample: [] }, flags: [], places: [] }
  try {
    const status = await r.evaluate(() => (window as any).__folioReader.useReader.getState().status)
    if (status !== 'ready') {
      report.flags.push('did not open')
      return report
    }
    const toc = await tocItems(r)
    const chapters = toc.filter((e) => !NOT_A_CHAPTER.test(e.label))
    report.contents = { count: toc.length, chapters: chapters.length, sample: toc.slice(0, 4).map((e) => e.label.slice(0, 24)) }
    if (chapters.length < 3) report.flags.push(`contents name ${chapters.length} chapter(s)`)
    report.places.push(...(await spreads(r, 'open', 1)))
    if (chapters.length) {
      await goToEntry(r, chapters[0].index)
      report.places.push(...(await spreads(r, 'first', 3)))
      const middle = chapters[Math.floor(chapters.length / 2)]
      if (middle !== chapters[0]) {
        await goToEntry(r, middle.index)
        report.places.push(...(await spreads(r, 'middle', 3)))
      }
    }
    if (report.places[0]?.latinFirst) report.flags.push(`opens on "${report.places[0].latinFirst}"`)
  } finally {
    await r.close()
  }
  return report
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main(): Promise<void> {
  const only = arg('--only')?.split(',').map(Number)
  const style = arg('--style') ?? 'book'
  const books = shelf().filter((b) => !only || only.includes(b.id))
  const files = new Map<number, string>()
  for (const b of books) files.set(b.id, await bookFile(b.id))
  const { app, library } = await launchApp(undefined, { PAGEWELL_HIDDEN: '1' })
  const reports: BookReport[] = []
  try {
    await library.evaluate((s) => window.folio.updateSettings({ reader: { typeStyle: s } } as any), style)
    await importBooks(library, [...files.values()])
    const records = await library.evaluate(async () => (await window.folio.getLibrary()).books.map((b) => ({ id: b.id, file: b.originalPath ?? '' })))
    for (const b of books) {
      const name = files.get(b.id)!.split(/[\\/]/).pop()!
      const record = records.find((x) => x.file.endsWith(name))
      if (!record) continue
      try {
        const report = await check(app, library, record.id, b.id, b.title)
        reports.push(report)
        const sum = (k: 'closingStarts' | 'stranded' | 'short'): number => report.places.reduce((n, p) => n + p[k].length, 0)
        console.log(
          `${b.title.padEnd(6, '　')} contents ${String(report.contents.chapters).padStart(3)}  stranded ${sum('stranded')}  closing-starts ${sum('closingStarts')}  short pages ${sum('short')}  ${report.flags.join('; ')}`
        )
      } catch (err) {
        console.log(`${b.title}: ERROR ${String(err).split('\n')[0]}`)
        reports.push({ id: b.id, title: b.title, contents: { count: 0, chapters: 0, sample: [] }, flags: ['error'], places: [] })
      }
    }
  } finally {
    await app.close()
  }
  const total = (k: 'closingStarts' | 'stranded' | 'short'): number => reports.reduce((n, r) => n + r.places.reduce((m, p) => m + p[k].length, 0), 0)
  const lines = reports.reduce((n, r) => n + r.places.reduce((m, p) => m + p.lines, 0), 0)
  const spreadsMeasured = reports.reduce((n, r) => n + r.places.length, 0)
  console.log(
    `\n${reports.length} books, ${spreadsMeasured} spreads, ${lines} lines: stranded headings ${total('stranded')}, lines starting with closing punctuation ${total('closingStarts')}, short pages ${total('short')}, flagged books ${reports.filter((r) => r.flags.length).length}`
  )
  const out = arg('--out')
  if (out) writeFileSync(out, JSON.stringify({ style, reports }, null, 2))
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
