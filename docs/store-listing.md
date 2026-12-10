# Microsoft Store

How Pagewell goes into the Microsoft Store, and the text of its Store listing.

## Publishing

1. Register as an individual developer at [Partner Center](https://partner.microsoft.com/dashboard/registration). Registration is free and uses a personal Microsoft account.
2. In Partner Center, create a new app and reserve the name **頁頁 Pagewell**, and **页页 Pagewell** for the Simplified Chinese listing. The English listing uses 頁頁 Pagewell too: plain "Pagewell" is another developer's.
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

Each listing takes its own screenshots, in this order, from `release/store-screenshots/<language>/`. The first is the showcase of quote cards (2400×1060, from `npx tsx e2e/card-shots.ts`); the others are README screenshots (`npx tsx e2e/docs-shots.ts`, 1860×1230 at 1.5×) copied there with a number in front.

| | 繁體中文 (zh-TW) | English (en-US) | 简体中文 (zh-CN) |
| --- | --- | --- | --- |
| 1 | `01-showcase.png` | `01-showcase-en.png` | `01-showcase-zh-CN.png` |
| 2 | `vertical.png` | `reader-en.png` | `vertical-zh-CN.png` |
| 3 | `chinese.png` | `library-en.png` | `library-zh-CN.png` |
| 4 | `library.png` | `vertical.png` | `chinese-zh-CN.png` |
| 5 | `free-books.png` | `comic-en.png` | `comic-zh-CN.png` |
| 6 | `notes.png` | `book-note-en.png` | `book-note-zh-CN.png` |
| 7 | `comic.png` | | |
| 8 | `book-note.png` | | |

### What's new

The text for **What's new in this version** in each listing.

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
• A book with slips in its markup, as home-made EPUBs often have, is shown whole; a chapter used to stop at the first one, the rest of it missing.
• EPUBs without their contents file, with a chapter missing, with files named in another case, or zipped along with their folder now open; so do those with an & in the title.
• A book that can't be opened no longer keeps the ones added after it waiting a minute for their titles and covers.

1.8
• A book opens again where you left it; a book in Simplified characters (every TXT file among them) opened at its beginning each time.
• Books made in vertical lines open in them, notes open on the page you're on, and comics and picture books can be read, right to left in a manga.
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
• A book opens again where you left it; a book in Simplified characters (every TXT file among them) opened at its beginning each time.
• Books their publishers made in vertical lines (vertical EPUBs from Taiwan and Japan) open in them, with the cover and full-page plates in the middle of the page; before, the first page was askew and the rest blank.
• Notes open where you are: click a note's mark to read it, without a trip to the back of the book. After a jump, the footer offers "Back to page N".
• Comics and picture books (fixed-layout EPUBs) can be read: two pages meeting at the fold, and in a manga the left arrow goes on.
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

The text of each listing as it is in Partner Center (Submission 2, live since 2026-12-05), field by field. Each block is the field's exact text, to paste as it is: the descriptions use • for their lists, and each line of **Product features** is one feature. **Keywords** are empty in all three listings.

## Listing: 繁體中文

**Product name**: 頁頁 Pagewell

**Description**

```text
頁頁是 Windows 上的電子書閱讀器，把中文書排得像一本好書。可以讀 EPUB、PDF 和 TXT，也能聽有聲書。

中文書讀起來像書：
• 直排：任何中文書都能改成直書，每行隨視窗高度最多 40 字，由右往左翻頁。
• 內附思源宋體，簡體字和繁體字各用自己的字形與標點。
• 簡體書可以用繁體顯示，繁體書也能以簡體顯示；畫線和筆記的位置不受影響。
• 中文和英文、數字之間自動留一點空隙，掃描書在字與字之間多出的空白會清掉。

紙張和字體分開選：白紙、宣紙、霧灰、牛皮紙、青瓷、高對比，每種都有淺色與深色；字體有原書、書卷、典雅、清晰、明體、黑體。

分享出去的每一張圖都是一頁書：選一段文字做成書摘卡片，用古書的版框與界行排，你的筆記寫成旁邊的朱批，蓋上頁頁的藏書印。年底把一年的閱讀做成一頁版權頁、一張朱筆圈點的讀書日曆和一頁讀畢書目。

畫線、筆記和書籤；閱讀目標；同步資料夾讓多台電腦共用書庫。

免費書庫：Project Gutenberg 的公版電子書和 LibriVox 的有聲書。

沒有帳號、沒有廣告，也不蒐集任何使用資料。頁頁是自由軟體（GPL-3.0），原始碼在 GitHub。
```

**Product features**

```text
任何中文書都能直排閱讀
內附思源宋體，簡體與繁體各用自己的字形與標點
簡體書以繁體顯示，繁體書也能以簡體顯示
紙張與字體分開選：六種紙、六種字體，各有淺色與深色
書摘卡片：把一段文字排成一頁書，蓋上藏書印分享
閱讀回顧：一年的閱讀做成版權頁、讀書日曆與讀畢書目
免費公版電子書與有聲書（Project Gutenberg、LibriVox）
沒有帳號、廣告或資料蒐集，開源免費（GPL-3.0）
```

**Short description**

```text
把中文書排得像一本好書的 Windows 電子書閱讀器：任何書都能直排，簡繁互轉，分享的書摘是一頁蓋著藏書印的書。
```

**Copyright and trademark info**

```text
Copyright © 2026 ryandev0505。以 GPL-3.0-or-later 授權。
```

**Developed by**: ryandev0505

## Listing: English

**Product name**: 頁頁 Pagewell

**Description**

```text
Pagewell (頁頁, "page after page") is an e-book reader for Windows that sets a page the way a good book does. It reads EPUB, PDF and TXT, and plays audiobooks.

Typesetting comes first:
• Two pages side by side on a wide window, lines kept to about 70 characters, and hyphenation that works.
• Choose the paper and the type separately: white, rice paper, mist, kraft, celadon and high contrast, each light or dark; the book's own type, classic, elegant, clear, or a Chinese serif or sans.
• Chinese books read like books: set any of them in vertical lines, read right to left; Simplified and Traditional characters each in their own type (Noto Serif built in); show a book in the other set of characters, with highlights and notes staying on their words.

What you share is a page of a book: make a passage into a quote card, set in the frame of an old book's page with your note in the margin in vermilion and the 頁頁 seal at the foot. At the end of the year, make your reading into a colophon, a calendar with a circle round every day you read, and a contents page of the books you finished.

Highlights, notes and bookmarks; reading goals; a sync folder to share your library between PCs.

Free books: public-domain e-books from Project Gutenberg and audiobooks from LibriVox.

No accounts, no ads, and no data collected. Pagewell is free software (GPL-3.0), with its source on GitHub. In English, Traditional Chinese and Simplified Chinese.
```

**Product features**

```text
Six papers and six type styles, chosen separately, each light or dark
Vertical text for any Chinese book, read right to left
Simplified and Traditional Chinese, each in its own type, either shown as the other
Quote cards: a passage set as a page of a book, to share
Reading review: your year as a colophon, a calendar of the days you read and your books finished
Free public-domain e-books and audiobooks (Project Gutenberg, LibriVox)
No accounts, ads or data collection; free and open source (GPL-3.0)
```

**Short description**

```text
An e-book reader for Windows that sets a page the way a good book does: vertical Chinese text, papers and type chosen separately, and quote cards that look like a page of a book.
```

**Copyright and trademark info**

```text
Copyright © 2026 ryandev0505. Licensed under GPL-3.0-or-later.
```

**Developed by**: ryandev0505

## Listing: 简体中文

**Product name**: 页页 Pagewell

**Description**

```text
页页是 Windows 上的电子书阅读器，把中文书排得像一本好书。能读 EPUB、PDF 和 TXT，也能听有声书。

中文书读起来像书：
• 竖排：任何中文书都能改成竖排，每行随窗口高度最多 40 字，从右往左翻页。
• 简体字用简体字形排：内置思源宋体 SC，标点位置按大陆的规范，竖排时句号、逗号在右上角。
• 繁体书可以用简体显示，还可以打开“大陆用语”（例如把軟體显示为软件）；划线和笔记的位置不受影响。
• 中文和英文、数字之间自动留一点空隙，扫描书在字与字之间多出的空格会被清掉。

纸张和字体风格分开选：白纸、宣纸、雾灰、牛皮纸、青瓷、高对比，每种都有浅色和深色；字体风格有原书、书卷、典雅、清晰、宋体、黑体。

分享出去的每一张图都是一页书：选中一段文字做成书摘卡片，用古书的版框和界行排，你的笔记写成旁边的朱批，盖上页页的藏书印。年底把一年的阅读做成一页版权页、一张朱笔圈点的读书日历和一页读毕书目。

划线、笔记和书签；阅读目标；同步文件夹让多台电脑共用书库。

免费书城：Project Gutenberg 的公版电子书和 LibriVox 的有声书。

没有账号、没有广告，也不收集任何使用数据。页页是自由软件（GPL-3.0），源代码在 GitHub 上。
```

**Product features**

```text
任何中文书都能竖排阅读
内置思源宋体，简体和繁体各用自己的字形与标点
繁体书可以用简体显示，可选大陆用语
纸张和字体风格分开选：六种纸、六种字体风格，各有浅色和深色
书摘卡片：把一段文字排成一页书，盖上藏书印分享
阅读回顾：一年的阅读做成版权页、读书日历和读毕书目
免费公版电子书和有声书（Project Gutenberg、LibriVox）
没有账号、广告或数据收集，开源免费（GPL-3.0）
```

**Short description**

```text
把中文书排得像一本好书的 Windows 电子书阅读器：任何书都能竖排，简体字用简体字形，分享的书摘是一页盖着藏书印的书。
```

**Copyright and trademark info**

```text
Copyright © 2026 ryandev0505。采用 GPL-3.0-or-later 许可证。
```

**Developed by**: ryandev0505
