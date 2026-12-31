import { describe, expect, it } from 'vitest'
import { parseTxt, plainText, splitChapters, type TxtChapter, txtToEpub } from '../src/renderer/src/lib/txt'
import { loadOneForm } from '../src/renderer/src/reader/chinese'
import { hasOldPlaces, isPlaceNow, type KeptPlace, placeFinder } from '../src/renderer/src/reader/txt-places'

// A place kept in a plain-text book by a version that made other chapters of it (1.10.2) is at
// the same words in the chapters it has now.

const partLabel = (n: number): string => `第 ${n} 部分`
const NAMES = ['雪夜歸人', '斷劍', '河邊的火光', '驛站', '故人來', '第一把鑰匙', '城門之下', '無名書']
const paragraph = (c: number, i: number): string => `　　「第 ${c} 回，第 ${i} 段。」他把劍收起來，往河邊走了 ${c * 100 + i} 步，雪還在下，燈籠搖搖晃晃，火把的光從樹影間透了過來。`
/** A novel of eight chapters, their titles in a form that wasn't known: two parts before, eight chapters now. */
const novel = (title: (n: number) => string): string =>
  NAMES.map((_, c) => [title(c + 1), '', ...Array.from({ length: 25 }, (_, i) => paragraph(c + 1, i + 1))].join('\n')).join('\n\n')
const TEXT = `青禾行\n${novel((n) => `第${n}章${NAMES[n - 1]}`)}`

const chaptersOf = (text: string, asBefore: boolean): TxtChapter[] => splitChapters(text, { bookTitle: '青禾行', partLabel, asBefore })

/** The elements of a chapter's page. */
const elements = (chapter: TxtChapter): string[] => [chapter.title, ...chapter.paragraphs]
/** The CFI of some words in the chapters of before. */
function kept(chapters: TxtChapter[], words: string, range = true): string {
  for (const [c, chapter] of chapters.entries()) {
    for (const [k, text] of elements(chapter).entries()) {
      const at = text.indexOf(words)
      if (at >= 0) return range ? `epubcfi(/6/${2 * c + 2}!/4/${2 * k + 2},/1:${at},/1:${at + words.length})` : `epubcfi(/6/${2 * c + 2}!/4/${2 * k + 2}/1:${at})`
    }
  }
  throw new Error(`${words} is nowhere`)
}
/** The words a CFI is on: a range's, or the ten that follow a point. */
function wordsAt(chapters: TxtChapter[], cfi: string | undefined): string {
  const m = /^epubcfi\(\/6\/(\d+)\[c2-(\d+)\]!\/4(?:\/(\d+)\/1:(\d+)|\/(\d+),\/1:(\d+),\/1:(\d+)|,\/(\d+)\/1:(\d+),\/(\d+)\/1:(\d+))\)$/.exec(cfi ?? '')
  if (!m) return `no such place: ${cfi}`
  const [section, id, point, at, one, from, to, first, start, last, end] = m.slice(1).map(Number)
  expect(section).toBe(2 * id)
  const text = (step: number): string => elements(chapters[id - 1])[step / 2 - 1]
  if (point) return text(point).slice(at, at + 10)
  return one ? text(one).slice(from, to) : [text(first).slice(start), text(last).slice(0, end)].join('\n')
}

describe('a place kept before the chapters changed', () => {
  const before = chaptersOf(TEXT, true)
  const now = chaptersOf(TEXT, false)
  const bytes = new TextEncoder().encode(TEXT)
  const placed = (cfi: string): string | undefined => placeFinder(bytes, () => now)([{ cfi }])[0]?.cfi

  it('is at its words, whatever chapter they are in now', () => {
    expect(before.map((c) => c.title)).toEqual(['第 1 部分', '第 2 部分'])
    expect(now.map((c) => c.title)).toEqual(['青禾行', ...NAMES.map((name, i) => `第${i + 1}章${name}`)])
    for (const words of ['走了 101 步，', '走了 425 步，', '走了 813 步，', '第5章故人來']) {
      expect(wordsAt(now, placed(kept(before, words)))).toBe(words)
      expect(wordsAt(now, placed(kept(before, words, false))).startsWith(words)).toBe(true)
    }
  })

  it('is told from others of the same words by what comes before it', () => {
    // 雪還在下 is in every paragraph of the book
    const [c, k] = [1, 40]
    const at = before[c].paragraphs[k].indexOf('雪還在下')
    const words = before[c].paragraphs[k].slice(at - 6, at + 4)
    const cfi = `epubcfi(/6/${2 * c + 2}!/4/${2 * k + 4},/1:${at},/1:${at + 4})`
    expect(wordsAt(now, placed(cfi))).toBe('雪還在下')
    const [, chapter, element] = /^epubcfi\(\/6\/(\d+)\[[^\]]*\]!\/4\/(\d+),/.exec(placed(cfi)!)!
    expect(elements(now[Number(chapter) / 2 - 1])[Number(element) / 2 - 1]).toContain(words)
  })

  it('may be of any form a reader of books gives it', () => {
    const first = '「第 1 回，第 '
    // a chapter alone, an element without its text, the line break before one, an id
    for (const cfi of ['epubcfi(/6/2!/4/4)', 'epubcfi(/6/2!/4/4/1:0)', 'epubcfi(/6/2!/4/3:1)', 'epubcfi(/6/2[x]!/4/4[y]/1:0)']) {
      expect(wordsAt(now, placed(cfi)), cfi).toBe('青禾行')
    }
    // the start of the second part, whose title 第 2 部分 is nowhere in the text
    const second = before[1].paragraphs[0].slice(0, 10)
    for (const cfi of ['epubcfi(/6/4!/4)', 'epubcfi(/6/4!/4/2/1:0)', 'epubcfi(/6/4)', 'epubcfi(/6/4!)']) expect(wordsAt(now, placed(cfi)), cfi).toBe(second)
    // a passage of two paragraphs
    const passage = placed('epubcfi(/6/2!/4,/8/1:0,/10/1:6)')
    expect(wordsAt(now, passage)).toBe(`${before[0].paragraphs[2]}\n${before[0].paragraphs[3].slice(0, 6)}`)
    expect(before[0].paragraphs[2].startsWith(first)).toBe(true)
  })

  it('is left out when it is none of the book’s, or its words are in two chapters now', () => {
    for (const cfi of ['', 'nonsense', '12', 'epubcfi(/6/3!/4/2/1:0)', 'epubcfi(/6/20!/4/2/1:0)', 'epubcfi(/6/2!/4/9999/1:0)', 'epubcfi(/6/2!/4/4/7/1:0)']) expect(placed(cfi), cfi).toBeUndefined()
    // (from the end of the first chapter into the title of the second)
    const [end, title] = [before[0].paragraphs.indexOf('第2章斷劍') - 1, before[0].paragraphs.indexOf('第2章斷劍')]
    expect(placed(`epubcfi(/6/2!/4,/${2 * end + 4}/1:3,/${2 * title + 4}/1:4)`)).toBeUndefined()
  })

  it('is at its words where the lines before them are read otherwise too', () => {
    // a title and an author that have no page now, &nbsp; and colours that aren't shown, a 。
    // alone on its line that is
    const cut = (text: string): string[] => text.match(/.{1,20}/gu)!
    const long = '　夜色沉沉，青石鎮外的官道上只剩下一盞燈籠，他低著頭往前走，沒有再回頭看過它一眼。'
    expect(cut(long).at(-1)).toBe('。')
    const lines = Array.from({ length: 30 }, () => cut(long)).flat()
    const text = `《青禾行》\n作者：雪落無聲\n第一章 甲\n${lines.join('\n')}\n&nbsp;&nbsp;他走了 &#8220;三步&#8221;。\n\u001b[1;33m第二章乙\u001b[m\n${lines.join('\n')}\n\u001b[1m雪\u001b[m還在下，&hellip;\n　　還是沒有人來。\n第三章 丙\n完了。`
    const encoded = new TextEncoder().encode(text)
    const [was, is] = [chaptersOf(text, true), parseTxt(encoded, '青禾行', partLabel).chapters]
    expect(was.map((c) => c.title)).toEqual(['青禾行', '第一章 甲', '第三章 丙'])
    expect(is.map((c) => c.title)).toEqual(['第一章 甲', '第二章乙', '第三章 丙'])
    const now = (cfi: string): string => wordsAt(is, placeFinder(encoded, () => is)([{ cfi }])[0]?.cfi)
    // (what the page had: no ESC, but the rest of its code)
    const shown = was.map((c) => ({ ...c, paragraphs: c.paragraphs.map((p) => p.replaceAll('\u001b', '')) }))
    for (const words of ['還在下，', '還是沒有人來', '完了。', '三步']) expect(now(kept(shown, words))).toBe(words)
    expect(now('epubcfi(/6/2!/4/4/1:2)'), 'on the title page').toBe('第一章 甲')
    expect(now('epubcfi(/6/4!/4/6/1:0)'), 'at a 。 alone').toBe('。')
  })

  it('comes with its words anew when they are those it was kept with', async () => {
    // paragraphs that began with &nbsp; as it was written, and a colour in the middle of one
    const text = novel((n) => `第${n}章${NAMES[n - 1]}`).replaceAll('　　「', '&nbsp;&nbsp;「').replaceAll('雪還在下', '\u001b[1;33m雪還在下\u001b[m')
    const encoded = new TextEncoder().encode(text)
    const [was, is] = [chaptersOf(text, true), parseTxt(encoded, '青禾行', partLabel).chapters]
    const find = placeFinder(encoded, () => is, await loadOneForm())
    const [c, k] = [1, 40]
    // what the page showed: the codes, all but the ESC of a colour
    const shown = was[c].paragraphs[k].replaceAll('\u001b', '')
    const range = (from: string, to: string): KeptPlace => {
      const [start, end] = [shown.indexOf(from), shown.indexOf(to) + to.length]
      return { cfi: `epubcfi(/6/${2 * c + 2}!/4/${2 * k + 4},/1:${start},/1:${end})`, words: shown.slice(start, end) }
    }
    // ...from the middle of a code, or of nothing else
    expect(find([range('sp;「', '段。」'), range('。」他', '他'), range('nb', 'nb'), range('[1;33m', '[1;3')]).map((x) => x?.quote?.exact)).toEqual([
      expect.stringMatching(/^「第 \d+ 回，第 \d+ 段。」$/), '。」他', undefined, undefined
    ])
    const [start, colour, simplified, elsewhere] = find([
      range('&nbsp;&nbsp;「', '段。」'),
      range('步，', '燈籠'),
      // (the page showed the book in Simplified characters)
      { ...range('他把劍收起來', '步，'), words: range('他把劍收起來', '步，').words!.replace('劍', '剑').replace('來', '来').replace('邊', '边') },
      { ...range('他把劍收起來', '步，'), words: '天下皆知美之為美斯惡已皆知善之' }
    ])
    const [, chapter, paragraph] = /第 (\d+) 回，第 (\d+) 段/.exec(shown)!
    expect(start).toMatchObject({ quote: { exact: `「第 ${chapter} 回，第 ${paragraph} 段。」`, suffix: expect.stringMatching(/^他把劍收起來，往河邊走了 \d+ 步，雪還在下，/) } })
    expect(start!.quote!.prefix.trim().endsWith('樹影間透了過來。')).toBe(true)
    expect(colour!.quote!.exact).toBe('步，雪還在下，燈籠')
    expect(simplified!.quote!.exact).toMatch(/^他把劍收起來，往河邊走了 \d+ 步，$/)
    // words that aren't those: the place, and nothing that says it is right
    expect(elsewhere).toEqual({ cfi: simplified!.cfi })
    // ...nor in the other characters, where those aren't known, nor words that differ in one letter,
    // as another edition of the file can have there: 【333】他走了 333, 【328】他走了 328
    const [, number] = /走了 (\d+) 步/.exec(shown)!
    const alike = range(`走了 ${number}`, '步')
    expect(find([alike, { ...alike, words: alike.words!.replace(number, String(Number(number) + 1)) }]).map((x) => !!x?.quote)).toEqual([true, false])
    expect(placeFinder(encoded, () => is)([{ ...range('他把劍收起來', '步，'), words: range('他把劍收起來', '步，').words!.replace('劍', '剑') }])[0]?.quote).toBeUndefined()
    // a page, from a point on; and one that began with 第 2 部分, which is in no text
    const [page, part] = find([
      { cfi: `epubcfi(/6/4!/4/${2 * k + 4}/1:0)`, words: `${shown}\n${was[c].paragraphs[k + 1].replaceAll('\u001b', '')}`.slice(0, 140) },
      { cfi: 'epubcfi(/6/4!/4/2/1:0)', words: `第 2 部分 ${was[1].paragraphs.slice(0, 2).join(' ').replaceAll('\u001b', '')}`.slice(0, 140) }
    ])
    expect(page!.quote!.exact).toMatch(new RegExp(`^「第 ${chapter} 回，第 ${paragraph} 段。」他把劍收起來`))
    expect(part!.quote!.exact.startsWith(plainText(was[1].paragraphs[0]).trim())).toBe(true)
  })

  it('stays the same place where the chapters are the same, but for the id that says so', () => {
    const text = novel((n) => `第${n}章 ${NAMES[n - 1]}`)
    const [was, is] = [chaptersOf(text, true), chaptersOf(text, false)]
    expect(is).toEqual(was)
    const cfis = ['epubcfi(/6/6!/4/12/1:7)', 'epubcfi(/6/8!/4/2/1:0)', 'epubcfi(/6/16!/4/30,/1:3,/1:10)', 'epubcfi(/6/10!/4,/4/1:3,/8/1:6)']
    const found = placeFinder(new TextEncoder().encode(text), () => is)(cfis.map((cfi) => ({ cfi })))
    for (const [i, cfi] of cfis.entries()) expect(found[i]!.cfi.replace(/\[c2-\d+\]/, '')).toBe(cfi)
  })
})

it('a chapter says in its CFIs that it is made as they are now', async () => {
  const { epub } = await txtToEpub(new TextEncoder().encode(TEXT), '青禾行', partLabel)
  const opf = await (await (await import('jszip')).default.loadAsync(epub)).file('OEBPS/content.opf')!.async('string')
  expect(opf).toContain('<itemref id="c2-3" idref="ch0003"/>')
  expect(isPlaceNow('epubcfi(/6/6[c2-3]!/4/2/1:0)')).toBe(true)
  expect(isPlaceNow('epubcfi(/6/6!/4/2/1:0)')).toBe(false)
  const now = { location: 'epubcfi(/6/6[c2-3]!/4/2/1:0)', annotations: [], bookmarks: [{ id: 'a', page: 3, createdAt: 1 }] }
  expect(hasOldPlaces(now)).toBe(false)
  expect(hasOldPlaces({ ...now, bookmarks: [{ id: 'a', cfi: 'epubcfi(/6/6!/4/2/1:0)', createdAt: 1 }] })).toBe(true)
})
