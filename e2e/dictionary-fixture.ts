/**
 * Two small dictionaries for the tests, built by the code that builds the real ones, and a
 * server on this PC that hands them out in place of the release on GitHub: no test downloads
 * anything. The entries are written for the tests, not taken from the dictionaries.
 */
import { createHash } from 'crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { createServer, type ServerResponse } from 'http'
import type { AddressInfo } from 'net'
import { join } from 'path'
import { brotliCompressSync } from 'zlib'
// @ts-expect-error a script of plain JavaScript
import { englishEntries, writeChinese, writeEnglish } from '../scripts/dictionary-data.mjs'
import type { DictionaryFile, DictionaryId } from '../src/shared/dictionary'

const reading = (title: string, n: number, bopomofo: string, pinyin: string, text: string, more: object = {}): object => ({
  title,
  reading: n,
  id: `${title}${n}`,
  bopomofo,
  pinyin,
  text,
  ...more
})

/** 說 with three readings, the third the one 論語 uses; 不亦 and 乎, but not 不亦說乎 nor 說乎. */
export const CHINESE = [
  reading('說', 1, 'ㄕㄨㄛ', 'shuō', '[動]\n1.用話把意思講出來。如：「說故事」。\n2.講解。\n[名]\n主張、道理。', { radical: '言', strokes: 14 }),
  reading('說', 2, 'ㄕㄨㄟˋ', 'shuì', '[動]\n用話勸人，使人聽從。如：「遊說」。', { radical: '言', strokes: 14 }),
  reading('說', 3, 'ㄩㄝˋ', 'yuè', '[動]\n高興。通「悅」。《論語．學而》：「學而時習之，不亦說乎！」', { radical: '言', strokes: 14 }),
  reading('不亦', 0, 'ㄅㄨˋ ㄧˋ', 'bù yì', '不也是。《論語．學而》：「有朋自遠方來，不亦樂乎？」'),
  reading('不', 0, 'ㄅㄨˋ', 'bù', '[副]\n表示否定。', { radical: '一', strokes: 4 }),
  reading('亦', 0, 'ㄧˋ', 'yì', '[副]\n也。', { radical: '亠', strokes: 6 }),
  reading('乎', 0, 'ㄏㄨ', 'hū', '[助]\n表示疑問的語氣。同「嗎」。', { radical: '丿', strokes: 5 }),
  reading('猴王', 0, 'ㄏㄡˊ ㄨㄤˊ', 'hóu wáng', '猴群的首領。', { similar: '猴首', opposite: '小猴' }),
  reading('猴', 0, 'ㄏㄡˊ', 'hóu', '[名]\n動物名。', { radical: '犬', strokes: 12 }),
  reading('王', 1, 'ㄨㄤˊ', 'wáng', '[名]\n一國的君主。', { radical: '玉', strokes: 4 }),
  // the second sense quotes a line of the 西遊記 the tests read
  reading('發明', 0, 'ㄈㄚ ㄇㄧㄥˊ', 'fā míng', '1.想出前所未有的東西。\n2.使物生長。《西遊記》第一回：「覆載群生仰至仁，發明萬物皆成善。」\n3.說明道理。'),
  reading('雲', 0, 'ㄩㄣˊ', 'yún', '[名]\n天上成團的水氣。', { radical: '雨', strokes: 12 }),
  reading('云', 0, 'ㄩㄣˊ', 'yún', '[動]\n說。', { radical: '二', strokes: 4 }),
  reading('缽', 0, 'ㄅㄛ', 'bō', '[名]\n盛飯菜的器具。', { radical: '缶', strokes: 10 }),
  reading('鉢', 0, '', '', '「缽」的異體字。', { radical: '金', strokes: 13 }),
  reading('圖字', 0, 'ㄊㄨˊ ㄗˋ', 'tú zì', '以圖代替的字，像&f0001_.png;這樣。')
]
const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')

const row = (word: string, translation: string, definition: string, bnc: number, exchange = '', phonetic = ''): object => ({
  word,
  phonetic,
  translation,
  definition,
  bnc: String(bnc),
  frq: '0',
  exchange
})

/** Rows as ECDICT's CSV has them. */
export const ENGLISH = [
  row('countenance', 'n. 面容, 支持, 镇定\\nvt. 支持', "n. the look of a person's face\\nv. allow (`let')", 14013, 's:countenances/3:countenances', "'kauntәnәns"),
  row('countenances', 'n. 面容( countenance的名词复数 )', 'n the look of a face', 0, '0:countenance/1:s3'),
  row('see', 'v. 看见', 'v perceive by sight', 70, 'p:saw/d:seen/i:seeing/3:sees', 'si:'),
  row('saw', 'n. 锯子\\nsee的过去式', 'n. a toothed tool', 6947, '0:see/1:p/s:saws', 'sɒ:'),
  row('leaf', 'n. 叶子', 'n. a part of a plant', 900, 's:leaves'),
  row('leave', 'v. 离开', 'v. go away', 200, '3:leaves/p:left'),
  row('rabbit', 'n. 兔子', 'n. a small animal with long ears', 2000, 's:rabbits'),
  row('thing', 'n. 东西, 事情', 'n. an object', 100, 's:things', "'θiŋ"),
  row('white', 'a. 白色的', 'a. of the colour of milk', 300),
  row('take off', 'v. 起飞', 'v. leave the ground', 0)
]

const CREDIT: Record<DictionaryId, string> = { zh: '測試用的國語字典，網址：http://dict.example/', en: 'Test English dictionary' }

export interface Fixture {
  files: DictionaryFile[]
  /** the packed files, by name */
  packed: Map<string, Buffer>
}

/** Builds the two dictionaries in a folder. */
export function buildFixture(dir: string): Fixture {
  mkdirSync(dir, { recursive: true })
  const packed = new Map<string, Buffer>()
  const files = (['zh', 'en'] as DictionaryId[]).map((id) => {
    const db = join(dir, `${id}.db`)
    rmSync(db, { force: true })
    const meta = {
      id,
      version: 'test',
      credit: CREDIT[id],
      site: 'http://dict.example/',
      licenseName: 'test',
      license: `${CREDIT[id]}\nThe licence of the test dictionary.`
    }
    if (id === 'zh') writeChinese(db, CHINESE, meta, [['f0001_.png', 'image/png', PICTURE]])
    else writeEnglish(db, englishEntries(ENGLISH), meta)
    const raw = readFileSync(db)
    const data = brotliCompressSync(raw)
    const file = `test-${id}.db.br`
    packed.set(file, data)
    return { id, version: 'test', file, sha256: createHash('sha256').update(data).digest('hex'), packedBytes: data.length, bytes: raw.length }
  })
  return { files, packed }
}

export interface Release {
  address: string
  /** how the next downloads go: 'slow' sends half, then waits for go(); 'gone' hangs up; 'page' is a Wi-Fi network's, to sign in */
  answer: 'file' | 'slow' | 'damaged' | 'missing' | 'gone' | 'page'
  /** sends every download on to another address, as GitHub does (one that has been sent on gets its answer) */
  redirect: string | null
  /** lets a slow download go on */
  go(): void
  /** every file asked for, in order */
  asked: string[]
  close(): Promise<void>
}

/** Serves the packed files on this PC. */
export async function serveRelease(packed: Map<string, Buffer>): Promise<Release> {
  let waiting: (() => void)[] = []
  const send = (res: ServerResponse, data: Buffer): void => {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(data.length) })
    if (release.answer !== 'slow') {
      res.end(data)
      return
    }
    const half = data.length >> 1
    res.write(data.subarray(0, half))
    waiting.push(() => res.end(data.subarray(half)))
  }
  const server = createServer((req, res) => {
    const name = (req.url ?? '').split('/').pop()!
    release.asked.push(name)
    if (release.redirect && !req.url!.startsWith('/moved/')) {
      res.writeHead(302, { Location: release.redirect + name }).end()
      return
    }
    const data = packed.get(name)
    if (release.answer === 'gone') req.socket.destroy()
    else if (!data || release.answer === 'missing') res.writeHead(404).end()
    else if (release.answer === 'page') res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('<title>Sign in</title>')
    else if (release.answer === 'damaged') {
      const bad = Buffer.from(data)
      bad[bad.length - 1] ^= 1
      send(res, bad)
    } else send(res, data)
  })
  const release: Release = {
    address: '',
    answer: 'file',
    redirect: null,
    go() {
      for (const finish of waiting) finish()
      waiting = []
    },
    asked: [],
    close: () =>
      new Promise((done) => {
        server.closeAllConnections()
        server.close(() => done())
      })
  }
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  release.address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  return release
}

/** The file PAGEWELL_DICTIONARIES names: where a test app downloads from, and what. */
export function writeReleaseFile(path: string, address: string, files?: DictionaryFile[]): string {
  writeFileSync(path, JSON.stringify({ address, files }))
  return path
}
