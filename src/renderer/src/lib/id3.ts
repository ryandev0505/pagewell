import { decodeText as detectText } from './txt'

/**
 * Minimal ID3v2.2/2.3/2.4 reader for audiobook metadata: title, artist,
 * album and the attached picture. Only the tag at the start of the file is
 * read, so callers can pass just the first few hundred KB.
 */
export interface Id3Tags {
  title?: string
  artist?: string
  album?: string
  picture?: { mime: string; data: Uint8Array }
}

function syncsafe(b: Uint8Array, o: number): number {
  return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f)
}

const uint32 = (b: Uint8Array, o: number): number => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0

/** A tag's text: which encoding it says it is in, and its bytes. */
interface TagText {
  encoding: number
  bytes: Uint8Array
}

const isLatin1 = (text: TagText): boolean => text.encoding === 0 && text.bytes.some((b) => b >= 0x80)

/**
 * Text said to be in Latin-1 that needn't be: older tools on a Chinese Windows write it in
 * GBK or Big5 and say the same. The encoding is told from all of a tag's such texts
 * together, since a title alone is short. '' when they read as no language at all: the
 * book's file name is a better title than that.
 */
function decodeLatin1(text: TagText, all: TagText[]): string {
  const others = all.filter(isLatin1)
  const joined = new Uint8Array(others.flatMap((t) => [...t.bytes.filter((b) => b !== 0), 0x0a]))
  const { encoding } = detectText(joined)
  const bytes = text.bytes.filter((b) => b !== 0)
  if (encoding === 'windows-1252' && bytes.filter((b) => b >= 0x80).length * 2 > bytes.length) return ''
  return new TextDecoder(encoding).decode(bytes).trim()
}

/**
 * How much a string reads as text: each character a title would have, with those of ASCII and
 * kana counted twice, as the other byte order makes Chinese characters of them.
 */
const likeness = (text: string): number =>
  (text.match(/[\u0020-\u024f\u0370-\u05ff\u3000-\u30ff\u4e00-\u9fff\uac00-\ud7af\uff00-\uffef]/g) ?? []).length + (text.match(/[\u0020-\u007e\u3040-\u30ff]/g) ?? []).length

/**
 * UTF-16 in the byte order its mark gives. Without a mark it is big-endian, but there are
 * tools that write it little-endian all the same: taken so when it reads better as text.
 */
function decodeUtf16(bytes: Uint8Array): string {
  const little = (b: Uint8Array): string => new TextDecoder('utf-16le').decode(b)
  const big = (b: Uint8Array): string => new TextDecoder('utf-16be').decode(b)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return little(bytes.subarray(2))
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return big(bytes.subarray(2))
  return likeness(little(bytes)) > likeness(big(bytes)) ? little(bytes) : big(bytes)
}

function decodeText({ encoding, bytes }: TagText): string {
  const wide = encoding === 1 || encoding === 2
  const text = wide ? decodeUtf16(bytes) : new TextDecoder(encoding === 3 ? 'utf-8' : 'latin1').decode(bytes)
  // (a text may hold several values, with a NUL between them)
  return text.split('\0')[0].trim()
}

/** Index after the NUL terminator for the given text encoding. */
function skipTerminated(b: Uint8Array, start: number, encoding: number): number {
  const wide = encoding === 1 || encoding === 2
  for (let i = start; i < b.length; i += wide ? 2 : 1) {
    if (b[i] === 0 && (!wide || b[i + 1] === 0)) return i + (wide ? 2 : 1)
  }
  return b.length
}

/**
 * Undoes unsynchronisation: a 00 put after each FF, so that nothing in the tag looks like
 * the start of sound. Data that still holds what it takes apart was never put through it,
 * whatever its flag says, and is left as it is.
 */
function resynchronised(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length)
  let length = 0
  for (let i = 0; i < bytes.length; i++) {
    out[length++] = bytes[i]
    if (bytes[i] !== 0xff) continue
    if (bytes[i + 1] >= 0xe0) return bytes
    if (bytes[i + 1] === 0) i++
  }
  return out.subarray(0, length)
}

/**
 * What a frame holds, from its flags and its bytes: null when it is compressed or encrypted.
 * ID3v2.3 and 2.4 have the same kinds of flag in other places; what they add (the group a
 * frame is in, its length) stands before the rest.
 */
function frameBody(version: number, flags: number, bytes: Uint8Array): Uint8Array | null {
  if (version === 2) return bytes
  if (version === 3) return flags & 0xc0 ? null : bytes.subarray(flags & 0x20 ? 1 : 0)
  if (flags & 0x0c) return null
  const body = bytes.subarray((flags & 0x40 ? 1 : 0) + (flags & 0x01 ? 4 : 0))
  return flags & 0x02 ? resynchronised(body) : body
}

/** The most bytes of a text that are read: many times what is kept of a title. */
const LONGEST_TEXT = 4096

/** How long the ID3 tag at the start of a file is, its header included; 0 when there is none. */
export function id3Length(head: Uint8Array): number {
  return head.length >= 10 && head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33 ? 10 + syncsafe(head, 6) : 0
}

export function readId3(buffer: Uint8Array): Id3Tags | null {
  if (buffer.length < 10 || buffer[0] !== 0x49 || buffer[1] !== 0x44 || buffer[2] !== 0x33) return null // "ID3"
  const version = buffer[3]
  const flags = buffer[5]
  // (in ID3v2.2 this flag says the whole tag is compressed, in a way that was never settled)
  if (version === 2 && flags & 0x40) return {}
  const unsynchronised = (flags & 0x80) !== 0
  let tag = buffer.subarray(10, id3Length(buffer))
  // (as a whole up to ID3v2.3, frame by frame in 2.4)
  if (unsynchronised && version < 4) tag = resynchronised(tag)
  const end = tag.length
  let pos = 0
  if (flags & 0x40) {
    // extended header
    pos = version === 4 ? syncsafe(tag, 0) : uint32(tag, 0) + 4
  }
  const tags: Id3Tags = {}
  const texts: Partial<Record<'title' | 'artist' | 'album', TagText>> = {}
  const idLen = version === 2 ? 3 : 4
  const headerLen = version === 2 ? 6 : 10
  while (pos + headerLen <= end) {
    const id = String.fromCharCode(...tag.subarray(pos, pos + idLen))
    if (!/^[A-Z0-9]+$/.test(id)) break // padding
    let frameSize: number
    if (version === 2) frameSize = (tag[pos + 3] << 16) | (tag[pos + 4] << 8) | tag[pos + 5]
    else if (version === 4) frameSize = syncsafe(tag, pos + 4)
    else frameSize = uint32(tag, pos + 4)
    const start = pos + headerLen
    pos = start + frameSize
    // cut short, a title would be half a title and a picture half grey: better none
    if (pos > end) break
    const frameFlags = tag[start - 1] | (unsynchronised ? 0x02 : 0)
    const body = frameBody(version, frameFlags, tag.subarray(start, pos))
    if (!body?.length) continue
    const enc = body[0]
    const text = { encoding: enc, bytes: body.subarray(1, 1 + LONGEST_TEXT) }
    switch (id) {
      case 'TIT2':
      case 'TT2':
        texts.title = text
        break
      case 'TPE1':
      case 'TP1':
        texts.artist = text
        break
      case 'TALB':
      case 'TAL':
        texts.album = text
        break
      case 'APIC': {
        const mimeEnd = body.indexOf(0, 1)
        if (mimeEnd < 0) break
        const mime = new TextDecoder('latin1').decode(body.subarray(1, mimeEnd)) || 'image/jpeg'
        const descStart = mimeEnd + 2 // picture type byte
        const dataStart = skipTerminated(body, descStart, enc)
        if (!tags.picture || body[mimeEnd + 1] === 3) tags.picture = { mime, data: body.slice(dataStart) }
        break
      }
      case 'PIC': {
        const format = new TextDecoder('latin1').decode(body.subarray(1, 4)).toLowerCase()
        const dataStart = skipTerminated(body, 5, enc)
        tags.picture = { mime: format === 'png' ? 'image/png' : 'image/jpeg', data: body.slice(dataStart) }
        break
      }
    }
  }
  const all = Object.values(texts)
  for (const name of ['title', 'artist', 'album'] as const) {
    const text = texts[name]
    const read = text && (isLatin1(text) ? decodeLatin1(text, all) : decodeText(text))
    if (read) tags[name] = read
  }
  return tags
}
