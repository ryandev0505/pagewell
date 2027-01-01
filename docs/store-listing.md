# Microsoft Store

How Pagewell goes into the Microsoft Store, and the text of its Store listing.

## Publishing

1. Register as an individual developer at [Partner Center](https://partner.microsoft.com/dashboard/registration). Registration is free and uses a personal Microsoft account.
2. In Partner Center, create a new app and reserve the name **頁頁 Pagewell**, the package's display name, and the names of the listings: **頁頁閱讀器 Pagewell**, **页页阅读器 Pagewell** and **Pagewell Ebook Reader**. (Plain "Pagewell" and "Pagewell Reader" are other developers'.) The listings say what the app is, so that a search for a reader finds it; Store policy 10.1.1 bars descriptive text and strings of keywords in a name, so it goes no further than that.
3. Under **Product management > Product identity**, copy three values:
   - **Package/Identity/Name**, for example `12345Ryandev0505.Pagewell`
   - **Package/Identity/Publisher**, for example `CN=12345678-ABCD-...`
   - **Package/Properties/PublisherDisplayName**: the package must carry exactly this name. It's needed only when it isn't `ryandev0505`, the name in `package.json`.
4. Build the package with them:

   ```powershell
   $env:PAGEWELL_STORE_IDENTITY = "12345Ryandev0505.Pagewell"
   $env:PAGEWELL_STORE_PUBLISHER = "CN=12345678-ABCD-..."
   $env:PAGEWELL_STORE_PUBLISHER_NAME = "Your publisher name"   # only if it isn't ryandev0505
   npm run dist:store
   ```

   The package's display name, 頁頁 Pagewell, must be one of the names reserved in step 2.

   This writes `release/Pagewell-<version>.appx`. It is unsigned: the Store signs it.
5. Start a submission. Upload the `.appx` under **Packages**. Fill in **Store listings** with the text below, the screenshots listed under [Screenshots](#screenshots), and the answers below for **Properties** and **Age ratings**.
6. Submit for certification. Certification can take up to three business days.

The tile images in `build/appx/` come from `build/icon.svg`. To make them again, run `npx electron scripts/make-store-assets.cjs`.

### Properties and age rating

| Field | Answer |
| --- | --- |
| Category | Books & reference |
| Privacy policy | https://github.com/ryandev0505/pagewell/blob/main/PRIVACY.md |
| Website | https://github.com/ryandev0505/pagewell |
| Support contact | https://github.com/ryandev0505/pagewell/issues |
| Does it collect personal information? | No. Books, highlights, notes and reading time stay on the PC, or in a sync folder the reader chooses. |
| Age rating questionnaire | No violence, no user-generated content shared through the app, no purchases. Free books come from Project Gutenberg and LibriVox. |

### Screenshots

> **These are 1.10's pictures and captions: a draft, not yet in Partner Center.** The listing live now has 1.9's, kept in `release/store-screenshots-1.9/`.

Each listing takes six pictures, 3840×2160, in this order, from `release/store-screenshots-1.10/<language>/`, all drawn by `e2e/store-shots.ts` (its first lines give the two commands; the dictionaries come from `npm run dictionaries`). They share one look, the ink ground and cream type of the app's icon: a headline that says what the reader gets, a line under it, and the app. The first shows what Pagewell does, over windows of the app. Each of the others frames one whole window, or three cards: `docs-shots.ts --store` takes the windows at 2.5×, smaller than the README's, so that their text can be read in the picture; the cards are card-shots' own. Every screenshot is taken with the settings a new reader has, except where it shows a setting (vertical text, Traditional characters, kraft paper).

The first picture of each listing shows a book being read; the second, a word looked up, new in 1.10: 發明 on the first page of 西遊記 and 說 in the first line of 論語, whose entries quote those very lines, and a word of the first line of Pride and Prejudice. (An entry quotes the line being read only now and then, in the classics: the texts don't promise it.) The windows are sized so that their lines, covers and entries end whole. No two pictures show the same thing. The English listing has an English interface throughout.

| | 繁體中文 (zh-TW) | English (en-US) | 简体中文 (zh-CN) |
| --- | --- | --- | --- |
| 1 | `01-first.png` 繁體直排，簡體書也可以 | `01-first.png` E-books that read like real books | `01-first.png` 打开 TXT，像翻开一本书 |
| 2 | `02-dictionary.png` 查字典，不用離開書 | `02-dictionary.png` Look it up without leaving the page | `02-dictionary.png` 查单词，不用离开书 |
| 3 | `03-read-aloud.png` 眼睛累了，就用聽的 | `03-read-aloud.png` Rest your eyes, keep reading | `03-read-aloud.png` 眼睛累了，就用听的 |
| 4 | `04-comics.png` 漫畫，兩頁攤開看 | `04-comics.png` Comics, two pages side by side | `04-comics.png` 漫画，两页摊开看 |
| 5 | `05-cards.png` 喜歡的句子，做成一張卡 | `05-library.png` Pick up where you left off | `05-cards.png` 喜欢的句子，做成一张卡 |
| 6 | `06-free-books.png` 經典名著，免費讀 | `06-cards.png` Share the lines you love | `06-reading-settings.png` 书的样子，你说了算 |

#### Captions

Partner Center takes a caption for each screenshot (up to 200 characters). Each starts with the picture's headline and says the rest in the reader's words.

繁體中文:

| | Caption |
| --- | --- |
| 1 | 繁體直排，簡體書也可以：簡體的 TXT 小說，用繁體直排看，由右往左翻頁 |
| 2 | 查字典，不用離開書：在《西遊記》第一回查「發明」，教育部《重編國語辭典修訂本》的解釋就開在那一行旁邊，引的正是書上這一句；字典下載一次，離線也能查 |
| 3 | 眼睛累了，就用聽的：Windows 的語音一路唸到書末，正在唸的句子會標出來，頁面自己翻；睡眠計時，時間到就停 |
| 4 | 漫畫，兩頁攤開看：CBZ 和裝著圖片的 ZIP 直接打開，兩頁並排，日本漫畫可以從右往左翻（圖中是 Winsor McCay 的 Little Nemo，1905 與 1906 年） |
| 5 | 喜歡的句子，做成一張卡：書摘卡片與閱讀回顧排成一頁古書，蓋上藏書印，分享到 IG |
| 6 | 經典名著，免費讀：西遊記、紅樓夢、水滸傳、論語等公版經典，還有免費有聲書 |

English:

| | Caption |
| --- | --- |
| 1 | E-books that read like real books: the first page of Pride and Prejudice, set like a printed book |
| 2 | Look it up without leaving the page: 說 in the first line of the Analects, its entry beside the line at the reading used here, yuè. English words too; download once, then look words up offline |
| 3 | Rest your eyes, keep reading: a Windows voice reads on to the end of the book, marking each sentence and turning the pages, with a sleep timer for bedtime |
| 4 | Comics, two pages side by side: CBZ files and ZIPs of pictures open as they are, and manga can turn right to left (here, Winsor McCay's Little Nemo, 1905 and 1906) |
| 5 | Pick up where you left off: continue reading, books to read and your own collections, with no limits on books or highlights |
| 6 | Share the lines you love: quote cards and a review of your year, set as pages of a book |

简体中文:

| | Caption |
| --- | --- |
| 1 | 打开 TXT，像翻开一本书：打开 TXT 小说，自动分章，排得像一本书 |
| 2 | 查单词，不用离开书：读《傲慢与偏见》的第一句，查 acknowledged，中文、英文释义就打开在那一行旁边，变化形也能查到原形；词典下载一次，离线也能查 |
| 3 | 眼睛累了，就用听的：Windows 的语音一路念到书末，正在念的句子会标出来，页面自己翻；定时关闭，时间到就停 |
| 4 | 漫画，两页摊开看：CBZ 和装着图片的 ZIP 直接打开，两页并排，日本漫画可以从右往左翻（图中是 Winsor McCay 的 Little Nemo，1905 与 1906 年） |
| 5 | 喜欢的句子，做成一张卡：书摘卡片和阅读回顾排成一页古书，盖上藏书印，分享出去 |
| 6 | 书的样子，你说了算：用牛皮纸、竖排读《三国演义》；六种纸、三种字体风格，竖排和繁简转换一键切换 |

### What's new

The text for **What's new in this version** in each listing. It opens with one sentence of what readers get, and keeps to three points. 1.10's is under [Listings for 1.10](#listings-for-110), and 1.11's, which tells of more, under [Listings for 1.11](#listings-for-111).

1.9 (繁體中文):

```text
頁頁會唸書給你聽了：按「朗讀」，Windows 的語音從這一頁一路唸到書末，正在唸的句子會標出來，頁面自己翻。
• 聽書：語速、語音都能換，睡眠計時 15、30、60 分鐘或讀完本章就停；EPUB、TXT、MOBI、AZW3 都能聽。
• 中文書一開啟就排得像印刷書；Kindle 的 MOBI、AZW3 也能讀；簡體書用繁體看時，「千萬裡」「老孃」這類錯字修好了。
• 書和畫線更安全：設定的「你的資料」可以備份、還原書櫃，匯出畫線與筆記；頁頁每天自動留最近七天的副本。
一樣免費：書和畫線都沒有數量上限，沒有廣告，不用帳號。
```

1.9 (English):

```text
Pagewell now reads your books aloud: press Read aloud, and a Windows voice reads from your page to the end of the book, marking each sentence and turning the pages for you.
• Read aloud: pick the speed and the voice, and set a sleep timer for 15, 30 or 60 minutes or the end of the chapter. It reads EPUB, TXT, MOBI and AZW3.
• Chinese books are set like a printed book from the start, and Kindle MOBI and AZW3 files open.
• Your books and highlights are safer: back up and restore your library, and export your highlights and notes, under Settings › Your data. Pagewell also keeps a daily copy for the last seven days.
Still free: no limits on books or highlights, no ads, no account.
```

1.9 (简体中文):

```text
页页会念书给你听了：点“朗读”，Windows 的语音从这一页一路念到书末，正在念的句子会标出来，页面自己翻。
• 听书：语速、语音都能换，定时关闭可选 15、30、60 分钟或读完本章；EPUB、TXT、MOBI、AZW3 都能听。
• 中文书打开就排得像印刷书；Kindle 的 MOBI、AZW3 也能读。
• 书和划线更安全：设置里的“你的数据”可以备份、恢复书库，导出划线和笔记；页页每天自动保留最近七天的副本。
依然免费：书和划线都没有数量上限，没有广告，不用登录。
```

1.8.1 (繁體中文):

```text
1.8.1
• 內文有小錯的電子書（自己做的、網路上抓的 EPUB 常有）整章都讀得到；之前讀到出錯的地方就斷掉，後面的字不見了。
• 少了目錄、少了一章、檔名大小寫不一致，或連同資料夾一起壓縮的 EPUB，現在打得開；書名裡有「&」的也是。
• 加入一本打不開的書，不再讓後面的書晚一分鐘才有書名和封面。

1.8
• 重新打開書，回到上次讀到的地方；之前內文是簡體的書（包括所有 TXT）每次都回到開頭。
• 出版社做的直排書打開就是直排；註釋在原頁浮出來；漫畫、繪本可以讀了，由右往左翻。
• 純文字書（TXT）還原成完整的段落；有密碼的 PDF 會詢問密碼；有版權保護（DRM）的書會說明為什麼打不開。
• 空的資料庫擺出六本公版經典，點一下就能開始讀；免費書庫的書從正文開始。
• 典雅的中文改成楷書，書卷改成新細明體；書中的黑白插圖印在紙色上。
```

1.8.1 (English):

```text
1.8.1
• Books with small errors in their markup (common in home-made EPUBs) now show every chapter in full. Before, a chapter stopped at the first error.
• EPUBs missing their contents file or a chapter, with file names in the wrong case, or zipped inside a folder now open, as do books with “&” in the title.
• A book that can’t be opened no longer delays the titles and covers of books added after it.

1.8
• Books reopen where you left off; books in Simplified Chinese, including every TXT file, used to reopen at the beginning.
• Vertical books open in vertical text, footnotes pop up on the page, and comics and picture books can be read, right to left for manga.
• Plain text (TXT) gets its paragraphs back; a PDF locked by a password asks for it; a book locked by DRM says why it can't be opened.
• An empty library offers six public-domain classics, one click from reading; a book from Free books starts at its text.
• Chinese type: Elegant in kaishu, Classic in PMingLiU. Black-and-white illustrations are printed on the paper.
```

1.8.1 (简体中文):

```text
1.8.1
• 正文有小错的电子书（自己做的、网上下载的 EPUB 常有）整章都能读到；之前读到出错的地方就断掉，后面的字不见了。
• 少了目录、少了一章、文件名大小写不一致，或连同文件夹一起压缩的 EPUB，现在能打开；书名里有“&”的也是。
• 添加一本打不开的书，不再让后面的书晚一分钟才有书名和封面。

1.8
• 重新打开书，回到上次读到的地方；之前正文是简体的书（包括所有 TXT）每次都回到开头。
• 出版社做的竖排书打开就是竖排；注释在原页浮出来；漫画、绘本可以读了，从右往左翻。
• 纯文本书（TXT）还原成完整的段落；有密码的 PDF 会询问密码；有版权保护（DRM）的书会说明为什么打不开。
• 空的书库摆出六本公版经典，点一下就能开始读；免费书城的书从正文开始。
• 典雅的中文改成楷书，书卷改成宋体；书中的黑白插图印在纸色上。
```

1.8 (繁體中文):

```text
• 重新打開書，回到上次讀到的地方；之前內文是簡體的書（包括所有 TXT）每次都回到開頭。
• 出版社做的直排書（台灣、日本的直排 EPUB）打開就是直排，封面和整頁插圖在頁面正中；之前第一頁歪掉、之後整本空白。
• 註釋在原頁浮出來：點註釋號碼就看得到，不必翻到書末；跳到別處之後，頁尾有「返回第 N 頁」。
• 漫畫、繪本（固定版面的 EPUB）可以讀了：兩頁並排在書口相接，由右往左翻的漫畫，← 是下一頁。
• 第一次打開：空的資料庫擺出六本公版經典，點一下就能開始讀；免費書庫的書從正文開始。
• 純文字書（TXT）：每行固定字數就換行的檔案（多數 Big5 的舊檔）還原成完整的段落；Project Gutenberg 的 TXT 從正文開始。
• 有密碼的 PDF 會詢問密碼；有版權保護（DRM）的書、損毀的檔案會說明為什麼打不開，不再一直轉圈。
• 字體風格更好分辨：典雅的中文改成楷書，書卷改成新細明體；書中的黑白插圖印在紙色上，不再是一塊白框。
• 修正：Standard Ebooks 的書在版權頁之後出現幾十頁空白；「開始朗讀」從上一頁念起；程式碼太長的一行跑出頁面；Project Gutenberg 沒有回應時，封面和下載一直轉圈。
```

1.8 (English):

```text
• Books reopen where you left off; books in Simplified Chinese, including every TXT file, used to reopen at the beginning.
• Books their publishers made in vertical lines (vertical EPUBs from Taiwan and Japan) open in them, with the cover and full-page plates in the middle of the page; before, the first page was askew and the rest blank.
• Notes open where you are: click a note's mark to read it, without a trip to the back of the book. After a jump, the footer offers "Back to page N".
• Comics and picture books (fixed-layout EPUBs) can be read: two pages meeting at the fold, and manga read right to left.
• First run: an empty library offers six public-domain classics, one click from reading; a book from Free books starts at its text.
• Plain text (TXT): a file whose lines all end at one width (most Big5 files) gets its paragraphs back, and a text file from Project Gutenberg starts at its text.
• A PDF locked by a password asks for it; a book locked by DRM, or a damaged file, says why it can't be opened instead of spinning.
• Type styles easier to tell apart in Chinese: Elegant in kaishu, Classic in PMingLiU. Black-and-white illustrations are printed on the paper instead of a white box.
• Fixed: dozens of blank pages after the imprint in books from Standard Ebooks; Start speaking beginning a page early; a long line of code running off the page; covers and downloads spinning when Project Gutenberg doesn't answer.
```

1.8 (简体中文):

```text
• 重新打开书，回到上次读到的地方；之前正文是简体的书（包括所有 TXT）每次都回到开头。
• 出版社做的竖排书（台湾、日本的竖排 EPUB）打开就是竖排，封面和整页插图在页面正中；之前第一页是歪的、之后整本空白。
• 注释在原页浮出来：点注释号就能看到，不用翻到书末；跳到别处之后，页脚有“返回第 N 页”。
• 漫画、绘本（固定版式的 EPUB）可以读了：两页并排在书口相接，从右往左翻的漫画，← 是下一页。
• 第一次打开：空的书库摆出六本公版经典，点一下就能开始读；免费书城的书从正文开始。
• 纯文本书（TXT）：每行固定字数就换行的文件（多数 GBK、Big5 的旧文件）还原成完整的段落；Project Gutenberg 的 TXT 从正文开始。
• 有密码的 PDF 会询问密码；有版权保护（DRM）的书、损坏的文件会说明为什么打不开，不再一直转圈。
• 字体风格更好区分：典雅的中文改成楷书，书卷改成宋体；书中的黑白插图印在纸色上，不再是一块白框。
• 修正：Standard Ebooks 的书在版权页之后出现几十页空白；“开始朗读”从上一页念起；代码太长的一行跑出页面；Project Gutenberg 没有响应时，封面和下载一直转圈。
```

1.7 (繁體中文):

```text
• 新的外觀：墨色的按鈕、紙色的背景，朱紅只留給你畫的線；圖示改成「頁」字方印。
• 沒有封面的書，頁頁畫一張：中文書是線裝書，其他是布面精裝。書名、作者和封面都能自己改。
• Project Gutenberg 的中文書排得像印刷書：段首縮兩格、段落之間不空行；目錄沒有章回時，從內文找出來。
• 首頁放大正在讀的書；頁尾寫著本章還剩幾頁、大約幾分鐘。
• 修正：一個檔案裡有好幾章的書，頁尾章名和目錄頁碼會錯；從目錄跳章有時停在前面幾頁，直排時還可能停在兩頁之間；畫的線在換字級、打開面板或回到那一章之後，會從頁面上消失。
• 排版細節：直排置中、排到最後一行；首字放大不再多佔一行；書中插圖不會跑到下一頁。
```

1.7 (English):

```text
• A new look: ink for the controls, paper behind, vermilion only for what you mark; the icon is a seal with 頁 cut into it.
• A book without a cover gets one drawn: thread-bound for a Chinese title, cloth for any other. Change a book's title, author and cover yourself.
• Chinese books from Project Gutenberg are set as a printed book: paragraphs indented two characters with no space between them, and the chapters found in the text when the contents list none.
• Home opens on the book you're reading; the footer shows the pages left in the chapter and about how long they take.
• Fixed: in books with several chapters in one file, the footer and the contents named the wrong chapter and page; a jump from the contents could stop a few pages early, or in vertical lines across two pages; a highlight could vanish from the page after a change of type, with a panel open, or on coming back to its chapter.
• Finer typesetting: vertical text centred and run to its last line; a large first letter no longer holds an extra line; illustrations stay on their page.
```

1.7 (简体中文):

```text
• 新的外观：墨色的按钮、纸色的背景，朱红只留给你画的线；图标改成“頁”字方印。
• 没有封面的书，页页画一张：中文书是线装书，其他是布面精装。书名、作者和封面都可以自己改。
• Project Gutenberg 的中文书排得像印刷书：段首缩两格、段落之间不空行；目录没有章回时，从正文里找出来。
• 首页放大正在读的书；页脚写着本章还剩几页、大约几分钟。
• 修正：一个文件里有好几章的书，页脚章名和目录页码会出错；从目录跳章有时停在前面几页，竖排时还可能停在两页之间；画的线在换字号、打开面板或回到那一章之后，会从页面上消失。
• 排版细节：竖排居中、排到最后一行；首字放大不再多占一行；书中插图不会跑到下一页；简体弯引号旁不再有空隙。
```

## Store listings

The text of each listing, field by field. Each block is the field's exact text, to paste as it is: the descriptions use • for their lists, each line of **Product features** is one feature, and each line of **Keywords** one keyword (at most 7, of 40 characters, 21 words in all; shoppers don't see them). Partner Center drops the keywords, without a word, unless you click somewhere else on the page after the last one and before **Save**: open the listing again to see that they are there.

The Store's search finds an app by these words, so the name and the first lines say what Pagewell is and what it opens, in the words people search with. The brand is a word of its own in every name (頁頁 電子書閱讀器, 页页 电子书阅读器, Pagewell Ebook Reader). Partner Center drops, without a word, a keyword that repeats a word of the Chinese names, so 頁頁 and 页页 are not keywords; the English listing keeps pagewell, which it accepts.

## Names and keywords for 1.9 (approved)

> **Approved by the owner on 2026-12-13 and entered in Store Submission 6** with the 1.9 package. The listings below carry the names and keywords as entered. 頁頁 and 页页 were refused as keywords once they were words of the names, so mobi 閱讀器 and MOBI阅读器 took their places.

### Keywords: the brand, in every listing

The keyword fields below already end with the brand (頁頁, 页页, pagewell), written in for the next submission on 2026-12-13; the listing live since 2026-12-11 was submitted without them. Since the names became 頁頁閱讀器 Pagewell and the like, searching 頁頁 in Taiwan, 页页 in China or pagewell in the US no longer finds Pagewell, only its full name does (market audit F1). Shoppers never see keywords, and Store policy 10.1.3 allows the app's own name.

Proposed with the 1.9 submission, one change per listing beyond the brand:

| Listing | Keywords proposed | Change from the fields below | Why |
| --- | --- | --- | --- |
| 繁體中文 | 電子書閱讀器, 電子書, 小說閱讀器, 小說, epub 閱讀器, txt 閱讀器, 頁頁 | 小說 in place of 看書 | No Store reader answers 小說, the word web-novel readers search (F7); 看書 is too broad to rank for |
| 简体中文 | 小说阅读器, 电子书阅读器, 电子书, 小说, EPUB阅读器, TXT阅读器, 页页 | 小说 in place of 看书 | The same, for mainland readers |
| English | ebook reader, epub reader, book reader, txt reader, mobi reader, pagewell, ebook | mobi reader in place of read books | 1.9 opens MOBI and AZW3; "read books" finds nothing an e-reader ranks for |

No pricing words (免費, free) and no other products' names (Kindle): policy 10.1.3 bars them. Two or three days after the listing goes live, search 頁頁, 页页 and pagewell in the Store again (`tasks/probes/store-rank.py`).

### Name: add 電子書 to the Chinese names?

Today: **頁頁閱讀器 Pagewell** (zh-TW) and **页页阅读器 Pagewell** (zh-CN). Proposed: **頁頁 電子書閱讀器** and **页页 电子书阅读器**, with the space, and without the Latin "Pagewell". The English name stays **Pagewell Ebook Reader**.

**Recommendation: yes, with the 1.9 submission, together with the keywords.**
- **Brand search (F1).** On 12/11 the old name 頁頁 Pagewell, with 頁頁 a word of its own, was first for 頁頁; two days after the rename it isn't in the top 40. The likeliest cause is the Store's word-splitting, which doesn't take 頁頁 out of 頁頁閱讀器. The space puts it back as a word. The keyword alone may fix it, but nobody knows, and the launch posts start on 12/29.
- **One certification, not two.** Keywords first and the name later, if needed, would take a second submission and another three days of certification before the launch. Both at once leaves time to check and fall back.
- **電子書 is the word Taiwan searches (F14).** The leader for 電子書閱讀器 and epub carries it in its name. 電子書閱讀器 is a category noun like "Ebook Reader", which already passed certification in the English name; it is not a string of keywords (policy 10.1.1). No format list goes in the name.
- **Pagewell can go from the Chinese names.** Nobody in Taiwan or China searches it, and another developer's app comes first for it.
- **Risk.** The two names must be reserved in Partner Center first. Certification risk is low but not nil: if a name is refused, resubmit with the keywords only. The package's display name (頁頁 Pagewell) doesn't change.

## Listing: 繁體中文

**Product name**: 頁頁 電子書閱讀器

**Description**

```text
頁頁是 Windows 的電子書閱讀器：免費、沒有廣告、不用帳號，書和畫線都沒有數量上限。可以讀 EPUB、MOBI、AZW3、PDF、TXT 和有聲書，也會唸書給你聽。

聽書
• 按「朗讀」，Windows 的語音從這一頁一路唸到書末：正在唸的句子會標出來，頁面自己翻、自己換章，直排也一樣。
• 語速、語音都能換；睡眠計時 15、30、60 分鐘或讀完本章就停。EPUB、TXT、MOBI、AZW3 都能聽。

中文書，排得像一本書
• TXT 小說：自動判斷編碼（Big5、GBK、UTF-8）、自動分章，每行硬換行的舊檔還原成完整的段落。
• 不用調設定：標點用中文字型、一律全形，行距加大、左右對齊，每一回從新的一頁開始。
• 簡體書用繁體看，還可以換成台灣用語（軟件→軟體）；繁體書也能用簡體看。只改顯示，不改檔案。
• 直排：中文的 EPUB、TXT 都能改成直書，由右往左翻頁。出版社做的直排書，開啟就是直排。

讀起來像書
• 六種紙：白紙、宣紙、霧灰、牛皮紙、青瓷、高對比，各有淺色與深色，預設跟著 Windows 的深色模式。
• 字體風格、字級、行距、邊界都能調，內附思源宋體。
• 左右翻頁，或往下捲動；視窗夠寬就兩頁並排。
• 註釋在原頁浮出來，不用翻到書末。漫畫、繪本（固定版面的 EPUB）可以由右往左翻。

讀過的，留下來
• 五色畫線、筆記、書籤，書中搜尋；畫線與筆記可以匯出成 Markdown 或純文字。
• 書摘卡片：選一段文字，排成一頁古書，蓋上藏書印，存成圖片分享。
• 閱讀目標、連續天數，和一年的閱讀回顧。
• 備份與還原：整個書櫃存成一個 ZIP，換電腦、重灌都帶得走；頁頁也每天自動留最近七天的副本。
• 書櫃放在 OneDrive、Dropbox 或 Google 雲端硬碟，多台電腦接著讀。

手邊沒有書？免費書庫有西遊記、三國演義、紅樓夢、傲慢與偏見等公版電子書（Project Gutenberg），和 LibriVox 的有聲書。

書和筆記都留在你的電腦，不蒐集任何使用資料。有版權保護（DRM）的書打不開。頁頁是自由軟體（GPL-3.0），原始碼在 GitHub。
```

**Product features**

```text
EPUB、MOBI、AZW3、PDF、TXT 電子書閱讀器，也能播放有聲書
聽書：Windows 的語音一路唸到書末，標出正在唸的句子
TXT 小說自動判斷編碼、自動分章
簡體書以繁體顯示，繁體書也能以簡體顯示
中文書改成直排，由右往左翻頁
書和畫線都沒有數量上限，沒有帳號、沒有廣告
六種紙、六種字體風格，各有淺色與深色
五色畫線、筆記、書籤、書中搜尋，可匯出成 Markdown
書摘卡片：把一段文字排成一頁書分享
閱讀目標與一年的閱讀回顧
備份與還原整個書櫃
漫畫與繪本（固定版面的 EPUB），由右往左翻
免費公版電子書與有聲書（Project Gutenberg、LibriVox）
用 OneDrive、Dropbox 或 Google 雲端硬碟同步
不蒐集資料，開源（GPL-3.0）
```

**Short description**

```text
Windows 電子書閱讀器：EPUB、MOBI、AZW3、PDF、TXT 和有聲書，也會唸書給你聽。中文直排、簡繁轉換；TXT 小說自動分章。免費、沒有廣告、不用帳號，書和畫線都沒有數量上限。
```

**Keywords**

```text
電子書閱讀器
電子書
小說閱讀器
epub 閱讀器
txt 閱讀器
小說
mobi 閱讀器
```

**Copyright and trademark info**

```text
Copyright © 2026 ryandev0505。以 GPL-3.0-or-later 授權。
```

**Developed by**: ryandev0505

## Listing: English

**Product name**: Pagewell Ebook Reader

**Description**

```text
Pagewell is an e-book reader for Windows. It's free, with no ads, no account and no limits on books or highlights. Open your EPUB, MOBI, AZW3, PDF and TXT files, listen to audiobooks, and have your books read aloud.

Read aloud
• Press Read aloud and a Windows voice reads from your page to the end of the book, marking each sentence and turning the pages for you.
• Pick the speed and the voice, and set a sleep timer for 15, 30 or 60 minutes or the end of the chapter. It reads EPUB, TXT, MOBI and AZW3.

Pages that look like a book
• Two pages side by side on a wide window, or one long scroll.
• Six papers, each light or dark: white, rice paper, mist, kraft, celadon and high contrast. The page follows Windows' dark mode.
• Type styles that suit each book. Change the size, the spacing and the margins; long words are hyphenated.
• Footnotes open on the page you're on, without a trip to the back of the book.
• Comics and picture books (fixed-layout EPUB), right to left for manga.

Keep what you read
• Highlights in five colors, notes, bookmarks and search. Export your highlights and notes as Markdown or plain text.
• Quote cards: turn a passage into an image of a printed page, ready to share.
• Reading goals, streaks and a review of your year.
• Back up your whole library to one ZIP file and restore it, on this PC or a new one. Pagewell also keeps a daily copy for the last seven days.
• Put your library in a OneDrive, Dropbox or Google Drive folder and read on from any of your PCs.

Nothing to read? Browse free classics from Project Gutenberg and free audiobooks from LibriVox.

Reading in Chinese? Chinese books are set like a printed book. Set a Chinese EPUB or TXT in vertical lines, right to left, and show Simplified characters as Traditional, or the other way round.

Your books and notes stay on your PC, and no data is collected. Books locked with DRM can't be opened. Pagewell is free software (GPL-3.0), with its source on GitHub.
```

**Product features**

```text
Reads EPUB, MOBI, AZW3, PDF and TXT e-books, and plays audiobooks
Read aloud: a Windows voice reads to the end of the book, marking each sentence
No limits on books or highlights, no account, no ads
Two pages side by side, or continuous scrolling
Six papers and six type styles, each light or dark
Highlights in five colors, notes, bookmarks and search; export to Markdown
Footnotes open on the page you're on
Comics and picture books (fixed-layout EPUB), right to left for manga
Quote cards: a passage set as a page of a book, to share
Reading goals and a review of your year
Back up and restore your whole library
Free public-domain e-books and audiobooks (Project Gutenberg, LibriVox)
Sync through OneDrive, Dropbox or Google Drive
Vertical Chinese text, and Simplified and Traditional characters
No data collected; open source (GPL-3.0)
```

**Short description**

```text
An e-book reader for Windows: EPUB, MOBI, AZW3, PDF, TXT and audiobooks, set like a real book and read aloud. Free, with no ads, no account and no limits on books or highlights.
```

**Keywords**

```text
ebook reader
epub reader
book reader
txt reader
ebook
mobi reader
pagewell
```

**Copyright and trademark info**

```text
Copyright © 2026 ryandev0505. Licensed under GPL-3.0-or-later.
```

**Developed by**: ryandev0505

## Listing: 简体中文

**Product name**: 页页 电子书阅读器

**Description**

```text
页页是 Windows 的电子书阅读器：免费、没有广告、不用登录，书和划线都没有数量上限。可以读 EPUB、MOBI、AZW3、PDF、TXT 和有声书，还会念书给你听。

打开 TXT，像翻开一本书
• 自动判断编码（GBK、Big5、UTF-8），自动分章，每行硬换行的旧文件还原成完整的段落。
• 不用改设置：段首缩两格，标点用中文字体、一律全角，行距加大、两端对齐，每一回从新的一页开始；内置思源宋体，标点位置按大陆的规范。
• 繁体书用简体看，还可以换成大陆用语（軟體→软件）。只改显示，不改文件。
• 竖排：中文的 EPUB、TXT 都能改成竖排，从右往左翻页。

听书
• 点“朗读”，Windows 的语音从这一页一路念到书末：正在念的句子会标出来，页面自己翻、自己换章，竖排也一样。
• 语速、语音都能换；定时关闭可选 15、30、60 分钟或读完本章。EPUB、TXT、MOBI、AZW3 都能听。

读起来舒服
• 六种纸：白纸、宣纸、雾灰、牛皮纸、青瓷、高对比度，各有浅色和深色，默认跟随 Windows 的深色模式。
• 字体风格、字号、行距、边距都能调。
• 左右翻页，或往下滚动；窗口够宽就两页并排。
• 注释在原页浮出来，不用翻到书末。漫画、绘本（固定版式的 EPUB）可以从右往左翻。

读过的，留下来
• 五色划线、笔记、书签，书内搜索；划线和笔记可以导出为 Markdown 或纯文本。
• 书摘卡片：选一段文字，排成一页古书，盖上藏书印，存成图片分享。
• 阅读目标、连续天数，和一年的阅读回顾。
• 备份与恢复：整个书库保存为一个 ZIP，换电脑、重装系统都能带走；页页也每天自动保留最近七天的副本。
• 书库放在 OneDrive 等云盘的文件夹里，多台电脑接着读。

手边没有书？免费书城有西游记、三国演义、红楼梦、傲慢与偏见等公版电子书（Project Gutenberg），和 LibriVox 的有声书。

书和笔记都留在你的电脑里，不收集任何使用数据。有版权保护（DRM）的书打不开。页页是自由软件（GPL-3.0），源代码在 GitHub 上。
```

**Product features**

```text
EPUB、MOBI、AZW3、PDF、TXT 电子书阅读器，也能播放有声书
TXT 小说自动判断编码、自动分章
听书：Windows 的语音一路念到书末，标出正在念的句子
书和划线都没有数量上限，没有账号、没有广告
繁体书用简体显示，简体书也能用繁体显示
中文书改成竖排，从右往左翻页
六种纸、六种字体风格，各有浅色和深色
五色划线、笔记、书签、书内搜索，可导出为 Markdown
漫画与绘本（固定版式的 EPUB），从右往左翻
书摘卡片：把一段文字排成一页书分享
阅读目标与一年的阅读回顾
备份与恢复整个书库
免费公版电子书和有声书（Project Gutenberg、LibriVox）
用云盘文件夹在多台电脑之间同步
不收集数据，开源（GPL-3.0）
```

**Short description**

```text
Windows 电子书阅读器：EPUB、MOBI、AZW3、PDF、TXT 和有声书，还会念书给你听。TXT 小说自动分章，排得像一本书；支持竖排和繁简转换。免费、没有广告、不用登录，书和划线都没有数量上限。
```

**Keywords**

```text
小说阅读器
电子书阅读器
电子书
EPUB阅读器
TXT阅读器
小说
MOBI阅读器
```

**Copyright and trademark info**

```text
Copyright © 2026 ryandev0505。采用 GPL-3.0-or-later 许可证。
```

**Developed by**: ryandev0505

## Listings for 1.10

> **In the Store since 1.10.1 (2026-12-20).** These took the place of the listings above. The 繁體中文 product name goes back to **頁頁 Pagewell**: with it, a search for 頁頁 found Pagewell first in Taiwan (2026-12-11); under 頁頁 電子書閱讀器 that search found nothing, and the generic words ranked no better (2026-12-15 and 12-17). The other product names, the copyright line and the developer stay as they are. Each listing changes one keyword, for what 1.10 opens: 漫畫閱讀器 in place of mobi 閱讀器, 漫画阅读器 in place of MOBI阅读器, and cbz reader in place of mobi reader. (That is a guess at what someone with such a file types: check it with `tasks/probes/store-rank.py` after the release.) None repeats 頁頁 or 页页, which Partner Center drops without a word. After saving, open each listing again and count its seven keywords.

### 1.10: 繁體中文

**What's new**

```text
讀到不懂的字詞，不用離開書：選起來按「查字典」，解釋就開在那一行旁邊。
• 查字典：中文查教育部《重編國語辭典修訂本》，英文查英漢字典。第一次查的時候下載，之後離線也能查，查了什麼不會傳到任何地方。
• 漫畫與 FB2：CBZ 和裝著圖片的 ZIP 直接打開，兩頁並排，日本漫畫可以從右往左翻；FB2 電子書也能讀；加入 MP3 有聲書時，會讀出書名、作者和封面。
• 讀起來更順：改字級、改視窗大小都留在原來那一頁；註釋開在那一行旁邊，不擋住正在讀的字；頁碼數好了才顯示；雙擊就選對中文詞；英文書的字距更勻稱，俄文、希臘文也和英文同一種字型。
一樣免費：書和畫線都沒有數量上限，沒有廣告，不用帳號。
```

**Description**

```text
頁頁是 Windows 的電子書閱讀器：免費、沒有廣告、不用帳號，書和畫線都沒有數量上限。可以讀 EPUB、MOBI、AZW3、FB2、PDF、TXT、漫畫（CBZ）和有聲書，會唸書給你聽，也能在書裡查字典。

查字典，不用離開書
• 選一個字詞按「查字典」，解釋就開在那一行旁邊，直排也一樣。
• 中文查教育部《重編國語辭典修訂本》，英文查 ECDICT 英漢字典，變化形也查得到原形。
• 字典各下載一次，之後離線也能查，查了什麼不會傳到任何地方。

聽書
• 按「朗讀」，Windows 的語音從這一頁一路唸到書末：正在唸的句子會標出來，頁面自己翻、自己換章，直排也一樣。
• 語速、語音都能換；睡眠計時 15、30、60 分鐘或讀完本章就停。EPUB、TXT、MOBI、AZW3 都能聽。

中文書，排得像一本書
• TXT 小說：自動判斷編碼（Big5、GBK、UTF-8）、自動分章，每行硬換行的舊檔還原成完整的段落。
• 不用調設定：標點用中文字型、一律全形，行距加大、左右對齊，每一回從新的一頁開始。
• 簡體書用繁體看，還可以換成台灣用語（軟件→軟體）；繁體書也能用簡體看。只改顯示，不改檔案。
• 直排：中文的 EPUB、TXT 都能改成直書，由右往左翻頁。出版社做的直排書，開啟就是直排。

漫畫
• CBZ 和裝著圖片的 ZIP 直接打開：兩頁並排，跨頁的大圖攤開來看。
• 日本漫畫可以從右往左翻，每本書各自記住。固定版面的 EPUB 漫畫、繪本也能讀。

讀起來像書
• 六種紙：白紙、宣紙、霧灰、牛皮紙、青瓷、高對比，各有淺色與深色，預設跟著 Windows 的深色模式。
• 字體風格、字級、行距、邊界都能調，內附思源宋體。
• 左右翻頁，或往下捲動；視窗夠寬就兩頁並排。
• 註釋開在那一行旁邊，不用翻到書末。

讀過的，留下來
• 五色畫線、筆記、書籤，書中搜尋；畫線與筆記可以匯出成 Markdown 或純文字。
• 書摘卡片：選一段文字，排成一頁古書，蓋上藏書印，存成圖片分享。
• 閱讀目標、連續天數，和一年的閱讀回顧。
• 備份與還原：整個書櫃存成一個 ZIP，換電腦、重灌都帶得走；頁頁也每天自動留最近七天的副本。
• 書櫃放在 OneDrive、Dropbox 或 Google 雲端硬碟，多台電腦接著讀。

手邊沒有書？免費書庫有西遊記、三國演義、紅樓夢、傲慢與偏見等公版電子書（Project Gutenberg），和 LibriVox 的有聲書。

書和筆記都留在你的電腦，不蒐集任何使用資料。有版權保護（DRM）的書打不開。頁頁是自由軟體（GPL-3.0），原始碼在 GitHub。
```

**Product features**

```text
EPUB、MOBI、AZW3、FB2、PDF、TXT 電子書閱讀器，也能看漫畫、聽有聲書
查字典：選一個字詞，解釋就開在那一行旁邊；教育部國語辭典與英漢字典，下載一次，離線也能查
聽書：Windows 的語音一路唸到書末，標出正在唸的句子
TXT 小說自動判斷編碼、自動分章
簡體書以繁體顯示，繁體書也能以簡體顯示
中文書改成直排，由右往左翻頁
漫畫（CBZ、裝著圖片的 ZIP）與繪本：兩頁並排，可以由右往左翻
書和畫線都沒有數量上限，沒有帳號、沒有廣告
六種紙、六種字體風格，各有淺色與深色
五色畫線、筆記、書籤、書中搜尋，可匯出成 Markdown
書摘卡片：把一段文字排成一頁書分享
閱讀目標與一年的閱讀回顧
備份與還原整個書櫃，也能用 OneDrive、Dropbox 或 Google 雲端硬碟同步
免費公版電子書與有聲書（Project Gutenberg、LibriVox）
不蒐集資料，開源（GPL-3.0）
```

**Short description**

```text
Windows 電子書閱讀器：EPUB、MOBI、AZW3、FB2、PDF、TXT、漫畫和有聲書，會唸書給你聽，也能離線查字典。中文直排、簡繁轉換；TXT 小說自動分章。免費、沒有廣告、不用帳號，書和畫線都沒有數量上限。
```

**Keywords**

```text
電子書閱讀器
電子書
小說閱讀器
epub 閱讀器
txt 閱讀器
小說
漫畫閱讀器
```

### 1.10: English

**What's new**

```text
Look a word up without leaving your page: select it, choose Look up, and its entry opens beside the line.
• Dictionaries: English words with definitions in English and glosses in Chinese, and Chinese words from the Revised Mandarin Chinese Dictionary of Taiwan's Ministry of Education. Each is downloaded the first time you need it; after that, every lookup stays on your PC.
• Comics and FB2: CBZ files and ZIPs of pictures open with two pages side by side, and manga can turn right to left. FB2 books open too, and MP3 audiobooks you add bring their title, author and cover.
• Easier reading: your page stays put when you change the text size or the window; a note opens beside its line, clear of the words you're reading; page numbers appear once they're counted; justified English is spaced more evenly; and Russian and Greek match the English typeface.
Still free: no limits on books or highlights, no ads, no account.
```

**Description**

```text
Pagewell is an e-book reader for Windows. It's free, with no ads, no account and no limits on books or highlights. Open your EPUB, MOBI, AZW3, FB2, PDF and TXT files and your comics (CBZ), listen to audiobooks, have your books read aloud, and look words up as you read.

Look words up
• Select a word and choose Look up: its entry opens beside the line, so you never leave the page.
• English words come with definitions in English and glosses in Chinese (ECDICT), and a form finds its word: "countenances" finds countenance. Chinese words use the Revised Mandarin Chinese Dictionary of Taiwan's Ministry of Education.
• You download each dictionary once. After that, lookups work offline and stay on your PC.

Read aloud
• Press Read aloud and a Windows voice reads from your page to the end of the book, marking each sentence and turning the pages for you.
• Pick the speed and the voice, and set a sleep timer for 15, 30 or 60 minutes or the end of the chapter. It reads EPUB, TXT, MOBI and AZW3.

Pages that look like a book
• Two pages side by side on a wide window, or one long scroll.
• Six papers, each light or dark: white, rice paper, mist, kraft, celadon and high contrast. The page follows Windows' dark mode.
• Type styles that suit each book. Change the size, the spacing and the margins; long words are hyphenated.
• Footnotes open beside their line, without a trip to the back of the book.

Comics
• CBZ files, and ZIPs of pictures, open with two pages side by side and double-page art across both.
• Manga can turn right to left, remembered for each book. Comics and picture books in fixed-layout EPUB open too.

Keep what you read
• Highlights in five colors, notes, bookmarks and search. Export your highlights and notes as Markdown or plain text.
• Quote cards: turn a passage into an image of a printed page, ready to share.
• Reading goals, streaks and a review of your year.
• Back up your whole library to one ZIP file and restore it, on this PC or a new one. Pagewell also keeps a daily copy for the last seven days.
• Put your library in a OneDrive, Dropbox or Google Drive folder and read on from any of your PCs.

Nothing to read? Browse free classics from Project Gutenberg and free audiobooks from LibriVox.

Reading in Chinese? Chinese books are set like a printed book. Set a Chinese EPUB or TXT in vertical lines, right to left, and show Simplified characters as Traditional, or the other way round.

Your books and notes stay on your PC, and no data is collected. Books locked with DRM can't be opened. Pagewell is free software (GPL-3.0), with its source on GitHub.
```

**Product features**

```text
Reads EPUB, MOBI, AZW3, FB2, PDF and TXT e-books, opens comics and plays audiobooks
Look a word up beside its line, in English and Chinese dictionaries that work offline once downloaded
Read aloud: a Windows voice reads to the end of the book, marking each sentence
No limits on books or highlights, no account, no ads
Two pages side by side, or continuous scrolling
Comics (CBZ, ZIPs of pictures) and picture books, right to left for manga
Six papers and six type styles, each light or dark
Highlights in five colors, notes, bookmarks and search; export to Markdown
Footnotes open beside their line
Quote cards: a passage set as a page of a book, to share
Reading goals and a review of your year
Back up and restore your whole library, or sync it through OneDrive, Dropbox or Google Drive
Free public-domain e-books and audiobooks (Project Gutenberg, LibriVox)
Vertical Chinese text, and Simplified and Traditional characters
No data collected; open source (GPL-3.0)
```

**Short description**

```text
An e-book reader for Windows: EPUB, MOBI, AZW3, FB2, PDF, TXT, comics and audiobooks, set like a real book, read aloud, with dictionaries that work offline. Free, with no ads, no account and no limits on books or highlights.
```

**Keywords**

```text
ebook reader
epub reader
book reader
txt reader
ebook
cbz reader
pagewell
```

### 1.10: 简体中文

**What's new**

```text
读英文书遇到生词，不用离开书：选中单词点“查词典”，释义就打开在那一行旁边。
• 查词典：英汉词典，中文、英文释义都有，变化形也能查到原形。第一次查的时候下载，之后离线也能查，查了什么不会传到任何地方。
• 漫画和 FB2：CBZ 和装着图片的 ZIP 直接打开，两页并排，日本漫画可以从右往左翻；FB2 电子书也能读；添加 MP3 有声书时，会读出书名、作者和封面。
• 读起来更顺：改字号、改窗口大小都留在原来那一页；注释打开在那一行旁边，不挡住正在读的字；页码数好了才显示；问号、冒号挨着引号时不再空一大格；双击就选对中文词。
依然免费：书和划线都没有数量上限，没有广告，不用登录。
```

**Description**

```text
页页是 Windows 的电子书阅读器：免费、没有广告、不用登录，书和划线都没有数量上限。可以读 EPUB、MOBI、AZW3、FB2、PDF、TXT、漫画（CBZ）和有声书，会念书给你听，读英文书还能随手查词典。

打开 TXT，像翻开一本书
• 自动判断编码（GBK、Big5、UTF-8），自动分章，每行硬换行的旧文件还原成完整的段落。
• 不用改设置：段首缩两格，标点用中文字体、一律全角，行距加大、两端对齐，每一回从新的一页开始；内置思源宋体，标点位置按大陆的规范。
• 繁体书用简体看，还可以换成大陆用语（軟體→软件）。只改显示，不改文件。
• 竖排：中文的 EPUB、TXT 都能改成竖排，从右往左翻页。

查英文单词，不用离开书
• 选中单词点“查词典”，释义就打开在那一行旁边，中文、英文释义都有（ECDICT 英汉词典）。
• 变化形也能查到原形：查 countenances，找到 countenance。
• 词典下载一次，之后离线也能查，查了什么不会传到任何地方。

听书
• 点“朗读”，Windows 的语音从这一页一路念到书末：正在念的句子会标出来，页面自己翻、自己换章，竖排也一样。
• 语速、语音都能换；定时关闭可选 15、30、60 分钟或读完本章。EPUB、TXT、MOBI、AZW3 都能听。

漫画
• CBZ 和装着图片的 ZIP 直接打开：两页并排，跨页大图摊开来看。
• 日本漫画可以从右往左翻，每本书各自记住。固定版式的 EPUB 漫画、绘本也能读。

读起来舒服
• 六种纸：白纸、宣纸、雾灰、牛皮纸、青瓷、高对比度，各有浅色和深色，默认跟随 Windows 的深色模式。
• 字体风格、字号、行距、边距都能调。
• 左右翻页，或往下滚动；窗口够宽就两页并排。
• 注释打开在那一行旁边，不用翻到书末。

读过的，留下来
• 五色划线、笔记、书签，书内搜索；划线和笔记可以导出为 Markdown 或纯文本。
• 书摘卡片：选一段文字，排成一页古书，盖上藏书印，存成图片分享。
• 阅读目标、连续天数，和一年的阅读回顾。
• 备份与恢复：整个书库保存为一个 ZIP，换电脑、重装系统都能带走；页页也每天自动保留最近七天的副本。
• 书库放在 OneDrive 等云盘的文件夹里，多台电脑接着读。

手边没有书？免费书城有西游记、三国演义、红楼梦、傲慢与偏见等公版电子书（Project Gutenberg），和 LibriVox 的有声书。

书和笔记都留在你的电脑里，不收集任何使用数据。有版权保护（DRM）的书打不开。页页是自由软件（GPL-3.0），源代码在 GitHub 上。
```

**Product features**

```text
EPUB、MOBI、AZW3、FB2、PDF、TXT 电子书阅读器，也能看漫画、听有声书
TXT 小说自动判断编码、自动分章
查英文单词：释义打开在那一行旁边，中文、英文释义都有；词典下载一次，离线也能查
听书：Windows 的语音一路念到书末，标出正在念的句子
书和划线都没有数量上限，没有账号、没有广告
繁体书用简体显示，简体书也能用繁体显示
中文书改成竖排，从右往左翻页
漫画（CBZ、装着图片的 ZIP）与绘本：两页并排，可以从右往左翻
六种纸、六种字体风格，各有浅色和深色
五色划线、笔记、书签、书内搜索，可导出为 Markdown
书摘卡片：把一段文字排成一页书分享
阅读目标与一年的阅读回顾
备份与恢复整个书库，也能用云盘文件夹在多台电脑之间同步
免费公版电子书和有声书（Project Gutenberg、LibriVox）
不收集数据，开源（GPL-3.0）
```

**Short description**

```text
Windows 电子书阅读器：EPUB、MOBI、AZW3、FB2、PDF、TXT、漫画和有声书，会念书给你听，读英文书能离线查词典。TXT 小说自动分章，排得像一本书；支持竖排和繁简转换。免费、没有广告、不用登录，书和划线都没有数量上限。
```

**Keywords**

```text
小说阅读器
电子书阅读器
电子书
EPUB阅读器
TXT阅读器
小说
漫画阅读器
```

## Listings for 1.11

Everything not given here stays as it is under [Listings for 1.10](#listings-for-110): the names, the keywords and the pictures too.

### 1.11: 繁體中文

**What's new**

```text
中文長篇開得更快，.txt 小說排得更整齊，漫畫和 PDF 也更好讀。
• 更快：長篇中文小說，開書的時間少了四成到一半，換章節幾乎不用等。
• .txt 小說：認得更多章節寫法，像「1.」「【第一章】」「番外」；檔案裡壞了一個字，不會再整本變成亂碼。
• 你的字型：閱讀設定列得出這台電腦安裝的字型，中文書會先列中文字型。
• 漫畫：按住 Ctrl 滾動滾輪就能放大。整個資料夾的圖片，拖進來就能讀。
• PDF：一次看一頁或兩頁都行，會記得你讀到頁面的哪裡；點了引用，一鍵就能回來。
• 觸控螢幕：滑一下，或點左右兩側，就能翻頁。
• 畫線跟著原文：書檔換了版本，畫線和書籤會回到原來那句話（PDF 除外），找不到的也留在筆記裡。
• 找得到：書櫃可以一次打好幾個詞，順序不拘；在書裡搜尋不分繁體簡體。
• 免費書庫：多了孟子、古文觀止、世說新語、三俠五義和東周列國志。
也修好了選擇捲動時直排書和漫畫滾輪沒反應、編輯資訊讓書櫃變空白等問題。
一樣免費：書和畫線都沒有數量上限，沒有廣告，不用帳號。
```

**Description**, the line on type under 讀起來像書:

```text
• 字體風格、字級、行距、邊界都能調，內附思源宋體，也能用電腦裡安裝的字型。
```

**Product features**, the line on papers:

```text
六種紙、六種字體風格，各有淺色與深色；也能用電腦裡安裝的字型
```

### 1.11: English

**What's new**

```text
Long Chinese books open faster, text files are set better, and comics and PDFs are easier to read.
• Faster: a long Chinese novel opens in 40 to 50% less time, and another chapter is there almost at once.
• Text files: chapters written the way web novels write them are found, and one damaged letter no longer turns a whole book into gibberish.
• Your own fonts: the reading settings list the fonts installed on your PC.
• Comics: hold Ctrl and turn the wheel to enlarge a page. Drop a folder of pictures on the library to read it.
• PDFs: one page at a time or two, open where you left them on the page, with a way back after a link.
• Touch: swipe, or tap near a side, to turn the page.
• Highlights that find their words when a book's file is replaced (not in PDFs). Any that can't be found stay in your notes.
• Search: type several words in any order in the library; in a book, Chinese is found in Simplified or Traditional characters.
• Free Books: five more Chinese classics: 孟子, 古文觀止, 世說新語, 三俠五義 and 東周列國志.
Also fixed: the wheel did nothing in vertical books and comics when you had chosen to scroll, and Edit info could leave the library blank.
Still free: no limits on books or highlights, no ads, no account.
```

**Description**, the line on type styles:

```text
• Type styles that suit each book, or a font installed on your PC. Change the size, the spacing and the margins; long words are hyphenated.
```

**Product features**, the line on papers:

```text
Six papers and six type styles, each light or dark, and the fonts installed on your PC
```

### 1.11: 简体中文

**What's new**

```text
中文长篇打开得更快，.txt 小说排得更整齐，漫画和 PDF 也更好读。
• 更快：长篇中文小说，打开的时间少了四成到一半，换章节几乎不用等。
• .txt 小说：认得更多章节写法，像“1.”“【第一章】”“番外”；文件里坏了一个字，不会再整本变成乱码。
• 你的字体：阅读设置能列出这台电脑上安装的字体，中文书会先列中文字体。
• 漫画：按住 Ctrl 滚动滚轮就能放大。整个文件夹的图片，拖进来就能读。
• PDF：一次看一页或两页都行，会记得你读到页面的哪里；点了引用，一键就能回来。
• 触摸屏：滑一下，或点左右两侧，就能翻页。
• 划线跟着原文：书的文件换了版本，划线和书签会回到原来那句话（PDF 除外），找不到的也留在笔记里。
• 搜得到：书库可以一次输入好几个词，顺序不限；在书里搜索不分繁体简体。
• 免费书城：多了孟子、古文观止、世说新语、三侠五义和东周列国志。
也修好了选择滚动时竖排书和漫画滚轮没反应、编辑信息让书库变空白等问题。
一样免费：书和划线都没有数量上限，没有广告，不用账号。
```

**Description**, the line on type:

```text
• 字体风格、字号、行距、边距都能调，也能用电脑里安装的字体。
```

**Product features**, the line on papers:

```text
六种纸、六种字体风格，各有浅色和深色；也能用电脑里安装的字体
```
