// What scripts/build-dictionaries.mjs makes the downloadable dictionaries of: reading the
// Ministry of Education's spreadsheet and ECDICT's CSV, and writing the two SQLite files that
// src/main/dictionary-lookup.ts reads. The tests build small dictionaries with the same code.
import { DatabaseSync } from 'node:sqlite'

/** The layout of the files. src/main/dictionary-lookup.ts reads this one only. */
export const SCHEMA = 1

// ---------------------------------------------------------------- the Ministry's spreadsheet

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/** Text out of XML, with a spreadsheet's own escapes (_x000D_, a carriage return) undone. */
function plain(xml) {
  return xml
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name) => {
      if (name[0] !== '#') return ENTITIES[name] ?? whole
      return String.fromCodePoint(/^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1)))
    })
    .replace(/_x([0-9A-F]{4})_/g, (_whole, hex) => String.fromCharCode(parseInt(hex, 16)))
}

/** The text of each <t> in a piece of a spreadsheet, but for the reading set over it (<rPh>). */
const textOf = (xml) => [...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?: [^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => plain(m[1])).join('')

/** A spreadsheet's rows, each an object of its cells by the headings of the first row. */
export function sheetRows(sheetXml, sharedStringsXml = '') {
  // (an XML parser reads a line's end as \n alone, however the file ends its lines)
  sheetXml = sheetXml.replace(/\r\n?/g, '\n')
  sharedStringsXml = sharedStringsXml.replace(/\r\n?/g, '\n')
  const shared = [...sharedStringsXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]))
  const rows = []
  let headings = null
  for (const [, row] of sheetXml.matchAll(/<row(?: [^>]*)?>([\s\S]*?)<\/row>/g)) {
    const cells = {}
    for (const [, attributes, body = ''] of row.matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const column = /\br="([A-Z]+)/.exec(attributes)[1]
      const value = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1]
      const text = /\bt="s"/.test(attributes) && value !== undefined ? shared[Number(value)] : /<is>/.test(body) ? textOf(body) : plain(value ?? '')
      cells[column] = text
    }
    if (!headings) headings = cells
    else rows.push(Object.fromEntries(Object.entries(headings).map(([column, name]) => [name, cells[column] ?? ''])))
  }
  return rows
}

/** The columns of the Ministry's spreadsheet, and what the app calls them. */
const COLUMNS = {
  字詞名: 'title',
  字詞號: 'id',
  多音排序: 'reading',
  部首字: 'radical',
  總筆畫數: 'strokes',
  注音一式: 'bopomofo',
  漢語拼音: 'pinyin',
  變體注音: 'otherBopomofo',
  變體漢語拼音: 'otherPinyin',
  相似詞: 'similar',
  相反詞: 'opposite',
  釋義: 'text'
}
const OTHER_KIND = '變體類型'

/** The Ministry's rows as the app keeps them: nothing of an entry's text is changed. */
export function chineseEntries(rows) {
  const kindColumn = Object.keys(rows[0] ?? {}).find((name) => name.startsWith(OTHER_KIND))
  for (const name of [...Object.keys(COLUMNS), kindColumn]) {
    if (!name || !(name in (rows[0] ?? {}))) throw new Error(`the Ministry's spreadsheet has no column ${name ?? OTHER_KIND}`)
  }
  return rows.map((row) => {
    const entry = Object.fromEntries(Object.entries(COLUMNS).map(([from, to]) => [to, row[from].replace(/\r\n?/g, '\n').trim()]))
    return { ...entry, otherKind: row[kindColumn].trim(), reading: Number(entry.reading) || 0, strokes: Number(entry.strokes) || 0 }
  })
}

/** A character the Ministry draws as a picture, as it stands in an entry: &f2d9e_.gif; */
export const PICTURE = /&([^;&\s]+\.(?:gif|png));/g

/** The names of the pictures entries stand in for characters. */
export function pictureNames(entries) {
  const names = new Set()
  for (const entry of entries) {
    for (const value of Object.values(entry)) {
      if (typeof value === 'string') for (const m of value.matchAll(PICTURE)) names.add(m[1])
    }
  }
  return [...names].sort()
}

/** The Ministry's usage terms, out of the content.xml of its .odt, a paragraph to a line. */
export function documentText(contentXml) {
  return plain(
    contentXml
      .replace(/<text:s(?: [^>]*)?\/>/g, ' ')
      .replace(/<\/text:(?:p|h)>/g, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
}

// ------------------------------------------------------------------------------------ ECDICT

/** The rows of a CSV file with a heading line (quoted fields may hold commas and line ends). */
export function* csvRows(text) {
  let headings = null
  let row = []
  let field = ''
  let quoted = false
  const finish = () => {
    row.push(field)
    field = ''
    const done = row
    row = []
    if (headings) return Object.fromEntries(headings.map((name, i) => [name, done[i] ?? '']))
    headings = done
    return null
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      const end = text.indexOf('"', i)
      field += text.slice(i, end)
      i = end
      if (text[i + 1] === '"') field += text[++i]
      else quoted = false
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n') {
      const done = finish()
      if (done) yield done
    } else if (c !== '\r') field += c
  }
  if (field || row.length) {
    const done = finish()
    if (done) yield done
  }
}

/**
 * ECDICT's phonetics in the letters of the IPA. They come from several lists, each typed its
 * own way: ә (a Cyrillic letter), ' and : for the marks, ^ for ɡ, \: for ɜː, a comma or a full
 * stop for the second stress. One that still holds anything else is left out.
 */
export function phonetic(raw) {
  const old = /[әє^\\]/.test(raw) || raw.startsWith('.')
  let s = raw.split(/;\s*\(\?@\)/)[0].replace(/^[[/\s]+|[\]/\s]+$/g, '')
  if (old) s = s.replace(/әj(?![iueaʌɔɒæ])/g, 'əu').replace(/\.(?=\S)/g, 'ˌ')
  s = s
    .replace(/\\+:/g, 'ɜː')
    .replace(/ә/g, 'ə')
    .replace(/[єε]/g, 'ɛ')
    .replace(/['ˊ]/g, 'ˈ')
    .replace(/:/g, 'ː')
    .replace(/[\^g]/g, 'ɡ')
    .replace(/,(?=\S)/g, 'ˌ')
    .replace(/;\s*/g, ', ')
    .trim()
  return /^[a-zɑæɒɔəɚɛɜɝɡɪʊʌʃʒθðŋɵːˈˌ()., -]+$/.test(s) ? s : ''
}

const SINGLE_WORD = /^[A-Za-z][A-Za-z'-]*$/
/** The forms ECDICT's exchange column names: past, past participle, -ing, third person, plural, -er, -est. */
const FORM_KINDS = 'pdi3srt'
const FORM_OF = /^(-s form|-ing form|plural) of ([A-Za-z][A-Za-z'-]*)(?=\\|$)/

/** A gloss or a definition a line; one that ECDICT wraps goes on after spaces. */
const lines = (text) =>
  text
    .replace(/(?:\\r|\\n|\n)+ {2,}/g, ' ')
    .split(/\\r|\\n|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')

/**
 * The part of ECDICT worth having beside a book: every word with a place in a frequency list,
 * and every single word with an English definition; and which words each inflected form is of.
 * A form that is in no list and leads to its word (countenances) needs no entry of its own.
 * (ECDICT's own list of forms, lemma.en.txt, is for research and education only: not used.)
 */
export function englishEntries(rows) {
  const ranked = (row) => Number(row.bnc) > 0 || Number(row.frq) > 0
  const all = rows.filter((row) => row.translation.trim() && SINGLE_WORD.test(row.word))
  const kept = all.filter((row) => ranked(row) || row.definition.trim())
  const keptWords = new Set(kept.map((row) => row.word.toLowerCase()))
  const forms = new Map()
  const add = (form, base, kinds) => {
    if (form === base || !keptWords.has(base)) return
    const bases = forms.get(form) ?? new Map()
    bases.set(base, new Set([...(bases.get(base) ?? []), ...kinds]))
    forms.set(form, bases)
  }
  for (const row of all) {
    const word = row.word.toLowerCase()
    const exchange = Object.fromEntries(
      row.exchange
        .split('/')
        .filter((part) => part.includes(':'))
        .map((part) => [part.slice(0, part.indexOf(':')), part.slice(part.indexOf(':') + 1).trim().toLowerCase()])
    )
    for (const kind of FORM_KINDS) if (exchange[kind]) add(exchange[kind], word, [kind])
    // and the other way round: what the word itself is a form of
    if (exchange[0]) add(word, exchange[0], [...(exchange[1] ?? '')].filter((kind) => FORM_KINDS.includes(kind)))
    // or so its definition begins ("-s form" may be a plural or a third person: it doesn't say)
    const [, ending, base] = FORM_OF.exec(row.definition.trim()) ?? []
    if (base) add(word, base.toLowerCase(), { '-ing form': ['i'], plural: ['s'] }[ending] ?? [])
  }
  const words = kept
    .filter((row) => ranked(row) || !forms.has(row.word.toLowerCase()))
    .map((row) => ({
      word: row.word,
      phonetic: phonetic(row.phonetic),
      translation: lines(row.translation),
      definition: lines(row.definition),
      ranked: ranked(row) ? 1 : 0
    }))
  // (a form leads only to words that are still there)
  const there = new Set(words.map((entry) => entry.word.toLowerCase()))
  const order = (kinds) => [...FORM_KINDS].filter((kind) => kinds.has(kind)).join('')
  return {
    words,
    forms: [...forms].flatMap(([form, bases]) => [...bases].filter(([base]) => there.has(base)).map(([base, kinds]) => ({ form, base, kinds: order(kinds) })))
  }
}

// --------------------------------------------------------------------------------- the files

/** By code point, so that the same data gives the same file on any PC. */
const byCode = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

function write(path, meta, tables) {
  const db = new DatabaseSync(path)
  try {
    db.exec('pragma page_size = 4096; pragma journal_mode = off; pragma synchronous = off; begin')
    db.exec('create table meta (key text primary key, value text not null) without rowid')
    tables.unshift({
      into: 'insert into meta values (?, ?)',
      rows: Object.entries({ schema: String(SCHEMA), ...meta }).sort((a, b) => byCode(a[0], b[0]))
    })
    for (const { create, into, rows } of tables) {
      if (create) db.exec(create)
      const insert = db.prepare(into)
      for (const row of rows) insert.run(...row)
    }
    db.exec('commit; vacuum')
  } finally {
    db.close()
  }
}

/** The Chinese dictionary. `pictures`: [name, type, bytes] of the characters drawn as pictures. */
export function writeChinese(path, entries, meta, pictures = []) {
  const keys = ['title', 'reading', 'id', 'radical', 'strokes', 'bopomofo', 'pinyin', 'otherKind', 'otherBopomofo', 'otherPinyin', 'text', 'similar', 'opposite']
  const sorted = [...entries].sort((a, b) => byCode(a.title, b.title) || a.reading - b.reading || byCode(a.id, b.id))
  write(path, meta, [
    {
      create: `create table entry (title text, reading int, id text, radical text, strokes int, bopomofo text, pinyin text,
        otherKind text, otherBopomofo text, otherPinyin text, text text, similar text, opposite text,
        primary key (title, reading, id)) without rowid`,
      into: `insert into entry values (${keys.map(() => '?').join(', ')})`,
      rows: sorted.map((entry) => keys.map((key) => entry[key] ?? (key === 'reading' || key === 'strokes' ? 0 : '')))
    },
    {
      create: 'create table picture (name text primary key, type text, data blob) without rowid',
      into: 'insert into picture values (?, ?, ?)',
      rows: [...pictures].sort((a, b) => byCode(a[0], b[0]))
    }
  ])
}

/** The English dictionary. */
export function writeEnglish(path, { words, forms }, meta) {
  write(path, meta, [
    {
      create: 'create table word (word text collate nocase primary key, phonetic text, translation text, definition text, ranked int) without rowid',
      into: 'insert into word values (?, ?, ?, ?, ?)',
      rows: [...words]
        .sort((a, b) => byCode(a.word.toLowerCase(), b.word.toLowerCase()) || byCode(a.word, b.word))
        .map((entry) => [entry.word, entry.phonetic, entry.translation, entry.definition, entry.ranked])
    },
    {
      create: 'create table form (form text, base text, kinds text, primary key (form, base)) without rowid',
      into: 'insert into form values (?, ?, ?)',
      rows: [...forms].sort((a, b) => byCode(a.form, b.form) || byCode(a.base, b.base)).map((f) => [f.form, f.base, f.kinds])
    }
  ])
}
