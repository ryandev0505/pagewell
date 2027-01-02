// How much a sentence tells of who somebody is. A novel introduces its people in a few ways: it
// says their name (名喚賈蓉, 姓楊名志), what they are to somebody else just before it (林凡的堂兄
// 林浩) or after it (乃江夏人氏, 是林家家主的獨子), and how they look; and where the sentence that
// names them doesn't, the next one often goes on with 他是….
// All of it reads the text as plain() gives it.

import { isSomebody } from './names'
import { KIN } from './words'

/** What stands around a name, as plain() reads it. */
export interface Around {
  /** the sentence up to the name, and after it */
  lead: string
  tail: string
  /** the one after that, if the paragraph has one; `another`: it begins with somebody else's name */
  next: string
  another: boolean
  /** the name stands there as 姓楊名志 */
  whole: boolean
  /** how many others are named in the sentence, and whether one is right beside it */
  others: number
  listed: boolean
  /** it is in what somebody says */
  said: boolean
}

/** What is told of somebody, and how far it goes: in the sentence that names them, or to the end of the next. */
export interface Telling {
  score: number
  /** how much of it is who they are, and not what they do there */
  who: number
  next: boolean
  /** they are there themselves: the story names them, and not one of a list */
  there: boolean
  /** they are one of many that are named one after another */
  listed: boolean
}

const NAMED = /(?:名叫|名唤|名曰|名为|名作|名字叫做?|名字是|叫做|叫作|唤做|唤作|唤名|人称|称为|称作|绰号|外号|诨名|混名|自称|本名|原名|真名|乳名|小名|学名|单名|表字|别号|道号|法名|赐名|取名|起名|(?:^|[，；子女儿姐妹弟兄孙])[小大次乳单闺]?名|(?:^|[，。；：」])(?:表?字|号)|[都皆共][称叫唤](?:他|她)?)(?:是|叫|作|为)?「?$/
/** ...in a family or a company that is told one after another */
const ONE_BY_ONE = /(?:[，、；：][长次幼大二三四五六七八九](?:子|女|的)?|[一两]名|[，、；：府家][长次幼大二三四五六七八九十](?:小姐|公子|姑娘|少?爷))(?:名[叫唤]?|叫|唤|乃|是)?「?$/
const SAME_AS = /[的之]([^，、。；的之]{3,8})[，、](?:[^，、。；的之]{1,4}[，、]){0,3}$/
/** 他叫林凡， but not 叫寶玉來 */
const CALLED = /(?:(?:[他她我您]|[人子女儿孩者生兵婢童]|名字|大家都?|人们都?|都|便|就|也|因)叫(?:他|她|我)?|叫(?:他|她))(?:是|做|作)?「?$/
const ENDS = /^」?(?:[，。；！？、…」]|$)/
/** 是…, 乃…, 本是… and what somebody is, to the end of the clause */
const IS = /^(?:者|这人|此人)?，?(?:他|她|其)?(?:原来|本来|当年|如今|现在|从前|以前|曾经|不过|只|也|便|就|正|都|却|可|本|原|乃|既|又|还)?(?:是|系|乃是|乃|为)((?!一[个又就]?又|一就|[这那][样么里儿时般]|[不否在要想怕为因说什谁怎以从对被让自]|[我你他她](?!的))[^，。；！？：「」…]{2,40})/
/** 姑娘, 太太: called so, and no word of who they are */
const POLITE = /(?:姑娘|太太|夫人|奶奶|老爷|少爷|小姐|先生|妈妈|嬷嬷|姐姐|妹妹|哥哥|嫂子|[大二三]爷|姨妈|姨娘|姥姥|婆婆|公公|爷爷|大人|人)$/
/** ，字玄德，…; ，涿郡人也 */
const AFTER = /^(?:，|者，)([^，。；！？：「」]{2,24})(?=[，。；])/
const COUNTRY = /(?:人氏|人也|之后也?|后裔|出身|之[子女妻妾弟兄姐妹母父孙侄婿徒]也?)$/
const LOOKS = /(?<![先学医书门])生[得的]|长得|生就|身长|身材|身高|面如|面若|面目|面貌|眉目|相貌|模样|容貌|年方|年约|年纪约|年纪不|年纪轻|年已|年近|上下年纪|[一二三四五六七八九十百]岁|十(?:上下|开外|出头|左右|多了)|[快近][一二三四五六七八九]十|(?:一双|一对|两只|有着?|长着|留着|满头|满脸|一脸|一头|一部|一张)[^，。]{0,8}(?:眼|须|胡|发|脸)|眼睛(?:很|又|下面|像|是)|头发(?:很|又|已|都|全|花|蓬|乱)|鼻子|身穿|头戴|打扮/
/** what they do for a living, whom they married, what they are like */
const LIFE =
  /^.{0,10}?(?:在[^，。]{1,12}?(?:做事|当差|教书|念书|读书|工作|上班|当了|做了|当过|做过|学过|念过|读过|学习)|(?:当|做)[过了][^，。]{0,10}[年官兵师役]|住在|家住|寄住|寄居|(?:靠|以)[^，。]{1,10}(?:为生|糊口|餬口|过活|度日)|嫁给|嫁与|嫁了|娶了|许[配与给]|收养)|^(?:这个?人|为人|自幼|自小|从小(?![一-鿿]{0,2}[巷路屋阁门店镇村城山楼房径道窗箱盒桌床船车铺])|素来|素性|素日|向来|一向|生性|性情|性子|平日|平生|本来?姓)/
/** a sentence without a subject that goes on with the one before */
const GOES_ON = /^(?:只见)?(?:生得|长得|身长|身高|身材|面如|年方|年约|年纪|约莫|大约|[一二三四五六七八九十]{1,3}[来多]?岁|头戴|身穿|穿着)/
const PRONOUN = /^(?:他|她|此人|这人|那人|其人|这位)/
/** Whether the words before a name say that it is one, or what the one of that name is. */
export const isNamedAfter = (lead: string): boolean => NAMED.test(lead) || CALLED.test(lead) || somebodyAtEnd(lead) > 0
const REVEALED = /(?:原来|正|却|乃|就|便|竟|竟然|果然|不是别人，[正乃]|[这那此]人|[他她])是[^，。]{0,10}$/

/** The length of the word for somebody at the end of some words: 堂兄 of 正是林凡的堂兄, 子 of 賈政之子. */
function somebodyAtEnd(words: string): number {
  for (let length = Math.min(5, words.length); length > 1; length--) if (isSomebody(words.slice(-length))) return length
  return /[之的其长次幼][子女妻妾弟兄姐妹母父媳婿侄孙徒]$/.test(words) ? 1 : 0
}

const KINDRED = new Set(KIN)

/** What the words after 是 make of somebody. */
function predicate(words: string): number {
  // 是開碼頭的, but not 是知道的
  // (鄉下來的)
  if (/的$/.test(words)) return (/^[开卖做种当打教唱写管养跑拉撑摆演搞学]/.test(words) && words.length < 9) || /(?:来|出身|长大|出来)的$/.test(words) ? 3.5 : 0
  const told = words.replace(/[了呢吧啊呀哩]$/, '')
  if (somebodyAtEnd(told) || COUNTRY.test(told) || /(?:之人|的人|人|者|高手|把子|之流|一员|领袖|至交|之交|至亲)$/.test(told)) return 5
  if (THING.test(told)) return 0
  return /^(?:一?[个名位员](?!又|个|大)|[^的]{1,16}[的之])/.test(words) ? 3.5 : 1
}
/** 是個痰症 */
const THING = /[症病疾事物话意思理故时候日年月天处方字诗文章书信钱银两次回样法计声色味心气命]$/

/** of more than one: 都是我們詩會中領袖, 這兩人本是老殘的至友 */
const PLURAL = /^(?:(?:他们|她们|这|那|此)?(?:[两二三四五六七八九十几数][个位]?(?:人|兄弟|弟兄|姐妹|姊妹)?)?(?:原|本|也|却)?(?:都|皆|俱|均|全)(?:是|系|乃)|(?:他们|她们|(?:这|那|此)[两二三四五六七八九十几数][个位]?(?:人|兄弟|弟兄|姐妹|姊妹)?|[两二三四五六七八九十几数][个位]人?)(?:原来?|本来?|乃|就|便)?(?:是|系|乃))([^，。；！？：「」]{2,24})/


/** 李四哥，許久不見; 林凡！ */
const CALL_ON = /^(?:[老大小]?[哥兄弟姐妹爷叔伯婶嫂翁公姑]|贤[弟侄]|仁兄|先生|姑娘|相公|大人|少爷|儿){0,3}(?:[，！？。…、」]|$)/
/** ...and what makes it none: 是林凡。 */
const CALLS = /(?:^|[，。！？；…：「」、])$/

/** An office, a trade: 做過福建知府, 開頭巾店 */
const OFFICE = /(?:现任|曾任|历任|做过|当过|做着|官拜|官至|选了|补了|升了|升任|授了?|封为|拜为|立为|[开管](?:着|了|个|一[个间家])[^，。]{0,8}[店铺行馆庄坊])[^，。；]{2,14}/
/** What people do all day and what tells nobody from anybody: 笑道, 走了進來, 點了點頭 */
const ANYBODY = /^(?:[便又也就才都只因乃却忙急遂即则方还正已不]|[连慌赶]忙|听[了说见罢]|见了|看了|在旁|随即|当下|笑(?:着|嘻嘻地?)?|上前|一面|再三){0,4}(?:[说道问答笑曰叹喊叫喝哭看望听见想走坐站跪起来去点摇回低抬进出到谢拜]|应[了诺声道]|大[喜怒惊笑]|[^，。；]{0,3}(?:道|说|曰|问)(?:：|$))/
/** What somebody says of themselves: 我是湖州人, 小弟在城裏開個書店 */
const OF_SELF = /(?:^|[，。！；])(?:我|小弟|小的|小人|在下|老夫|老汉|老身|贫僧|贫道|小僧|小道|小生|学生|晚生|奴家?|妾身?|俺|咱|弟子|末将|侄女|小女子?)们?(?:本|原|乃|就|便|也|却|家|自幼|从小|向来|一向){0,3}(?:(姓|名叫|叫做?|住在|家住|在[^，。]{1,10}(?:做|开|当|教|住)|[开做当][了过着]?[^，。]{1,12}(?:店|铺|官|师|生意|买卖|差))|[是系乃]([^，。；！？：「」]{2,40}))/
/** Whom they are spoken to as: 向蘧公孫道：「賢侄陪楊先生坐著」. (哥哥 and 兄弟 are anybody.) */
const SPOKEN_TO_AS = /^(?:我的?|好)?(?:[贤表内外侄甥]{1,2}[兄弟侄甥婿妹姐子儿]|[表堂师]?[叔伯舅姨姑][父母爹妈]?|叔叔|伯伯|舅舅|姑姑|姑妈|爹爹?|父亲|母亲|爸爸?|妈妈?|娘|[爷奶]{2}|祖父|祖母|外公|外婆|孩儿|我儿|儿啊?|女儿|女婿|徒弟|徒儿|师[父傅尊兄弟姐妹]|恩师|老师|主[人公]|娘子|相公|夫人|丈人|岳父|岳母|亲家)(?=[^，。！？]{0,12}[，。！？]|[^，。！？]*$)/
/** 想起大鳳, 聽說大鳳 */
const NOT_THERE = /(?:不[见在]|[想说提谈记问听]起|[想谈说提]到|听说|惦记着?|梦见|忘[了记]|等着?|写信给)$/
/** Where a chapter breaks off: 不知林凡性命如何，且聽下回分解 */
const BREAKS_OFF = /性命如何|且[听看]下回|下回分解|有分教|毕竟.{0,16}(?:如何|怎生|何人)/

/** The words of one speaker, or of the story, that a name stands in: what somebody else says around them tells nothing of it. */
function own({ lead, tail, said }: Around): [string, string] {
  if (!said) return [lead.replace(/^.*[」"](?=.)/, ''), tail.split(/[「"]/, 1)[0]]
  const from = Math.max(lead.lastIndexOf('「'), lead.lastIndexOf('"'))
  const to = tail.search(/[」"]/)
  return [lead.slice(from + 1), to < 0 ? tail : tail.slice(0, to + 1)]
}

/** Whether somebody without a name is met in some words, whom 他 may be from there on: 雨薇在巷口看見一個男人。他很年輕 */
export const hasAnother = (words: string): boolean => /[一两几][个位名](?:[^，。；]{0,8}的)?[^，。；的]{0,4}(?:人|男子|女子|汉子|孩子?|青年|少年|老头|姑娘|小姐|先生|太太|军官|警察)/.test(words)

/** How much a sentence about 他 tells of who he is: 他是鄉下來的; 0 when that is next to nothing. */
export function toldOfPronoun(sentence: string): number {
  if (!PRONOUN.test(sentence)) return 0
  const words = sentence.replace(PRONOUN, '')
  const is = IS.exec(words)
  const told = (is ? predicate(is[1]) * 0.8 : 0) + (LOOKS.test(sentence) ? 1.5 : 0) + (LIFE.test(words) || OFFICE.test(words) ? 2 : 0)
  return told >= 1.5 ? told : 0
}

/** How much of who somebody is their name's sentence tells, and the one after it. */
export function tellingOf(around: Around): Telling {
  const { next, whole, others, listed, said } = around
  const [lead, tail] = own(around)
  const alone = !others
  let score = 0
  let goesOn = false
  const named = whole || NAMED.test(lead) || (CALLED.test(lead) && ENDS.test(tail)) || (/以「?$/.test(lead) && /^」?[为作][名号]/.test(tail))
  if (named) score += 5
  // 大女名叫掌紅珠、次掌乘珠; 一名宰玉蟾
  else if (others && ONE_BY_ONE.test(lead)) score += 3.5
  // 探春的丫頭待書，翠墨
  else if (listed && [2, 3].some((length) => isSomebody(SAME_AS.exec(lead)?.[1].slice(0, length) ?? ''))) score += 3.5
  // 聘武林參軍鄴老爺小姐鄴芳春為妻
  else if (/^[为作做](?:妻|妾|妇|室|媳|婿|儿|子|女|徒|师)/.test(tail)) score += 4

  // what they are to somebody: 林凡的堂兄林浩, 議郎蔡邕
  // (我還有一個哥哥，詹姆斯。 but not …的老頭子，阿Q也下了跪)
  const before = ENDS.test(tail) ? lead.replace(/，$/, '') : lead
  // (只有一個女兒，就是大鳳; 車廠子的主人是馬四爺)
  const ends = before.replace(/(?:，?(?:[就便乃正即]是|叫)|是)?「?$/, '')
  const word = somebodyAtEnd(ends)
  if (word) {
    const from = ends.slice(0, -word)
    if (/[的之其他她我]$/.test(from) || word === 1 || /(?:是|叫)「?$/.test(before)) score += 4
    else if (!POLITE.test(before)) score += from.length > 2 && !/[，。]$/.test(from) ? 3 : 2
  }

  const is = IS.exec(tail)
  const after = AFTER.exec(tail)
  const all = others ? tail.split(/[，；。」]/, 5).slice(1).map((clause) => PLURAL.exec(clause)).find(Boolean) : undefined
  if (is) score += predicate(is[1])
  else if (after && /^(?:表)?字|^(?:别|道)?号/.test(after[1])) score += 4
  else if (after && (COUNTRY.test(after[1]) || somebodyAtEnd(after[1]))) score += 3.5
  else if (all) score += predicate(all[1]) * 0.8
  // (…往外瞧時，看是一個十六七歲的丫頭: it is she who is told of)
  const seen = tail.split(/[看见瞧望][着了]?(?:时|是|那|这|一|有)/, 1)[0]
  const near = seen.split(/[，；：]/, 3).join('，')
  // (what stands before a name is of somebody else, who looks at them: …有五十來歲光景，見了子平)
  if (LOOKS.test(near)) score += 2
  else if (LOOKS.test(lead) && (named || word)) score += 1
  // (她是林凡從小訂下的未婚妻, 正是林凡的堂兄: of somebody else)
  const another = /[是乃系为]$/.test(lead) && /^[^，。；！？]*[的之]/.test(tail)
  if ((LIFE.test(tail) || OFFICE.test(near)) && !another) score += 2
  // (錢麻子老婆, 錢麻子的老婆: it is she who is told of)
  const belongs = /^[的之]/.test(tail) || [2, 3].some((length) => KINDRED.has(tail.slice(0, length)))
  if (REVEALED.test(lead) && !another) score += 1.5

  // 他是林家家主林嘯的獨子; 都是我們詩會中領袖; 「那個薛鄉紳？」黃老爹道：「他是做過知府…」
  const asked = /^(?:是(?:谁|何人|什么人|甚么人|那个|哪个))?[」”]?？/.test(tail)
  const answer = asked ? next.replace(/^[^「」。]{0,12}：?「/, '') : next
  const both = PLURAL.exec(next)
  if (both) {
    const more = predicate(both[1]) * 0.8
    if (more >= 1.5) {
      score += more
      goesOn = true
    }
  } else if (next && PRONOUN.test(answer) && (asked || (!hasAnother(tail) && (alone || !/[一-鿿]/.test(lead)) && !around.another))) {
    const more = toldOfPronoun(answer)
    if (more) {
      score += more + (asked ? 3 : 0)
      goesOn = true
    }
  } else if (next && alone && GOES_ON.test(next)) {
    score += 1.5
    goesOn = true
  }

  const who = score
  // somebody asked for, called, or one of a list, is not told of
  // (不瞞匡先生你說，小弟賤號叫做景蘭江)
  const called = said && !named && !is && ((CALLS.test(lead) && CALL_ON.test(tail)) || /^[你您]/.test(tail))
  if (asked) score -= 3
  else if (called) score -= 2.5

  // (四公子章蓉之妻鄴芳春、五公子…: what is said of each in a list is told all the same)
  if (others > 3 && listed) score -= score > 3 ? 1.5 : others > 8 ? 5 : 2
  else if (others > 8) score -= score > 3 ? 1.5 : 5
  else if (others > 4) score -= score > 3 ? 0 : 1.5
  else if (listed) score -= 1
  if (BREAKS_OFF.test(tail)) score -= 1.5

  // the story itself, with somebody in it who does something that not everybody does, rather than a word or two of talk
  const subject = !belongs && !called && /(?:^|[，。；！？：」])[^，。；！？：「」]{0,4}$/.test(lead)
  const acts = seen.split(/[。！？」]/, 1)[0].split(/[，；：]/).filter((clause) => clause.length > 2 && !ANYBODY.test(clause)).length
  if (subject && !listed && acts) score += 0.5 + 0.3 * Math.min(3, acts) + (others && others < 4 ? 0.2 : 0)
  if (said) score += named || /[我叫]$/.test(lead) ? 0 : -1
  else {
    score += subject ? 0.9 : 0.6
    const speech = /^[^。！？「]{0,40}[：，]「([^」]*)/.exec(around.tail)
    if (speech) {
      if (subject && !listed && !acts) score -= 0.4
      const self = subject ? OF_SELF.exec(speech[1]) : undefined
      if (self) score += self[1] ? 2 : predicate(self[2]) * 0.6
      if (SPOKEN_TO_AS.test(speech[1])) score += subject ? 0.8 : /[向对叫问与同]$/.test(lead) ? 1.6 : 0
    }
  }
  return { score, who: Math.max(0, Math.min(who, score)), next: goesOn, there: !said && !listed && others < 9 && !belongs && !NOT_THERE.test(lead), listed: others > 8 || (others > 3 && listed) }
}
