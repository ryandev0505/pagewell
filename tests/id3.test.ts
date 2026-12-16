import { describe, expect, it } from 'vitest'
import { id3Length, readId3 } from '../src/renderer/src/lib/id3'

function frame(id: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(10 + body.length)
  out.set(new TextEncoder().encode(id), 0)
  new DataView(out.buffer).setUint32(4, body.length) // v2.3: plain big-endian size
  out.set(body, 10)
  return out
}

function tag(frames: Uint8Array[]): Uint8Array {
  const size = frames.reduce((n, f) => n + f.length, 0) + 16 // + padding
  const out = new Uint8Array(10 + size)
  out.set([0x49, 0x44, 0x33, 3, 0, 0], 0)
  out.set([(size >> 21) & 0x7f, (size >> 14) & 0x7f, (size >> 7) & 0x7f, size & 0x7f], 6)
  let pos = 10
  for (const f of frames) {
    out.set(f, pos)
    pos += f.length
  }
  return out
}

const syncsafe = (n: number): number[] => [(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]
const joined = (...parts: (Uint8Array | number[])[]): Uint8Array => new Uint8Array(parts.flatMap((p) => [...p]))
const ascii = (s: string): Uint8Array => new TextEncoder().encode(s)

/** A tag of any version, with its flags, from its frames as they are written. */
const tagOf = (version: number, flags: number, ...frames: Uint8Array[]): Uint8Array => {
  const body = joined(...frames)
  return joined(ascii('ID3'), [version, 0, flags], syncsafe(body.length), body)
}
/** A frame of ID3v2.4: its size is the size it is written in, of seven bits a byte. */
const frame24 = (id: string, body: Uint8Array, flags = 0): Uint8Array => joined(ascii(id), syncsafe(body.length), [0, flags], body)
/** A frame of ID3v2.2: three letters and three bytes of size. */
const frame22 = (id: string, body: Uint8Array): Uint8Array => joined(ascii(id), [body.length >> 16, (body.length >> 8) & 0xff, body.length & 0xff], body)

/** What unsynchronisation makes of data: a 00 after each FF that a start of sound, or a 00, would follow. */
const unsynchronised = (bytes: Uint8Array): Uint8Array =>
  new Uint8Array([...bytes].flatMap((b, i) => (b === 0xff && (i + 1 === bytes.length || bytes[i + 1] >= 0xe0 || bytes[i + 1] === 0) ? [b, 0] : [b])))

/** A JPEG's kind of bytes: FF before its markers, and FF 00 inside. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 0xff, 0x00, 3, 0xff, 0xfe, 4, 0xff, 0xd9])
const apic = (type = 3): Uint8Array => joined([0], ascii('image/jpeg'), [0, type], ascii('cover'), [0], JPEG)

const utf8 = (s: string): Uint8Array => new Uint8Array([3, ...new TextEncoder().encode(s)])

describe('readId3', () => {
  it('reads title, artist and cover art from an ID3v2.3 tag', () => {
    const picture = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
    const apic = new Uint8Array([0, ...new TextEncoder().encode('image/jpeg'), 0, 3, ...new TextEncoder().encode('cover'), 0, ...picture])
    const tags = readId3(tag([frame('TIT2', utf8('西遊記 第一回')), frame('TPE1', utf8('吳承恩')), frame('APIC', apic)]))
    expect(tags).toMatchObject({ title: '西遊記 第一回', artist: '吳承恩' })
    expect(tags?.picture?.mime).toBe('image/jpeg')
    expect([...tags!.picture!.data]).toEqual([...picture])
  })

  it('decodes UTF-16 text with a BOM', () => {
    const text = 'Alice'
    const body = new Uint8Array(1 + 2 + text.length * 2)
    body[0] = 1
    body[1] = 0xff
    body[2] = 0xfe
    for (let i = 0; i < text.length; i++) body[3 + i * 2] = text.charCodeAt(i)
    expect(readId3(tag([frame('TIT2', body)]))?.title).toBe('Alice')
  })

  it('reads UTF-16 in the byte order of its mark, and without one in the order it reads as text in', () => {
    const utf16 = (text: string, order: 'big' | 'little', mark: boolean): Uint8Array => {
      const units = [...(mark ? '\ufeff' : ''), ...text].map((c) => c.charCodeAt(0))
      return joined(units.flatMap((u) => (order === 'big' ? [u >> 8, u & 0xff] : [u & 0xff, u >> 8])))
    }
    const title = (encoding: number, bytes: Uint8Array): string | undefined => readId3(tag([frame('TIT2', joined([encoding], bytes))]))?.title
    for (const text of ['Alice', 'the end', '西遊記 第一回', 'Émile Zola', 'Чехов', 'こころ', '三国演义']) {
      for (const encoding of [1, 2]) {
        for (const order of ['big', 'little'] as const) {
          for (const mark of [true, false]) expect(title(encoding, utf16(text, order, mark)), `${text}, ${order}, ${mark}`).toBe(text)
        }
      }
    }
    // a second value after a NUL is left out
    expect(title(1, utf16('One\0Two', 'big', true))).toBe('One')
  })

  it('reads a tag of ID3v2.2', () => {
    const pic = (type: number, data: Uint8Array): Uint8Array => frame22('PIC', joined([0], ascii('JPG'), [type], ascii('c'), [0], data))
    const tags = readId3(tagOf(2, 0, frame22('TT2', utf8('Tale')), frame22('TP1', utf8('Teller')), frame22('TAL', utf8('Album')), pic(3, JPEG)))
    expect(tags).toEqual({ title: 'Tale', artist: 'Teller', album: 'Album', picture: { mime: 'image/jpeg', data: JPEG } })
    // unsynchronised as a whole: its sizes are those of before
    expect(readId3(tagOf(2, 0x80, unsynchronised(joined(pic(3, JPEG), frame22('TT2', utf8('Tale'))))))).toEqual({
      title: 'Tale',
      picture: { mime: 'image/jpeg', data: JPEG }
    })
    // compressed as a whole: not read
    expect(readId3(tagOf(2, 0x40, frame22('TT2', utf8('Tale'))))).toEqual({})
  })

  it('reads an unsynchronised tag of ID3v2.3, and its title after the cover', () => {
    const frames = joined(frame('APIC', apic()), frame('TIT2', joined([1, 0xff, 0xfe], [0x54, 0, 0x61, 0])))
    const written = unsynchronised(frames)
    expect(written.length).toBeGreaterThan(frames.length)
    const tags = readId3(tagOf(3, 0x80, written))
    expect(tags).toEqual({ title: 'Ta', picture: { mime: 'image/jpeg', data: JPEG } })
    // a flag that isn't so: the cover keeps its own FF 00
    expect(readId3(tagOf(3, 0x80, frames))).toEqual(tags)
  })

  it('reads a tag of ID3v2.4, with a cover unsynchronised or behind its length', () => {
    const title = frame24('TIT2', utf8('Tale'))
    const length = syncsafe(apic().length)
    const cover = { mime: 'image/jpeg', data: JPEG }
    expect(readId3(tagOf(4, 0, frame24('APIC', apic()), title))).toEqual({ title: 'Tale', picture: cover })
    expect(readId3(tagOf(4, 0, frame24('APIC', unsynchronised(apic()), 0x02), title))).toEqual({ title: 'Tale', picture: cover })
    expect(readId3(tagOf(4, 0, frame24('APIC', joined(length, unsynchronised(apic())), 0x03), title))).toEqual({ title: 'Tale', picture: cover })
    expect(readId3(tagOf(4, 0, frame24('APIC', joined([7], length, apic()), 0x41), title))).toEqual({ title: 'Tale', picture: cover })
    // the flag of the tag, for all its frames
    expect(readId3(tagOf(4, 0x80, frame24('APIC', unsynchronised(apic())), title))).toEqual({ title: 'Tale', picture: cover })
    // an extended header, whose size counts itself
    expect(readId3(tagOf(4, 0x40, new Uint8Array([0, 0, 0, 6, 1, 0]), title))).toEqual({ title: 'Tale' })
  })

  it('leaves out a frame that is compressed or encrypted, and reads on', () => {
    for (const flags of [0x08, 0x04, 0x09]) {
      expect(readId3(tagOf(4, 0, frame24('TIT2', utf8('garbled'), flags), frame24('TPE1', utf8('Teller'))))).toEqual({ artist: 'Teller' })
    }
    for (const flags of [0x80, 0x40]) {
      const garbled = frame('TIT2', utf8('garbled'))
      garbled[9] = flags
      expect(readId3(tagOf(3, 0, garbled, frame('TPE1', utf8('Teller'))))).toEqual({ artist: 'Teller' })
    }
  })

  it('stops at a frame larger than its tag, and at the end of a tag cut short', () => {
    for (const size of [0x7fffffff, 0xffffffff, 100]) {
      const large = frame('TPE1', utf8('Teller'))
      new DataView(large.buffer).setUint32(4, size)
      expect(readId3(tag([frame('TIT2', utf8('Tale')), large]))).toEqual({ title: 'Tale' })
    }
    const whole = tagOf(4, 0, frame24('TIT2', utf8('Tale')), frame24('APIC', apic(), 0))
    // (the title's frame ends at 25)
    for (let length = 10; length < whole.length; length++) expect(readId3(whole.subarray(0, length)), `${length}`).toEqual(length < 25 ? {} : { title: 'Tale' })
    // an extended header that says it is longer than the tag
    expect(readId3(tagOf(3, 0x40, new Uint8Array([0xff, 0xff, 0xff, 0xf0]), frame('TIT2', utf8('Tale'))))).toEqual({})
  })

  it('reads no more of a text than a title could be', () => {
    const tags = readId3(tag([frame('TIT2', utf8('x'.repeat(2_000_000))), frame('TPE1', new Uint8Array(1_000_000).fill(0xc9).fill(0, 0, 1))]))
    expect(tags!.title!.length).toBeLessThan(5000)
    expect((tags!.artist ?? '').length).toBeLessThan(5000)
  })

  it('reads Chinese written in GBK or Big5 and said to be Latin-1, as older tools do', () => {
    const said = (id: string, bytes: number[]): Uint8Array => frame(id, new Uint8Array([0, ...bytes]))
    // 三国演义 第一回 / 罗贯中 in GBK
    const gbk = readId3(tag([said('TIT2', [0xc8, 0xfd, 0xb9, 0xfa, 0xd1, 0xdd, 0xd2, 0xe5, 0x20, 0xb5, 0xda, 0xd2, 0xbb, 0xbb, 0xd8]), said('TPE1', [0xc2, 0xde, 0xb9, 0xe1, 0xd6, 0xd0])]))
    expect(gbk).toEqual({ title: '三国演义 第一回', artist: '罗贯中' })
    // 我的中國 in Big5
    expect(readId3(tag([said('TIT2', [0xa7, 0xda, 0xaa, 0xba, 0xa4, 0xa4, 0xb0, 0xea])]))?.title).toBe('我的中國')
    // Latin-1 that is so
    expect(readId3(tag([said('TIT2', [0xc9, 0x6d, 0x69, 0x6c, 0x65, 0x20, 0x5a, 0x6f, 0x6c, 0x61]), said('TPE1', [0x43, 0x61, 0x6e, 0xe7, 0xe3, 0x6f])]))).toEqual({ title: 'Émile Zola', artist: 'Canção' })
    // and bytes that are no text in any of them: no title rather than a wrong one
    expect(readId3(tag([said('TIT2', [0x81, 0xff, 0x9f, 0xff, 0x81, 0xff])]))?.title).toBeUndefined()
  })

  it('tells how long the tag is, and leaves out a picture cut short', () => {
    const apic = new Uint8Array([0, ...new TextEncoder().encode('image/jpeg'), 0, 3, 0, ...new Uint8Array(500).fill(7)])
    const whole = tag([frame('TIT2', utf8('Tale')), frame('APIC', apic)])
    expect(id3Length(whole.subarray(0, 10))).toBe(whole.length)
    expect(id3Length(new Uint8Array(20))).toBe(0)
    expect(readId3(whole)?.picture?.data).toHaveLength(500)
    expect(readId3(whole.subarray(0, 200))).toEqual({ title: 'Tale' })
  })

  it('returns null without an ID3 header', () => {
    expect(readId3(new Uint8Array([0xff, 0xfb, 0x90, 0x00, 0, 0, 0, 0, 0, 0]))).toBeNull()
  })
})
