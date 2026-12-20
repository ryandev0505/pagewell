/**
 * Chinese classics on Project Gutenberg, with their titles and authors in Traditional and
 * Simplified characters: the Free books shelf of Chinese classics, and the Chinese names
 * of authors that Gutenberg's catalogue gives in pinyin ("Wu, Cheng'en" for 吳承恩).
 * Ids and catalogue names checked against gutendex.com on 2026-12-02, and Project Gutenberg's
 * catalogue (pg_catalog.csv) on 2026-12-20.
 */

import type { ChineseScript } from '@shared/language'
import type { Language } from '@shared/types'
import type { StoreItem } from './catalog'

export interface Classic {
  /** Project Gutenberg ebook number */
  gutenberg: number
  title: Record<ChineseScript, string>
  author: Record<ChineseScript, string>
  /** the author as Gutenberg's catalogue names them ('Last, First') */
  catalogueAuthor: string
  /** one line on what the book is */
  about: Record<ChineseScript, string>
}

const ABOUT: Record<number, [string, string]> = {
  7337: [
    "老子五千言，道家思想的源頭。",
    "老子五千言，道家思想的源头。"
  ],
  23839: [
    "孔子與弟子的言行錄，儒家最重要的經典。",
    "孔子与弟子的言行录，儒家最重要的经典。"
  ],
  23863: [
    "一百零八條好漢聚義梁山泊的英雄傳奇。",
    "一百零八条好汉聚义梁山泊的英雄传奇。"
  ],
  23864: [
    "春秋時孫武所著的兵書，兵家經典。",
    "春秋时孙武所著的兵书，兵家经典。"
  ],
  23873: [
    "中國最早的詩歌總集，收西周至春秋三百零五篇。",
    "中国最早的诗歌总集，收西周至春秋三百零五篇。"
  ],
  23910: [
    "武王伐紂，眾神各歸其位的神魔小說。",
    "武王伐纣，众神各归其位的神魔小说。"
  ],
  23950: [
    "從桃園結義到三分歸晉，東漢末年的群雄爭戰。",
    "从桃园结义到三分归晋，东汉末年的群雄争战。"
  ],
  23962: [
    "唐僧師徒四人西天取經，一路降妖伏魔。",
    "唐僧师徒四人西天取经，一路降妖伏魔。"
  ],
  24047: [
    "記漢末至東晉名士言行的軼事小品。",
    "记汉末至东晋名士言行的轶事小品。"
  ],
  24178: [
    "孟子遊說諸侯、論辯仁政與性善的言行錄。",
    "孟子游说诸侯、论辩仁政与性善的言行录。"
  ],
  24032: [
    "寫科舉制度下讀書人百態的諷刺小說。",
    "写科举制度下读书人百态的讽刺小说。"
  ],
  24226: [
    "記黃帝至漢武帝三千年的紀傳體通史。",
    "记黄帝至汉武帝三千年的纪传体通史。"
  ],
  24264: [
    "以賈府興衰為背景，寫寶玉、黛玉、寶釵的情緣與人生。",
    "以贾府兴衰为背景，写宝玉、黛玉、宝钗的情缘与人生。"
  ],
  25124: [
    "晚清遊醫老殘一路行醫的見聞，寫盡官場積弊。",
    "晚清游医老残一路行医的见闻，写尽官场积弊。"
  ],
  25192: [
    "沈復回憶與妻子芸娘平凡日子的自傳散文。",
    "沈复回忆与妻子芸娘平凡日子的自传散文。"
  ],
  25225: [
    "清初選編的古文讀本，收先秦至明代散文二百二十二篇。",
    "清初选编的古文读本，收先秦至明代散文二百二十二篇。"
  ],
  25271: [
    "魯迅回憶童年與青年時代的散文集。",
    "鲁迅回忆童年与青年时代的散文集。"
  ],
  25288: [
    "記山川地理與神話異獸的先秦古籍。",
    "记山川地理与神话异兽的先秦古籍。"
  ],
  25349: [
    "從周宣王到秦統一天下，春秋戰國群雄爭霸的歷史演義。",
    "从周宣王到秦统一天下，春秋战国群雄争霸的历史演义。"
  ],
  25376: [
    "包公斷案，展昭與五鼠等俠客行俠仗義的公案小說。",
    "包公断案，展昭与五鼠等侠客行侠仗义的公案小说。"
  ],
  25377: [
    "唐敖等人海外遊歷奇國異俗，後半寫百位才女。",
    "唐敖等人海外游历奇国异俗，后半写百位才女。"
  ],
  51828: [
    "近五百篇談狐說鬼的文言短篇小說。",
    "近五百篇谈狐说鬼的文言短篇小说。"
  ]
}

const c = (gutenberg: number, hant: string, hans: string, authorHant: string, authorHans: string, catalogueAuthor: string): Classic => ({
  gutenberg,
  title: { hant, hans },
  author: { hant: authorHant, hans: authorHans },
  catalogueAuthor,
  about: { hant: ABOUT[gutenberg]?.[0] ?? '', hans: ABOUT[gutenberg]?.[1] ?? '' }
})

/**
 * In the order of the shelf: the four great novels first, then the books a reader's first
 * minute and a student's year go to (the first six are the empty library's), then the rest.
 * 吶喊 (27166) is not on it: Project Gutenberg's edition makes every line of the printed page
 * a paragraph of its own and lists no stories in its contents, and the reader can't join its
 * lines again without changing the book's markup. Nor are 唐詩三百首 (52323), whose poems run
 * together in long paragraphs, and 阿Ｑ正傳 (25332) and 徬徨 (24042), with characters missing.
 * 鏡花緣 is the edition without missing characters (25377, not 23818).
 */
export const CHINESE_CLASSICS: Classic[] = [
  c(23962, '西遊記', '西游记', '吳承恩', '吴承恩', "Wu, Cheng'en"),
  c(24264, '紅樓夢', '红楼梦', '曹雪芹', '曹雪芹', 'Cao, Xueqin'),
  c(23950, '三國志演義', '三国志演义', '羅貫中', '罗贯中', 'Luo, Guanzhong'),
  c(23863, '水滸傳', '水浒传', '施耐庵', '施耐庵', "Shi, Nai'an"),
  c(23839, '論語', '论语', '孔子', '孔子', 'Confucius'),
  c(51828, '聊齋志異', '聊斋志异', '蒲松齡', '蒲松龄', 'Pu, Songling'),
  c(24178, '孟子', '孟子', '孟子', '孟子', 'Mencius'),
  c(25225, '古文觀止', '古文观止', '吳楚材', '吴楚材', 'Wu, Chengquan'),
  c(24047, '世說新語', '世说新语', '劉義慶', '刘义庆', 'Liu, Yiqing'),
  c(25192, '浮生六記', '浮生六记', '沈復', '沈复', 'Shen, Fu'),
  c(24032, '儒林外史', '儒林外史', '吳敬梓', '吴敬梓', 'Wu, Jingzi'),
  c(25124, '老殘遊記', '老残游记', '劉鶚', '刘鹗', 'Liu, E'),
  c(25271, '朝花夕拾', '朝花夕拾', '魯迅', '鲁迅', 'Lu, Xun'),
  c(25376, '三俠五義', '三侠五义', '石玉崑', '石玉昆', 'Shi, Yukun'),
  c(25349, '東周列國志', '东周列国志', '馮夢龍', '冯梦龙', 'Feng, Menglong'),
  c(23910, '封神演義', '封神演义', '陸西星', '陆西星', 'Lu, Xixing'),
  c(7337, '道德經', '道德经', '老子', '老子', 'Laozi'),
  c(23864, '孫子兵法', '孙子兵法', '孫武', '孙武', 'Sunzi'),
  c(25377, '鏡花緣', '镜花缘', '李汝珍', '李汝珍', 'Li, Ruzhen'),
  c(24226, '史記', '史记', '司馬遷', '司马迁', 'Sima, Qian'),
  c(23873, '詩經', '诗经', '佚名', '佚名', 'Anonymous'),
  c(25288, '山海經', '山海经', '佚名', '佚名', 'Anonymous')
]

/**
 * English classics on Project Gutenberg for a reader's first book: the ebook number, the
 * title, the author, and a line on what the book is. Numbers checked against gutenberg.org
 * on 2026-12-06.
 */
const ENGLISH_STARTERS: [number, string, string, string][] = [
  [1342, 'Pride and Prejudice', 'Jane Austen', 'Elizabeth Bennet and Mr. Darcy, each sure of being right about the other.'],
  [11, 'Alice\u2019s Adventures in Wonderland', 'Lewis Carroll', 'Alice follows a white rabbit down a hole, and nothing after that makes sense.'],
  [1661, 'The Adventures of Sherlock Holmes', 'Arthur Conan Doyle', 'Twelve cases from Baker Street, as Dr. Watson tells them.'],
  [84, 'Frankenstein', 'Mary Shelley', 'A student of science makes a living creature, and abandons it.'],
  [2701, 'Moby Dick', 'Herman Melville', 'Captain Ahab hunts the white whale that took his leg.'],
  [64317, 'The Great Gatsby', 'F. Scott Fitzgerald', 'Long Island in the summer of 1922, and the man who gives the parties.']
]

/** How many books the empty library offers. */
const STARTER_COUNT = 6

/**
 * Books to start with, for a library that has none: the Chinese classics that head the
 * Free books shelf under a Chinese interface, English ones under the English one. Listed
 * here, so they show at once and without the network; getting one needs it.
 */
export function starterBooks(language: Language): StoreItem[] {
  if (language !== 'en') return classicStoreItems(language === 'zh-CN' ? 'hans' : 'hant').slice(0, STARTER_COUNT)
  return ENGLISH_STARTERS.map(([id, title, author, about]) => ({
    kind: 'ebook',
    source: `gutenberg:${id}`,
    title,
    author,
    coverUrl: `https://www.gutenberg.org/cache/epub/${id}/pg${id}.cover.medium.jpg`,
    description: about,
    subjects: [],
    language: 'en',
    epubUrl: `https://www.gutenberg.org/ebooks/${id}.epub3.images`
  }))
}

/** The ebook number in a Project Gutenberg identifier (http://www.gutenberg.org/23962). */
export function gutenbergNumber(identifier: string | undefined): number | undefined {
  const m = /gutenberg\.org\/(?:ebooks\/)?(\d+)/i.exec(identifier ?? '')
  return m ? Number(m[1]) : undefined
}

export function classicByGutenberg(id: number | undefined): Classic | undefined {
  const now = id === undefined ? undefined : (FORMER[id] ?? id)
  return now === undefined ? undefined : CHINESE_CLASSICS.find((book) => book.gutenberg === now)
}

/**
 * Ebook numbers a classic was on the shelf under before, and the one it is now: a copy taken
 * then (鏡花緣 as 23818, until 1.11) is still that classic, and the shelf opens it.
 */
const FORMER: Record<number, number> = { 23818: 25377 }

/** A name with its parts in a fixed order and no punctuation: 'Wu, Cheng'en' and 'Cheng'en Wu' match. */
function nameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z\s,]/g, '')
    .split(/[\s,]+/)
    .filter(Boolean)
    .sort()
    .join(' ')
}

/**
 * The Chinese name of a classic author Gutenberg gives in pinyin ('Cheng'en Wu', 'Wu,
 * Cheng'en' or 'Xueqin Cao'), in the given characters; undefined for anyone else.
 */
export function chineseAuthorName(name: string | undefined, script: ChineseScript): string | undefined {
  if (!name) return undefined
  const key = nameKey(name)
  if (!key || key === 'anonymous') return undefined
  return CHINESE_CLASSICS.find((book) => nameKey(book.catalogueAuthor) === key)?.author[script]
}

/**
 * The shelf of Chinese classics in Free books, in the characters of the interface. It is
 * listed here rather than asked of the catalogue, so it shows at once, and without covers,
 * so each gets the thread-bound one Pagewell draws.
 */
export function classicStoreItems(script: ChineseScript): StoreItem[] {
  return CHINESE_CLASSICS.map((book) => ({
    kind: 'ebook',
    source: `gutenberg:${book.gutenberg}`,
    title: book.title[script],
    author: book.author[script],
    description: book.about[script],
    subjects: [],
    language: 'zh',
    epubUrl: `https://www.gutenberg.org/ebooks/${book.gutenberg}.epub3.images`,
    formerSources: Object.keys(FORMER)
      .filter((id) => FORMER[Number(id)] === book.gutenberg)
      .map((id) => `gutenberg:${id}`)
  }))
}
