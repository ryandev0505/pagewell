/**
 * Looking a word up in the book: the dictionaries Pagewell offers to download, and what the
 * main process, which keeps and reads them, tells the pages.
 */
import files from './dictionary-files.json'
import type { Language } from './types'

/** The Chinese dictionary (教育部《重編國語辭典修訂本》) and the English one (ECDICT). */
export type DictionaryId = 'zh' | 'en'

/**
 * Whether the interface in a language offers a dictionary. In this version the Simplified
 * Chinese interface offers the English one; the Chinese one is offered in the Traditional
 * Chinese and English interfaces. One that was downloaded stays on the PC, and is offered
 * again when the language is changed back.
 */
export const offersDictionary = (id: DictionaryId, language: Language): boolean => id === 'en' || language !== 'zh-CN'

/** A dictionary's file, as scripts/build-dictionaries.mjs built it. */
export interface DictionaryFile {
  id: DictionaryId
  version: string
  /** its name in the release: an SQLite file packed with Brotli */
  file: string
  /** of the packed file: one that differs is refused */
  sha256: string
  packedBytes: number
  /** unpacked, on this PC */
  bytes: number
}

export const DICTIONARY_FILES = files as DictionaryFile[]

/** The release of Pagewell's that holds the files (its README.md comes from the same script). */
export const DICTIONARY_RELEASE = 'https://github.com/ryandev0505/pagewell/releases/download/dictionaries-1/'

/** The only hosts a download may reach: GitHub, and where it keeps the files of releases. */
export const DICTIONARY_HOSTS = ['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com']

/**
 * Why a dictionary couldn't be had: no network; GitHub doesn't answer, or something else does;
 * what came isn't the file (or the one on this PC is damaged); or it can't be written.
 */
export type DictionaryError = 'offline' | 'unreachable' | 'damaged' | 'diskFull' | 'noPermission' | 'other'

export interface DictionaryState {
  id: DictionaryId
  packedBytes: number
  bytes: number
  installed: boolean
  /** being downloaded: how much has come, 0 to 1 (1: being checked and unpacked) */
  progress?: number
  /** the last try failed */
  error?: DictionaryError
}

/** One reading of a Chinese headword. The text is the Ministry's own, to the letter. */
export interface ChineseReading {
  bopomofo: string
  pinyin: string
  /** another way the same reading is said (又音, 語音, 讀音, 變) */
  other?: { kind: string; bopomofo: string; pinyin: string }
  text: string
  similar: string
  opposite: string
}

export interface ChineseEntry {
  title: string
  radical: string
  strokes: number
  /** in the dictionary's order */
  readings: ChineseReading[]
}

export interface EnglishEntry {
  word: string
  phonetic: string
  /** glosses in Simplified Chinese, a line each */
  translation: string
  /** definitions in English, a line each */
  definition: string
  /**
   * the word looked up is a form of this one: p past, d past participle, i -ing, 3 third
   * person, s plural, r -er, t -est (none: a form of some other kind)
   */
  formOf?: { form: string; kinds: string }
}

export interface LookupRequest {
  dictionary: DictionaryId
  /** what to look up: the word, then other ways to write it, the likeliest first */
  words: string[]
}

/** Where the dictionary comes from, in the words its licence asks for. */
export interface DictionaryCredit {
  text: string
  site: string
}

export type LookupResult =
  /** the dictionary isn't on this PC (or its file turned out damaged) */
  | { kind: 'missing' }
  | {
      kind: 'found'
      /** the one of the words asked for that was found */
      word: string
      chinese?: ChineseEntry[]
      english?: EnglishEntry[]
      /** others of the words asked for that have an entry too */
      others: string[]
      /** characters the dictionary draws as pictures, by name, as data: URLs */
      pictures?: Record<string, string>
      credit: DictionaryCredit
    }
  /** no entry; the words in it that have one */
  | { kind: 'none'; pieces: string[]; credit: DictionaryCredit }
