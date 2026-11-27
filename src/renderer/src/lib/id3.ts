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
    pos += headerLen + frameSize
    if (!body.length) continue
    const enc = body[0]
    switch (id) {
      case 'TIT2':
      case 'TT2':
        tags.title = decodeText(body.subarray(1), enc)
        break
      case 'TPE1':
      case 'TP1':
        tags.artist = decodeText(body.subarray(1), enc)
        break
      case 'TALB':
      case 'TAL':
        tags.album = decodeText(body.subarray(1), enc)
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
  return tags
}
