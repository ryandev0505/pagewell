// A Chinese text in one set of characters, so that the lists and rules here need to know one way of
// writing each word: Simplified for Traditional, one kind of quotation marks, and no halfwidth
// punctuation. Letter for letter: a place in the one is the same place in the other.

/** Traditional characters and the Simplified ones that are read for them, as far as the lists here have them. */
const PAIRS =
  '丟丢並并乾干亂乱亞亚佈布佔占佢他併并來来侖仑侷局係系俠侠俬私倆俩個个們们倖幸倫伦偉伟側侧偵侦傑杰備备傢家傭佣傳传傷伤僅仅僕仆價价儀仪儍傻優优儲储兇凶兒儿內内兩两凈净凱凯別别則则剋克剛刚劃划劉刘劊刽劍剑勁劲勞劳勢势勸劝區区卻却卽即厤历厲厉參参吳吴吿告呂吕呌叫員员唸念問问啞哑喚唤喫吃喬乔單单嗎吗嘆叹嘍喽嘗尝噁恶噹当嚇吓嚐尝' +
  '嚥咽嚮向嚴严囉啰囌苏囑嘱囘回國国圍围園园圓圆圖图團团埰采場场塊块塚冢壞坏壯壮壽寿夥伙奧奥妳你姊姐姦奸姪侄婁娄婦妇婭娅媽妈嫗妪嬤嬷嬪嫔嬭奶嬰婴嬸婶孃娘孫孙學学宮宫寀采寗宁實实寧宁寫写寶宝將将尋寻對对導导層层岡冈峯峰島岛崑昆崗岗崙仑嵐岚嵗岁嶺岭嶽岳巖岩帥帅師师帳帐帶带幫帮幷并幹干幾几庫库廂厢廚厨廝厮廟庙廢废廣广廳厅廻回張张' +
  '強强彆别彌弥彔录彿佛後后從从復复悶闷惡恶愛爱慣惯慮虑慼戚慾欲憂忧憑凭應应懞蒙懲惩懷怀戀恋戰战戲戏戶户捨舍捲卷採采揚扬揮挥搖摇搧扇搶抢摟搂摯挚摺折撐撑撥拨撫抚撲扑撿捡擊击擠挤擡抬擺摆攬揽敎教敵敌數数斬斩於于旂旗旣既昇升時时晉晋晝昼暢畅曆历曏向書书會会東东枱台査查條条楊杨業业極极榦干榮荣槍枪樂乐樑梁樓楼樣样樹树橋桥機机橫横' +
  '檔档檢检檯台櫃柜櫻樱權权欒栾欽钦歎叹歐欧歡欢歲岁歷历歸归殺杀氣气決决沒没沖冲況况淚泪淨净淩凌淺浅測测湯汤溫温滿满漁渔漢汉漸渐澤泽濛蒙濟济濱滨濶阔瀋沈瀨濑瀰弥灑洒灘滩灣湾為为烏乌無无煙烟煩烦熱热燈灯燒烧營营燭烛爐炉爲为爺爷爾尔牀床牠它狀状猶犹獃呆獨独獵猎獸兽現现瑪玛環环瓊琼甯宁畢毕畫画異异畵画當当痠酸瘋疯癥症發发皺皱盜盗' +
  '監监盤盘盧卢眞真眾众睜睁矇蒙矓眬硃朱祂他祇只祕秘祿禄禦御禪禅禮礼禱祷禿秃稟禀種种稱称穀谷穩稳窩窝筆笔箇个節节範范簡简籠笼糧粮糰团紀纪約约紅红納纳紐纽紙纸級级紮扎細细紳绅紹绍終终絃弦組组結结絕绝給给統统絲丝絶绝絹绢經经綠绿綫线維维網网綵彩綺绮綽绰綾绫緊紧緑绿線线編编緩缓練练緻致縣县縫缝縮缩縱纵總总繆缪織织繫系繼继續续纔才' +
  '罵骂罷罢羅罗羣群義义習习翫玩聖圣聞闻聲声聳耸聶聂職职聼听聽听聾聋肅肃脣唇脩修脫脱腦脑腳脚膚肤臉脸臟脏臺台與与興兴舉举舊旧舖铺舘馆茲兹荊荆莊庄華华菴庵菸烟萊莱萬万葉叶著着葯药蓆席蓋盖蓮莲蔔卜蔘参蔣蒋蕓芸蕭萧薑姜薩萨薹苔藍蓝藝艺藥药藺蔺蘇苏蘭兰處处號号蝦虾蠻蛮衆众衕同衚胡衛卫衝冲衞卫衹只裏里補补裝装裡里製制複复襪袜襬摆見见' +
  '視视親亲覺觉觀观計计託托記记訝讶訪访許许訴诉証证詔诏詞词試试詩诗詫诧話话該该詳详誇夸誌志認认語语說说説说誰谁調调談谈請请諢诨諦谛諫谏諭谕諱讳諸诸諾诺謀谋謂谓謅诌謝谢證证識识譚谭譯译議议護护譽誉讀读讓让讚赞豈岂豐丰豬猪貓猫貝贝負负財财貢贡貧贫販贩責责貴贵買买費费貼贴賀贺賈贾賊贼賓宾賜赐賞赏賠赔賢贤賣卖賤贱賬账賴赖賽赛贈赠' +
  '贊赞趕赶趙赵跡迹蹟迹車车軍军軒轩較较輕轻輛辆輩辈輪轮輯辑轄辖轅辕轉转轎轿辦办辭辞辯辩農农迴回這这連连週周進进遊游運运過过達达遜逊遠远適适遲迟遷迁選选遺遗邁迈還还邊边郵邮鄉乡鄒邹鄔邬鄧邓鄭郑鄰邻醫医釋释針针釵钗鈍钝鈔钞鈕钮鈡钟鈴铃銀银鋒锋鋪铺錄录錢钱錫锡録录錶表鍵键鍼针鍾钟鎖锁鎭镇鎮镇鏇旋鏈链鏡镜鏢镖鐘钟鐵铁長长門门閆闫' +
  '閉闭開开間间閔闵閣阁閤合閨闺閭闾閻阎闆板闇暗闈闱闊阔闕阙關关闞阚陝陕陞升陣阵陰阴陳陈陸陆陽阳隊队階阶隨随隱隐隻只雖虽雙双離离難难雲云電电霧雾靈灵靜静鞏巩鞦秋韆千韋韦韓韩項项順顺須须頓顿領领頭头顏颜顔颜願愿顧顾顯显風风颱台飛飞飯饭餅饼養养餘余館馆餬糊餵喂饒饶馬马馮冯駒驹駕驾駙驸駝驼駡骂駱骆騎骑騙骗騰腾驀蓦驗验驚惊髒脏體体' +
  '髮发鬆松鬍胡鬚须鬢鬓鬥斗鬧闹鬱郁魚鱼魯鲁鮑鲍鱗鳞鳳凤鳴鸣鴉鸦鵑鹃鶯莺鶴鹤麗丽麥麦麪面麫面麯曲麴曲麵面麼么麽么黃黄點点黨党鼕冬齊齐齋斋齣出龍龙龐庞龔龚龜龟'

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
