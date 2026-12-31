// Writes THIRD_PARTY_NOTICES.md: the licences of the code, fonts and data that the
// app ships but that aren't ours. The npm packages come from a source-mapped build,
// so the list follows what is actually bundled, not everything in package.json.
//
//   node scripts/third-party-notices.mjs           regenerate the file
//   node scripts/third-party-notices.mjs --check   exit 1 if the file is out of date
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, resolve, sep } from 'path'
import { fileURLToPath } from 'url'
import { build } from 'electron-vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(root, 'THIRD_PARTY_NOTICES.md')
const MODULES = join(root, 'node_modules')

/** pdf.js loads these folders at run time; scripts/copy-pdfjs-assets.mjs ships them. */
const PDFJS_ASSET_DIRS = ['cmaps', 'iccs', 'standard_fonts', 'wasm']

/**
 * Packages that ship without a licence file. Their package.json declares the licence;
 * the copyright line comes from the package's author field and upstream repository.
 * A newly bundled package without a licence file fails the script until it is added here.
 */
const NO_LICENSE_FILE = {
  '@fluentui/react-icons': 'Copyright (c) Microsoft Corporation.',
  'marks-pane': 'Copyright (c) Fred Chasen',
  'path-webpack':
    'Copyright (c) Fred Chasen\nBased on the path module of Node.js, Copyright Joyent, Inc. and other Node contributors.'
}

const MIT_TEXT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`

const LICENSE_FILE = /^(licen[cs]e|copying)(\.(md|markdown|txt))?$/i
/** The licences of what a package itself bundles (opencc-js: its Apache-2.0 dictionary data). */
const THIRD_PARTY_FILE = /^third[-_]party[-_]licen[cs]es(\.(md|markdown|txt))?$/i

/** Line endings and trailing spaces vary between packages and checkouts. */
const clean = (text) =>
  text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .trim()

function listFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    return entry.isDirectory() ? listFiles(path) : [path]
  })
}

/** The package folder that contains `file`, or null when it isn't inside node_modules. */
function packageDir(file) {
  const marker = `${sep}node_modules${sep}`
  const at = file.lastIndexOf(marker)
  if (at < 0) return null
  const [scope, name] = file.slice(at + marker.length).split(sep)
  return file.slice(0, at + marker.length) + (scope.startsWith('@') ? join(scope, name) : scope)
}

async function bundledPackageDirs() {
  const outDir = mkdtempSync(join(tmpdir(), 'pagewell-notices-'))
  try {
    await build({ root, logLevel: 'warn', build: { sourcemap: true, outDir, emptyOutDir: true } })
    const dirs = new Set()
    for (const map of listFiles(outDir).filter((file) => file.endsWith('.map'))) {
      for (const source of JSON.parse(readFileSync(map, 'utf8')).sources) {
        const dir = packageDir(resolve(dirname(map), source))
        if (dir) dirs.add(dir)
      }
    }
    return [...dirs]
  } finally {
    rmSync(outDir, { recursive: true, force: true })
  }
}

function repositoryUrl(pkg) {
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url
  if (!repo) return pkg.homepage ?? ''
  if (/^[\w.-]+\/[\w.-]+$/.test(repo)) return `https://github.com/${repo}`
  return repo
    .replace(/^git\+/, '')
    .replace(/^github:/, 'https://github.com/')
    .replace(/^(git|ssh):\/\/(git@)?/, 'https://')
    .replace(/\.git$/, '')
}

function describePackage(dir) {
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const license = pkg.license ?? pkg.licenses?.map((l) => l.type).join(' OR ') ?? 'UNKNOWN'
  const file = readdirSync(dir).find((name) => LICENSE_FILE.test(name))
  let text
  if (file) text = clean(readFileSync(join(dir, file), 'utf8'))
  else if (NO_LICENSE_FILE[pkg.name] && license === 'MIT') text = `${NO_LICENSE_FILE[pkg.name]}\n\n${MIT_TEXT}`
  else throw new Error(`${pkg.name} has no licence file; add its copyright line to NO_LICENSE_FILE`)
  const bundled = readdirSync(dir).find((name) => THIRD_PARTY_FILE.test(name))
  if (bundled) text += `\n\n${clean(readFileSync(join(dir, bundled), 'utf8'))}`
  return { name: pkg.name, license, url: repositoryUrl(pkg), text }
}

function fence(text) {
  const marks = text.includes('```') ? '~~~~' : '```'
  return `${marks}text\n${text}\n${marks}`
}

function section(entry) {
  const meta = [entry.license, entry.url].filter(Boolean).join(' · ')
  return `### ${entry.name}\n\n${meta}\n\n${fence(entry.text)}`
}

const byName = (a, b) => a.name.localeCompare(b.name, 'en')

async function render() {
  const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const libraries = (await bundledPackageDirs()).map(describePackage).sort(byName)
  const fonts = Object.keys({ ...rootPkg.dependencies, ...rootPkg.devDependencies })
    .filter((name) => name.startsWith('@fontsource'))
    .map((name) => describePackage(join(MODULES, name)))
    .sort(byName)
  const pdfjsDir = join(MODULES, 'pdfjs-dist')
  const pdfjsAssets = PDFJS_ASSET_DIRS.flatMap((folder) =>
    readdirSync(join(pdfjsDir, folder))
      .filter((name) => name.startsWith('LICENSE'))
      .sort()
      .map((name) => ({
        name: `pdfjs-dist/${folder}/${name}`,
        license: '',
        url: '',
        text: clean(readFileSync(join(pdfjsDir, folder, name), 'utf8'))
      }))
  )
  const hyphenation = clean(readFileSync(join(root, 'scripts', 'notices', 'hyphenation.md'), 'utf8'))
  const notoSerifSc = clean(readFileSync(join(root, 'scripts', 'notices', 'noto-serif-sc.md'), 'utf8'))
  const notoSerifRegular = clean(readFileSync(join(root, 'scripts', 'notices', 'noto-serif-regular.md'), 'utf8'))

  const summary = [...libraries, ...fonts]
    .map((entry) => `| ${entry.name} | ${entry.license} |`)
    .concat('| Noto Serif SC, cut for Pagewell (build/fonts) | OFL-1.1 |')
    .concat('| Noto Serif TC and SC, the regular weight (build/fonts) | OFL-1.1 |')
    .concat('| pdf.js resources (character maps, colour profile, standard fonts, image decoders) | see below |')
    .concat('| Hyphenation patterns (hyph-utf8) | MIT, BSD-3-Clause and a permissive notice; see below |')

  return `${[
    '# Third-party notices',
    'Pagewell is free software under GPL-3.0-or-later (see [LICENSE](LICENSE)). The app includes the software, fonts and data listed below. Each keeps its own licence, and all of them can be combined with GPL-3.0.',
    'Pagewell runs on Electron. The Windows build carries the licences of Electron and of the components of Chromium in `LICENSE.electron.txt` and `LICENSES.chromium.html`, next to `Pagewell.exe`.',
    'This file is generated by `npm run notices` from the code that the build actually bundles. Do not edit it by hand.',
    '## Summary',
    ['| Component | Licence |', '| --- | --- |', ...summary].join('\n'),
    '## Libraries',
    ...libraries.map(section),
    '## Fonts',
    'The reading fonts are copied into the app by `scripts/copy-fonts.mjs`, each with its licence file.',
    ...fonts.map(section),
    notoSerifSc,
    notoSerifRegular,
    '## pdf.js resources',
    'pdf.js (under Libraries) loads these files at run time; `scripts/copy-pdfjs-assets.mjs` ships them with the app.',
    ...pdfjsAssets.map(section),
    hyphenation
  ].join('\n\n')}\n`
}

const text = await render()
if (process.argv.includes('--check')) {
  const current = existsSync(OUT) ? clean(readFileSync(OUT, 'utf8')) : ''
  if (current !== clean(text)) {
    console.error('THIRD_PARTY_NOTICES.md is out of date. Run `npm run notices` and commit the result.')
    process.exit(1)
  }
  console.log('THIRD_PARTY_NOTICES.md is up to date.')
} else {
  writeFileSync(OUT, text)
  console.log(`Wrote ${OUT}`)
}
