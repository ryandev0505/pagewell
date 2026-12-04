# Microsoft Store

How Pagewell goes into the Microsoft Store, and the text of its Store listing.

## Publishing

1. Register as an individual developer at [Partner Center](https://partner.microsoft.com/dashboard/registration). Registration is free and uses a personal Microsoft account.
2. In Partner Center, create a new app and reserve the name **頁頁 Pagewell** (and **页页 Pagewell** for Simplified Chinese and **Pagewell** for English, if it asks for one per language).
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
| 5 | `free-books.png` | | |
| 6 | `notes.png` | | |

### What's new

The text for **What's new in this version** in each listing.

1.7 (繁體中文):

> - 新的外觀：墨色的按鈕、紙色的背景，朱紅只留給你畫的線；圖示改成「頁」字方印。
> - 沒有封面的書，頁頁畫一張：中文書是線裝書，其他是布面精裝。書名、作者和封面都能自己改。
> - Project Gutenberg 的中文書排得像印刷書：段首縮兩格、段落之間不空行；目錄沒有章回時，從內文找出來。
> - 首頁放大正在讀的書；頁尾寫著本章還剩幾頁、大約幾分鐘。
> - 修正：一個檔案裡有好幾章的書，頁尾章名和目錄頁碼會錯；從目錄跳章有時停在前面幾頁，直排時還可能停在兩頁之間；畫的線在換字級、打開面板或回到那一章之後，會從頁面上消失。
> - 排版細節：直排置中、排到最後一行；首字放大不再多佔一行；書中插圖不會跑到下一頁。

1.7 (English):

> - A new look: ink for the controls, paper behind, vermilion only for what you mark; the icon is a seal with 頁 cut into it.
> - A book without a cover gets one drawn: thread-bound for a Chinese title, cloth for any other. Change a book's title, author and cover yourself.
> - Chinese books from Project Gutenberg are set as a printed book: paragraphs indented two characters with no space between them, and the chapters found in the text when the contents list none.
> - Home opens on the book you're reading; the footer shows the pages left in the chapter and about how long they take.
> - Fixed: in books with several chapters in one file, the footer and the contents named the wrong chapter and page; a jump from the contents could stop a few pages early, or in vertical lines across two pages; a highlight could vanish from the page after a change of type, with a panel open, or on coming back to its chapter.
> - Finer typesetting: vertical text centred and run to its last line; a large first letter no longer holds an extra line; illustrations stay on their page.

1.7 (简体中文):

> - 新的外观：墨色的按钮、纸色的背景，朱红只留给你画的线；图标改成“頁”字方印。
> - 没有封面的书，页页画一张：中文书是线装书，其他是布面精装。书名、作者和封面都可以自己改。
> - Project Gutenberg 的中文书排得像印刷书：段首缩两格、段落之间不空行；目录没有章回时，从正文里找出来。
> - 首页放大正在读的书；页脚写着本章还剩几页、大约几分钟。
> - 修正：一个文件里有好几章的书，页脚章名和目录页码会出错；从目录跳章有时停在前面几页，竖排时还可能停在两页之间；画的线在换字号、打开面板或回到那一章之后，会从页面上消失。
> - 排版细节：竖排居中、排到最后一行；首字放大不再多占一行；书中插图不会跑到下一页；简体弯引号旁不再有空隙。

## Listing: 繁體中文

**名稱**：頁頁 Pagewell

**簡短說明**（Store 搜尋結果用）

Windows 上的電子書閱讀器，認真對待中文排版：直排、簡體以繁體顯示、紙張與字體分開選。

**說明**

頁頁是 Windows 的電子書閱讀器，可以讀 EPUB、PDF 和 TXT，也能聽有聲書。

中文書讀起來像書：
- 直排：任何中文書都能改成直書，由右往左翻頁。
- 簡體書可以用繁體顯示（繁體書也能以簡體顯示），畫線和筆記的位置不受影響。
- 中文和英文、數字之間自動留一點空隙。

紙張和字體分開選：白紙、宣紙、霧灰、牛皮紙、青瓷、高對比，每種都有淺色與深色；字體有原書、書卷、典雅、清晰、明體、黑體。

畫線、筆記和書籤；選一段文字就能做成書摘卡片，用你的紙張和字體，複製或存成圖片分享。年底可以看閱讀回顧：讀了多久、哪些日子讀了書、讀完了哪些書。

免費書庫：Project Gutenberg 的公版電子書和 LibriVox 的有聲書。

沒有帳號、沒有廣告，也不蒐集任何使用資料。頁頁是自由軟體（GPL-3.0），原始碼在 GitHub。

**功能重點**（每項 200 字以內）
- 任何中文書都能直排閱讀
- 簡體書以繁體顯示
- 紙張與字體分開選，六種紙、六種字體
- 書摘卡片：把一段文字做成圖片分享
- 閱讀回顧：一年或一個月的閱讀，做成卡片
- 免費公版電子書與有聲書
- 沒有帳號、廣告或資料蒐集

**搜尋關鍵字**：電子書, EPUB, 閱讀器, 直排, 繁體

## Listing: English

**Name**: Pagewell

**Short description**

An e-book reader for Windows that takes Chinese typesetting seriously: vertical text, Simplified shown in Traditional, and papers and type chosen separately.

**Description**

Pagewell is an e-book reader for Windows. It reads EPUB, PDF and TXT, and plays audiobooks.

Chinese books read like books:
- Vertical text: set any Chinese book in vertical lines, read right to left.
- Show a Simplified Chinese book in Traditional characters. Highlights and notes stay on their words.
- A narrow space between Chinese and Latin text.

Pick the paper and the type separately: white, rice paper, mist, kraft, celadon and high contrast, each light or dark; and the book's own type, classic, elegant, clear, or a Chinese serif or sans.

Highlights, notes and bookmarks. Select a passage to make a quote card in your paper and type, then copy or save it to share. At the end of the year, see your reading review: how long you read, on which days, and the books you finished.

Free books: public-domain e-books from Project Gutenberg and audiobooks from LibriVox.

No accounts, no ads, and no data collected. Pagewell is free software (GPL-3.0), with its source on GitHub.

**Product features**
- Vertical text for any Chinese book
- Simplified Chinese shown in Traditional characters
- Six papers and six type styles, chosen separately
- Quote cards: a passage as an image to share
- Reading review: a year or a month of reading, as cards
- Free public-domain e-books and audiobooks
- No accounts, ads or data collection

**Search terms**: ebook, EPUB, reader, vertical text, Chinese

## Listing: 简体中文

**名称**：页页 Pagewell

**简短说明**

Windows 上的电子书阅读器，认真对待中文排版：竖排、简体字用简体字形、繁体书可以用简体读。

**说明**

页页是 Windows 上的电子书阅读器，可以读 EPUB、PDF 和 TXT，也能听有声书。

中文书读起来像书：
- 竖排：任何中文书都能改成竖排，从右往左翻页。
- 简体字用简体字形排（内置思源宋体 SC），标点位置按大陆的规范。
- 繁体书可以用简体显示，划线和笔记的位置不受影响。
- 中文和英文、数字之间自动留一点空隙。

纸张和字体风格分开选：白纸、宣纸、雾灰、牛皮纸、青瓷、高对比，每种都有浅色和深色；字体风格有原书、书卷、典雅、清晰、宋体、黑体。

划线、笔记和书签；选中一段文字就能做成书摘卡片，用你的纸张和字体，复制或保存为图片分享。年底可以看阅读回顾：读了多久、哪些日子读了书、读完了哪些书。

免费书城：Project Gutenberg 的公版电子书和 LibriVox 的有声书。

没有账号、没有广告，也不收集任何使用数据。页页是自由软件（GPL-3.0），源代码在 GitHub 上。

**产品功能**
- 任何中文书都能竖排阅读
- 简体字用简体字形，繁体书可以用简体显示
- 纸张和字体风格分开选，六种纸、六种字体风格
- 书摘卡片：把一段文字做成图片分享
- 阅读回顾：一年或一个月的阅读，做成卡片
- 免费公版电子书和有声书
- 没有账号、广告或数据收集

**搜索关键词**：电子书, EPUB, 阅读器, 竖排, 简体
