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

import { ADDRESS, KIN, SOMEBODY, TITLE, TITLES, WORK } from './who-words'

/** Traditional characters and the Simplified ones that are read for them, as far as the lists here have them. */
const PAIRS =
  '丟丢並并乾干亂乱亞亚佈布佢他併并來来侷局係系俠侠俬私倆俩個个們们倖幸倫伦側侧偵侦傑杰備备傢家傭佣傳传傷伤僅仅僕仆儍傻儲储兇凶兒儿內内兩两凱凯別别則则剋克剛刚劃划劉刘劊刽劍剑勁劲勞劳勢势勸劝區区卻却卽即厤历厲厉參参吳吴吿告呂吕呌叫員员唸念問问啞哑喚唤喫吃喬乔單单嗎吗嘆叹嘍喽嘗尝噹当嚇吓嚐尝嚥咽嚮向嚴严囉啰囌苏囑嘱囘回國国' +
  '圍围園园圓圆圖图團团場场塊块壞坏壯壮壽寿夥伙奧奥妳你姊姐姦奸姪侄婁娄婦妇婭娅媽妈嫗妪嬤嬷嬪嫔嬭奶嬰婴嬸婶孃娘孫孙學学宮宫寗宁實实寧宁寫写寶宝將将尋寻對对導导層层岡冈峯峰島岛崑昆崗岗嵗岁嶺岭嶽岳帥帅師师帳帐帶带幫帮幷并幹干幾几庫库廝厮廟庙廢废廣广廻回張张強强彆别彌弥彔录彿佛後后從从復复悶闷愛爱慣惯慮虑慼戚慾欲應应懞蒙懷怀' +
  '戀恋戰战戲戏戶户捨舍捲卷揚扬揮挥搖摇搧扇搶抢摟搂摯挚摺折撐撑撥拨撫抚撲扑撿捡擠挤擡抬擺摆攬揽敎教敵敌數数斬斩於于旣既時时暢畅曆历曏向書书會会東东枱台査查楊杨業业榦干榮荣槍枪樂乐樑梁樓楼樹树橋桥機机檔档檢检檯台櫃柜權权欒栾歎叹歐欧歡欢歲岁歷历歸归殺杀氣气決决沒没沖冲況况淚泪淩凌湯汤溫温滿满漁渔漢汉漸渐澤泽濛蒙瀋沈瀰弥灑洒' +
  '灘滩灣湾為为烏乌無无煩烦熱热燈灯營营爲为爺爷爾尔牠它狀状猶犹獃呆獨独獵猎現现瑪玛環环瓊琼甯宁畢毕畫画異异畵画當当痠酸瘋疯發发皺皱盜盗監监盧卢眞真眾众睜睁矇蒙矓眬硃朱祂他祇只祕秘祿禄禦御禪禅禮礼禿秃稟禀稱称穀谷穩稳窩窝箇个節节範范簡简籠笼糰团紀纪約约紅红納纳紐纽紙纸級级紮扎細细紳绅終终組组結结絕绝給给統统絲丝絶绝經经綫线' +
  '維维網网綵彩綽绰緊紧線线編编緩缓練练緻致縣县縫缝縮缩總总繆缪繫系繼继續续纔才罵骂羅罗羣群義义習习聖圣聞闻聲声聳耸聶聂職职聼听聽听聾聋肅肃脣唇脩修脫脱腦脑腳脚膚肤臉脸臟脏臺台與与興兴舉举舊旧舘馆茲兹荊荆莊庄華华萊莱萬万葉叶著着葯药蓆席蓋盖蔔卜蔘参蔣蒋蕭萧薑姜薩萨薹苔藍蓝藝艺藥药藺蔺蘇苏蘭兰處处號号蝦虾蠻蛮衆众衕同衚胡衛卫' +
  '衝冲衞卫衹只裏里裝装裡里製制複复襬摆見见視视親亲覺觉觀观計计託托記记訝讶許许訴诉証证詔诏詞词詩诗詫诧話话該该詳详誇夸誌志認认語语說说説说誰谁調调談谈請请諢诨諦谛諫谏諱讳諸诸諾诺謀谋謂谓謅诌謝谢證证識识譚谭議议護护譽誉讀读讓让豐丰豬猪貓猫貝贝財财貢贡貧贫販贩貴贵費费貼贴賀贺賈贾賊贼賓宾賞赏賠赔賢贤賣卖賤贱賴赖賽赛趕赶趙赵' +
  '車车軍军軒轩較较輕轻輩辈輯辑轄辖轅辕轉转辭辞農农迴回這这連连週周進进遊游過过達达遜逊適适遲迟遷迁遺遗邁迈還还邊边郵邮鄉乡鄒邹鄔邬鄧邓鄭郑鄰邻醫医釋释鈍钝鈕钮鈡钟銀银鋒锋錄录錢钱錫锡録录錶表鍵键鍾钟鎖锁鎭镇鎮镇鏇旋鏈链鏢镖鐘钟鐵铁長长門门閆闫閉闭開开間间閔闵閣阁閤合閨闺閭闾閻阎闆板闇暗闕阙關关闞阚陝陕陣阵陳陈陸陆陽阳隊队' +
  '階阶隨随隱隐隻只雖虽雙双離离雲云電电霧雾靈灵靜静鞏巩鞦秋韆千韋韦韓韩項项須须頓顿領领頭头顏颜顔颜願愿顧顾顯显風风颱台飯饭養养餘余館馆餵喂饒饶馬马馮冯駕驾駙驸駝驼駡骂駱骆騎骑騙骗騰腾驀蓦驗验驚惊髒脏體体髮发鬆松鬍胡鬚须鬧闹鬱郁魚鱼魯鲁鮑鲍鳳凤鳴鸣鵑鹃麗丽麥麦麪面麫面麯曲麴曲麵面麼么麽么黃黄點点黨党鼕冬齊齐齣出龍龙龐庞龔龚'

const TABLE = Uint16Array.from({ length: 65536 }, (_, i) => i)
for (let i = 0; i < PAIRS.length; i += 2) TABLE[PAIRS.charCodeAt(i)] = PAIRS.charCodeAt(i + 1)
for (const [like, as] of [['“『‘﹁﹃', '「'], ['”』’﹂﹄', '」'], ['〈', '《'], ['〉', '》'], [':︰﹕∶', '：'], [',﹐', '，'], ['．.﹒', '。'], ['!﹗', '！'], ['?﹖', '？'], [';﹔', '；'], ['·‧•∙･', '・'], ['—–―', '…']])
  for (const c of like) TABLE[c.charCodeAt(0)] = as.charCodeAt(0)

/** Whether ． stands between the parts of names (哈利．波特), and doesn't end the sentences. */
export const isDotted = (text: string): boolean => text.includes('．') && text.split('。').length > text.split('．').length

/** The text as it is read here: letter for letter, so that a place in the one is the same place in the other. */
export function plain(text: string, dotted = false): string {
  if (dotted) text = text.replaceAll('．', '・')
  const SOME = 8192
  let out = ''
  const codes = new Uint16Array(SOME)
  for (let from = 0; from < text.length; from += SOME) {
    const size = Math.min(SOME, text.length - from)
    for (let i = 0; i < size; i++) codes[i] = TABLE[text.charCodeAt(from + i)]
    out += String.fromCharCode.apply(null, codes.subarray(0, size) as unknown as number[])
  }
  return out
}

const list = (words: string): string[] => words.trim().split(/\s+/)

/** Surnames that little else begins with. */
const SURNAMES =
  '赵钱孙李周吴郑王冯陈褚卫蒋沈韩杨朱秦许吕施张孔曹严魏陶姜戚谢邹苏潘葛奚范彭鲁韦苗俞袁柳鲍史唐费岑薛雷贺倪汤滕殷罗毕郝邬傅卞齐康伍顾孟黄穆萧尹姚邵汪祁狄臧戴宋庞熊纪舒屈项祝董梁杜阮蓝闵贾娄童郭梅林徐邱骆夏蔡田樊胡凌霍虞柯卢邓郁洪崔龚程嵇邢裴陆荣翁荀甄封芮储靳汲邴糜焦侯宓仇栾甘祖武符刘景詹龙叶黎薄蒲卓蔺屠蒙乔翟谭姬申冉桑桂濮寿扈燕冀浦庄晏柴瞿阎慕茹艾鱼廖庾耿匡寇禄阙殳沃蔚隆巩聂晁敖融訾辛阚饶鞠蒯荆竺桓岳佟佘牟尉闫肖付覃'
/** ...and those that begin many a word: 高興, 方才, 花園, 石頭. */
const SURNAMES_TOO = '猪何尤华金章云马凤花方任廉安常乐于时皮元卜平和毛米贝明计伏成谈茅席季麻强路江颜盛刁钟高万支管经房解应宗丁宣包石吉段富巫乌弓牧车全秋仲宫宁钮关相红游权公木水牛白温满广国文东利师空丰查火展余左莫池闻司宿习易古曾沙巢商阳冷简墨班巴曲'
/** The words those of the first kind begin: no names. */
const ORDINARY = new Set(list(`胡谈 胡诌 胡为 胡行 东吴 西蜀 中原 山东 山西 陕西 四川 湖广 河北 河南 京师 京城 京都 东京 西京 长安 洛阳 北京 南京 上海 天津 广州 杭州 苏州 扬州 台湾 香港 台北 印度 日本 巴黎 伦敦 纽约 柏林 莫斯科 罗马 欧洲 亚洲 非洲 声音 目光 眼神 眼睛 眼泪 视线 嘴角 嘴唇 脸色 面色 神色 表情 语气 语调 身体 身子 身影 手指 手臂 手掌 手机 电话 拳头 脑袋 脑子 脑海 心脏 心跳 心情 系统 气息 气势 气氛 灵力 真气 房间 房门 大门 门口 窗户 月光 灯光 微风 大地 天空 消息 莫说 莫要 莫非 莫名 莫不 莫怪 莫大 猪肉 猪头 猪圈 猪羊 猪油 猪脚 猪蹄 猪血 猪狗 猪食 备细 详细 仔细 底细 诧异 何苦 何必 何曾 何不 何故 何事 何处 何人 何等 何足 何妨 何须 何况 何尝 何时 何以 何如 何在 何方 何日 何物 何止 何其 何来 何谓 成日 成天 成为 成就 成功 成亲 成人 常常 常言 常人 高声 高叫 高兴 高大 高处 高低 高傲 高明 安敢 安能 安肯 安静 安心 安全 安排 安慰 安然 安稳 安民 安顿 安详 方才 方欲 方便 方向 方法 方略 方圆 方可 方知 时时 时常 时候 时间 时刻 时有 时闻 时辰 时而 明日 明天 明早 明晚 明年 明儿 明白 明明 明亮 明显 平日 平时 平安 平静 平生 平常 平身 平地 应声 应该 应当 应付 应酬 关系 关心 关上 关于 关键 和气 和平 和解 和睦 花园 花瓶 花朵 金子 金色 金银 金光 石头 石阶 石块 白日 白天 白色 白银 白光 白发 白马 马上 马车 马匹 马蹄 车子 车上 车夫 路上 路人 路边 江湖 江上 江山 江边 江南 江东 颜色 颜面 家里 国家 广场 东西 东边 利害 利落 强烈 强大 强盗 温柔 温暖 温和 温度 盛怒 盛大 解释 解决 解开 房里 房间 房中 支持 支撑 管家 管教 全部 全身 全家 全然 红色 红了 红着 游戏 游人 水面 水里 牛马 文字 文件 文章 丰富 火光 火把 查看 查问 展开 展现 余下 左右 左边 左手 左侧 左思 古人 古代 古来 古老 沙发 沙滩 沙漠 冷笑 冷汗 冷静 冷淡 冷漠 简单 简直 曾经 阳光 阳台 商议 商量 商人 商店 习惯 易如 司机 满面 满脸 满眼 满意 满足 满嘴 满口 满身 满头 满心 满座 多少 多半 段时 段路 伏地 伏乞 伏在 计策 计划 计较 席上 席间 班师 班部 曲子 巴掌 巴结 连忙 连声 连日 连夜 连同 伏兵 毛病 皮肤 皮衣 米饭 乐意 乐器 乐声 麻烦 麻木 云雾 云端 云层 经过 经验 经常 经历 万一 万分 万事 万物 万望 万人 万岁 别处 别人 别的 别说 空气 空中 空地 宫中 宫里 宫女 宫殿 宗族 宗门 权力 权势 相信 相识 相见 相对 相公 相煩 相烦 全体 秋天 秋风 章程 支吾 茅屋 茅草 巫女 弓箭 牧童 富贵 富有 吉利 吉日 包围 包袱 包括 包裹 段落
  周围 周遭 周到 周年 周末 周游 周全 周密 周身 周旋 许多 许久 许可 许诺 许愿 许是 许下 严重 严肃 严格 严厉 严密 严寒 严峻 严防 严加 严令 张开 张望 张罗 张口 张嘴 张皇 张扬 张贴 张牙 黄昏 黄金 黄色 黄土 黄河 黄泉 黄帝 黄巾 黄袍 黄叶 黄沙 黄酒 黄门 蓝色
  蓝天 蓝光 梅花 梅树 宋朝 宋代 唐朝 唐突 唐代 夏天 夏日 夏夜 夏季 夏末 夏至 秦朝 魏国 赵国 陆续 陆地 陆上 贺喜 贺礼 郑重 韩国 荣华 荣幸 荣耀 荣府 荣誉 荣归 祖宗 祖先 祖上 祖国 祖传 祖孙 屈服 屈指 屈辱 屈膝 顾虑 顾客 顾忌 顾及 顾盼 顾自 顾念 施展 施礼
  施舍 施行 施法 孙子 孙女 罗列 罗帐 杨柳 柳树 柳枝 柳叶 程度 林中 林子 林间 林木 林立 林外 费力 费心 费用 费事 费劲 项目 项链 项上 童子 童年 童话 童声 景色 景象 景物 景致 景况 祝福 祝贺 祝寿 祝愿 洪水 洪亮 洪荒 洪福 龙头 龙椅 龙凤 龙虎 龙王 叶子 叶片
  黎明 黎民 薄薄 薄情 蒲团 蒲扇 屠杀 屠刀 屠户 蒙蒙 蒙面 蒙眬 蒙恩 桑树 桑叶 桂花 桂树 燕子 燕窝 庄子 庄严 庄重 庄上 庄客 寿命 寿辰 寿礼 储存 储蓄 焦急 焦虑 焦躁 焦黑 仇恨 仇人 仇敌 甘心 甘愿 甘草 甘甜 甘露 武功 武器 武林 武士 武艺 武将 武者 武学 武力
  符合 符号 符咒 符纸 符文 熊猫 熊掌 熊熊 凌晨 凌乱 凌厉 凌空 凌驾 霍然 戴着 戴上 戴了 戴孝 郁闷 郁郁 郁结 翁姑 封信 封口 封印 封闭 封赏 封锁 焦点 申请 申时 申明 申斥 慕名 艾草 鱼肉 鱼虾 鱼儿 沃土 蔚蓝 蔚然 隆重 隆冬 隆隆 融化 融合 融融 辛苦 辛勤 辛酸
  辛辣 饶命 饶恕 饶是 荆棘 荆州 岳父 岳母 岳丈 肖像 付出 付之 付钱 汤药 汤水 汤匙 汤饭 雷声 雷电 雷霆 雷雨 雷鸣 雷劫 史书 史记 史上 齐声 齐齐 齐心 齐全 齐整 齐国 康健 康复 纪念 纪律 纪录 舒服 舒适 舒展 舒畅 舒了 董事 梁山 杜绝 杜鹃 贾府 田地 田野 田里
  田间 田园 田庄 胡同 胡乱 胡说 胡闹 胡子 胡须 胡言 胡思 胡椒 胡琴 胡桃 胡扯 胡来 卢布 程序 陆军 唐人 唐诗 宋词 汉人 卫兵 卫士 卫生 卫星 鲁莽 鲁钝 鲁国 贺词 殷勤 殷红 殷切 殷实 毕竟 毕业 毕恭 毕生 罗汉 罗网 卓越 卓然 卓绝 乔装 乔迁 乔木 乔扮 项圈 童仆
  童女 童心 徐徐 徐州 骆驼 夏布 樊笼 柴火 柴门 柴草 柴刀 浦口 阎王 阎罗 耿直 耿耿 寇盗 禄位 隆起 严刑 严父 严师 严冬 严词 秦岭 秦楼 施主 施工 施加`))
const DOUBLE = list('司马 诸葛 欧阳 夏侯 上官 令狐 独孤 慕容 皇甫 公孙 尉迟 东方 南宫 西门 百里 东郭 端木 轩辕 宇文 长孙 呼延 钟离 太史 澹台 申屠 闾丘 司徒 司空 完颜 耶律 拓跋 纳兰 爱新觉罗 北冥 北堂')

/** What no name has in it. */
const NEVER = '谓的了是我你您他她它们这那哪谁么吗呢吧啊呀哦啦嘛嗯哼哎唉喂很没把被就也都又且或若虽却则所以其此另各某些什怎已将要可该须必为乃之而与及并但因只仅刚最更较越使得即既便曰矣焉乎哉兮吾汝几每再还着'
/** ...and what few have, or only some kinds of them (七斤, 行者, 楊過): the book must say more for it. */
const SELDOM = '不在有一二三四五六七八九十百千两半个人去来到上下前后里外内中间左右时说道话问答听闻看见望笑哭叫喊喝骂想知觉心手口头眼脸身声色气走坐站立起过进出回开关住吃做作打拿放给对向和同跟从自由往至能会应当太多少大小好老新旧真假先才忙急忽然如今日夜晚早年月天地风雨山水路门家房车马国城州府县村此何无非正方向尔'
/** What a name follows when somebody is talked to, taken along, sent or looked for. */
const TAKES = '和与同跟对向被叫让请问谓令命遣教劝见扶拉陪迎替骂杀救'
/** What is counted, or one of many. */
const COUNTS = '个位名群些伙两众诸各每某几帮'
/** What follows a name as well, and is no part of it: 玄德從, 鳳姐來. */
const ALONG = '于守等兵军阵营寨做作成得带请在回来去从到至出入上下进过往和与同是有无等打给尚素甚嘱依唤传谢'

/** What comes between somebody and what they do. */
const HOW = new Set(list(`连忙 赶忙 急忙 慌忙 赶紧 忽然 突然 猛然 猛地 蓦然 陡然 立刻 立即 立时 马上 登时 顿时 终于 仍然 依然 仍旧 依旧 似乎 仿佛 好像 有些 有点 不禁 不由 不由得 不觉 忍不住 禁不住 一边 一面 一时 一把 一手 一眼 低声 轻声 大声 柔声 沉声 厉声 高声 朗声 随即 随后 当即 当下 自己 独自 亲自 亲手 同时 果然 果真 竟然 居然 已经 正在 渐渐 几乎 只得 只好 只能 只是 只管 方才 方欲 不敢 不肯 不能 不会 不愿 不再 没有
  轻轻 缓缓 慢慢 淡淡 冷冷 静静 微微 深深 狠狠 暗暗 悄悄 默默 呆呆 连连 匆匆 紧紧 怔怔 愣愣 笑着 笑嘻嘻 笑吟吟 笑眯眯 气得 吓得 急得 听了 见了 早已 也不 便不 都不 又不 却不 并不 在旁 一旁 从旁 差点 差点儿 总是 老是 从来 常常 往往 真的 其实 当然 也许 大概 显然 毫不 再也 很快 刚刚 刚才 本来 原本 始终 究竟 到底 慢慢 渐渐 一直 一下子`))
const HOW_ONE = '便又也才就都只因乃亦却还再仍即遂则方刚竟忽猛并先急忙正已不没大微一早自皆俱尚连'
/** What only people do, in words of two letters or more... */
const DOES = list(`说道 问道 答道 笑道 喝道 叫道 骂道 叹道 喊道 想道 怒道 回道 应道 劝道 哭道 奏道 禀道 冷道 接口道 说着 说完 说起 回答 答应 开口 住口 插嘴 吩咐 嘱咐 告诉 解释 冷笑 大笑 微笑 苦笑 陪笑 赔笑 含笑 狂笑 傻笑 哈哈 呵呵 嘿嘿 嘻嘻 大哭 痛哭
  点头 点点头 点了点头 摇头 摇摇头 摇了摇头 低头 低着头 低下头 抬头 抬起头 回头 回过头 转头 转过头 转身 转过身 起身 欠身 躬身 俯身 侧身 翻身 坐下 坐在 坐起 站在 站起 站着 站定 立在 躺在 跪下 跪在 走到 走进 走出 走来 走去 走上 走过 走近 走了 跑到 跑进 跑出 跑来 赶到 赶来 跟着 伸手 伸出 举起 拿起 拿出 拿着 放下 推开 推门 拉着 拉住 抱着 抱住 握住 握紧 接过 接着 挥手 摆手 拱手 拍手 合掌 磕头 叩头 下拜 拜谢 施礼 行礼 作揖 起来 睁开 闭上 瞪着 盯着 看着 看了 看见 看到 望着 望了 听着 听了 听见 听到 听说 闻言 闻言 皱眉 皱着眉 皱了皱眉 皱起 挑眉 咬牙 咬着 叹气 叹了 松了 愣住 愣了 怔住 怔了 呆住 一愣 一怔 一惊 一笑 一听 一看 一见 吃惊 吃了 惊讶 惊呼 大喜 大怒 大惊 大叫 大喝 大骂 大呼 生气 高兴 欢喜 着急 害怕 心想 心里 心中 心下 想起 想到 想着 想了 觉得 知道 明白 记得 以为 认为 相信 喜欢 沉默 沉吟 犹豫 思索 寻思 自思 暗想 暗道 醒来 睡着 喝了 穿着 领命 领兵 引兵 引军 率领 提刀 挺枪 拍马 勒马 上马 下马 出马 拨马 辞了 告辞 不语 不答 无言`)
/** ...and of one. */
const DO = '说道问答曰笑哭骂喊叫喝听看望见走坐站跑跪躺睡拿抱拉推指伸低抬转点摇皱叹愣怔怒喜惊气恨怕想觉肯敢忙引领率遣令命使斩杀追赶救闻知谓视欲把爬跳穿戴脱吃写读唱掏摸捏捂抓扔丢停躲藏靠倚挤冲扑蹲踢踏搂揽揉擦抹摔睁闭眨瞪盯瞥瞧瞅咬咽吞喘咳吼嚷抿耸缩挥摆招搓敲掀拽扯拎提扛端捧托举捡拾挑砍劈刺送跟陪扶抢偷逃踩骑开'
/** The last word before somebody's own words. */
const SAID = '说道问答喊叫曰笑骂喝叹嚷吼哭哼念唱劝奏谏禀告云言'

/** Letters foreign names are written with. */
const ABROAD = '阿埃艾爱安奥巴拔白班邦包保鲍贝本比彼毕宾波伯勃博布查达戴丹当道德登迪蒂丁东杜敦多俄恩尔发法菲费芬丰弗夫福傅盖甘戈格葛贡古瓜哈海汉豪赫黑亨洪胡华怀惠霍基吉加嘉杰金津卡凯坎康考柯科克肯孔库夸奎昆拉莱赖兰朗劳勒雷蕾黎里理丽利莉琳林龙卢鲁露伦罗洛吕马玛麦迈曼芒毛梅美门蒙孟米密明缪摩莫默姆穆拿娜纳南瑙内尼妮宁纽农努诺欧帕派潘庞佩彭皮匹平珀蒲普奇契恰乔切琴青琼丘屈热仁日荣瑞若萨塞赛桑瑟森莎沙山珊舍圣施石史士舒斯丝司思苏索塔泰坦汤唐陶特腾提田廷通图托瓦万旺威薇韦维卫魏温文翁沃乌武伍西希锡席夏香肖谢辛欣休许逊雅亚扬耶叶伊易因英永尤约泽扎詹珍芝朱列烈兹卓佐垂拜甫狄敏得凤赛雪冬妥耶夫茜黛妲姬娅苔'
/** ...and those that little else has. */
const ABROAD_ONLY = new Set('垂埃奥鲍勃迪蒂尔菲弗戈赫柯克拉莱勒蕾莉琳伦洛玛姆娜妮努诺帕佩珀普萨塞瑟莎斯丝托瓦薇维沃逊娅伊兹佐茜黛妲特德森')

const [EDGE, HAN, LATIN, AFTER, FAMILY, NO, RARE, TAKE, COUNT, HOW1, DO1, SAY, FOREIGN] = Array.from({ length: 13 }, (_, i) => 1 << i)
const FLAGS = new Uint16Array(65536)
const flag = (letters: string, bit: number): void => {
  for (const c of letters) FLAGS[c.charCodeAt(0)] |= bit
}
for (let c = 0x3400; c <= 0x9fff; c++) FLAGS[c] |= HAN
flag('ABCDEFGHIJKLMNOPQRSTUVWXYZＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺ', LATIN)
flag('。，！？；：、「」《》〈〉…（）()[]【】\n"\'', EDGE)
flag(SURNAMES + SURNAMES_TOO, FAMILY)
flag(NEVER, NO)
flag(SELDOM, RARE)
flag(TAKES, TAKE)
flag(COUNTS, COUNT)
flag(ALONG, AFTER)
flag(HOW_ONE, HOW1)
flag(DO, DO1)
flag(SAID, SAY)
flag(ABROAD, FOREIGN)
const DOES_SET = new Set(DOES)
const TITLE_SET = new Set(TITLES)

/** Whether somebody does something at this place, speaks, or is talked to: 鴛鴦笑道, not 紅燈帳底臥鴛鴦. */
export function isSomebodyAt(s: string, at: number, end: number): boolean {
  return !!doing(s, end) || speaks(s, end, at - 1) || (at > 0 && (!!(FLAGS[s.charCodeAt(at - 1)] & TAKE) || s[at - 1] === '找' || s[end] === '等')) || (s[at - 1] === '「' && /[，！]/.test(s[end] ?? ''))
}

/** Whether a word is rather the thing at this place, and nobody's name: the end of a verb's words (臥鴛鴦), or in a verse. */
export function isThingAt(s: string, at: number, end: number): boolean {
  const before = at ? FLAGS[s.charCodeAt(at - 1)] : EDGE
  if (before & HAN && !(before & (OPEN | AFTER | RARE))) return true
  // four clauses of one length: 霽月難逢，彩云易散。心比天高，身為下賤
  const clause = (i: number, step: 1 | -1): number => {
    let n = 0
    while (n < 9 && s[i + step * n] !== undefined && !(FLAGS[s.charCodeAt(i + step * n)] & EDGE)) n++
    return n
  }
  const [lead, tail] = [clause(at - 1, -1), clause(end, 1)]
  const length = lead + tail + end - at
  if (length < 4 || length > 8) return false
  let same = 1
  for (let i = at - lead - 2; same < 4 && i > 0 && clause(i, -1) === length; i -= length + 1) same++
  for (let i = end + tail + 1; same < 4 && i < s.length && clause(i, 1) === length; i += length + 1) same++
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

/** Words by their first two letters, to be met in a text. */
type Starts<T> = Map<number, T[]>
const pairAt = (s: string, i: number): number => s.charCodeAt(i) * 65536 + s.charCodeAt(i + 1)
function byStart<T>(items: Iterable<T>, wordOf: (item: T) => string): Starts<T> {
  const starts: Starts<T> = new Map()
  for (const item of items) {
    const key = pairAt(wordOf(item), 0)
    const same = starts.get(key)
    if (same) same.push(item)
    else starts.set(key, [item])
  }
  // the longest first
  for (const same of starts.values()) same.sort((a, b) => wordOf(b).length - wordOf(a).length)
  return starts
}

/** What finds names in a text: the longest that begins at a letter. */
export function nameFinder(names: Iterable<string>): (text: string, i: number) => string | undefined {
  const starts = byStart([...names].filter((name) => name.length > 1), (name) => name)
  return (text, i) => starts.get(pairAt(text, i))?.find((name) => text.startsWith(name, i))
}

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
  return [...found].filter(([word, { starts, does }]) => starts >= least && (does || SURNAMES.includes(word[0]))).map(([word]) => newWord(word))
}

const newWord = (word: string): Word => ({ word, n: 0, starts: 0, ends: 0, does: 0, spoke: 0, taken: 0, seen: 0, is: 0, owns: 0, listed: 0, counted: 0, called: 0, split: 0, next: new Map(), last: new Map() })

/** Looks at every place the words stand in; `covers` says that one is only part of a longer name there. */
function look(s: string, words: Iterable<Word>, covers?: (from: number, to: number) => boolean): void {
  const starts = byStart(words, ({ word }) => word)
  for (let i = 0; i < s.length - 1; i++) {
    const here = starts.get(pairAt(s, i))
    if (!here) continue
    const last = i ? s.charCodeAt(i - 1) : 10
    const before = FLAGS[last]
    for (const one of here) {
      const end = i + one.word.length
      if ((one.word.length > 2 && !s.startsWith(one.word, i)) || covers?.(i, end)) continue
      const next = end < s.length ? s.charCodeAt(end) : 10
      const after = FLAGS[next]
      one.n++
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
const [OF, OF_OLD, AND_MARK, AND, AND_OLD, SEVERAL, OPENS, COMMA, CALL, COLON, DONE, DOING, IS] = [...'的之、和与们「，！：了着是'].map((c) => c.charCodeAt(0))

/** What a word nobody is called by begins with, or ends with: 人報, 入帳; 窗外, 林子裏. */
const NOT_FIRST = new Set('请人有在到去来说道问听看见望想知起开做放给前后里外内口手心头眼脸身当无非入出上下不打吃住今昨次忽忙急拜跪坐站走叫喊哭笑')
const NOT_LAST = new Set('里外内上下前后边处旁傍间时日夜声地一')

const PLACE = /[郡县州府城寨庄村镇山河江湖海国寺庙关桥路街宫殿楼阁峰岭岗冈洞谷岛省市区院堂馆店屋房宗派盟帮]$/

const words = new Intl.Segmenter('zh', { granularity: 'word' })
/** Whether the browser's own list has it as one word (许多, 东西; some famous names as well). */
export const isWord = (name: string): boolean => [...words.segment(name)].length === 1

const PLAIN = new Set([...SOMEBODY, ...list('弟子 护卫 侍卫 卫士 士兵 士卒 修士 武士 强者 高手')])
const COMMON = new Set([...KIN, ...WORK, ...SOMEBODY, ...ADDRESS, ...TITLES, '人家'])

/** People without a name, one or several: 老和尚, 丫頭婆子, 二人. */
export function isCommon(word: string): boolean {
  if (COMMON.has(word)) return true
  if (/^[众诸群各这那此某两几一二三四五六七八九十]/.test(word) && /[人个位名者]$/.test(word)) return true
  if (word.length > 2 && /^[老小大二三四五六七八九十众诸群各男女新旧假贼]/.test(word) && COMMON.has(word.slice(1))) return true
  if (/[们等辈贼]$|[二三两吴魏蜀汉]人$|^多[官人]/.test(word) || /^[众群]|^诸[^葛]/.test(word)) return true
  // 白衣少年, 黑袍老者
  if (word.length > 2) for (const length of [2, 3]) if (PLAIN.has(word.slice(-length)) && !TITLE_SET.has(word.slice(-length))) return true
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

/** The family name a name begins with. */
export const familyOf = (word: string): string => (DOUBLE.some((double) => word.startsWith(double)) ? word.slice(0, 2) : FLAGS[word.charCodeAt(0)] & FAMILY ? word[0] : '')
/** The title it ends with: 夫人 of 王夫人. */
export function titleOf(word: string): string {
  for (const length of [3, 2]) if (word.length > length && TITLE_SET.has(word.slice(-length))) return word.slice(-length)
  return word.length > 1 && word.length < 4 && TITLE.includes(word.at(-1)!) ? word.at(-1)! : ''
}

const OPEN = DO1 | HOW1 | SAY | TAKE | NO

/** How sure a word is a name, by the places it stands in; 0 when something else explains it. */
function sureness(w: Word, words: ReadonlyMap<string, Word>): number {
  const { word, n } = w
  if (!n || isCommon(word) || ORDINARY.has(word) || DOUBLE.includes(word)) return 0
  const family = familyOf(word)
  const strong = family.length > 1 || (!!family && SURNAMES.includes(family))
  // 林家; 司徒王
  if (family && word.length === family.length + 1 && /[家府门宅军兵营党朝国]/.test(word.at(-1)!)) return 0
  if ((ORDINARY.has(word.slice(0, 2)) && !titleOf(word)) || (!family && NOT_FIRST.has(word[0]))) return 0
  const abroad = isAbroad(word)
  if (NOT_LAST.has(word.at(-1)!) && !abroad && (!strong || word.length === 2)) return 0
  if (!strong && word.length > 2 && COMMON.has(word.slice(0, 2)) && !TITLE_SET.has(word.slice(2))) return 0
  // the first part of a longer word, or the last
  const [next, nextN] = most(w.next)
  const [last, lastN] = most(w.last)
  if (n > 2 && nextN / n > 0.7 && FLAGS[next] & HAN && !(FLAGS[next] & OPEN)) return 0
  if (n > 2 && lastN / n > 0.7 && FLAGS[last] & HAN && !(FLAGS[last] & OPEN)) return 0
  // (the letter next to it is rather of a word with that one: 王夫|人, 辛亥革|命)
  if (n > 2 && nextN / n > 0.5 && FLAGS[next] & HAN && isWord(word.at(-1)! + String.fromCharCode(next))) return 0
  if (n > 2 && lastN / n > 0.5 && FLAGS[last] & HAN && isWord(String.fromCharCode(last) + word[0])) return 0
  if (next === COLON && nextN / n > 0.5 && FLAGS[word.charCodeAt(word.length - 1)] & SAY) return 0
  if (w.split / n > 0.25 || (n >= 10 && w.starts / n < 0.08)) return 0

  const person = (w.does + w.spoke) / (n + 1)
  const met = w.taken + w.listed + w.called
  const object = (met + (w.owns + w.seen + w.is) / 2) / (n + 1)
  // (顧明哲, 陳四爺: a family name and two letters that keep beginning clauses, with this and that after them, need little more; 白眉道人)
  // ...and 張翼德 is not 張翼, however seldom he does anything by that name
  const shorter = words.get(word.slice(0, -1))
  const full = strong && word.length === family.length + 2
  const whole =
    ((full || (titleOf(word).length > 1 && word.length > 3)) && w.starts >= 2 && w.starts / n >= 0.5 && w.next.size > 2) ||
    (full && shorter && n >= 5 && n / shorter.n > 0.05 && w.next.size > 4 && !(FLAGS[word.charCodeAt(word.length - 1)] & (OPEN | AFTER | RARE)))
  if (!whole && (w.does + w.spoke + met < 1 || person + object < 0.1)) return 0
  if (n < 3 && person < 0.3) return 0
  const title = titleOf(word)
  const familiar = /^[阿小老][^\n]$/.test(word)
  const given = word.slice(familiar ? 1 : family.length, title ? -title.length : undefined) || word
  const rare = [...given].filter((c) => FLAGS[c.charCodeAt(0)] & RARE).length
  const [start, end] = [FLAGS[word.charCodeAt(0)], FLAGS[word.charCodeAt(word.length - 1)]]
  const base = words.get(word.slice(0, -1))
  const rest = words.get(word.slice(1))
  // 寶玉笑, 玄德從, 向寶玉, 連王夫人
  if (end & (DO1 | HOW1 | SAY | TAKE) && !title && ((base && base.n > n * 1.3) || object < 0.05)) return 0
  if (word.length === 2 && end & AFTER && object < 0.06) return 0
  if (end & (AFTER | RARE) && base && base.n > n * 3 && !title) return 0
  if (base && base.n > n * 8 && met < 2 && !title && !DOUBLE.includes(base.word)) return 0
  if (start & (DO1 | HOW1 | SAY | TAKE | RARE) && rest && rest.n > n && !title && !familiar && (!family || met < 2)) return 0
  // 求老爺 (but 端王)
  if (title && !family && (title.length > 1 || n < 10) && start & (given.length > 1 ? OPEN : OPEN | RARE | COUNT)) return 0
  // 微微, 暗暗 (but 翠翠); 赤淋淋; 兩個婆子
  if (word.length === 2 && word[0] === word[1] && (HOW.has(word) || w.taken + w.called + (w.starts / n > 0.5 ? w.is : 0) < (n < 20 ? 1 : 2))) return 0
  if ((!strong && !title && word.length === 3 && word[1] === word[2]) || /^[一二三四五六七八九十两几][个位名家]/.test(word)) return 0
  const kind = title && (family || given.length > 1) ? 'titled' : abroad ? 'abroad' : family && word.length <= family.length + 2 ? 'family' : familiar ? 'familiar' : 'free'
  if (kind === 'free' && n < 3) return 0
  if (kind === 'free' && word.length > 3 && ((met < 1 && (person < 0.3 || w.starts / n < 0.6 || rare > 0)) || [2, 3].some((length) => (words.get(word.slice(0, length))?.n ?? 0) > n * 1.3))) return 0
  // what is done may follow any word of a clause, but nobody takes 忽然 along or talks to 高聲
  if (!strong && !title && !abroad && (!family || word.length === 2) && n >= 8 && met / n < 0.04) return 0
  return (
    4 * Math.min(0.5, person) +
    4 * Math.min(0.3, object) +
    (0.5 * w.starts) / n +
    Math.log2(n) / 10 +
    { titled: 1.9, abroad: 1.9, family: strong ? 1.7 : 1.1, familiar: 1.1, free: 0 }[kind] -
    // (how it is used says more the more often it is)
    (kind !== 'family' || !strong ? (isWord(word) ? 0.6 : 0) : 0) * (n < 50 ? 1 : 0.6) -
    0.4 * rare * (n < 50 ? 1 : 0.4) -
    (kind === 'free' && met < 1 ? 0.6 : 0) -
    (PLACE.test(word) ? 0.8 : 0) -
    8 * (w.counted > 1 || n < 20 ? w.counted / (n + 1) : 0) -
    (2 * w.split) / n -
    (n >= 8 && w.ends / n < 0.02 ? 1 : 0)
  )
}

/** 伊莉莎白, 哈利・波特 */
const isAbroad = (word: string): boolean => word.includes('・') || (word.length > 2 && [...word].every((c) => FLAGS[c.charCodeAt(0)] & FOREIGN) && [...word].some((c) => ABROAD_ONLY.has(c)))

/** ...enough for a name. A long book has more words that could be one by chance, and what is seen often is surer. */
const enough = (length: number, n: number): number => 1.7 + 0.5 * Math.min(1, length / 600_000) - (n >= 50 ? 0.2 : n >= 20 ? 0.15 : 0) + (n < 8 && length > 300_000 ? 0.1 : 0)
/** ...when half of it is known already: 賈寶玉 beside 寶玉 */
const LIKELY = 1

/** How sure each of the words of a text is a name; for the lists here to be looked at. */
export function weigh(s: string, least: number): Map<string, Word & { sure: number }> {
  const words = new Map(candidates(s, least).map((w) => [w.word, w]))
  look(s, words.values())
  const weighed = new Map<string, Word & { sure: number }>()
  for (const w of words.values()) weighed.set(w.word, { ...w, sure: sureness(w, words) })
  return weighed
}

/** 哈利・波特 wherever he is written so, and what his parts are. Few books have two words with that dot between them that aren't somebody's. */
function dotted(s: string): { whole: Set<string>; parts: Set<string> } {
  const whole = new Set<string>()
  const parts = new Set<string>()
  const MOST = 9
  const isLetter = (i: number): boolean => i >= 0 && i < s.length && !!(FLAGS[s.charCodeAt(i)] & (HAN | LATIN)) && !(FLAGS[s.charCodeAt(i)] & (NO | TAKE))
  for (let dot = s.indexOf(DOT); dot >= 0; dot = s.indexOf(DOT, dot + 1)) {
    // as far as foreign letters go; if that is next to nothing (阿不思・), to the start of the clause
    let from = dot
    while (dot - from < MOST && isForeign(s, from - 1)) from--
    if (dot - from < 2) while (dot - from < 4 && isLetter(from - 1)) from--
    let to = dot
    for (let parts = 1; s[to] === DOT && parts < 4; parts++) {
      const part = to + 1
      to = part
      while (to - part < MOST && isForeign(s, to)) to++
      if (to - part < 2) while (to - part < 3 && isLetter(to)) to++
      // (…・波特道：)
      if (to - part > 2 && s[to - 1] === '道' && FLAGS[s.charCodeAt(to)] & EDGE) to--
    }
    const names = s.slice(from, to).split(DOT)
    dot = to - 1
    // (《論語・子罕》 is a book)
    if (names.some((name) => name.length < 2) || s.slice(Math.max(0, from - 12), from).lastIndexOf('《') > s.slice(Math.max(0, from - 12), from).lastIndexOf('》') || !names.some((name) => [...name].every((_, i) => isForeign(name, i)))) continue
    whole.add(names.join(DOT))
    for (const name of names) parts.add(name)
  }
  return { whole, parts }
}
const DOT = '・'
const isForeign = (s: string, i: number): boolean => i >= 0 && i < s.length && !!(FLAGS[s.charCodeAt(i)] & FOREIGN)

/** The names in a book's chapters, as the book writes them, and how often, the most used first. */
export function findNames(chapters: readonly string[]): Map<string, number> {
  const text = chapters.join('\n')
  const s = plain(text, isDotted(text))
  const words = weigh(s, Math.max(2, Math.min(6, Math.round(s.length / 300_000) + 1)))
  const names = new Set<string>()
  for (const { word, n, sure } of words.values()) if (sure >= enough(s.length, n)) names.add(word)
  // both halves of 哈利・波特, where they do anything by themselves
  const { whole, parts } = dotted(s)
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
  const surest = [...names]
  for (const { word, sure } of words.values()) {
    if (names.has(word) || sure < LIKELY) continue
    const given = word.slice(familyOf(word).length)
    if ((given.length > 1 && given !== word && names.has(given)) || (word.length === 2 && surest.some((name) => name.length === word.length + familyOf(name).length && name.endsWith(word) && familyOf(name)))) names.add(word)
  }

  // those that are part of longer ones are looked at again where they stand alone: 阮小 never does
  const inside = new Set<string>()
  for (const name of names) for (let from = 0; from < name.length - 1; from++) for (let to = from + 2; to <= name.length; to++) if (to - from < name.length && names.has(name.slice(from, to))) inside.add(name.slice(from, to))
  if (inside.size) {
    const ends = coverage(s, names)
    const again = new Map([...inside].map((word) => [word, newWord(word)]))
    look(s, again.values(), (from, to) => ends[from] > to || (ends[from] === to && from > 0 && ends[from - 1] === to))
    for (const w of again.values()) {
      if (w.n < 2 || (!parts.has(w.word) && sureness(w, words) < (words.get(w.word)!.n > w.n * 10 ? enough(s.length, w.n) : LIKELY))) names.delete(w.word)
    }
  }

  const counts = new Map<string, number>()
  const find = nameFinder(names)
  for (let i = 0; i < s.length - 1; i++) {
    const name = find(s, i)
    if (!name) continue
    const written = text.slice(i, i + name.length)
    counts.set(written, (counts.get(written) ?? 0) + 1)
    i += name.length - 1
  }
  return new Map([...counts].sort((a, b) => b[1] - a[1]))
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
