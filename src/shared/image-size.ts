// The size of a picture from the first bytes of its file, without decoding it: a comic's
// pages are laid out before any of them is loaded, and a cover is decoded only when it is
// no larger than a page may be. The bytes come from a file anyone could
// have made, so every read is checked against their length.

export interface ImageSize {
  width: number
  height: number
}

/** The largest side a page may have. */
const LARGEST_SIDE = 100_000
/**
 * The largest area a page may have: 100 million pixels, four bytes each once decoded. A
 * webtoon's strip of 1,600 × 40,000 has 64 million; a few bytes of header can claim any.
 */
export const LARGEST_AREA = 100_000_000

/** Whether a picture says it is larger than a page may be: it is not given to the decoder. */
export const isOversized = ({ width, height }: ImageSize): boolean =>
  width > LARGEST_SIDE || height > LARGEST_SIDE || width * height > LARGEST_AREA

const ascii = (b: Uint8Array, start: number, end: number): string => String.fromCharCode(...b.subarray(start, end))

function sized(width: number, height: number): ImageSize | undefined {
  return width > 0 && height > 0 ? { width, height } : undefined
}

/** JPEG's start-of-frame markers, which carry the size (all but DHT C4, JPG C8 and DAC CC). */
const isFrame = (marker: number): boolean => marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc

/** The orientation an EXIF segment gives (1–8), if it gives one. */
function exifOrientation(segment: Uint8Array): number | undefined {
  if (segment.length < 14 || ascii(segment, 0, 4) !== 'Exif' || segment[4] !== 0 || segment[5] !== 0) return undefined
  const tiff = segment.subarray(6)
  const order = ascii(tiff, 0, 2)
  if (order !== 'II' && order !== 'MM') return undefined
  const little = order === 'II'
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  const ifd = view.getUint32(4, little)
  if (ifd + 2 > tiff.length) return undefined
  const count = view.getUint16(ifd, little)
  for (let i = 0; i < count; i++) {
    const at = ifd + 2 + i * 12
    if (at + 12 > tiff.length) return undefined
    if (view.getUint16(at, little) !== 0x0112) continue
    const value = view.getUint16(at + 8, little)
    return value >= 1 && value <= 8 ? value : undefined
  }
  return undefined
}

function jpegSize(b: Uint8Array): ImageSize | undefined {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let orientation = 1
  let i = 2
  for (;;) {
    // as libjpeg finds the next marker: stray bytes before it are passed over, and it may be
    // padded with any number of 0xff
    while (i < b.length && b[i] !== 0xff) i++
    while (i < b.length && b[i] === 0xff) i++
    // (its name, and the length after it)
    if (i + 3 > b.length) return undefined
    const marker = b[i++]
    // no marker, or one that stands alone, without a length
    if (marker <= 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue
    // the image data, or its end, before any frame: no size to be had
    if (marker === 0xd9 || marker === 0xda) return undefined
    const length = view.getUint16(i)
    if (length < 2) return undefined
    if (isFrame(marker)) {
      if (i + 7 > b.length) return undefined
      const height = view.getUint16(i + 3)
      const width = view.getUint16(i + 5)
      // turned a quarter by its EXIF orientation (5–8): Chromium shows it turned
      return orientation >= 5 ? sized(height, width) : sized(width, height)
    }
    if (marker === 0xe1 && i + length <= b.length) orientation = exifOrientation(b.subarray(i + 2, i + length)) ?? orientation
    i += length
  }
}

function webpSize(b: Uint8Array): ImageSize | undefined {
  if (b.length < 30) return undefined
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const chunk = ascii(b, 12, 16)
  // lossy: the key frame's start code, then 14-bit width and height
  if (chunk === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) {
    return sized(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff)
  }
  // lossless: a signature byte, then 14 bits each of width - 1 and height - 1
  if (chunk === 'VP8L' && b[20] === 0x2f) {
    const bits = view.getUint32(21, true)
    return sized((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1)
  }
  // extended: 24 bits each of canvas width - 1 and height - 1
  if (chunk === 'VP8X') {
    const width = 1 + (b[24] | (b[25] << 8) | (b[26] << 16))
    const height = 1 + (b[27] | (b[28] << 8) | (b[29] << 16))
    return sized(width, height)
  }
  return undefined
}

/**
 * A GIF's size: its screen's, or as far as its first frame reaches when that is further
 * (browsers widen the screen to it, so a small screen must not hide a vast frame).
 */
function gifSize(b: Uint8Array): ImageSize | undefined {
  if (b.length < 13) return undefined
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  // past the header and the colours of the whole picture
  let i = 13 + (b[10] & 0x80 ? 3 << ((b[10] & 7) + 1) : 0)
  while (i + 10 <= b.length) {
    if (b[i] === 0x2c) {
      const right = view.getUint16(i + 1, true) + view.getUint16(i + 5, true)
      const bottom = view.getUint16(i + 3, true) + view.getUint16(i + 7, true)
      return sized(Math.max(view.getUint16(6, true), right), Math.max(view.getUint16(8, true), bottom))
    }
    // an extension (a comment, the time a frame is shown): its blocks, up to an empty one
    if (b[i] !== 0x21) return undefined
    i += 2
    while (i < b.length && b[i] !== 0) i += b[i] + 1
    i++
  }
  return undefined
}

function bmpSize(b: Uint8Array): ImageSize | undefined {
  if (b.length < 26) return undefined
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  // the first kind of header, of 12 bytes, has 16-bit sides
  if (view.getUint32(14, true) === 12) return sized(view.getUint16(18, true), view.getUint16(20, true))
  // (a negative height: its rows run from the top down)
  return sized(Math.abs(view.getInt32(18, true)), Math.abs(view.getInt32(22, true)))
}

/**
 * The size a picture is shown at (a JPEG turned by its EXIF orientation as Chromium turns
 * it): JPEG, PNG, GIF, WebP and BMP. Undefined for another kind, or when the bytes given end
 * before the size (a JPEG with a large preview in front).
 */
export function imageSize(b: Uint8Array): ImageSize | undefined {
  if (b.length < 10) return undefined
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b[0] === 0xff && b[1] === 0xd8) return jpegSize(b)
  if (b.length >= 24 && b[0] === 0x89 && ascii(b, 1, 4) === 'PNG' && ascii(b, 12, 16) === 'IHDR') {
    return sized(view.getUint32(16), view.getUint32(20))
  }
  if (ascii(b, 0, 4) === 'GIF8') return gifSize(b)
  if (ascii(b, 0, 4) === 'RIFF' && b.length >= 16 && ascii(b, 8, 12) === 'WEBP') return webpSize(b)
  if (ascii(b, 0, 2) === 'BM') return bmpSize(b)
  return undefined
}

/**
 * The media type of a picture from its first bytes, for the pictures a comic is made of. Not
 * AVIF: its boxes can give one size and the video frame in it another, so its header can't
 * say how large it is to decode.
 */
export function imageType(b: Uint8Array): string | undefined {
  if (b.length < 12) return undefined
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b[0] === 0x89 && ascii(b, 1, 4) === 'PNG') return 'image/png'
  if (ascii(b, 0, 4) === 'GIF8') return 'image/gif'
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return 'image/webp'
  if (ascii(b, 0, 2) === 'BM') return 'image/bmp'
  return undefined
}
