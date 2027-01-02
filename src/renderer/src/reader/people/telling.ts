// How much a sentence tells of who somebody is. A novel introduces its people in a few ways: it
// says their name (名喚賈蓉, 姓楊名志), what they are to somebody else just before it (林凡的堂兄
// 林浩) or after it (乃江夏人氏, 是林家家主的獨子), and how they look; and where the sentence that
// names them doesn't, the next one often goes on with 他是….
// All of it reads the text as plain() gives it.

import { isSomebody } from './names'

/** What is told of somebody, and how far it goes: in the sentence that names them, or to the end of the next. */
export interface Telling {
  score: number
  next: boolean
}

const NAMED = /(?:名叫|名唤|名曰|名为|名作|名字叫做?|名字是|叫做|叫作|唤做|唤作|唤名|人称|称为|称作|绰号|外号|诨名|混名|自称|本名|原名|真名|乳名|小名|学名|单名|表字|别号|道号|法名|赐名|取名|起名)(?:是|叫|作|为)?「?$/
/** 他叫林凡， but not 叫寶玉來 */
const CALLED = /(?:(?:[他她我您]|[人子女儿孩者生兵婢童]|名字|大家都?|人们都?|都|便|就|也|因)叫(?:他|她|我)?|叫(?:他|她))(?:是|做|作)?「?$/
const ENDS = /^」?(?:[，。；！？、…」]|$)/
/** 是…, 乃…, 本是… and what somebody is, to the end of the clause */
const IS = /^(?:者|这人|此人)?，?(?:他|她|其)?(?:原来|本来|当年|如今|现在|从前|以前|曾经|不过|只|也|便|就|正|都|却|可|本|原|乃|既|又|还)?(?:是|系|乃是|乃|为)((?!一[个又就]?又|一就|[这那][样么里儿时]|[不否在要想怕为因说什谁怎以从对被让自]|[我你他她](?!的))[^，。；！？：「」…]{2,40})/
/** 姑娘, 太太: called so, and no word of who they are */
const POLITE = /(?:姑娘|太太|夫人|奶奶|老爷|少爷|小姐|先生|妈妈|嬷嬷|姐姐|妹妹|哥哥|嫂子|[大二三]爷|姨妈|姨娘|姥姥|婆婆|公公|爷爷|大人|人)$/
/** ，字玄德，…; ，涿郡人也 */
const AFTER = /^(?:，|者，)([^，。；！？：「」]{2,24})(?=[，。；])/
const COUNTRY = /(?:人氏|人也|之后也?|后裔|出身|之[子女妻妾弟兄姐妹母父孙侄婿徒]也?)$/
const LOOKS = /(?<![先学医书门])生[得的]|长得|生就|身长|身材|身高|面如|面若|面目|面貌|眉目|相貌|模样|容貌|年方|年约|年纪约|年纪不|年纪轻|年已|年近|上下年纪|[一二三四五六七八九十百]岁|三十出头|(?:一双|一对|两只|有着?|长着|留着|满头|满脸|一脸|一头|一部|一张)[^，。]{0,8}(?:眼|须|胡|发|脸)|眼睛(?:很|又|下面|像|是)|头发(?:很|又|已|都|全|花|蓬|乱)|鼻子|身穿|头戴|打扮/
/** what they do for a living, whom they married, what they are like */
const LIFE =
  /^.{0,10}?(?:在[^，。]{1,12}?(?:做事|当差|教书|念书|读书|工作|上班|当了|做了|当过|做过)|(?:当|做)[过了][^，。]{0,10}[年官兵师役]|住在|家住|寄住|寄居|(?:靠|以)[^，。]{1,10}(?:为生|糊口|餬口|过活|度日)|嫁给|嫁与|嫁了|娶了|许配|收养)|^(?:这个?人|为人|自幼|自小|从小|素来|素性|素日|向来|一向|生性|性情|性子|平日|平生|本来?姓)/
/** a sentence without a subject that goes on with the one before */
const GOES_ON = /^(?:只见)?(?:生得|长得|身长|身高|身材|面如|年方|年约|年纪|约莫|大约|[一二三四五六七八九十]{1,3}[来多]?岁|头戴|身穿|穿着)/
const PRONOUN = /^(?:他|她|此人|这人|那人|其人|这位)/
/** Whether the words before a name say that it is one, or what the one of that name is. */
export const isNamedAfter = (lead: string): boolean => NAMED.test(lead) || CALLED.test(lead) || somebodyAtEnd(lead) > 0
const REVEALED = /(?:原来|正|却|乃|就|便|竟|竟然|果然|不是别人，[正乃])是[^，。]{0,10}$/

/** The length of the word for somebody at the end of some words: 堂兄 of 正是林凡的堂兄, 子 of 賈政之子. */
function somebodyAtEnd(words: string): number {
  for (let length = Math.min(5, words.length); length > 1; length--) if (isSomebody(words.slice(-length))) return length
  return /[之的其长次幼][子女妻妾弟兄姐妹母父媳婿侄孙徒]$/.test(words) ? 1 : 0
}

const somebodyAtStart = (words: string): boolean => [2, 3].some((length) => isSomebody(words.slice(0, length)))

/** What the words after 是 make of somebody. */
function predicate(words: string): number {
  // 是開碼頭的, but not 是知道的
  if (/的$/.test(words)) return /^[开卖做种当打教唱写管养跑拉撑摆演搞学]/.test(words) && words.length < 9 ? 3.5 : 0
  const told = words.replace(/[了呢吧啊呀哩]$/, '')
  if (somebodyAtEnd(told) || COUNTRY.test(told) || /(?:之人|的人|人|者|高手|把子|之流|一员)$/.test(told)) return 5
  return /^(?:一?[个名位员](?!又|个|大)|[^的]{1,16}[的之])/.test(words) ? 3.5 : 1
}

/**
 * @param lead the sentence up to the name
 * @param tail ...and after it
 * @param next the sentence after that, if the paragraph has one
 * @param whole the name stands there as 姓楊名志
 * @param alone nobody else is named in the sentence
 */
export function tellingOf(lead: string, tail: string, next: string, whole: boolean, alone: boolean): Telling {
  let score = 0
  let goesOn = false
  if (whole || NAMED.test(lead) || (CALLED.test(lead) && ENDS.test(tail))) score += 5

  // what they are to somebody: 林凡的堂兄林浩, 議郎蔡邕
  // (我還有一個哥哥，詹姆斯。 but not …的老頭子，阿Q也下了跪)
  const before = ENDS.test(tail) ? lead.replace(/，$/, '') : lead
  const word = somebodyAtEnd(before.replace(/「$/, ''))
  if (word) {
    const from = before.replace(/「$/, '').slice(0, -word)
    if (/[的之其他她我]$/.test(from) || word === 1) score += 4
    else if (!POLITE.test(before)) score += from.length > 2 && !/[，。]$/.test(from) ? 3 : 2
  }

  const is = IS.exec(tail)
  const after = AFTER.exec(tail)
  if (is) score += predicate(is[1])
  else if (after && /^(?:表)?字|^(?:别|道)?号/.test(after[1])) score += 4
  else if (after && (COUNTRY.test(after[1]) || somebodyAtEnd(after[1]))) score += 3.5
  const near = tail.split('「', 1)[0].split(/[，；：]/, 3).join('，')
  if (LOOKS.test(near)) score += 2
  else if (LOOKS.test(lead)) score += 1
  // (她是林凡從小訂下的未婚妻, 正是林凡的堂兄: of somebody else)
  const another = /[是乃系为]$/.test(lead) && /^[^，。；！？]*[的之]/.test(tail)
  if (LIFE.test(tail) && !another) score += 2
  if (/^的/.test(tail) && somebodyAtStart(tail.slice(1))) score += 0.8
  if (REVEALED.test(lead) && !another) score += 1.5

  // 他是林家家主林嘯的獨子
  if (next && PRONOUN.test(next) && (alone || !/[一-鿿]/.test(lead))) {
    const on = IS.exec(next.replace(PRONOUN, ''))
    const more = (on ? predicate(on[1]) * 0.8 : 0) + (LOOKS.test(next) ? 1.5 : 0) + (LIFE.test(next.replace(PRONOUN, '')) ? 2 : 0)
    if (more >= 1.5) {
      score += more
      goesOn = true
    }
  } else if (next && alone && GOES_ON.test(next)) {
    score += 1.5
    goesOn = true
  }

  // somebody asked for, or one of a list, is not told of
  if (/^[」”]?？/.test(tail)) score -= 3
  if (/、$/.test(lead) || /^、/.test(tail)) score -= 1
  return { score, next: goesOn }
}
