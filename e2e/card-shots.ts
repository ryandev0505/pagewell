// The card images in docs/screenshots: quote cards from 《西遊記》 (in Traditional and in
// Simplified characters) and Alice, a reading review of a made-up year in each language,
// and a showcase of three cards side by side for each README.
// Rendered by the app's own card renderer, off screen, so nothing shows on the desktop:
// `npx tsx e2e/card-shots.ts`
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { pathToFileURL } from 'url'
import type { CardSpec, QuoteCardSpec, ReviewCardSpec } from '../src/shared/quote-card'
import { readingReview } from '../src/shared/review'
import type { BookRecord, ReadingStats } from '../src/shared/types'
import { launchApp, ROOT } from './launch'

const DOCS = join(ROOT, 'docs', 'screenshots')

/** Books finished in the made-up year, in the order they were finished. */
const BOOKS: [string, string][] = [
  ['西遊記', '吳承恩'],
  ['紅樓夢', '曹雪芹'],
  ["Alice's Adventures in Wonderland", 'Lewis Carroll'],
  ['傲慢與偏見', '珍．奧斯汀'],
  ['老人與海', '海明威'],
  ['浮生六記', '沈復']
]

/** The same books as a reader in mainland China has them: mainland editions. */
const BOOKS_HANS: [string, string][] = [
  ['西游记', '吴承恩'],
  ['红楼梦', '曹雪芹'],
  ['爱丽丝梦游仙境', '刘易斯·卡罗尔'],
  ['傲慢与偏见', '简·奥斯汀'],
  ['老人与海', '海明威'],
  ['浮生六记', '沈复']
]

/** The year as an English-speaking reader has it: English books (the Store's US pictures show it). */
const BOOKS_EN: [string, string][] = [
  ['Pride and Prejudice', 'Jane Austen'],
  ['Jane Eyre', 'Charlotte Brontë'],
  ["Alice's Adventures in Wonderland", 'Lewis Carroll'],
  ['The Great Gatsby', 'F. Scott Fitzgerald'],
  ['Moby Dick', 'Herman Melville'],
  ['Meditations', 'Marcus Aurelius']
]

/** A year of reading, made up the same way every run: about three days in five, mostly at night. */
function madeUpYear(list: [string, string][]): { stats: ReadingStats; books: BookRecord[] } {
  let seed = 7
  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647
  const books = list.map(
    ([title, author], i) =>
      ({ id: `b${i}`, title, author, hasCover: false, coverVersion: 0, finished: true, finishedAt: new Date(2026, 1 + i * 2, 12).getTime() }) as BookRecord
  )
  const stats: ReadingStats = { days: {}, books: {}, hours: {} }
  for (let d = new Date(2026, 0, 1); d <= new Date(2026, 10, 28); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    if (random() < 0.42) continue
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const seconds = Math.round(300 + random() * 3300)
    stats.days[key] = seconds
    // mostly the first book (the one read longest)
    const id = random() < 0.35 ? 'b0' : books[Math.floor(random() * books.length)].id
    ;(stats.books![id] ??= {})[key] = seconds
    const hours = (stats.hours![key.slice(0, 7)] ??= new Array<number>(24).fill(0))
    hours[random() < 0.6 ? 21 : 7] += seconds
  }
  return { stats, books }
}

const XIYOUJI =
  '那座山正當頂上，有一塊仙石。其石有三丈六尺五寸高，有二丈四尺圍圓。三丈六尺五寸高，按周天三百六十五度；二丈四尺圍圓，按政曆二十四氣。'
const XIYOUJI_HANS =
  '那座山正当顶上，有一块仙石。其石有三丈六尺五寸高，有二丈四尺围圆。三丈六尺五寸高，按周天三百六十五度；二丈四尺围圆，按政历二十四气。'
const ALICE = '“Begin at the beginning,” the King said, very gravely, “and go on till you come to the end: then stop.”'

function cards(): Record<string, CardSpec> {
  const made = madeUpYear(BOOKS)
  const year = readingReview(made.stats, made.books, { year: 2026 })
  const madeHans = madeUpYear(BOOKS_HANS)
  const yearHans = readingReview(madeHans.stats, madeHans.books, { year: 2026 })
  const madeEn = madeUpYear(BOOKS_EN)
  const yearEn = readingReview(madeEn.stats, madeEn.books, { year: 2026 })
  const zh = { paper: 'rice', dark: false, typeStyle: 'ming', language: 'zh-TW' } as const
  const zhCN = { paper: 'rice', dark: false, typeStyle: 'ming', language: 'zh-CN' } as const
  const en = { paper: 'rice', dark: false, typeStyle: 'classic', language: 'en' } as const
  const review = (face: ReviewCardSpec['face'], base: typeof zh | typeof zhCN | typeof en): ReviewCardSpec => ({
    ...base,
    kind: 'review',
    face,
    review: base === zhCN ? yearHans : base === en ? yearEn : year,
    size: 'portrait'
  })
  const quote: QuoteCardSpec = {
    ...zh,
    quote: XIYOUJI,
    note: '石頭的尺寸按著天數與節氣，開篇就把天地裝進一塊石頭裡。',
    title: '西遊記',
    author: '吳承恩',
    vertical: true,
    size: 'portrait',
    showSource: true
  }
  return {
    'quote-card': quote,
    'quote-card-en': {
      ...en,
      quote: ALICE,
      note: 'The best advice for writing anything.',
      title: "Alice's Adventures in Wonderland",
      author: 'Lewis Carroll',
      vertical: false,
      size: 'portrait',
      showSource: true
    },
    'quote-card-zh-CN': {
      ...zhCN,
      quote: XIYOUJI_HANS,
      note: '石头的尺寸按着天数与节气，开篇就把天地装进一块石头里。',
      title: '西游记',
      author: '吴承恩',
      vertical: true,
      size: 'portrait',
      showSource: true,
      script: 'hans'
    },
    'review-summary': review('summary', zh),
    'review-calendar': review('calendar', zh),
    'review-books': review('books', zh),
    'review-summary-zh-CN': review('summary', zhCN),
    'review-calendar-zh-CN': review('calendar', zhCN),
    'review-books-zh-CN': review('books', zhCN),
    'review-summary-en': review('summary', en),
    'review-calendar-en': review('calendar', en)
  }
}

/** Three cards side by side, as they'd sit in a feed, for the top of the README. */
const SHOWCASES: Record<string, string[]> = {
  showcase: ['quote-card', 'review-summary', 'review-calendar'],
  'showcase-zh-CN': ['quote-card-zh-CN', 'review-summary-zh-CN', 'review-calendar-zh-CN'],
  'showcase-en': ['quote-card-en', 'review-summary-en', 'review-calendar-en']
}

async function main(): Promise<void> {
  process.env.PAGEWELL_HIDDEN = '1'
  const { app, library } = await launchApp(mkdtempSync(join(tmpdir(), 'pagewell-cards-')))
  try {
    await library.locator('.empty-state h2').waitFor()
    for (const [name, spec] of Object.entries(cards())) {
      await app.evaluate((_electron, path) => {
        process.env.PAGEWELL_CARD_SAVE_PATH = path
      }, join(DOCS, `${name}.png`))
      if (!(await library.evaluate((s) => window.folio.renderCard(s as never, 'save'), spec))) throw new Error(`${name} was not rendered`)
      console.log('card', name)
    }

    for (const [name, parts] of Object.entries(SHOWCASES)) {
      const page = join(tmpdir(), `pagewell-${name}.html`)
      const images = parts.map((p) => `<img src="${pathToFileURL(join(DOCS, `${p}.png`)).href}">`).join('')
      writeFileSync(
        page,
        `<!doctype html><style>
          body { margin: 0; width: 2400px; padding: 80px 0; box-sizing: border-box; display: flex; justify-content: center; gap: 64px; background: #dedbd5; }
          img { width: 720px; box-shadow: 0 2px 6px rgba(40, 30, 20, 0.12), 0 18px 48px rgba(40, 30, 20, 0.16); }
        </style><body>${images}</body>`
      )
      // the page at its exact size, as the cards are: a window can't be larger than the screen
      // (in a session of its own: the app's windows may load no file: URL outside the app)
      const jpeg = await app.evaluate(async ({ BrowserWindow }, page) => {
        const win = new BrowserWindow({ show: false, width: 800, height: 400, webPreferences: { offscreen: true, partition: 'card-shots' } })
        try {
          await win.loadFile(page)
          const dbg = win.webContents.debugger
          dbg.attach('1.3')
          await dbg.sendCommand('Emulation.setDeviceMetricsOverride', { width: 2400, height: 1000, deviceScaleFactor: 1, mobile: false })
          await win.webContents.executeJavaScript('Promise.all([...document.images].map((i) => i.decode()))')
          const height = await win.webContents.executeJavaScript('document.body.scrollHeight')
          const shot = (await dbg.sendCommand('Page.captureScreenshot', {
            format: 'jpeg',
            quality: 88,
            clip: { x: 0, y: 0, width: 2400, height, scale: 1 },
            captureBeyondViewport: true
          })) as { data: string }
          dbg.detach()
          return shot.data
        } finally {
          win.destroy()
        }
      }, page)
      writeFileSync(join(DOCS, `${name}.jpg`), Buffer.from(jpeg, 'base64'))
      console.log('showcase', name)
    }
  } finally {
    await app.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
