/**
 * What a selection asks of the dictionaries: whether it can be looked up, in which one, and in
 * what words. Nothing here goes online; the main process reads the dictionaries on this PC.
 */
import type { ChineseScript } from '@shared/language'
import { type DictionaryId, offersDictionary } from '@shared/dictionary'
import type { Language } from '@shared/types'
import type { Convert } from './chinese'
import { hyphenationLanguage } from './engine/hyphenation'

/** A word or a phrase is looked up, not a sentence. */
export const MOST_HAN = 12
export const MOST_WORDS = 4

const HAN = /\p{Script=Han}/u
const KANA_OR_HANGUL = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const WORD = /[\p{Script=Latin}\p{M}]+(?:['’-][\p{Script=Latin}\p{M}]+)*/gu
/** The languages of books whose Han characters are not Chinese words. */
const NOT_CHINESE = new Set(['ja', 'jpn', 'ko', 'kor'])
/** Books in these have English words in them as English; a French book's "pain" isn't one. */
const WITH_ENGLISH = new Set(['', 'en', 'zh', 'zho', 'chi', 'cmn', 'yue', 'lzh', ...NOT_CHINESE])

/**
 * The dictionary a selection can be looked up in: a few Chinese characters, or a few English
 * words, in a book whose language they can be of. Null for anything else, and where the
 * interface doesn't offer the dictionary.
 */
export function dictionaryFor(text: string, bookLanguage: string | undefined, interfaceLanguage: Language): DictionaryId | null {
  const id = dictionaryOf(text, bookLanguage)
  return id && offersDictionary(id, interfaceLanguage) ? id : null
}

function dictionaryOf(text: string, bookLanguage: string | undefined): DictionaryId | null {
  const language = hyphenationLanguage(bookLanguage)
  if (HAN.test(text)) {
    const han = [...text].filter((c) => HAN.test(c)).length
    return han <= MOST_HAN && !KANA_OR_HANGUL.test(text) && !NOT_CHINESE.has(language) ? 'zh' : null
  }
  const words = text.match(WORD)?.length ?? 0
  return words > 0 && words <= MOST_WORDS && WITH_ENGLISH.has(language) ? 'en' : null
}

/**
 * Characters older printings have, and the ones the dictionary has them under, where OpenCC
 * (which the app turns Simplified characters into Traditional ones with) has none.
 */
const VARIANTS = new Map(
  '顔顏 鬬鬥 産產 麫麵 戯戲 彝彞 勖勗 説說 鋭銳 閲閱 絶絕 録錄 歴歷 巻卷 拕拖 晩晚 毎每 戸戶 淸清 嫰嫩 嬾懶'
    .split(' ')
    .map((pair) => [...pair] as [string, string])
)
const withVariants = (text: string): string => [...text].map((c) => VARIANTS.get(c) ?? c).join('')

const bare = (text: string): string => text.replace(/^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu, '').replace(/\s+/g, '')

/** What to ask the dictionary for, the likeliest first. */
export interface LookupWords {
  words: string[]
  /** the first of them is one reading of the characters on the page: the others found are offered too */
  ambiguous: boolean
}

/**
 * A Chinese selection as the dictionary may have it. Characters shown in Simplified are turned
 * into Traditional ones with their line, so that one that stands for two (云: 雲, or 云 "said")
 * becomes the one the line means; then by themselves, and as they are, for when the line
 * misleads. Characters shown in Traditional are taken as they are, and only then for variants
 * (衆) or for Simplified ones that slipped in.
 */
export function chineseWords(text: string, before: string, after: string, script: ChineseScript, toTraditional: Convert): LookupWords {
  const word = bare(text)
  const alone = withVariants(toTraditional(word))
  if (script !== 'hans') return { words: [...new Set([word, withVariants(word), alone])], ambiguous: false }
  const line = toTraditional(before + text + after)
  const inLine = bare(line.slice(before.length, before.length + text.length))
  return { words: [...new Set([withVariants(inLine), alone, word])], ambiguous: true }
}

/** An English selection as the dictionary may have it: "The countenance’s," is countenance. */
export function englishWords(text: string): LookupWords {
  const word = (text.match(WORD) ?? []).join(' ').replace(/’/g, "'")
  const plain = word.normalize('NFD').replace(/\p{M}/gu, '')
  const owner = plain.replace(/'s$/i, '')
  // (to-day, for an age that wrote it so)
  return { words: [...new Set([word, plain, owner, owner.replace(/-/g, '')])], ambiguous: false }
}
