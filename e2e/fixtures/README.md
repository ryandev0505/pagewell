# Test fixtures

The books the end-to-end tests and the screenshot scripts import. None of
them is part of the app.

| File | What it is | Source and licence |
| --- | --- | --- |
| `alice.epub` | *Alice's Adventures in Wonderland*, Lewis Carroll | Project Gutenberg eBook #11. Public domain in the USA; the file includes the Project Gutenberg License. |
| `alice-one-file.epub` | Chapters I–III of *Alice's Adventures in Wonderland* in one XHTML file, the contents pointing at anchors in it, as Project Gutenberg's longer books are made | Made from `alice.epub` by `node scripts/make-one-file-epub.mjs`. Public domain in the USA; the file includes the Project Gutenberg License. |
| `xiyouji.epub` | 《西遊記》, 吳承恩 | Project Gutenberg. Public domain in the USA; the file includes the Project Gutenberg License. |
| `xiyouji-simplified.epub` | 《西游记》 in Simplified characters, with the quotation marks of a mainland edition: the cover, the opening chapters and the Project Gutenberg License | Made from `xiyouji.epub` by `node scripts/make-simplified-epub.mjs` (OpenCC). Public domain in the USA; the file includes the Project Gutenberg License. |
| `hongloumeng.txt` | 《紅樓夢》, 曹雪芹 | Project Gutenberg eBook #24264. Public domain in the USA; the file includes the Project Gutenberg License. |
| `sample.pdf` | "Pagewell Sample PDF": chapters I–III of *Alice's Adventures in Wonderland* | Made from `alice.epub` by `npx electron scripts/make-sample-pdf.cjs`. The text is in the public domain. |
| `tone-audiobook.wav` | A few seconds of a sine tone, used as an audiobook | Generated for this project. |
