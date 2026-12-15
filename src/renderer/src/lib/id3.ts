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

function decodeText(bytes: Uint8Array, encoding: number): string {
  let label = 'latin1'
  if (encoding === 1) label = 'utf-16'
  else if (encoding === 2) label = 'utf-16be'
  else if (encoding === 3) label = 'utf-8'
  try {
    return new TextDecoder(label).decode(bytes).replace(/\u0000+$/g, '').split('\u0000')[0].trim()
  } catch {
    return ''
  }
}

/** Index after the NUL terminator for the given text encoding. */
function skipTerminated(b: Uint8Array, start: number, encoding: number): number {
  const wide = encoding === 1 || encoding === 2
  for (let i = start; i < b.length; i += wide ? 2 : 1) {
    if (b[i] === 0 && (!wide || b[i + 1] === 0)) return i + (wide ? 2 : 1)
  }
  return b.length
}

/** How long the ID3 tag at the start of a file is, its header included; 0 when there is none. */
export function id3Length(head: Uint8Array): number {
  return head.length >= 10 && head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33 ? 10 + syncsafe(head, 6) : 0
}

export function readId3(buffer: Uint8Array): Id3Tags | null {
  if (buffer.length < 10 || buffer[0] !== 0x49 || buffer[1] !== 0x44 || buffer[2] !== 0x33) return null // "ID3"
  const version = buffer[3]
  const flags = buffer[5]
  const size = syncsafe(buffer, 6)
  const end = Math.min(buffer.length, 10 + size)
  let pos = 10
  if (flags & 0x40 && version >= 3) {
    // extended header
    const extSize = version === 4 ? syncsafe(buffer, pos) : (buffer[pos] << 24) | (buffer[pos + 1] << 16) | (buffer[pos + 2] << 8) | buffer[pos + 3]
    pos += version === 4 ? extSize : extSize + 4
  }
  const tags: Id3Tags = {}
  const texts: Partial<Record<'title' | 'artist' | 'album', TagText>> = {}
  const idLen = version === 2 ? 3 : 4
  const headerLen = version === 2 ? 6 : 10
  while (pos + headerLen <= end) {
    const id = String.fromCharCode(...buffer.subarray(pos, pos + idLen))
    if (!/^[A-Z0-9]+$/.test(id)) break // padding
    let frameSize: number
    if (version === 2) frameSize = (buffer[pos + 3] << 16) | (buffer[pos + 4] << 8) | buffer[pos + 5]
    else if (version === 4) frameSize = syncsafe(buffer, pos + 4)
    else frameSize = ((buffer[pos + 4] << 24) | (buffer[pos + 5] << 16) | (buffer[pos + 6] << 8) | buffer[pos + 7]) >>> 0
    const body = buffer.subarray(pos + headerLen, Math.min(end, pos + headerLen + frameSize))
    // a picture cut short would be shown half grey: better none
    const whole = pos + headerLen + frameSize <= end
    pos += headerLen + frameSize
    if (!body.length) continue
    const enc = body[0]
    switch (id) {
      case 'TIT2':
      case 'TT2':
        texts.title = { encoding: enc, bytes: body.subarray(1) }
        break
      case 'TPE1':
      case 'TP1':
        texts.artist = { encoding: enc, bytes: body.subarray(1) }
        break
      case 'TALB':
      case 'TAL':
        texts.album = { encoding: enc, bytes: body.subarray(1) }
        break
      case 'APIC': {
        const mimeEnd = body.indexOf(0, 1)
        if (mimeEnd < 0 || !whole) break
        const mime = new TextDecoder('latin1').decode(body.subarray(1, mimeEnd)) || 'image/jpeg'
        const descStart = mimeEnd + 2 // picture type byte
        const dataStart = skipTerminated(body, descStart, enc)
        if (!tags.picture || body[mimeEnd + 1] === 3) tags.picture = { mime, data: body.slice(dataStart) }
        break
      }
      case 'PIC': {
        if (!whole) break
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
    const read = text && (isLatin1(text) ? decodeLatin1(text, all) : decodeText(text.bytes, text.encoding))
    if (read) tags[name] = read
  }
  return tags
}
