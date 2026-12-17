import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { brotliDecompressSync } from 'zlib'
import { describe, expect, it } from 'vitest'
import { LATIN, latinFaces, subsetRange } from '../scripts/latin-faces.mjs'
import { buildEpubCss, engineSettings, MORE_LETTERS_FAMILIES, paperColors, withMoreLetters } from '../src/renderer/src/reader/themes'
import { DEFAULT_READER_SETTINGS } from '../src/shared/types'

const pkgDir = (pkg: string): string => join(__dirname, '..', 'node_modules', '@fontsource', pkg)
const rangesOf = (pkg: string): Record<string, string> => JSON.parse(readFileSync(join(pkgDir(pkg), 'unicode.json'), 'utf8'))
const faces = (pkg: string): ReturnType<typeof latinFaces> => latinFaces(pkg, rangesOf(pkg), rangesOf)

/** The code points of the unicode-ranges of these rules. */
function codePoints(rules: string[]): Set<number> {
  const codes = new Set<number>()
  for (const rule of rules) {
    for (const part of /unicode-range: ([^;]+);/.exec(rule)![1].split(', ')) {
      const [lo, hi = lo] = part.slice(2).split('-').map((hex) => parseInt(hex, 16))
      for (let code = lo; code <= hi; code++) codes.add(code)
    }
  }
  return codes
}

/** What a font file (WOFF2) draws, and the scripts whose combining marks it sets on their letters. */
function fontFile(path: string): { has: (code: number) => boolean; placesMarks: (script: string) => boolean } {
  const file = readFileSync(path)
  let at = 48
  const number = (): number => {
    let n = 0
    for (;;) {
      const byte = file[at++]
      n = n * 128 + (byte & 127)
      if (byte < 128) return n
    }
  }
  // the table directory: a table's number (63: its name follows), and its length as it is stored
  const places = new Map<number, [number, number]>()
  let end = 0
  for (let n = file.readUInt16BE(12); n > 0; n--) {
    const flags = file[at++]
    const table = flags & 63
    if (table === 63) at += 4
    let length = number()
    const glyphs = table === 10 || table === 11
    if (glyphs ? flags >> 6 !== 3 : flags >> 6 !== 0) length = number()
    places.set(table, [end, (end += length)])
  }
  const data = brotliDecompressSync(file.subarray(at, at + file.readUInt32BE(20)))
  const [cmap, gpos] = [0, 27].map((table) => data.subarray(...places.get(table)!))
  const u16 = (table: Buffer, offset: number): number => table.readUInt16BE(offset)

  const subtables = Array.from({ length: u16(cmap, 2) }, (_, i) => cmap.subarray(cmap.readUInt32BE(8 + 8 * i)))
  const runs = subtables.find((table) => u16(table, 0) === 4)!
  const size = u16(runs, 6)
  const has = (code: number): boolean => {
    for (let i = 0; i < size; i += 2) {
      if (code > u16(runs, 14 + i)) continue
      const start = u16(runs, 16 + size + i)
      if (code < start) return false
      const range = 16 + 3 * size + i
      const offset = u16(runs, range)
      return offset ? u16(runs, range + offset + 2 * (code - start)) !== 0 : ((code + u16(runs, 16 + 2 * size + i)) & 0xffff) !== 0
    }
    return false
  }

  const list = (offset: number): [string, number][] =>
    Array.from({ length: u16(gpos, offset) }, (_, i) => [gpos.toString('latin1', offset + 2 + 6 * i, offset + 6 + 6 * i), offset + u16(gpos, offset + 6 + 6 * i)])
  const scripts = new Map(list(u16(gpos, 4)))
  const features = list(u16(gpos, 6)).map(([tag]) => tag)
  const placesMarks = (script: string): boolean => {
    const own = (scripts.get(script) ?? scripts.get('DFLT') ?? scripts.get('latn'))!
    const language = own + u16(gpos, own)
    return Array.from({ length: u16(gpos, language + 4) }, (_, i) => features[u16(gpos, language + 6 + 2 * i)]).includes('mark')
  }
  return { has, placesMarks }
}

/** The letters of each script (not the few Greek ones among the phonetic letters: ᶿ). */
const SCRIPTS = { latn: /\p{Script=Latin}/u, cyrl: /[\u0400-\u052f]/, grek: /[\u0370-\u03ff\u1f00-\u1fff]/ }

describe('the faces of the bundled Latin fonts', () => {
  it('are files their packages have, every script of each package among them', () => {
    for (const pkg of Object.keys(LATIN)) {
      const { latin, more } = faces(pkg)
      for (const face of [...latin, ...more]) if (face.file) expect(existsSync(join(pkgDir(face.pkg), 'files', face.file)), face.file).toBe(true)
      for (const subset of Object.keys(rangesOf(pkg))) {
        expect([...latin, ...more].filter((face) => face.file?.startsWith(`${pkg}-${subset}-`)).length, `${pkg} ${subset}`).toBeGreaterThanOrEqual(4)
      }
      // what a chapter with other letters imports besides
      expect(more.length, pkg).toBeLessThanOrEqual(24)
    }
  })

  it('draw Russian, Polish, Vietnamese, Greek and phonetics in every one', () => {
    for (const pkg of Object.keys(LATIN)) {
      const held = codePoints(faces(pkg).more.map((face) => face.rule))
      for (const c of 'Чтоёѣґ№łšőệαθάἄˈɪʃ†') expect(held.has(c.codePointAt(0)!), `${pkg} ${c}`).toBe(true)
      // ...but the tone marks of 注音 stay beside their syllables, in the Chinese face
      for (const c of 'ˇˉˊˋ') expect(held.has(c.codePointAt(0)!), `${pkg} ${c}`).toBe(false)
    }
  })

  it('draw a combining mark only where the file sets it on the letter', () => {
    // A letter and its mark come from the first file that has both. Inter's Cyrillic has the
    // stress mark, but places marks on Latin letters alone: it stood after the letter (Что´).
    const adrift: string[] = []
    let drawn = 0
    for (const pkg of Object.keys(LATIN)) {
      for (const { pkg: from, file, rule } of faces(pkg).more) {
        if (!file) continue
        const font = fontFile(join(pkgDir(from), 'files', file))
        const held = [...codePoints([rule])].filter((code) => font.has(code)).map((code) => String.fromCodePoint(code))
        const marks = held.filter((c) => /\p{Mn}|\p{Me}/u.test(c))
        for (const [script, letters] of Object.entries(SCRIPTS)) {
          if (!marks.length || !held.some((c) => /\p{L}/u.test(c) && letters.test(c))) continue
          drawn += marks.length
          if (!font.placesMarks(script)) adrift.push(`${file}, ${script}: ${marks.map((c) => `U+${c.codePointAt(0)!.toString(16).padStart(4, '0')}`).join(' ')}`)
        }
      }
    }
    expect(adrift).toEqual([])
    expect(drawn).toBeGreaterThan(0)
    // the stress marks of Russian, where the file sets them
    for (const file of ['charis-sil', 'source-serif-4', 'fira-sans']) {
      const cyrillic = faces(file).more.find((face) => face.file === `${file}-cyrillic-400-normal.woff2`)!
      expect(codePoints([cyrillic.rule]).has(0x301), file).toBe(true)
    }
  })

  it('look in the main faces first, which declare no range: a page in English is drawn as it was', () => {
    for (const pkg of Object.keys(LATIN)) {
      for (const face of faces(pkg).latin) expect(face.rule).not.toContain('unicode-range')
      for (const face of faces(pkg).more) expect(face.rule).toContain('unicode-range')
    }
  })

  it('stop the build on a range or a package they do not know', () => {
    expect(subsetRange('U+02C7-02CC,U+0301')).toBe('U+02C8, U+02CC, U+0301')
    expect(subsetRange('U+0301,U+0400-045F', [0x301])).toBe('U+0400-045F')
    expect(() => subsetRange('U+0301; } body { color: red')).toThrow(/unexpected unicode-range/)
    expect(() => latinFaces('comic-sans', { latin: 'U+0000-00FF' })).toThrow(/unexpected font package/)
  })
})

describe('a chapter with letters beyond western Europe', () => {
  const css = buildEpubCss(engineSettings(DEFAULT_READER_SETTINGS, 'epub', undefined, 'hant'), paperColors('white', false), false)

  it('imports them for its Latin font, before the main faces', () => {
    expect(MORE_LETTERS_FAMILIES).toEqual(Object.values(LATIN))
    const more = '@import url("fonts/folio-fonts-charis-more.css");'
    for (const text of ['В июле 1805 года', 'gęślą', 'θάλασσα', 'μῆνιν ἄειδε', '/ˈθɪŋ/', 'Trăm năm', 'a note†']) {
      expect(withMoreLetters(css, text), text).toBe(`${more}\n${css}`)
    }
    const windowsFont = buildEpubCss({ ...engineSettings(DEFAULT_READER_SETTINGS, 'epub'), fontFamily: 'georgia' }, paperColors('white', false), false)
    expect(withMoreLetters(windowsFont, 'В июле')).toBe(windowsFont)
  })

  it('is the only one that does', () => {
    for (const text of ['', 'In July 1805 the café’s façade — “naïve” — cost £12…', 'Œuvres, cœur, €5, ¿qué?', '海上自來水，ㄅㄚˇ、ㄇㄚˊ。']) {
      expect(withMoreLetters(css, text), text).toBe(css)
    }
  })

  it('has every letter those faces hold', () => {
    // (œ, Œ and ı are in the main faces too)
    const main = new Set([0x131, 0x152, 0x153])
    for (const pkg of Object.keys(LATIN)) {
      const missed = [...codePoints(faces(pkg).more.map((face) => face.rule))].filter(
        (code) => !main.has(code) && withMoreLetters(css, String.fromCodePoint(code)) === css
      )
      expect(missed.map((code) => code.toString(16)), pkg).toEqual([])
    }
  })
})
