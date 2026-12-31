// A small zip writer and reader for library backups. Book files are stored as they are
// (they are compressed already) and streamed, so a backup of many gigabytes never sits in
// memory; JSON is deflated. ZIP64 records are written when a file or the archive passes
// 4 GB, so File Explorer and other tools open any backup.
import { createReadStream, createWriteStream } from 'fs'
import { open, writeFile, type FileHandle } from 'fs/promises'
import { pipeline } from 'stream/promises'
import { constants as zlibConstants, crc32, createInflateRaw, deflateRawSync, inflateRawSync } from 'zlib'

/** A file to put in a zip: its bytes, or a file on disk streamed in. */
export interface ZipSource {
  /** the path inside the zip, with forward slashes */
  name: string
  data?: Buffer
  file?: string
}

export interface ZipEntry {
  name: string
  method: number
  /** general purpose flags: bit 0 is set for an encrypted entry */
  flags: number
  /** the name is UTF-8 text; false when it was read byte for byte (see entryName) */
  utf8Name: boolean
  crc: number
  compressedSize: number
  size: number
  headerOffset: number
}

/** How strictly a zip is read. Backups take the defaults; a comic from anywhere is capped lower. */
export interface ZipReadOptions {
  /** the most entries the zip may have */
  maxEntries?: number
  /** the largest its central directory may be, in bytes */
  maxDirectory?: number
  /** two entries whose names differ only in case are taken (nothing is written under them) */
  sameNames?: boolean
}

/** general purpose flag: the entry is encrypted */
export const ENCRYPTED = 0x0001

/** A zip that can't be read: not a zip, damaged, or in a form these backups never use. */
export class ZipError extends Error {}

const MAX16 = 0xffff
const MAX32 = 0xffffffff
const LOCAL_HEADER = 0x04034b50
const CENTRAL_HEADER = 0x02014b50
const END = 0x06054b50
const ZIP64_END = 0x06064b50
const ZIP64_LOCATOR = 0x07064b50
/** general purpose flag: the names are UTF-8 (Chinese file names stay readable) */
const UTF8_NAMES = 0x0800

function dosTime(date: Date): { time: number; date: number } {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  }
}

/** The ZIP64 extra field holding the given 8-byte values. */
function zip64Extra(values: number[]): Buffer {
  const b = Buffer.alloc(4 + 8 * values.length)
  b.writeUInt16LE(0x0001, 0)
  b.writeUInt16LE(8 * values.length, 2)
  values.forEach((v, i) => b.writeBigUInt64LE(BigInt(v), 4 + 8 * i))
  return b
}

interface Written {
  name: Buffer
  crc: number
  method: number
  compressedSize: number
  size: number
  offset: number
}

/**
 * Writes a zip of the sources and returns its size. `zip64` writes the ZIP64 records even
 * for a small archive (tests use it; past 4 GB they are written anyway). `date`: what every
 * file in it is dated, today if not given.
 */
export async function writeZip(path: string, sources: Iterable<ZipSource>, options: { zip64?: boolean; date?: Date } = {}): Promise<number> {
  const handle = await open(path, 'w')
  let pos = 0
  const write = async (buf: Buffer): Promise<void> => {
    await handle.write(buf, 0, buf.length, pos)
    pos += buf.length
  }
  const now = dosTime(options.date ?? new Date())
  const written: Written[] = []
  try {
    for (const source of sources) {
      const name = Buffer.from(source.name, 'utf8')
      const offset = pos
      let crc = 0
      let method = 0
      let body: Buffer | null = null
      let size: number
      if (source.data) {
        size = source.data.length
        crc = crc32(source.data) >>> 0
        const deflated = deflateRawSync(source.data)
        body = deflated.length < size ? deflated : source.data
        method = body === deflated ? 8 : 0
      } else {
        const file = await open(source.file!, 'r')
        try {
          size = (await file.stat()).size
        } finally {
          await file.close()
        }
      }
      const compressedSize = body ? body.length : size
      const zip64 = !!options.zip64 || size >= MAX32 || compressedSize >= MAX32
      const extra = zip64 ? zip64Extra([size, compressedSize]) : Buffer.alloc(0)
      const header = Buffer.alloc(30)
      header.writeUInt32LE(LOCAL_HEADER, 0)
      header.writeUInt16LE(zip64 ? 45 : 20, 4)
      header.writeUInt16LE(UTF8_NAMES, 6)
      header.writeUInt16LE(method, 8)
      header.writeUInt16LE(now.time, 10)
      header.writeUInt16LE(now.date, 12)
      // a streamed file's CRC is written here once it has been read
      header.writeUInt32LE(crc, 14)
      header.writeUInt32LE(zip64 ? MAX32 : compressedSize, 18)
      header.writeUInt32LE(zip64 ? MAX32 : size, 22)
      header.writeUInt16LE(name.length, 26)
      header.writeUInt16LE(extra.length, 28)
      await write(Buffer.concat([header, name, extra]))
      if (body) {
        await write(body)
      } else {
        let read = 0
        for await (const chunk of createReadStream(source.file!, { highWaterMark: 1 << 20 })) {
          const buf = chunk as Buffer
          crc = crc32(buf, crc) >>> 0
          read += buf.length
          await write(buf)
        }
        if (read !== size) throw new ZipError(`${source.file} changed while it was being copied`)
        const value = Buffer.alloc(4)
        value.writeUInt32LE(crc, 0)
        await handle.write(value, 0, 4, offset + 14)
      }
      written.push({ name, crc, method, compressedSize, size, offset })
    }

    const directoryAt = pos
    for (const w of written) {
      const big = { size: !!options.zip64 || w.size >= MAX32, compressed: !!options.zip64 || w.compressedSize >= MAX32, offset: !!options.zip64 || w.offset >= MAX32 }
      const values = [...(big.size ? [w.size] : []), ...(big.compressed ? [w.compressedSize] : []), ...(big.offset ? [w.offset] : [])]
      const extra = values.length ? zip64Extra(values) : Buffer.alloc(0)
      const version = values.length ? 45 : 20
      const entry = Buffer.alloc(46)
      entry.writeUInt32LE(CENTRAL_HEADER, 0)
      entry.writeUInt16LE(version, 4)
      entry.writeUInt16LE(version, 6)
      entry.writeUInt16LE(UTF8_NAMES, 8)
      entry.writeUInt16LE(w.method, 10)
      entry.writeUInt16LE(now.time, 12)
      entry.writeUInt16LE(now.date, 14)
      entry.writeUInt32LE(w.crc, 16)
      entry.writeUInt32LE(big.compressed ? MAX32 : w.compressedSize, 20)
      entry.writeUInt32LE(big.size ? MAX32 : w.size, 24)
      entry.writeUInt16LE(w.name.length, 28)
      entry.writeUInt16LE(extra.length, 30)
      entry.writeUInt32LE(big.offset ? MAX32 : w.offset, 42)
      await write(Buffer.concat([entry, w.name, extra]))
    }
    const directorySize = pos - directoryAt
    const count = written.length
    const zip64End = !!options.zip64 || count >= MAX16 || directoryAt >= MAX32 || directorySize >= MAX32
    if (zip64End) {
      const recordAt = pos
      const record = Buffer.alloc(56)
      record.writeUInt32LE(ZIP64_END, 0)
      record.writeBigUInt64LE(44n, 4)
      record.writeUInt16LE(45, 12)
      record.writeUInt16LE(45, 14)
      record.writeBigUInt64LE(BigInt(count), 24)
      record.writeBigUInt64LE(BigInt(count), 32)
      record.writeBigUInt64LE(BigInt(directorySize), 40)
      record.writeBigUInt64LE(BigInt(directoryAt), 48)
      const locator = Buffer.alloc(20)
      locator.writeUInt32LE(ZIP64_LOCATOR, 0)
      locator.writeBigUInt64LE(BigInt(recordAt), 8)
      locator.writeUInt32LE(1, 16)
      await write(Buffer.concat([record, locator]))
    }
    const end = Buffer.alloc(22)
    end.writeUInt32LE(END, 0)
    end.writeUInt16LE(zip64End ? MAX16 : count, 8)
    end.writeUInt16LE(zip64End ? MAX16 : count, 10)
    end.writeUInt32LE(zip64End ? MAX32 : directorySize, 12)
    end.writeUInt32LE(zip64End ? MAX32 : directoryAt, 16)
    await write(end)
    return pos
  } finally {
    await handle.close()
  }
}

/** Deflated bytes inflated to at most `max` bytes; more than that is a damaged entry. */
function inflate(raw: Buffer, max: number, name: string): Buffer {
  try {
    return inflateRawSync(raw, { maxOutputLength: max })
  } catch (err) {
    throw new ZipError(`${name} is damaged: ${(err as Error).message}`)
  }
}

/**
 * The first `want` bytes that deflated data (or the start of it) inflates to. It is inflated
 * a chunk at a time and no further than that: deflate can grow a thousandfold, so a few
 * kilobytes read for a picture's header could otherwise cost megabytes in every entry.
 */
async function inflateStart(raw: Buffer, want: number): Promise<Buffer> {
  // (cut short, the data ends in the middle of its stream, which is no error here)
  const inflater = createInflateRaw({ finishFlush: zlibConstants.Z_SYNC_FLUSH, chunkSize: Math.min(Math.max(want, 64), 16 * 1024) })
  const chunks: Buffer[] = []
  let size = 0
  inflater.end(raw)
  try {
    for await (const chunk of inflater as AsyncIterable<Buffer>) {
      chunks.push(chunk)
      size += chunk.length
      if (size >= want) break
    }
  } catch {
    // damaged from here on: what came before it may be all that is needed
  }
  return Buffer.concat(chunks).subarray(0, want)
}

/** The most entries and the largest central directory a backup is read with. */
const MAX_ENTRIES = 1_000_000
const MAX_DIRECTORY = 256 * 1024 * 1024

const STRICT_UTF8 = new TextDecoder('utf-8', { fatal: true })

/**
 * An entry's name. Zips made on Windows without the UTF-8 flag name their files in the
 * system's code page (Big5 in Taiwan), which can't be told from here: such a name is read
 * byte for byte (latin1), so two names stay two names. The flag isn't asked: some tools set it
 * on names that aren't UTF-8.
 */
function entryName(bytes: Buffer): { name: string; utf8Name: boolean } {
  try {
    return { name: STRICT_UTF8.decode(bytes), utf8Name: true }
  } catch {
    return { name: bytes.toString('latin1'), utf8Name: false }
  }
}

/** Reads the entries of a zip and the bytes of each. */
export class ZipReader {
  private constructor(
    private readonly path: string,
    private readonly handle: FileHandle,
    readonly entries: ZipEntry[],
    /** where each entry's bytes start, past its local header */
    private readonly starts: Map<ZipEntry, number>
  ) {}

  static async open(path: string, options: ZipReadOptions = {}): Promise<ZipReader> {
    const maxEntries = options.maxEntries ?? MAX_ENTRIES
    const maxDirectory = options.maxDirectory ?? MAX_DIRECTORY
    const handle = await open(path, 'r')
    try {
      const fileSize = (await handle.stat()).size
      const tailSize = Math.min(fileSize, 22 + MAX16)
      const tail = Buffer.alloc(tailSize)
      await handle.read(tail, 0, tailSize, fileSize - tailSize)
      let end = -1
      for (let i = tailSize - 22; i >= 0; i--) {
        if (tail.readUInt32LE(i) === END) {
          end = i
          break
        }
      }
      if (end < 0) throw new ZipError('Not a zip')
      let count = tail.readUInt16LE(end + 10)
      let directorySize = tail.readUInt32LE(end + 12)
      let directoryAt = tail.readUInt32LE(end + 16)
      if (count === MAX16 || directorySize === MAX32 || directoryAt === MAX32) {
        const locator = end - 20
        if (locator < 0 || tail.readUInt32LE(locator) !== ZIP64_LOCATOR) throw new ZipError('Damaged zip')
        const record = Buffer.alloc(56)
        await handle.read(record, 0, 56, Number(tail.readBigUInt64LE(locator + 8)))
        if (record.readUInt32LE(0) !== ZIP64_END) throw new ZipError('Damaged zip')
        count = Number(record.readBigUInt64LE(32))
        directorySize = Number(record.readBigUInt64LE(40))
        directoryAt = Number(record.readBigUInt64LE(48))
      }
      if (count > maxEntries || directorySize > maxDirectory) throw new ZipError('Too many files in the zip')
      if (directoryAt + directorySize > fileSize) throw new ZipError('Damaged zip')
      const directory = Buffer.alloc(directorySize)
      await handle.read(directory, 0, directorySize, directoryAt)
      const entries: ZipEntry[] = []
      let p = 0
      for (let i = 0; i < count; i++) {
        if (p + 46 > directory.length || directory.readUInt32LE(p) !== CENTRAL_HEADER) throw new ZipError('Damaged zip')
        const nameLength = directory.readUInt16LE(p + 28)
        const extraLength = directory.readUInt16LE(p + 30)
        const commentLength = directory.readUInt16LE(p + 32)
        const flags = directory.readUInt16LE(p + 8)
        const entry: ZipEntry = {
          ...entryName(directory.subarray(p + 46, p + 46 + nameLength)),
          method: directory.readUInt16LE(p + 10),
          flags,
          crc: directory.readUInt32LE(p + 16),
          compressedSize: directory.readUInt32LE(p + 20),
          size: directory.readUInt32LE(p + 24),
          headerOffset: directory.readUInt32LE(p + 42)
        }
        const extra = directory.subarray(p + 46 + nameLength, p + 46 + nameLength + extraLength)
        for (let e = 0; e + 4 <= extra.length; e += 4 + extra.readUInt16LE(e + 2)) {
          if (extra.readUInt16LE(e) !== 0x0001) continue
          let q = e + 4
          const next = (): number => {
            const v = Number(extra.readBigUInt64LE(q))
            q += 8
            return v
          }
          if (entry.size === MAX32) entry.size = next()
          if (entry.compressedSize === MAX32) entry.compressedSize = next()
          if (entry.headerOffset === MAX32) entry.headerOffset = next()
        }
        if (entry.headerOffset + entry.compressedSize > fileSize) throw new ZipError('Damaged zip')
        entries.push(entry)
        p += 46 + nameLength + extraLength + commentLength
      }
      // two entries of one name (Windows names ignore case): which one wins would be up to chance
      const names = new Set<string>()
      for (const entry of options.sameNames ? [] : entries) {
        const name = entry.name.toLowerCase()
        if (names.has(name)) throw new ZipError(`Damaged zip: two entries named ${entry.name}`)
        names.add(name)
      }
      // every entry's bytes in a place of its own, before the directory: a crafted zip could
      // otherwise point many entries at one file's bytes, and write them out many times over
      const dataAt = new Map<ZipEntry, number>()
      const header = Buffer.alloc(30)
      for (const entry of entries) {
        await handle.read(header, 0, 30, entry.headerOffset)
        if (header.readUInt32LE(0) !== LOCAL_HEADER) throw new ZipError('Damaged zip')
        dataAt.set(entry, entry.headerOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28))
      }
      const byPlace = [...entries].sort((a, b) => a.headerOffset - b.headerOffset)
      byPlace.forEach((entry, i) => {
        const end = dataAt.get(entry)! + entry.compressedSize
        const next = i + 1 < byPlace.length ? byPlace[i + 1].headerOffset : directoryAt
        if (end > next) throw new ZipError('Damaged zip: entries overlap')
      })
      return new ZipReader(path, handle, entries, dataAt)
    } catch (err) {
      await handle.close()
      throw err
    }
  }

  find(name: string): ZipEntry | undefined {
    return this.entries.find((e) => e.name === name)
  }

  /** Where an entry's bytes start, past its local header. */
  private async dataAt(entry: ZipEntry): Promise<number> {
    const at = this.starts.get(entry)
    if (at === undefined) throw new ZipError(`${entry.name} is not in this zip`)
    return at
  }

  /** A small entry's bytes, checked; never more than `limit` bytes (a zip bomb stops there). */
  async read(entry: ZipEntry, limit = 256 * 1024 * 1024): Promise<Buffer> {
    if (entry.size > limit || entry.compressedSize > limit) throw new ZipError(`${entry.name} is too large`)
    const raw = Buffer.alloc(entry.compressedSize)
    await this.handle.read(raw, 0, raw.length, await this.dataAt(entry))
    let data: Buffer
    if (entry.method === 0) data = raw
    // (never more than the entry says it holds: a bomb stops at its own claim)
    else if (entry.method === 8) data = inflate(raw, Math.max(1, entry.size), entry.name)
    else throw new ZipError(`${entry.name} is compressed in a way backups never are`)
    if (data.length !== entry.size || crc32(data) >>> 0 !== entry.crc) throw new ZipError(`${entry.name} is damaged`)
    return data
  }

  /**
   * The first bytes of an entry, unchecked (a picture's header, to read its size): at most
   * `bytes` of them and never more than the entry says it holds, fewer when its start
   * doesn't inflate. Nothing past them is inflated (see inflateStart).
   */
  async head(entry: ZipEntry, bytes: number): Promise<Buffer> {
    const want = Math.min(bytes, entry.size)
    if (want <= 0 || (entry.method !== 0 && entry.method !== 8)) return Buffer.alloc(0)
    const raw = Buffer.alloc(Math.min(bytes, entry.compressedSize))
    await this.handle.read(raw, 0, raw.length, await this.dataAt(entry))
    return entry.method === 0 ? raw.subarray(0, want) : inflateStart(raw, want)
  }

  /** Writes an entry to a file, streaming it (a book can be large), and checks it. */
  async extract(entry: ZipEntry, to: string): Promise<void> {
    if (entry.method !== 0 && entry.method !== 8) throw new ZipError(`${entry.name} is compressed in a way backups never are`)
    const at = await this.dataAt(entry)
    if (entry.compressedSize === 0) {
      if (entry.size !== 0) throw new ZipError(`${entry.name} is damaged`)
      await writeFile(to, '')
      return
    }
    let crc = 0
    let size = 0
    const check = async function* (source: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
      for await (const chunk of source) {
        crc = crc32(chunk, crc) >>> 0
        size += chunk.length
        if (size > entry.size) throw new ZipError(`${entry.name} is damaged`)
        yield chunk
      }
    }
    const input = createReadStream(this.path, { start: at, end: at + entry.compressedSize - 1 })
    if (entry.method === 8) await pipeline(input, createInflateRaw(), check, createWriteStream(to))
    else await pipeline(input, check, createWriteStream(to))
    if (size !== entry.size || crc !== entry.crc) throw new ZipError(`${entry.name} is damaged`)
  }

  async close(): Promise<void> {
    await this.handle.close()
  }
}
