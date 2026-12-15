// Writes e2e/fixtures/tagged-audiobook.mp3: six seconds of a tone as an audiobook with tags,
// as MP3 tools write them: an ID3v2.3 tag with the title and the artist in UTF-16 and a cover
// picture. The MP3 is written here bit by bit: in every frame one line of the spectrum sounds.
// Run with: node scripts/make-tagged-mp3.mjs
import { writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { png } from './png.mjs'

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'e2e', 'fixtures', 'tagged-audiobook.mp3')

// ------------------------------------------------------------------ the sound

const bits = []
const put = (value, count) => {
  for (let i = count - 1; i >= 0; i--) bits.push((value >> i) & 1)
}
// the frame's side information: where its data starts, then for each of its two granules…
put(0, 9 + 5 + 4)
for (let granule = 0; granule < 2; granule++) {
  put(8, 12) // bits of data
  put(6, 9) // pairs of lines that have values
  put(200, 8) // loudness
  put(0, 4 + 1)
  put(1, 5), put(1, 5), put(1, 5) // the Huffman table of each region
  put(0, 4 + 3 + 1 + 1 + 1)
}
// …and the data: five pairs of silent lines, then one line of value 1 (about 400 Hz)
for (let granule = 0; granule < 2; granule++) put(0b11111_01_0, 8)
// MPEG-1 Layer III, 32 kbit/s, 44.1 kHz, one channel: 104 bytes a frame
const frame = Buffer.alloc(104)
frame.set([0xff, 0xfb, 0x10, 0xc0])
bits.forEach((bit, i) => (frame[4 + (i >> 3)] |= bit << (7 - (i & 7))))
const sound = Buffer.concat(Array(Math.round((6 * 44_100) / 1152)).fill(frame))

// ------------------------------------------------------------------ the tag

const utf16 = (text) => Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(text, 'utf16le')])
const tagFrame = (id, body) => {
  const head = Buffer.alloc(10)
  head.write(id, 0, 'latin1')
  head.writeUInt32BE(body.length, 4)
  return Buffer.concat([head, body])
}
// a square cover: a moon over the sea
const cover = png(300, 300, (x, y) => {
  if (Math.hypot(x - 190, y - 100) < 46) return [250, 240, 210]
  if (y > 190) return (x + 3 * y) % 40 < 20 ? [30, 62, 92] : [38, 74, 106]
  return [22, 34, 62]
})
const frames = Buffer.concat([
  tagFrame('TIT2', utf16('海上的月亮')),
  tagFrame('TPE1', utf16('林小頁')),
  tagFrame('APIC', Buffer.concat([Buffer.from('\0image/png\0\x03\0', 'latin1'), cover]))
])
const size = frames.length
const head = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, (size >> 21) & 127, (size >> 14) & 127, (size >> 7) & 127, size & 127])

const mp3 = Buffer.concat([head, frames, sound])
writeFileSync(out, mp3)
console.log(`wrote tagged-audiobook.mp3 (${Math.round(mp3.length / 1024)} KB)`)
