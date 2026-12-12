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
 */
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
  '和面积 和面積'
].join('|')
