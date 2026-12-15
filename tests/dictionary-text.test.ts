import { beforeAll, describe, expect, it } from 'vitest'
import { type Convert, loadTraditional } from '../src/renderer/src/reader/chinese'
import { chineseGlosses, chineseSenses, englishDefinitions, lineQuoted, quotedRuns, type SenseGroup, withPictures } from '../src/renderer/src/reader/entry-text'
import { chineseWords, dictionaryFor, englishWords } from '../src/renderer/src/reader/lookup'

/** The entry's text again, from its pieces. */
const joined = (groups: SenseGroup[]): string =>
  groups
    .flatMap(({ label, senses }) => [...(label ? [`[${label}]`] : []), ...senses.map((s) => s.number + s.runs.map((r) => r.text).join(''))])
    .join('\n')

describe('what can be looked up', () => {
  it.each([
    ['說', 'zh', 'zh'],
    ['學而時習之，不亦說乎？', 'zh-TW', 'zh'],
    ['說', '', 'zh'],
    ['說', 'en', 'zh'],
    ['countenance', 'en-GB', 'en'],
    ['in want of a', 'en', 'en'],
    ['countenance', undefined, 'en'],
    ['Internet', 'zh-TW', 'en']
  ])('%s in a book in %s', (text, language, dictionary) => {
    expect(dictionaryFor(text, language, 'zh-TW')).toBe(dictionary)
    expect(dictionaryFor(text, language, 'en')).toBe(dictionary)
    // the interface in Simplified Chinese offers the English dictionary alone
    expect(dictionaryFor(text, language, 'zh-CN')).toBe(dictionary === 'en' ? 'en' : null)
  })

  it('a Latin word beside Chinese ones is not taken for English', () => {
    expect(dictionaryFor('說 Alice', 'zh', 'zh-CN')).toBeNull()
  })

  it.each([
    ['a sentence', '有朋自遠方來不亦樂乎人不知', 'zh'],
    ['a sentence', 'It is a truth universally', 'en'],
    ['a word of another language', 'pain', 'fr'],
    ['Japanese', '見る', 'ja'],
    ['Japanese, all in kanji', '時間', 'ja'],
    ['Japanese in an untagged book', 'この本', undefined],
    ['no word at all', '——！', 'zh'],
    ['a number', '1813', 'en']
  ])('not %s: %s', (_what, text, language) => {
    expect(dictionaryFor(text, language, 'zh-TW')).toBeNull()
  })
})

describe('the words a Chinese selection asks for', () => {
  let convert: Convert
  beforeAll(async () => {
    convert = await loadTraditional(false)
  })
  const first = (text: string, before: string, after: string): string => chineseWords(text, before, after, 'hans', convert).words[0]

  it('turn Simplified characters into the Traditional ones their line means', () => {
    expect(first('说', '学而时习之，不亦', '乎？')).toBe('說')
    expect(first('云', '古', '：“禽有禽言，兽有兽语。”')).toBe('云')
    expect(first('云', '翠藓堆蓝，白', '浮玉，光摇片片烟霞')).toBe('雲')
    expect(first('后', '皇', '听说')).toBe('后')
    expect(first('发', '白', '三千丈')).toBe('髮')
    expect(first('发明', '', '万物')).toBe('發明')
  })

  it('offer the other characters a Simplified one stands for, as the line can mislead', () => {
    // 余 is "I" here, and OpenCC takes it for 餘
    expect(chineseWords('余', '', '幼时即嗜学', 'hans', convert)).toEqual({ words: ['餘', '余'], ambiguous: true })
    expect(chineseWords('发', '白', '三千丈', 'hans', convert).words).toEqual(['髮', '發', '发'])
  })

  it('are the characters themselves on a Traditional page, then their usual form', () => {
    expect(chineseWords('后', '皇', '聽說', 'hant', convert)).toEqual({ words: ['后', '後'], ambiguous: false })
    expect(chineseWords('衆', '', '', 'hant', convert).words).toEqual(['衆', '眾'])
    expect(chineseWords('顔色', '', '', 'hant', convert).words).toEqual(['顔色', '顏色'])
    // 紅樓夢 has Simplified characters in its Traditional text
    expect(chineseWords('极', '', '', 'hant', convert).words).toEqual(['极', '極'])
  })

  it('leave out the punctuation at the ends and the spaces between', () => {
    expect(chineseWords('「不亦 說乎？」', '', '', 'hant', convert).words[0]).toBe('不亦說乎')
  })
})

describe('the words an English selection asks for', () => {
  it.each([
    ['countenance,', ['countenance']],
    ['“Countenance’s”', ["Countenance's", 'Countenance']],
    ["don’t", ["don't"]],
    ['to-day', ['to-day', 'today']],
    ['fiancée', ['fiancée', 'fiancee']],
    ['in  want of', ['in want of']]
  ])('%s', (text, words) => {
    expect(englishWords(text).words).toEqual(words)
  })
})

const SHUO = `[動]
1.訴說、告訴。南朝宋．劉義慶《世說新語．德行》：「有人向張華說此事。」唐．韋莊〈應天長．別來年歲音書絕〉詞：「暗相思，無處說。」
2.解釋。如：「說明」、「說理」、「解說」。漢．王充《論衡．正說》：「儒者說五經，多失其實。」
[名]
言論、道理。如：「學說」、「著書立說」。《易經．繫辭上》：「原始反終，故知死生之說。」`
const YUE = `[動]
喜悅、高興。通「悅」。《詩經．召南．草蟲》：「未見君子，憂心惙惙；亦既見止，亦既覯止，我心則說。」《論語．學而》：「學而時習之，不亦說乎！」`

describe("the Ministry's text", () => {
  it('is divided by word class and numbered sense, and nothing of it is lost', () => {
    const groups = chineseSenses(SHUO)
    expect(groups.map((g) => [g.label, g.senses.map((s) => s.number)])).toEqual([
      ['動', ['1.', '2.']],
      ['名', ['']]
    ])
    expect(joined(groups)).toBe(SHUO)
  })

  it('tells the passages it quotes from its own words, examples included', () => {
    const runs = chineseSenses(SHUO)[0].senses[1].runs
    expect(runs).toEqual([
      { text: '解釋。如：「說明」、「說理」、「解說」。', quote: false },
      { text: '漢．王充《論衡．正說》：「儒者說五經，多失其實。」', quote: true }
    ])
    expect(chineseSenses(SHUO)[0].senses[0].runs.map((r) => r.quote)).toEqual([false, true, true])
  })

  it.each([
    ['words after a passage are its own again', '不敬之食。典出《禮記．檀弓下》。唐．楊烱〈碑〉：「似對嗟來之食。」也作「嗟來食」。', [false, true, false]],
    ['a source without a title', '下身的衣服。漢．毛亨．傳：「上曰衣，下曰裳。」', [false, true]],
    ['a passage within a passage', '遊戲。《孟子》：「孟子曰：『民歡樂之。』」亦指休息。', [false, true, false]],
    ['a passage that goes on after it', '頭髮。《詩》：「鬒髮如雲。」、「綠兮衣兮。」', [false, true]]
  ])('%s', (_what, text, quotes) => {
    const runs = quotedRuns(text)
    expect(runs.map((r) => r.quote)).toEqual(quotes)
    expect(runs.map((r) => r.text).join('')).toBe(text)
  })

  it('keeps an entry that is only a note on another', () => {
    expect(joined(chineseSenses('「缽」的異體字。'))).toBe('「缽」的異體字。')
  })

  it('gives the characters drawn as pictures their place', () => {
    expect(withPictures('〈段太尉&f5fd4_.png;事狀〉')).toEqual([{ text: '〈段太尉' }, { picture: 'f5fd4_.png' }, { text: '事狀〉' }])
    expect(withPictures('AT&T')).toEqual([{ text: 'AT&T' }])
  })
})

describe('the line being read, where an entry quotes it', () => {
  const readings = [SHUO, YUE].map(chineseSenses)

  it('is found in its reading and its passage, whatever the punctuation', () => {
    expect(lineQuoted(readings, '說', '1. 子曰：「學而時習之，不亦', '乎？有朋自遠方來')).toEqual({ reading: 1, group: 0, sense: 0, run: 2 })
  })

  it('is not claimed for another line with the same word', () => {
    expect(lineQuoted(readings, '說', '宋江便', '道：「哥哥休怪。」')).toBeNull()
    // three characters alike are not enough: 不亦說 begins many lines
    expect(lineQuoted(readings, '說', '不亦', '乎')).toBeNull()
    expect(lineQuoted(readings, '', '', '')).toBeNull()
  })
})

describe('ECDICT’s text', () => {
  it('has its glosses in Chinese punctuation, by word class', () => {
    expect(chineseGlosses('n. 面容, 面部表情, 支持\na. 較好的\nvt.& vi. 離開; 出發( 去 )\n[醫] 佳適的\nsee的過去式')).toEqual([
      { label: 'n.', text: '面容，面部表情，支持' },
      { label: 'adj.', text: '較好的' },
      { label: 'vt. & vi.', text: '離開；出發（去）' },
      { label: '醫', text: '佳適的' },
      { label: '', text: 'see的過去式' }
    ])
  })

  it('has its definitions together by word class, however each list writes it', () => {
    expect(englishDefinitions("n. the human face (`kisser' is informal)\nn the appearance conveyed by a person's face\ns. very unhappy\nv. t. To tend\nAlt. of Debutante")).toEqual([
      { label: 'n.', texts: ['the human face (‘kisser’ is informal)', 'the appearance conveyed by a person’s face'] },
      { label: 'adj.', texts: ['very unhappy'] },
      { label: 'vt.', texts: ['To tend'] },
      { label: '', texts: ['Alt. of Debutante'] }
    ])
    expect(englishDefinitions('')).toEqual([])
    // a definition that begins with a word that looks like a class
    expect(englishDefinitions('a small animal')).toEqual([{ label: 'adj.', texts: ['small animal'] }])
  })
})
