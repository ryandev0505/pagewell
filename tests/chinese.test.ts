import { describe, expect, it } from 'vitest'
import { stripSoftHyphens } from '../src/renderer/src/reader/engine/hyphenation'
import {
  convertName,
  cornerQuotes,
  curlyQuotes,
  tidyCjkSpaces,
  verticalMarkup,
  endsWithFullStops,
  equalLengthTerms,
  fullWidthPunctuation,
  isChineseText,
  lengthKeeping,
  loadDisplayConverter,
  loadOneForm,
  loadSimplified,
  loadSimplifiedDisplay,
  loadTraditional,
  looksMixed,
  looksSimplified,
  looksTraditional,
  offeredConversion,
  readsAsSimplified,
  shownScript,
  withNames
} from '../src/renderer/src/reader/chinese'
import { workSince } from './work'

// The opening of Journey to the West (public domain), as printed in Traditional.
const TRADITIONAL =
  '蓋聞天地之數，有十二萬九千六百歲為一元。將一元分為十二會，乃子、丑、寅、卯、辰、巳、午、未、申、酉、戌、亥之十二支也。' +
  '每會該一萬八百歲。且就一日而論：子時得陽氣，而丑則雞鳴；寅不通光，而卯則日出；辰時食後，而巳則挨排；日午天中，而未則西蹉。' +
  '感盤古開闢，三皇治世，五帝定倫，世界之間，遂分為四大部洲：曰東勝神洲，曰西牛賀洲，曰南贍部洲，曰北俱蘆洲。'

describe('texts compared in one form', () => {
  it('gives every way to write a character the same', async () => {
    const oneForm = await loadOneForm()
    for (const same of ['聽听', '裡裏里', '後后', '麼么', '臺台', '為爲为', '羣群', '著着', '龍龙']) expect(new Set([...same].map(oneForm)).size, same).toBe(1)
    // whatever word it is in, and any other letter as it is
    expect(oneForm('寶玉听了《名著》, OK')).toBe(oneForm('宝玉聽了《名着》, OK'))
    expect(oneForm('Alice ㄏㄨㄚ カ')).toBe('Alice ㄏㄨㄚ カ')
    expect(oneForm('知道')).not.toBe(oneForm('之道'))
  })

  it('has one more step to take for no character', async () => {
    const [oneForm, simplify] = [await loadOneForm(), await loadSimplified()]
    const moving: string[] = []
    for (let code = 0x3400; code <= 0x9fff; code++) {
      const form = oneForm(String.fromCharCode(code))
      if (simplify(form) !== form) moving.push(String.fromCharCode(code))
    }
    expect(moving).toEqual([])
  })
})

describe('Simplified books shown in Traditional', () => {
  it('converts characters without changing the length of the text', async () => {
    const toSimplified = await loadSimplified()
    const toTraditional = await loadTraditional(false)
    const simplified = toSimplified(TRADITIONAL)
    expect(simplified).toContain('东胜神洲')
    const back = toTraditional(simplified)
    expect(back).toHaveLength(simplified.length)
    expect(back).toContain('東勝神洲')
  })

  it('picks the Traditional character a Simplified one stands for there', async () => {
    const toTraditional = await loadTraditional(false)
    // [Simplified, Traditional]: where OpenCC alone picks wrongly (舌頭幹, 千萬裡, 子醜寅),
    // from classical novels and from modern prose, and where it is right and must stay so
    const cases: [string, string][] = [
      ['他口干舌燥，舌头干了', '他口乾舌燥，舌頭乾了'],
      ['离此有千万里远', '離此有千萬里遠'],
      ['乃子、丑、寅、卯之十二支也', '乃子、丑、寅、卯之十二支也'],
      ['正当丑会', '正當丑會'],
      ['圣经云：「父母在」', '聖經云：「父母在」'],
      ['赤发鬼刘唐', '赤髮鬼劉唐'],
      ['净瓶系在腰间', '淨瓶繫在腰間'],
      ['彩凤双鸣', '彩鳳雙鳴'],
      ['辟尘珠', '辟塵珠'],
      ['救得老娘的身子出来', '救得老娘的身子出來'],
      ['倒背着手走入里面', '倒背著手走入裡面'],
      ['干我甚事', '干我甚事'],
      ['约有斗来粗细', '約有斗來粗細'],
      ['同天王回天启奏', '同天王回天啟奏'],
      ['回归地府', '回歸地府'],
      ['大舍慈悲', '大捨慈悲'],
      ['合家老幼', '合家老幼'],
      ['完成前要有只看截图的评审', '完成前要有只看截圖的評審'],
      ['封面在书格里被裁切', '封面在書格裡被裁切'],
      ['不复制进项目', '不複製進項目'],
      // right already
      ['托塔天王', '托塔天王'],
      ['撞钟击鼓', '撞鐘擊鼓'],
      ['面条和面对', '麵條和面對'],
      ['一只鸡', '一隻雞'],
      ['干净的干部', '乾淨的幹部'],
      ['千里之外', '千里之外'],
      ['古人云', '古人云'],
      ['与我何干', '與我何干'],
      // modern prose a looser phrase would catch
      ['不承担任何后果', '不承擔任何後果'],
      ['王妃后来嫁人了', '王妃後來嫁人了'],
      ['接近丑陋', '接近醜陋'],
      ['他从来不曾干过坏事', '他從來不曾幹過壞事'],
      ['大师云游四方', '大師雲遊四方'],
      ['用词云图展示', '用詞雲圖展示'],
      ['每日里程数', '每日里程數'],
      ['这个体系在不断完善', '這個體系在不斷完善'],
      ['宿舍着火了', '宿舍著火了'],
      ['大舍利塔', '大舍利塔'],
      ['做线性回归分析', '做線性迴歸分析'],
      ['演奏准备工作', '演奏準備工作'],
      ['对其征进出口税', '對其徵進出口稅'],
      ['听从征召', '聽從徵召'],
      // ...and the phrases kept for a Traditional book with Simplified characters mixed in (里克,
      // 申后, 夏后商周, 十里之, 余大先生, 回心, 判云：): OpenCC's own phrase before them takes the
      // first character (這里, 重申, 引申, 申请, 入夏, 迂回), or what follows isn't theirs
      ['这里克服困难', '這裡克服困難'],
      ['心里克制不住', '心裡剋制不住'],
      ['重申后再说', '重申後再說'],
      ['引申后的意义', '引申後的意義'],
      ['提交申请后', '提交申請後'],
      ['入夏后商场人多', '入夏後商場人多'],
      ['放入生姜后', '放入生薑後'],
      ['在这十里之内', '在這十里之內'],
      ['其余大先生们', '其餘大先生們'],
      ['迂回心理战术', '迂迴心理戰術'],
      ['来回心跳加速', '來回心跳加速'],
      ['审判云', '審判雲'],
      // ...nor is a key the end of one word and the start of the next
      ['三令五申后，仍有人违规', '三令五申後，仍有人違規'],
      ['甲申后，庚申后，丙申后', '甲申後，庚申後，丙申後'],
      ['他在班里克服了怯场', '他在班裡克服了怯場'],
      ['队里克服了困难', '隊裡克服了困難'],
      ['实验室里克隆了一只羊', '實驗室裡克隆了一隻羊'],
      ['厂里克扣工资', '廠裡剋扣工資'],
      ['房间里克莱尔说', '房間裡克萊爾說'],
      ['杭州吁请市民', '杭州籲請市民'],
      ['广州吁市民节水', '廣州籲市民節水'],
      ['精打采购计划', '精打採購計劃'],
      ['这回明了吧', '這回明瞭吧'],
      ['把怒火压回心里', '把怒火壓回心裡'],
      // ...where they put modern prose right as well
      ['他把话咽回心里', '他把話咽回心裡'],
      ['埃里克说', '埃里克說'],
      ['他回明了情况', '他回明了情況'],
      ['凶吉难料', '凶吉難料']
    ]
    const wrong = cases.filter(([s, t]) => toTraditional(s) !== t).map(([s, t]) => `${s} → ${toTraditional(s)}, not ${t}`)
    expect(wrong).toEqual([])
  })

  it('keeps a classical word right in a Traditional book with Simplified characters mixed in', async () => {
    const toTraditional = await loadTraditional(false)
    // [as the book writes it, shown all in Traditional]: Project Gutenberg's 紅樓夢, 儒林外史 and
    // 東周列國志 write Traditional characters with Simplified ones among them, and a Traditional
    // one beside a Simplified one kept OpenCC's phrases from matching (詩云 became 詩雲)
    const cases: [string, string][] = [
      ['後人有詩云：犬彘', '後人有詩云：犬彘'],
      ['其判云：喜榮華', '其判云：喜榮華'],
      ['無可云證，是立足境', '無可云證，是立足境'],
      ['功名夏后商周', '功名夏后商周'],
      ['夜宿于十里之外', '夜宿於十里之外'],
      ['行不數里，忽見', '行不數里，忽見'],
      ['大夫里克曰', '大夫里克曰'],
      ['少頃，里克曰', '少頃，里克曰'],
      ['公子州吁進曰', '公子州吁進曰'],
      ['擁衛州吁。州吁大悅', '擁衛州吁。州吁大悅'],
      ['遂不通申后得知', '遂不通申后得知'],
      ['幽王廢申后。申后曰', '幽王廢申后。申后曰'],
      ['寡人欲并滅之', '寡人欲並滅之'],
      ['余大先生道', '余大先生道'],
      ['回明了王夫人', '回明了王夫人'],
      ['我回明了我父親', '我回明了我父親'],
      ['不如死了干淨', '不如死了乾淨'],
      ['這里不干淨', '這裡不乾淨'],
      ['与我無干', '與我無干'],
      ['筍干、大頭菜', '筍乾、大頭菜'],
      ['學里門斗', '學裡門斗'],
      ['長吁短歎', '長吁短歎'],
      ['無精打采的', '無精打采的'],
      ['白淨面皮', '白淨面皮'],
      ['未知凶吉', '未知凶吉'],
      // ...while its Simplified characters are put right as they were
      ['這里鳳姐', '這裡鳳姐'],
      ['此是后話', '此是後話'],
      ['湘云笑道', '湘雲笑道'],
      ['這几件舊衣', '這幾件舊衣'],
      ['小儿', '小兒'],
      ['諫不听', '諫不聽'],
      ['于是賈母', '於是賈母']
    ]
    const wrong = cases.filter(([s, t]) => toTraditional(s) !== t).map(([s, t]) => `${s} → ${toTraditional(s)}, not ${t}`)
    expect(wrong).toEqual([])
  })

  it('tells a Simplified book from a Traditional one', async () => {
    const toSimplified = await loadSimplified()
    const toTraditional = await loadTraditional(false)
    expect(looksSimplified(TRADITIONAL, toTraditional)).toBe(false)
    expect(looksSimplified(toSimplified(TRADITIONAL), toTraditional)).toBe(true)
    // too little Chinese to judge
    expect(looksSimplified('Chapter 1 东', toTraditional)).toBe(false)
  })

  it('tells a Traditional book with some Simplified characters mixed in from a Simplified one', async () => {
    const toSimplified = await loadSimplified()
    const toTraditional = await loadTraditional(false)
    // Traditional text with one passage in Simplified, as Project Gutenberg's 紅樓夢 is
    const sentences = TRADITIONAL.split('。')
    const mixed = [...sentences.slice(0, 2).map(toSimplified), ...sentences.slice(2)].join('。') + TRADITIONAL.repeat(3)
    expect(looksSimplified(mixed, toTraditional)).toBe(true)
    expect(looksMixed(mixed, toTraditional)).toBe(true)
    expect(looksMixed(toSimplified(TRADITIONAL), toTraditional)).toBe(false)
    expect(looksMixed(TRADITIONAL, toTraditional)).toBe(false)
    // it is set in the Traditional faces
    expect(shownScript({ chinese: true, simplified: true, mixed: true }, undefined, 'zh-TW')).toBe('hant')
  })

  it('converts an author’s name, but for a surname Traditional writes the same', async () => {
    const convert = (await loadDisplayConverter({ traditional: true, taiwanTerms: true, simplified: false, mainlandTerms: false }))!
    const names = {
      雪落无声: '雪落無聲',
      钱钟书: '錢鍾書',
      // (OpenCC takes these surnames for words: 剩餘, 規範, 於是, 旅遊, 憂鬱, 乾淨)
      余华: '余華',
      余秋雨: '余秋雨',
      范小青: '范小青',
      于是之: '于是之',
      游国恩: '游國恩',
      郁达夫: '郁達夫',
      干宝: '干寶',
      '莫言、余华 著': '莫言、余華 著',
      '[清]范寅；岳南': '[清]范寅；岳南',
      余秋雨著: '余秋雨著',
      游国恩等: '游國恩等',
      余华主编: '余華主編',
      '范·戴克': '范·戴克',
      // a pen name that is words is no name with a surname
      游戏人生: '遊戲人生',
      'Lewis Carroll': 'Lewis Carroll',
      '': ''
    }
    expect(Object.fromEntries(Object.keys(names).map((name) => [name, convertName(name, convert)]))).toEqual(names)
    const simplify = (await loadDisplayConverter({ traditional: false, taiwanTerms: false, simplified: true, mainlandTerms: true }))!
    expect(['余華', '吳承恩'].map((name) => convertName(name, simplify))).toEqual(['余华', '吴承恩'])
  })

  it('writes a book’s author as a name in its text too', async () => {
    const convert = (await loadDisplayConverter({ traditional: true, taiwanTerms: false, simplified: false, mainlandTerms: false }))!
    expect(convert('余华')).toBe('餘華')
    expect(withNames(convert, '余华')('余华著\n余华说，这本书的作者是余华。其余华人')).toBe('余華著\n余華說，這本書的作者是余華。其餘華人')
    expect(withNames(convert, '于丹')('由于丹麦人')).toBe(convert('由于丹麦人'))
    expect(withNames(convert, '莫言、余秋雨著')('余秋雨与莫言')).toBe('余秋雨與莫言')
    expect(withNames(convert, '于是')('于是，他走了')).toBe('於是，他走了')
    // (nothing to keep: the same converter, by which what it converted is kept)
    expect(withNames(convert, '钱钟书')).toBe(convert)
    expect(withNames(convert, '')).toBe(convert)
  })

  it('uses Taiwan terms only where they keep the length', async () => {
    expect(equalLengthTerms('U盤 隨身碟|軟件 軟體|信息 資訊|一樣 一樣')).toEqual([
      ['軟件', '軟體'],
      ['信息', '資訊']
    ])
    const plain = await loadTraditional(false)
    const taiwan = await loadTraditional(true)
    expect(plain('软件和信息')).toBe('軟件和信息')
    expect(taiwan('软件和信息')).toBe('軟體和資訊')
    // 隨身碟 would be longer than U盘: the characters convert, the term stays
    expect(taiwan('U盘')).toBe('U盤')
  })

  it('leaves text alone where a converter would change its length', () => {
    const grow = lengthKeeping((t) => t.replace('盘', '隨身碟'))
    expect(grow('U盘')).toBe('U盘')
    expect(lengthKeeping((t) => t.toUpperCase())('abc')).toBe('ABC')
  })

  it('tells Chinese from Japanese and from text with only a few Han characters', () => {
    expect(isChineseText(TRADITIONAL)).toBe(true)
    expect(isChineseText('吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。何でも薄暗いじめじめした所でニャーニャー泣いていた事だけは記憶している。')).toBe(false)
    expect(isChineseText('Chapter 1 東勝神洲')).toBe(false)
  })

  it('sets curly quotes as corner brackets for vertical text, one for one', () => {
    const text = '他說：“好，‘就這樣’。”'
    expect(cornerQuotes(text)).toBe('他說：「好，『就這樣』。」')
    expect(cornerQuotes(text)).toHaveLength(text.length)
    // an apostrophe inside a Latin word stays
    expect(cornerQuotes('Alice’s 書')).toBe('Alice’s 書')
  })

  it('sets a chapter’s markup in vertical lines, changing only its text', () => {
    const xhtml = '<html><head><title>“一”</title></head><body><p class="“x”">他說：“好。”</p></body></html>'
    const out = verticalMarkup(xhtml)
    expect(out).toContain('writing-mode: vertical-rl')
    expect(out).toContain('<p class="“x”">他說：「好。」</p>')
    expect(out.indexOf('<style>')).toBeLessThan(out.indexOf('</head>'))
    expect(verticalMarkup('<html><body><p>“a”</p></body></html>')).toMatch(/<style>.*<\/style><body><p>「a」<\/p>/)
  })

  it('closes the gaps that stray spaces and line breaks leave between Chinese characters', () => {
    const wrapped = '且就\n一日而論：明明 朗朗，怎麼  樣'
    const tidy = tidyCjkSpaces(wrapped)
    expect(tidy).toBe('且就\u200b一日而論：明明\u200b朗朗，怎麼\u200b\u200b樣')
    expect(tidy).toHaveLength(wrapped.length)
    // spaces next to Latin text, and ideographic spaces (indents), stay
    expect(tidyCjkSpaces('第 1 回　花果山 Mountain')).toBe('第 1 回　花果山 Mountain')
  })

  it('keeps a line from starting with a closing mark, or ending with an opening one, where a gap was', () => {
    const JOINER = String.fromCharCode(0x2060)
    const SPACE = String.fromCharCode(0x200b)
    // a zero-width space lets the line break: a line began with this comma
    expect(tidyCjkSpaces('我們這海藏中\n，那一塊')).toBe(`我們這海藏中${JOINER}，那一塊`)
    expect(tidyCjkSpaces('悟空道\n」又')).toBe(`悟空道${JOINER}」又`)
    expect(tidyCjkSpaces('叫道：「\n小的們')).toBe(`叫道：「${JOINER}小的們`)
    expect(tidyCjkSpaces('他說“\n好')).toBe(`他說“${JOINER}好`)
    // whatever is on the other side: a ? stands for a character the transcriber lacked
    expect(tidyCjkSpaces('奈我這口刀著實櫥?\n，不遂我意')).toBe(`奈我這口刀著實櫥?${JOINER}，不遂我意`)
    expect(tidyCjkSpaces('寫著「\nOK」二字')).toBe(`寫著「${JOINER}OK」二字`)
    // a gap in Latin text stays, curly quotes and all
    expect(tidyCjkSpaces('he said “ok” and left')).toBe('he said “ok” and left')
    // after a comma, or before an opening mark, the line may break
    expect(tidyCjkSpaces('海藏中，\n那一塊')).toBe(`海藏中，${SPACE}那一塊`)
    // ...but between two marks the gap goes beside them, so the browser sets the pair close
    expect(tidyCjkSpaces('叫道：\n「小的們')).toBe(`叫道${JOINER}：「小的們`)
    // text as the reader means it (copied, read aloud) has neither
    expect(stripSoftHyphens(tidyCjkSpaces('海藏中\n，那一塊 天河'))).toBe('海藏中，那一塊天河')
  })

  it('sets two punctuation marks close where a line break was between them', () => {
    const JOINER = String.fromCharCode(0x2060)
    const SPACE = String.fromCharCode(0x200b)
    // 三國志演義: Project Gutenberg wraps lines before the full stop; the mark moves up, the gap follows
    const text = '號為「十常侍」\n。帝尊信張讓'
    expect(tidyCjkSpaces(text)).toBe(`號為「十常侍」。${SPACE}帝尊信張讓`)
    expect(tidyCjkSpaces(text)).toHaveLength(text.length)
    // an opening mark keeps its place, where a highlight starts: the gap goes before the pair
    // (a word joiner: no line starts with ：)
    expect(tidyCjkSpaces('敖欽道：\n「大哥')).toBe(`敖欽道${JOINER}：「大哥`)
    expect(tidyCjkSpaces('他說，\n『好』')).toBe(`他說${JOINER}，『好』`)
    expect(tidyCjkSpaces('「\n『好』」')).toBe(`${SPACE}「『好』」`)
    // ...unless the first mark ends the text node before (a line the page runs on): it stays there
    expect(tidyCjkSpaces('：\n「大哥', 1)).toBe(`：「${JOINER}大哥`)
  })

  it('closes the gaps beside the curly quotes of a mainland edition too', () => {
    // Project Gutenberg wraps lines after ” and before “: justified, the break was a wide gap
    expect(tidyCjkSpaces('如何？”\n悟空道：\n“静字门中是甚正果？” 祖师道')).toBe('如何？”​悟空道：​“静字门中是甚正果？”​祖师道')
    // a quotation in Latin text keeps its spaces, even with Chinese inside the quotes
    expect(tidyCjkSpaces('he said “a” “b”, then “你好” and left')).toBe('he said “a” “b”, then “你好” and left')
  })

  it('tidies a broken book’s long runs of quotes and spaces in time in proportion to them', () => {
    // (looked back over from each place in it, a run of 100,000 quotes took seconds)
    const text = `字${'“'.repeat(100_000)}${' '.repeat(100_000)}字`
    const start = process.cpuUsage()
    expect(tidyCjkSpaces(text)).toHaveLength(text.length)
    expect(workSince(start)).toBeLessThan(500)
  })

  it('sets the punctuation of Big5-era text in the forms a book is printed in, one for one', () => {
    const text = '子時得陽氣，而丑則雞鳴﹔寅不通光﹖《魯迅︰吶喊》關羽,張飛;劉備:好!'
    // (the last ! has no Chinese character after it)
    expect(fullWidthPunctuation(text)).toBe('子時得陽氣，而丑則雞鳴；寅不通光？《魯迅：吶喊》關羽，張飛；劉備：好!')
    expect(fullWidthPunctuation(text)).toHaveLength(text.length)
    // a ? between Chinese characters stands for one the transcriber lacked; Latin text keeps its own
    expect(fullWidthPunctuation('編作?子 Hello, world: 1,000')).toBe('編作?子 Hello, world: 1,000')
  })

  it('reads ． as a 。 in a book that ends its sentences with it, and as a separator elsewhere', () => {
    // 紅樓夢 as a GB-era text: ． ends most sentences, which a Traditional face draws as a middle dot
    const gb = '張如圭者．他本系此地人．雨村自是歡喜．”如海道．３．１４'
    expect(endsWithFullStops(gb.repeat(5))).toBe(true)
    expect(fullWidthPunctuation(gb, true)).toBe('張如圭者。他本系此地人。雨村自是歡喜。”如海道。３．１４')
    expect(fullWidthPunctuation(gb, true)).toHaveLength(gb.length)
    // a translation that parts a foreign name with ． and ends its sentences with 。
    const names = '喬治．華盛頓到了。約翰．亞當斯也來了。他們坐下。'
    expect(endsWithFullStops(names.repeat(10))).toBe(false)
    expect(fullWidthPunctuation(names)).toBe(names)
    // ...and a page of names alone, with no sentences: too few ends to tell, so ． stays
    expect(endsWithFullStops('人物表安娜．卡列尼娜阿列克謝．卡列寧弗龍斯基．伯爵列文．康斯坦丁')).toBe(false)
    // a book is read once, from its opening text: a short sample, of a few sentences, tells nothing
    expect(endsWithFullStops(gb)).toBe(false)
  })

  it('turns a query typed in Traditional into Simplified for searching', async () => {
    const toSimplified = await loadSimplified()
    expect(toSimplified('東勝神洲')).toBe('东胜神洲')
  })
})

describe('Simplified and Traditional characters', () => {
  it('converts characters, and mainland terms where they keep the length', async () => {
    const plain = await loadSimplifiedDisplay(false)
    const mainland = await loadSimplifiedDisplay(true)
    expect(plain(TRADITIONAL)).toHaveLength(TRADITIONAL.length)
    expect(plain(TRADITIONAL)).toContain('东胜神洲')
    expect(plain('這個軟體的資訊')).toBe('这个软体的资讯')
    expect(mainland('這個軟體的資訊')).toBe('这个软件的信息')
    // 隨身碟 would be shorter as U盘: the characters convert, the term stays
    expect(mainland('隨身碟')).toBe('随身碟')
  })

  it('tells a Traditional book from a Simplified one', async () => {
    const toSimplified = await loadSimplified()
    expect(looksTraditional(TRADITIONAL, toSimplified)).toBe(true)
    expect(looksTraditional(toSimplified(TRADITIONAL), toSimplified)).toBe(false)
  })

  it('sets quotation marks as mainland China does across the page, one for one', () => {
    const text = '他说：「好，『就这样』。」'
    expect(curlyQuotes(text)).toBe('他说：“好，‘就这样’。”')
    expect(curlyQuotes(text)).toHaveLength(text.length)
    // and back, as Taiwan has them
    expect(cornerQuotes(curlyQuotes(text))).toBe(text)
  })

  it('converts a text that changes length a sentence at a time', () => {
    const grow = lengthKeeping((t) => t.replace(/盘/g, '隨身碟').replace(/书/g, '書'))
    // the sentence with the longer term stays; the next one converts
    expect(grow('U盘里的书，桌上的书。')).toBe('U盘里的书，桌上的書。')
  })

  it('sets a page in the faces for the characters it shows', () => {
    const simplifiedBook = { chinese: true, simplified: true }
    const traditionalBook = { chinese: true, simplified: false }
    const other = { chinese: false, simplified: false }
    expect(shownScript(simplifiedBook, undefined, 'zh-TW')).toBe('hans')
    expect(shownScript(simplifiedBook, { traditional: true }, 'zh-CN')).toBe('hant')
    expect(shownScript(traditionalBook, undefined, 'zh-CN')).toBe('hant')
    expect(shownScript(traditionalBook, { simplified: true }, 'zh-TW')).toBe('hans')
    // a book that isn't Chinese follows the interface
    expect(shownScript(other, undefined, 'zh-CN')).toBe('hans')
    expect(shownScript(other, undefined, 'en')).toBe('hant')
  })

  it('offers the other characters once, to the readers who would want them', () => {
    const simplifiedBook = { chinese: true, simplified: true, traditional: false }
    const traditionalBook = { chinese: true, simplified: false, traditional: true }
    expect(offeredConversion(simplifiedBook, 'zh-TW')).toBe('traditional')
    expect(offeredConversion(simplifiedBook, 'en')).toBe('traditional')
    expect(offeredConversion(simplifiedBook, 'zh-CN')).toBeNull()
    expect(offeredConversion(traditionalBook, 'zh-CN')).toBe('simplified')
    expect(offeredConversion(traditionalBook, 'zh-TW')).toBeNull()
    expect(offeredConversion({ chinese: true, simplified: false, traditional: false }, 'zh-CN')).toBeNull()
    // a Traditional book with Simplified characters mixed in (紅樓夢) is offered in Traditional
    // throughout, and to a reader of Simplified Chinese in Simplified, as a Traditional book
    const mixedBook = { chinese: true, simplified: true, mixed: true, traditional: false }
    expect(offeredConversion(mixedBook, 'zh-TW')).toBe('traditional')
    expect(offeredConversion(mixedBook, 'en')).toBe('traditional')
    expect(offeredConversion(mixedBook, 'zh-CN')).toBe('simplified')
    expect(readsAsSimplified(mixedBook, 'zh-CN')).toBe(false)
    expect(readsAsSimplified(mixedBook, 'zh-TW')).toBe(true)
    expect(readsAsSimplified(simplifiedBook, 'zh-CN')).toBe(true)
  })
})
