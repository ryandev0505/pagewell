// The @font-face rules of the bundled Latin reading fonts, for scripts/copy-fonts.mjs: the
// letters of English and western Europe, which every page in the font needs, and apart from
// them the rest of what the font has: the accented letters of central Europe and the
// phonetic alphabet, Vietnamese, Cyrillic, Greek. Without those a Russian page set its
// figures and its French in Charis SIL and its Russian in 思源宋體, lighter and wider, and a
// Czech or a Greek word came letter by letter from 新細明體. A chapter imports them only when
// its text has such a letter (themes.ts, withMoreLetters).

/** fontsource package → family name used inside the app (the 'Folio' prefix is the app's earlier name) */
export const LATIN = {
  'charis-sil': 'Folio Charis',
  'crimson-pro': 'Folio Crimson',
  'source-serif-4': 'Folio Source Serif',
  inter: 'Folio Inter',
  'fira-sans': 'Folio Fira Sans'
}

export const STYLES = [
  ['400', 'normal'],
  ['400', 'italic'],
  ['700', 'normal'],
  ['700', 'italic']
]

/** The tone marks of 注音 (ˇ ˉ ˊ ˋ), which stay in the Chinese face beside their syllable. */
const BOPOMOFO_TONES = [0x02c7, 0x02c9, 0x02ca, 0x02cb]

/**
 * Combining marks a file has but doesn't set on its letters: Inter places them on Latin
 * letters alone, so a Russian stress mark stood after its letter (Что´). Without the mark in
 * its range, the letter and the mark come together from the next font that has both (Arial).
 * tests/latin-faces.test.ts looks for such marks in every file.
 */
const ADRIFT = {
  'inter-cyrillic': [0x0301],
  'inter-cyrillic-ext': [0x0483, 0x0484, 0x0485, 0x0486, 0x0487, 0x0488, 0x0489, 0x2dff, 0xa69f]
}

const GREEK = 'U+0370-03FF'
const GREEK_EXTENDED = 'U+1F00-1FFF'
/** Windows' own face for Greek with all its accents, by the full name of each style. */
const PALATINO = {
  '400-normal': 'Palatino Linotype',
  '400-italic': 'Palatino Linotype Italic',
  '700-normal': 'Palatino Linotype Bold',
  '700-italic': 'Palatino Linotype Bold Italic'
}

/**
 * What a font lacks, taken from another: at `size`, its small letters as tall as the font's
 * own. Charis SIL and Crimson Pro come without Greek, and Source Serif 4 without the accents
 * of ancient Greek; a word of it is drawn whole in Windows' Palatino Linotype, which has them
 * all (else in Source Serif 4, as far as it goes). Crimson Pro comes without Cyrillic.
 */
const BORROWED = {
  'charis-sil': [{ range: `${GREEK}, ${GREEK_EXTENDED}`, local: PALATINO, from: 'source-serif-4', subset: 'greek', size: 93 }],
  'crimson-pro': [
    { from: 'source-serif-4', subset: 'cyrillic-ext', size: 88 },
    { from: 'source-serif-4', subset: 'cyrillic', size: 88 },
    { range: `${GREEK}, ${GREEK_EXTENDED}`, local: PALATINO, from: 'source-serif-4', subset: 'greek', size: 81 }
  ],
  'source-serif-4': [{ range: GREEK_EXTENDED, local: PALATINO, size: 92 }]
}

const RANGE = /^U\+[0-9A-F]{2,5}(-[0-9A-F]{2,5})?$/i

/** A package's unicode-range for a subset ("U+0100-02BA,U+02BD-02C5"), without the tone marks of 注音 and the `adrift` ones. */
export function subsetRange(range, adrift = []) {
  const dropped = new Set([...BOPOMOFO_TONES, ...adrift])
  const parts = range.split(',').map((part) => part.trim())
  return parts
    .flatMap((part) => {
      if (!RANGE.test(part)) throw new Error(`unexpected unicode-range ${JSON.stringify(part)}`)
      const [lo, hi = lo] = part.slice(2).split('-').map((hex) => parseInt(hex, 16))
      const runs = []
      for (let from = lo; from <= hi; from++) {
        if (dropped.has(from)) continue
        let to = from
        while (to < hi && !dropped.has(to + 1)) to++
        runs.push([from, to])
        from = to
      }
      return runs
    })
    .map(([lo, hi]) => [lo, hi].map((code) => code.toString(16).toUpperCase().padStart(4, '0')))
    .map(([lo, hi]) => `U+${lo}${lo === hi ? '' : `-${hi}`}`)
    .join(', ')
}

/**
 * The faces of a package's font, `ranges` being its unicode.json (the unicode-range of each
 * subset, the rarest first, as Google Fonts lists them): `latin`, and `more`, each as
 * { file, rule } with the file's package ({ file: null } for one of Windows' own). `latin`
 * declares no range and goes last in a stylesheet, where a browser looks first: a page in
 * English is drawn from it alone, as it was. `rangeOf(pkg)` is another package's ranges.
 */
export function latinFaces(pkg, ranges, rangeOf = () => ranges) {
  const family = LATIN[pkg]
  if (!family || !ranges.latin) throw new Error(`unexpected font package ${pkg}`)
  const name = (from, subset, [weight, style]) => `${from}-${subset}-${weight}-${style}.woff2`
  const face = (from, subset, style, { range = '', size = 100, local } = {}) => {
    const file = subset && name(from, subset, style)
    const sources = [local && `local('${local[style.join('-')]}')`, file && `url(${file}) format('woff2')`].filter(Boolean)
    const rule =
      `@font-face { font-family: '${family}'; font-style: ${style[1]}; font-weight: ${style[0]}; font-display: swap; ` +
      `src: ${sources.join(', ')};${size === 100 ? '' : ` size-adjust: ${size}%;`}${range && ` unicode-range: ${range};`} }`
    return { pkg: from, file: file ?? null, rule }
  }
  const rangeIn = (from, subset) => subsetRange((from === pkg ? ranges : rangeOf(from))[subset], ADRIFT[`${from}-${subset}`])
  const subsets = Object.keys(ranges).filter((subset) => subset !== 'latin')
  return {
    latin: STYLES.map((style) => face(pkg, 'latin', style)),
    more: [
      ...(BORROWED[pkg] ?? []).flatMap(({ from, subset, range, local, size }) =>
        STYLES.map((style) => face(from, subset, style, { local, size, range: range ?? rangeIn(from, subset) }))
      ),
      ...subsets.flatMap((subset) => STYLES.map((style) => face(pkg, subset, style, { range: rangeIn(pkg, subset) })))
    ]
  }
}
