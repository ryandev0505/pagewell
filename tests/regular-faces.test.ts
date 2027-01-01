import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { brotliDecompressSync } from 'zlib'
import { describe, expect, it } from 'vitest'
import { blankFace, partedAt, regularFaces, regularOf } from '../scripts/regular-faces.mjs'

const ROOT = join(__dirname, '..')
const json = (...path: string[]): any => JSON.parse(readFileSync(join(ROOT, ...path), 'utf8')) // eslint-disable-line @typescript-eslint/no-explicit-any
const RULE = `@font-face {
  font-family: 'Folio Noto Serif TC';
  font-style: normal;
  font-display: swap;
  font-weight: 200 900;
  src: url(noto-serif-tc/noto-serif-tc-60-wght-normal.woff2) format('woff2-variations');
  unicode-range: U+4E00,U+5B57;
}`
const of = (rules: string[], name: string): (string | undefined)[] => rules.map((rule) => new RegExp(`${name}: ([^;]+);`).exec(rule)?.[1])

/** The code points of a unicode-range. */
function codes(range: string): number[] {
  return range.split(',').flatMap((part) => {
    const [from, to = from] = part.trim().slice(2).split('-').map((code) => parseInt(code, 16))
    return Array.from({ length: to - from + 1 }, (_, i) => from + i)
  })
}

describe('the regular weight of a variable font, as fonts of its own', () => {
  it('leaves the other weights to the variable font, all parted at the same ones', () => {
    const rules = partedAt(RULE, true)
    expect(of(rules, 'font-weight')).toEqual(['200 399', '401 900'])
    expect(new Set(of(rules, 'src'))).toEqual(new Set(["url(noto-serif-tc/noto-serif-tc-60-wght-normal.woff2) format('woff2-variations')"]))
    expect(new Set(of(rules, 'unicode-range'))).toEqual(new Set(['U+4E00,U+5B57']))
    // (where no other font has the regular weight, it is the variable font's too)
    expect(of(partedAt(RULE, false), 'font-weight')).toEqual(['200 399', '400', '401 900'])
    expect(() => partedAt(RULE.replace('200 900', '700'), true)).toThrow('no weight 400')
  })

  it('has a rule for each font, and one for the blanks that stand in for its characters', () => {
    const made = { blank: 'x-blank.woff2', faces: [{ file: 'x-han-400.ttf', unicodeRange: 'U+4E00-4E0A, U+5B57' }, { file: 'x-90-400-normal.woff2', unicodeRange: 'U+3002' }] }
    const rules = regularFaces('Folio X', 'x-400', made)
    expect(of(rules, 'src')).toEqual(["url(x-400/x-han-400.ttf) format('truetype')", "url(x-400/x-90-400-normal.woff2) format('woff2')"])
    expect(of(rules, 'font-weight')).toEqual(['400', '400'])
    expect(of(rules, 'unicode-range')).toEqual(['U+4E00-4E0A, U+5B57', 'U+3002'])
    // the blanks are for the characters alone, at every weight
    const blank = [blankFace('Folio X', 'x-400', made)]
    expect([of(blank, 'font-family'), of(blank, 'font-weight'), of(blank, 'unicode-range')]).toEqual([["'Folio X Blank'"], ['200 900'], ['U+4E00-4E0A, U+5B57']])
    expect(() => regularFaces('Folio X', 'x-400', { faces: [{ file: '../x.ttf', unicodeRange: 'U+3002' }] })).toThrow('unexpected entry')
    expect(() => regularFaces('Folio X', 'x-400', { faces: [{ file: 'x.ttf', unicodeRange: 'U+3002; }' }] })).toThrow('unexpected entry')
  })

  it('is there for every slice of Chinese characters, of the version of the package that is installed', () => {
    const manifest = json('build', 'fonts', 'regular.json')
    for (const dir of ['noto-serif-tc', 'noto-serif-sc']) {
      const pkg = ['node_modules', '@fontsource-variable', dir]
      const { version } = json(...pkg, 'metadata.json')
      const made = regularOf(manifest, dir, version)
      expect(() => regularOf(manifest, dir, 'v0')).toThrow('run scripts/make-regular-serif.py')
      const [han, ...others] = made.faces as { file: string; unicodeRange: string }[]
      expect(readdirSync(join(ROOT, 'build', 'fonts', `${dir}-400`)).sort()).toEqual([made.blank, `${han.file}.br`, ...others.map((face) => face.file)].sort())
      // a font that is read as it is
      expect(brotliDecompressSync(readFileSync(join(ROOT, 'build', 'fonts', `${dir}-400`, `${han.file}.br`))).readUInt32BE(0)).toBe(0x00010000)
      // no character is in two of them, and each is one of the package's
      const all = (made.faces as { unicodeRange: string }[]).flatMap((face) => codes(face.unicodeRange))
      const own = new Set(all)
      expect(own.size).toBe(all.length)
      const css = readFileSync(join(ROOT, ...pkg, 'wght.css'), 'utf8')
      const numbered = (css.match(/@font-face\s*\{[^}]*\}/g) ?? []).filter((rule) => /-\d+-wght-normal\.woff2/.test(rule))
      expect(numbered.length).toBeGreaterThan(90)
      const packaged = new Set(of(numbered, 'unicode-range').flatMap((range) => codes(range!)))
      expect(all.filter((code) => !packaged.has(code))).toEqual([])
      // the characters are in the one font, and the marks, whose pairs close up, where they were
      const characters = new Set(codes(han.unicodeRange))
      expect(characters.size).toBeGreaterThan(10_000)
      for (const char of '一的鬱龍凌') expect(characters.has(char.codePointAt(0)!), char).toBe(dir === 'noto-serif-tc' || packaged.has(char.codePointAt(0)!))
      for (const mark of '，。「」！々') {
        expect(characters.has(mark.codePointAt(0)!), mark).toBe(false)
        expect(own.has(mark.codePointAt(0)!), mark).toBe(packaged.has(mark.codePointAt(0)!))
      }
    }
    expect(regularOf(manifest, 'noto-sans-tc', 'v1')).toBeUndefined()
  })
})
