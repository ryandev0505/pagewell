/**
 * Chinese classics on Project Gutenberg, with their titles and authors in Traditional and
 * Simplified characters: the Free books shelf of Chinese classics, and the Chinese names
 * of authors that Gutenberg's catalogue gives in pinyin ("Wu, Cheng'en" for 吳承恩).
 * Ids and catalogue names checked against gutendex.com on 2026-12-02.
 */

import type { ChineseScript } from '@shared/language'

export interface Classic {
  /** Project Gutenberg ebook number */
  gutenberg: number
  title: Record<ChineseScript, string>
  author: Record<ChineseScript, string>
  /** the author as Gutenberg's catalogue names them ('Last, First') */
  catalogueAuthor: string
}

const c = (gutenberg: number, hant: string, hans: string, authorHant: string, authorHans: string, catalogueAuthor: string): Classic => ({
  gutenberg,
  title: { hant, hans },
  author: { hant: authorHant, hans: authorHans },
  catalogueAuthor
})

/** In the order of the shelf: the four great novels first, then the rest by how widely they're read. */
export const CHINESE_CLASSICS: Classic[] = [
  c(23962, '西遊記', '西游记', '吳承恩', '吴承恩', "Wu, Cheng'en"),
  c(24264, '紅樓夢', '红楼梦', '曹雪芹', '曹雪芹', 'Cao, Xueqin'),
  c(23950, '三國志演義', '三国志演义', '羅貫中', '罗贯中', 'Luo, Guanzhong'),
  c(23863, '水滸傳', '水浒传', '施耐庵', '施耐庵', "Shi, Nai'an"),
  c(23839, '論語', '论语', '孔子', '孔子', 'Confucius'),
  c(7337, '道德經', '道德经', '老子', '老子', 'Laozi'),
  c(51828, '聊齋志異', '聊斋志异', '蒲松齡', '蒲松龄', 'Pu, Songling'),
  c(24032, '儒林外史', '儒林外史', '吳敬梓', '吴敬梓', 'Wu, Jingzi'),
  c(27166, '吶喊', '呐喊', '魯迅', '鲁迅', 'Lu, Xun'),
  c(25271, '朝花夕拾', '朝花夕拾', '魯迅', '鲁迅', 'Lu, Xun'),
  c(25192, '浮生六記', '浮生六记', '沈復', '沈复', 'Shen, Fu'),
  c(25124, '老殘遊記', '老残游记', '劉鶚', '刘鹗', 'Liu, E'),
  c(23910, '封神演義', '封神演义', '陸西星', '陆西星', 'Lu, Xixing'),
  c(23818, '鏡花緣', '镜花缘', '李汝珍', '李汝珍', 'Li, Ruzhen'),
  c(23864, '孫子兵法', '孙子兵法', '孫武', '孙武', 'Sunzi'),
  c(24226, '史記', '史记', '司馬遷', '司马迁', 'Sima, Qian'),
  c(23873, '詩經', '诗经', '佚名', '佚名', 'Anonymous'),
  c(25288, '山海經', '山海经', '佚名', '佚名', 'Anonymous')
]

/** The ebook number in a Project Gutenberg identifier (http://www.gutenberg.org/23962). */
export function gutenbergNumber(identifier: string | undefined): number | undefined {
  const m = /gutenberg\.org\/(?:ebooks\/)?(\d+)/i.exec(identifier ?? '')
  return m ? Number(m[1]) : undefined
}

export function classicByGutenberg(id: number | undefined): Classic | undefined {
  return id === undefined ? undefined : CHINESE_CLASSICS.find((book) => book.gutenberg === id)
}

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
