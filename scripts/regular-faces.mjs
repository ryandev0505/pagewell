// The @font-face rules of a variable font whose regular weight is in fonts of its own
// (scripts/make-regular-serif.py), for scripts/copy-fonts.mjs. A variable font works out each
// glyph anew, and a chapter of a Chinese book has thousands.

const FILE = /^[\w-]+\.(woff2|ttf)$/
const RANGE = /^U\+[0-9A-F]{4,5}(-[0-9A-F]{4,5})?(, U\+[0-9A-F]{4,5}(-[0-9A-F]{4,5})?)*$/

/**
 * The rules that take the place of one of a family's: every weight but the regular one from the
 * variable font, as before, and that one too unless the fonts of `regularFaces` have it (`own`).
 *
 * All a family's rules are parted at the same weights, also where no other font has the regular
 * one (the Latin letters, the rare characters). Which of two is taken that both have a weight, CSS
 * doesn't say, and a browser looks for a character only in those of one range: with the Latin
 * letters left at 200 to 900, bold Chinese was looked for among them, and not found.
 */
export function partedAt(rule, own, weight = 400) {
  const range = /font-weight: (\d+) (\d+);/.exec(rule)
  const [from, to] = [Number(range?.[1]), Number(range?.[2])]
  if (!(from < weight && weight < to)) throw new Error(`no weight ${weight} in ${rule.slice(0, 80)}`)
  const weights = (which) => rule.replace(range[0], `font-weight: ${which};`)
  return [weights(`${from} ${weight - 1}`), ...(own ? [] : [weights(weight)]), weights(`${weight + 1} ${to}`)]
}

/** What build/fonts/regular.json has of a package, if anything; throws when that is of another version of it. */
export function regularOf(manifest, dir, packageVersion) {
  const made = manifest.packages?.[dir]
  if (made && made.version !== packageVersion) throw new Error(`build/fonts has the regular weight of ${dir} ${made.version}, not ${packageVersion}: run scripts/make-regular-serif.py`)
  return made
}

/**
 * The rules of a family's regular weight: one font for its Chinese characters, and a small one for
 * what else each slice of the package has. Throws on a name or a range that would not be safe to
 * write into them.
 */
export function regularFaces(family, folder, { faces }, weight = 400) {
  return faces.map(({ file, unicodeRange }) => {
    if (!FILE.test(file) || !RANGE.test(unicodeRange)) throw new Error(`unexpected entry in build/fonts/regular.json: ${JSON.stringify(file)}`)
    const format = file.endsWith('.ttf') ? 'truetype' : 'woff2'
    return `@font-face { font-family: '${family}'; font-style: normal; font-weight: ${weight}; font-display: swap; src: url(${folder}/${file}) format('${format}'); unicode-range: ${unicodeRange}; }`
  })
}

/** The rule of the font that has a blank for each of those characters, at every weight (src/renderer/src/reader/engine/stand-in.ts). */
export function blankFace(family, folder, { blank, faces: [{ unicodeRange }] }) {
  const [rule] = regularFaces(`${family} Blank`, folder, { faces: [{ file: blank, unicodeRange }] })
  return rule.replace('font-weight: 400;', 'font-weight: 200 900;')
}
