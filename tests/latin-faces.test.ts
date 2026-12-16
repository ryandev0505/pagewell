import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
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

  it('draw Russian, its stress marks, Polish, Vietnamese, Greek and phonetics in every one', () => {
    for (const pkg of Object.keys(LATIN)) {
      const held = codePoints(faces(pkg).more.map((face) => face.rule))
      for (const c of 'Чтоёѣґ№łšőệαθάἄˈɪʃ†\u0301') expect(held.has(c.codePointAt(0)!), `${pkg} ${c}`).toBe(true)
      // ...but the tone marks of 注音 stay beside their syllables, in the Chinese face
      for (const c of 'ˇˉˊˋ') expect(held.has(c.codePointAt(0)!), `${pkg} ${c}`).toBe(false)
    }
    // a stress mark sits on its letter when one file has both
    const cyrillic = faces('charis-sil').more.find((face) => face.file === 'charis-sil-cyrillic-400-normal.woff2')!
    expect(codePoints([cyrillic.rule]).has(0x301)).toBe(true)
  })

  it('look in the main faces first, which declare no range: a page in English is drawn as it was', () => {
    for (const pkg of Object.keys(LATIN)) {
      for (const face of faces(pkg).latin) expect(face.rule).not.toContain('unicode-range')
      for (const face of faces(pkg).more) expect(face.rule).toContain('unicode-range')
    }
  })

  it('stop the build on a range or a package they do not know', () => {
    expect(subsetRange('U+02C7-02CC,U+0301')).toBe('U+02C8, U+02CC, U+0301')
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
