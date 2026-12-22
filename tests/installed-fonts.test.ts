import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'fs'
import { open } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { fontFolders, fontList, installedFonts, readFontFile } from '../src/main/installed-fonts'

// (a file's reads are counted, or made to fail, by standing in for `open`)
vi.mock('fs/promises', async (original) => {
  const fs = await original<typeof import('fs/promises')>()
  return { ...fs, open: vi.fn(fs.open) }
})
const { open: openFile } = await vi.importActual<typeof import('fs/promises')>('fs/promises')

// Font files made here, with the few tables that are read: nothing depends on this PC's fonts.

const u16 = (...values: number[]): Buffer => Buffer.concat(values.map((v) => Buffer.from([(v >> 8) & 255, v & 255])))
const u32 = (...values: number[]): Buffer => Buffer.concat(values.map((v) => u16(Math.floor(v / 65536), v % 65536)))
const utf16 = (text: string): Buffer => Buffer.from(text, 'utf16le').swap16()

interface Name {
  language: number
  text: string | Buffer
  id?: number
  encoding?: number
  platform?: number
}

function nameTable(names: Name[]): Buffer {
  const strings = names.map((n) => (typeof n.text === 'string' ? utf16(n.text) : n.text))
  let at = 0
  const records = names.map((n, i) => {
    const record = u16(n.platform ?? 3, n.encoding ?? 1, n.language, n.id ?? 1, strings[i].length, at)
    at += strings[i].length
    return record
  })
  return Buffer.concat([u16(0, names.length, 6 + 12 * names.length), ...records, ...strings])
}

/** A cmap with these characters: format 4, every other segment by glyph index, or format 12. */
function cmapTable(text: string, format: 4 | 12 = 4, encoding = format === 12 ? 10 : 1): Buffer {
  const codes = [...new Set([...text].map((c) => c.codePointAt(0)!))].sort((a, b) => a - b)
  const head = Buffer.concat([u16(0, 1, 3, encoding), u32(12)])
  if (format === 12) return Buffer.concat([head, u16(12, 0), u32(16 + 12 * codes.length, 0, codes.length), ...codes.map((c, i) => u32(c, c, i + 1))])
  const n = codes.length + 1
  const all = [...codes, 0xffff]
  const byIndex = (i: number): boolean => i % 2 === 1 && i < codes.length
  const offsets = all.map((_, i) => (byIndex(i) ? 2 * (n - i) + 2 * i : 0))
  const deltas = all.map((c, i) => (i === codes.length ? 1 : byIndex(i) ? 0 : (i + 1 - c) & 0xffff))
  const body = [u16(2 * n, 0, 0, 0), u16(...all), u16(0), u16(...all), u16(...deltas), u16(...offsets), u16(...all.map((_, i) => i + 1))]
  const size = 6 + body.reduce((sum, b) => sum + b.length, 0)
  return Buffer.concat([head, u16(4, size, 0), ...body])
}

const os2Table = (pages: number): Buffer => Buffer.concat([u16(1), Buffer.alloc(76), u32(pages), u32(0)])
const gsubTable = (...features: string[]): Buffer =>
  Buffer.concat([u16(1, 0, 10, 10, 10), u16(features.length), ...features.map((f) => Buffer.concat([Buffer.from(f, 'latin1'), u16(0)]))])
const eblcTable = (...sizes: number[]): Buffer =>
  Buffer.concat([u32(0x20000, sizes.length), ...sizes.map((px) => Buffer.concat([Buffer.alloc(44), Buffer.from([px, px, 1, 1])]))])

type Tables = Record<string, Buffer>
/** A font file, or with several fonts a collection of them. */
function fontFile(...fonts: Tables[]): Buffer {
  const lead = fonts.length > 1 ? 12 + 4 * fonts.length : 0
  let at = lead + fonts.reduce((sum, t) => sum + 12 + 16 * Object.keys(t).length, 0)
  const directories: Buffer[] = []
  const bodies: Buffer[] = []
  const starts: number[] = []
  let start = lead
  for (const tables of fonts) {
    const names = Object.keys(tables)
    starts.push(start)
    start += 12 + 16 * names.length
    directories.push(u32(0x00010000), u16(names.length, 0, 0, 0))
    for (const name of names) {
      directories.push(Buffer.from(name, 'latin1'), u32(0, at, tables[name].length))
      bodies.push(tables[name])
      at += tables[name].length
    }
  }
  return Buffer.concat([...(lead ? [Buffer.from('ttcf', 'latin1'), u32(0x10000, fonts.length, ...starts)] : []), ...directories, ...bodies])
}

/** Changes a table's entry in the file's nth font: where the table is, and how long it says it is. */
function setEntry(file: Buffer, tag: string, font: number, { at, length }: { at?: number; length?: number }): void {
  let entry = -1
  for (let i = 0; i <= font; i++) entry = file.indexOf(tag, entry + 1, 'latin1')
  if (at !== undefined) file.writeUInt32BE(at, entry + 8)
  if (length !== undefined) file.writeUInt32BE(length, entry + 12)
}

const LATIN = 'aeinostAEINOST'
const HANT = '一人之大這個們說還沒來對時會過讓' + LATIN
const HANS = '一人之大这个们说还没来对时会过让' + LATIN
const BIG5 = 1 << 20
const GBK = 1 << 18
const SHIFT_JIS = 1 << 17
const read = (file: Buffer) => readFontFile(async (at, length) => file.subarray(at, at + length), file.length)
const MB = 1024 * 1024

describe('the fonts installed on this PC', () => {
  it("reads a font's names, scripts, vertical shapes and bitmap sizes from its file", async () => {
    const ming = {
      name: nameTable([
        { language: 0x409, text: 'DFLiSong' },
        { language: 0x404, text: '華康儷中宋' },
        { language: 0x409, text: 'DFLiSong Bold', id: 4 },
        { language: 0, text: Buffer.from('Mac name'), platform: 1, encoding: 0 }
      ]),
      cmap: cmapTable(HANT),
      'OS/2': os2Table(BIG5),
      GSUB: gsubTable('ccmp', 'vert'),
      EBLC: eblcTable(16, 12, 13)
    }
    expect(await read(fontFile(ming))).toEqual([
      { family: 'DFLiSong', names: { 'zh-TW': '華康儷中宋' }, hant: true, hans: false, han: true, vertical: true, bitmaps: [12, 13, 16] }
    ])
    // (the other kind of character table)
    expect(await read(fontFile({ ...ming, cmap: cmapTable(HANT, 12) }))).toMatchObject([{ family: 'DFLiSong', hant: true }])
  })

  it('tells what a font can set from its characters, not only from what it says', async () => {
    const font = async (text: string, pages?: number) =>
      (await read(fontFile({ name: nameTable([{ language: 0x409, text: 'X' }]), cmap: cmapTable(text), ...(pages !== undefined && { 'OS/2': os2Table(pages) }) })))[0]
    // an old font doesn't say which scripts it is for
    expect(await font(HANT)).toMatchObject({ hant: true, hans: false, han: true, vertical: false, bitmaps: [] })
    expect(await font(HANS, 0)).toMatchObject({ hant: false, hans: true, han: true })
    // one that says so and has none of the characters
    expect(await font(LATIN, BIG5 | GBK)).toMatchObject({ hant: false, hans: false, han: false })
    // a Japanese font has the characters, in Japan's shapes
    expect(await font(HANT, SHIFT_JIS)).toMatchObject({ hant: false, hans: false, han: true })
    expect(await font(HANT + HANS, BIG5 | GBK)).toMatchObject({ hant: true, hans: true })
  })

  it("reads an old Chinese font's names, in Big5 or GBK, and goes by the only name a font has", async () => {
    const names = (list: Name[]) => read(fontFile({ name: nameTable(list), cmap: cmapTable(HANT) }))
    // 標楷 in Big5, with the letters of its English name as two bytes each
    const big5 = Buffer.from([0xbc, 0xd0, 0xb7, 0xa2])
    expect(await names([{ language: 0x404, encoding: 4, text: big5 }, { language: 0x409, encoding: 4, text: utf16('DFKai') }])).toMatchObject([
      { family: 'DFKai', names: { 'zh-TW': '標楷' } }
    ])
    expect(await names([{ language: 0x804, encoding: 3, text: Buffer.from([0xcb, 0xce, 0xcc, 0xe5]) }])).toMatchObject([{ family: '宋体', names: { 'zh-CN': '宋体' } }])
    expect(await names([{ language: 0x409, text: ' ' }])).toEqual([])
  })

  it('keeps what can be seen of a name, up to a length', async () => {
    const names = async (list: Name[]) => (await read(fontFile({ name: nameTable(list), cmap: cmapTable(HANT) })))[0]
    // a zero, a mark that turns the text after it, a line separator and fillers
    const hidden = '\u202eGeo\u0000rgia\u2028\u200b\u3164\ufe0f '
    expect(await names([{ language: 0x409, text: hidden }, { language: 0x404, text: '\u2067微軟\u00ad正黑體\u2069' }])).toMatchObject({
      family: 'Georgia',
      names: { 'zh-TW': '微軟正黑體' }
    })
    // nothing to be seen is no name
    expect(await names([{ language: 0x409, text: '\u200b\u202e' }, { language: 0x404, text: '細明體' }])).toMatchObject({ family: '細明體' })
    const long = '長'.repeat(99) + '\u{20000}'.repeat(2000)
    expect((await names([{ language: 0x409, text: long }])).family).toBe('長'.repeat(99) + '\u{20000}')
    // the names as they are, spaces, marks and all, of fonts CSS is to find by them
    for (const text of ['AniMe Vision - MB_EN', 'ＭＳ ゴシック', '한컴바탕', 'Ünicode  Two', 'नोटो']) expect((await names([{ language: 0x409, text }])).family).toBe(text)
  })

  it('leaves out fonts of symbols, and those of the rarest characters alone', async () => {
    const font = (cmap: Buffer) => read(fontFile({ name: nameTable([{ language: 0x409, text: 'X' }]), cmap }))
    expect(await font(cmapTable('★☆', 4))).toEqual([])
    expect(await font(cmapTable(LATIN, 4, 0))).toEqual([])
    expect(await font(cmapTable(LATIN + '\u{20000}', 12))).toEqual([])
  })

  it('keeps the bitmap sizes of fonts for Chinese or Japanese only: Chromium draws no others from them', async () => {
    const cambria = { name: nameTable([{ language: 0x409, text: 'Cambria' }]), cmap: cmapTable(LATIN), EBLC: eblcTable(12, 13) }
    expect(await read(fontFile(cambria))).toMatchObject([{ family: 'Cambria', bitmaps: [] }])
  })

  it('reads every font of a collection', async () => {
    const face = (family: string): Tables => ({ name: nameTable([{ language: 0x409, text: family }]), cmap: cmapTable(HANT), GSUB: gsubTable('vrt2') })
    expect((await read(fontFile(face('MingLiU'), face('PMingLiU')))).map((f) => [f.family, f.vertical])).toEqual([
      ['MingLiU', true],
      ['PMingLiU', true]
    ])
  })

  it('leaves out a damaged font of a collection, and keeps the others', async () => {
    const face = (family: string): Tables => ({ name: nameTable([{ language: 0x409, text: family }]), cmap: cmapTable(HANT) })
    const families = async (file: Buffer) => (await read(file)).map((f) => f.family)
    const three = (): Buffer => fontFile(face('One'), face('Two'), face('Three'))
    expect(await families(fontFile(face('One'), { ...face('Two'), name: Buffer.from([0]) }, face('Three')))).toEqual(['One', 'Three'])
    // its characters, or the whole of it, past the file's end
    const cut = three()
    setEntry(cut, 'cmap', 1, { length: 0xfffffff0 })
    expect(await families(cut)).toEqual(['One', 'Three'])
    const lost = three()
    lost.writeUInt32BE(0xfffffff0, 12)
    expect(await families(lost)).toEqual(['Two', 'Three'])
    // a collection that claims more fonts than it has (what follows its list can lead to one again)
    const claims = three()
    claims.writeUInt32BE(0xffffffff, 8)
    expect([...new Set(await families(claims))]).toEqual(['One', 'Two', 'Three'])
  })

  it('keeps a font whose other tables are damaged, without what they say', async () => {
    const font = async (extra: Tables, damage?: (file: Buffer) => void) => {
      const file = fontFile({ name: nameTable([{ language: 0x409, text: 'X' }]), cmap: cmapTable(HANT), ...extra })
      damage?.(file)
      return (await read(file))[0]
    }
    const bare = { family: 'X', hant: true, han: true, vertical: false, bitmaps: [] }
    expect(await font({ GSUB: Buffer.alloc(0) })).toMatchObject(bare)
    // the list of features past the table's end; a list longer than what is read of the table
    expect(await font({ GSUB: gsubTable('vert').subarray(0, 8) })).toMatchObject(bare)
    expect(await font({ GSUB: gsubTable(...Array.from({ length: 30_000 }, () => 'liga')) })).toMatchObject(bare)
    expect(await font({ 'OS/2': os2Table(GBK).subarray(0, 40) })).toMatchObject(bare)
    expect(await font({ EBLC: Buffer.alloc(3) })).toMatchObject(bare)
    for (const tag of ['GSUB', 'EBLC', 'OS/2']) {
      const extra = { GSUB: gsubTable('vert'), EBLC: eblcTable(12), 'OS/2': os2Table(GBK) }[tag]!
      expect(await font({ [tag]: extra }, (file) => setEntry(file, tag, 0, { length: 0x7fffffff }))).toMatchObject(bare)
    }
    // more sizes claimed than there are: those there are
    const sizes = eblcTable(12, 13)
    sizes.writeUInt32BE(5000, 4)
    expect(await font({ EBLC: sizes })).toMatchObject({ ...bare, bitmaps: [12, 13] })
    // more names and more lists of characters than there are, and one of those past the end
    const [name, cmap] = [nameTable([{ language: 0x409, text: 'X' }]), cmapTable(HANT)]
    name.writeUInt16BE(9000, 2)
    expect(await font({ name })).toMatchObject(bare)
    cmap.writeUInt16BE(9000, 2)
    expect(await font({ cmap })).toMatchObject(bare)
    const list = cmapTable(HANT).subarray(12)
    expect(await font({ cmap: Buffer.concat([u16(0, 2, 0, 3), u32(0x7ffffff0), u16(3, 1), u32(20), list]) })).toMatchObject(bare)
  })

  const root = mkdtempSync(join(tmpdir(), 'pagewell-fonts-'))
  afterAll(() => rmSync(root, { recursive: true, force: true }))
  afterEach(() => {
    vi.mocked(open).mockReset()
    vi.restoreAllMocks()
  })
  const plain = (family: string, extra: Tables = {}): Tables => ({ name: nameTable([{ language: 0x409, text: family }]), cmap: cmapTable(HANT), ...extra })

  it('asks for nothing a file has not got, whatever its tables claim', async () => {
    const file = fontFile(...Array.from({ length: 8 }, (_, i) => plain(`Claims ${i}`)))
    for (let i = 0; i < 8; i++) setEntry(file, 'cmap', i, { length: 16 * MB - 64 })
    const asked: [number, number][] = []
    await readFontFile(async (at, length) => {
      asked.push([at, length])
      return file.subarray(at, at + length)
    }, file.length).catch(() => [])
    expect(asked.filter(([at, length]) => at + length > file.length)).toEqual([])
    expect(asked.reduce((sum, [, length]) => sum + length, 0)).toBeLessThan(file.length)
  })

  it('reads so much of a file and no more, though its tables overlap, and so much of them all', async () => {
    let asked = 0
    vi.mocked(open).mockImplementation(async (...args) => {
      const handle = await openFile(...args)
      const read = handle.read.bind(handle) as (...a: unknown[]) => Promise<never>
      handle.read = ((...a: unknown[]) => {
        asked += a[2] as number
        return read(...a)
      }) as typeof handle.read
      return handle
    })
    const folder = join(root, 'budget')
    mkdirSync(folder)
    // 12 fonts in a file of 20 MB, each with a table of 16 MB of it, no two at the same place
    const file = fontFile(...Array.from({ length: 12 }, (_, i) => plain(`Overlaps ${i}`)))
    for (let i = 0; i < 12; i++) setEntry(file, 'cmap', i, { at: file.length + i, length: 16 * MB })
    writeFileSync(join(folder, 'a.ttc'), file)
    truncateSync(join(folder, 'a.ttc'), 20 * MB)
    writeFileSync(join(folder, 'b.ttf'), fontFile(plain('Sound')))
    expect(await installedFonts([folder])).toMatchObject({ fonts: [{ family: 'Sound' }], whole: false })
    expect(asked).toBeLessThan(33 * MB)

    const many = join(root, 'many')
    mkdirSync(many)
    for (let i = 0; i < 9; i++) writeFileSync(join(many, `${i}.ttf`), fontFile(plain(`Font ${i}`)))
    asked = 0
    expect(await installedFonts([many])).toMatchObject({ fonts: { length: 9 }, whole: true })
    const third = asked / 3
    asked = 0
    expect(await installedFonts([many], third)).toMatchObject({ fonts: [{ family: 'Font 0' }, { family: 'Font 1' }, { family: 'Font 2' }], whole: false })
    expect(asked).toBeLessThanOrEqual(third)
  })

  it('takes no longer over long lists of tables, of characters and of names', async () => {
    const tables = Buffer.concat([fontFile(plain('Many Tables')), Buffer.alloc(MB)])
    tables.writeUInt16BE(0xffff, 4)
    let asked = 0
    const found = await readFontFile(async (at, length) => {
      asked += length
      return tables.subarray(at, at + length)
    }, tables.length)
    expect(found).toMatchObject([{ family: 'Many Tables' }])
    expect(asked).toBeLessThan(10_000)

    const reads = vi.spyOn(Buffer.prototype, 'readUInt32BE')
    // 100,000 ranges, one a character, up to 一 (U+4E00) and past it
    const groups = Array.from({ length: 100_000 }, (_, i) => u32(i, i, 1))
    const cmap = Buffer.concat([u16(0, 1, 3, 10), u32(12), u16(12, 0), u32(16 + 12 * groups.length, 0, groups.length), ...groups])
    reads.mockClear()
    expect(await read(fontFile({ ...plain('Many Ranges'), cmap }))).toMatchObject([{ family: 'Many Ranges', han: true }])
    expect(reads.mock.calls.length).toBeLessThan(5000)

    // the same 60,000 bytes for each of 2,000 names
    const decode = vi.spyOn(TextDecoder.prototype, 'decode')
    const name = Buffer.concat([u16(0, 2000, 6 + 12 * 2000), ...Array.from({ length: 2000 }, () => u16(3, 1, 0x409, 1, 60_000, 0)), Buffer.alloc(60_000, 'a')])
    await read(fontFile({ ...plain(''), name }))
    expect(decode.mock.calls.reduce((sum, [bytes]) => sum + (bytes as Buffer).length, 0)).toBeLessThan(MB)
  })

  it('lists the families of the folders, and passes over what it cannot read', async () => {
    const [machine, user] = [join(root, 'machine'), join(root, 'user')]
    mkdirSync(machine)
    mkdirSync(join(user, 'a folder.ttf'), { recursive: true })
    const font = (family: string, extra: Tables = {}): Buffer => fontFile({ name: nameTable([{ language: 0x409, text: family }]), cmap: cmapTable(HANT), ...extra })
    writeFileSync(join(machine, 'regular.ttf'), font('Two Weights', { GSUB: gsubTable('vert') }))
    writeFileSync(join(machine, 'bold.TTF'), font('Two Weights'))
    writeFileSync(join(machine, 'cut.otf'), font('Cut Short').subarray(0, 120))
    writeFileSync(join(machine, 'empty.ttf'), '')
    writeFileSync(join(machine, 'text.ttf'), 'not a font at all, but text')
    writeFileSync(join(machine, 'old.fon'), font('Not Looked At'))
    // a table that claims 4 GB
    const huge = font('Huge')
    huge.writeUInt32BE(0xfffffff0, 12 + 12)
    writeFileSync(join(machine, 'huge.ttf'), huge)
    writeFileSync(join(user, 'mine.ttf'), font('Mine'))
    const { fonts, whole } = await installedFonts([machine, join(root, 'missing'), user])
    expect(fonts.map((f) => f.family).sort()).toEqual(['Mine', 'Two Weights'])
    // (what is no font, or a damaged one, is none this PC could show)
    expect(whole).toBe(true)
    // its bold has no shapes for vertical lines
    expect(fonts.find((f) => f.family === 'Two Weights')!.vertical).toBe(false)
  })

  it('says when a font may be missing from the list: a file or a folder that could not be read', async () => {
    const folder = join(root, 'locked')
    mkdirSync(folder)
    writeFileSync(join(folder, 'a.ttf'), fontFile(plain('Open', { GSUB: Buffer.alloc(0) })))
    writeFileSync(join(folder, 'b.ttf'), fontFile(plain('Held')))
    writeFileSync(join(folder, 'c.ttf'), '')
    expect(await installedFonts([folder])).toMatchObject({ fonts: [{ family: 'Open' }, { family: 'Held' }], whole: true })

    /** b.ttf can't be opened, or can't be read once it is open. */
    const held = (code: string, when: 'open' | 'read' | 'stat'): void => {
      const error = Object.assign(new Error(code), { code })
      vi.mocked(open).mockImplementation(async (...args) => {
        if (!String(args[0]).endsWith('b.ttf')) return openFile(...args)
        if (when === 'open') throw error
        const handle = await openFile(...args)
        handle[when] = (async () => {
          throw error
        }) as never
        return handle
      })
    }
    for (const [code, when] of [['EBUSY', 'open'], ['EPERM', 'open'], ['EBUSY', 'read'], ['EIO', 'stat']] as const) {
      held(code, when)
      expect(await installedFonts([folder])).toMatchObject({ fonts: [{ family: 'Open' }], whole: false })
    }
    // taken away between the folder's list and the reading of it: it isn't on this PC
    held('ENOENT', 'open')
    expect(await installedFonts([folder])).toMatchObject({ fonts: [{ family: 'Open' }], whole: true })

    // a file where the folder should be; and no folder at all, which no PC is without
    expect(await installedFonts([folder, join(folder, 'a.ttf')])).toMatchObject({ fonts: [{ family: 'Open' }], whole: false })
    expect(await installedFonts([join(root, 'missing')])).toEqual({ fonts: [], whole: false })
    expect(await installedFonts([])).toEqual({ fonts: [], whole: false })
  })

  it('reads the folders once for all windows, and again while something could not be read', async () => {
    const windows = join(root, 'windows')
    mkdirSync(join(windows, 'Fonts'), { recursive: true })
    for (const name of ['a', 'b']) writeFileSync(join(windows, 'Fonts', `${name}.ttf`), fontFile(plain(name)))
    vi.stubEnv('WINDIR', windows)
    vi.stubEnv('LOCALAPPDATA', join(root, 'nobody'))
    try {
      vi.mocked(open).mockRejectedValueOnce(Object.assign(new Error('EBUSY'), { code: 'EBUSY' }))
      // two windows at once, then a third
      const [first, second] = await Promise.all([fontList(), fontList()])
      expect(first).toMatchObject({ fonts: [{ family: 'b' }], whole: false })
      expect(second).toBe(first)
      expect(open).toHaveBeenCalledTimes(2)
      const whole = await fontList()
      expect(whole).toMatchObject({ fonts: [{ family: 'a' }, { family: 'b' }], whole: true })
      expect(await fontList()).toBe(whole)
      expect(open).toHaveBeenCalledTimes(4)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it("looks in Windows' folder and in the user's own", () => {
    expect(fontFolders({ WINDIR: 'C:\\Windows', LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' })).toEqual([
      join('C:\\Windows', 'Fonts'),
      join('C:\\Users\\me\\AppData\\Local', 'Microsoft', 'Windows', 'Fonts')
    ])
    expect(fontFolders({})).toEqual([])
  })
})
