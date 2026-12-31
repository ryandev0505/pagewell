import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { hasRegular, withRegular } from '../scripts/regular-faces.mjs'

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

describe('the regular weight of a variable font, as a font of its own', () => {
  it('has its own rule, and leaves the other weights to the variable font', () => {
    const rules = withRegular(RULE, 'noto-serif-tc-400/noto-serif-tc-60-400-normal.woff2')
    const of = (name: string): (string | undefined)[] => rules.map((rule) => new RegExp(`${name}: ([^;]+);`).exec(rule)?.[1])
    expect(of('font-weight')).toEqual(['200 399', '400', '401 900'])
    expect(of('src')).toEqual([
      "url(noto-serif-tc/noto-serif-tc-60-wght-normal.woff2) format('woff2-variations')",
      "url(noto-serif-tc-400/noto-serif-tc-60-400-normal.woff2) format('woff2')",
      "url(noto-serif-tc/noto-serif-tc-60-wght-normal.woff2) format('woff2-variations')"
    ])
    // for the same characters, in the same family
    expect(new Set(of('unicode-range'))).toEqual(new Set(['U+4E00,U+5B57']))
    expect(new Set(of('font-family'))).toEqual(new Set(["'Folio Noto Serif TC'"]))
    // (without a file the parts are the same, all from the variable font)
    const parted = withRegular(RULE, undefined)
    expect(parted.map((rule) => /font-weight: ([^;]+);/.exec(rule)?.[1])).toEqual(['200 399', '400', '401 900'])
    expect(parted.every((rule) => rule.includes('noto-serif-tc-60-wght-normal.woff2'))).toBe(true)
    expect(() => withRegular(RULE.replace('200 900', '700'), 'a.woff2')).toThrow('no weight 400')
    expect(() => withRegular(RULE.replace('-variations', ''), 'a.woff2')).toThrow('no variable font')
  })

  it('is there for every slice of Chinese characters, of the version of the package that is installed', () => {
    const regular = json('build', 'fonts', 'regular.json')
    for (const dir of ['noto-serif-tc', 'noto-serif-sc']) {
      const pkg = ['node_modules', '@fontsource-variable', dir]
      const { version } = json(...pkg, 'metadata.json')
      expect(hasRegular(regular, dir, version)).toBe(true)
      expect(() => hasRegular(regular, dir, 'v0')).toThrow('run scripts/make-regular-serif.py')
      const slices = readdirSync(join(ROOT, ...pkg, 'files')).filter((file) => /-\d+-wght-normal\.woff2$/.test(file))
      expect(readdirSync(join(ROOT, 'build', 'fonts', `${dir}-400`)).sort()).toEqual(slices.map((file) => file.replace('-wght-', '-400-')).sort())
      expect(slices.length).toBeGreaterThan(90)
    }
    expect(hasRegular(regular, 'noto-sans-tc', 'v1')).toBe(false)
  })
})
