/**
 * Phrases Pagewell converts from Simplified to Traditional itself, before OpenCC's own (see
 * traditionalWith in chinese.ts), in OpenCC's dictionary text: "簡 繁|簡 繁".
 *
 * Each one puts right a character OpenCC gets wrong in old novels or in the app's own words.
 * They were measured on 西遊記, 水滸傳, 三國演義, 浮生六記 and 論語 turned into Simplified and
 * back, and on modern prose (notes, Wikipedia) the same way: about 600 characters put right,
 * none put wrong but 4 where a novel writes a variant (系 for 繫). An entry is kept narrow
 * enough not to catch modern prose: 云 "says" only before a colon, 丑 the earthly branch
 * only in its set phrases, and the longer phrases after 回归 and 奏准 keep 迴歸分析 and
 * 演奏準備 as they were (the modern cases in tests/chinese.test.ts).
 *
 * The last ones are for a book in Traditional characters with Simplified ones mixed in, as
 * Project Gutenberg's 紅樓夢, 儒林外史 and 東周列國志 are, shown all in Traditional once the
 * reader asks for it. OpenCC's phrases are in Simplified, and a Traditional character beside a
 * Simplified one keeps them from matching (詩云 isn't 诗云): 詩云 became 詩雲, 干淨 幹淨, 州吁
 * 州籲. Each is one that recurs in those three books (of some 880 wrong changes, from 44,000
 * changes made), keyed as they write it; where OpenCC gets the Simplified word wrong as well
 * (判云, 寡人欲, 挨打), that is put right too. A key in characters that Simplified text has as
 * well must not be the end of one modern word and the start of the next: 里克 is in 队里克服 and
 * 房间里克莱尔, 申后 in 三令五申后, 州吁 in 广州吁市民. Those names are kept only after what the
 * book writes before them (named).
 */

/** A name kept as it is after each of these characters, and nowhere else. */
const named = (name: string, before: string): string[] => [...before].map((c) => `${c}${name} ${c}${name}`)

export const PHRASES = [
  // 乾, dry
  '舌干 舌乾',
  '舌头干 舌頭乾',
  '喉干 喉乾',
  '嗓子干 嗓子乾',
  '泪不干 淚不乾',
  '泪不曾干 淚不曾乾',
  '干爷 乾爺',
  '干坤 乾坤',
  '干坎 乾坎',
  // 干, to concern
  '干我甚事 干我甚事',
  '干你甚事 干你甚事',
  '干他甚事 干他甚事',
  '干我何事 干我何事',
  '肯干休 肯干休',
  // 云, says
  '经云： 經云：',
  '书云： 書云：',
  '师云： 師云：',
  '笑云： 笑云：',
  '俗云： 俗云：',
  '旨云： 旨云：',
  // 丑, the earthly branch
  '子、丑 子、丑',
  '丑、寅 丑、寅',
  '正当丑会 正當丑會',
  '丑会终 丑會終',
  '近丑之会 近丑之會',
  // 里, the length
  '千万里 千萬里',
  '十万里 十萬里',
  '百万里 百萬里',
  '数千里 數千里',
  // 裡, in
  '书格里 書格裡',
  '方格里 方格裡',
  '空格里 空格裡',
  '网格里 網格裡',
  '白日里 白日裡',
  '今日里 今日裡',
  '往日里 往日裡',
  '终日里 終日裡',
  // 回, to return; 迴歸 stays for statistics
  '回天 回天',
  '回归 回歸',
  '回归分析 迴歸分析',
  '线性回归 線性迴歸',
  '逻辑回归 邏輯迴歸',
  '回归模型 迴歸模型',
  '回归方程 迴歸方程',
  '回归系数 迴歸係數',
  // 准, approved; 準 stays in 演奏準備 and the like
  '奏准 奏准',
  '奏准备 奏準備',
  '奏准确 奏準確',
  '奏准时 奏準時',
  '奏准则 奏準則',
  // 征, a campaign; 徵 stays for levies
  '征进 征進',
  '征进口 徵進口',
  '征进出口 徵進出口',
  '征旗 征旗',
  // 捨, to give up
  '大舍慈悲 大捨慈悲',
  '大舍恩 大捨恩',
  '舍着命 捨著命',
  '舍着性命 捨著性命',
  '舍着条 捨著條',
  // 繫, to tie
  '系一条 繫一條',
  '系在腰 繫在腰',
  '系在胸 繫在胸',
  '系在手 繫在手',
  '系在右 繫在右',
  '系在左 繫在左',
  '系在树 繫在樹',
  // the forms Taiwan writes
  '斗来粗 斗來粗',
  '三宫妃后 三宮妃后',
  '内宫妃后 內宮妃后',
  '辟尘 辟塵',
  '辟火 辟火',
  '辟水 辟水',
  '辟寒 辟寒',
  '辟暑 辟暑',
  '赤发 赤髮',
  '彩凤 彩鳳',
  '家私 家私',
  '合眼 合眼',
  '合家 合家',
  '向者 向者',
  '倒背着手 倒背著手',
  // where OpenCC joins the wrong two characters: 有隻看, 點明瞭, 不復製, 和麵對
  '有只看 有只看',
  '有只是 有只是',
  '有只要 有只要',
  '有只能 有只能',
  '有只会 有只會',
  '有只想 有只想',
  '有只好 有只好',
  '有只见 有只見',
  '有只听 有只聽',
  '有只在 有只在',
  '有只怕 有只怕',
  '点明了 點明了',
  '查明了 查明了',
  '问明了 問明了',
  '讲明了 講明了',
  '写明了 寫明了',
  '辨明了 辨明了',
  '标明了 標明了',
  '不复制 不複製',
  '不复杂 不複雜',
  '和面对 和面對',
  '和面临 和面臨',
  '和面前 和面前',
  '和面子 和面子',
  '和面积 和面積',
  // in a Traditional book with Simplified characters mixed in: 云, says
  '詩云： 詩云：',
  '歎云： 歎云：',
  '嘆云： 嘆云：',
  '叹云： 嘆云：',
  '絕云： 絕云：',
  '绝云： 絕云：',
  '書云： 書云：',
  '判云： 判云：',
  '偈云： 偈云：',
  '無可云證 無可云證',
  '无可云证 無可云證',
  // ...names: of a man (里克, 州吁, 余大先生), of a queen (申后), of a dynasty (夏后)
  ...named('里克', '。，”“　拜迎敵惟圍聞謂許推'),
  '大夫里克曰 大夫里克曰',
  '大夫里克為 大夫里克為',
  '在里克之 在里克之',
  '于里克 於里克',
  '与里克 與里克',
  '斗里克 鬥里克',
  '埃里克 埃里克',
  ...named('州吁', '。”“！　衛將殺愛謂則說賊惡誤聞遇擒敬送住弟'),
  '公子州吁 公子州吁',
  '生子州吁 生子州吁',
  '于州吁 於州吁',
  '与州吁 與州吁',
  ...named('申后', '。”說廢將進知恐伺得出'),
  '不通申后 不通申后',
  '搜出申后 搜出申后',
  '夏后商周 夏后商周',
  '余大先生 余大先生',
  '余二先生 余二先生',
  '余殷道 余殷道',
  '余有達 余有達',
  '余夔 余夔',
  '余敷道 余敷道',
  '余生員 余生員',
  // ...里, the length (于十 is OpenCC's, and would take the 十)
  '十里之 十里之',
  '于十里之 於十里之',
  '數里 數里',
  // ...了 after 明, not 明瞭 (我回 is OpenCC's, and would take the 回)
  '回明了 回明了',
  '这回明了 這回明瞭',
  '我回明了 我回明了',
  '說明了 說明了',
  '問明了 問明了',
  '稟明了 稟明了',
  '禀明了 稟明了',
  // ...乾, dry, and 干, to concern (不干 is OpenCC's, and would take the 干)
  '干淨 乾淨',
  '不干淨 不乾淨',
  '筍干 筍乾',
  '干轉 乾轉',
  '無干 無干',
  '干連 干連',
  // ...the rest that recur
  '門斗 門斗',
  '長吁 長吁',
  '寡人欲 寡人欲',
  '淨面皮 淨面皮',
  '無精打采 無精打采',
  '連名表章 連名表章',
  '凶報 凶報',
  '凶吉 凶吉',
  '回心 回心',
  '挨打 挨打',
  '丰韻 丰韻',
  '盜跖 盜跖',
  '戚戚 戚戚',
  '游絲 游絲',
  '游魚 游魚'
].join('|')
