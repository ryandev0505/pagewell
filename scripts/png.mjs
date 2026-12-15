// Draws small pictures for the test fixtures (make-comics.mjs, make-fb2.mjs,
// make-tagged-mp3.mjs): an RGB PNG from a function of each pixel, and the shapes their
// pictures are made of.
import { crc32, deflateSync } from 'zlib'

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 'ascii')
  data.copy(out, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)) >>> 0, 8 + data.length)
  return out
}

/** An RGB PNG, each pixel from colour(x, y) as [r, g, b]. */
export function png(width, height, colour) {
  const raw = Buffer.alloc(height * (1 + width * 3))
  for (let y = 0; y < height; y++) {
    const row = y * (1 + width * 3)
    for (let x = 0; x < width; x++) raw.set(colour(x, y), row + 1 + x * 3)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

// digits five dots wide and seven high
const DIGITS = [
  '01110 10001 10011 10101 11001 10001 01110',
  '00100 01100 00100 00100 00100 00100 01110',
  '01110 10001 00001 00110 01000 10000 11111',
  '11111 00010 00100 00010 00001 10001 01110',
  '00010 00110 01010 10010 11111 00010 00010',
  '11111 10000 11110 00001 00001 10001 01110',
  '00110 01000 10000 11110 10001 10001 01110',
  '11111 00001 00010 00100 01000 01000 01000',
  '01110 10001 10001 01110 10001 10001 01110',
  '01110 10001 10001 01111 00001 00010 01100'
].map((d) => d.split(' '))

/** Whether (x, y) is ink of a number centred on (cx, cy), its dots `dot` pixels wide. */
export function inNumber(n, cx, cy, dot, x, y) {
  const digits = [...String(n)]
  const left = cx - ((digits.length * 6 - 1) * dot) / 2
  const column = Math.floor((x - left) / dot)
  const row = Math.floor((y - (cy - 3.5 * dot)) / dot)
  if (column < 0 || row < 0 || row > 6) return false
  return DIGITS[digits[Math.floor(column / 6)]]?.[row][column % 6] === '1'
}
