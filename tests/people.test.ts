import { beforeAll, describe, expect, it } from 'vitest'
import { People } from '../src/renderer/src/reader/people/people'
import type { Place, Quote, SectionText } from '../src/renderer/src/reader/people/types'
import { book, cutAt, hongloumeng, placeAt, xiyouji } from './people-books'
import { CITY_NOVEL, DETECTIVE, MAGIC, OFFICIALS, WEB_NOVEL } from './people-pages'
import { workSince } from './work'

const names = (...all: string[]): ReadonlyMap<string, number> => new Map(all.map((name) => [name, 1]))
const end = (sections: SectionText[]): Place => ({ chapter: sections.length - 1, at: sections.at(-1)!.text.length })
const story = (...texts: string[]): SectionText[] => texts.map((text) => ({ text, kind: 'story', headings: [] }))

describe('the sentence that tells who somebody is', () => {
  /** The sentence a card shows at the end of a page of the tests. */
  const told = (text: string, name: string): string | undefined => {
    const sections = book(text)
    return new People(sections).card(name, end(sections)).told[0]?.text
  }

  it('is the one that says what they are to somebody, before the name, after it, or in the next one', () => {
    expect(told(WEB_NOVEL, '林凡')).toBe('林凡低著頭，握緊了拳頭。他是林家家主林嘯的獨子，三年前被人暗算，丹田盡碎，從此成了全城的笑柄。')
    expect(told(WEB_NOVEL, '林浩')).toContain('說話的是一名錦衣青年，正是林凡的堂兄林浩')
    expect(told(WEB_NOVEL, '葉清璇')).toContain('少女名叫葉清璇，是天劍宗宗主的關門弟子')
    expect(told(CITY_NOVEL, '林薇')).toContain('林薇是她的大学室友')
    expect(told(CITY_NOVEL, '顾明哲')).toContain('他是沈知夏现在的老板')
    expect(told(CITY_NOVEL, '周叔')).toContain('周叔是陆家的老管家')
  })

  it('is the one that tells their name, or how they look', () => {
    expect(told(DETECTIVE, '伊莉莎白')).toContain('我叫伊莉莎白・莫里森')
    expect(told(DETECTIVE, '雷斯垂德')).toContain('他是一個面色灰黃、長得像老鼠的矮個子')
    expect(told(MAGIC, '斯内普')).toContain('长着鹰钩鼻')
    expect(told(OFFICIALS, '沈伯安')).toContain('名喚沈伯安，今年二十二歲')
    expect(told(OFFICIALS, '胡師爺')).toContain('這胡師爺原是紹興人')
  })

  /** What a card says of somebody at the end of a text of its own, and the last time they were met. */
  const both = (name: string, others: string[], ...texts: string[]): (string | undefined)[] => {
    const sections = story(...texts)
    const { told, last } = new People(sections, { names: names(name, ...others) }).card(name, end(sections))
    return [told[0]?.text, last?.text]
  }

  it('may be the next one, which tells of all who were named', () => {
    expect(both('杜若', ['沈舟'], '他指著那高的說：「這位是沈舟，這位是杜若先生。都是我們詩社裏的名士。」眾人作揖。')[0]).toContain('都是我們詩社裏的名士')
    expect(both('杜若', ['沈舟'], '外邊走進兩個人來，一個叫杜若，一個叫沈舟。這兩人本是老魏的至交。杜若坐下，要了一壺茶。')[0]).toContain('這兩人本是老魏的至交')
    // the answer to who it is
    expect(both('杜若', ['沈舟'], '杜若來了信。沈舟道：「那個杜若？」老魏道：「他是做過福州知府的，今年八十二歲。」')[0]).toContain('他是做過福州知府的')
  })

  it('may come some sentences on, about 他, and right after another', () => {
    const page = '杜若從小閣樓裏走出來，慢慢地向橋頭走去。他避開了房東。\n他欠了很多錢。他從前在大學裏學過法律，半年前退了學。'
    expect(both('杜若', ['沈舟'], page, '杜若問沈舟。', '杜若笑了。', '杜若笑了。')[0]).toBe(page.replace('\n', ''))
    // (not of whom they see there, nor of another who is named)
    expect(both('杜若', ['沈舟'], '杜若在巷口看見一個男人。他是個很高的軍官。', '杜若賣了田，帶著兩個弟弟進城去開藥鋪。', '杜若笑了。', '杜若笑了。')[0]).toContain('賣了田')
    expect(both('杜若', ['沈舟'], '杜若走出來。他看見沈舟。他是個很高的軍官。', '杜若賣了田，帶著兩個弟弟進城去開藥鋪。', '杜若笑了。', '杜若笑了。')[0]).toContain('賣了田')
    expect(both('杜若', ['沈舟'], '杜若走出來，慢慢地向橋頭走去。他在橋頭看見一個男人。他是個很高的軍官。', '杜若笑了。', '杜若笑了。', '杜若笑了。', '杜若笑了。')[0]).not.toContain('軍官')
    const two = '他沒有兒子，只有一個女兒，就是杜若。\n杜若三十七八了還沒有出嫁。她長得虎頭虎腦，幫助父親辦事是一把好手。'
    expect(both('杜若', [], '馬車走遠了。' + two, '杜若笑了。', '杜若笑了。', '杜若笑了。')[0]).toBe(two.replace('\n', ''))
  })

  it('is no place they are only thought of at', () => {
    const last = both('杜若', ['沈舟'], '杜若是城裏的郎中。', '杜若把田賣了，帶著弟弟進城去。', '杜若救了一個落水的孩子。', '杜若送來一封信。', '沈舟想起杜若，一夜沒有睡。', '雨'.repeat(500))[1]
    expect(last).toBe('杜若送來一封信。')
  })

  it('is not how somebody else looks, who speaks to them or is looked at by them', () => {
    const page = '那人穿一件藍布棉襖，有五十來歲光景，鬚髮漆黑，見了杜若，拱一拱手，說：「杜先生，來了多時了？」'
    expect(both('杜若', [], '杜若是城裏的郎中。', page)[0]).toBe('杜若是城裏的郎中。')
    expect(both('杜若', [], '杜若往外看時，見一個十六七歲的丫頭，生得十分乾淨。', '杜若賣了田，帶著兩個弟弟進城去開藥鋪。')[0]).toContain('賣了田')
  })

  it('is not what is told of somebody who names them', () => {
    expect(both('杜若', ['沈舟'], '「不瞞杜若你說，小弟賤號叫做沈舟，在城裏開個書店，各處的名士都認得我。」', '沈舟道：「杜若來了。」', ...Array.from({ length: 4 }, () => '沈舟道：「杜若！」'))[0]).not.toContain('開個書店')
    expect(both('杜若', [], '「請杜若」在城裏當差、今年五十歲、頭戴方巾的老魏說。', '杜若把田賣了，帶著弟弟進城去開藥鋪。', '杜若笑了。', '杜若笑了。')[0]).toContain('把田賣了')
  })

  it('is no call, nor a list of names', () => {
    const list = '當日來的有沈舟、魏青、杜若、陸平、韓松、許安、秦浩、魯清、蘇雪、方遠、唐月、林凡。'
    expect(both('杜若', ['沈舟'], '沈舟道：「杜若，許久不見，一向在哪裏？」', '杜若把賣田的銀子都給了弟弟，自己回山裏去了。')[0]).toContain('賣田的銀子')
    expect(both('杜若', ['沈舟', '魏青', '陸平', '韓松', '許安', '秦浩', '魯清', '蘇雪', '方遠', '唐月', '林凡'], list, '杜若救了一個落水的孩子，把他送回家去。')[0]).toContain('救了一個落水的孩子')
    // ...unless the list says who each of them is
    expect(both('杜若', ['沈舟', '魏青', '陸平', '韓松'], '來的是大公子沈舟之妻魏青、二公子陸平之妻杜若、三公子韓松之妻蘇雪，都坐下了。', '杜若道：「好。」')[0]).toContain('二公子陸平之妻杜若')
    expect(both('杜若', ['沈舟', '魏青'], '杜若救了一個落水的孩子，把他送回家去。', '員外有三個女兒，大小姐名沈舟，許與城東蔡家；二小姐名杜若，許與城西譚家；三小姐名魏青。')[0]).toContain('許與城西譚家')
  })

  it('is what they say of themselves, or whom they are spoken to as', () => {
    expect(both('杜若', ['沈舟'], '杜若道：「今日天氣好。」', '杜若道：「我是湖州人，在城裏開個書店。」沈舟點頭。')[0]).toContain('我是湖州人')
    expect(both('杜若', ['沈舟'], '杜若道：「今日天氣好。」', '沈舟對杜若道：「賢侄先坐，我去去就來。」')[0]).toContain('賢侄先坐')
  })

  it('of the last time is the one of that scene that says most, where they were there themselves', () => {
    const last = both('杜若', ['沈舟', '魏青', '陸平', '韓松'], '杜若是城裏的郎中。', '杜若笑道：「好。」杜若背著藥箱，連夜進山去救那個孩子。杜若笑道：「走罷。」', '杜若救了一個落水的孩子，把他送回家去。', '雨'.repeat(200) + '杜若對沈舟說起他的父親，說了一夜。', '杜若笑道：「好。」杜若把賣田的銀子都給了弟弟，自己回山裏去了。杜若笑道：「走罷。」', '席上有沈舟、魏青、杜若、陸平、韓松。沈舟道：「杜若怎麼還不來？」', '雨'.repeat(500))[1]
    expect(last).toContain('賣田的銀子')
  })

  it('of the last time is not the one the card has already', () => {
    const [told, last] = both('杜若', ['沈舟'], '杜若笑了。杜若笑了。', '沈舟請了杜若來。杜若是城裏的郎中，今年五十歲。杜若笑了。', '雨'.repeat(500))
    expect(told).toContain('杜若是城裏的郎中')
    expect(last).toBeUndefined()
  })

  it('is taken from a file with its lines cut short as from any other', () => {
    const lines = ['那一年的冬天特別冷，鎮上的人都躲在家裡不肯出門，只有河邊的小酒店還開著，掌櫃的有個女', '兒，名叫春桃，今年十七歲，店裡總是坐滿了人。', '春桃笑道：「坐。」']
    const sections = story(lines.join('\n'))
    const [{ text, name }] = new People(sections, { names: names('春桃') }).card('春桃', end(sections)).told
    expect(text).toBe(lines[0] + lines[1])
    expect(text.slice(name[0], name[0] + name[1])).toBe('春桃')
  })
})

describe('what a card tells of somebody', () => {
  const SNOW = '\n' + '雪下了一夜。'.repeat(300)
  const PAGES = ['杜若是城裏的郎中，今年五十歲。沈舟笑了。', '杜若背著藥箱，連夜進山去救那個落水的孩子。', '沈舟道：「杜若，許久不見。」', '杜若把賣田的銀子都給了弟弟，自己回鄉下去了。', '席上有沈舟、杜若、魏青。', '杜若笑了。']
  const cardOf = (...texts: string[]): { told: string[]; last?: string } => {
    const sections = story(...texts)
    const { told, last } = new People(sections, { names: names('杜若', '沈舟', '魏青') }).card('杜若', end(sections))
    return { told: told.map(({ text }) => text), last: last?.text }
  }

  it('is up to three passages, who they are and then what they did, from one scene and another', () => {
    const { told } = cardOf(...PAGES.map((page) => page + SNOW))
    expect(told).toHaveLength(3)
    expect(told[0]).toContain('杜若是城裏的郎中')
    expect(told.slice(1).sort()).toEqual([expect.stringContaining('把賣田的銀子都給了弟弟'), expect.stringContaining('連夜進山去救')].sort())
    // (and not where somebody else thinks of them, when there is enough to choose from)
    const often = cardOf(PAGES[0] + SNOW, '沈舟想起杜若，一夜沒有睡，第二天把田都賣了。' + SNOW, ...Array.from({ length: 12 }, () => '杜若笑了。' + SNOW))
    expect(often.told.join()).not.toContain('沈舟想起杜若')
  })

  it('is not the same words again', () => {
    const [who, deed] = PAGES
    expect(cardOf(who + SNOW, deed + SNOW, deed + SNOW, deed + SNOW).told).toHaveLength(2)
    expect(cardOf(who + SNOW, ...Array.from({ length: 6 }, () => deed + SNOW)).told).toHaveLength(2)
    // (a book with a chapter in it twice says who they are twice)
    const twice = '老魏的女婿，姓杜，名叫杜若，是城裏的郎中，今年五十歲。'
    expect(cardOf(twice + SNOW, twice + SNOW, ...Array.from({ length: 4 }, () => '杜若笑了。' + SNOW)).told.filter((text) => text.includes('女婿'))).toHaveLength(1)
    // (what comes right after is told all the same)
    expect(cardOf('老魏的女婿杜若在城裏當差，今年五十歲。杜若走了。' + deed + SNOW, '杜若笑了。' + SNOW).told.join()).toContain('連夜進山')
  })

  it('has their last scene besides, when none of them is of it', () => {
    const late = '杜若送來一封信。' + SNOW
    expect(cardOf(...PAGES.map((page) => page + SNOW), late).last).toBe('杜若送來一封信。')
    expect(cardOf(...PAGES.slice(0, 4).map((page) => page + SNOW)).last).toBeUndefined()
    // (and not what it has already, where a chapter is in the book twice)
    const again = cardOf(...[0, 1, 3].map((i) => PAGES[i] + '\n杜若笑了。杜若笑了。' + SNOW), ...Array.from({ length: 9 }, () => '杜若笑了。' + SNOW), PAGES[1] + '\n杜若送來一封信。' + SNOW)
    expect(again.told.join()).toContain('連夜進山')
    expect(again.last).toBe('杜若送來一封信。')
  })

  it('is all four of somebody named four times, or three where they are long', () => {
    const pages = PAGES.slice(0, 4)
    expect(cardOf(...pages).told).toHaveLength(4)
    const { told, last } = cardOf(...pages.map((page) => page + '河水漲了三尺，擺渡的人都回家去了，岸上一個人也沒有，' + '只聽見風聲，'.repeat(9) + '天慢慢地黑了。'))
    expect(told).toHaveLength(3)
    expect(told.join()).not.toContain('許久不見')
    expect(last).toBeUndefined()
  })

  it('is rather little than nothing of somebody met a few times, and never a call', () => {
    const pages = ['杜若是城裏的郎中。', '沈舟道：「杜若！」', '沈舟道：「請杜若來。」', '沈舟說道：「昨天夜裏杜若把田都賣了，連夜進山去了。」', '杜若笑了。']
    const { told } = cardOf(...pages.map((page) => page + SNOW))
    expect(told.join()).toContain('杜若把田都賣了')
    expect(told.join()).not.toContain('「杜若！」')
  })

  it('is all there is of somebody named three times or less, with the scene round it', () => {
    const scene = '河水漲了三尺。擺渡的人都回家去了。沈舟站在岸上，等了半天。杜若來了。沈舟問他吃過飯沒有。他搖了搖頭，在石頭上坐下。天慢慢黑了。遠處有人唱歌。'
    const { told, last } = cardOf(SNOW + scene + '雪下了一夜。', SNOW + '杜若走了。杜若沒有回頭。' + SNOW)
    expect(told).toHaveLength(2)
    expect(last).toBeUndefined()
    const [one, two] = told[0].includes('沈舟') ? told : [told[1], told[0]]
    expect(one).toContain('沈舟站在岸上，等了半天。杜若來了。沈舟問他吃過飯沒有。他搖了搖頭')
    expect(two).toContain('杜若走了。杜若沒有回頭。')
    for (const text of told) {
      expect(text.length).toBeGreaterThanOrEqual(60)
      expect(text.length).toBeLessThanOrEqual(120)
    }
    // (twice in one sentence too long to be quoted: no words twice)
    const servants = '跟去的是門上的家人杜若，簽押的家人沈舟，料理家務的家人老魏，還有他們各家的兒子，大小跟班的三四個人，外薦的長隨兩三個人，以至廚子、火夫等，一共二十多人，都跟了老爺去，各人收拾行李，又僱了車輛牲口，內中杜若最老成，老爺叫他管賬。'
    const [first, second] = cardOf(servants).told.sort((a, b) => servants.indexOf(a) - servants.indexOf(b))
    expect(servants.indexOf(second)).toBeGreaterThanOrEqual(first.length)
    // (lines of a book with many of them, up to the heading before)
    expect(cardOf('第一章　歸來\n「你是誰？」\n「我是杜若。」\n沒有人說話。\n第二章　雨\n沈舟走了。').told).toEqual(['「你是誰？」「我是杜若。」沒有人說話。'])
    expect(cardOf('杜若走了。\n雨夜\n沈舟笑了。').told).toEqual(['杜若走了。'])
  })
})

describe('every place somebody is named at', () => {
  const sections = story('杜若來了。沈舟笑道：「杜若，請坐。」', '杜若坐下。\n沈舟走了。\n杜若也走了。', '雨下了一夜。杜若沒有回來。沈舟問起杜若。')
  const people = new People(sections, { names: names('杜若', '沈舟') })
  const at = (until: Place, skip = 0, count = 99): string[] => people.places('杜若', until, skip, count).map(({ text }) => text)

  it('is there, the latest first, and no words twice', () => {
    const all = at(end(sections))
    expect(all[0]).toContain('沈舟問起杜若')
    expect(all.at(-1)).toContain('杜若來了')
    for (const words of ['沈舟問起杜若', '杜若沒有回來', '杜若也走了', '杜若坐下', '杜若，請坐', '杜若來了']) expect(all.filter((text) => text.includes(words))).toHaveLength(1)
    const places = people.places('杜若', end(sections), 0, 99).map(({ place }) => place.chapter * 1000 + place.at)
    expect(places).toEqual([...places].sort((a, b) => b - a))
  })

  it('comes a few at a time, and only those before the page', () => {
    const all = at(end(sections))
    expect([...at(end(sections), 0, 2), ...at(end(sections), 2, 2), ...at(end(sections), 4)]).toEqual(all)
    expect(at(end(sections), all.length)).toEqual([])
    expect(at({ chapter: 1, at: 0 }).join()).not.toContain('坐下')
    expect(at({ chapter: 0, at: 0 })).toEqual([])
    expect(people.places('雨下', end(sections), 0, 9)).toHaveLength(1)
    // (each name has its own, and each page)
    expect(people.places('沈舟', end(sections), 0, 9)[0].text).toContain('沈舟問起杜若')
    expect(at(end(sections), 0, 1)).toEqual(all.slice(0, 1))
    expect(at({ chapter: 2, at: 13 })).toEqual(all.slice(1))
    // (twice in one sentence is one place)
    const once = story('杜若走到門口，回頭又叫了杜若的弟弟一聲。')
    expect(new People(once, { names: names('杜若') }).places('杜若', end(once), 0, 9)).toHaveLength(1)
  })
})

describe('whose name it is', () => {
  /** What the card of a name says somebody is called as well, at the end of a text. */
  const also = (name: string, others: string[], ...texts: string[]): string[] => {
    const sections = story(...texts)
    return new People(sections, { names: names(name, ...others) }).card(name, end(sections)).also
  }

  it('one person has a shorter name and a longer one', () => {
    const sections = story('史湘雲來了。', '湘雲笑道：「好。」湘雲坐下。')
    const people = new People(sections, { names: names('史湘雲', '湘雲') })
    expect(people.met(end(sections))).toEqual([{ name: '湘雲', times: 3, first: { chapter: 0, at: 0 } }])
    expect(people.card('湘雲', end(sections)).also).toEqual(['史湘雲'])
    expect(people.card('史湘雲', end(sections))).toMatchObject({ also: ['湘雲'], times: 3 })
    // ...which the text hasn't told yet
    expect(people.card('湘雲', { chapter: 0, at: 0 })).toEqual({ name: '湘雲', also: [], times: 0, told: [], with: [] })
  })

  it('two have one given name: it is the one told of most, by either name', () => {
    const sections = story('賈寶玉進來。寶玉笑道：「好。」寶玉坐下。寶玉去了。', '甄寶玉進來。甄寶玉笑道：「好。」甄寶玉坐下。')
    const people = new People(sections, { names: names('賈寶玉', '甄寶玉', '寶玉') })
    expect(people.card('寶玉', end(sections))).toMatchObject({ also: ['賈寶玉'], times: 4 })
    expect(people.card('甄寶玉', end(sections))).toMatchObject({ also: [], times: 3 })
    expect(people.met(end(sections)).map(({ name }) => name)).toEqual(['寶玉', '甄寶玉'])
  })

  it('two have one foreign name: it is nobody’s in particular, unless one of them is hardly told of', () => {
    const page = '約翰・哈特利進來了。約翰・史密斯坐下。約翰笑道：「早。」'
    expect(also('約翰', ['約翰・哈特利', '約翰・史密斯'], page + page)).toEqual([])
    expect(also('約翰', ['約翰・哈特利', '約翰・史密斯'], page + '約翰坐下。約翰・哈特利走了。'.repeat(3))).toEqual(['約翰・哈特利'])
    expect(also('班納特', ['班納特先生', '伊莉莎白・班納特'], '班納特先生走了。伊莉莎白・班納特笑了。班納特笑道：「好。」')).toEqual([])
  })

  it('another name is theirs once the text has said so', () => {
    const sections = story('孔明出來迎接。孔明笑道：「請。」', '此人覆姓諸葛，名亮，字孔明，道號臥龍先生。諸葛亮拱手。', '關羽，字雲長，河東人也。雲長大喜。張遼拜見雲長。')
    const people = new People(sections, { names: names('孔明', '諸葛亮', '關羽', '雲長', '張遼') })
    const said = sections[1].text.indexOf('，道號')
    expect(people.card('孔明', { chapter: 1, at: said - 2 }).also).toEqual([])
    expect(people.card('孔明', { chapter: 1, at: said + 1 })).toMatchObject({ also: ['諸葛亮'], times: 4 })
    expect(people.card('雲長', end(sections)).also).toEqual(['關羽'])
    expect(people.card('張遼', end(sections)).also).toEqual([])
  })

  it('parts of a foreign name are theirs, and the name with a title; a wife and a sister are others', () => {
    const sections = story('哈利・波特進來了。哈利說：「早。」達西先生走了。達西笑道：「好。」達西小姐來了。達西太太坐下。')
    const people = new People(sections, { names: names('哈利・波特', '哈利', '達西先生', '達西', '達西小姐', '達西太太') })
    expect(people.card('哈利', end(sections)).also).toEqual(['哈利・波特'])
    expect(people.card('達西', end(sections)).also).toEqual(['達西先生'])
    expect(also('達西', ['達西小姐'], '達西小姐來了。達西笑道：「好。」')).toEqual([])
  })

  it('a name that is a word as well is nobody until it is somebody', () => {
    const sections = story('今宵紅燈帳底臥鴛鴦。', '賈母的丫頭鴛鴦進來了。鴛鴦笑道：「好。」')
    const { first, times } = new People(sections, { names: names('鴛鴦', '賈母') }).card('鴛鴦', end(sections))
    expect(times).toBe(2)
    expect(first!.chapter).toBe(1)
    // ...and in a verse any name without a family name may be a thing
    const verse = story('霽月難逢，彩雲易散。心比天高，身為下賤。', '彩雲走進來，彩霞也跟在後面。')
    expect(new People(verse, { names: names('彩雲', '彩霞') }).card('彩雲', end(verse))).toMatchObject({ times: 1, first: { chapter: 1, at: 0 } })
  })

  it('what others call them to their face is theirs, where nobody else can be meant', () => {
    const talk = (called: string, name: string): string => `沈舟道：「${called}請坐。」${name}坐下。沈舟又道：「${called}吃茶。」${name}接過茶來。沈舟道：「${called}幾時動身？」${name}道：「明日。」`
    const sections = story(talk('杜先生', '杜若'), '魏青，號補山，是個畫師。' + talk('補翁', '魏青'))
    const people = new People(sections, { names: names('杜先生', '杜若', '補翁', '魏青', '沈舟') })
    expect(people.card('杜先生', end(sections)).also).toEqual(['杜若'])
    expect(people.card('補翁', end(sections)).also).toEqual(['魏青'])
    // not before it has been said twice, nor where there are two of the family, or with that letter
    expect(people.card('杜先生', { chapter: 0, at: 20 }).also).toEqual([])
    expect(also('杜先生', ['杜若', '杜衡'], talk('杜先生', '杜若').replaceAll('沈舟', '杜衡'))).toEqual([])
    expect(also('杜先生', ['杜若', '杜老爺'], talk('杜先生', '杜若') + '沈舟道：「杜先生慢走。」杜若和杜老爺一齊出來。')).toEqual([])
    expect(also('補翁', ['魏青', '林補'], '魏青，號補山，是個畫師。林補進來。' + talk('補翁', '魏青'))).toEqual([])
    // and not where the story itself calls them so: there it is somebody
    expect(also('杜先生', ['杜若'], '杜先生進來了，杜若跟在後面。杜先生坐下，杜若站著。杜先生笑道：「好。」')).toEqual([])
    // nor where they aren't there when it is said, or another is there more often
    expect(also('杜先生', ['杜若', '沈舟'], '杜若走了。', '雨'.repeat(300) + '沈舟道：「杜先生幾時來的？」魏青道：「杜先生早來了。」沈舟道：「請杜先生出來。」')).toEqual([])
  })

  it('one who may be himself is no company', () => {
    const company = (...texts: string[]): string[] => {
      const sections = story(...texts)
      return new People(sections, { names: names('杜先生', '杜若', '沈舟') }).card('杜先生', end(sections)).with
    }
    const page = '沈舟道：「杜先生請坐。」杜若坐下。'
    // (the story itself says 杜先生 once: too little to join them, and too little to tell them apart)
    expect(company(page, page, page, '杜先生走了。')).toEqual(['沈舟'])
    expect(company(page, page, page, '杜先生和杜若都走了。').sort()).toEqual(['杜若', '沈舟'].sort())
  })

  it('what somebody calls another is not the one who says it', () => {
    expect(also('寶姐姐', ['寶玉'], '寶玉道：「寶姐姐在家作什麼呢？」' + '雨'.repeat(160) + '寶玉笑道：「寶姐姐也來了？」')).toEqual([])
    expect(also('王老爺', ['王胡子'], '王胡子道：「王老爺請坐。」眾人坐下。王胡子道：「王老爺請茶。」王胡子道：「王老爺慢走。」')).toEqual([])
    // (nor is it clear whose words they are, or whether 杜若 is the one called)
    expect(also('杜先生', ['杜若', '沈舟'], ('杜若坐下，沈舟道：「杜先生請。」' + '雨'.repeat(200)).repeat(3))).toEqual([])
    // (and where the words come first)
    expect(also('王老爺', ['王胡子'], '「王老爺請坐。」王胡子說。眾人坐下。「王老爺請茶。」王胡子說。眾人笑了。「王老爺慢走。」王胡子說。')).toEqual([])
  })

  it('a wife, a father and a son are others, whoever is there', () => {
    const talk = (called: string): string => `沈舟道：「${called}請坐。」杜若坐下。沈舟又道：「${called}吃茶。」杜若接過茶來。`.repeat(2)
    for (const other of ['杜太太', '杜夫人', '杜太公', '杜小姐', '杜氏', '杜老太爺']) expect(also(other, ['杜若', '沈舟'], talk(other))).toEqual([])
    expect(also('劉太公', ['太公'], '史家莊的太公留他住下。太公道：「好。」', '雨'.repeat(300), '桃花村的劉太公迎了出來。劉太公道：「請。」')).toEqual([])
  })

  it('the sixth of one family is not the sixth of another', () => {
    expect(also('老六', ['方老六'], '楊家的老六走進來。老六笑道：「好。」', '方老六是典當鋪的朝奉。方老六道：「請。」')).toEqual([])
  })

  it('a place among brothers is one person’s, and so is a girl of a family with one', () => {
    expect(also('杜九公', ['杜九太爺'], '杜九公笑了。沈舟道：「杜九太爺在家麼？」杜九公出來。沈舟道：「杜九太爺請。」杜九公坐下。')).toEqual(['杜九太爺'])
    expect(also('杜九公', ['杜八太爺'], '杜九公笑了。沈舟道：「杜八太爺在家麼？」杜九公出來。沈舟道：「杜八太爺請。」杜九公坐下。')).toEqual([])
    const page = '玉蘭姑娘是杜家的獨女，杜玉蘭今年十六歲。杜姑娘低了頭，杜玉蘭卻不說話。沈舟道：「杜姑娘請坐。」杜玉蘭坐下。'
    expect(also('杜玉蘭', ['玉蘭姑娘', '杜姑娘'], page).sort()).toEqual(['杜姑娘', '玉蘭姑娘'].sort())
    expect(also('杜玉蘭', ['杜姑娘'], page)).toEqual([])
  })

  it('a name of their own goes with the family name as well', () => {
    const sections = story('那少年道：「小子叫杜衡，號若川。」眾人點頭。杜若川坐下。杜若川笑了。')
    const people = new People(sections, { names: names('杜衡', '杜若川') })
    expect(people.card('杜若川', end(sections)).also).toEqual(['杜衡'])
    expect(people.card('杜若川', { chapter: 0, at: 12 }).also).toEqual([])
    // (whatever the family)
    const other = story('那先生道：「賤姓遲，名均，字衡山。」眾人點頭。遲衡山坐下。')
    expect(new People(other, { names: names('遲均', '遲衡山') }).card('遲衡山', end(other)).also).toEqual(['遲均'])
    // and a name that could be a word is somebody's from where the book says so
    const word = story('東造道：「這是舍弟，號子平。」子平坐下。')
    expect(new People(word, { names: names('子平') }).card('子平', end(word)).told[0].text).toContain('這是舍弟')
  })

  it('the one of most is not the one seen first', () => {
    const sections = story('甄寶玉進來。賈寶玉笑道：「好。」賈寶玉坐下。寶玉去了。寶玉又來了。')
    const people = new People(sections, { names: names('賈寶玉', '甄寶玉', '寶玉') })
    expect(people.card('寶玉', end(sections)).also).toEqual(['賈寶玉'])
    expect(people.card('甄寶玉', end(sections))).toMatchObject({ also: [], times: 1 })
  })

  it('the reader says what is no name, and takes it back', () => {
    const sections = story('操大怒。操大喜。曹操笑道：「好。」曹操坐下。')
    const people = new People(sections, { names: names('操大', '曹操'), exclude: ['操大'] })
    expect(people.mentions(0).map(({ name }) => name)).toEqual(['曹操', '曹操'])
    expect(people.met(end(sections)).map(({ name }) => name)).toEqual(['曹操'])
    people.exclude([])
    expect(people.met(end(sections)).map(({ name }) => name)).toEqual(['操大', '曹操'])
    // (and the places already asked for are looked for again)
    const kept = story('林凡笑了。老林凡坐下。林凡走了。')
    const two = new People(kept, { names: names('林凡', '老林凡') })
    expect(two.places('林凡', end(kept), 0, 9)).toHaveLength(2)
    two.exclude(['老林凡'])
    expect(two.places('林凡', end(kept), 0, 9)).toHaveLength(3)
  })

  it('any words can be asked about', () => {
    const sections = book(WEB_NOVEL)
    const people = new People(sections)
    expect(people.names.has('天劍宗')).toBe(false)
    expect(people.card('天劍宗', end(sections))).toMatchObject({ name: '天劍宗', also: [], times: 2, with: [] })
    expect(people.card('天劍宗', end(sections)).told.map(({ text }) => text)).toContainEqual(expect.stringContaining('天劍宗宗主的關門弟子'))
    expect(people.card('沒有這個人', end(sections))).toEqual({ name: '沒有這個人', also: [], times: 0, told: [], with: [] })
    expect(people.card('', end(sections)).times).toBe(0)
  })
})

describe('a place in the book', () => {
  const PAGE = '林凡走進來，手裡提著蘇雪的頭。眾人都嚇得不敢出聲。'
  const people = (sections: SectionText[]): People => new People(sections, { names: new Map([['林凡', 1], ['蘇雪', 90]]) })

  it('is as far as a sentence is quoted', () => {
    const sections = story('蘇雪笑了。', PAGE)
    const until = { chapter: 1, at: PAGE.indexOf('手裡') }
    expect(people(sections).card('林凡', until).told[0].text).toBe('林凡走進來，')
    expect(people(sections).card('走進來', until).told[0].text).toBe('林凡走進來，')
  })

  // (the place may be in the middle of a name, which is none there yet)
  it('is as far as anything is read, at every letter of a page', () => {
    const pages = [
      book(WEB_NOVEL),
      story('林凡走進來，把濕透的雨傘放在門口，又低頭看了看自己的鞋。蘇雪笑了。'),
      // (the second tells as much as the first, and more with somebody else in it)
      story('林凡賣了三畝田，又把一匹馬送給了老魏。', '林凡賣了三畝田，又把一匹馬送給了葉清璇。'),
      story('林凡從房裏走出來。他是城裏的郎中，身高八尺，今年五十歲。'),
      // (they are one till they speak to each other)
      story('杜九公笑了。林凡道：「杜九太爺在家麼？」杜九公出來。林凡道：「杜九太爺請。」杜九公道：「好。」杜九太爺道：「請坐。」')
    ]
    for (const sections of pages) {
      const people = new People(sections, { names: names('林凡', '林浩', '林震天', '蘇雪', '葉清璇', '杜九公', '杜九太爺') })
      const { chapter, at: last } = end(sections)
      for (let at = 0; at <= last; at++) {
        const until = { chapter, at }
        const cut = new People(cutAt(sections, until), { names: people.names })
        for (const name of ['林凡', '林浩', '天劍宗', '杜九公']) {
          expect(cut.card(name, until)).toEqual(people.card(name, until))
          expect(cut.places(name, until, 0, 9)).toEqual(people.places(name, until, 0, 9))
        }
      }
    }
  })

  it('is as far as anybody is counted, whoever the book has most of', () => {
    const sections = story('林凡笑了。林凡坐下。林凡走了。蘇雪笑了。蘇雪坐下。' + PAGE)
    expect(people(sections).met(end(sections)).map(({ name, times }) => [name, times])).toEqual([['林凡', 4], ['蘇雪', 3]])
  })

  it('has the last time somebody was met before the page it is on', () => {
    const page = '天黑了，雨下個不停。'.repeat(39)
    const sections = story('林凡是蘇家的管家。', '林凡笑了。', '林凡賣了三畝田，替蘇雪還了債。', '林凡背著藥箱，連夜進山去救人。', '林凡送來一封信。', `${page}林凡打開了門。`)
    expect(people(sections).card('林凡', end(sections)).last!.text).toBe('林凡送來一封信。')
    expect(people(sections).card('林凡', { chapter: 5, at: 0 }).last!.text).toBe('林凡送來一封信。')
  })
})

describe('what is quoted', () => {
  const quoted = (text: string, words: string): Quote | undefined => {
    const sections = story(text)
    return new People(sections, { names: names('林凡') }).card(words, end(sections)).told[0]
  }

  it('has all of the words asked about, and the mark on them', () => {
    const text = '他是一個很好的人，' + '我們都喜歡他，'.repeat(40) + '好。'
    for (const words of ['我們都喜歡他，'.repeat(6), '我們都喜歡他，'.repeat(30), text.slice(0, 53)]) {
      const { text, name } = quoted('他是一個很好的人，' + '我們都喜歡他，'.repeat(40) + '好。', words)!
      expect(text.slice(name[0], name[0] + name[1])).toBe(words)
    }
    const { text: two, name } = quoted('林凡來了。\n蘇雪走了。', '來了。\n蘇雪')!
    expect(two.slice(name[0], name[0] + name[1])).toBe('來了。蘇雪')
  })

  it('is of a sensible length where nothing ends a sentence, and has no half letters', () => {
    for (const filling of ['甲', '𠮷', '😀']) {
      for (const odd of ['', '乙']) {
        const { text } = quoted(filling.repeat(500) + odd + '林凡' + odd + filling.repeat(500), '林凡')!
        expect(text.length).toBeLessThan(160)
        expect(text.length).toBeGreaterThan(80)
        expect(text.isWellFormed()).toBe(true)
      }
    }
  })

  it('is never empty', () => {
    for (const words of ['\n', '\ud842', '\udfb7']) expect(quoted('𠮷林凡來了。\n好。', words)).toBeUndefined()
  })
})

describe('what is not the story', () => {
  const PREFACE: SectionText = { text: '導讀：林凡最後死在蘇雪手裡。林凡，字長青。林凡是蘇雪的殺父仇人。', kind: 'other', headings: [] }

  it('is not quoted or counted, and makes nobody of two names one person', () => {
    const sections: SectionText[] = [PREFACE, { text: '林凡之死\n第一章蘇雪殺林凡\n林凡走進來。蘇雪笑了。長青坐下。', kind: 'story', headings: [[0, 4]] }]
    const people = new People(sections, { names: names('林凡', '蘇雪', '長青') })
    const card = people.card('林凡', end(sections))
    expect(card).toMatchObject({ also: [], times: 1, with: ['蘇雪', '長青'], told: [{ text: '林凡走進來。蘇雪笑了。長青坐下。' }] })
    expect(people.met(end(sections))).toEqual([])
    // (a name there can be pressed all the same)
    expect(people.mentions(0).filter(({ name }) => name === '林凡')).toHaveLength(3)
    expect(people.mentions(1).filter(({ name }) => name === '林凡')).toHaveLength(3)
    // no name is taken from there
    expect(new People([PREFACE]).names.size).toBe(0)
  })

  it('a heading and the story in one line are told apart', () => {
    const sections = story('第三回賈雨村夤緣復舊職林黛玉拋父進京都卻說雨村忙回頭看時，不是別人，乃是林黛玉。且聽下回分解。第四回林黛玉進府')
    const card = new People(sections, { names: names('林黛玉', '雨村') }).card('林黛玉', end(sections))
    expect(card).toMatchObject({ times: 1, told: [{ text: '卻說雨村忙回頭看時，不是別人，乃是林黛玉。且聽下回分解。' }] })
    // (the 話說 of the next line begins nothing in this one)
    const next = story('第三回賈雨村夤緣復舊職，林黛玉進了榮國府，眾人都來迎接。\n話說次日起來，省過賈母。')
    expect(new People(next, { names: names('林黛玉') }).card('林黛玉', end(next)).told[0].text).toBe('林黛玉進了榮國府，眾人都來迎接。話說次日起來，省過賈母。')
  })

  it('a heading may begin with the title of the book', () => {
    const sections = story('青雲記第二回林黛玉同行說官趣趙孝廉下第受奴欺————————話說賈母一早起來，叫了林黛玉來。\n此開卷第一回也，說的是林黛玉。')
    const people = new People(sections, { names: names('林黛玉', '賈母') })
    expect(people.card('林黛玉', end(sections)).times).toBe(2)
  })

  it('a heading between two chapters in one line is none of either', () => {
    const sections = story('蘇雪走了。不知後事如何，且聽下回分解。第十八回約詩會名士攜友訪書店會林凡話說蘇雪那晚吃了酒，回來睡下。')
    const people = new People(sections, { names: names('林凡', '蘇雪') })
    expect(people.met(end(sections))).toEqual([{ name: '蘇雪', times: 2, first: { chapter: 0, at: 0 } }])
    expect(people.card('林凡', end(sections)).times).toBe(0)
    for (const { text } of people.card('蘇雪', end(sections)).told) expect(text).not.toContain('林凡')
  })

  /** Lines of a file, some of them marked as headings. */
  const marked = (...lines: (string | [heading: string])[]): SectionText[] => {
    let text = ''
    const headings: [number, number][] = []
    for (const line of lines) {
      if (text) text += '\n'
      if (typeof line !== 'string') headings.push([text.length, text.length + line[0].length])
      text += typeof line === 'string' ? line : line[0]
    }
    return [{ text, kind: 'story', headings }]
  }

  it('is what the file has marked, whatever it is and however long', () => {
    const people = '人物表\n林凡：林家的獨子，最後死在蘇雪手裡。\n蘇雪：林凡的未婚妻，殺了林凡。'
    const sections = marked(['青雲記'], '〇', ['某人著'], '〇', ['上冊'], '〇', [people], '〇', ['第一章'], '林凡走進來。')
    expect(new People(sections, { names: names('林凡', '蘇雪') }).card('林凡', end(sections))).toMatchObject({ times: 1, with: [], told: [{ text: '林凡走進來。' }] })
  })

  it('ends a sentence before it and begins one after it', () => {
    const long = '那一天的黃昏林凡獨自一個人沿著河邊的小路慢慢地走回鎮上去心裡想著很多事情'
    const sections = marked(long, ['蘇雪之死'], '第二天下雨。')
    for (const words of ['林凡', '黃昏']) expect(new People(sections, { names: names('林凡', '蘇雪') }).card(words, end(sections)).told[0].text).toBe(long)
    const before: SectionText[] = [{ text: '蘇雪之死林凡坐下，很累。', kind: 'story', headings: [[0, 4]] }]
    expect(new People(before, { names: names('林凡', '蘇雪') }).card('林凡', end(before)).told[0].text).toBe('林凡坐下，很累。')
    const inside: SectionText[] = [{ text: '林凡走了進來。蘇雪之死林凡坐下，很累，什麼話也不想說，就這樣過了一夜。', kind: 'story', headings: [[7, 11]] }]
    const card = new People(inside, { names: names('林凡', '蘇雪') }).card('林凡', end(inside))
    expect(card).toMatchObject({ times: 2, with: [] })
    for (const { text } of card.told) expect(text).not.toContain('蘇雪之死')
  })

  it('is no place to quote any words from, or to count a name in', () => {
    const sections: SectionText[] = [{ text: '導讀：這把長劍最後斷了。', kind: 'other', headings: [] }, ...marked(['長劍之謎林凡的死'], '林凡拿起長劍。')]
    const people = new People(sections, { names: names('林凡') })
    expect(people.card('長劍', end(sections))).toMatchObject({ times: 1, told: [{ text: '林凡拿起長劍。' }] })
    expect(people.card('林凡', end(sections))).toMatchObject({ times: 1, told: [{ text: '林凡拿起長劍。' }] })
  })
})

describe('the classics', () => {
  let dream: { sections: SectionText[]; people: People }
  let west: { sections: SectionText[]; people: People }
  beforeAll(async () => {
    const [one, two] = [hongloumeng(), await xiyouji()]
    dream = { sections: one, people: new People(one) }
    west = { sections: two, people: new People(two) }
  })

  it('tell who somebody is in their own words', () => {
    const at = placeAt(dream.sections, 0.06)
    const card = dream.people.card('賈蓉', at)
    expect(card.told[0].text).toContain('今年才十六歲，名叫賈蓉')
    const late = end(dream.sections)
    expect(dream.people.card('湘云', late).also).toContain('史湘云')
    expect(dream.people.card('寶玉', late).also).toEqual(['賈寶玉'])
    expect(dream.people.card('甄寶玉', late).also).toEqual([])
    expect(dream.people.card('寶釵', late).also).toEqual(['薛寶釵'])
    expect(west.people.card('行者', end(west.sections)).also).toContain('孫行者')
  })

  it('are quoted as they are written, with the name where it is said to be', () => {
    for (const { sections, people } of [dream, west]) {
      const until = placeAt(sections, 0.5)
      for (const { name } of people.met(until).slice(0, 80)) {
        const card = people.card(name, until)
        expect(card.told.length).toBeGreaterThan(0)
        expect(card.told.length).toBeLessThan(card.times === 4 ? 5 : 4)
        for (const quote of [...card.told, ...(card.last ? [card.last] : []), ...people.places(name, until, 0, 5)]) {
          const { text, name: where, place } = quote
          const written = sections[place.chapter].text
          expect(written.replaceAll('\n', '')).toContain(text)
          expect(written.startsWith(text.slice(where[0], where[0] + where[1]), place.at)).toBe(true)
          expect(text.length).toBeLessThan(260)
        }
      }
    }
  })

  // the same answers as if the book ended there: nothing after a place is ever told
  it('tell nothing of what comes after', () => {
    for (const { sections, people } of [dream, west]) {
      for (const share of [0.004, 0.02, 0.055, 0.13, 0.31, 0.52, 0.77, 0.96]) {
        let until = placeAt(sections, share)
        // now any letter, now a name that is pressed
        const pressed = people.mentions(until.chapter).find(({ at }) => at >= until.at)
        if (share > 0.1 && pressed) until = { chapter: pressed.chapter, at: pressed.at + (share > 0.5 ? 1 : 0) }
        // (what are names is known of the whole book, and nothing else is: not how often they are in it)
        const cut = new People(cutAt(sections, until), { names: names(...[...people.names.keys()].sort()) })
        const met = people.met(until)
        expect(cut.met(until)).toEqual(met)
        for (const name of new Set([...met.map(({ name }) => name), ...(pressed ? [pressed.name] : []), '太太'])) expect(cut.card(name, until)).toEqual(people.card(name, until))
      }
    }
  })
})

describe('a text made to keep it busy', () => {
  const LENGTH = 200_000
  const cpu = (work: () => void): number => {
    const from = process.cpuUsage()
    work()
    return workSince(from)
  }

  it.each(['」趙' + '忙笑'.repeat(2000), '。趙' + '笑忙笑'.repeat(50), '姓姓', '。王王王王', '趙', '」', '姓趙，名', '姓林名凡字林凡，', '哈利・', '克・斯', '「林凡，', '林凡說：「', '林凡。他是', '林凡笑道：「好。」姓林名凡，', '第一回', '林凡\n', '林凡、王平、李四'])('%.12s…', (unit) => {
    const sections = story(unit.repeat(Math.ceil(LENGTH / unit.length)).slice(0, LENGTH))
    let people!: People
    expect(cpu(() => (people = new People(sections)))).toBeLessThan(2000)
    const name = [...people.names.keys()][0] ?? '林凡'
    expect(cpu(() => people.card(name, end(sections)))).toBeLessThan(2000)
    expect(cpu(() => people.met(end(sections)))).toBeLessThan(2000)
  })

  it.each([
    ['lines that are all headings', (i: number) => `林凡${i % 7}`, '\n'],
    ['headings in one line', () => '林凡笑。林凡笑。', '']
  ])('%s', (_, unit, between) => {
    const headings: [number, number][] = []
    let text = ''
    for (let i = 0; text.length < LENGTH; i++) {
      const line = unit(i)
      headings.push([text.length, text.length + line.length - (between ? 0 : 4)])
      text += line + between
    }
    const sections: SectionText[] = [{ text, kind: 'story', headings }]
    let people!: People
    expect(cpu(() => (people = new People(sections, { names: names('林凡') })))).toBeLessThan(2000)
    for (const words of ['林凡', '笑。']) expect(cpu(() => people.card(words, end(sections)))).toBeLessThan(2000)
    expect(cpu(() => people.met(end(sections)))).toBeLessThan(2000)
  })

  it('the places of a name between lone marks, in a line of a million letters', () => {
    const sections = story('”林凡笑。'.repeat(LENGTH))
    const people = new People(sections, { names: names('林凡') })
    expect(people.places('林凡', end(sections), 0, 1)).toHaveLength(1)
    expect(cpu(() => expect(people.places('林凡', end(sections), 1, 2000)).toHaveLength(2000))).toBeLessThan(1000)
  })

  it('a page of places after thousands of others, which are not looked for again', () => {
    const sections = story('林凡笑。'.repeat(20_000))
    const people = new People(sections, { names: names('林凡') })
    const first = cpu(() => people.places('林凡', end(sections), 9000, 20))
    expect(cpu(() => people.places('林凡', end(sections), 9020, 20))).toBeLessThan(Math.max(50, first / 4))
    expect(people.places('林凡', end(sections), 9019, 2)).toEqual([...people.places('林凡', end(sections), 9019, 1), ...people.places('林凡', end(sections), 9020, 1)])
  })

  it('a hundred thousand names in one line', () => {
    const sections = story('林凡笑。'.repeat(150_000) + '姓林名凡，笑。')
    expect(new People(sections, { names: names('林凡') }).mentions(0)).toHaveLength(150_001)
  })

  it('many names at once', () => {
    const some = Array.from({ length: 1200 }, (_, i) => `林${String.fromCharCode(0x4e00 + i * 7)}${String.fromCharCode(0x5e00 + i * 3)}`)
    const sections = story(Array.from({ length: 24_000 }, (_, i) => `${some[i % some.length]}笑道：「好。」`).join(''))
    let people!: People
    expect(cpu(() => (people = new People(sections)))).toBeLessThan(2000)
    expect(people.names.size).toBeGreaterThan(900)
    expect(cpu(() => people.card([...people.names.keys()][0], end(sections)))).toBeLessThan(2000)
  })
})
