import { readFileSync } from 'fs'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { readKindleFile, sniff } from '../src/renderer/src/lib/mobi'
import { EXTENSION_FORMATS } from '../src/shared/types'

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(join(__dirname, '..', 'e2e', 'fixtures', name)))

/** A copy of a MOBI file with its text marked encrypted, as a book sold with DRM is. */
function encrypted(bytes: Uint8Array): Uint8Array {
  const copy = bytes.slice()
  const view = new DataView(copy.buffer)
  view.setUint16(view.getUint32(78) + 12, 2)
  return copy
}

describe('Kindle books', () => {
  it('are MOBI, AZW3, AZW and PRC files', () => {
    for (const ext of ['mobi', 'azw3', 'azw', 'prc']) expect(EXTENSION_FORMATS[ext]).toBe('mobi')
  })

  it('give their title, authors, language and cover from their headers', () => {
    // AZW3 (KF8 only), a .mobi carrying both formats, and an old MOBI
    for (const name of ['alice.azw3', 'alice.mobi', 'alice-old.mobi']) {
      const book = readKindleFile(fixture(name))
      expect(book).toMatchObject({ kind: 'mobi', encrypted: false, title: 'Alice in One File', authors: ['Lewis Carroll'], language: 'en' })
    }
    const azw3 = readKindleFile(fixture('alice.azw3'))
    expect(azw3.kind === 'mobi' && azw3.cover && sniff(azw3.cover)?.type).toBe('image/png')
    const both = readKindleFile(fixture('alice.mobi'))
    expect(both.kind === 'mobi' && both.cover && sniff(both.cover)?.type).toBe('image/jpeg')
    const old = readKindleFile(fixture('alice-old.mobi'))
    expect(old.kind === 'mobi' && old.cover).toBeFalsy()
    expect(readKindleFile(fixture('vertical.azw3'))).toMatchObject({ title: '西遊記（直排本）', authors: ['吳承恩'], language: 'zh' })
  })

  it('tell a book locked by DRM, and still give its title', () => {
    expect(readKindleFile(encrypted(fixture('alice.azw3')))).toMatchObject({ kind: 'mobi', encrypted: true, title: 'Alice in One File' })
  })

  it("tell Amazon's other formats (KFX, Topaz) from files that aren't Kindle books at all", () => {
    const bytes = (head: number[]): Uint8Array => new Uint8Array([...head, ...new Array(100).fill(0)])
    const text = (s: string): number[] => [...s].map((c) => c.charCodeAt(0))
    expect(readKindleFile(bytes(text('CONT')))).toEqual({ kind: 'other-kindle' })
    expect(readKindleFile(bytes([0xea, ...text('DRMION'), 0xee]))).toEqual({ kind: 'other-kindle' })
    expect(readKindleFile(bytes(text('TPZ0')))).toEqual({ kind: 'other-kindle' })
    expect(readKindleFile(fixture('alice.epub'))).toEqual({ kind: 'unknown' })
    expect(readKindleFile(fixture('alice.azw3').slice(0, 80))).toEqual({ kind: 'unknown' })
  })

  it('name a picture or font by its first bytes', () => {
    const bytes = (head: number[] | string): Uint8Array =>
      new Uint8Array(typeof head === 'string' ? [...head].map((c) => c.charCodeAt(0)) : head)
    expect(sniff(bytes([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe('jpg')
    expect(sniff(bytes('\x89PNG\r\n'))?.ext).toBe('png')
    expect(sniff(bytes('GIF89a'))?.ext).toBe('gif')
    expect(sniff(bytes('\x00\x01\x00\x00\x00'))?.type).toBe('font/ttf')
    expect(sniff(bytes('OTTO'))?.type).toBe('font/otf')
    expect(sniff(bytes('wOFF'))?.type).toBe('font/woff')
    expect(sniff(bytes('<svg xmlns'))?.type).toBe('image/svg+xml')
    expect(sniff(bytes('body { }'))).toBeUndefined()
  })
})
