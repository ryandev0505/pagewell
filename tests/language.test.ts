import { describe, expect, it } from 'vitest'
import * as OpenCC from 'opencc-js'
import { bookLanguageName, inLanguage, isLanguage, languageFromLocales, languageLocale, sortLocale } from '../src/shared/language'
import { mergeSettings } from '../src/main/library-store'
import { zhCN } from '../src/renderer/src/lib/i18n-zh-cn'
import { translate } from '../src/renderer/src/lib/i18n'

describe('interface language', () => {
  it('starts in the language of the system', () => {
    expect(languageFromLocales(['zh-CN'])).toBe('zh-CN')
    expect(languageFromLocales(['zh-Hans-CN', 'en-US'])).toBe('zh-CN')
    expect(languageFromLocales(['zh-SG'])).toBe('zh-CN')
    expect(languageFromLocales(['zh'])).toBe('zh-CN')
    expect(languageFromLocales(['zh-TW'])).toBe('zh-TW')
    expect(languageFromLocales(['zh-Hant-HK'])).toBe('zh-TW')
    expect(languageFromLocales(['zh_HK'])).toBe('zh-TW')
    // the script decides before the region
    expect(languageFromLocales(['zh-Hans-HK'])).toBe('zh-CN')
    expect(languageFromLocales(['en-GB', 'zh-TW'])).toBe('en')
    // a language Pagewell isn't in is skipped
    expect(languageFromLocales(['ja-JP', 'zh-TW'])).toBe('zh-TW')
    expect(languageFromLocales(['fr-FR', 'de-DE'])).toBe('en')
    expect(languageFromLocales([])).toBe('en')
  })

  it('keeps the language a library has, and gives a new one the system language', () => {
    expect(mergeSettings(undefined, 'zh-CN').language).toBe('zh-CN')
    expect(mergeSettings({ language: 'zh-TW' }, 'zh-CN').language).toBe('zh-TW')
    expect(mergeSettings({ language: 'en' }, 'zh-CN').language).toBe('en')
    // nonsense from an edited file is not kept
    expect(mergeSettings({ language: 'xx' as never }, 'zh-CN').language).toBe('zh-CN')
    expect(isLanguage('zh-CN')).toBe(true)
    expect(isLanguage('zh-HK')).toBe(false)
  })

  it('sorts and dates in the locale of the language', () => {
    expect(languageLocale('zh-CN')).toBe('zh-CN')
    expect(languageLocale('en')).toBe('en-US')
    expect(sortLocale('zh-CN')).toBe('zh-Hans')
    expect(sortLocale('zh-TW')).toBe('zh-Hant')
    // pinyin order under Simplified
    const titles = ['西游记', '红楼梦', '三国演义']
    expect([...titles].sort(new Intl.Collator(sortLocale('zh-CN')).compare)).toEqual(['红楼梦', '三国演义', '西游记'])
    expect(inLanguage('zh-CN', { 'zh-TW': '資料庫', 'zh-CN': '书库', en: 'Library' })).toBe('书库')
  })
})

describe('the Simplified Chinese interface', () => {
  const toSimplified = OpenCC.Converter({ from: 'tw', to: 'cn' })
  // these show a Traditional term on purpose, as the example of what a setting does
  const SHOWS_TRADITIONAL = new Set(['taiwanTermsHint', 'mainlandTermsHint'])

  it('has every string, in Simplified characters only', () => {
    for (const [key, text] of Object.entries(zhCN)) {
      expect(text, key).not.toBe('')
      if (!SHOWS_TRADITIONAL.has(key)) expect(toSimplified(text), key).toBe(text)
    }
  })

  it('says nothing of the Chinese dictionary, which it doesn’t offer', () => {
    for (const [key, text] of Object.entries(zhCN)) expect(text, key).not.toMatch(/教育部|国语|重编/)
  })

  it('uses mainland quotation marks and terms, not the Traditional ones converted', () => {
    for (const [key, text] of Object.entries(zhCN)) {
      expect(text, key).not.toMatch(/[「」『』]/)
      // 資料庫, 設定, 檔案 and 畫線 as converted characters would read 资料库, 设定, 档案, 画线
      expect(text, key).not.toMatch(/资料库|设定|档案|画线|拷贝|网路|伺服器|直排/)
    }
    expect(translate('zh-CN', 'library')).toBe('书库')
    expect(translate('zh-CN', 'verticalText')).toBe('竖排')
    expect(translate('zh-CN', 'appName')).toBe('页页')
    expect(translate('zh-CN', 'removeConfirmTitle', { title: '西游记' })).toBe('要从书库中移除《西游记》吗？')
  })
})

describe("a book's language", () => {
  it('is named in the language of the interface', () => {
    expect(bookLanguageName('zh', 'zh-TW')).toBe('中文')
    expect(bookLanguageName('en', 'zh-TW')).toBe('英文')
    expect(bookLanguageName('fr', 'en')).toBe('French')
    expect(bookLanguageName(undefined, 'en')).toBe('')
  })
})
