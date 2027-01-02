// Which names are one person's, by what the story has told so far. Two people on one card mislead,
// and two cards for one person only cost a second press: so names are joined when the text leaves no
// doubt, and are left apart everywhere else. There are three ways:
//
// - a name is part of a longer one: 寶玉 of 賈寶玉, 哈利 of 哈利・波特, 福爾摩斯 of 福爾摩斯先生;
// - the story says so: 劉備，字玄德; 教頭林武師，名喚林沖;
// - it is what somebody is called, by a title or to their face (匡先生, 補翁), and every test agrees
//   that only one person can be meant. The story is asked each time it is said.

import { familyOf, japaneseOf, titleOf } from './names'
import { plain } from './plain'
import type { Mention } from './types'

/** Two names the text says are one person's (劉備，字玄德), known from the end of those words on. */
export interface Link {
  one: string
  other: string
}

/** The story up to a place, as it is asked here. */
export interface Story {
  mentions: readonly Mention[]
  links: readonly Link[]
  /** the text round a mention, no further than its line and the place, and where in it the mention begins */
  around(m: Mention, letters: number): { text: string; at: number }
}

/** What is known of whose names are whose. */
export interface Same {
  /** how often each name has been used */
  times: Map<string, number>
  /** a name → the names of the same person, itself among them, the most used first */
  forms(name: string): string[]
  /** whether two names may be one person's, without it being certain: 匡先生 and 匡超人, the only one of that family who is known */
  mayBeOne(name: string, other: string): boolean
}

/** Who is one person, by all that the story has told. `asked`: one that the story may not have told of yet. */
export function samePeople(story: Story, isName: (name: string) => boolean, asked?: string): Same {
  const times = new Map<string, number>()
  for (const { name } of story.mentions) times.set(name, (times.get(name) ?? 0) + 1)
  const seen = [...times.keys()]
  if (asked !== undefined && !times.has(asked)) seen.push(asked)

  const to = new Map<string, string>()
  const root = (name: string): string => {
    while (to.has(name)) name = to.get(name)!
    return name
  }
  const join = (one: string, other: string): void => {
    const [a, b] = [root(one), root(other)]
    if (a !== b) to.set(b, a)
  }

  for (const [name, short] of shorterNames(seen, story.mentions)) join(name, short)
  for (const { one, other } of story.links) if (isName(one) && isName(other)) join(one, other)
  const called = calls(seen, story, root)
  for (const { name, call, sure } of called) if (sure) join(name, call)
  const maybe = new Set(called.map(({ name, call }) => `${root(name)} ${root(call)}`))

  const groups = new Map<string, string[]>()
  for (const name of seen) {
    const group = groups.get(root(name))
    if (group) group.push(name)
    else groups.set(root(name), [name])
  }
  const used = (name: string): number => times.get(name) ?? 0
  for (const group of groups.values()) group.sort((a, b) => used(b) - used(a))
  return { times, forms: (name) => groups.get(root(name)) ?? [name], mayBeOne: (a, b) => maybe.has(`${root(a)} ${root(b)}`) || maybe.has(`${root(b)} ${root(a)}`) }
}

// ---------------------------------------------------------- part of a longer name

/** The names that are short for another of them, each with that one. */
function shorterNames(seen: readonly string[], story: readonly Mention[]): [name: string, short: string][] {
  const isSeen = new Set(seen)
  const found: [string, string][] = []
  const fulls = new Map<string, string[]>()
  const add = (short: string, name: string): void => {
    const whole = fulls.get(short)
    if (whole) whole.push(name)
    else fulls.set(short, [name])
  }
  for (const name of seen) {
    if (/[兒儿]$/.test(name) && isSeen.has(name.slice(0, -1))) found.push([name.slice(0, -1), name])
    for (const short of shorterOf(name)) if (isSeen.has(short)) add(short, name)
  }
  const meant = mostlyMeant(fulls, story)
  for (const [short, whole] of fulls) {
    const name = whole.length > 1 ? meant.get(short) : whole[0]
    if (name) found.push([name, short])
  }
  // 玉鳳姑娘 is 何玉鳳; but 達西小姐 is a sister of 達西
  const givens = new Map<string, string[]>()
  for (const name of seen) {
    const given = name.slice(familyOf(plain(name)).length)
    if (given.length > 1 && given !== name && !titleOf(plain(name))) givens.set(given, [...(givens.get(given) ?? []), name])
  }
  for (const name of seen) {
    const whole = /(?:姑娘|小姐)$/.test(name) ? givens.get(name.slice(0, -2)) : undefined
    if (whole?.length === 1) found.push([whole[0], name])
  }
  return found
}

/** The shorter names a name says by itself are the same person's: 湘云 of 史湘云, 哈利 and 波特 of 哈利・波特, 福爾摩斯 of 福爾摩斯先生. */
function shorterOf(name: string): string[] {
  const read = plain(name, true)
  if (read.includes('・')) return read.split('・').flatMap((part, i, parts) => (i && i < parts.length - 1 ? [] : [name.slice(i ? -part.length : 0, i ? undefined : part.length)]))
  const title = titleOf(read)
  // (林沖娘子 and 達西小姐 are others)
  if (title) {
    const own = name.slice(0, name.length - title.length)
    return title.length > 1 && own.length > 1 && !WOMAN.test(title) ? [own] : []
  }
  // 田中 and 美咲 of 田中美咲
  const japanese = japaneseOf(read).length
  if (japanese) return [name.slice(0, japanese), name.slice(japanese)].filter((part) => part.length > 1)
  const given = name.slice(familyOf(read).length)
  // (老六 is the sixth in any family, and not 方老六)
  return given.length > 1 && given !== name && !/^[老小阿][大二三四五六七八九十]$/.test(given) ? [given] : []
}

/**
 * Of those with one given name, the one it stands for when it stands alone: who has been told of
 * most, by either. (甄寶玉 is always called so, to tell him from 寶玉: his full name is used more.)
 * A first name or a family name from abroad is many people's, though: of 約翰・哈特利 and 約翰・史密斯,
 * one must have been told of far more, or 約翰 is nobody's name but his own.
 */
function mostlyMeant(fulls: ReadonlyMap<string, string[]>, story: readonly Mention[]): Map<string, string> {
  const shared = new Map<string, { told: Map<string, number>; alone: number }>()
  const shorts = new Map<string, string[]>()
  for (const [short, whole] of fulls) {
    if (whole.length < 2) continue
    shared.set(short, { told: new Map(whole.map((name) => [name, 0])), alone: 0 })
    for (const name of whole) shorts.set(name, [...(shorts.get(name) ?? []), short])
  }
  const meant = new Map<string, string>()
  if (!shared.size) return meant
  for (const { name } of story) {
    const own = shared.get(name)
    if (own) {
      const most = meant.get(name)
      if (most) own.told.set(most, own.told.get(most)! + 1)
      else own.alone++
    }
    for (const short of shorts.get(name) ?? NONE) {
      const { told, alone } = shared.get(short)!
      told.set(name, told.get(name)! + 1 + alone)
      shared.get(short)!.alone = 0
      const most = meant.get(short)
      if (!most || told.get(name)! > told.get(most)!) meant.set(short, name)
    }
  }
  for (const [short, { told }] of shared) {
    const [most, next] = [...told.values()].sort((a, b) => b - a)
    if (most < 3 * next && [...told.keys()].some((name) => name.length > short.length + 2)) meant.delete(short)
  }
  return meant
}
const NONE: readonly string[] = []

// ---------------------------------------------------------- the story says so

const ALSO_CALLED =
  /^(?:，|者，)?(?:表字|[字号]|名[叫唤曰为]|(?:又|亦|也)(?:[名号称]|[叫唤][做作])(?:字|为)?|(?:别|自|本|原|真|小|乳|法|诨|混|绰|外|道|后改|改)[名号叫唤称](?:字|为)?|后改|人称|(?:，?(?:此间|江湖上?|人[家们]?|众人|大家|村里人|都|皆)){1,2}(?:称为|称他|称她|叫他|叫她|叫做|唤做|唤作|呼为|称)|绰号|外号)(?:是|叫|叫做|唤|唤做|唤作|作|为|曰)?「?$/
/** 匡迥，號超人； 關羽，河東解良人也，字雲長， */
const NAMED_ALSO = /^(?:，|者，)?(?:[^，。；！？：「」其姓]{2,14}(?:人也?|人氏|之[后孙子弟]也?)，)?(?:表字|[字号]|[贱草别道雅][字号])(?:是|叫|作)?([\u3400-\u9fff]{2})[，。；」]/
/** ...名叫老殘。此人原姓鐵，單名一個英字，號補殘， */
const NAMED_AFTER = /^[，。](?:此人|这人|他)?[原本]?姓[\u3400-\u9fff]{1,2}，[^，。；！？：「」]{0,2}名[^，。；！？：「」]{1,6}，(?:表字|[字号]|[贱草别道雅][字号])(?:是|叫|作)?([\u3400-\u9fff]{2})[，。；」]/

/** The names a line says are one person's, and where it has said so: 劉備，字玄德， `other` may be nobody's name as it is: 補殘 */
export function linksIn(line: string, names: { name: string; at: number; length: number }[], isName: (name: string) => boolean): (Link & { at: number })[] {
  const links: (Link & { at: number })[] = []
  const read = plain(line)
  names.forEach(({ name, at, length }, i) => {
    const end = at + length
    const next = names[i + 1]
    if (next && next.name !== name && next.at - end <= 16) {
      // (其弟字…: somebody else's)
      const after = next.at + next.length
      const between = read.slice(end, next.at)
      // (教頭林武師，名喚林沖; but 我有個女兒在張家，名喚春桃)
      const isOne = ALSO_CALLED.test(between) && (!/名[叫唤曰为]/.test(between) || familyOf(plain(name)) === familyOf(plain(next.name)))
      if (isOne && /^[，。；、也者」]/.test(read.slice(after, after + 1))) return links.push({ one: name, other: next.name, at: after + 1 })
    }
    const on = read.slice(end, end + 30)
    const also = NAMED_ALSO.exec(on) ?? (/(?:[名人]叫做?|[名人]唤做?|叫他)「?$/.test(read.slice(Math.max(0, at - 5), at)) ? NAMED_AFTER.exec(on) : undefined)
    // (nobody else is named before it)
    if (!also || (next && next.at < end + also[0].length - 3)) return
    const from = end + also[0].length - 3
    const given = line.slice(from, from + 2)
    // (遲均，字衡山: two letters are a family name and a given one, whatever the family)
    const full = name.slice(0, familyOf(plain(name)).length || (name.length === 2 ? 1 : 0)) + given
    links.push({ one: name, other: isName(full) ? full : given, at: from + 3 })
  })
  return links
}

// ---------------------------------------------------------- what somebody is called

/** A woman's title may be her husband's name, or her father's. */
const WOMAN = /太太|夫人|奶奶|娘子|小姐|妈妈|姑娘|[嫂婶姨妃后母]$|氏$/
/** What men are called to their face after their family name; not what an old man and his son are both called. */
const CALL = /^(?:先生|相公|师父|师傅|公子|少爷|老爷|大人|大?官人|兄弟?|[大二三四五]?哥|贤弟|贤侄|老?[弟兄]|[大二三四五]爷|公|翁|君|将军|教头|都头|押司|提辖|队长|局长|老师|教授|医生|老板|经理|总|姑娘|丫头|[哥姐妹]{2}|[哥姐]儿)$/
/** ...and anybody after a letter of their own name: 補翁, 龍叔 */
const LETTER_CALL = /^[^阿老小大二三四五六七八九](?:[翁兄哥弟姐妹叔伯公老]|丫头|[哥姐妹]{2}|[哥姐]儿)$/
/** 九公, 九太爺: one place in a row of brothers, whatever is said after it */
const RANK = /^([大二三四五六七八九十])(?:太?爷|老爷|公|老爹|爹|哥|兄|叔|伯)$/

/**
 * Who is meant by what somebody is called. Joined only when the text lets nobody else be meant:
 * - by a family's letter (匡先生) there is one person of that family, and by a letter of their own
 *   (補翁) one person in all who has it in any of their names;
 * - they are there nearly each of the first times it is said, and are not the one who says it;
 * - nobody else of the family is ever there, and the two never speak to each other.
 */
function calls(seen: readonly string[], { mentions, links, around }: Story, root: (name: string) => string): { name: string; call: string; sure: boolean }[] {
  const NEAR = 150
  const FIRST = 10
  type Kind = 'call' | 'letter' | 'rank' | 'girl'
  interface Call { name: string; surer: boolean; who: string; family: ReadonlySet<string>; n: number; near: number; out: boolean; two: boolean }
  const kinds = new Map<string, Kind>()
  const all = new Map<string, Set<string>>()
  const could = new Map<string, Set<string>>()
  const add = (to: Map<string, Set<string>>, key: string, name: string): unknown => to.get(key)?.add(name) ?? to.set(key, new Set([name]))
  for (const name of seen) {
    const read = plain(name)
    const family = familyOf(read)
    const after = read.slice(family.length)
    const rank = family ? RANK.exec(after)?.[1] : undefined
    const kind = !family ? (LETTER_CALL.test(read) ? 'letter' : undefined) : rank ? 'rank' : /^(?:姑娘|小姐)$/.test(after) ? 'girl' : CALL.test(after) ? 'call' : undefined
    if (kind) kinds.set(name, kind)
    if (family) add(all, family, root(name))
    if (rank) add(could, family + rank, name)
    if (kind || titleOf(read) || read.length === family.length) continue
    if (family) add(could, family + '氏', root(name))
    for (const letter of after) add(could, letter, root(name))
  }
  for (const { one, other } of links) for (const letter of plain(other)) add(could, letter, root(one))
  // (玉鳳姑娘 says what 何玉鳳 is)
  const girls = new Set(seen.filter((name) => !kinds.has(name) && /(?:姑娘|小姐)$/.test(name)).map(root))
  const waiting = new Map<string, Call>()
  for (const [name, kind] of kinds) {
    const read = plain(name)
    const family = familyOf(read)
    const key = kind === 'letter' ? read[0] : kind === 'rank' ? family + RANK.exec(read.slice(family.length))![1] : family + '氏'
    const others = [...(could.get(key) ?? [])].filter((other) => other !== name)
    if (others.length !== 1 || (kind === 'girl' && !girls.has(others[0]))) continue
    waiting.set(name, { name, surer: kind === 'rank' || kind === 'girl', who: root(others[0]), family: all.get(family) ?? new Set(), n: 0, near: 0, out: false, two: false })
  }
  if (!waiting.size) return []
  mentions.forEach((m, i) => {
    const call = waiting.get(m.name)
    if (!call || call.two) return
    call.n++
    const place = around(m, 4 * NEAR)
    const speech = speechAt(place.text, place.at)
    // (what the story itself calls somebody is no call: there it is somebody)
    if (!speech && !call.surer) call.out = true
    let isNear = false
    for (const step of [-1, 1]) {
      for (let k = i + step; mentions[k]?.chapter === m.chapter && Math.abs(mentions[k].at - m.at) < NEAR; k += step) {
        const other = mentions[k]
        const who = root(other.name)
        if (other.name === m.name || (who !== call.who && !call.family.has(who))) continue
        const at = place.at + other.at - m.at
        if (speech?.by.some(([from, to]) => at >= from && at < to)) {
          // (沈舟對杜若道：「杜先生…; in 杜若坐下，沈舟道：「杜先生… it isn't clear)
          const spokenTo = /[对向问叫与同给和跟见]$/.test(place.text.slice(0, at))
          // (and 鄧九公 tells how they said: 「鄧九太爺…)
          if (who === call.who && !call.surer && !spokenTo && (place.text[at - 1] === '」' || speaks(place.text, at + other.length))) call.two = true
          if (!spokenTo) continue
        }
        if (who === call.who) isNear = true
        // (何玉鳳、何姑娘; 何玉鳳對何姑娘說)
        const between = place.text.slice(Math.min(at + other.length, place.at + m.length), Math.max(at, place.at))
        if (who !== call.who) call.out = true
        else if (/^[、和与同跟对向]$/.test(between) || (speaks(place.text, at + other.length) && speaks(place.text, place.at + m.length) && !speech)) call.two = true
      }
    }
    if (isNear && call.n <= FIRST) call.near++
  })
  // (a place among brothers, or a girl where the family has one, says it nearly by itself)
  const sure = ({ surer, near, n, out }: Call): boolean => !out && near > 1 && (surer || near >= 0.6 * Math.min(n, FIRST))
  return [...waiting.values()].filter(({ name, who, two }) => !two && root(who) !== root(name)).map((call) => ({ name: call.who, call: call.name, sure: sure(call) }))
}

/** Whether somebody's words follow: 寶玉笑道：「 */
const speaks = (text: string, end: number): boolean => /^[^，。；！？：「」]{0,8}[说道问答曰笑叫喊喝骂叹][：，]?「/.test(text.slice(end, end + 12))

/**
 * Whether a place is in what somebody says, and where the one who says it is named: before the
 * words (寶玉道：「…) or, where nothing tells it there, after them (…」寶玉說。).
 */
function speechAt(text: string, at: number): { by: [from: number, to: number][] } | undefined {
  const open = text.lastIndexOf('「', at - 1)
  if (open < 0 || text.lastIndexOf('」', at - 1) > open) return undefined
  let from = open
  while (from > 0 && !/[。！？」「\n]/.test(text[from - 1])) from--
  if (/[：，]$|[说道问答曰]$/.test(text.slice(from, open))) return { by: [[from, open]] }
  const close = text.indexOf('」', at)
  if (close < 0) return { by: [[from, open]] }
  let to = close + 1
  while (to < text.length && !/[。！？「\n]/.test(text[to])) to++
  return { by: [[from, open], [close, to]] }
}
