# Microsoft Store

How Pagewell goes into the Microsoft Store, and the text of its Store listing.

## Publishing

1. Register as an individual developer at [Partner Center](https://partner.microsoft.com/dashboard/registration). Registration is free and uses a personal Microsoft account.
2. In Partner Center, create a new app and reserve the name **頁頁 Pagewell** (and **Pagewell** for English, if it asks for one per language).
3. Under **Product management > Product identity**, copy two values:
   - **Package/Identity/Name**, for example `12345Ryandev0505.Pagewell`
   - **Package/Identity/Publisher**, for example `CN=12345678-ABCD-...`
4. Build the package with them:

   ```powershell
   $env:PAGEWELL_STORE_IDENTITY = "12345Ryandev0505.Pagewell"
   $env:PAGEWELL_STORE_PUBLISHER = "CN=12345678-ABCD-..."
   npm run dist:store
   ```

   This writes `release/Pagewell-<version>.appx`. It is unsigned: the Store signs it.
5. Start a submission. Upload the `.appx` under **Packages**. Fill in **Store listings** with the text below, the screenshots from `docs/screenshots/`, and the answers below for **Properties** and **Age ratings**.
6. Submit for certification. Certification can take up to three business days.

The tile images in `build/appx/` come from `build/icon.svg`. To make them again, run `npx electron scripts/make-store-assets.cjs`.

### Properties and age rating

| Field | Answer |
| --- | --- |
| Category | Books & reference |
| Privacy policy | https://github.com/ryandev0505/pagewell#privacy |
| Website | https://github.com/ryandev0505/pagewell |
| Support contact | https://github.com/ryandev0505/pagewell/issues |
| Does it collect personal information? | No. Books, highlights, notes and reading time stay on the PC, or in a sync folder the reader chooses. |
| Age rating questionnaire | No violence, no user-generated content shared through the app, no purchases. Free books come from Project Gutenberg and LibriVox. |

## Listing: 繁體中文

**名稱**：頁頁 Pagewell

**簡短說明**（Store 搜尋結果用）

Windows 上的電子書閱讀器，認真對待中文排版：直排、簡體以繁體顯示、紙張與字體分開選。

**說明**

頁頁是 Windows 的電子書閱讀器，可以讀 EPUB、PDF 和 TXT，也能聽有聲書。

中文書讀起來像書：
- 直排：任何中文書都能改成直書，由右往左翻頁。
- 簡體書可以用繁體顯示，畫線和筆記的位置不受影響。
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
