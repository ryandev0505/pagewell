// The fonts installed on this PC, for the reading settings' font list: read from the font files
// themselves, a few small tables of each, so that no program is started, no native module is
// needed and no web page is given a permission. The renderer drops what Windows hasn't
// registered (installed-fonts.ts there).
import { open, readdir } from 'fs/promises'
import { join } from 'path'
import { fontName } from '../shared/font-name'
import type { InstalledFont, InstalledFontList, Language } from '../shared/types'

/** Where Windows keeps its fonts, and those a user installed for themselves only. */
export function fontFolders(env: Record<string, string | undefined> = process.env): string[] {
  return [
    ...(env.WINDIR ? [join(env.WINDIR, 'Fonts')] : []),
    ...(env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts')] : [])
  ]
}

const FONT_FILE = /\.(ttf|ttc|otf|otc)$/i
/**
 * What is read at most, in bytes, of one file and of them all. Windows' own fonts need 0.7 MB at
 * most, and 10 MB together; but the tables of a damaged file can overlap, each as long as the
 * file, and there may be one for every font of a collection.
 */
const MOST_OF_A_FILE = 32 * 1024 * 1024
const MOST_IN_ALL = 512 * 1024 * 1024
/** No collection has this many fonts, nor a font this many tables or family names: a damaged file might say so. */
const MOST_FACES = 256
const MOST_TABLES = 256
const MOST_NAMES = 256
/** A name is read this far, in bytes: more than is kept of it (fontName). */
const LONGEST_NAME = 512

/** Characters that text in each script can't do without, and that a font for the other one lacks. */
const SAMPLES = { hant: '這個們說還沒來對時會過讓', hans: '这个们说还没来对时会过让', han: '一人之大', latin: 'aeinostAEINOST' }

/** The scripts a font says it is drawn for (OS/2's code pages): Japanese, Simplified, Korean (two), Traditional. */
const CODE_PAGES = { hant: 1 << 20, hans: 1 << 18, any: 0b11111 << 17 }

type Read = (at: number, length: number) => Promise<Buffer>

const LANGUAGES: Record<number, Language> = { 0x404: 'zh-TW', 0xc04: 'zh-TW', 0x1404: 'zh-TW', 0x804: 'zh-CN', 0x1004: 'zh-CN' }
/** Encodings of Windows' names (platform 3) other than UTF-16: old Chinese fonts have them. */
const OLD_ENCODINGS: Record<number, string> = { 3: 'gbk', 4: 'big5' }

/** The family a font is in (name ID 1) by its English name, or the only one it has, and its Chinese names. */
function familyOf(table: Buffer): { family: string; names: InstalledFont['names'] } | null {
  const strings = table.readUInt16BE(4)
  const found: { language: number; text: string }[] = []
  for (let i = 0, families = 0; i < table.readUInt16BE(2) && families < MOST_NAMES; i++) {
    const record = 6 + 12 * i
    if (record + 12 > table.length) break
    if (table.readUInt16BE(record) !== 3 || table.readUInt16BE(record + 6) !== 1) continue
    families++
    const at = strings + table.readUInt16BE(record + 10)
    const bytes = table.subarray(at, at + Math.min(table.readUInt16BE(record + 8), LONGEST_NAME))
    const old = OLD_ENCODINGS[table.readUInt16BE(record + 2)]
    // (in the old encodings a letter is two bytes too, the first of them 0)
    const text = fontName(old ? new TextDecoder(old).decode(bytes.filter((b) => b !== 0)) : new TextDecoder('utf-16be').decode(bytes))
    if (text) found.push({ language: table.readUInt16BE(record + 4), text })
  }
  if (!found.length) return null
  const english = found.find((n) => n.language === 0x409) ?? found.find((n) => (n.language & 0x3ff) === 0x09)
  const names: InstalledFont['names'] = {}
  for (const n of found) {
    const language = LANGUAGES[n.language]
    if (language) names[language] ??= n.text
  }
  return { family: (english ?? found[0]).text, names }
}

/** The first of `count` ranges of characters, in order, that ends at `code` or after it. */
function rangeOf(code: number, count: number, end: (range: number) => number): number {
  let first = 0
  for (let after = count; first < after; ) {
    const middle = Math.floor((first + after) / 2)
    if (end(middle) < code) first = middle + 1
    else after = middle
  }
  return first
}

/** Whether a font has a character, by its cmap table's Unicode subtable (formats 4 and 12); null if it has none. */
function characters(cmap: Buffer): ((code: number) => boolean) | null {
  let best: { at: number; format: number } | null = null
  for (let i = 0; i < cmap.readUInt16BE(2) && 12 + 8 * i <= cmap.length; i++) {
    const platform = cmap.readUInt16BE(4 + 8 * i)
    const encoding = cmap.readUInt16BE(6 + 8 * i)
    if (platform !== 0 && !(platform === 3 && (encoding === 1 || encoding === 10))) continue
    const at = cmap.readUInt32BE(8 + 8 * i)
    if (at + 16 > cmap.length) continue
    const format = cmap.readUInt16BE(at)
    if ((format === 4 || format === 12) && (!best || format > best.format)) best = { at, format }
  }
  if (!best) return null
  const { at, format } = best
  if (format === 12) {
    const groups = cmap.readUInt32BE(at + 12)
    return (code) => {
      const g = rangeOf(code, groups, (i) => cmap.readUInt32BE(at + 20 + 12 * i))
      return g < groups && code >= cmap.readUInt32BE(at + 16 + 12 * g)
    }
  }
  const segments = cmap.readUInt16BE(at + 6) >> 1
  const twice = 2 * segments
  return (code) => {
    const s = 2 * rangeOf(code, segments, (i) => cmap.readUInt16BE(at + 14 + 2 * i))
    if (s >= twice) return false
    const start = cmap.readUInt16BE(at + 16 + twice + s)
    if (code < start) return false
    const delta = cmap.readUInt16BE(at + 16 + 2 * twice + s)
    const offsetAt = at + 16 + 3 * twice + s
    const offset = cmap.readUInt16BE(offsetAt)
    const glyph = offset === 0 ? code : cmap.readUInt16BE(offsetAt + offset + 2 * (code - start))
    return glyph !== 0 && ((glyph + delta) & 0xffff) !== 0
  }
}

/** A font's table, or its first `most` bytes; null when the font hasn't got it. */
type Table = (tag: string, most?: number) => Promise<Buffer | null>

/** What a table that a font can do without says of it; nothing when the table is missing or damaged. */
async function said<T>(table: Promise<Buffer | null>, read: (table: Buffer) => T): Promise<T | null> {
  return table.then((t) => t && read(t)).catch(() => null)
}

/** A font as its tables describe it; null for one that is no reading font. */
async function readFont(table: Table): Promise<InstalledFont | null> {
  const name = await table('name')
  const cmap = await table('cmap')
  const family = name && familyOf(name)
  const has = cmap && characters(cmap)
  if (!family || !has) return null
  const all = (text: string): boolean => [...text].every((c) => has(c.codePointAt(0)!))
  const han = all(SAMPLES.han)
  // (a font of symbols, of one other script alone, or of the rarest characters alone
  // (新細明體-ExtB), is no reading font)
  if (!han && (!all(SAMPLES.latin) || has(0x20000))) return null
  // A Japanese or a Korean font can have every character here, in its own shapes: a font that
  // says which scripts it is for is taken at its word. (Old fonts don't say.)
  const pages = await said(table('OS/2'), (os2) => (os2.readUInt16BE(0) >= 1 ? os2.readUInt32BE(78) & CODE_PAGES.any : 0))
  const draws = (script: 'hant' | 'hans'): boolean => han && all(SAMPLES[script]) && (!pages || !!(pages & CODE_PAGES[script]))

  // the shapes for vertical lines: GSUB's features, listed near the start of a large table
  const vertical = await said(table('GSUB', 128 * 1024), (gsub) => {
    const features = gsub.readUInt16BE(6)
    for (let i = 0; i < gsub.readUInt16BE(features); i++) {
      const tag = gsub.toString('latin1', features + 2 + 6 * i, features + 6 + 6 * i)
      if (tag === 'vert' || tag === 'vrt2') return true
    }
    return false
  })
  // the sizes it holds bitmaps for
  const bitmaps = await said(table('EBLC', 64 * 1024), (strikes) => {
    const sizes = new Set<number>()
    for (let at = 8, i = 0; i < strikes.readUInt32BE(4) && at + 48 <= strikes.length; i++, at += 48) sizes.add(strikes.readUInt8(at + 45))
    return [...sizes].sort((a, b) => a - b)
  })
  return {
    ...family,
    hant: draws('hant'),
    hans: draws('hans'),
    han,
    vertical: !!vertical,
    // (Chromium draws only a font for Chinese or Japanese text from its bitmaps: Cambria,
    // Calibri and Courier New have some and are drawn from their outlines)
    bitmaps: (han && bitmaps) || []
  }
}

/**
 * The fonts in a file of this size (one, or a collection's), from a few small tables of each.
 * A damaged one is left out, and the others are kept.
 */
export async function readFontFile(file: Read, size: number): Promise<InstalledFont[]> {
  // (memory is set aside for what is asked for, whether the file has it or not)
  const read: Read = async (at, length) => {
    if (at + length > size) throw new Error(`${length} bytes at ${at} of ${size}`)
    return file(at, length)
  }
  const head = await read(0, 12)
  const kind = head.readUInt32BE(0)
  let faces = [0]
  if (head.toString('latin1', 0, 4) === 'ttcf') {
    const count = Math.min(head.readUInt32BE(8), MOST_FACES, Math.floor((size - 12) / 4))
    const list = await read(12, 4 * count)
    faces = Array.from({ length: count }, (_, i) => list.readUInt32BE(4 * i))
  } else if (kind !== 0x00010000 && kind !== 0x4f54544f && kind !== 0x74727565) return []

  // a collection's fonts share most of their tables
  const tables = new Map<string, Promise<Buffer>>()
  const out: InstalledFont[] = []
  for (const face of faces) {
    try {
      const count = Math.min((await read(face + 4, 2)).readUInt16BE(0), MOST_TABLES)
      const directory = await read(face + 12, 16 * count)
      const font = await readFont(async (tag, most = Infinity) => {
        for (let i = 0; i < count; i++) {
          if (directory.toString('latin1', 16 * i, 16 * i + 4) !== tag) continue
          const at = directory.readUInt32BE(16 * i + 8)
          const length = directory.readUInt32BE(16 * i + 12)
          // (a table that runs past the file's end isn't there)
          if (at + length > size) return null
          const wanted = Math.min(length, most)
          const key = `${at} ${wanted}`
          if (!tables.has(key)) tables.set(key, read(at, wanted))
          return tables.get(key)!
        }
        return null
      })
      if (font) out.push(font)
    } catch {
      // (this one is damaged)
    }
  }
  return out
}

/** Fonts of one family (its regular, bold, ...) as one: it sets what any of them can, vertical lines only if all can. */
function mergeFamilies(faces: InstalledFont[]): InstalledFont[] {
  const families = new Map<string, InstalledFont>()
  for (const face of faces) {
    const known = families.get(face.family)
    if (!known) families.set(face.family, face)
    else
      families.set(face.family, {
        family: face.family,
        names: { ...face.names, ...known.names },
        hant: known.hant || face.hant,
        hans: known.hans || face.hans,
        han: known.han || face.han,
        vertical: known.vertical && face.vertical,
        bitmaps: [...new Set([...known.bitmaps, ...face.bitmaps])].sort((a, b) => a - b)
      })
  }
  return [...families.values()]
}

/**
 * The font families in Windows' font folders. A file that isn't what it says gives no fonts,
 * and no error; nor does a folder or a file that can't be read, but then the list isn't whole.
 */
export async function installedFonts(folders = fontFolders(), mostInAll = MOST_IN_ALL): Promise<InstalledFontList> {
  const faces: InstalledFont[] = []
  let whole = true
  // (a folder that was never made, and a font taken away meanwhile, are not on this PC)
  const disk = <T>(work: Promise<T>): Promise<T> =>
    work.catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') whole = false
      throw error
    })
  let leftInAll = mostInAll
  for (const folder of folders) {
    const files = await disk(readdir(folder)).catch(() => [] as string[])
    for (const file of files) {
      if (!FONT_FILE.test(file)) continue
      const handle = await disk(open(join(folder, file), 'r')).catch(() => null)
      if (!handle) continue
      let left = MOST_OF_A_FILE
      try {
        const read: Read = async (at, length) => {
          if (length > Math.min(left, leftInAll)) {
            whole = false
            throw new Error(`too much to read in ${file}`)
          }
          left -= length
          leftInAll -= length
          const buffer = Buffer.alloc(length)
          const { bytesRead } = await disk(handle.read(buffer, 0, length, at))
          return buffer.subarray(0, bytesRead)
        }
        faces.push(...(await readFontFile(read, (await disk(handle.stat())).size)))
      } catch {
        // (cut short: it hasn't even the start of a font)
      } finally {
        await handle.close().catch(() => undefined)
      }
    }
  }
  // (no PC is without a font: none at all is a folder looked for in the wrong place)
  return { fonts: mergeFamilies(faces), whole: whole && faces.length > 0 }
}

let kept: Promise<InstalledFontList> | null = null

/** The PC's fonts, read once for all windows. A list that isn't whole is read again the next time. */
export async function fontList(): Promise<InstalledFontList> {
  const asked = (kept ??= installedFonts())
  let whole = false
  try {
    const list = await asked
    whole = list.whole
    return list
  } finally {
    if (!whole && kept === asked) kept = null
  }
}
