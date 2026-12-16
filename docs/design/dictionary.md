# Looking a word up in place

> **Status: approved and built, 2026-12-15, for 1.10.** Every default in section 9 was accepted.
> Measured on 2026-12-14 and 15 on one PC in Taiwan, unless a source is quoted. Where building
> it corrected the proposal, the text below says what is true now.

Today a selection offers Translate and Search the web, and both leave the app. This is the
design of a dictionary inside the reader: 教育部《重編國語辭典修訂本》 for Chinese, and ECDICT
(English with Chinese glosses) for English.

## 1. Recommendation

1. **Work offline.** The first time a reader looks a word up, Pagewell asks whether to
   download the dictionary that word needs, and shows its size and source. After that, no
   lookup goes online.
2. **Download only what is needed.** Chinese is 14.6 MB (52.8 MB on disk). English is 6.1 MB
   (19.5 MB on disk).
3. **Build the Chinese data from the Ministry of Education's own release**, not from 萌典's
   copy. It is the same dictionary, five years newer, with a version number to credit.
4. **Open the entry in a slip beside the line**, like a footnote. It comes from the selection
   menu, the right-click menu, or the D key.
5. **Leave online lookups out of 1.10.** They would be no faster for the reader, and they
   would weaken the promise that nothing leaves the PC.

## 2. Chinese: 《重編國語辭典修訂本》

### 2.1 Which data

| | The Ministry's release | 萌典's copy (g0v/moedict-data) |
| --- | --- | --- |
| Edition | 2015_20260929 (September 2026) | 第六版, November 2021 |
| Download from its source | 30.6 MB (a zip with one xlsx) | 14.7 MB (JSON, xz) |
| Headwords | 161,182 | 161,194 |
| As SQLite | 52.8 MB | 77.8 MB |
| …packed with brotli | **14.6 MB** | 15.4 MB |

- **The entries are nearly the same.** 161,172 headwords are in both, and the text of 155 of
  them differs (word-class labels aside). Some of those are corrections: 来 to 來, 榖 to 穀.
- **The Ministry's text is complete and in its printed order.** 萌典 splits each entry into
  definition, example, quotation and "also written" fields, which loses that order.
- **In 48 places, in 40 entries, the Ministry's text has a picture** instead of a character
  (`&f2d9e_.gif;`). The file carries the 35 pictures the Ministry offers (23 KB), drawn in the
  ink of the text. One has no file, and shows as 〓.

### 2.2 Licence: CC BY-ND 3.0 TW

From the Ministry's usage terms (《重編國語辭典修訂本》公眾授權使用說明):

- **Allowed:** copying and distributing, commercial use included.
- **Not allowed:** changing an entry, or converting it to Simplified: 「…個別條目的詞目、部首、筆畫、字形、音讀及釋義等內容不得為任何修改，**或轉為簡化字**」.
- **Required:** the usage terms kept in full with the data, the data's version, and this
  credit: 中華民國教育部（Ministry of Education, R.O.C.）。《重編國語辭典修訂本》（版本編號：2015_20260929）網址：http://dict.revised.moe.edu.tw/
- **Changing the file format is fine.** The terms exempt adjustments that leave an entry's
  content alone, and moedict-data's README quotes the Ministry as saying the same.

So in the design:

- Entries are shown whole, in their own order, and always in Traditional characters.
- In this version the Simplified Chinese interface offers the English dictionary (section 3).
  The Ministry's is offered in the Traditional Chinese and English interfaces. One that was
  downloaded stays on the PC, and is offered again when the language is changed back.
- The sense that fits the line is marked where it stands. Readings are never reordered.
- The credit is in the slip. The usage terms are downloaded with the data and open from
  Settings.

**Beside GPL-3.0 code: my reading, not legal advice.** The dictionary is a separate data file
that the program reads while it runs. GPL-3.0 section 5 says that including a covered work in
an aggregate "does not cause this License to apply to the other parts of the aggregate". Our
code stays GPL and the data stays CC BY-ND, whether we bundle the file or offer it for
download. If we host the download, we are still distributing it, under the same terms.

### 2.3 Coverage

| Book | Distinct characters | With an entry | Share of the running text | Missing |
| --- | --- | --- | --- | --- |
| 論語 | 1,350 | 100% | 100% | none |
| 水滸傳 | 3,588 | 99.36% | 99.71% | variant forms: 衆 鬬 顔 污 |
| 紅樓夢 | 4,268 | 99.09% | 99.72% | Simplified characters mixed in: 与 极 惊 |

(Counted with 萌典's copy.) When a word has no entry as written, opencc-js, which we already
ship, turns 衆, 污 and 与 into forms that have one. 顔 and 鬬 need a small table of our own.

### 2.4 Simplified books

The word is converted to Traditional before the lookup, **together with its line**:

| In the book | Converted with its line | Converted alone |
| --- | --- | --- |
| 古**云**：“…” | 云 ✓ | 雲 ✗ |
| 皇**后**听说 | 后 ✓ | 後 ✗ |
| 白**发**三千丈 | 髮 ✓ | 發 ✗ |
| **余**幼时即嗜学 | 餘 ✗ (should be 余) | 餘 ✗ |

The last row shows the line is not always enough. A character with two Traditional forms
therefore also offers the other one as a button.

The characters shown on the page decide whether to convert, not the book's own: a Simplified
book shown in Traditional already gives Traditional text when selected.

## 3. English: ECDICT

**Licence: MIT**, as its maintainer states it. Two things to know:

- **`lemma.en.txt` must not be used.** It is in the same repository, but its own header allows
  only "research and/or educational purposes". Inflected forms come from the `exchange` column
  of the MIT data instead.
- **The data was gathered from several places.** The README mentions a crawler for the
  phonetics, earlier word lists, and WordNet for some English definitions. We cannot check the
  whole chain. We would credit ECDICT and add WordNet's notice (question 8).

**The commit matters.** The one of October 2026 gave glosses to 1,499 entries that had none, most
of them slang whose English is copied from Urban Dictionary, which ECDICT cannot license. The
files are built from the commit before it (January 2025), where those entries have no gloss and
are left out.

**The subset: 129,665 words.** It has every word with a frequency rank, and every single word
with an English definition, except the forms that only lead to another word. A "harder word" below is one the book uses in lower
case that is not on ECDICT's core lists (Collins, Oxford 3000, exams).

| Subset | Words | SQLite | Harder words found: Pride and Prejudice / Jane Eyre / Moby Dick |
| --- | --- | --- | --- |
| Ranked only | 56,992 | 10.4 MB | 80 / 71 / 59% |
| **Chosen** | **129,665** | **19.5 MB** | **96 / 89 / 78%** |
| Everything | 770,238 | 67.1 MB | 97 / 92 / 83% |

- The ranked list misses what a reader of Austen looks up: complaisance, twelvemonth, repine.
- That includes 46,539 inflected forms. It is 6.1 MB packed. The full CSV is 66 MB, and ECDICT's
  own SQLite release unpacks to 851 MB.
- The subset has no phrases. A selection of several words offers each word.

**Glosses** are in Simplified. For a Traditional interface they are converted character by
character (镇定 to 鎮定). Converting by phrase would turn 支持 into 支援, a different meaning.

**A form is often a word too**, so the base form alone would be wrong:

| Looked up | Shown |
| --- | --- |
| countenances | countenance, with "plural or third person of countenance" |
| saw | saw (the tool), then see |
| leaves | leaf, then leave |

The rule: a word with a frequency rank shows its own entry first, then the word it is a form
of. A form with no rank goes straight to its base.

## 4. What the reader sees

### 4.1 Opening it

- **Selection menu:** 查字典 / 查词典 / Look up, first in the list.
- **Right-click menu:** the same command, above Copy.
- **Keyboard:** D, while something is selected. The focus moves into the slip, Tab goes round
  its buttons, and Esc closes it and returns to the page. (Ctrl+D stays the bookmark.)
  Selecting the text still needs a pointer, because the arrow keys turn pages.
- **How much can be selected:** up to 12 Chinese characters or 4 English words. Beyond that the
  command is not shown.

**Double-click should keep selecting, and not open the dictionary.** Chromium's own choice of
word was unreliable in Chinese. On the right half of a word's last character it selected the
*next* word:

| Double-click on | Left half | Right half |
| --- | --- | --- |
| 習 in 學而時習之 | 習 | 之 |
| 亦 in 不亦說乎 | 不亦 | 說 |
| 說 in 不亦說乎 | 說 | 乎 |
| 子 in 君子務本 | 君子 | 務 |

That has been fixed on its own since: the reader takes the character under the pointer, then the
word it is in (`selectCjkWordAt`). Opening on a double-click could follow.

### 4.2 What is looked up

The whole selection first. If it has no entry, the slip says so and offers what does: the
longest words inside it, then single characters. For 不亦說乎 that is 不亦, 說, 乎, 不 and 亦.
不亦 has an entry that quotes this very line, so offering only single characters would miss the
best answer. When nothing at all is found, the slip offers Search the web.

### 4.3 The slip

It uses the placement the footnote slip now has in main (note-place.ts): beside the line and never
over it, on the same page of a spread, beside the column in vertical text. It takes the page's
paper, so dark pages need nothing extra.

說 in 論語, where the third reading is the one the line uses:

```
 1. 子曰：「學而時習之，不亦[說]乎？有朋自遠方
┌──────────────────────────────────────────────────┐
│ 說  ㄕㄨㄛ  shuō                                 │
│ [動]                                             │
│ 1. 訴說、告訴。南朝宋．劉義慶《世說新語．德行》：│
│    「有人向張華說此事。」…                       │
│    (five more senses)                            │
│ 說  ㄕㄨㄟˋ  shuì                                │
│ [動] 用言語勸說，使人聽從或採納自己的意見。如：  │
│    「說客」、「說服」、「遊說」。…               │
│ 說  ㄩㄝˋ  yuè                                   │
│▐[動] 喜悅、高興。通「悅」。《詩經．召南．草蟲》：│
│▐   「未見君子，憂心惙惙；亦既見止，亦既覯止，    │
│▐   我心則說。」《論語．學而》：「學而時習之，    │
│▐   不亦說乎！」                          這一句  │
├──────────────────────────────────────────────────┤
│ 中華民國教育部（Ministry of Education, R.O.C.）。│
│ 《重編國語辭典修訂本》（版本編號：2015_20260929）│
└──────────────────────────────────────────────────┘
  The text scrolls, and opens at the marked sense (▐). The credit stays in view and links
  to the dictionary's site.
```

不亦說乎, which has no entry:

```
┌──────────────────────────────────────────────────┐
│ 字典裡沒有「不亦說乎」，可以查：                 │
│ [不亦] [說] [乎]   [不] [亦]                     │
├──────────────────────────────────────────────────┤
│ 中華民國教育部…《重編國語辭典修訂本》…           │
└──────────────────────────────────────────────────┘
```

countenance in Pride and Prejudice, Traditional Chinese interface:

```
┌──────────────────────────────────────────────────┐
│ countenance  /'kauntənəns/                       │
│ n. 面容, 面部表情, 支持, 鎮定                    │
│                                                  │
│ n. the appearance conveyed by a person's face    │
│ n. the human face (`kisser' and `smiler' and     │
│    `mug' are informal terms for `face' …)        │
├──────────────────────────────────────────────────┤
│ ECDICT                                           │
└──────────────────────────────────────────────────┘
 had a pleasant [countenance], and easy, unaffected man-
```

("countenances" is not in Pride and Prejudice. The spike tested it in Frankenstein.)

With the English interface, the English definition comes first and the Chinese gloss second.

**Marking the sense** means finding the line being read in one of the entry's own quotations:
the word and at least four characters round it. It can only mark a line the dictionary
quotes, so it is rare. It marked a sense for 6%
of the words with several senses in 論語, and for 0.3 to 0.4% in 水滸傳 and 紅樓夢. It never had
two candidates. It is a small pleasure in the classics, not a way to pick readings in general.

### 4.4 The first lookup

```
┌──────────────────────────────────────────────────┐
│ 下載國語辭典，就能在書裡查字詞。                 │
│ 教育部《重編國語辭典修訂本》                     │
│ 下載 14 MB，占用 50 MB。從頁頁在 GitHub 的       │
│ 發佈頁下載一次，之後查詢都在這台電腦上，不會連網。│
│                          [在網路上搜尋]  [下載]  │
└──────────────────────────────────────────────────┘
```

Progress shows in the same slip, and the entry opens when the download is done. Settings lists
the dictionaries with their size, source, licence and Remove.

## 5. Approaches compared

| | **A. Download once (recommended)** | B. Bundle with the app | C. Online 萌典 |
| --- | --- | --- | --- |
| Installer | unchanged | about 21 MB more to download | unchanged |
| Disk | 52.8 and 19.5 MB, for those who want them | 72.3 MB more for everyone | none |
| Works offline | after the download | from the first click | never |
| What leaves the PC | one download request | nothing | every word looked up |
| English | yes | yes | no: still needs ECDICT's file |
| Entry after the click | 3 ms | 3 ms | 24 to 207 ms |
| Depends on | GitHub, once | nothing | a volunteer service with no published limits |
| Work beyond the slip | download, check, remove, Settings | packaging, and app updates carry the data | network errors, opt-in, privacy text |

- **B is the runner-up**, and has the best first experience. It costs every install 72.3 MB for
  something not everyone uses. (The package of 1.9.0 is 180 MB.) The files could not go inside
  app.asar (section 7).
- **C is the least work but the worst fit.** 萌典's API is good: CORS is open, entries are about
  3 KB, the median answer took 109 ms, and I saw no rate limit. But each request tells
  moedict.tw and Cloudflare which word is being read. With no list of headwords at hand, a
  phrase can only fall back to single characters.
- **A and C together** (online until the download is done) would need C's privacy text for a
  few seconds' gain.

**How A's download works:**

- **Where from:** a separate release on Pagewell's GitHub. It must not be marked "latest": the
  update check reads `releases/latest`.
- **Checks:** the app holds each file's SHA-256 and refuses anything else. A file is written
  under a temporary name, checked, unpacked (about 0.1 s) and then renamed.
- **Network:** a session of its own that reaches only GitHub's download hosts, the way
  `storeNet()` limits Free books.

## 6. Privacy

### 6.1 What leaves the PC, and when

| | A. Offline (recommended) | C. Online |
| --- | --- | --- |
| First lookup | after the reader presses Download: one request to GitHub for the file | after the reader turns it on: the word |
| Later lookups | nothing | the word, each time |
| Selecting text, opening a book | nothing | nothing |

Offline-only is possible from the first day: the end-to-end tests count what the app asks their
server for, and a lookup asks for nothing. If online lookups are ever added, they should be **opt-in and off by default**,
because what people look up says what they read.

### 6.2 PRIVACY.md for A, offline

Add at the end of "What stays on your PC":

> Dictionaries you download are kept in the `dictionaries` folder of Pagewell's own data folder
> (`…\Pagewell\dictionaries\`), wherever your library is. You can remove them in Settings.

Add to "When Pagewell goes online", after Free Books and Free Audiobooks:

> - **Dictionaries**: the first time you look a word up, Pagewell offers to download a
>   dictionary, and shows its size and where it comes from. If you agree, the file is downloaded
>   once from Pagewell's releases on GitHub, which receives the request as it would any web
>   request, under its own privacy statement. The request says nothing about you, your books or
>   the word. After that, words are looked up on your PC, and no lookup is sent anywhere.

「留在你電腦裡的資料」的最後加上：

> 你下載的字典存在頁頁自己的資料夾裡的 `dictionaries`（`…\Pagewell\dictionaries\`），不論書櫃放在哪裡；可以在「設定」中移除。

「頁頁什麼時候會連網」中，加在免費書庫與有聲書庫之後：

> - **字典**：第一次查字詞時，頁頁會詢問是否下載字典，並列出檔案大小與來源。你同意後，會從頁頁在 GitHub 的發佈頁下載一次，GitHub 會和一般網站一樣收到這個請求，並依其隱私權聲明處理。請求中不含任何關於你、你的書或所查字詞的資料。之後查詢都在你的電腦上進行，查了什麼不會傳到任何地方。

The closing sentence ("Pagewell sends nothing else…") and the Store listing stay true as they are.

### 6.3 PRIVACY.md for C, online

Add to "When Pagewell goes online":

> - **Look up online**: off unless you turn it on in Settings. While it is on, each Chinese word
>   you choose to look up is sent to moedict.tw (萌典, run by the g0v community and served
>   through Cloudflare), which receives it with your IP address, as any website would. Nothing is
>   sent when you only select text. Your books, your notes and the sentence around the word are
>   not sent. English words are looked up on your PC.

The closing sentence must then change to:

> Pagewell sends nothing else: not your books, your notes, how long you read, or what you read
> beyond the words you look up online.

「頁頁什麼時候會連網」中加上：

> - **線上查字典**：預設關閉，要在「設定」中開啟才會使用。開啟後，你每次選擇查詢的中文字詞會傳送到 moedict.tw（萌典，由 g0v 社群維護，經由 Cloudflare 提供服務），對方會和一般網站一樣收到這個字詞與你的 IP 位址。只是選取文字時不會傳送。你的書、筆記和字詞前後的句子都不會傳送。英文字詞則在你的電腦上查詢。

結尾那一句要改成：

> 除此之外，頁頁不傳送任何資料：不包括你的書、筆記、讀了多久，也不包括線上查詢的字詞以外的閱讀內容。

The Store's line "Your books and notes stay on your PC, and no data is collected" would stay
literally true, but would need the exception beside it.

The Simplified Chinese section of PRIVACY.md gets the same change once the wording is approved,
about the English dictionary alone (section 2.2).

## 7. What the spike proved

The spike was dropped once the real thing was built. These are its measurements, in the built
app, off screen.

| Question | Answer |
| --- | --- |
| Does SQLite work without a native module? | Yes: `node:sqlite` is built into Electron 45.7 (Node 24.23). |
| How long from the click to the entry? | Offline about 3 ms, 12 to 14 ms the first time. Drawn in about 25 ms, 80 to 130 ms the first time. |
| …for the first English word? | 50 to 77 ms, which includes loading the Simplified-to-Traditional tables. |
| How long does a lookup take in the main process? | 0.2 ms for a word, 2.5 ms to split a phrase. |
| What does it cost in memory? | 0.3 MB with both files open, 3 MB after 4,000 lookups (measured in a process of its own). |
| Does it work offline? | Yes. (The spike's own check was weak: Electron's network emulation, which it switched to offline, does not affect `session.fetch`. The end-to-end tests check it properly.) |
| Can SQLite read a file inside app.asar? | **No**: "unable to open database file". It reads from `app.asar.unpacked`, or any ordinary folder. |
| Can the page reach 萌典 itself? | No, the content security policy blocks it. Through a main-process session limited to www.moedict.tw it can, and that session refuses other sites. |
| Vertical text, dark page, keyboard? | All work, and the slip never covered its line. |
| Inflected words? | countenances, entailed, quitted, saw and leaves all find the right entries. |

Two lessons for the real build:

- **Place the slip by the entry's full height, and only once the entry is there.** An empty slip
  fits above the line. The entry then arrived and was squeezed into 166 px, with the marked
  sense out of view.
- **Never return `scrollIntoView()` from a React effect.** In Chromium 156 it returns a promise,
  which React calls as a clean-up, and the whole reader goes blank. The app has no such case
  today.

Building it taught two more:

- **Words can begin on one page and end on the next.** Their bounding box is then as high as the
  page. The slip opens beside the part on the page they begin on.
- **Compare the data with a second reading of it.** Doubled line ends in 1,719 entries showed only
  when another program's reading of the same spreadsheet was set beside ours.

## 8. How it was built

1. The two data files: a build script from the Ministry's xlsx and ECDICT's CSV, with their
   licences and checksums.
2. Lookup in the main process, with unit tests for splitting, forms, variants and conversion.
3. The slip, the two menu commands and the D key, in three languages, with end-to-end tests for
   horizontal, vertical, dark and keyboard use.
4. The download, its errors (offline, disk full, wrong checksum), and Settings.
5. PRIVACY.md, the README and the Store listing.

**Later:** double-click to open, Wikipedia summaries for names (online, so opt-in), and importing StarDict dictionaries (foliate-js has a reader for
them, `dict.js`).

## 9. Questions for the owner

| | Question | Recommended default |
| --- | --- | --- |
| 1 | Download once, bundle, or look up online? | Download once, and nothing online after it. |
| 2 | May Pagewell's GitHub releases host the two files? | Yes, as a separate release that is not "latest". |
| 3 | Use the Ministry's own 2026 edition instead of 萌典's 2021 copy? | Yes. 萌典 is then not used, so it is not credited as the source. |
| 4 | Is it all right that readers of Simplified Chinese see Chinese definitions in Traditional? The licence leaves no choice. | Yes. Which interface offers which dictionary is in section 2.2. |
| 5 | Rely on the Ministry's written terms, or ask the Ministry or a lawyer first? | Rely on them: they allow commercial redistribution outright. |
| 6 | Should a double-click open the dictionary? | Not in 1.10. Fix which word it selects first. |
| 7 | Offer the dictionary in the English interface too? | Yes, with English definitions first. |
| 8 | Accept ECDICT's mixed origins under its MIT label? | Yes, credited, and as a separate file we can withdraw without an app update. |
