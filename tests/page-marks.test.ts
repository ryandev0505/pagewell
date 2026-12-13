import { describe, expect, it } from 'vitest'
import { pageLang, sameFamilies } from '../src/renderer/src/reader/page-marks'

describe('page marks', () => {
  it('tell the fonts a page is set in from those a publisher names', () => {
    expect(sameFamilies(`"Folio Punctuation Serif TC", "Folio Charis", PMingLiU, serif`, `'Folio Punctuation Serif TC', 'Folio Charis', PMingLiU, serif`)).toBe(true)
    expect(sameFamilies(`"Source Han Serif TC", serif`, `'Folio Charis', serif`)).toBe(false)
  })

  it('give a chapter without a language its book’s, naming a Chinese book’s characters', () => {
    expect(pageLang({ language: 'zh', chinese: true, script: 'hant' })).toBe('zh-Hant')
    expect(pageLang({ language: undefined, chinese: true, script: 'hans' })).toBe('zh-Hans')
    expect(pageLang({ language: 'zh-TW', chinese: true, script: 'hant' })).toBe('zh-TW')
    expect(pageLang({ language: 'en', chinese: false, script: 'hant' })).toBe('en')
    expect(pageLang({ language: '', chinese: false, script: 'hant' })).toBeUndefined()
  })
})
