// The order people number things in: page 2 before page 10, and 第二頁 before 第十頁.

const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })

const DIGITS = new Map([...'〇零一二三四五六七八九'].map((c, i) => [c, Math.max(0, i - 1)]))
DIGITS.set('兩', 2)
DIGITS.set('两', 2)
const UNITS = new Map([
  ['十', 10],
  ['百', 100],
  ['千', 1000]
])

/** A number in Chinese numerals as digits: 二十三 as 23, 一百零五 as 105, 二〇二六 as 2026. */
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

const inDigits = (name: string): string => name.replace(/[〇零一二兩两三四五六七八九十百千]+/g, digits)

/** Compares two names as people number them; names that differ are never equal. */
export function naturalOrder(a: string, b: string): number {
  return collator.compare(inDigits(a), inDigits(b)) || (a < b ? -1 : a > b ? 1 : 0)
}
