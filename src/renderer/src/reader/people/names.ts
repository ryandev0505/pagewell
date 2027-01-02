// The names in a Chinese novel, found in its own text: no list of names, no model, no network.
//
// A book doesn't say which of its words are names, but it treats people as it treats nothing else.
// They speak, and do what only people do (林凡點了點頭); others talk to them, look at them and take
// them along (對寶玉說, 見了寶玉, 寶玉和黛玉); and nobody counts them: 一個和尚, 兩名警官 and 那個老人
// are people without a name. So every word that stands where somebody could stand, at the start of
// a clause, is a candidate; all the places it stands in are looked at, and it is a name when enough
// of them are a person's. A surname, a title or the letters foreign names are written with make
// less of that do; a word of the dictionary, or one with letters names seldom have, needs more.
//
// All of it reads the text in one set of characters (plain): Simplified, and one kind of quotes.

import { isDotted, plain } from './plain'
import { ABROAD, ABROAD_ONLY, ADDRESS, ALONG, COUNTS, DO, DOES, DOUBLE, HARDLY, HOW, HOW_ONE, JAPAN, KIN, NEVER, NOT_FIRST, NOT_LAST, ONE_OF_MANY, ORDINARY, PLACE, PLACES, SAID, SELDOM, SOMEBODY, SURNAMES, SURNAMES_TOO, TAKES, TITLE, TITLES, WORK } from './words'

const [EDGE, HAN, LATIN, AFTER, FAMILY, NO, RARE, TAKE, COUNT, HOW1, DO1, SAY, FOREIGN, GRAMMAR, WHERE] = Array.from({ length: 15 }, (_, i) => 1 << i)
const FLAGS = new Uint16Array(65536)
const flag = (letters: string, bit: number): void => {
  for (const c of letters) FLAGS[c.charCodeAt(0)] |= bit
}
for (let c = 0x3400; c <= 0x9fff; c++) FLAGS[c] |= HAN
flag('ABCDEFGHIJKLMNOPQRSTUVWXYZＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺ', LATIN)
flag('。，！？；：、「」《》〈〉…（）()[]【】\n"\'', EDGE)
flag(SURNAMES + SURNAMES_TOO, FAMILY)
flag(NEVER, NO)
flag(HARDLY, GRAMMAR)
flag(SELDOM, RARE)
flag(TAKES, TAKE)
flag(COUNTS, COUNT)
flag(ALONG, AFTER)
flag(HOW_ONE, HOW1)
flag(DO, DO1)
flag(SAID, SAY)
flag(ABROAD, FOREIGN)
// (not 回: 回王熙鳳)
flag('在到去往离至抵从于', WHERE)
const DOES_SET = new Set(DOES)
const TITLE_SET = new Set(TITLES)

/** Whether somebody does something at this place, speaks, or is talked to: 鴛鴦笑道, not 紅燈帳底臥鴛鴦. */
export function isSomebodyAt(s: string, at: number, end: number): boolean {
  return !!doing(s, end) || speaks(s, end, at - 1) || (at > 0 && (!!(FLAGS[s.charCodeAt(at - 1)] & TAKE) || s[at - 1] === '找' || s[end] === '等')) || (s[at - 1] === '「' && /[，！]/.test(s[end] ?? ''))
}

/** Whether a word stands at the end of a verb's words, as a thing does: 紅燈帳底臥鴛鴦. */
export function isObjectAt(s: string, at: number): boolean {
  const before = at ? FLAGS[s.charCodeAt(at - 1)] : EDGE
  return !!(before & HAN) && !(before & (OPEN | AFTER | RARE))
}

/** Whether a word is in a verse, or in a passage as regular as one: four clauses of one length. 霽月難逢，彩云易散。心比天高，身為下賤 */
export function isInVerse(s: string, at: number, end: number): boolean {
  const MOST = 8
  const clause = (i: number, step: 1 | -1): number => {
    let n = 0
    while (n <= MOST && i + step * n >= 0 && i + step * n < s.length && !(FLAGS[s.charCodeAt(i + step * n)] & EDGE)) n++
    return n
  }
  const [lead, tail] = [clause(at - 1, -1), clause(end, 1)]
  const length = lead + tail + end - at
  if (length < 4 || length > MOST) return false
  let same = 1
  const past = (i: number, step: 1 | -1): number => {
    while (i >= 0 && i < s.length && FLAGS[s.charCodeAt(i)] & EDGE) i += step
    return i
  }
  for (let i = past(at - lead - 1, -1); same < 4 && i > 0 && clause(i, -1) === length; i = past(i - length, -1)) same++
  for (let i = past(end + tail, 1); same < 4 && i < s.length && clause(i, 1) === length; i = past(i + length, 1)) same++
  return same > 3
}

/** What a book says of a word that could be a name: how often it stands there, and how. */
interface Word {
  word: string
  n: number
  /** at the start of a clause */
  starts: number
  /** ...followed by what people do */
  does: number
  spoke: number
  /** talked to, taken along */
  taken: number
  /** after 見了, 看著, or before 是, which things are as well */
  seen: number
  /** …，寶玉是 */
  is: number
  /** has something: 寶玉的, 寶玉之 */
  owns: number
  /** one of several: 寶玉、黛玉 */
  listed: number
  /** counted, or one of many: 一個和尚, 和尚們 */
  counted: number
  /** ...at the end of one: 見了寶玉， */
  ends: number
  /** the first word of what is said to them: 「林凡，… */
  called: number
  /** its last letter begins what is done: 操大 of 操大喜 */
  split: number
  /** named by the story itself, and not in what somebody says */
  told: number
  /** where somebody is or goes to: 在聶耳國 */
  at: number
  next: Map<number, number>
  last: Map<number, number>
}

/** Whether what people do begins at a letter: 2 for what only they do, 1 for a letter of it. */
function doing(s: string, i: number): number {
  for (let skipped = 0; skipped < 4; skipped++) {
    if (DOES_SET.has(s.slice(i, i + 4)) || DOES_SET.has(s.slice(i, i + 3)) || DOES_SET.has(s.slice(i, i + 2))) return 2
    const f = FLAGS[s.charCodeAt(i)]
    if (f & EDGE) return 0
    if (HOW.has(s.slice(i, i + 3))) i += 3
    else if (HOW.has(s.slice(i, i + 2))) i += 2
    else if (s[i + 1] === '地' || s[i + 1] === '声') i += 2
    else if (s[i + 2] === '地') i += 3
    else if (s[i + 3] === '地') i += 4
    // (給她打了電話, 對他說)
    else if ('给对向跟朝冲替为和'.includes(s[i]) && '他她它我你您'.includes(s[i + 1])) i += s[i + 2] === '们' ? 3 : 2
    else if (f & DO1) return 1
    else if (f & HOW1) i++
    else return 0
  }
  return 0
}

/** Whether somebody's own words come after a letter (…：「), or came before the name did (」寶玉笑道). */
function speaks(s: string, i: number, before: number): boolean {
  let end = i
  while (end < i + 12 && end < s.length && !(FLAGS[s.charCodeAt(end)] & EDGE)) end++
  const said = end > i && !!(FLAGS[s.charCodeAt(end - 1)] & SAY)
  if (s[end] === '：') return said || s[end + 1] === '「'
  if (s[end] === '，' && s[end + 1] === '「') return said
  return s[before] === '」' && said
}

const pairAt = (s: string, i: number): number => s.charCodeAt(i) * 65536 + s.charCodeAt(i + 1)
/** How long the words are that begin with two letters, the longest first, for them to be met in a text. */
function lengthsOf(words: Iterable<string>): Map<number, number[]> {
  const starts = new Map<number, number[]>()
  for (const word of words) {
    const key = pairAt(word, 0)
    const lengths = starts.get(key)
    if (!lengths) starts.set(key, [word.length])
    else if (!lengths.includes(word.length)) lengths.push(word.length)
  }
  for (const lengths of starts.values()) lengths.sort((a, b) => b - a)
  return starts
}

/** What finds names in a text: the longest that begins at a letter. */
export function nameFinder(names: Iterable<string>): (text: string, i: number) => string | undefined {
  const all = new Set([...names].filter((name) => name.length > 1))
  const starts = lengthsOf(all)
  return (text, i) => {
    for (const length of starts.get(pairAt(text, i)) ?? NONE) {
      const word = text.slice(i, i + length)
      if (all.has(word)) return word
    }
    return undefined
  }
}
const NONE: readonly number[] = []

/** The words that stand where a name could, and now and then do what people do. */
function candidates(s: string, least: number): Word[] {
  const pairs = new Map<number, number>()
  const inName = (i: number): boolean => {
    const f = FLAGS[s.charCodeAt(i)]
    return !!(f & (HAN | LATIN)) && !(f & NO)
  }
  const begins = (i: number): boolean => (i === 0 || !!(FLAGS[s.charCodeAt(i - 1)] & (EDGE | TAKE))) && inName(i) && inName(i + 1)
  for (let i = 0; i < s.length - 2; i++) if (begins(i)) pairs.set(pairAt(s, i), (pairs.get(pairAt(s, i)) ?? 0) + 1)
  const found = new Map<string, { starts: number; does: number }>()
  for (let i = 0; i < s.length - 2; i++) {
    if (!begins(i) || pairs.get(pairAt(s, i))! < least) continue
    const add = (length: number): void => {
      const word = s.slice(i, i + length)
      let one = found.get(word)
      if (!one) found.set(word, (one = { starts: 0, does: 0 }))
      one.starts++
      if (doing(s, i + length) || speaks(s, i + length, i - 1)) one.does++
    }
    for (let length = 2; length <= 4 && (length < 3 || inName(i + length - 1)); length++) add(length)
    // 拉斯柯爾尼科夫, 福爾摩斯先生
    let run = 0
    while (run < 9 && FLAGS[s.charCodeAt(i + run)] & FOREIGN) run++
    for (let length = 5; length <= run; length++) add(length)
    for (let length = 3; length <= run; length++) if (TITLE_SET.has(s.slice(i + length, i + length + 2))) add(length + 2)
  }
  return [...found]
    .filter(([word, { starts, does }]) => starts >= least && (does || SURNAMES.includes(word[0])) && (does / starts > 0.3 || !hasGrammar(word) || word.length === familyOf(word).length + 2))
    .map(([word]) => newWord(word))
}

const hasGrammar = (word: string): boolean => [...word].some((c) => FLAGS[c.charCodeAt(0)] & GRAMMAR)

const newWord = (word: string): Word => ({ word, n: 0, starts: 0, ends: 0, does: 0, spoke: 0, taken: 0, seen: 0, is: 0, owns: 0, listed: 0, counted: 0, called: 0, split: 0, told: 0, at: 0, next: new Map(), last: new Map() })

/** Looks at every place the words stand in; `covers` says that one is only part of a longer name there. */
function look(s: string, words: ReadonlyMap<string, Word>, covers?: (from: number, to: number) => boolean): void {
  const starts = lengthsOf(words.keys())
  let said = false
  for (let i = 0; i < s.length - 1; i++) {
    const letter = s.charCodeAt(i)
    if (letter === OPENS) said = true
    else if (letter === CLOSES || letter === 10) said = false
    const here = starts.get(pairAt(s, i))
    if (!here) continue
    const last = i ? s.charCodeAt(i - 1) : 10
    const before = FLAGS[last]
    for (const length of here) {
      const end = i + length
      const one = words.get(s.slice(i, end))
      if (!one || covers?.(i, end)) continue
      const next = end < s.length ? s.charCodeAt(end) : 10
      const after = FLAGS[next]
      one.n++
      if (!said) one.told++
      if (before & WHERE) one.at++
      one.next.set(next, (one.next.get(next) ?? 0) + 1)
      one.last.set(last, (one.last.get(last) ?? 0) + 1)
      if (before & EDGE) one.starts++
      if (after & EDGE) one.ends++
      if (speaks(s, end, i - 1)) one.spoke++
      else one.does += doing(s, end) / 2
      if (before & TAKE) one.taken++
      else if (last === DONE || last === DOING) one.seen++
      if (next === IS && before & EDGE) one.is++
      if (next === OF || next === OF_OLD) one.owns++
      if (next === AND_MARK || last === AND_MARK || next === AND || next === AND_OLD) one.listed++
      if (before & COUNT || next === SEVERAL) one.counted++
      if (last === OPENS && (next === COMMA || next === CALL)) one.called++
      if (DOES_SET.has(s.slice(end - 1, end + 1)) || HOW.has(s.slice(end - 1, end + 1))) one.split++
    }
  }
}
const [OF, OF_OLD, AND_MARK, AND, AND_OLD, SEVERAL, OPENS, CLOSES, COMMA, CALL, COLON, DONE, DOING, IS] = [...'的之、和与们「」，！：了着是'].map((c) => c.charCodeAt(0))

const dictionary = new Intl.Segmenter('zh', { granularity: 'word' })
/** Whether the browser's own list has it as one word (许多, 东西; some famous names as well). */
export const isWord = (name: string): boolean => [...dictionary.segment(name)].length === 1

const KIN_ONE = '爸妈爹娘哥弟姐妹叔伯婶嫂姨姑舅公婆爷奶'
/** Two or more: 文、趙二位, 金、玉姊妹, 王兩個 */
const TOGETHER = /(?:[二两三四五几][位个人]|[姊姐]妹|兄弟[俩二两三]|兄妹|姐弟|父母|父子|父女|母子|母女|夫妻|夫妇|婆媳|叔侄|师徒|主仆|[二两]夫人|[俩仨])$/
const NAMELESS = new Set([...SOMEBODY, ...ONE_OF_MANY])
const COMMON = new Set([...KIN, ...WORK, ...SOMEBODY, ...ADDRESS, ...TITLES, '人家'])

/** People without a name, one or several: 老和尚, 丫頭婆子, 二人. */
export function isCommon(word: string): boolean {
  if (COMMON.has(word)) return true
  // 阿叔, 彭府上, 虞兩家, 卞幾家
  if ((word.length === 2 && word[0] === '阿' && KIN_ONE.includes(word[1])) || (word.length > 2 && /府上$|[两几]家$|[二三两]公$|^本|^[魏吴蜀汉晋秦](?:兵|军(?!师))/.test(word))) return true
  if (word.length > 2 && TOGETHER.test(word)) return true
  // 守夜人, 革命者, 檢票員
  if (word.length > 2 && /[人者员]$/.test(word) && !familyOf(word) && !titleOf(word)) return true
  if (word.length > 2 && /^[老小大二三四五六七八九十众诸群各男女新旧假贼]/.test(word) && COMMON.has(word.slice(1))) return true
  if (/[们等辈贼]$|[二三两吴魏蜀汉]人$|^多[官人]/.test(word) || /^[众群]|^诸[^葛]/.test(word)) return true
  // 白衣少年, 黑袍老者
  if (word.length > 2) for (const length of [2, 3]) if (NAMELESS.has(word.slice(-length)) && !TITLE_SET.has(word.slice(-length))) return true
  for (let i = 1; i < word.length; i++) if (word.length > 2 && COMMON.has(word.slice(0, i)) && COMMON.has(word.slice(i)) && (i > 1 || word.length - i > 1)) return true
  return false
}

const SOMEBODY_SET = new Set([...KIN, ...WORK, ...SOMEBODY])
/** What tells who somebody is when it stands beside their name: 堂兄, 議郎, 少女. */
export const isSomebody = (word: string): boolean => SOMEBODY_SET.has(word) || (word.length > 2 && /^[老小大二三女男]/.test(word) && SOMEBODY_SET.has(word.slice(1)))

const most = (counts: Map<number, number>): [number, number] => {
  let best: [number, number] = [0, 0]
  for (const [letter, n] of counts) if (n > best[1]) best = [letter, n]
  return best
}

const JAPAN_SET = new Set(JAPAN)
/** The Japanese family name a longer name begins with: 田中 of 田中美咲 and 田中先生. */
export const japaneseOf = (word: string): string => [4, 3, 2].map((length) => word.slice(0, length)).find((family) => word.length > Math.max(3, family.length) && JAPAN_SET.has(family)) ?? ''
/** The family name a name begins with; `japanese`: it may be one of those. */
export const familyOf = (word: string, japanese = true): string => (japanese && japaneseOf(word)) || (DOUBLE.some((double) => word.startsWith(double)) ? word.slice(0, 2) : FLAGS[word.charCodeAt(0)] & FAMILY ? word[0] : '')
/** The title it ends with: 夫人 of 王夫人. */
export function titleOf(word: string): string {
  for (const length of [3, 2]) if (word.length > length && TITLE_SET.has(word.slice(-length))) return word.slice(-length)
  return word.length > 1 && word.length < 4 && TITLE.includes(word.at(-1)!) ? word.at(-1)! : ''
}

const OPEN = DO1 | HOW1 | SAY | TAKE | NO | GRAMMAR

/** How a word is made, which says something of whether it is a name by itself. */
interface Shape {
  kind: 'titled' | 'abroad' | 'family' | 'familiar' | 'free'
  family: string
  /** the family name is one that little else begins with */
  strong: boolean
  title: string
  /** letters that names seldom have */
  rare: number
  /** ...and letters of the grammar */
  grammar: number
}

/** A place in a row, and what somebody is to others: 十三妹, 三娘, 九姑娘, 七公 */
const RANKED = /^[二三四五六七八九十]{1,3}(?:[妹娘姐姨嫂婶姑叔伯公爷郎哥弟]|姑娘|小姐|姨太|姨太太|姨娘|奶奶|太太|少爷|公子|老爷|太爷)$/

function shapeOf(word: string, japanese: boolean): Shape {
  // 田中 by itself is somebody
  if (japanese && JAPAN_SET.has(word)) return { kind: 'family', family: word, strong: true, title: '', rare: 0, grammar: 0 }
  const family = familyOf(word, japanese)
  const title = titleOf(word)
  const familiar = /^[阿小老][^\n]$/.test(word)
  const ranked = RANKED.test(word)
  const given = ranked ? '' : word.slice(familiar ? 1 : family.length, title ? -title.length : undefined) || word
  return {
    kind: ranked || (title && (family || given.length > 1)) ? 'titled' : isAbroad(word) ? 'abroad' : family && word.length <= family.length + 2 ? 'family' : familiar ? 'familiar' : 'free',
    family,
    strong: family.length > 1 || (!!family && SURNAMES.includes(family)),
    title,
    rare: [...given].filter((c) => FLAGS[c.charCodeAt(0)] & RARE).length,
    grammar: [...given].filter((c) => FLAGS[c.charCodeAt(0)] & GRAMMAR).length
  }
}

/** Whether the book says loud and clear that a word is somebody: they speak or act nearly half the time, in clauses of their own, and others have to do with them. What letters it is written with is nothing against that. */
function isHeard({ word, n, starts, does, spoke, taken, listed, called, counted, ends }: Word): boolean {
  const met = taken + listed + called
  const end = FLAGS[word.charCodeAt(word.length - 1)]
  return n >= 12 && (does + spoke) / n > 0.38 && spoke > 3 && starts / n > 0.45 && met >= 2 && met / n > 0.012 && (ends > 0 || met / n > 0.1) && counted / n < 0.02 && (n >= 50 || !(end & (OPEN | AFTER | RARE)))
}

/** Whether a word is surely none, by itself: a word of the language, or one begun or ended as no name is. */
function isNoName({ word, n, taken, does, spoke, told }: Word, { family, strong, title }: Shape, heard: boolean): boolean {
  const end = word.at(-1)!
  // 十三妹, 九姑娘: who is that to somebody, or comes so in a row, is called it in talk; the story itself calls one person so
  if (n >= 30 && (does + spoke) / n > 0.25 && told / n > 0.5 && RANKED.test(word)) return false
  if (family === word && JAPAN_SET.has(word)) return false
  if (isCommon(word) || ORDINARY.has(word) || PLACES.has(word) || INSTITUTION.test(word) || word[0] === '姓' || DOUBLE.includes(word) || DOES_SET.has(word) || HOW.has(word)) return true
  // 林家, 趙莊
  if (family && word.length === family.length + 1 && /[家府门宅庄村寨镇军兵营党朝国]/.test(end)) return true
  // (上寫道：「…, however often it is said of a board)
  if (!family && NOT_FIRST.has(word[0]) && (!(heard && taken / n > 0.05) || FLAGS[end.charCodeAt(0)] & (DO1 | SAY | TAKE))) return true
  // 山背後
  if (title === '后' && word.length > 2 && isWord(word.slice(-2))) return true
  if (!heard && !title && NOT_LAST.has(end) && !isAbroad(word) && (!strong || word.length === 2)) return true
  return /^[一二三四五六七八九十两几][个位名家]/.test(word)
}

const INSTITUTION = /(?:家[村庄寨屯沟店镇]|局|衙门|公司|集团|银行|钱庄|学校|大学|中学|小学|学院|医院|诊所|旅馆|旅店|客栈|饭店|酒店|餐厅|酒吧|咖啡馆|报馆|报社|书局|书店|商行|洋行|商店|工厂|事务所|派出所|警署|法院|教堂|修道院|教会|车站|码头|机场|公园|广场|大街|大道|胡同|公寓|大厦|别墅)$/
/** What makes a place of the word before it. */
const GROUND = '国城县州府村庄镇山洞河江湖海岛寺庙庵观塔桥关岭峰谷'
/** Whether a word is only a part of others, or a name with what stands beside it: 王夫, 寶玉笑, 向寶玉. */
function isPart({ word, n, next, last, starts, ends, split, taken, called, listed, is, owns, seen, does, spoke, at }: Word, { kind, family, strong, title }: Shape, words: ReadonlyMap<string, Word>): boolean {
  const [after, afterN] = most(next)
  const [before, beforeN] = most(last)
  const [first, end] = [FLAGS[word.charCodeAt(0)], FLAGS[word.charCodeAt(word.length - 1)]]
  // (明修棧|道, though many a name has 道 after it: then somebody's words follow; 亞特蘭|大, always)
  const sticks = (letter: number, times: number): boolean => n > 2 && times / n > 0.7 && !!(FLAGS[letter] & HAN) && (!(FLAGS[letter] & OPEN) || (n < 10 && !spoke) || (times / n > 0.9 && !(FLAGS[letter] & SAY) && letter !== OF && letter !== OF_OLD))
  // (蒙先生 of 拉蒙先生: 拉 is a verb as well)
  if (sticks(after, afterN) || sticks(before, beforeN) || (n > 2 && beforeN / n > 0.7 && FLAGS[before] & FOREIGN && words.has(String.fromCharCode(before) + word))) return true
  // (the letter next to it is rather of a word with that one: 王夫|人, 辛亥革|命; but 多九公|道, 隨緣兒|媳婦)
  if (n > 2 && afterN / n > 0.5 && FLAGS[after] & HAN && !(FLAGS[after] & SAY) && !(word.length > 2 && word.endsWith('儿')) && isWord(word.at(-1)! + String.fromCharCode(after))) return true
  if (n > 2 && beforeN / n > 0.5 && FLAGS[before] & HAN && isWord(String.fromCharCode(before) + word[0])) return true
  if (after === COLON && afterN / n > 0.5 && (end & SAY || word.endsWith('云'))) return true
  // 聶耳|國, 雷峰|塔
  const places = [...next].reduce((sum, [letter, times]) => sum + (GROUND.includes(String.fromCharCode(letter)) ? times : 0), 0)
  if (!title && places / n > (strong ? 0.35 : 0.2) && places > 1) return true
  // 在長安, 到倫敦
  if (!title && !(strong && word.length > 2) && at / n >= (n < 20 ? 0.3 : 0.2) && at > 1 && (does + spoke) / n < 0.25) return true
  if (split / n > 0.25 || (n >= 10 && starts / n < 0.08)) return true
  // 合|張姑娘, 倘|曹操
  if (!family && word.length > 2) {
    const own = familyOf(word.slice(1))
    if (own && SURNAMES.includes(own[0]) && (words.get(word.slice(1))?.n ?? 0) > n * 2) return true
  }

  const met = taken + listed + called
  const object = (met + (owns + seen + is) / 2) / (n + 1)
  const [base, rest] = [words.get(word.slice(0, -1)), words.get(word.slice(1))]
  if (!title) {
    // 寶玉笑, 玄德從
    if (end & (DO1 | HOW1 | SAY | TAKE) && ((base && base.n > n * 1.3) || object < (word.length === 2 && n < 9 && !strong ? 0.1 : 0.05))) return true
    // 鳳姐來, 曹操爭, 吳主皓: a name, and a letter that is seldom with it
    if (base && base.n > n * (end & (AFTER | RARE) ? 3 : met < 2 ? 8 : 20) && !DOUBLE.includes(base.word)) return true
    // 向寶玉
    if (first & (DO1 | HOW1 | SAY | TAKE | RARE) && rest && rest.n > n && !/^[阿小老].$/.test(word) && (!family || met < 2)) return true
  }
  // 求老爺 (but 端王, 九姑娘, 拉蒙先生)
  if (title && !family && !RANKED.test(word) && !isForeignName(word.slice(0, -title.length)) && (title.length > 1 || n < 10) && first & (word.length - title.length > 1 ? OPEN : OPEN | RARE | COUNT)) return true
  // 張二 of 張二奎 and 張二禿子: what follows is hardly ever what follows somebody
  const glued = [...next].reduce((sum, [letter, times]) => sum + (FLAGS[letter] & (HAN | LATIN) && !(FLAGS[letter] & (OPEN | AFTER | RARE | COUNT)) ? times : 0), 0)
  if (!title && kind !== 'abroad' && n > 3 && n < 60 && glued / n > 0.7) return true
  // 藍皮阿五, but not 行者上前
  return kind === 'free' && word.length > 3 && [2, 3].some((length) => (words.get(word.slice(0, length))?.n ?? 0) > n * 1.3)
}

/**
 * How sure a word is a name, by the places it stands in; 0 when something else explains it.
 *
 * None of the numbers, here and in the rules above, is from a theory or was fitted by a program.
 * They were set by hand, one at a time, until the names of ten novels read best (紅樓夢, 西遊記,
 * 三國, 水滸, 吶喊, 儒林外史, 老殘遊記, 鏡花緣, 官場現形記, 兒女英雄傳), and those of some forty pages
 * written for it, a few of which are in tests/people-pages.ts: of each kind of novel one, and some
 * that are no novels. To change one, see what it makes of the books before and after, with
 * scripts/print-people.mts. What counts first is that what is found are people: a wrong name costs
 * a reader more than a missing one, and the seldomer a word is, the less is known of it. Then no
 * main character may be missing; and only then counts whether somebody named three times is found.
 * A rule that mends one book is a rule for that book: each of them was taken out by itself, and
 * those that changed nothing, or a word or two of one book, are gone.
 */
function sureness(w: Word, words: ReadonlyMap<string, Word>, japanese: boolean): number {
  const { word, n } = w
  if (!n) return 0
  const shape = shapeOf(word, japanese)
  const { kind, family, strong, title, rare, grammar } = shape
  const heard = isHeard(w)
  if (isNoName(w, shape, heard) || isPart(w, shape, words)) return 0

  // they do what people do, and others have to do with them
  const person = (w.does + w.spoke) / (n + 1)
  const met = w.taken + w.listed + w.called
  const object = (met + (w.owns + w.seen + w.is) / 2) / (n + 1)
  // (顧明哲, 陳四爺, 白眉道人: a name and a family name or a title, that keeps beginning clauses with
  // this and that after it, needs little more; and 張翼德 is not 張翼, however seldom he does anything)
  const full = strong && word.length === family.length + 2
  const shorter = words.get(word.slice(0, -1))
  const whole =
    ((full || (title.length > 1 && word.length > 3)) && w.starts >= 2 && w.starts / n >= 0.5 && w.next.size > 2) ||
    (full && shorter && n >= 5 && n / shorter.n > 0.05 && w.next.size > 4 && !(FLAGS[word.charCodeAt(word.length - 1)] & (OPEN | AFTER | RARE)))
  if (!whole && (w.does + w.spoke + met < 1 || person + object < 0.1)) return 0
  // (陰若花 is for 若花 to make a name: see findNames)
  const doubtful = grammar > 0 && !heard && !(strong && word.length > 2 && person + object > 0.3)
  if (n < 3 && (person < 0.3 || kind === 'free' || w.spoke + met < 1)) return 0
  // what is done may follow any word of a clause, but nobody takes 忽然 along or talks to 高聲, and nothing is theirs
  const people = met / n >= 0.04 || (n >= 20 && person > 0.25 && [met, w.owns, w.seen, w.is].filter(Boolean).length > 1 && (met + w.owns + w.seen + w.is) / n >= 0.08)
  if (!heard && !strong && !title && kind !== 'abroad' && (!family || word.length === 2) && n >= 8 && (!people || (person < 0.1 && met / n < 0.1 && isWord(word)))) return 0

  // (how it is used says more the more often it is)
  const often = n >= 50
  const sure =
    4 * Math.min(0.5, person) +
    4 * Math.min(0.3, object) +
    (0.5 * w.starts) / n +
    Math.log2(n) / 10 +
    { titled: 1.9, abroad: 1.9, family: strong ? 1.7 : 1.1, familiar: 1.1, free: met < 1 ? -0.6 : 0 }[kind] -
    (!(kind === 'family' && strong) && isWord(word) ? (often ? 0.36 : 0.6) : 0) -
    rare * (often || heard ? 0.16 : 0.4) -
    grammar * (heard ? 0.2 : 0.8) -
    (PLACE.test(word) ? 0.8 : 0) -
    // (何苦來, but 白玉堂)
    (!title && ORDINARY.has(word.slice(0, 2)) ? 1.5 : 0) -
    8 * (w.counted > 1 || n < 20 ? w.counted / (n + 1) : 0) -
    (2 * w.split) / n -
    (n >= 8 && w.ends / n < 0.02 ? 1 : 0)
  return doubtful ? Math.min(LIKELY, sure) : sure
}

/** 伊莉莎白, 哈利・波特 */
const isForeignName = (word: string): boolean => word.length > 1 && [...word].every((c) => FLAGS[c.charCodeAt(0)] & FOREIGN)
const isAbroad = (word: string): boolean => word.includes('・') || (word.length > 2 && [...word].every((c) => FLAGS[c.charCodeAt(0)] & FOREIGN) && [...word].some((c) => ABROAD_ONLY.has(c)))

/**
 * Whether what is seen a few times only, in a whole book, is surely no piece of the language. Of what
 * has neither a surname that is little else (and a given name of letters that are seldom anything
 * else) nor anything more a name is known by, a fifth wasn't somebody: in a long book they must be
 * half known already (子建 by 曹植，字子建; 紫櫻 by 魏紫櫻), or speak and be met.
 */
function isRareGuess({ word, n, spoke, taken, listed, called, told }: Word, length: number): boolean {
  const { kind, family, strong, title } = shapeOf(word, false)
  if (n >= 10 || length < 60_000) return false
  // (for 卓|問李|儒, 陳兵於, any verb; for 魯從, 張在 and what has no surname, what ends one as well)
  const given = [...word.slice(family.length, title ? -title.length : undefined)]
  const letters = strong && given.length > 1 ? SAY | TAKE | NO | WHERE | GRAMMAR : OPEN | AFTER | RARE
  const seldom = given.some((c) => FLAGS[c.charCodeAt(0)] & letters)
  const plainly = title ? !!family && !VERBS.includes(family) : kind === 'abroad' || kind === 'familiar' || (strong && !seldom)
  return !plainly && (seldom || isWord(word) || !(spoke > 1 && taken + listed + called > 1 && told > 1))
}
/** Surnames that are as often what is done to somebody: 聞皇叔, 謝老爺 */
const VERBS = '闻谢许蒙向劳成任从同有费包管解应来别宿'

/** ...enough for a name. A long book has more words that could be one by chance, and what is seen often is surer. */
const enough = (length: number, n: number): number => 1.7 + 0.5 * Math.min(1, length / 600_000) - (n >= 50 ? 0.2 : n >= 20 ? 0.15 : 0) + (n < 8 && length > 300_000 ? 0.1 : 0)
/** ...when half of it is known already: 賈寶玉 beside 寶玉 */
const LIKELY = 1

/** How sure each of the words of a text is a name; for the lists here to be looked at. */
export function weigh(s: string, least: number): Map<string, Word & { sure: number }> {
  const words = new Map(candidates(s, least).map((w) => [w.word, w]))
  look(s, words)
  const weighed = new Map<string, Word & { sure: number }>()
  const japanese = isJapanese(words)
  for (const w of words.values()) weighed.set(w.word, { ...w, sure: sureness(w, words, japanese) })
  return weighed
}

/** Whether two of the people of a book at least have a Japanese family name, by which they speak. */
function isJapanese(words: ReadonlyMap<string, Word>): boolean {
  const families = new Set<string>()
  for (const { word, spoke } of words.values()) if (spoke) families.add(JAPAN_SET.has(word) ? word : japaneseOf(word))
  families.delete('')
  return families.size > 1
}

/**
 * 哈利・波特 wherever he is written so, and what his parts are. Few books have two words with that dot
 * between them that aren't somebody's. Foreign letters are letters of everything else too, so what
 * stands beside a name may be taken for more of it, and is left out where the book has it without:
 * 愛瑪麗・威爾斯 and 瑪麗・威爾斯連 are 瑪麗・威爾斯.
 */
function dotted(s: string, stops: boolean): { whole: Set<string>; parts: Set<string> } {
  const MOST = 9
  const isLetter = (i: number): boolean => i >= 0 && i < s.length && !!(FLAGS[s.charCodeAt(i)] & (HAN | LATIN)) && !(FLAGS[s.charCodeAt(i)] & (NO | TAKE))
  const isOne = (name: string): boolean => name.length > 1 || !!(FLAGS[name.charCodeAt(0)] & (FOREIGN | FAMILY))
  const isTitle = (i: number): boolean => TITLE_SET.has(s.slice(i, i + 2))
  const found: { first: string; rest: string; last: string; title: string }[] = []
  for (let dot = s.indexOf(DOT); dot >= 0; dot = s.indexOf(DOT, dot + 1)) {
    // as far as foreign letters go; if that is next to nothing (阿不思・), to the start of the clause
    let from = dot
    while (dot - from < MOST && isForeign(s, from - 1)) from--
    if (dot - from < 2) while (dot - from < 4 && isLetter(from - 1)) from--
    let to = dot
    for (let parts = 1; s[to] === DOT && parts < 4; parts++) {
      const part = to + 1
      to = part
      // (德・拉蒙夫人, 德・克魯瓦侯爵)
      while (to - part < MOST && isForeign(s, to) && !(to > part + 1 && isTitle(to))) to++
      // (蘇珊・李說)
      if (to - part < 2) while (to - part < 3 && isLetter(to) && !(to > part && FLAGS[s.charCodeAt(to)] & (DO1 | SAY | HOW1))) to++
      // (…・波特道：)
      if (to - part > 2 && s[to - 1] === '道' && FLAGS[s.charCodeAt(to)] & EDGE) to--
    }
    const names = s.slice(from, to).split(DOT)
    const title = names.at(-1)!.length > 1 && isTitle(to) ? s.slice(to, to + 2) : ''
    dot = to - 1
    // (《論語・子罕》 is a book)
    const before = s.slice(Math.max(0, from - 12), from)
    if (!names.every(isOne) || before.lastIndexOf('《') > before.lastIndexOf('》') || !isFromAbroad(names, stops)) continue
    const first = names[0].replace(/^[得可连当](?=..)/, '')
    const last = names.at(-1)!.replace(/(?<=..)[得可连当留]$/, '')
    found.push({ first, rest: names.slice(1, -1).map((name) => name + DOT).join(''), last, title })
  }
  // the shortest way each is written, by what stands on the other side of the dot
  const shortest = (one: 'first' | 'last', other: 'first' | 'last'): void => {
    const ways = new Map<string, Set<string>>()
    for (const name of found) ways.set(name.rest + name[other], (ways.get(name.rest + name[other]) ?? new Set()).add(name[one]))
    for (const name of found) {
      for (let length = 1; length < name[one].length; length++) {
        const shorter = one === 'first' ? name.first.slice(-length) : name.last.slice(0, length)
        if (ways.get(name.rest + name[other])!.has(shorter)) name[one] = shorter
      }
    }
  }
  shortest('first', 'last')
  shortest('last', 'first')
  const whole = new Set<string>()
  const parts = new Set<string>()
  for (const { first, rest, last, title } of found) {
    whole.add(first + DOT + rest + last + title)
    for (const name of [first, last, last + title, ...rest.split(DOT)]) if (name.length > 1) parts.add(name)
  }
  return { whole, parts }
}
const DOT = '・'
/** Whether one of the parts is written as foreign names are. Where the dot is a full stop, that has to be surer: 蘇珊．李, but not 山門．袖裏 */
const isFromAbroad = (names: string[], stops: boolean): boolean => {
  const foreign = names.filter((name) => name.length > 1 && [...name].every((_, i) => isForeign(name, i)))
  return stops ? foreign.length === names.length || foreign.some((name) => [...name].some((c) => ABROAD_ONLY.has(c))) : foreign.length > 0
}
const isForeign = (s: string, i: number): boolean => i >= 0 && i < s.length && !!(FLAGS[s.charCodeAt(i)] & FOREIGN)

/** The names in a book's chapters, as the book writes them, and how often, the most used first. */
export function findNames(chapters: readonly string[]): Map<string, number> {
  const text = chapters.join('\n')
  const stops = isDotted(text)
  const s = plain(text, stops)
  const words = weigh(s, Math.max(2, Math.min(6, Math.round(s.length / 300_000) + 1)))
  // (余戲題其簽曰: in a book told by 余, that is no family name; but 余有達 and 余大先生 are of the Yu family)
  const told = (s.match(/[。，；：「」\n]余[曰与以亦不之为谓乃则见闻笑问至既因遂甚欲知尝始复]/g) ?? []).length
  if (told > 5 && told > s.split('余').length * 0.2) for (const word of words.keys()) if (word[0] === '余') words.delete(word)
  const names = new Set<string>()
  for (const w of words.values()) if (w.sure >= enough(s.length, w.n) && !isRareGuess(w, s.length)) names.add(w.word)
  // both halves of 哈利・波特, where they do anything by themselves
  const { whole, parts } = dotted(s, stops)
  for (const name of whole) names.add(name)
  for (const part of parts) {
    const w = words.get(part)
    if (w && !isCommon(part) && (w.does + w.spoke + w.taken + w.called) / w.n > 0.1) names.add(part)
  }
  // the wife of 周瑞 is 周瑞家的; and 羲 is not all of 王羲之's given name
  for (const name of names) {
    const { n, next } = words.get(name) ?? newWord(name)
    const more = name.length > 2 && name.endsWith('家') ? OF : name.length === 2 && SURNAMES.includes(name[0]) ? OF_OLD : 0
    if (!more || (next.get(more) ?? 0) < Math.max(3, n * 0.85)) continue
    names.delete(name)
    names.add(name + String.fromCharCode(more))
  }
  const givens = new Set([...names].filter((name) => familyOf(name)).map((name) => name.slice(familyOf(name).length)))
  for (const { word, sure } of words.values()) {
    // (not 蒙玉帝, by 玉帝)
    if (names.has(word) || sure < LIKELY || titleOf(word)) continue
    const given = word.slice(familyOf(word).length)
    if ((given.length > 1 && given !== word && names.has(given)) || (word.length === 2 && givens.has(word))) names.add(word)
  }

  // the book says so itself: 曹操，字孟德，
  const styles = new Map<string, number>()
  for (const { index, 1: style } of s.matchAll(/(?:，|者，)表?字([\u3400-\u9fff]{2})[，。；」]/g)) {
    const name = [3, 2, 4].map((length) => s.slice(Math.max(0, index - length), index)).find((word) => names.has(word))
    if (name && !names.has(familyOf(name) + style) && !isCommon(style) && !ORDINARY.has(style)) styles.set(style, 0)
  }
  if (styles.size) {
    const find = nameFinder(styles.keys())
    for (let i = 0; i < s.length - 1; i++) {
      const style = find(s, i)
      if (style) styles.set(style, styles.get(style)! + 1)
    }
    for (const [style, times] of styles) if (times > 2) names.add(style)
  }

  // those that are part of longer ones are looked at again where they stand alone: 阮小 never does
  const inside = new Set<string>()
  for (const name of names) for (let from = 0; from < name.length - 1; from++) for (let to = from + 2; to <= name.length; to++) if (to - from < name.length && names.has(name.slice(from, to))) inside.add(name.slice(from, to))
  const japanese = isJapanese(words)
  if (inside.size) {
    const ends = coverage(s, names)
    const again = new Map([...inside].map((word) => [word, newWord(word)]))
    look(s, again, (from, to) => ends[from] > to || (ends[from] === to && from > 0 && ends[from - 1] === to))
    for (const w of again.values()) {
      if (whole.has(w.word) ? w.n : w.n > 1 && (parts.has(w.word) || sureness(w, words, japanese) >= ((words.get(w.word)?.n ?? 0) > w.n * 10 ? enough(s.length, w.n) : LIKELY))) continue
      names.delete(w.word)
    }
  }

  if (!speakers(names, words)) return new Map()

  const counts = new Map<string, number>()
  const verses = new Map<string, number>()
  const FEW = 20
  const find = nameFinder(names)
  for (let i = 0; i < s.length - 1; i++) {
    const name = find(s, i)
    if (!name) continue
    const written = text.slice(i, i + name.length)
    const n = (counts.get(written) ?? 0) + 1
    counts.set(written, n)
    if (n < FEW && isInVerse(s, i, i + name.length)) verses.set(written, (verses.get(written) ?? 0) + 1)
    i += name.length - 1
  }
  // 龍吟虎嘯，鶴舞猿啼: what is hardly told of but in verses is a thing of theirs
  for (const [name, n] of verses) if (n > counts.get(name)! * 0.3 && counts.get(name)! < FEW) counts.delete(name)
  return new Map([...counts].sort((a, b) => b[1] - a[1]))
}

/**
 * Whether the names are of people who speak, as in a story. In a handbook nobody does (橫排, 範本,
 * 檔案名 are what its sentences are about); in the novels this was made with at least half do.
 */
function speakers(names: ReadonlySet<string>, words: ReadonlyMap<string, Word>): boolean {
  const known = [...names].flatMap((name) => words.get(name) ?? [])
  const speaking = known.filter(({ spoke, next }) => spoke || [...SAID].some((verb) => next.has(verb.charCodeAt(0))))
  return !known.length || speaking.length / known.length >= 0.4
}

/** For each letter, where the name that it is in ends; 0 when it is in none. */
function coverage(s: string, names: Iterable<string>): Uint32Array {
  const ends = new Uint32Array(s.length)
  const find = nameFinder(names)
  for (let i = 0; i < s.length - 1; i++) {
    const name = find(s, i)
    if (name) for (const end = i + name.length; i < end; i++) ends[i] = end
    if (name) i--
  }
  return ends
}
