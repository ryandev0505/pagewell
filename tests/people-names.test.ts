import { describe, expect, it } from 'vitest'
import { findNames } from '../src/renderer/src/reader/people/names'
import { book, hongloumeng, xiyouji } from './people-books'
import { CITY_NOVEL, CLASSICAL, DETECTIVE, ENGLISH, ESSAY, FRENCH, HANDBOOK, HISTORY, JAPANESE, MAGIC, OFFICIALS, POEM, RECIPE, RUSSIAN, WEB_NOVEL } from './people-pages'

const namesIn = (text: string): string[] => [...findNames(book(text).map((section) => section.text)).keys()]
/** What stands where a name could, and is none. */
const NOBODY = ['點頭', '点头', '商議', '三人', '眾人', '众人', '起身', '大家', '東西', '东西', '許多', '许多', '周圍', '周围', '忽然', '老人', '少年', '少女', '沉默', '不知']

describe('the people of a novel', () => {
  /** What goes on among three people on every page of a book. */
  const talk = (a: string, b: string, c: string): string =>
    `${a}道：「昨夜的雨真大。」${b}笑道：「我倒睡得好。」${a}點了點頭。${c}對${b}說：「船還沒有來。」${b}看了看天，${a}卻不說話。${c}走到門口，${a}問道：「還早麼？」${a}和${b}一齊坐下。${c}說：「不早了。」眾人都看著${c}，${c}低頭一笑。${b}叫${c}等著，說：「我去問問。」${c}說道：「也好。」`

  /** ...and a whole book of two of them. */
  const LONG = '魯清笑道：「好。」魯清對秦浩說：「走。」秦浩點了點頭。'.repeat(2300)

  it('are found in a web novel', () => {
    const names = namesIn(WEB_NOVEL)
    expect(names).toEqual(expect.arrayContaining(['林凡', '蘇雪', '林浩', '林震天', '葉清璇', '林嘯', '歐陽烈', '小翠', '王胖子']))
    for (const word of NOBODY) expect(names).not.toContain(word)
  })

  it('are found in Simplified characters, between “ ”', () => {
    const names = namesIn(CITY_NOVEL)
    expect(names).toEqual(expect.arrayContaining(['沈知夏', '陆景深', '顾明哲', '林薇', '周叔', '陆老爷子', '陈助理']))
    for (const word of NOBODY) expect(names).not.toContain(word)
  })

  it('are found by foreign names, with a dot in them or without', () => {
    expect(namesIn(DETECTIVE)).toEqual(expect.arrayContaining(['福爾摩斯', '華生', '雷斯垂德', '赫德森太太', '伊莉莎白', '羅伊洛特醫生', '詹姆斯']))
    expect(namesIn(MAGIC)).toEqual(expect.arrayContaining(['哈利・波特', '哈利', '罗恩', '赫敏', '海格', '斯内普', '马尔福']))
    expect(namesIn(RUSSIAN)).toEqual(expect.arrayContaining(['索羅金', '娜斯塔霞', '伊凡・伊里奇', '柳芭', '格里戈里', '安德烈・彼得羅維奇・索羅金']))
    // (the dot of some editions is a full stop where others have 。)
    expect(namesIn(MAGIC.replaceAll('・', '．'))).toEqual(expect.arrayContaining(['哈利．波特', '哈利']))
  })

  it('are found in translations from English, French and Japanese', () => {
    expect(namesIn(ENGLISH)).toEqual(expect.arrayContaining(['約翰', '約翰・哈特利', '瑪格麗特', '希爾頓太太', '夏洛特', '夏洛特・布萊克伍德']))
    expect(namesIn(FRENCH)).toEqual(expect.arrayContaining(['皮埃尔', '皮埃尔·杜瓦尔', '露易丝', '让·莫罗', '杜邦先生', '于勒神父']))
    expect(namesIn(JAPANESE)).toEqual(expect.arrayContaining(['渡邊', '田中', '早川', '綾子', '松本課長']))
    expect(namesIn(LONG + '清水見底。清水推著船走。'.repeat(8))).not.toContain('清水')
    // (山口 is a mountain pass and 田中 a field where nobody else is Japanese)
    expect(namesIn(talk('秦浩', '魯清', '蘇雪').repeat(3) + '山口的風很大。到了山口，秦浩停下來。山口沒有人。田中有水。田中的稻子黃了。')).not.toEqual(expect.arrayContaining([expect.stringMatching(/山口|田中/)]))
  })

  it('with a dot in them end where they end', () => {
    const page = '他記得瑪麗・威爾斯。瑪麗・威爾斯連忙站起來。「瑪麗・威爾斯！」他叫道。路易斯・卡洛爾笑了。他看見蘇珊・李。蘇珊・李說：「早。」路易斯・卡洛爾說：「早。」'
    expect(namesIn(page).sort()).toEqual(['瑪麗・威爾斯', '路易斯・卡洛爾', '蘇珊・李'].sort())
  })

  it('with a title after them have it all, and so do those that begin with a verb', () => {
    const page = '德・拉蒙夫人笑了。市長拉蒙先生說：「早。」德・克魯瓦侯爵走進來，德・拉蒙夫人站起來。拉蒙先生看了看德・克魯瓦侯爵，說道：「請坐。」拉蒙先生坐下。'
    const names = namesIn(page.repeat(2))
    expect(names.sort()).toEqual(['德・克魯瓦侯爵', '德・拉蒙夫人', '拉蒙先生'].sort())
    // (and no name is always followed by one and the same letter)
    expect(namesIn(LONG + '比爾蘭大笑道：「好。」魯清對比爾蘭大說：「走。」比爾蘭大坐下。'.repeat(9))).not.toContain('比爾蘭')
  })

  it('may be a part of a longer name', () => {
    const names = namesIn('伊凡・伊里奇・索羅金走進來。伊凡・伊里奇笑了。伊凡・伊里奇・索羅金坐下。伊凡・伊里奇說：「好。」')
    expect(names).toEqual(expect.arrayContaining(['伊凡・伊里奇・索羅金', '伊凡・伊里奇']))
  })

  it('are found in older prose, and in classical Chinese', () => {
    expect(namesIn(OFFICIALS)).toEqual(expect.arrayContaining(['沈伯安', '沈老太太', '胡師爺', '阿根', '費小舫', '邢觀察', '梅寶卿', '陸中丞']))
    expect(namesIn(CLASSICAL)).toEqual(expect.arrayContaining(['王生', '張誠', '張訥', '牛氏']))
  })

  it('may have a letter that is seldom in a name, where the book leaves no doubt', () => {
    const names = namesIn(talk('杜之衡', '若蘅', '可均').repeat(4) + '若是不來，之後再說。若是來了，可以走了。'.repeat(4))
    expect(names.sort()).toEqual(['杜之衡', '若蘅', '可均'].sort())
  })

  it('may be one that begins with a family name, and is known without it', () => {
    const names = namesIn(talk('若蘅', '秦浩', '老魯').repeat(6) + '陰若蘅、秦浩、老魯都在。陰若蘅沒有說話。那是陰若蘅，秦浩認得。')
    expect(names).toEqual(expect.arrayContaining(['若蘅', '陰若蘅']))
  })

  it('are not what people call each other, nor a title with the word before it', () => {
    const names = namesIn(talk('秦浩', '魯清', '蘇雪').repeat(3) + '原來小姐不在家。惟恐先生不信，魯清又說了一遍。原來小姐病了。惟恐先生生氣，秦浩沒有說。' + '老伯說道：「請坐。」小侄說：「不敢。」老伯笑道：「老哥從哪裏來？」老哥道：「小弟從城裏來。」家父說：「好。」'.repeat(3))
    expect(names.sort()).toEqual(['秦浩', '魯清', '蘇雪'].sort())
  })

  it('are not cut short, and no piece of another word', () => {
    const fair = '張二奎唱了一段。張二禿子說：「好。」張二奎點了點頭。張二禿子走了。大家說張二奎唱得好，張二禿子卻不服。'
    expect(namesIn(talk('秦浩', '魯清', '蘇雪').repeat(3) + fair.repeat(2))).not.toContain('張二')
    // what stands on a board, and where people sit
    const names = namesIn(talk('秦浩', '魯清', '蘇雪').repeat(3) + '上寫道：「小心。」上寫著：「止步。」牆上貼著一張紙，上寫：「出售。」'.repeat(3) + '分賓主坐下。分賓主坐定，說道：「請。」分賓主坐了。'.repeat(2))
    expect(names.sort()).toEqual(['秦浩', '魯清', '蘇雪'].sort())
    expect(namesIn(LONG + '牆上貼著一張紙，只見上寫道：「小心。」上寫道：「止步。」'.repeat(30))).not.toContain('上寫')
  })

  it('are none where only a part of somebody is meant', () => {
    const page = '席間有楊老爺、楊老六。來的是楊老頭子，楊老爺請他坐下。和楊老爺說話的是王老六。王老六道：「請。」王老六和楊老爺走了。'
    const names = namesIn(talk('秦浩', '魯清', '蘇雪').repeat(3) + page.repeat(2))
    expect(names).toEqual(expect.arrayContaining(['王老六', '秦浩', '魯清', '蘇雪']))
    expect(names).not.toContain('楊老')
    // what a well-known name is followed by, and an army
    const army = '魯清爭先，秦浩、魯清爭道而行。秦浩見魏兵勢大，不敢出。魏兵勢大，秦浩、魏兵勢不兩立。遂令秦浩與陳兵於山下。陳兵於野，魯清同陳兵於水邊。'
    expect(namesIn(LONG + army.repeat(2)).sort()).toEqual(['秦浩', '魯清'].sort())
    // somebody and his wife, and the neighbours
    const two = namesIn(talk('翠花', '翠環', '秦浩').repeat(3) + '店鄰說道：「請。」問了店鄰，店鄰笑道：「沒有。」' + '秦浩和娘子商議。娘子依了。秦浩和娘子走了。魯清和娘子說：「好。」'.repeat(3))
    expect(two.sort()).toEqual(['秦浩', '翠環', '翠花'].sort())
  })

  it('are not what somebody does, or where they are from, however often they speak', () => {
    const page = '守夜人走進來。守夜人笑道：「誰？」魯清對守夜人說：「是我。」守夜人點了點頭。'
    for (const word of ['守夜人', '革命者', '檢票員', '吉普賽人', '許多人', '預審法官', '老處女', '副官']) expect(namesIn(LONG + page.replaceAll('守夜人', word).repeat(20))).toEqual(['魯清', '秦浩'])
  })

  it('must be surer where a long book has them a few times only', () => {
    // (a word without a surname: a guess, unless they speak and others have to do with them)
    const seen = '綺蘅走來。綺蘅走進房裏。秦浩見綺蘅走了。綺蘅坐下。綺蘅站起來。'
    const met = '綺蘅笑道：「早。」秦浩對綺蘅說：「早。」綺蘅說道：「請坐。」秦浩、綺蘅都坐下。綺蘅走了。'
    expect(namesIn(LONG + seen)).not.toContain('綺蘅')
    expect(namesIn(LONG + met)).toContain('綺蘅')
    expect(namesIn(LONG.slice(0, 9000) + seen)).toContain('綺蘅')
    // (and with a surname that is little else, they need no more)
    expect(namesIn(LONG + seen.replaceAll('綺蘅', '陸綺蘅'))).toContain('陸綺蘅')
  })

  it('are somebody too where nobody is said to speak to them, in a book that does not tell it so', () => {
    const page = '曉蘭走進房裏。曉蘭的手很冷。曉蘭叫道：「誰？」魯清看了曉蘭一眼，沒有說話。曉蘭坐下。曉蘭是個護士。'
    expect(namesIn(LONG + page.repeat(6))).toContain('曉蘭')
    expect(namesIn(LONG + '曉蘭走進房裏。曉蘭叫道：「誰？」魯清給曉蘭倒了茶。曉蘭坐下。'.repeat(6))).toContain('曉蘭')
    // (忽然 does as much, but nothing is 忽然 or has it)
    expect(namesIn(LONG + '忽兒走進房裏。忽兒坐下。忽兒叫道：「誰？」忽兒笑了。'.repeat(9))).not.toContain('忽兒')
  })

  it('may be a place among brothers and sisters, which the story itself calls one of them by', () => {
    const page = '十三妹笑道：「好。」魯清對十三妹說：「走。」十三妹點了點頭。秦浩望著十三妹，沒有說話。'
    expect(namesIn(LONG + page.repeat(12))).toContain('十三妹')
    // (二爺 is the second son of any house, and each chapter's another)
    for (const word of ['二爺', '六老爺', '三公子', '九姑娘']) expect(namesIn(LONG + page.replaceAll('十三妹', word).repeat(12))).not.toContain(word)
    // (and needs no more than that)
    const seldom = '十三妹笑道：「好。」秦浩又說起十三妹，魯清不信十三妹會來。'.repeat(6) + '魯清不信十三妹會來。魯清叫十三妹快來。'
    expect(namesIn(LONG + seldom.repeat(2))).toContain('十三妹')
    expect(namesIn(LONG + '魯清笑道：「十三妹來了沒有？」秦浩說：「十三妹病了。」'.repeat(20))).not.toContain('十三妹')
  })

  it('are two people where two are named together', () => {
    const page = '黃、王二位笑道：「好。」秦浩對趙二位說：「請。」玉姊妹說道：「早。」秦浩見了玉姊妹。王二位坐下。趙二位笑道：「早。」'
    for (const name of namesIn(LONG + page.repeat(4))) expect(name).not.toMatch(/二位|姊妹/)
  })

  it('are what the book says itself that somebody is called', () => {
    const page = '秦浩，字伯淵，江東人也。魯清知伯淵之才，舉於郡。伯淵之書，今不傳。'
    expect(namesIn(talk('秦浩', '魯清', '蘇雪').repeat(3) + page)).toContain('伯淵')
    expect(namesIn(talk('秦浩', '魯清', '蘇雪').repeat(3) + page.replace('字伯淵，', ''))).not.toContain('伯淵')
  })

  it('do not take their family name from the one who tells the book', () => {
    const page = '余戲題其簽曰：「好。」余與素雲同飲。素雲笑曰：「善。」余亦笑。余嘗至其家。余戲曰：「何如？」素雲曰：「可。」余曰：「諾。」余見素雲來，余以酒與之。余不飲。余始知素雲善飲，余嘗問素雲。余戲之。余始悔，余顧素雲而笑。'
    expect(namesIn(page.repeat(2))).toEqual(['素雲'])
    // ...but somebody else tells of the 余 family
    const family = talk('余大先生', '余有達', '秦浩').repeat(4) + '余有達知道了。余有達問道：「誰？」'.repeat(3)
    expect(namesIn(family)).toEqual(expect.arrayContaining(['余大先生', '余有達']))
  })

  it('are found in the classics, and no others among those named most', async () => {
    const dream = [...findNames(hongloumeng().map(({ text }) => text)).keys()]
    expect(dream).toEqual(expect.arrayContaining(['寶玉', '黛玉', '襲人', '平儿', '劉姥姥', '鳳姐', '賈母', '史湘云', '賈蓉', '周瑞家的']))
    const west = [...findNames((await xiyouji()).map(({ text }) => text)).keys()]
    expect(west).toEqual(expect.arrayContaining(['行者', '八戒', '唐僧', '沙僧', '三藏', '玉帝']))
    // (things of its verses: 龍吟虎嘯，鶴舞猿啼)
    for (const word of ['龍吟', '白鹿', '伏虎', '孔雀屏']) expect(west).not.toContain(word)
    for (const names of [dream, west]) for (const word of [...NOBODY, '太太', '老爺', '和尚', '師父', '國王', '一面', '如今']) expect(names).not.toContain(word)
  })

  it('are not found where there are none', () => {
    for (const text of [ESSAY, POEM, RECIPE, HISTORY]) expect(namesIn(text).length).toBeLessThan(5)
    // (however long it is)
    expect(namesIn(HANDBOOK.repeat(6))).toEqual([])
    expect(namesIn('').length).toBe(0)
    expect(namesIn('It was a dark and stormy night. '.repeat(200)).length).toBe(0)
  })
})
