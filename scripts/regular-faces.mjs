// The @font-face rules of a variable font whose regular weight is a font of its own
// (scripts/make-regular-serif.py), for scripts/copy-fonts.mjs. A variable font works out each
// glyph anew, and a chapter of a Chinese book has thousands.

/**
 * The rules that take the place of one of a family's: its regular weight from `file`, and every
 * other one from the variable font, as before.
 *
 * Without a file (the Latin letters, the rare characters) all three are from the variable font:
 * every rule of a family has to be parted at the same weights. Which of two is taken that both have
 * a weight, CSS doesn't say, and a browser looks for a character only in those of one range: with
 * the Latin letters left at 200 to 900, bold Chinese was looked for among them, and not found.
 */
export function withRegular(rule, file, weight = 400) {
  const range = /font-weight: (\d+) (\d+);/.exec(rule)
  const [from, to] = [Number(range?.[1]), Number(range?.[2])]
  if (!(from < weight && weight < to)) throw new Error(`no weight ${weight} in ${rule.slice(0, 80)}`)
  const src = /url\([^)]+\) format\('woff2-variations'\)/
  if (!src.test(rule)) throw new Error(`no variable font in ${rule.slice(0, 80)}`)
  const weights = (which) => rule.replace(range[0], `font-weight: ${which};`)
  const regular = weights(weight)
  return [weights(`${from} ${weight - 1}`), file ? regular.replace(src, `url(${file}) format('woff2')`) : regular, weights(`${weight + 1} ${to}`)]
}

/** The files of build/fonts/regular.json for a package, or none; throws when they are of another version of it. */
export function hasRegular(manifest, dir, packageVersion) {
  const made = manifest.packages?.[dir]
  if (!made) return false
  if (made.version !== packageVersion) throw new Error(`build/fonts has the regular weight of ${dir} ${made.version}, not ${packageVersion}: run scripts/make-regular-serif.py`)
  return true
}
