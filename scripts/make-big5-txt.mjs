// Writes e2e/fixtures/laozi-big5.txt: the first ten chapters of 《老子》 (public domain) as
// plain text was typed for a Chinese DOS or BBS screen, and as Project Gutenberg's older
// Chinese files still are: in Big5, with CRLF line ends, every line ended after 34
// characters whatever it cuts, and a blank line between paragraphs.
// Run with: node scripts/make-big5-txt.mjs
import { writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const WIDTH = 34

const CHAPTERS = [
  ['第一章', '道可道，非常道。名可名，非常名。無，名天地之始；有，名萬物之母。故常無，欲以觀其妙；常有，欲以觀其徼。此兩者，同出而異名，同謂之玄。玄之又玄，眾妙之門。'],
  ['第二章', '天下皆知美之為美，斯惡矣；皆知善之為善，斯不善矣。故有無相生，難易相成，長短相形，高下相傾，音聲相和，前後相隨。是以聖人處「無為」之事，行「不言」之教。萬物作焉而不辭，生而不有，為而不恃，功成而弗居。夫唯弗居，是以不去。'],
  ['第三章', '不尚賢，使民不爭；不貴難得之貨，使民不為盜；不見可欲，使民心不亂。是以「聖人」之治，虛其心，實其腹，弱其志，強其骨。常使民無知無欲。使夫智者不敢為也。為「無為」，則無不治。'],
  ['第四章', '「道」沖，而用之或不盈。淵兮，似萬物之宗；挫其銳，解其紛，和其光，同其塵；湛兮似或存。吾不知誰之子？象帝之先。'],
  ['第五章', '天地不仁，以萬物為芻狗；聖人不仁，以百姓為芻狗。天地之間，其猶橐籥乎？虛而不屈，動而愈出。多言數窮，不如守中。'],
  ['第六章', '谷神不死，是謂玄牝。玄牝之門，是謂天地根。綿綿若存，用之不勤。'],
  ['第七章', '天長地久。天地所以能長且久者，以其不自生，故能長久。是以聖人後其身而身先，外其身而身存。非以其無私邪？故能成其私。'],
  ['第八章', '上善若水。水善利萬物而不爭。處眾人之所惡，故幾於道。居善地，心善淵，與善仁，言善信，政善治，事善能，動善時。夫唯不爭，故無尤。'],
  ['第九章', '持而盈之，不如其已；揣而銳之，不可長保。金玉滿堂，莫之能守；富貴而驕，自遺其咎。功遂身退，天之道也。'],
  ['第十章', '載營魄抱一，能無離乎？專氣致柔，能如嬰兒乎？滌除玄覽，能無疵乎？愛民治國，能無為乎？天門開闔，能為雌乎？明白四達，能無知乎？生之畜之，生而不有，為而不恃，長而不宰，是謂玄德。']
]

const lines = ['書名：老子道德經', '作者：老子', '']
for (const [heading, text] of CHAPTERS) {
  lines.push(heading, '')
  for (let i = 0; i < text.length; i += WIDTH) lines.push(text.slice(i, i + WIDTH))
  lines.push('')
}

// TextEncoder writes UTF-8 only: Big5 by looking each character up in what TextDecoder reads
const decoder = new TextDecoder('big5')
const table = new Map()
for (let lead = 0xa1; lead <= 0xf9; lead++) {
  for (let trail = 0x40; trail <= 0xfe; trail++) {
    if (trail > 0x7e && trail < 0xa1) continue
    const ch = decoder.decode(new Uint8Array([lead, trail]))
    if (ch.length === 1 && ch !== '�' && !table.has(ch)) table.set(ch, [lead, trail])
  }
}
const bytes = []
for (const ch of lines.join('\r\n')) {
  if (ch.charCodeAt(0) < 0x80) bytes.push(ch.charCodeAt(0))
  else if (table.has(ch)) bytes.push(...table.get(ch))
  else throw new Error(`not in Big5: ${ch}`)
}
writeFileSync(join(root, 'e2e', 'fixtures', 'laozi-big5.txt'), Buffer.from(bytes))
console.log(`wrote laozi-big5.txt (${bytes.length} bytes, ${lines.length} lines of at most ${WIDTH} characters)`)
