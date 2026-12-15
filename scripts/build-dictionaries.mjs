// Builds the dictionaries Pagewell offers to download when a word is first looked up:
//   Chinese  教育部《重編國語辭典修訂本》, the Ministry of Education's own release (CC BY-ND 3.0 TW)
//   English  ECDICT, English with Chinese glosses (MIT), cut to the words worth having in a book
//
//   npm run dictionaries
//
// It writes, in release/dictionaries/ (git-ignored: the data never goes into the repository):
//   <dictionary>.db.br           the SQLite file the app reads, packed with Brotli
//   <dictionary>-LICENSE.txt     the licence and the credit that go with it
//   README.md                    the text of the release on GitHub
// and src/shared/dictionary-files.json, what the app checks a download against. Upload the files
// as they are, to the release DICTIONARY_RELEASE (src/shared/dictionary.ts) names, and do not
// mark it as the latest: the app looks for its own new versions there.
//
// The sources are pinned, and kept in .cache/dict/. The same sources give the same files with
// the same Node.js (its SQLite and its Brotli): they were last built with the versions README.md
// names.
import { createHash } from 'crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { brotliCompressSync, constants } from 'zlib'
import JSZip from 'jszip'
import { chineseEntries, csvRows, documentText, englishEntries, pictureNames, sheetRows, writeChinese, writeEnglish } from './dictionary-data.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const CACHE = join(root, '.cache', 'dict', 'sources')
const OUT = join(root, 'release', 'dictionaries')
const MANIFEST = join(root, 'src', 'shared', 'dictionary-files.json')

const MOE = 'https://language.moe.gov.tw/001/Upload/Files/site_content/M0001/respub'
// Not the next commit (October 2026): all it changed was to give 1,499 entries the glosses they
// lacked, most of them slang whose English is copied from Urban Dictionary, which is nobody's to
// license. Here they have none, and so are left out.
const ECDICT_COMMIT = '82c9872576b23118d7c42e920c11beb77f510ae2'
const ECDICT = `https://raw.githubusercontent.com/skywind3000/ECDICT/${ECDICT_COMMIT}`
const SOURCES = {
  entries: [`${MOE}/download/dict_revised_2015_20260929.zip`, '65a24fff76d0fbfa078541f39761bb9f302bdf7ad6bb48be4ce1052d1b49f609'],
  pictures: [`${MOE}/download/dict_revised_pic_2015_20260929.zip`, '3450df1bd03fe2dee7185be666a27bf9fbc969ef58e6a5df4a9cb34c6c3225db'],
  terms: [`${MOE}/reviseddict_10312.odt`, 'ea1086d297ac5a7a795246f088cc49fd950f816ea508ed903fee936c4f8718ef'],
  ecdict: [`${ECDICT}/ecdict.csv`, '1a6947e04785db63613a92e14903cdae7954f7e84860b10e68e5c7cbb3f9c3cf'],
  ecdictLicense: [`${ECDICT}/LICENSE`, 'f8552dd246f61a4e064569eae6194a01c6b3d63b03bf27c6ca863593c549ed0f'],
  // the licence of WordNet 3.0, where ECDICT has many of its English definitions from
  wordnetLicense: [
    'https://raw.githubusercontent.com/moos/wordnet-db/c8fae10ffabb896aa7a2c10ace6b6474f9783f29/LICENSE',
    '7731175a77952e259390b496fab905e57118b8d19ad3a8383c67eee724ff443f'
  ]
}

const MOE_VERSION = '2015_20260929'
const MOE_SITE = 'http://dict.revised.moe.edu.tw/'
/** The credit, in the words the Ministry's terms ask for. */
const MOE_CREDIT = `中華民國教育部（Ministry of Education, R.O.C.）。《重編國語辭典修訂本》（版本編號：${MOE_VERSION}）網址：${MOE_SITE}`
const ECDICT_VERSION = '2025-01-02'
const ECDICT_SITE = 'https://github.com/skywind3000/ECDICT'

const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const text = (data) => data.toString('utf8').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n')
const tidy = (value) => value.split('\n').map((line) => line.trimEnd()).join('\n').trim()

async function source([url, hash]) {
  const file = join(CACHE, `${hash.slice(0, 12)}-${url.split('/').pop()}`)
  if (!existsSync(file)) {
    console.log(`Downloading ${url}`)
    const res = await fetch(url)
    if (!res.ok) throw new Error(`${url} answered ${res.status}`)
    const data = Buffer.from(await res.arrayBuffer())
    if (sha256(data) !== hash) throw new Error(`${url} is not the file that was checked (SHA-256 ${sha256(data)})`)
    mkdirSync(CACHE, { recursive: true })
    writeFileSync(file, data)
  }
  const data = readFileSync(file)
  if (sha256(data) !== hash) throw new Error(`${file} is damaged: delete it, and run this again`)
  return data
}

/** Packs a built file, and describes it for the app. */
function pack(id, name, version, db) {
  const raw = readFileSync(db)
  const packed = brotliCompressSync(raw, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length }
  })
  const file = `${name}.db.br`
  writeFileSync(join(OUT, file), packed)
  return { id, version, file, sha256: sha256(packed), packedBytes: packed.length, bytes: raw.length }
}

async function chinese() {
  const zip = await JSZip.loadAsync(await source(SOURCES.entries))
  const sheet = await JSZip.loadAsync(await zip.file(`dict_revised_${MOE_VERSION}.xlsx`).async('nodebuffer'))
  const entries = chineseEntries(
    sheetRows(await sheet.file('xl/worksheets/sheet1.xml').async('string'), (await sheet.file('xl/sharedStrings.xml')?.async('string')) ?? '')
  )
  const terms = documentText(await (await JSZip.loadAsync(await source(SOURCES.terms))).file('content.xml').async('string'))
  if (!terms.includes('或轉為簡化字') || !terms.endsWith('之疑慮。')) throw new Error("the Ministry's usage terms were not read whole")

  const pictureZip = await JSZip.loadAsync(await source(SOURCES.pictures))
  const files = new Map(Object.values(pictureZip.files).map((f) => [f.name.split('/').pop(), f]))
  const wanted = pictureNames(entries)
  const missing = wanted.filter((name) => !files.has(name))
  const pictures = []
  for (const name of wanted) if (files.has(name)) pictures.push([name, `image/${name.split('.').pop()}`, await files.get(name).async('nodebuffer')])

  const name = `moe-revised-${MOE_VERSION}`
  const license = `${MOE_CREDIT}\n\n${terms}\n\n頁頁（Pagewell）只轉換檔案格式，條目內容沒有任何修改。\nPagewell changed the file format only. The entries are unmodified.\nCC BY-ND 3.0 TW: https://creativecommons.org/licenses/by-nd/3.0/tw/\n`
  const db = join(OUT, `${name}.db`)
  rmSync(db, { force: true })
  writeChinese(db, entries, { id: 'zh', version: MOE_VERSION, credit: MOE_CREDIT, site: MOE_SITE, licenseName: 'CC BY-ND 3.0 TW', license }, pictures)
  writeFileSync(join(OUT, `${name}-LICENSE.txt`), license)
  const packed = pack('zh', name, MOE_VERSION, db)
  rmSync(db)
  console.log(`Chinese: ${entries.length} readings of ${new Set(entries.map((e) => e.title)).size} headwords, ${pictures.length} pictures (no file for ${missing.join(', ') || 'none'})`)
  return packed
}

async function english() {
  const rows = [...csvRows(text(await source(SOURCES.ecdict)))]
  const data = englishEntries(rows)
  const name = `ecdict-${ECDICT_VERSION}`
  const license = [
    `ECDICT, ${ECDICT_SITE} (commit ${ECDICT_COMMIT})`,
    tidy(text(await source(SOURCES.ecdictLicense))),
    'Pagewell keeps the words with a place in a frequency list and the single words with an English definition, tidies the phonetics, and finds inflected forms through ECDICT’s own exchange column.',
    'Many of the English definitions come from WordNet:',
    tidy(text(await source(SOURCES.wordnetLicense)))
  ].join('\n\n')
  const db = join(OUT, `${name}.db`)
  rmSync(db, { force: true })
  writeEnglish(db, data, { id: 'en', version: ECDICT_VERSION, credit: 'ECDICT', site: ECDICT_SITE, licenseName: 'MIT', license: `${license}\n` })
  writeFileSync(join(OUT, `${name}-LICENSE.txt`), `${license}\n`)
  const packed = pack('en', name, ECDICT_VERSION, db)
  rmSync(db)
  const silent = data.words.filter((w) => !w.phonetic).length
  console.log(`English: ${data.words.length} of ${rows.length} words, ${data.forms.length} inflected forms, ${silent} without a phonetic`)
  return packed
}

/** As Windows and GitHub count them, and the app. */
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

function readme([zh, en]) {
  const table = (headings) =>
    [
      `| ${headings.join(' | ')} |`,
      '| --- | --- | --- | --- |',
      ...[zh, en].map((f) => `| \`${f.file}\` | ${mb(f.packedBytes)} (${f.packedBytes}) | ${mb(f.bytes)} | \`${f.sha256}\` |`)
    ].join('\n')
  return `# 頁頁的字典 · Dictionaries for Pagewell

頁頁第一次查字詞時，會詢問你是否從這裡下載字典。你不需要自己下載這些檔案。

Pagewell offers to download these the first time you look a word up. You don't need to download them yourself.

## 檔案

${table(['檔案', '下載大小（位元組）', '占用空間', 'SHA-256'])}

**國語：教育部《重編國語辭典修訂本》**

- ${MOE_CREDIT}
- 授權：創用 CC 姓名標示－禁止改作 3.0 臺灣。教育部的使用說明全文在 \`${zh.file.replace('.db.br', '-LICENSE.txt')}\`，也收在字典檔裡。
- 條目內容沒有任何修改，只把教育部發佈的試算表轉成 SQLite 檔。
- 來源：${SOURCES.entries[0]}
- 字圖：${SOURCES.pictures[0]}

**英漢：ECDICT**

- 來源：${ECDICT_SITE}，版本 ${ECDICT_COMMIT.slice(0, 7)}（${ECDICT_VERSION}）
- 授權：MIT。部分英文釋義來自 WordNet。兩者的授權全文在 \`${en.file.replace('.db.br', '-LICENSE.txt')}\`。
- 收錄有詞頻排名的單字，以及有英文釋義的單字，並整理了音標。

## Files

${table(['File', 'Download (bytes)', 'On disk', 'SHA-256'])}

**Chinese: Revised Mandarin Chinese Dictionary, Ministry of Education, R.O.C. (Taiwan)**

- Credit, in the Ministry's words: ${MOE_CREDIT}
- Licence: CC BY-ND 3.0 TW. The Ministry's usage terms are in \`${zh.file.replace('.db.br', '-LICENSE.txt')}\` in full, and in the dictionary file itself.
- The entries are unmodified: the Ministry's spreadsheet is only converted to an SQLite file.
- Source: ${SOURCES.entries[0]}
- Pictures of characters: ${SOURCES.pictures[0]}

**English with Chinese glosses: ECDICT**

- Source: ${ECDICT_SITE}, commit ${ECDICT_COMMIT.slice(0, 7)} (${ECDICT_VERSION})
- Licence: MIT. Some of the English definitions come from WordNet. Both licences are in \`${en.file.replace('.db.br', '-LICENSE.txt')}\`.
- It has the words with a place in a frequency list and the words with an English definition, with tidied phonetics.

---

每個檔案都是以 Brotli 壓縮的 SQLite 資料庫，由 [scripts/build-dictionaries.mjs](https://github.com/ryandev0505/pagewell/blob/main/scripts/build-dictionaries.mjs) 產生。

Each file is an SQLite database packed with Brotli, built by [scripts/build-dictionaries.mjs](https://github.com/ryandev0505/pagewell/blob/main/scripts/build-dictionaries.mjs) with Node.js ${process.versions.node} (SQLite ${process.versions.sqlite}, Brotli ${process.versions.brotli}).
`
}

// (from nothing: no file of an earlier edition is left there to be uploaded with these)
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
const files = [await chinese(), await english()]
writeFileSync(MANIFEST, `${JSON.stringify(files, null, 2)}\n`)
writeFileSync(join(OUT, 'README.md'), readme(files))
for (const f of files) console.log(`${f.file}  ${f.packedBytes} B packed, ${f.bytes} B on disk, SHA-256 ${f.sha256}`)
console.log(`In ${OUT}: ${statSync(join(OUT, 'README.md')).size} B of README.md`)
