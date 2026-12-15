import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error a script of plain JavaScript
import { chineseEntries, csvRows, documentText, englishEntries, phonetic, pictureNames, sheetRows } from '../scripts/dictionary-data.mjs'
import { DICTIONARY_FILES, DICTIONARY_HOSTS, DICTIONARY_RELEASE } from '../src/shared/dictionary'

// the headings of the Ministry's own file
const HEADINGS = [
  '字詞名', '辭條別名', '字數', '字詞號', '部首字', '總筆畫數', '部首外筆畫數', '多音排序', '注音一式',
  '變體類型 1:變 2:又音 3:語音 4:讀音 5:或讀', '變體注音', '漢語拼音', '變體漢語拼音', '相似詞', '相反詞', '釋義', '多音參見訊息', '異體字'
]
const letter = (column: number): string => String.fromCharCode(65 + column)
const cell = (column: number, row: number, text: string): string =>
  text ? `<c r="${letter(column)}${row}" t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>` : `<c r="${letter(column)}${row}" s="1"/>`
const sheet = (headings: string[], ...rows: string[][]): string =>
  `<worksheet><sheetData>${[headings, ...rows]
    .map((texts, i) => `<row r="${i + 1}">${texts.map((text, column) => cell(column, i + 1, text)).join('')}</row>`)
    .join('')}</sheetData></worksheet>`

describe("the Ministry's spreadsheet", () => {
  it('is read to the letter: escapes undone, one line end to a line, empty cells empty', () => {
    const text = '[動]_x000D_\r\n喜悅。通「悅」。A &amp; B &#x8AAA;_x000D_\r\n2.高興。'
    const row = ['說', '', '1', '11740', '言 ', '14', '7', '3', 'ㄩㄝˋ', '  ', '', 'yuè', '', '', '', text, '', '']
    const [entry] = chineseEntries(sheetRows(sheet(HEADINGS, row)))
    expect(entry).toMatchObject({ title: '說', reading: 3, id: '11740', radical: '言', strokes: 14, bopomofo: 'ㄩㄝˋ', pinyin: 'yuè', otherKind: '', similar: '' })
    expect(entry.text).toBe('[動]\n喜悅。通「悅」。A & B 說\n2.高興。')
  })

  it('reads shared strings too, without the reading set over them', () => {
    const shared = '<sst><si><t>字詞名</t></si><si><r><t>說</t></r><r><t>乎</t></r><rPh sb="0" eb="1"><t>x</t></rPh></si></sst>'
    const rows = sheetRows('<row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c></row>', shared)
    expect(rows).toEqual([{ 字詞名: '說乎' }])
  })

  it('stops when a column it needs is gone', () => {
    const renamed = HEADINGS.map((h) => (h === '釋義' ? '說明' : h))
    expect(() => chineseEntries(sheetRows(sheet(renamed, ['說'])))).toThrow(/釋義/)
  })

  it('names the characters drawn as pictures, in either form', () => {
    expect(pictureNames([{ title: '&8ff0._104_0.gif;', text: '〈&f2d9e_.gif;上〉；x&y;', reading: 0 }])).toEqual(['8ff0._104_0.gif', 'f2d9e_.gif'])
  })

  it('reads the usage terms a paragraph to a line', () => {
    const xml = '<office:text><text:p>一、授權<text:s/>方式</text:p><text:p/><text:h>二、<text:span>事項</text:span></text:h></office:text>'
    expect(documentText(xml)).toBe('一、授權 方式\n二、事項')
  })
})

describe('ECDICT', () => {
  const row = (word: string, more: object = {}): object => ({ word, phonetic: '', definition: '', translation: '译', bnc: '0', frq: '0', exchange: '', ...more })
  const names = (words: { word: string }[]): string[] => words.map((w) => w.word)

  it('reads quoted fields with commas, quotes and line ends', () => {
    expect([...csvRows('word,translation\r\na,"n. 一, ""二""\n三"\nb,\n')]).toEqual([
      { word: 'a', translation: 'n. 一, "二"\n三' },
      { word: 'b', translation: '' }
    ])
  })

  it.each([
    ["'kauntәnәns", 'ˈkauntənəns'],
    ["si'viliti", 'siˈviliti'],
    [".æbә'kɑ:", 'ˌæbəˈkɑː'],
    [",æbә'siskәs", 'ˌæbəˈsiskəs'],
    ["'bi^", 'ˈbiɡ'],
    ["'^lәjb", 'ˈɡləub'],
    ["ә'dʒ\\\\:nәl", 'əˈdʒɜːnəl'],
    ["kɑ:bә'retә(r); (?@) 'kɑ:rbәreitәr", 'kɑːbəˈretə(r)'],
    ["əb'dʒʊə; əb'dʒɔː", 'əbˈdʒʊə, əbˈdʒɔː'],
    ['/fɜːtl/', 'fɜːtl'],
    ['英 [bəˈru:k] 美', ''],
    ['', '']
  ])('writes the phonetic %s as %s', (raw, shown) => {
    expect(phonetic(raw)).toBe(shown)
  })

  it('keeps ranked words and defined single words, and leaves out what has no gloss', () => {
    const { words } = englishEntries([
      row('ranked', { bnc: '5' }),
      row('defined', { definition: 'n. x' }),
      row('neither'),
      row('two words', { bnc: '5' }),
      row('slang', { translation: ' ', definition: 'copied text' })
    ])
    expect(names(words)).toEqual(['ranked', 'defined'])
  })

  it('leads a form to every word it is of, whichever of them names it, and drops its own thin entry', () => {
    const { words, forms } = englishEntries([
      row('leaf', { bnc: '1', exchange: 's:leaves' }),
      row('leave', { bnc: '2', exchange: '3:leaves' }),
      row('leaves', { definition: 'n x', exchange: '0:leave/1:s3' }),
      row('quit', { bnc: '3' }),
      row('quitted', { definition: 'v x', exchange: '0:quit/1:pd' }),
      row('key', { bnc: '4' }),
      row('keying', { definition: '-ing form of key\\nn. x' }),
      row('see', { bnc: '5', exchange: 'p:saw' }),
      row('saw', { bnc: '6', exchange: '0:see/1:p' }),
      row('goes', { definition: 'v x', exchange: '0:go/1:3' })
    ])
    expect(forms).toEqual([
      { form: 'leaves', base: 'leaf', kinds: 's' },
      { form: 'leaves', base: 'leave', kinds: '3s' },
      { form: 'quitted', base: 'quit', kinds: 'pd' },
      { form: 'keying', base: 'key', kinds: 'i' },
      { form: 'saw', base: 'see', kinds: 'p' }
    ])
    // (go is not in this list, so goes keeps its own entry)
    expect(names(words)).toEqual(['leaf', 'leave', 'quit', 'key', 'see', 'saw', 'goes'])
  })

  it('gives a gloss or a definition a line, and joins one the data wraps', () => {
    const { words } = englishEntries([row('x', { bnc: '1', translation: 'n. 一\\r\\nv. 二', definition: 'n. One who\\n   goes on.\\nn. Two' })])
    expect(words[0]).toMatchObject({ translation: 'n. 一\nv. 二', definition: 'n. One who goes on.\nn. Two' })
  })
})

describe('what the app downloads', () => {
  it('is the two files, checked by SHA-256, from a release of their own on GitHub', () => {
    expect(DICTIONARY_FILES.map((f) => f.id)).toEqual(['zh', 'en'])
    for (const f of DICTIONARY_FILES) {
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/)
      expect(f.file).toMatch(/^[\w.-]+\.db\.br$/)
      expect(f.file).toContain(f.version)
      expect(f.bytes).toBeGreaterThan(f.packedBytes)
    }
    expect(DICTIONARY_RELEASE).toMatch(/^https:\/\/github\.com\/ryandev0505\/pagewell\/releases\/download\/dictionaries-\d+\/$/)
    expect(DICTIONARY_HOSTS).toContain(new URL(DICTIONARY_RELEASE).hostname)
  })

  it('is never kept in the repository', () => {
    expect(readFileSync(join(__dirname, '..', '.gitignore'), 'utf8').split(/\r?\n/)).toContain('release')
  })
})
