// A Chinese text in one set of characters, so that the lists and rules here need to know one way of
// writing each word: Simplified for Traditional, one kind of quotation marks, and no halfwidth
// punctuation. Letter for letter: a place in the one is the same place in the other.

/** Traditional characters and the Simplified ones that are read for them, as far as the lists here have them. */
const PAIRS =
  '丟丢並并乾干亂乱亞亚佈布佔占佢他併并來来侖仑侷局係系俠侠俬私倆俩個个們们倖幸倫伦偉伟側侧偵侦傑杰備备傢家傭佣傳传債债傷伤僅仅僕仆僱雇價价儀仪儍傻優优儲储兇凶兒儿兗兖內内兩两凈净凱凯別别則则剋克剛刚劃划劄札劇剧劉刘劊刽劍剑劑剂勁劲務务勞劳勢势勸劝區区卻却卽即厤历厲厉參参叢丛吳吴吿告呂吕呌叫員员唸念問问啓启啞哑啟启喚唤喫吃' +
  '喬乔單单嗇啬嗎吗嘆叹嘍喽嘗尝噁恶噹当嚇吓嚐尝嚥咽嚮向嚴严囉啰囌苏囑嘱囘回國国圍围園园圓圆圖图團团埰采執执堅坚報报場场塊块塚冢塢坞塵尘墰坛墻墙壇坛壜坛壞坏壯壮壽寿夢梦夥伙奧奥妝妆妳你姊姐姦奸姪侄婁娄婦妇婭娅媽妈嫗妪嬤嬷嬪嫔嬭奶嬰婴嬸婶孃娘孫孙學学孿孪宮宫寀采寗宁實实寧宁審审寫写寶宝將将尋寻對对導导屍尸層层屬属岡冈峯峰島岛' +
  '崑昆崗岗崙仑嵐岚嵗岁嶺岭嶽岳巖岩帥帅師师帳帐帶带幫帮幷并幹干幾几庫库廂厢廈厦廚厨廝厮廟庙廠厂廢废廣广廬庐廳厅廻回張张強强彆别彌弥彔录彫雕彿佛後后徑径從从復复徹彻悶闷惡恶愛爱慣惯慮虑慶庆慼戚慾欲憂忧憑凭憲宪應应懞蒙懲惩懷怀戀恋戰战戲戏戶户捨舍採采揚扬揮挥搖摇搧扇搶抢摟搂摯挚摺折撐撑撥拨撫抚撲扑撿捡擊击擠挤擡抬擺摆攝摄攬揽' +
  '敎教敵敌數数斬斩於于旂旗旣既昇升時时晉晋晝昼暈晕暢畅曆历曏向書书會会朮术東东枱台査查條条棗枣棧栈楊杨業业極极榦干榮荣槍枪樂乐樑梁樓楼樣样樹树橋桥機机橫横檔档檢检檯台櫃柜櫻樱權权欒栾欽钦歎叹歐欧歡欢歲岁歷历歸归殘残殭僵殺杀氣气決决沒没沖冲況况淚泪淨净淩凌淺浅測测湯汤準准溝沟溫温滿满漁渔漢汉漸渐潁颍潑泼潔洁潤润澤泽濛蒙濟济' +
  '濱滨濶阔瀋沈瀨濑瀰弥灑洒灘滩灣湾為为烏乌無无煙烟煩烦熱热燈灯燒烧營营燭烛爐炉爲为爺爷爾尔牀床牆墙牠它牴抵狀状猶犹獃呆獄狱獅狮獨独獵猎獸兽現现琱雕瑪玛環环瓊琼產产産产甯宁畢毕畫画異异畵画當当痠酸瘋疯癡痴癥症發发皺皱盜盗監监盤盘盧卢眞真眾众睜睁矇蒙矓眬硃朱碼码磚砖磯矶礦矿祂他祇只祕秘祿禄禦御禪禅禮礼禱祷禿秃稅税稟禀種种稱称' +
  '穀谷穩稳窩窝窮穷筆笔箇个箚札節节範范築筑簡简籃篮籠笼粧妆糧粮糰团紀纪約约紅红紋纹納纳紐纽紙纸級级紮扎細细紳绅紹绍終终絃弦組组結结絕绝給给統统絲丝絶绝絹绢綁绑綉绣經经綠绿綢绸綫线維维網网綵彩綺绮綽绰綾绫緊紧緑绿線线緝缉編编緩缓緬缅練练緻致縣县縫缝縮缩縱纵總总繆缪織织繡绣繩绳繫系繼继續续纔才罈坛罎坛罵骂罷罢羅罗羣群義义習习' +
  '翫玩聖圣聞闻聰聪聲声聳耸聶聂職职聼听聽听聾聋肅肃脣唇脩修脫脱腦脑腫肿腳脚膚肤臉脸臘腊臟脏臥卧臺台與与興兴舉举舊旧舖铺舘馆艦舰茲兹荊荆莊庄華华菴庵菸烟萊莱萬万葉叶著着葯药蓆席蓋盖蓮莲蔔卜蔘参蔣蒋蕭萧薑姜薦荐薩萨薹苔藍蓝藝艺藥药藺蔺蘇苏蘭兰處处虜虏號号蝦虾蠻蛮衆众術术衕同衚胡衛卫衝冲衞卫衹只裏里補补裝装裡里製制複复襖袄襪袜' +
  '襬摆覈核見见視视親亲覺觉觀观計计訊讯討讨訓训訖讫託托記记訝讶訪访設设許许訴诉診诊証证詔诏詞词試试詩诗詫诧話话該该詳详誇夸誌志認认語语說说説说誰谁課课調调談谈請请諜谍諢诨諦谛諫谏諭谕諱讳諸诸諾诺謀谋謂谓謅诌講讲謝谢證证識识譚谭譯译議议護护譽誉讀读讓让讚赞豈岂豐丰豬猪貍狸貓猫貝贝負负財财貢贡貧贫貨货販贩責责貴贵買买費费貼贴' +
  '賀贺資资賈贾賊贼賓宾賜赐賞赏賠赔賢贤賣卖賤贱賬账賭赌賴赖賽赛贈赠贊赞趕赶趙赵跡迹蹟迹車车軍军軒轩較较輔辅輕轻輛辆輩辈輪轮輯辑轄辖轅辕轉转轎轿辦办辭辞辯辩農农迴回逕径這这連连週周進进遊游運运過过達达遜逊遞递遠远適适遲迟遷迁選选遺遗邁迈還还邊边郵邮鄉乡鄒邹鄔邬鄧邓鄭郑鄰邻醜丑醣糖醫医釋释針针釵钗鈍钝鈔钞鈕钮鈡钟鈴铃銀银銷销' +
  '鋒锋鋪铺鋼钢錄录錢钱錫锡録录錶表鍵键鍼针鍾钟鎖锁鎭镇鎮镇鏇旋鏈链鏡镜鏢镖鐘钟鐵铁長长門门閆闫閉闭開开閑闲閒闲間间閔闵閣阁閤合閨闺閭闾閻阎闆板闇暗闈闱闊阔闕阙關关闞阚陝陕陞升陣阵陰阴陳陈陸陆陽阳隊队階阶隨随隱隐隴陇隸隶隻只雖虽雙双雜杂雞鸡離离難难雲云電电霧雾靈灵靜静鞏巩鞦秋韆千韋韦韓韩項项順顺須须預预頓顿領领頭头顏颜顔颜' +
  '願愿顛颠顧顾顯显風风颱台飛飞飯饭餅饼養养餘余館馆餬糊餵喂饒饶馬马馮冯駒驹駕驾駙驸駛驶駝驼駡骂駱骆騎骑騙骗騰腾騾骡驀蓦驗验驚惊驛驿髒脏體体髮发鬆松鬍胡鬚须鬢鬓鬥斗鬧闹鬱郁魚鱼魯鲁鮑鲍鮮鲜鱗鳞鳥鸟鳳凤鳴鸣鴇鸨鴉鸦鵑鹃鵡鹉鵰雕鶯莺鶴鹤鷄鸡鷹鹰鸚鹦鹹咸鹽盐麗丽麥麦麪面麫面麯曲麴曲麵面麼么麽么黃黄點点黨党鼕冬齊齐齋斋齣出龍龙龐庞' +
  '龔龚龜龟'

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
