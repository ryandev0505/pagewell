import { describe, expect, it } from 'vitest'
import { shorter } from '../src/renderer/src/reader/people/shorter'

/** A passage with the name of somebody in it, and what is left of it. */
const cut = (text: string, name: string, most: number): string => {
  const short = shorter({ text, name: [text.indexOf(name), name.length] }, most)
  // (the name is where it says)
  expect(short.text.slice(short.name[0], short.name[0] + short.name[1])).toBe(name)
  return short.text
}

describe('a passage made shorter', () => {
  const long = '話說那日天色已晚，北風捲著雪花打在窗紙上，屋裡只點了一盞燈，林婉蘭坐在火爐邊，手裡拿著一封沒有拆開的信，想起三年前的那個早晨，不覺落下淚來。'

  it('is left as it is when it is short enough, or nearly', () => {
    expect(cut('林婉蘭笑了。', '林婉蘭', 20)).toBe('林婉蘭笑了。')
    expect(cut(long, '林婉蘭', long.length - 3)).toBe(long)
  })

  it('goes from a clause to a clause round the name', () => {
    expect(cut(long, '林婉蘭', 40)).toBe('…屋裡只點了一盞燈，林婉蘭坐在火爐邊，手裡拿著一封沒有拆開的信…')
    expect(cut(long, '話說', 30)).toBe('話說那日天色已晚，北風捲著雪花打在窗紙上，屋裡只點了一盞燈…')
    expect(cut(long, '落下淚來', 30)).toBe('…想起三年前的那個早晨，不覺落下淚來。')
  })

  it('says nothing of a cut at the end of a sentence', () => {
    expect(cut('林婉蘭是米行的女兒，今年十九歲。她的父親在鎮上開店，已經有三十多年了，人人都認得他。', '林婉蘭', 20)).toBe('林婉蘭是米行的女兒，今年十九歲。')
  })

  it('is cut anywhere where there is no clause, and never in the middle of a letter', () => {
    expect(cut('天'.repeat(50) + '林婉蘭' + '地'.repeat(50), '林婉蘭', 30)).toBe(`…${'天'.repeat(12)}林婉蘭${'地'.repeat(15)}…`)
    for (let most = 8; most < 30; most++) expect(cut('𠮷'.repeat(30) + '林婉蘭' + '𠮷'.repeat(30), '林婉蘭', most)).not.toMatch(/(?<![\ud800-\udbff])[\udc00-\udfff]|[\ud800-\udbff](?![\udc00-\udfff])/)
  })

  it('keeps a name longer than the room for it', () => {
    expect(cut('來的人叫做安德烈・尼古拉耶維奇・包爾康斯基，是個公爵。', '安德烈・尼古拉耶維奇・包爾康斯基', 8)).toBe('…安德烈・尼古拉耶維奇・包爾康斯基…')
  })
})
