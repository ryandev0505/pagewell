// Who the people of a Chinese novel are, told from its own text: the names in it.

export const SURNAMES =
  '趙钱錢孙孫李周吳吴鄭郑王馮冯陳陈褚衛卫蔣蒋沈韓韩楊杨朱秦許许何呂吕施張张孔曹嚴严華华金魏陶姜謝谢鄒邹蘇苏潘葛范彭魯鲁韋韦馬马方袁柳史唐薛雷賀贺湯汤羅罗畢毕郝安常樂于傅齊齐康伍余顧顾孟黃黄穆蕭萧尹姚汪毛狄臧戴宋龐庞熊紀纪舒屈項项祝董梁杜阮藍蓝賈贾江童郭梅林鍾钟徐邱高夏蔡田樊胡凌霍萬万柯管盧卢莫丁鄧邓洪包石崔程邢裴陸陆翁荀甄封儲靳焦巴谷車侯班仇武符劉刘景詹龍龙葉叶黎薄白蒲卓藺屠蒙池喬乔聞闻党翟譚谭勞姬申冉桑桂牛燕尚溫温莊庄晏柴瞿閻阎慕連连茹習习艾容向古易廖庾耿滿匡寇廣祿闕蔚巩聶聂晁勾敖融冷辛簡简饒曾關关尤晴襲鶯紫雪雯探迎惜'
export const DOUBLE = ['司馬', '司马', '諸葛', '诸葛', '歐陽', '欧阳', '夏侯', '上官', '令狐', '獨孤', '独孤', '慕容', '皇甫', '公孫', '公孙', '尉遲', '尉迟', '東方', '东方', '南宮', '南宫', '西門', '西门', '百里', '東郭', '端木', '軒轅', '轩辕', '宇文', '長孫', '长孙', '呼延', '鍾離', '钟离', '太史', '澹台']
/** What no name has in it. */
const NEVER = new Set('我你您他她它們们的了是不在有也都就又便忙因只這这那個个何如此來来去上下人一二兩两說说道聽听見见看笑問问着著得把被對对和與与時时想心聲声之其為为以而則则乃即若雖虽或且所者矣焉乎哉吾汝爾尔卿曰自從从向由往到至皆各每再更最很太還还沒没啊呢嗎吗吧哦呀啦嘛麼么什甚怎誰谁哪幾几些已曾將将要會会能可該该當当應应須须必定正方才剛刚忽便遂聞闻言'.replace(/[方將当當會]/g, ''))
/** Words of a story that stand where a name could: what is done, when, where, and people by the dozen. */
const ORDINARY = new Set(
  ('點頭 点头 搖頭 摇头 回頭 回头 抬頭 抬头 低頭 低头 叩頭 叩头 磕頭 商議 商议 尋思 寻思 回報 回报 分付 吩咐 高叫 大叫 施禮 施礼 近前 上前 向前 常言 俗語 紀念 纪念 口裏 口里 口中 心中 心裏 心里 半日 連夜 连夜 當下 当下 大家 左右 周圍 周围 眾人 众人 丫頭 丫头 丫鬟 婆子 老婆子 小丫頭 小丫头 小丫頭子 小丫鬟 眾丫鬟 小廝 小厮 大夫 太醫 酒保 莊客 庄客 軍士 军士 軍漢 军汉 士兵 小軍 嘍囉 小嘍囉 大漢 大汉 婦人 妇人 女子 男子 少年 老者 老兒 老儿 老人 孩子 女人 男人 妖精 妖怪 妖魔 怪物 魔王 小妖 老妖 老魔 老怪 妖邪 妖王 神將 童子 使者 侍者 長者 和尚 道士 店家 公人 差人 客人 主人 家人 下人 僕人 方纔 方才 白光 小鴨 呵呵 哈哈 淫婦 賊禿 好漢 好汉 英雄 大喜 大怒 大驚 陪笑 冷笑 連忙 忽然 於是 然後 因此 如今 原來 果然 自己 別人 旁人 有人 眾官 百官 群臣 部將 洒家 貧僧 小僧 老夫 小人 在下 奴家 本官 小可 老身 寡人 貧道 官人 眾人 眾神 夫人 主人 太太 文武 探馬 哨馬 先鋒 敗軍 老旦').split(' ')
)
/** ...but at the end of one that is a title or a way to call somebody */
const TITLES = '太爺|太爷|老爺|老爷|太太|奶奶|姑娘|公子|小姐|少爺|少爷|夫人|先生|師父|师父|師兄|师兄|師姐|师姐|道長|道长|大人|將軍|将军|丞相|員外|员外|大王|大聖|大圣|長老|长老|菩薩|菩萨|真人|掌門|掌门|媽媽|妈妈|姥姥|嬤嬤|嬷嬷|大嫂|嫂子|大哥|大姐|大爺|大爷|二爺|二爷|三爺|三爷|七爺|七爷|醫生|医生|老師|老师|經理|经理|總裁|总裁|隊長|队长|[一二三四五六七八九大小]?[爺爷媽妈嫂嬸婶姑叔伯哥姐妹娘婆公]'
const SAID = '(?:說道|说道|問道|问道|答道|笑道|喝道|叫道|罵道|骂道|嘆道|叹道|歎道|喊道|冷道|怒道|應道|应道|奏|諫|谏|曰|道|說|说|問|问|答|喊|叫)'
const HOW =
  '(?:冷笑|大笑|微笑|苦笑|陪笑|賠笑|含笑|淡淡|冷冷|輕輕|轻轻|緩緩|缓缓|笑|忙|急|驚|惊|怒|喜|便|又|也|才|就|都|只|因|乃|亦|復|复|聽了|听了|聽|听|大喝|大叫|大怒|大驚|大惊|大喜|喝|叫|哭|罵|骂|低聲|低声|輕聲|轻声|大聲|大声|厲聲|厉声|連忙|连忙|接著|接着|慢慢的|忽然|高興的|對他|對我|等){0,4}'
/** Two letters that are something done, or a time, and no name. */
const VERBS = /[看走坐站起說说叫打拿放開开出入進进回過过住去來来吃喝睡醒哭喊想覺觉望聽听退殺杀飛飞跳跑追砍射斬斩搶抢罷罢畢毕完後后前中內内外裡里裏日夜時时年月天晚早朝次番遍聲声話话語语令命引領领率帶带使]|^[初次第每某今昨明後隔當先再又復忙急慌疾猛連接隨同齊拜謝告辭別傳喚請邀]/
/** What people do right after they are named. */
const DOES = new Set('道說说曰笑問问答聽听見见忙便走坐站起哭罵骂喝叫想看拿點点搖摇嘆叹歎回低抬轉转伸皺皱冷微乃大急怒也又正在把將将'.split(''))

const count = (text: string, word: string): number => {
  let n = 0
  for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + word.length)) n++
  return n
}

const words = new Intl.Segmenter('zh', { granularity: 'word' })
/** Whether the browser's own list has it as one word (许多, 東西; some famous names as well). */
const isWord = (name: string): boolean => [...words.segment(name)].length === 1

const clean = (name: string, heard = false): boolean => {
  if (ORDINARY.has(name) || /^[眾众諸诸多群兩两]/.test(name) || /[軍军兵]$/.test(name)) return false
  const title = name.match(new RegExp(`(?:${TITLES})$`))
  const double = DOUBLE.some((d) => name.startsWith(d)) ? 2 : 0
  const own = (title && title.index! > 0 ? name.slice(0, title.index) : name).slice(double) || name
  return !!own && ![...own].some((c) => NEVER.has(c) && !(heard && (c === '者' || c === '人')))
}

/** The names in a book, most often used first. */
export function findNames(chapters: string[]): Map<string, number> {
  const text = chapters.join('\n')
  const spoke = new Map<string, number>()
  const hear = (re: RegExp): void => {
    for (const m of text.matchAll(re)) spoke.set(m[1], (spoke.get(m[1]) ?? 0) + 1)
  }
  hear(new RegExp(`(?:^|[。！？；，、：．」”"』）)\\n…—])([\\u3400-\\u9fffＡ-Ｚ A-Z]{1,4}?)${HOW}${SAID}[^。！？「“”」\\n]{0,8}[：:，,]?[「“"『]`, 'gm'))
  hear(new RegExp(`[」”"』]([\\u3400-\\u9fffＡ-Ｚ A-Z]{1,4}?)${HOW}${SAID}`, 'gm'))

  const found = new Map<string, number>()
  const least = Math.max(3, Math.min(6, Math.round(text.length / 150_000)))
  for (const [name, n] of spoke) if (name.length >= 2 && n >= least && clean(name, true)) found.set(name, count(text, name))

  // those who are named with a surname, or a title, and do what people do
  const starts = `(?:${DOUBLE.join('|')}|[${SURNAMES}]|[老小阿])`
  const given = new Map<string, { n: number; does: number; after: Set<string>; before: Set<string> }>()
  const note = (name: string, at: number): void => {
    const g = given.get(name) ?? { n: 0, does: 0, after: new Set(), before: new Set() }
    given.set(name, g)
    g.n++
    const next = text[at + name.length]
    if (DOES.has(next)) g.does++
    g.after.add(next)
    g.before.add(text[at - 1])
  }
  const first = new RegExp(`(?=(${starts})([\\u3400-\\u9fffA-ZＡ-Ｚ]{1,3}))`, 'g')
  for (const m of text.matchAll(first)) for (let n = 1; n <= m[2].length; n++) note(m[1] + m[2].slice(0, n), m.index)
  const titled = new RegExp(`^${starts}[\\u3400-\\u9fff]?(?:${TITLES})$`)
  for (const [name, { n, does, after, before }] of given) {
    if (n < Math.max(4, least) || found.has(name) || !clean(name) || (!titled.test(name) && isWord(name))) continue
    const share = does / n
    const double = DOUBLE.some((d) => name.startsWith(d))
    if (name.length > (double ? 4 : 3) && !titled.test(name)) continue
    if (after.size < 4 || before.size < 4) continue
    // (more often a place: 柴桑郡, 東昌府)
    if (/[郡縣县州府城寨莊庄村鎮镇山河江湖海國国寺廟庙關关橋桥路街宮宫殿樓楼閣阁峰嶺岭洞谷島岛]$/.test(name) && share < 0.34) continue
    if (share >= (titled.test(name) ? 0.08 : 0.16)) found.set(name, n)
  }

  // and anybody else who often begins a sentence and then does something: 七斤, 閏土
  const some = new Map<string, { n: number; does: number; starts: number }>()
  for (const m of text.matchAll(/(?<=(^|[。！？；，、：」”"』\n．]))[\u3400-\u9fffA-ZＡ-Ｚ]{2,4}/g)) {
    for (const length of [2, 3]) {
      if (m[0].length < length) continue
      const name = m[0].slice(0, length)
      const one = some.get(name) ?? { n: 0, does: 0, starts: 0 }
      some.set(name, one)
      one.starts++
      if (DOES.has(text[m.index + length])) one.does++
    }
  }
  for (const [name, { starts, does }] of some) {
    if (starts < Math.max(5, least) || does < 3 || does / starts < 0.2 || found.has(name) || !clean(name) || isWord(name) || VERBS.test(name)) continue
    const n = count(text, name)
    if (starts / n >= 0.25) found.set(name, n)
  }

  // 寶玉笑 is 寶玉 with something he does; 賈寶 is the half of 賈寶玉
  for (const name of [...found.keys()].sort((a, b) => b.length - a.length)) {
    const n = found.get(name)!
    const short = name.slice(0, -1)
    if (found.has(short) && !titled.test(name)) {
      const s = found.get(short)!
      // the shorter one hardly ever stands without the last letter: it is no name of its own
      if (n > s * 0.7) found.delete(short)
      else if (DOES.has(name.at(-1)!) || n < s * 0.12) found.delete(name)
    }
  }
  for (const name of [...found.keys()]) {
    const longer = [...found.keys()].filter((other) => other !== name && other.startsWith(name) && !titled.test(other))
    const inside = longer.reduce((sum, other) => sum + found.get(other)!, 0)
    if (inside > found.get(name)! * 0.85) found.delete(name)
  }
  return new Map([...found].sort((a, b) => b[1] - a[1]))
}

