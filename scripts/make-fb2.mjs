// Writes e2e/fixtures/chekhov.fb2: the opening of Chekhov's «Толстый и тонкий» (1883, in the
// public domain) as a Russian library's FB2 is: in windows-1251, as its first line says, with
// a cover, a title page with an epigraph, two sections, a picture, and notes in a body of
// their own. The notes and the pictures are made here.
// Run with: node scripts/make-fb2.mjs
import { writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { png } from './png.mjs'

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'e2e', 'fixtures', 'chekhov.fb2')

// the cover: a round figure and a narrow one, meeting
const INK = [38, 34, 40]
const cover = png(400, 600, (x, y) => {
  const head = (cx, cy, r) => Math.hypot(x - cx, y - cy) < r
  const body = (cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1
  if (y > 480) return INK
  if (head(140, 215, 42) || body(140, 375, 96, 128)) return [196, 74, 52]
  if (head(290, 190, 24) || body(290, 350, 26, 146)) return [46, 84, 104]
  return y < 110 && y > 96 ? INK : [240, 228, 206]
})
// a lantern of the station, between the two sections
const lantern = png(240, 120, (x, y) => {
  const d = Math.hypot(x - 120, y - 44)
  if (Math.abs(x - 120) < 3 && y > 64) return INK
  if (d < 20) return [236, 178, 76]
  if (d < 24) return INK
  return d < 24 + ((x * 7 + y * 3) % 60) / 4 ? [250, 226, 170] : [255, 255, 255]
})

const base64 = (data) => data.toString('base64').replace(/(.{76})/g, '$1\n')

const book = `<?xml version="1.0" encoding="windows-1251"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
<description>
<title-info>
<genre>prose_rus_classic</genre>
<author><first-name>Антон</first-name><middle-name>Павлович</middle-name><last-name>Чехов</last-name></author>
<book-title>Толстый и тонкий</book-title>
<annotation><p>Два друга детства встречаются на вокзале.</p></annotation>
<coverpage><image l:href="#cover.png"/></coverpage>
<lang>ru</lang>
</title-info>
<document-info><author><nickname>Pagewell</nickname></author><date value="2026-12-15">15.12.2026</date><id>pagewell-test-chekhov</id><version>1.0</version></document-info>
<publish-info><publisher>Осколки</publisher><year>1883</year></publish-info>
</description>
<body>
<title><p>Антон Павлович Чехов</p><p>Толстый и тонкий</p></title>
<epigraph><p>Краткость — сестра таланта.</p><text-author>А. П. Чехов</text-author></epigraph>
<section id="ch1">
<title><p>I</p><p>На вокзале</p></title>
<p>На вокзале Николаевской железной дороги<a l:href="#n1" type="note">[1]</a> встретились два приятеля: один толстый, другой тонкий. Толстый только что пообедал на вокзале, и губы его, подернутые маслом, лоснились, как спелые вишни. Пахло от него хересом и флер-д’оранжем. Тонкий же только что вышел из вагона и был навьючен чемоданами, узлами и картонками. Пахло от него ветчиной и кофейной гущей. Из-за его спины выглядывала худенькая женщина с длинным подбородком — его жена, и высокий гимназист с прищуренным глазом — его сын.</p>
<p>— Порфирий! — воскликнул толстый, увидев тонкого. — Ты ли это? Голубчик мой! Сколько зим, сколько лет!</p>
<p>— Батюшки! — изумился тонкий. — Миша! Друг детства! Откуда ты взялся?</p>
<p>Приятели <emphasis>троекратно</emphasis> облобызались и устремили друг на друга глаза, полные слез. Оба были приятно ошеломлены.</p>
<p>— Милый мой! — начал тонкий после лобызания. — Вот не ожидал! Вот сюрприз! Ну, да погляди же на меня хорошенько! Такой же красавец, как и был! Такой же душонок и щеголь! Ах ты, господи! Ну, что же ты? Богат? Женат? Я уже женат, как видишь... Это вот моя жена, Луиза, урожденная Ванценбах... лютеранка... А это сын мой, Нафанаил, ученик III класса. Это, Нафаня, друг моего детства! В гимназии вместе учились!</p>
<p>Нафанаил немного подумал и снял шапку.</p>
<p>— В гимназии вместе учились! — продолжал тонкий. — Помнишь, как тебя дразнили? Тебя дразнили Геростратом<a l:href="#n2" type="note">[2]</a> за то, что ты казенную книжку папироской прожег, а меня Эфиальтом за то, что я ябедничать любил. Хо-хо... Детьми были! Не бойся, Нафаня! Подойди к нему поближе... А это моя жена, урожденная Ванценбах... лютеранка.</p>
<image l:href="#lantern.png" alt="Фонарь на платформе"/>
</section>
<section id="ch2">
<title><p>II</p><p>Две звезды</p></title>
<p>— Ну, как живешь, друг? — спросил толстый, восторженно глядя на друга. — Служишь где? Дослужился?</p>
<p>— Служу, милый мой! Коллежским асессором уже второй год и Станислава имею. Жалованье плохое... ну, да бог с ним! Жена уроки музыки дает, я портсигары приватно из дерева делаю. Отличные портсигары! По рублю за штуку продаю.</p>
<subtitle>* * *</subtitle>
<p>— Нет, милый мой, поднимай повыше, — сказал толстый. — Я уже до тайного дослужился... Две звезды имею.</p>
<p>Тонкий вдруг побледнел, окаменел, но скоро лицо его искривилось во все стороны широчайшей улыбкой; казалось, что от лица и глаз его посыпались искры. Сам он съежился, сгорбился, сузился... Его чемоданы, узлы и картонки съежились, поморщились... Длинный подбородок жены стал еще длиннее; Нафанаил вытянулся во фрунт и застегнул все пуговки своего мундира...</p>
<p>— Я, ваше превосходительство... Очень приятно-с! Друг, можно сказать, детства и вдруг вышли в такие вельможи-с! Хи-хи-с.</p>
<p>— Ну, полно! — поморщился толстый. — Для чего этот тон? Мы с тобой друзья детства — и к чему тут это чинопочитание! (См. <a l:href="#ch1">начало</a>.)</p>
</section>
</body>
<body name="notes">
<title><p>Примечания</p></title>
<section id="n1"><title><p>1</p></title><p>Дорога между Петербургом и Москвой, открытая в 1851 году.</p></section>
<section id="n2"><title><p>2</p></title><p>Герострат сжег храм Артемиды в Эфесе, чтобы имя его запомнили.</p><p>Эфиальт указал персам тропу в обход Фермопил.</p></section>
</body>
<binary id="cover.png" content-type="image/png">${base64(cover)}</binary>
<binary id="lantern.png" content-type="image/png">${base64(lantern)}</binary>
</FictionBook>
`

// windows-1251, from the decoder's own table
const table = new Map([...new TextDecoder('windows-1251').decode(Uint8Array.from({ length: 256 }, (_, i) => i))].map((c, i) => [c, i]))
const bytes = Buffer.from(
  [...book].map((c) => {
    const byte = table.get(c)
    if (byte === undefined) throw new Error(`${c} is not in windows-1251`)
    return byte
  })
)
writeFileSync(out, bytes)
console.log(`wrote chekhov.fb2 (${Math.round(bytes.length / 1024)} KB)`)
