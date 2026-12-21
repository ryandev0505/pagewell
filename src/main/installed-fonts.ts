// The fonts installed on this PC, for the reading settings' font list: read from the font files
// themselves, a few small tables of each, so that no program is started, no native module is
// needed and no web page is given a permission. The renderer drops what Windows hasn't
// registered (installed-fonts.ts there).
import { open, readdir } from 'fs/promises'
import { join } from 'path'
import type { InstalledFont, Language } from '../shared/types'

/** Where Windows keeps its fonts, and those a user installed for themselves only. */
export function fontFolders(env: Record<string, string | undefined> = process.env): string[] {
  return [
    ...(env.WINDIR ? [join(env.WINDIR, 'Fonts')] : []),
    ...(env.LOCALAPPDATA ? [join(env.LOCALAPPDATA, 'Microsoft', 'Windows', 'Fonts')] : [])
  ]
}

const FONT_FILE = /\.(ttf|ttc|otf|otc)$/i
/** No table read here is near this size, nor has a collection this many fonts: a damaged file might say so. */
const LARGEST_TABLE = 16 * 1024 * 1024
const MOST_FACES = 256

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
  for (let i = 0; i < table.readUInt16BE(2); i++) {
    const record = 6 + 12 * i
    if (table.readUInt16BE(record) !== 3 || table.readUInt16BE(record + 6) !== 1) continue
    const at = strings + table.readUInt16BE(record + 10)
    const bytes = table.subarray(at, at + table.readUInt16BE(record + 8))
    const old = OLD_ENCODINGS[table.readUInt16BE(record + 2)]
    // (in the old encodings a letter is two bytes too, the first of them 0)
    const text = old ? new TextDecoder(old).decode(bytes.filter((b) => b !== 0)) : new TextDecoder('utf-16be').decode(bytes)
    if (text.trim()) found.push({ language: table.readUInt16BE(record + 4), text: text.trim() })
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

/** Whether a font has a character, by its cmap table's Unicode subtable (formats 4 and 12); null if it has none. */
function characters(cmap: Buffer): ((code: number) => boolean) | null {
  let best: { at: number; format: number } | null = null
  for (let i = 0; i < cmap.readUInt16BE(2); i++) {
    const platform = cmap.readUInt16BE(4 + 8 * i)
    const encoding = cmap.readUInt16BE(6 + 8 * i)
    if (platform !== 0 && !(platform === 3 && (encoding === 1 || encoding === 10))) continue
    const at = cmap.readUInt32BE(8 + 8 * i)
    const format = cmap.readUInt16BE(at)
    if ((format === 4 || format === 12) && (!best || format > best.format)) best = { at, format }
  }
  if (!best) return null
  const { at, format } = best
  if (format === 12) {
    const groups = cmap.readUInt32BE(at + 12)
    return (code) => {
      for (let g = 0; g < groups; g++) {
        const group = at + 16 + 12 * g
        if (code <= cmap.readUInt32BE(group + 4)) return code >= cmap.readUInt32BE(group)
      }
      return false
    }
  }
  const twice = cmap.readUInt16BE(at + 6)
  return (code) => {
    for (let s = 0; s < twice; s += 2) {
      if (code > cmap.readUInt16BE(at + 14 + s)) continue
      const start = cmap.readUInt16BE(at + 16 + twice + s)
      if (code < start) return false
      const delta = cmap.readUInt16BE(at + 16 + 2 * twice + s)
      const offsetAt = at + 16 + 3 * twice + s
      const offset = cmap.readUInt16BE(offsetAt)
      const glyph = offset === 0 ? code : cmap.readUInt16BE(offsetAt + offset + 2 * (code - start))
      return glyph !== 0 && ((glyph + delta) & 0xffff) !== 0
    }
    return false
  }
}

/** The fonts in a file (one, or a collection's), from a few small tables of each. */
export async function readFontFile(read: Read): Promise<InstalledFont[]> {
  const head = await read(0, 12)
  const kind = head.readUInt32BE(0)
  let faces = [0]
  if (head.toString('latin1', 0, 4) === 'ttcf') {
    const count = Math.min(head.readUInt32BE(8), MOST_FACES)
    const list = await read(12, 4 * count)
    faces = Array.from({ length: count }, (_, i) => list.readUInt32BE(4 * i))
  } else if (kind !== 0x00010000 && kind !== 0x4f54544f && kind !== 0x74727565) return []

  // a collection's fonts share most of their tables
  const tables = new Map<number, Promise<Buffer>>()
  const out: InstalledFont[] = []
  for (const face of faces) {
    const count = (await read(face + 4, 2)).readUInt16BE(0)
    const directory = await read(face + 12, 16 * count)
    const table = (tag: string, most = LARGEST_TABLE): Promise<Buffer> | null => {
      for (let i = 0; i < count; i++) {
        if (directory.toString('latin1', 16 * i, 16 * i + 4) !== tag) continue
        const at = directory.readUInt32BE(16 * i + 8)
        const length = directory.readUInt32BE(16 * i + 12)
        if (length > LARGEST_TABLE) throw new Error(`a ${tag} table of ${length} bytes`)
        if (!tables.has(at)) tables.set(at, read(at, Math.min(length, most)))
        return tables.get(at)!
      }
      return null
    }
    const name = await table('name')
    const cmap = await table('cmap')
    const family = name && familyOf(name)
    const has = cmap && characters(cmap)
    if (!family || !has) continue
    const all = (text: string): boolean => [...text].every((c) => has(c.codePointAt(0)!))
    const han = all(SAMPLES.han)
    // (a font of symbols, of one other script alone, or of the rarest characters alone
    // (新細明體-ExtB), is no reading font)
    if (!han && (!all(SAMPLES.latin) || has(0x20000))) continue
    // A Japanese or a Korean font can have every character here, in its own shapes: a font that
    // says which scripts it is for is taken at its word. (Old fonts don't say.)
    const os2 = await table('OS/2')
    const pages = os2 && os2.length >= 82 && os2.readUInt16BE(0) >= 1 ? os2.readUInt32BE(78) & CODE_PAGES.any : 0
    const draws = (script: 'hant' | 'hans'): boolean => han && all(SAMPLES[script]) && (!pages || !!(pages & CODE_PAGES[script]))

    // the shapes for vertical lines: GSUB's features, listed near the start of a large table
    let vertical = false
    const gsub = await table('GSUB', 128 * 1024)
    if (gsub) {
      const features = gsub.readUInt16BE(6)
      for (let i = 0; i < gsub.readUInt16BE(features); i++) {
        const tag = gsub.toString('latin1', features + 2 + 6 * i, features + 6 + 6 * i)
        if (tag === 'vert' || tag === 'vrt2') vertical = true
      }
    }
    // the sizes it holds bitmaps for
    const bitmaps = new Set<number>()
    const strikes = await table('EBLC')
    if (strikes) for (let i = 0; i < strikes.readUInt32BE(4); i++) bitmaps.add(strikes.readUInt8(8 + 48 * i + 45))
    out.push({
      ...family,
      hant: draws('hant'),
      hans: draws('hans'),
      han,
      vertical,
      // (Chromium draws only a font for Chinese or Japanese text from its bitmaps: Cambria,
      // Calibri and Courier New have some and are drawn from their outlines)
      bitmaps: han ? [...bitmaps].sort((a, b) => a - b) : []
    })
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
 * The font families in Windows' font folders. A folder or a file that can't be read, or
 * isn't what it says, gives no fonts, and no error.
 */
export async function installedFonts(folders = fontFolders()): Promise<InstalledFont[]> {
  const faces: InstalledFont[] = []
  for (const folder of folders) {
    const files = await readdir(folder).catch(() => [] as string[])
    for (const file of files) {
      if (!FONT_FILE.test(file)) continue
      const handle = await open(join(folder, file), 'r').catch(() => null)
      if (!handle) continue
      try {
        faces.push(
          ...(await readFontFile(async (at, length) => {
            const buffer = Buffer.alloc(length)
            const { bytesRead } = await handle.read(buffer, 0, length, at)
            return buffer.subarray(0, bytesRead)
          }))
        )
      } catch {
        // (cut short or damaged: reading past its end throws)
      } finally {
        await handle.close().catch(() => undefined)
      }
    }
  }
  return mergeFamilies(faces)
}
