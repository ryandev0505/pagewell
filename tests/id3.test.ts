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
