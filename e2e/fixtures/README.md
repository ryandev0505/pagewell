# Test fixtures

The books the end-to-end tests and the screenshot scripts import. None of
them is part of the app.

| File | What it is | Source and licence |
| --- | --- | --- |
| `alice.epub` | *Alice's Adventures in Wonderland*, Lewis Carroll | Project Gutenberg eBook #11. Public domain in the USA; the file includes the Project Gutenberg License. |
| `alice-one-file.epub` | Chapters I–III of *Alice's Adventures in Wonderland* in one XHTML file, the contents pointing at anchors in it, as Project Gutenberg's longer books are made | Made from `alice.epub` by `node scripts/make-one-file-epub.mjs`. Public domain in the USA; the file includes the Project Gutenberg License. |
| `pictures.epub` | The opening paragraphs of *Alice's Adventures in Wonderland* with two pictures: a drawing in black ink on white, as Project Gutenberg's illustrations are, and a picture in colour | Made by `node scripts/make-pictures-epub.mjs`, which draws the pictures. The text is from `alice.epub`: public domain in the USA; the file includes the Project Gutenberg License. |
| `published.epub` | The opening paragraphs of *Alice's Adventures in Wonderland* marked up as publishers' own EPUBs are: a heading kept for screen readers and moved off the page, notes at the end of the book that the text links to, a footnote in the chapter, and a note marked only by a bracketed number, as Project Gutenberg's are | Made by `node scripts/make-published-epub.mjs`, which writes the notes. The text is from `alice.epub`: public domain in the USA; the file includes the Project Gutenberg License. |
| `vertical.epub` | The opening of 《西遊記》 as a publisher makes a book set in vertical lines: the stylesheet sets the writing mode, the spine turns pages right to left, and `<html>` is boxed in as IDPF's vertical sample is | Made from `xiyouji.epub` by `node scripts/make-vertical-epub.mjs`. Public domain in the USA; the file includes the Project Gutenberg License. |
| `plates.epub` | The opening of 《西遊記》 as publishers in Taiwan and Japan make a vertical book from their common template (EBPAJ's, which the Taiwan Digital Publishing Forum's EPUB 3 guide follows): the writing mode a class on `<html>`, the cover and a full-page plate each an `<svg>` as large as its page, and a listing in `<pre>` with one very long line | Made from `xiyouji.epub` by `node scripts/make-plates-epub.mjs`, which draws the pictures. The text is in the public domain. |
| `fixed.epub` | A book of five fixed pages (`rendition:layout` pre-paginated) that turns right to left, as a manga does: a cover that names no side, then two spreads whose pages name theirs | Made by `node scripts/make-fixed-epub.mjs`, which draws the pages. Made for this project. |
| `manga.cbz` | 《紙月亮 3》, a comic that reads right to left: eleven PNG pictures named page1 to page11 and stored out of order, the sixth one drawing across two pages, a `ComicInfo.xml`, and what zips carry along that is no page (`__MACOSX`, `Thumbs.db`) | Made by `node scripts/make-comics.mjs`, which draws the pages. Made for this project. |
| `paper-moon.zip` | A comic as a plain ZIP of pictures, without a `ComicInfo.xml`: a cover and two chapters in folders of their own, Chapter 2 and Chapter 10 | Made by `node scripts/make-comics.mjs`, which draws the pages. Made for this project. |
| `chekhov.fb2` | The opening of «Толстый и тонкий» (1883), Anton Chekhov, as an FB2 book in windows-1251: a cover, a title page with an epigraph, two sections, a picture, and two notes in a body of their own | Made by `node scripts/make-fb2.mjs`, which draws the pictures and writes the notes. The text is in the public domain: Chekhov died in 1904. |
| `poems.epub` | 《詩與信》, a Chinese book as a publisher in Taiwan makes one, not from Project Gutenberg: poems and an address set line by line with `<br>`, a quotation and a signature set off by the stylesheet's margins, English with curly quotes, a line of code, a paragraph that reads like a section title (天下第一), and a list of names parted by ． | Made by `node scripts/make-poems-epub.mjs`. 李白's 〈靜夜思〉 and 徐志摩's 〈再別康橋〉 (1928) are in the public domain; the rest was written for this project. |
| `xiyouji.epub` | 《西遊記》, 吳承恩 | Project Gutenberg. Public domain in the USA; the file includes the Project Gutenberg License. |
| `xiyouji-simplified.epub` | 《西游记》 in Simplified characters, with the quotation marks of a mainland edition: the cover, the opening chapters and the Project Gutenberg License | Made from `xiyouji.epub` by `node scripts/make-simplified-epub.mjs` (OpenCC). Public domain in the USA; the file includes the Project Gutenberg License. |
| `xiyouji-own-cover.epub` | The opening chapters of 《西遊記》 as Project Gutenberg's 《封神演義》 is made: a cover of its own, the notice in a file of its own with a title page in English after it, each chapter's heading but the first run on after the end of the chapter before, and contents that list only the title page and the licence | Made from `xiyouji.epub` by `node scripts/make-own-cover-epub.mjs`. Public domain in the USA; the file includes the Project Gutenberg License. |
| `hongloumeng.txt` | 《紅樓夢》, 曹雪芹 | Project Gutenberg eBook #24264. Public domain in the USA; the file includes the Project Gutenberg License. |
| `laozi-big5.txt` | The first ten chapters of 《老子》 as plain text was typed for a Chinese DOS or BBS screen (and as Project Gutenberg's older Chinese files are): in Big5, with CRLF line ends, every line ended after 34 characters | Made by `node scripts/make-big5-txt.mjs`. The text is in the public domain. |
| `sample.pdf` | "Pagewell Sample PDF": chapters I–III of *Alice's Adventures in Wonderland* | Made from `alice.epub` by `npx electron scripts/make-sample-pdf.cjs`. The text is in the public domain. |
| `locked.pdf` | The first two pages of `sample.pdf`, locked by the password `pagewell` (AES-128) | Made from `sample.pdf` by `python scripts/make-locked-pdf.py` (needs pypdf). The text is in the public domain. |
| `tone-audiobook.wav` | A few seconds of a sine tone, used as an audiobook | Generated for this project. |
| `tagged-audiobook.mp3` | 《海上的月亮》, 林小頁: six seconds of a tone as an MP3 audiobook, with its title, its author and a square cover in an ID3v2.3 tag | Made by `node scripts/make-tagged-mp3.mjs`, which writes the sound and draws the cover. Made for this project. |

## The showcase library

The README and Microsoft Store screenshots (`npx tsx e2e/docs-shots.ts`) show a library of
real books rather than these fixtures. `e2e/showcase.ts` downloads them once into
`.cache/showcase/` (not committed):

| Book | Source and licence |
| --- | --- |
| *Pride and Prejudice* (Jane Austen), *Frankenstein* (Mary Shelley), *Moby Dick* (Herman Melville), *The Adventures of Sherlock Holmes* (Arthur Conan Doyle), *Jane Eyre* (Charlotte Brontë), *The Great Gatsby* (F. Scott Fitzgerald), *Wuthering Heights* (Emily Brontë) | Project Gutenberg eBooks #1342, #84, #2701, #1661, #1260, #64317 and #768. Public domain in the USA; each file includes the Project Gutenberg License. |
| 《紅樓夢》, 《三國志演義》, 《水滸傳》, 《論語》, 《浮生六記》, 《吶喊》 | Project Gutenberg eBooks #24264, #23950, #23863, #23839, #25192 and #27166. Public domain in the USA; each file includes the Project Gutenberg License. `e2e/showcase.ts` shows 《論語》 without its transcriber's numbers and note, and puts right a slip in it and one in `xiyouji.epub`. |
| *The Art of War* (Sun Tzŭ, translated by Lionel Giles, 1910), as a PDF | Chapters I–XIII of Project Gutenberg eBook #132, typeset by `e2e/showcase.ts` with Chromium's PDF printer. Public domain. |
| *Little Nemo in Slumberland* (Winsor McCay), four Sunday pages of 1905 and 1906, as a comic file (CBZ) | Scans from Wikimedia Commons (`File:Little Nemo 1905-10-15.jpg` and the pages of 1905-12-31, 1906-10-21 and 1906-12-30), put into a CBZ by `e2e/showcase.ts`. Public domain: McCay died in 1934. |
| *Meditations* (Marcus Aurelius, translated by George Long) | Standard Ebooks' edition. The text is in the public domain, and Standard Ebooks dedicates its own work on it to the public domain (CC0). |
| *The Secret Garden* (Frances Hodgson Burnett), an audiobook | LibriVox recording #56, streamed from the Internet Archive as Free audiobooks does. LibriVox recordings are in the public domain. |
