import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { writeZip, ZipReader, type ZipReadOptions } from '../src/main/zip'

let dir = ''
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-zip-'))
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

async function reading<T>(path: string, options: ZipReadOptions, use: (zip: ZipReader) => T | Promise<T>): Promise<T> {
  const zip = await ZipReader.open(path, options)
  try {
    return await use(zip)
  } finally {
    await zip.close()
  }
}

describe('a zip from anywhere', () => {
  it('is refused with more entries, or a larger directory, than the reader asks for', async () => {
    const path = join(dir, 'three.zip')
    await writeZip(path, ['a', 'b', 'c'].map((name) => ({ name, data: Buffer.from(name) })))
    expect(await reading(path, { maxEntries: 3 }, (zip) => zip.entries.length)).toBe(3)
    await expect(ZipReader.open(path, { maxEntries: 2 })).rejects.toThrow('Too many files')
    await expect(ZipReader.open(path, { maxDirectory: 100 })).rejects.toThrow('Too many files')
  })

  it('may hold names that differ only in case, when the reader allows it', async () => {
    const path = join(dir, 'case.zip')
    await writeZip(path, ['1.JPG', '1.jpg'].map((name) => ({ name, data: Buffer.from(name) })))
    await expect(ZipReader.open(path)).rejects.toThrow('two entries named')
    expect(await reading(path, { sameNames: true }, (zip) => zip.entries.map((e) => e.name))).toEqual(['1.JPG', '1.jpg'])
  })

  it('gives the start of an entry, and inflates no more than that', async () => {
    // a kilobyte of this, deflated, inflates to a megabyte
    const path = join(dir, 'zeros.zip')
    await writeZip(path, [{ name: 'zeros', data: Buffer.alloc(50 * 1024 * 1024) }])
    await reading(path, {}, async (zip) => {
      const [entry] = zip.entries
      expect(entry.method).toBe(8)
      const head = await zip.head(entry, 1024)
      expect(head.length).toBe(1024)
      // (what it is cut from: a chunk or two, not the megabyte)
      expect(head.buffer.byteLength).toBeLessThanOrEqual(16 * 1024)
      // nor more than the entry says it holds
      entry.size = 10
      expect((await zip.head(entry, 1024)).length).toBe(10)
    })
  })

  it('gives the start of an entry stored as it is, and nothing of one that does not inflate', async () => {
    const path = join(dir, 'stored.zip')
    const random = Buffer.from(Array.from({ length: 200 }, (_, i) => (i * 97 + 13) % 251))
    await writeZip(path, [{ name: 'a', data: random }])
    await reading(path, {}, async (zip) => {
      const [entry] = zip.entries
      expect(entry.method).toBe(0)
      expect((await zip.head(entry, 20)).equals(random.subarray(0, 20))).toBe(true)
      expect((await zip.head(entry, 1000)).length).toBe(200)
      entry.method = 99
      expect((await zip.head(entry, 20)).length).toBe(0)
    })
  })

  it('has an entry inflated no further than the size it gives', async () => {
    const path = join(dir, 'bomb.zip')
    await writeZip(path, [{ name: 'bomb', data: Buffer.alloc(50 * 1024 * 1024) }])
    const bytes = readFileSync(path)
    // the size in the directory: it says it holds 1,000 bytes
    bytes.writeUInt32LE(1000, bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 24)
    writeFileSync(path, bytes)
    await reading(path, {}, (zip) => expect(zip.read(zip.entries[0])).rejects.toThrow('larger than 1000 bytes'))
  })
})
