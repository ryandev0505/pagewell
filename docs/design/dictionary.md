# Looking a word up in place (DRAFT)

> **Status: draft, 2026-12-14.** The measurements below are done. Not done yet: the UX
> sketches, the exact PRIVACY.md text, the comparison of approaches, and the spike's
> end-to-end numbers inside the app. Nothing here is approved; the feature is not built.

Today a selection offers Translate and Search the web, which both open the browser. This
document is about a dictionary inside the reader: 教育部《重編國語辭典修訂本》 (through 萌典)
for Chinese, and ECDICT (English with Chinese glosses) for English.

All numbers were measured on 2026-12-14 from this PC (Taiwan), unless a source is quoted.

## 1. Chinese: 《重編國語辭典修訂本》 through 萌典

### 1.1 The 萌典 API (www.moedict.tw)

- **Endpoint:** `GET https://www.moedict.tw/uni/{詞}` returns JSON. There are also `/raw/`
  (characters outside Big5 as `{[abcd]}` codes), `/a/{詞}.json` (a compact form) and others
  (g0v/moedict-webkit README). Only `www.moedict.tw` sends CORS headers.
- **Headers:** `Access-Control-Allow-Origin: *`, `Cache-Control: public, max-age=300`,
  served by Cloudflare (`CF-Cache-Status: BYPASS`, so every request reaches their Worker).
- **Rate limits:** none published (READMEs of g0v/moedict-webkit and g0v/moedict.tw), and
  none seen: no rate-limit or Retry-After headers, no 429 in these runs.
- **Timings:** 24 different words one after another: p50 109 ms, p90 123 ms, max 163 ms.
  8 at once: all answered within 259 ms.
- **Size:** 說 is 3,307 bytes. A miss is a 404 of about 85 bytes:
  `{"error":"Not Found","message":"找不到詞彙: 不亦說乎","terms":[]}`.
- **Shape:** `title`, `radical`, `stroke_count`, `non_radical_stroke_count`, and
  `heteronyms[]`. Each heteronym has `bopomofo`, `pinyin` and `definitions[]`. Each
  definition has `def`, and optionally `type` (動/名…), `example[]`, `quote[]`, `link[]`,
  `synonyms` and `antonyms`.
- **Example, 說:** three readings.
  - shuō: six senses.
  - shuì: 用言語勸說…
  - yuè: 喜悅、高興。通「悅」。Its quotes include 《論語．學而》：「學而時習之，不亦說乎！」
- **Phrases:** 不亦說乎 and 說乎 are not entries. 不亦 is: 「不也是。反問語氣。」, quoting the
  same line of 論語.
- **What the app has to do:** the reader's CSP allows no outside `connect-src`
  (src/renderer/index.html). Requests therefore go through the main process, in a session
  that refuses every host but `www.moedict.tw`, redirects included. Free books already
  works this way (`storeNet()` in src/main/index.ts).

### 1.2 The data, offline

- **g0v/moedict-data:** `dict-revised.json.xz`.
  - Version: 第六版, 2021-11.
  - Size: 14,739,512 B compressed, 80,300,977 B of JSON.
  - 161,194 entries, of which 11,327 are single characters.
  - Only 20 `{[xxxx]}` private-use codes in the whole file.
  - The list of headwords alone: 1.45 MB, 640 KB gzipped.
- **The MOE's own release:** `dict_revised_2015_20260929.zip`.
  - Size: 30,615,676 B, one xlsx of 31.2 MB.
  - 163,909 rows, one per reading, with a 異體字 column.
  - Newer than moedict-data: version 2015_20260929, against 2021-11.
- **As SQLite:** one row per headword, the entry's JSON unmodified (built by
  scripts/spike-dictionary-db.py in 3.0 s).

| Form | Size |
| --- | --- |
| on disk | 77.8 MB |
| gzip -9 | 23.8 MB |
| brotli 11 | 15.4 MB |
| zstd 19 | 16.2 MB |

  Unpacking any of them takes 90–140 ms.

### 1.3 Licence: CC BY-ND 3.0 TW

The MOE's usage terms (《重編國語辭典修訂本》公眾授權使用說明, reviseddict_10312.pdf, on
the MOE's 國語辭典公眾授權網) say:

- **Allowed:** copying and distributing, commercial use included.
- **Credit:** in this form: 中華民國教育部（Ministry of Education, R.O.C.）。《重編國語辭典修訂本》（版本編號：…）網址：https://dict.revised.moe.edu.tw/
- **No changes to an entry:** 「使用者對於《重編國語辭典修訂本》個別條目的詞目、部首、筆畫、字形、音讀及釋義等內容不得為任何修改，**或轉為簡化字**。」
  - Changing character codes by the MOE's table is allowed.
  - So are adjustments that change none of an entry's content.
  - moedict-data's README adds the MOE's reading: the no-changes rule covers the text
    itself, not format conversion or later use.
- **Keep the terms with the data:** the usage terms must be kept in full, with the data's
  version, whether or not it is passed on.

What this means for the design:

- **No Simplified definitions.** A Simplified-Chinese reader sees the definitions in
  Traditional characters. Converting them is exactly what the terms forbid.
- **No rearranged entries.** We show whole entries as given. To point at the sense that
  fits the book (說 as yuè in 論語), we highlight it in place; we do not move it first.
- **Format conversion is fine:** JSON or xlsx into SQLite.
- **Ship the terms:** with the data, a file holding the usage terms in full, plus the
  credit line in the panel and in THIRD_PARTY_NOTICES.

**Shipping it next to GPL-3.0 code: my reading, not legal advice.**

- The dictionary would be a separate data file. The program reads it at run time; it is
  not compiled into the program.
- GPL-3.0 §5 says putting a covered work in an aggregate "does not cause this License to
  apply to the other parts of the aggregate". The GPL does not ask for the data to be GPL.
  Our code stays GPL.
- The data stays under CC BY-ND, unmodified and credited.
- This holds whether the installer bundles the data or the app downloads it. If we host
  the download ourselves, we are still distributing it, under the same terms.
- Before release, the owner may want a lawyer to confirm this.

### 1.4 Coverage of the books our readers read

The Gutenberg copies in the showcase cache:

| Book | Distinct Han characters | In the 萌典 | Share of running text | What is missing |
| --- | --- | --- | --- | --- |
| 論語 | 1,350 | 100% | 100% | nothing |
| 水滸傳 | 3,588 | 99.36% | 99.71% | variant forms (衆 鬬 顔 污) |
| 紅樓夢 | 4,268 | 99.09% | 99.72% | Simplified characters mixed into the Traditional text (与 极 惊 离) |

- **Splitting by longest match:** splitting from the start, longest headword first, puts
  36% (論語), 47% (水滸傳) and 45% (紅樓夢) of the characters into headwords of two or more
  characters.
- **Chromium's own word breaker** (ICU, `Intl.Segmenter('zh-Hant')`, which is also what a
  double-click selects) gives 學|而|時|習|之|，|不亦|說|乎. That matches the dictionary. It
  also gives words that are not headwords (原來是, 聽了), so the dictionary split is the one
  to trust.
- **Simplified and variant input:** opencc-js is bundled already.

| Conversion | Gives | Does not change |
| --- | --- | --- |
| cn→tw | 说→說, 衆→眾, 污→汙, 与→與 | |
| t→tw | 衆→眾, 污→汙 | 顔, 鬬 |

  顔 and 鬬 would need a small variant table.
- **Which characters to convert:** the page's script decides, not the book's. A Simplified
  book shown in Traditional already gives Traditional text when selected.

## 2. English: ECDICT

**Licence:** MIT ("Copyright (c) 2025 Linwei").

- `lemma.en.txt` comes under other terms: "free to use for any research and/or
  educational purposes", and it is built on Someya's lemma list. **Do not use it.**
- The lemma table is built instead from ECDICT's own `exchange` column, which is under
  the MIT licence. From the full data it has 56,718 inflected forms. countenances →
  countenance, entailed → entail, teeth → tooth and went → go all work.

**Sizes:**

- `ecdict.csv` (in the repo):
  - 66,009,548 B, 770,611 rows.
  - 770,238 rows have a Chinese gloss; 160,884 have an English definition.
  - raw.githubusercontent.com serves it gzipped: a 22.7 MB transfer.
- `stardict.7z` (in the repo): 51.6 MB.
- Release 1.0.28 `ecdict-sqlite-28.zip`: 216,765,132 B, holding an 851,288,064 B
  `stardict.db` (the 3.4-million-word edition). Too big to consider.

**Chinese glosses:** yes, in Simplified characters. For countenance: `n. 面容, 面部表情, 支持, 镇定`.

- For Taiwan readers, convert characters only with opencc cn→tw: 鎮定.
- Do not use cn→twp: its phrase table turns 支持 into 支援, which is wrong for a gloss.
- MIT allows the conversion, unlike the 萌典's terms.

**Subsets:** which ones still have the words a reader looks up.

- A **harder word** here is one seen in lower case in the book (so not a name) and not on
  ECDICT's core lists (Collins stars, Oxford 3000, exam lists), directly or through its
  lemma.
- There are 749 in Pride and Prejudice, 1,988 in Jane Eyre and 3,540 in Moby Dick.

| Subset | Entries | Chinese only, TSV gzip | SQLite with English definitions | …gzip | Harder words found (P&P / Jane Eyre / Moby Dick) |
| --- | --- | --- | --- | --- | --- |
| core lists | 19,358 | 0.8 MB | 4.7 MB | 2.1 MB | 0 / 0 / 0% |
| ranked (BNC or COCA) | 56,992 | 1.8 MB | 10.4 MB | 4.8 MB | 80 / 71 / 59% |
| **ranked, plus single words with an English definition** | **170,073** | **4.6 MB** | **30.7 MB** | **11.9 MB** | **96 / 89 / 78%** |
| single words | 401,614 | 9.3 MB | 44.8 MB | 18.7 MB | 97 / 92 / 83% |
| full | 770,238 | 15.9 MB | 67.1 MB | 28.0 MB | 97 / 92 / 83% |

- **The ranked subset is not enough for classics.** It misses exactly the words a reader of
  Pride and Prejudice looks up: quitted, complaisance, twelvemonth, perverseness, repine,
  discomposure, composedly.
- **The bold row keeps almost all of the full list** at a quarter of its size. As the
  spike's SQLite (with a 46,217-form lemma table) it measures:

| Form | Size |
| --- | --- |
| on disk | 31.8 MB |
| gzip | 12.4 MB |
| brotli 11 | 8.6 MB |
| zstd 19 | 9.0 MB |

  Without the English definitions it would be about a third of that.
- **Example:** countenance: /'kauntәnәns/, n. 面容, 面部表情, 支持, 镇定; Collins ★, GRE
  list, BNC rank 14,013. countenances: plural of countenance (from `exchange`).

## 3. Platform findings

- **SQLite comes built in.** Electron 45.7 runs Node 24.23, whose built-in `node:sqlite`
  (`DatabaseSync`) works in Electron. We need no native module and no rebuild.
- **asar:** SQLite cannot open a file inside app.asar. Bundled data would have to go to
  extraResources (or asarUnpack); downloaded data goes to userData. *To confirm in the
  spike.*
- **Size context:** the 1.9.0 appx is 180 MB, the unpacked app 347 MB, app.asar 37.6 MB.

## 4. Direction so far (preliminary)

- **Offline first.** Both dictionaries are SQLite files read with `node:sqlite`.
- **Download, not bundle.** The data comes down once, when the reader first asks for it,
  about 15 MB for 《重編國語辭典修訂本》 and about 9 MB for ECDICT (brotli). Bundling the
  same data would add about 110 MB on disk for every install.
- **Nothing goes online per lookup.** After the download, a lookup sends nothing.
- **Online 萌典 lookups, opt-in, before the download:** to be weighed in the approaches
  section.

## 5. Still to do

- UX:
  - SelectionMenu's 查字典 / 查词典 / Look up;
  - double-click on a word;
  - the panel (like BookNotePopover);
  - keyboard access and dark papers;
  - ASCII sketches for 說 in 論語 and for "countenance" in Pride and Prejudice.
- Privacy:
  - what leaves the PC and when;
  - the exact PRIVACY.md text, in English and zh-TW;
  - opt-in.
- Two or three approaches, with their trade-offs, and a recommendation.
- Spike (scripts/spike-dictionary-db.py, src/main/dictionary.ts and
  src/shared/dictionary.ts, work in progress):
  - wire the IPC and a popover;
  - measure, in the hidden app, from the click to a shown entry (offline and online);
  - measure the cost of opening the databases;
  - look up countenances → countenance;
  - check the asar question.
- Later work: Wikipedia summaries for names and places; StarDict import (foliate-js
  dict.js).
