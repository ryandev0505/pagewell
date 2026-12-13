import { describe, expect, it } from 'vitest'
import { readingLanguage, shortVoiceName, voicesFor, type VoiceInfo } from '../src/renderer/src/reader/read-aloud/voices'

// the voices of a Windows set up for Taiwan (tasks/probes/probe-voices.ts), and two more
const hanhan: VoiceInfo = { id: 'hanhan', name: 'Microsoft Hanhan - Chinese (Traditional, Taiwan)', lang: 'zh-TW', isDefault: true }
const tracy: VoiceInfo = { id: 'tracy', name: 'Microsoft Tracy - Chinese (Traditional, Hong Kong S.A.R.)', lang: 'zh-HK' }
const danny: VoiceInfo = { id: 'danny', name: 'Microsoft Danny - Chinese (Traditional, Hong Kong S.A.R.)', lang: 'zh-HK' }
const yating: VoiceInfo = { id: 'yating', name: 'Microsoft Yating - Chinese (Traditional, Taiwan)', lang: 'zh-TW' }
const zhiwei: VoiceInfo = { id: 'zhiwei', name: 'Microsoft Zhiwei - Chinese (Traditional, Taiwan)', lang: 'zh-TW' }
const taiwan = [hanhan, tracy, danny, yating, zhiwei]
const huihui: VoiceInfo = { id: 'huihui', name: 'Microsoft Huihui - Chinese (Simplified, PRC)', lang: 'zh-CN' }
const zira: VoiceInfo = { id: 'zira', name: 'Microsoft Zira - English (United States)', lang: 'en-US' }

const ids = (list: VoiceInfo[]): string[] => list.map((v) => v.id)

describe('read aloud: which voice reads a book', () => {
  it('reads Traditional Chinese in a Taiwanese voice, the default first, then Cantonese', () => {
    expect(ids(voicesFor('zh-TW', taiwan))).toEqual(['hanhan', 'yating', 'zhiwei', 'tracy', 'danny'])
  })

  it('reads Simplified Chinese in Mandarin before Cantonese', () => {
    expect(ids(voicesFor('zh-CN', [...taiwan, huihui]))).toEqual(['huihui', 'hanhan', 'yating', 'zhiwei', 'tracy', 'danny'])
  })

  it('reads a Hong Kong book in Cantonese first', () => {
    expect(ids(voicesFor('zh-HK', taiwan))).toEqual(['tracy', 'danny', 'hanhan', 'yating', 'zhiwei'])
  })

  it('offers no voice of another language: an English book on a Taiwanese Windows has none', () => {
    expect(voicesFor('en-US', taiwan)).toEqual([])
    expect(voicesFor('en', taiwan)).toEqual([])
    expect(ids(voicesFor('en-GB', [...taiwan, zira]))).toEqual(['zira'])
    expect(voicesFor('ja-JP', taiwan)).toEqual([])
  })

  it('reads the language from the text and the characters shown', () => {
    const zh = '混沌未分天地亂，茫茫渺渺無人見。'
    expect(readingLanguage({ bookLanguage: 'zh', text: zh, script: 'hant' })).toBe('zh-TW')
    expect(readingLanguage({ bookLanguage: 'zh', text: zh, script: 'hans' })).toBe('zh-CN')
    expect(readingLanguage({ bookLanguage: 'zh-HK', text: zh, script: 'hant' })).toBe('zh-HK')
    // a Chinese book that says it is English (or nothing) is still read in Chinese
    expect(readingLanguage({ bookLanguage: 'en', text: zh, script: 'hant' })).toBe('zh-TW')
    expect(readingLanguage({ text: zh, script: 'hant' })).toBe('zh-TW')
    expect(readingLanguage({ bookLanguage: 'en', text: 'Alice was beginning to get very tired.', script: 'hant' })).toBe('en')
    expect(readingLanguage({ bookLanguage: 'fr', text: 'Il était une fois.', script: 'hant' })).toBe('fr')
    expect(readingLanguage({ text: 'Alice was beginning to get very tired.', script: 'hant' })).toBe('en-US')
    expect(readingLanguage({ bookLanguage: 'ja', text: '山路を登りながら、こう考えた。', script: 'hant' })).toBe('ja-JP')
    // nothing to tell by (a page of pictures): the book's language
    expect(readingLanguage({ bookLanguage: 'zh', text: '', script: 'hans' })).toBe('zh-CN')
    expect(readingLanguage({ bookLanguage: 'ja', text: '', script: 'hant' })).toBe('ja-JP')
    expect(readingLanguage({ bookLanguage: 'en-GB', text: '', script: 'hant' })).toBe('en-GB')
    // an English book that quotes a few Chinese words is English
    expect(readingLanguage({ bookLanguage: 'en', text: 'The sign said 歡迎 in large letters on the door.', script: 'hant' })).toBe('en')
  })

  it('names a voice by its own name', () => {
    expect(shortVoiceName(yating)).toBe('Yating')
    expect(shortVoiceName({ id: 'x', name: 'Google 國語（臺灣）', lang: 'zh-TW' })).toBe('國語（臺灣）')
    expect(shortVoiceName({ id: 'x', name: 'Samantha', lang: 'en-US' })).toBe('Samantha')
  })
})
