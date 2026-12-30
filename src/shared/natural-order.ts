// The order people number things in: page 2 before page 10, 第二頁 before 第十頁, and 中冊
// before 下冊.

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

const DIGITS = new Map([...'〇零一二三四五六七八九'].map((c, i) => [c, Math.max(0, i - 1)]))
DIGITS.set('兩', 2)
DIGITS.set('两', 2)
const UNITS = new Map([
  ['十', 10],
  ['廿', 20],
  ['卅', 30],
  ['百', 100],
  ['千', 1000]
])

/** A number in Chinese numerals as digits: 二十三 and 廿三 as 23, 一百零五 as 105, 二〇二六 as 2026. */
function digits(numerals: string): string {
  const characters = [...numerals]
  if (!characters.some((c) => UNITS.has(c))) return characters.map((c) => DIGITS.get(c)).join('')
  let sum = 0
  let digit: number | undefined
  for (const c of characters) {
    const unit = UNITS.get(c)
    if (unit === undefined) digit = DIGITS.get(c)
    else {
      sum += (digit ?? 1) * unit
      digit = undefined
    }
  }
  return String(sum + (digit ?? 0))
}

const NUMERALS = /[〇零一二兩两三四五六七八九十廿卅百千]+/g

// The parts of a thing in two or three: 上中下, 前中後. Only where the character stands for a
// part (上, 卷上, 上冊, 中編, 下期, 上・下, 下 (中文版), a comic's page 上01), not in any word (上海,
// 前言, 後記), nor before kana or a letter (中の人, 上を向いて歩こう).
const PARTS = /[上前中下後后](?=[冊册卷巻集部編编篇回話话期]|[\s\p{P}\p{Nd}]|$)/gu
const PART_NUMBERS: Record<string, string> = { 上: '1', 前: '1', 中: '2', 下: '3', 後: '3', 后: '3' }

/** Writes digits for what `pattern` finds, kept apart from digits beside it: 卷一10 is not 卷110. */
const numbered = (name: string, pattern: RegExp, number: (found: string) => string): string =>
  name.replace(pattern, (found: string, at: number) => {
    const apart = (beside: string | undefined): string => (beside && /\p{Nd}/u.test(beside) ? ' ' : '')
    return apart(name[at - 1]) + number(found) + apart(name[at + found.length])
  })

/** A name with its parts in two or three as digits: 西遊記（上） as 西遊記（1）, 卷下 as 卷3. */
export const partsInDigits = (name: string): string => numbered(name, PARTS, (part) => PART_NUMBERS[part])

const inDigits = (name: string): string => partsInDigits(numbered(name, NUMERALS, digits))

/** A name as it is compared. Made once for each of many: it takes far longer than comparing two. */
export interface NumberedName {
  name: string
  digits: string
}
export const numberedName = (name: string): NumberedName => ({ name, digits: inDigits(name) })

/** Compares two names as people number them; names that differ are never equal. */
export function compareNumbered(a: NumberedName, b: NumberedName): number {
  return collator.compare(a.digits, b.digits) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
}
export const naturalOrder = (a: string, b: string): number => compareNumbered(numberedName(a), numberedName(b))
