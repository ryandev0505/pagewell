// Copies pdf.js runtime assets (CJK cmaps, standard fonts, wasm decoders, the icons of notes) into
// the renderer's public dir so they are served next to index.html.
import { cpSync, existsSync, mkdirSync, readdirSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'node_modules', 'pdfjs-dist')
const dest = join(root, 'src', 'renderer', 'public', 'pdfjs')
mkdirSync(dest, { recursive: true })
for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  const from = join(src, dir)
  if (existsSync(from)) cpSync(from, join(dest, dir), { recursive: true })
}
const images = join(src, 'web', 'images')
for (const file of readdirSync(images)) {
  if (file.startsWith('annotation-')) cpSync(join(images, file), join(dest, 'images', file))
}
console.log('pdf.js assets copied to', dest)
