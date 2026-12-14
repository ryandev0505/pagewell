// The @font-face rules of the files of 思源宋体 (Noto Serif SC) that scripts/make-noto-serif-sc.py
// cuts from Google Fonts' own file of the font (build/fonts/noto-serif-sc.json), for
// scripts/copy-fonts.mjs:
// - its punctuation, all of it in one file, as a face of its own: the package's slices spread
//   the marks over a dozen files, and a pair of them closes up (？” ：“, the font's chws and
//   halt) only where one file draws both. Horizontal Simplified text takes every mark from it
//   (themes.ts).
// - the characters of GBK and Big5 the package's slices lack, in the family itself: a
//   Simplified page's rarer characters (騄駬, 駃騠) came from 宋体.

const FILE = /^[\w.-]+\.woff2$/
const RANGE = /^U\+[0-9A-F]{4,5}(-[0-9A-F]{4,5})?(, U\+[0-9A-F]{4,5}(-[0-9A-F]{4,5})?)*$/

/**
 * The faces the files make, as { family, file, rule }, for the package's slices of
 * `packageVersion` (its metadata.json): the files are cut to go with the slices of one
 * version. Throws on a manifest for another, and on a file name or a unicode-range that
 * would not be safe to write into the rule.
 */
export function notoSerifScFaces(manifest, packageVersion) {
  if (manifest?.package !== packageVersion) {
    throw new Error(`build/fonts is cut for Noto Serif SC ${manifest?.package}, not ${packageVersion}: run scripts/make-noto-serif-sc.py`)
  }
  if (!Array.isArray(manifest.rare)) throw new Error('build/fonts/noto-serif-sc.json has no list of rare characters')
  const face = (family, entry) => {
    const { file, unicodeRange } = entry ?? {}
    if (typeof file !== 'string' || !FILE.test(file) || typeof unicodeRange !== 'string' || !RANGE.test(unicodeRange)) {
      throw new Error(`unexpected entry in build/fonts/noto-serif-sc.json: ${JSON.stringify(file)}`)
    }
    const rule = `@font-face { font-family: '${family}'; font-style: normal; font-weight: 200 900; font-display: swap; src: url(${file}) format('woff2-variations'); unicode-range: ${unicodeRange}; }`
    return { family, file, rule }
  }
  return [face('Folio Noto Serif SC Punctuation', manifest.punctuation), ...manifest.rare.map((part) => face('Folio Noto Serif SC', part))]
}
