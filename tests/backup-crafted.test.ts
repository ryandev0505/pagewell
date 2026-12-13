import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { crc32, deflateRawSync } from 'zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readBackup, restoreLibrary } from '../src/main/backup'
import { ZipReader } from '../src/main/zip'

// Backups made by hand to do harm: entries sharing their bytes, a deflate bomb, two files of
// one name. Each is refused before anything is written.

let dir: string
let root: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-crafted-'))
  root = join(dir, 'library')
  mkdirSync(join(root, 'books'), { recursive: true })
  writeFileSync(join(root, 'library.json'), JSON.stringify({ books: [{ id: 'mine', fileName: 'mine.epub', title: 'Mine' }] }))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

interface Part {
  name: string
  data: Buffer
  method?: number
  /** the size declared (the data's own when not given) */
  size?: number
  crc?: number
}
interface Central {
  name: string
  method: number
  crc: number
  compressedSize: number
  size: number
  offset: number
}

/** A zip of these parts; `more` adds central entries of its own (pointing anywhere). */
function zip(parts: Part[], more: (entries: Central[]) => Central[] = () => []): Buffer {
  const chunks: Buffer[] = []
  const entries: Central[] = []
  let pos = 0
  for (const p of parts) {
    const name = Buffer.from(p.name)
    const method = p.method ?? 0
    const size = p.size ?? p.data.length
    const crc = p.crc ?? crc32(p.data) >>> 0
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(p.data.length, 18)
    local.writeUInt32LE(size, 22)
    local.writeUInt16LE(name.length, 26)
    entries.push({ name: p.name, method, crc, compressedSize: p.data.length, size, offset: pos })
    chunks.push(local, name, p.data)
    pos += 30 + name.length + p.data.length
  }
  const all = [...entries, ...more(entries)]
  const directory = Buffer.concat(
    all.map((e) => {
      const name = Buffer.from(e.name)
      const c = Buffer.alloc(46)
      c.writeUInt32LE(0x02014b50, 0)
      c.writeUInt16LE(20, 4)
      c.writeUInt16LE(20, 6)
      c.writeUInt16LE(0x0800, 8)
      c.writeUInt16LE(e.method, 10)
      c.writeUInt32LE(e.crc, 16)
      c.writeUInt32LE(e.compressedSize, 20)
      c.writeUInt32LE(e.size, 24)
      c.writeUInt16LE(name.length, 28)
      c.writeUInt32LE(e.offset, 42)
      return Buffer.concat([c, name])
    })
  )
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(all.length, 8)
  end.writeUInt16LE(all.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(pos, 16)
  return Buffer.concat([...chunks, directory, end])
}

const manifest = { name: 'pagewell-backup.json', data: Buffer.from(JSON.stringify({ app: 'Pagewell', version: '9', createdAt: 1, books: 1, includesBooks: true })) }
const library = { name: 'library.json', data: Buffer.from(JSON.stringify({ books: [{ id: 'a', fileName: 'a.epub', title: 'A' }] })) }

/** Writes the zip, then tries the preview and the restore; returns what each said. */
async function attempt(bytes: Buffer, freeBytes?: number): Promise<{ preview: unknown; restore: string }> {
  const file = join(dir, 'crafted.zip')
  writeFileSync(file, bytes)
  const preview = await readBackup(file)
  const restore = await restoreLibrary(file, root, { journal: join(dir, 'journal.json'), freeBytes }).then(
    () => 'restored',
    (err: Error & { reason?: string }) => err.reason ?? err.message
  )
  return { preview, restore }
}

/** The library is as it was, and nothing was left beside it. */
function untouched(): void {
  expect(JSON.parse(readFileSync(join(root, 'library.json'), 'utf8')).books[0].title).toBe('Mine')
  expect(readdirSync(dir).sort()).toEqual(['crafted.zip', 'library'])
}

describe('a crafted backup', () => {
  it('with many entries pointing at the bytes of one book is refused', async () => {
    const book = { name: 'books/0.epub', data: Buffer.alloc(1024 * 1024, 7) }
    const bytes = zip([manifest, library, book], (es) => Array.from({ length: 99 }, (_, i) => ({ ...es[2], name: `books/${i + 1}.epub` })))
    writeFileSync(join(dir, 'crafted.zip'), bytes)
    await expect(ZipReader.open(join(dir, 'crafted.zip'))).rejects.toThrow('entries overlap')
    expect(await attempt(bytes)).toEqual({ preview: { error: 'damaged' }, restore: 'damaged' })
    untouched()
  })

  it('with a deflate bomb as a book is refused (book files are only ever stored as they are)', async () => {
    const zeros = Buffer.alloc(64 * 1024 * 1024)
    const bomb = { name: 'books/bomb.epub', data: deflateRawSync(zeros, { level: 9 }), method: 8, size: zeros.length, crc: crc32(zeros) >>> 0 }
    expect(await attempt(zip([manifest, library, bomb]))).toEqual({ preview: { error: 'damaged' }, restore: 'damaged' })
    untouched()
  })

  it('with two library.json (in any case) is refused: the preview could read one and the restore write the other', async () => {
    const second = { name: 'library.json', data: Buffer.from('{}') }
    expect(await attempt(zip([manifest, library, second]))).toEqual({ preview: { error: 'damaged' }, restore: 'damaged' })
    untouched()
    const other = { name: 'Library.JSON', data: Buffer.from('{}') }
    expect(await attempt(zip([manifest, library, other]))).toEqual({ preview: { error: 'damaged' }, restore: 'damaged' })
    untouched()
  })

  it('with a library.json of the wrong shape is refused', async () => {
    const wrong = { name: 'library.json', data: Buffer.from('[]') }
    expect(await attempt(zip([manifest, wrong]))).toEqual({ preview: { error: 'damaged' }, restore: 'damaged' })
    untouched()
  })

  it('that would not fit on the disk is refused before anything is written', async () => {
    const book = { name: 'books/a.epub', data: Buffer.alloc(2 * 1024 * 1024, 1) }
    const result = await attempt(zip([manifest, library, book]), 32 * 1024 * 1024)
    expect(result).toEqual({ preview: { manifest: expect.objectContaining({ books: 1 }) }, restore: 'diskFull' })
    untouched()
  })

  it('made well is restored', async () => {
    const book = { name: 'books/a.epub', data: Buffer.from('a book') }
    expect((await attempt(zip([manifest, library, book]))).restore).toBe('restored')
    expect(readFileSync(join(root, 'books', 'a.epub'), 'utf8')).toBe('a book')
    expect(existsSync(join(dir, 'journal.json'))).toBe(false)
  })
})
