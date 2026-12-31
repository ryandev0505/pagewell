// Reads the dictionaries scripts/build-dictionaries.mjs builds (SQLite, through Node's own
// node:sqlite, so no native module). A lookup takes well under a millisecond, and the file is
// read as needed: an open dictionary costs next to no memory.
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import type { ChineseEntry, DictionaryCredit, DictionaryId, EnglishEntry, LookupResult } from '../shared/dictionary'

/** The layout this code reads: SCHEMA in scripts/dictionary-data.mjs. */
const SCHEMA = '1'

/** The longest headword looked for in a phrase that has no entry. */
const LONGEST = 12
const NOT_HAN = /[^\p{Script=Han}]+/u
const PICTURE = /&([^;&\s]+\.(?:gif|png));/g
/** All an entry says of a character that is another way to write one: 「缽」的異體字。 */
const VARIANT_OF = /^「([^」]+)」的異體字。$/

interface ChineseRow {
  title: string
  radical: string
  strokes: number
  bopomofo: string
  pinyin: string
  otherKind: string
  otherBopomofo: string
  otherPinyin: string
  text: string
  similar: string
  opposite: string
}

type Found = Omit<Extract<LookupResult, { kind: 'found' }>, 'kind' | 'credit' | 'word' | 'others'>

/** A file that opens, but isn't a dictionary of ours: another database, or an empty file. */
class NotADictionary extends Error {}

/** SQLite's error codes: no such table or column, a damaged file, a file that is no database. */
const SQLITE_ERROR = 1
const SQLITE_CORRUPT = 11
const SQLITE_NOTADB = 26

/** SQLite's code for an error of its own (the low byte; the others are its detail). */
function sqliteCode(err: unknown): number | undefined {
  const code = (err as { errcode?: unknown } | null)?.errcode
  return typeof code === 'number' ? code & 0xff : undefined
}

/** Whether an error means that a dictionary's file is of no use, and is to be had again. */
export function isDamaged(err: unknown): boolean {
  const code = sqliteCode(err)
  return err instanceof NotADictionary || code === SQLITE_CORRUPT || code === SQLITE_NOTADB
}

abstract class Dictionary {
  private readonly meta: StatementSync
  readonly credit: DictionaryCredit

  constructor(
    protected readonly db: DatabaseSync,
    id: DictionaryId
  ) {
    this.meta = db.prepare('select value from meta where key = ?')
    if (this.about('schema') !== SCHEMA || this.about('id') !== id) throw new NotADictionary(`not the dictionary ${id}`)
    this.credit = { text: this.about('credit'), site: this.about('site') }
  }

  private about(key: string): string {
    return String((this.meta.get(key) as { value?: unknown } | undefined)?.value ?? '')
  }

  /** The licence that goes with the dictionary, in full. */
  license(): string {
    return this.about('license')
  }

  close(): void {
    this.db.close()
  }

  protected abstract has(word: string): boolean
  protected abstract find(word: string): Found | null
  /** What in a phrase has an entry of its own. */
  protected abstract pieces(phrase: string): string[]

  lookUp(words: string[]): LookupResult {
    const { credit } = this
    for (const word of words) {
      const found = this.find(word)
      if (found) return { kind: 'found', word, ...found, others: words.filter((w) => w !== word && this.has(w)), credit }
    }
    const pieces = words.map((word) => this.pieces(word)).find((list) => list.length) ?? []
    return { kind: 'none', pieces, credit }
  }
}

class ChineseDictionary extends Dictionary {
  private readonly rows = this.db.prepare('select * from entry where title = ? order by reading, id')
  private readonly one = this.db.prepare('select 1 from entry where title = ? limit 1')
  private readonly picture = this.db.prepare('select type, data from picture where name = ?')

  protected has(word: string): boolean {
    return !!this.one.get(word)
  }

  private entry(title: string): ChineseEntry | null {
    const rows = this.rows.all(title) as unknown as ChineseRow[]
    if (!rows.length) return null
    return {
      title,
      radical: rows[0].radical,
      strokes: rows[0].strokes,
      readings: rows.map((r) => ({
        bopomofo: r.bopomofo,
        pinyin: r.pinyin,
        ...(r.otherBopomofo || r.otherPinyin ? { other: { kind: r.otherKind, bopomofo: r.otherBopomofo, pinyin: r.otherPinyin } } : {}),
        text: r.text,
        similar: r.similar,
        opposite: r.opposite
      }))
    }
  }

  protected find(word: string): Found | null {
    const entry = this.entry(word)
    if (!entry) return null
    const chinese = [entry]
    // a character that is only another way to write one brings that one's entry with it
    const real = entry.readings.map((r) => VARIANT_OF.exec(r.text)?.[1])
    if (real.every(Boolean)) {
      for (const title of new Set(real)) {
        const other = title !== word && this.entry(title!)
        if (other) chinese.push(other)
      }
    }
    const pictures: Record<string, string> = {}
    for (const m of JSON.stringify(chinese).matchAll(PICTURE)) {
      const row = this.picture.get(m[1]) as { type: string; data: Uint8Array } | undefined
      if (row) pictures[m[1]] = `data:${row.type};base64,${Buffer.from(row.data).toString('base64')}`
    }
    return { chinese, ...(Object.keys(pictures).length ? { pictures } : {}) }
  }

  /**
   * The longest headwords from the phrase's start on (不亦說乎: 不亦, 說, 乎), then the single
   * characters of those that have more than one (不, 亦).
   */
  protected pieces(phrase: string): string[] {
    const words: string[] = []
    for (const run of phrase.split(NOT_HAN)) {
      const chars = [...run]
      for (let i = 0; i < chars.length; ) {
        let n = Math.min(LONGEST, chars.length - i)
        while (n > 1 && !this.has(chars.slice(i, i + n).join(''))) n--
        words.push(chars.slice(i, i + n).join(''))
        i += n
      }
    }
    const single = words.flatMap((word) => ([...word].length > 1 ? [...word] : []))
    return [...new Set([...words, ...single])].filter((word) => word !== phrase && this.has(word))
  }
}

class EnglishDictionary extends Dictionary {
  private readonly row = this.db.prepare('select * from word where word = ?')
  private readonly bases = this.db.prepare('select base, kinds from form where form = ? order by base')

  protected has(word: string): boolean {
    return !!this.row.get(word) || !!this.bases.get(word.toLowerCase())
  }

  private entry(word: string): (EnglishEntry & { ranked: number }) | null {
    return (this.row.get(word) as unknown as (EnglishEntry & { ranked: number }) | undefined) ?? null
  }

  /**
   * The word's own entry, then those of the words it is a form of: "saw" is a tool as well as
   * the past of see. A form with no entry of its own (countenances) leads straight to its word.
   */
  protected find(word: string): Found | null {
    const entries: EnglishEntry[] = []
    const add = (entry: ReturnType<EnglishDictionary['entry']>, formOf?: EnglishEntry['formOf']): void => {
      if (entry) entries.push({ word: entry.word, phonetic: entry.phonetic, translation: entry.translation, definition: entry.definition, ...(formOf ? { formOf } : {}) })
    }
    add(this.entry(word))
    for (const { base, kinds } of this.bases.all(word.toLowerCase()) as { base: string; kinds: string }[]) add(this.entry(base), { form: word, kinds })
    return entries.length ? { english: entries } : null
  }

  protected pieces(phrase: string): string[] {
    // (a word of two that has no entry has those of its halves: good, and humoured)
    const words = phrase
      .split(/[^\p{L}'’-]+/u)
      .filter(Boolean)
      .flatMap((word) => (word.includes('-') && !this.has(word) ? word.split('-').filter(Boolean) : word))
    return words.length < 2 ? [] : [...new Set(words)].filter((word) => this.has(word))
  }
}

/** Opens a dictionary's file. Throws when it isn't one (isDamaged). */
export function openDictionary(path: string, id: DictionaryId): Dictionary {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    return id === 'zh' ? new ChineseDictionary(db, id) : new EnglishDictionary(db, id)
  } catch (err) {
    db.close() // (an open file can't be removed)
    throw sqliteCode(err) === SQLITE_ERROR ? new NotADictionary(String(err)) : err
  }
}

export type { Dictionary }
