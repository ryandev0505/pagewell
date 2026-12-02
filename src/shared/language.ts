import type { Language } from './types'

/** The interface languages, in the order Settings lists them. */
export const LANGUAGES: Language[] = ['zh-TW', 'zh-CN', 'en']

/** Each language by its own name, for the language menu. */
export const LANGUAGE_NAMES: Record<Language, string> = { 'zh-TW': '繁體中文', 'zh-CN': '简体中文', en: 'English' }

/** The characters Chinese text is set in: Simplified (hans) or Traditional (hant). */
export type ChineseScript = 'hans' | 'hant'

export function isLanguage(value: unknown): value is Language {
  return LANGUAGES.includes(value as Language)
}

/** Whether the interface is in Chinese, Traditional or Simplified. */
export function isChinese(language: Language): boolean {
  return language !== 'en'
}

/** The script of the interface's own Chinese: Simplified for 简体中文, otherwise Traditional. */
export function languageScript(language: Language): ChineseScript {
  return language === 'zh-CN' ? 'hans' : 'hant'
}

/** The BCP 47 tag for dates and sorting in a language. */
export function languageLocale(language: Language): string {
  return language === 'en' ? 'en-US' : language
}

/** The value for a lang attribute on Chinese text in a script. */
export function scriptLang(script: ChineseScript): string {
  return script === 'hans' ? 'zh-Hans' : 'zh-Hant'
}

/**
 * The interface language for a first start, from the system's preferred languages
 * (most preferred first): Chinese in Simplified (zh-CN, zh-SG, zh-Hans) or Traditional
 * (zh-TW, zh-HK, zh-MO, zh-Hant), or English. Other languages are skipped, so a Japanese
 * system that lists English second gets English; with neither, English.
 */
export function languageFromLocales(locales: readonly string[]): Language {
  for (const raw of locales) {
    const tag = raw.toLowerCase().replace(/_/g, '-')
    if (tag === 'zh' || tag.startsWith('zh-')) {
      // the script subtag decides (zh-Hans-HK is Simplified), then the region
      if (/-hans\b/.test(tag)) return 'zh-CN'
      if (/-(hant|tw|hk|mo)\b/.test(tag)) return 'zh-TW'
      return 'zh-CN'
    }
    if (tag === 'en' || tag.startsWith('en-')) return 'en'
  }
  return 'en'
}

/** The text for a language, from one entry per language. */
export function inLanguage<T>(language: Language, text: Record<Language, T>): T {
  return text[language] ?? text['zh-TW']
}

/** The locale books are sorted in: by stroke count in Traditional, by pinyin in Simplified. */
export function sortLocale(language: Language): string {
  return language === 'en' ? 'en' : scriptLang(languageScript(language))
}

/** A book's language, named in the interface's language ('zh' → 中文 / Chinese); the code itself if unknown. */
export function bookLanguageName(code: string | undefined, language: Language): string {
  if (!code) return ''
  try {
    return new Intl.DisplayNames([languageLocale(language)], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}
