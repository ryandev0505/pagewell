import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { runInNewContext } from 'vm'
import { describe, expect, it } from 'vitest'

// The patterns of people/, and those that tell the story from what stands round it, read books of
// any length and any kind, so none of them may take longer and longer to find out that a text
// doesn't fit. One does when a repeat can read the same letters
// in two ways (急忙, where 急 and 忙 are in it as well): each more of them doubles the work. So each
// pattern is given texts of its own alternatives, over and over, that end with what fits nothing.

const READER = join(__dirname, '..', 'src/renderer/src/reader')
const FILES = [...readdirSync(join(READER, 'people')).map((name) => join('people', name)), join('engine', 'story.ts'), join('engine', 'story-parts.ts')].filter((name) => name.endsWith('.ts'))

/** The patterns written in a file: a / where a value can stand, to the / that ends it. */
function patternsIn(source: string): RegExp[] {
  const found: RegExp[] = []
  for (let i = 0; i < source.length; i++) {
    const c = source[i]
    if (source.startsWith('//', i)) i = (source.indexOf('\n', i) + 1 || source.length) - 1
    else if (source.startsWith('/*', i)) i = source.indexOf('*/', i) + 1
    else if (c === "'" || c === '"') {
      for (i++; source[i] !== c; i++) if (source[i] === '\\') i++
    } else if (c === '/' && /(?:[=(,:?!&|[{;>]|return)\s*$/.test(source.slice(Math.max(0, i - 12), i))) {
      let end = i + 1
      for (let set = false; set || source[end] !== '/'; end++) {
        if (source[end] === '\\') end++
        else if (source[end] === '[') set = true
        else if (source[end] === ']') set = false
      }
      const flags = /^[a-z]*/.exec(source.slice(end + 1))![0]
      found.push(new RegExp(source.slice(i + 1, end), flags.replace(/[gy]/g, '')))
      i = end + flags.length
    }
  }
  return found
}

/** What a part of a pattern can read, a few words for each; and what stands before it. */
type Words = string[]
const SOME = 12

/** The alternatives of each group of a pattern, in words, each group with what the pattern reads before it. */
function alternativesOf({ source }: RegExp): { before: string; words: Words }[] {
  const groups: { before: string; words: Words }[] = []
  let i = 0
  const letter = (): string => {
    if (source[i] !== '\\') return source[i++]
    const c = source[i + 1]
    i += c === 'u' ? 6 : 2
    return c === 'u' ? String.fromCharCode(parseInt(source.slice(i - 4, i), 16)) : c === 'n' ? '\n' : c === 's' ? ' ' : c === 'd' ? '1' : c === 'b' ? '' : c
  }
  const set = (): Words => {
    const not = source[++i] === '^'
    if (not) i++
    const letters: string[] = []
    while (source[i] !== ']') {
      const from = letter()
      if (source[i] === '-' && source[i + 1] !== ']') i++, letters.push(from, letter())
      else letters.push(from)
    }
    i++
    return not ? [...'甲人'].filter((c) => !letters.includes(c)) : letters
  }
  // one after another: each part in all its words, with the first of the others
  const sequence = (before: string): Words => {
    const parts: Words[] = []
    const first = (): string => before + parts.map(([word]) => word ?? '').join('')
    while (i < source.length && source[i] !== '|' && source[i] !== ')') {
      let words: Words
      if (source[i] === '(') {
        const look = /^\((?:\?(?:[:=!]|<[=!]|<\w+>))?/.exec(source.slice(i))![0]
        i += look.length
        words = group(first())
        i++
        if (/[=!]$/.test(look)) words = ['']
      } else if (source[i] === '[') words = set()
      else if (source[i] === '^' || source[i] === '$') i++, (words = [''])
      else if (source[i] === '.') i++, (words = ['甲'])
      else words = [letter()]
      const times = /^(?:[*+?]|\{\d+(?:,\d*)?\})\??/.exec(source.slice(i))?.[0]
      if (times) {
        i += times.length
        if (/^(?:[*?]|\{0)/.test(times)) words = [...words, '']
      }
      parts.push(words)
    }
    const all = new Set<string>([parts.map(([word]) => word ?? '').join('')])
    parts.forEach((words, k) => words.forEach((word) => all.add(parts.map(([other], j) => (j === k ? word : (other ?? ''))).join(''))))
    return [...all].filter(Boolean)
  }
  const group = (before: string): Words => {
    const words: Words = [...sequence(before)]
    while (source[i] === '|') i++, words.push(...sequence(before))
    groups.push({ before, words: [...new Set(words)] })
    return words
  }
  group('')
  return groups
}

/** Whether a pattern reads all its texts in time; if it doesn't, the one it is still at. */
function stillAt(pattern: RegExp, milliseconds: number): string | undefined {
  const texts: string[] = []
  const TIMES = 60
  for (const { before, words } of alternativesOf(pattern)) {
    const some = words.length > SOME * SOME ? words.filter((_, k) => k % Math.ceil(words.length / SOME / SOME) === 0) : words
    for (const one of some) for (const other of some) texts.push(before + (one === other ? one : one + other).repeat(TIMES) + '☃')
  }
  const at = { n: 0 }
  try {
    runInNewContext('for (; at.n < texts.length; at.n++) pattern.exec(texts[at.n])', { pattern, texts, at }, { timeout: milliseconds })
  } catch {
    return texts[at.n].slice(0, 20) + '…'
  }
  return undefined
}

describe('the patterns that read a book', () => {
  it('are found in the source, and so are the words they are made of', () => {
    expect(patternsIn("const a = /[/]x\\/(?:b|c)*/g // 'no\nconst b = 'it\\'s /no/', c = x.test(/d/)").map(String)).toEqual(['/[/]x\\/(?:b|c)*/', '/d/'])
    const [all] = alternativesOf(/^一(?:[大小]?[哥兄]|老爺)*$/)
    expect(all.before).toBe('一')
    expect(all.words).toEqual(expect.arrayContaining(['大哥', '小哥', '大兄', '哥', '老爺']))
  })

  it('a slow one is noticed', () => {
    expect(stillAt(/^(?:[急忙]|急忙)*$/, 300)).toContain('急忙')
    expect(stillAt(/^(?:[急忙]|連忙)*$/, 2000)).toBeUndefined()
  })

  for (const file of FILES) {
    const patterns = patternsIn(readFileSync(join(READER, file), 'utf8'))
    if (patterns.length) {
      it(`none of ${file} takes longer and longer`, () => {
        for (const pattern of patterns) expect(stillAt(pattern, 2000), String(pattern).slice(0, 80)).toBeUndefined()
      }, 60_000)
    }
  }
})
