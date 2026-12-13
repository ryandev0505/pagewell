# 頁頁 Pagewell

[![CI](https://github.com/ryandev0505/pagewell/actions/workflows/ci.yml/badge.svg)](https://github.com/ryandev0505/pagewell/actions/workflows/ci.yml)
[![授權：GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue)](LICENSE)

**把中文書排得像一本好書的 Windows 閱讀器。**

頁頁是免費、開源的電子書閱讀器，讀 **EPUB、MOBI、AZW3、PDF、TXT** 與**有聲書**。中文書可以**直排**，簡體書可以用**繁體**讀（繁體書也能用簡體讀），內附思源宋體的繁體與簡體字形。讀到喜歡的段落，做成一頁蓋著藏書印的書摘；年底把這一年讀過的日子，做成一頁版權頁和一張朱筆圈點的日曆。沒有帳號、沒有廣告、不追蹤。

[English](README.md) · 繁體中文 · [简体中文](README.zh-CN.md)

![書摘卡片、閱讀錄與讀書日曆](docs/screenshots/showcase.jpg)

![直排閱讀](docs/screenshots/vertical.png)

## 為什麼是頁頁

- **排版是正事。** 直排每行最多 40 字，上下左右留白，由右往左翻頁。簡體書以繁體顯示，只改顯示，畫線不跑位。中英文之間留空隙，掃描書在字與字之間多出的空白會清掉。橫排時寬視窗雙頁，每行約 70 字元。
- **分享出去的每一張圖都是一頁書。** 書摘卡片用古書的版框與界行排，你的筆記是旁邊的朱批，最後蓋上頁頁的藏書印。閱讀回顧有三頁：一頁版權頁、一張朱筆圈點的讀書日曆、一頁讀畢書目。只用墨色和朱紅。
- **在 Windows 上好好讀書。** Windows 原生介面，每本書一個視窗，可透過 OneDrive、Dropbox 或 Google 雲端硬碟同步。書和筆記都留在你的電腦裡。

## 下載

從 [Microsoft Store](https://apps.microsoft.com/detail/9NGJ6910SZ7H) 安裝，之後由 Store 自動更新。

也可以到 [Releases](https://github.com/ryandev0505/pagewell/releases) 下載最新版：

| 檔案 | 說明 |
| --- | --- |
| `Pagewell-Setup-<版本>.exe` | 安裝版：可選安裝路徑、建立捷徑、關聯 .epub／.pdf |
| `Pagewell-<版本>-portable.exe` | 免安裝版 |
| `SHA256SUMS.txt` | 檢查碼，可用 `Get-FileHash` 核對下載的檔案 |

- 系統需求：Windows 11（64 位元）。Windows 10 應該也能執行（Electron 支援），但沒有實際測試過。
- Releases 的檔案目前沒有程式碼簽章，第一次執行時 SmartScreen 可能顯示警告，按「其他資訊」→「仍要執行」即可。

加入書籍：按頁首的「加入書籍」、`Ctrl+O`，或把檔案拖進視窗；按一下封面打開（只加入一本書時會直接打開）。在檔案總管的「開啟檔案」選單可選頁頁開啟 EPUB、PDF、TXT、MOBI、AZW3；**設定 › 預設電子書閱讀器**會開啟 Windows 的預設應用程式，把頁頁設為預設。
想往下滑動閱讀：閱讀時按工具列的 **閱讀設定**，「版面」選 **垂直捲動**。

## 功能

### 資料庫
- **標題列**：置中的搜尋框（`Ctrl+F`），同時搜尋資料庫、免費書庫與免費有聲書
- **導覽窗格**：首頁、全部（可依書籍、有聲書、PDF 篩選）、想讀、已讀完、免費書庫｜我的收藏（新增／重新命名／刪除，可把書拖進收藏）｜設定
- **頁首命令列**：加入書籍、顯示方式（圖像／列表）、排序（最近、書名、作者、手動拖曳）
- **首頁**：繼續閱讀（最近讀的那本放大，顯示進度、上次閱讀與「繼續讀」）、想讀、最近加入、已讀完、**閱讀目標**（今日閱讀分鐘與連續天數、今年讀完本數，可調整目標）
- **閱讀回顧**（在閱讀目標旁邊）：把一年或一個月的閱讀做成可分享的卡片：直排的版權頁（讀了多久、開卷幾日、最長連讀、讀畢幾冊、常在幾時讀、讀最久的書，數字用中文數字）；每個讀書的日子用朱筆圈起來的日曆；直排的讀畢書目
- **免費書庫**：Project Gutenberg 的公有領域電子書（熱門、中文經典、冒險、兒童文學、詩歌），「免費閱讀」下載後直接打開。資料庫還沒有書的時候，首頁會擺出六本經典，點一下就下載並從正文開始讀
- **免費有聲書**（免費書庫的「有聲書」分頁）：LibriVox 志工朗讀的公有領域有聲書，依章節串流播放，也會出現在 Windows 的媒體控制與鍵盤媒體鍵
- 每本書的「⋯」與右鍵選單：打開、標示為已讀完／仍在閱讀、加入想讀、加入收藏、編輯完成日期、**編輯資訊**（書名、作者、封面）、在檔案總管中顯示、移除
- **封面**：沒有封面的書由頁頁畫一張：中文書名是線裝書，書名寫在題簽上；其他書名是布面精裝。TXT 會從檔頭或檔名（《書名》作者、書名_作者）讀出書名與作者
- 已讀完依年份分組；讀到最後一頁自動加入「已讀完」
- 按一下打開、`Ctrl`／`Shift` 多選、拖曳到收藏；鍵盤：Tab 移到書上、方向鍵移動、Enter 打開、選單鍵開啟選單；重複匯入偵測
- **設定**（`Ctrl+,`）：應用程式主題（跟隨系統／淺色／深色）、語言（繁體中文／简体中文／English，第一次開啟時跟著 Windows 的語言）、自動斷字、閱讀時保持螢幕開啟、閱讀目標、**同步**（把資料庫放在 OneDrive、Dropbox 或 Google 雲端硬碟的資料夾，多台電腦共用收藏、書籤、畫線、進度與閱讀目標）、關於（版本、授權、第三方授權、原始碼）

### 閱讀
- **工具列**（在標題列中，閱讀時自動淡出）：← 回到資料庫、書名｜目錄、搜尋、筆記與書籤｜加入書籤、閱讀設定、更多（複製書名、以電子郵件分享、在檔案總管中顯示、全螢幕）
- **翻頁**：寬視窗雙頁；邊緣箭頭、方向鍵、Page Up/Down、空白鍵、滾輪；頁尾左邊是章名，右邊是本章還剩幾頁、依這次閱讀的速度大約幾分鐘，以及頁碼
- **捲動**：EPUB 垂直捲動（跨章節連續）；PDF 垂直或水平捲動
- **閱讀設定**（貼在視窗右側的窗格）：文字大小、紙張、字體、版面，紙張與字體分開選：
  - **紙張**：白紙、宣紙（有纖維紋理）、霧灰、牛皮紙、青瓷、高對比；每種紙都有淺色與深色，也可以跟著系統自動切換
  - **字體**：原書（出版者的字型與排版）、書卷、典雅、清晰，以及給中文書的明體、黑體（行距較寬、左右對齊）；每種字體都用這本書的書名預覽
  - **版面**：翻頁或垂直捲動、行距、邊界、左右對齊、允許多欄
- **調整字體**：「更多文字設定」可改字型、粗體、字元間距、字詞間距；每種字體各自記住，已調整的會標示「已調整」，可一鍵還原
- **字型**：出版者字型；Windows 字型（Georgia、Palatino Linotype、Times New Roman、Segoe UI、微軟正黑體、新細明體、標楷體）；內附開源字型（Charis SIL、Crimson Pro、Source Serif 4、Inter、Fira Sans、思源宋體、思源黑體、jf open 粉圓）。「明體」字體與西文襯線字型裡的中文用思源宋體；書卷（Georgia）的中文用新細明體、典雅（Palatino）用標楷體，Windows 沒有這兩套字型時仍是思源宋體。簡體字用簡體字形（思源宋體 SC、微軟雅黑、宋體、楷體，標點位置照大陸規範），繁體字用台灣字形
- 目錄（含頁碼與目前章節）、PDF 縮圖
- **註釋**：點內文裡的註釋號碼，註釋就在那一頁浮出來，不必翻到書末再找路回來；想看原處就按「前往註釋」。書裡其他的連結照常跳過去，頁尾會出現「返回第 N 頁」
- **出版社做成直排的書**（台灣、日本的直排 EPUB）打開就是直排，用頁頁的直排版面；想橫著讀，在閱讀設定關掉「直排」
- **固定版面的書**（漫畫、繪本）：每一頁照原樣依視窗縮放，視窗夠寬時兩頁並排、在書口相接，也可以一次看一頁；由右往左翻的書（漫畫），← 是下一頁
- **中文書**（閱讀設定的「中文」）：
  - **直排**：任何中文書都能改成直書，每行隨視窗高度最多 40 字（印刷書一行的字數），由右往左翻頁（← 是下一頁），彎引號換成「」『』
  - **以繁體顯示**：簡體書會詢問一次要不要以繁體顯示，每本書各自記住；只改顯示、不改檔案，畫線與筆記的位置不變；可加開「台灣用語」（只換字數相同的詞，例如軟件→軟體）；用繁體搜尋也找得到書裡的簡體字
  - **以簡體顯示**：繁體書也能以簡體讀，可加開「大陸用語」；簡體中文介面打開繁體書時會詢問一次
  - **中英文間距**：中文和英文、數字之間自動留一點空隙
  - **清掉多餘空白**：掃描或純文字轉成的書，常在字與字之間留下空格或斷行（「明明 朗朗」），顯示時自動拿掉，畫線位置不變
  - **排得像印刷書**：Project Gutenberg 的中文書段首縮兩格、段與段之間不空行；擠在同一段的段落會拆開；目錄只有授權頁時，從內文找出「第一回」這類標題做成目錄
- 選取文字（用滑鼠選英文時自動選到整個單字）：快速選單與右鍵選單（5 色螢光筆畫線、底線、加入筆記、做成卡片、複製、在書中搜尋、翻譯、在網路上搜尋、朗讀）；點擊畫線可換色、編輯筆記、做成卡片或移除
- **書摘卡片**：把一段文字排成一頁書：古書的版框、直排的界行、書名在最後一行，你的筆記用朱筆寫在旁邊，最後蓋上頁頁的藏書印；可選紙張、字體、橫排或直排，做成貼文 4:5、限時動態 9:16 或方形 1:1，複製或存成 PNG
- 筆記窗格：「畫線與筆記」依章節分組，「書籤」列出所有書籤，點擊跳轉；單欄時每行約 70 字元
- 搜尋字詞、片語或**頁碼**；跳頁後頁尾左邊出現「返回第 N 頁」，返回後出現「回到第 N 頁」
- 朗讀（Windows 語音）、自動斷字；自動記住位置與設定
- Kindle 書（MOBI、AZW3、AZW、PRC）和 EPUB 一樣讀：目錄、圖片、書內連結、畫線、直排與簡繁轉換都能用。有版權保護（DRM）的書和 Amazon 的 KFX 格式打不開，打開時會說明原因
- TXT：自動判斷編碼（UTF-8 / UTF-16 / Big5 / GBK…）並依「第X章 / 第X回 / Chapter X」切章；每行固定字數就換行的檔案（Big5 的舊檔、Project Gutenberg 的 .txt）會還原成完整的段落

### 有聲書
- 匯入 MP3、M4A、M4B、AAC、WAV、OGG、FLAC；讀取 MP3 的書名、作者與封面
- 播放器：上一章／下一章、倒退／快轉 15 秒、播放速度、睡眠計時器、音量、記住播放位置；聆聽時間計入閱讀目標

| | | |
| --- | --- | --- |
| ![畫線與筆記](docs/screenshots/notes.png) | ![PDF](docs/screenshots/pdf.png) | ![有聲書](docs/screenshots/audio-player.png) |
| ![資料庫](docs/screenshots/library.png) | ![閱讀](docs/screenshots/reader.png) | ![閱讀設定](docs/screenshots/reading-settings.png) |
| ![深色資料庫](docs/screenshots/library-dark.png) | ![宣紙與書卷](docs/screenshots/paper-rice.png) | ![中文書：宣紙與明體](docs/screenshots/chinese.png) |
| ![免費書庫](docs/screenshots/free-books.png) | ![搜尋](docs/screenshots/search.png) | ![書摘卡片](docs/screenshots/quote-card.png) |
| ![閱讀回顧：版權頁](docs/screenshots/review-summary.png) | ![閱讀回顧：讀畢書目](docs/screenshots/review-books.png) | ![閱讀回顧：朱筆圈點的日曆](docs/screenshots/review-calendar.png) |
| ![英文書摘卡片](docs/screenshots/quote-card-en.png) | ![英文閱讀回顧](docs/screenshots/review-summary-en.png) | ![英文讀書日曆](docs/screenshots/review-calendar-en.png) |
| ![漫畫：兩頁並排](docs/screenshots/comic.png) | ![註釋在原頁浮出來](docs/screenshots/book-note.png) | ![目錄](docs/screenshots/table-of-contents.png) |

## 鍵盤快捷鍵

| 動作 | 快捷鍵 |
| --- | --- |
| 下一頁 / 上一頁 | `→` `↓` `PageDown` `空白鍵` / `←` `↑` `PageUp` `Shift+空白鍵` |
| 目錄 / 縮圖（PDF） | `Ctrl+T` / `Ctrl+Shift+T` |
| 加入書籤 / 顯示書籤 | `Ctrl+D` / `Ctrl+Shift+D` |
| 畫線與筆記 | `Ctrl+Shift+N` |
| 搜尋（資料庫 / 書中） | `Ctrl+F` |
| 放大 / 縮小 / 重設文字 | `Ctrl+=` / `Ctrl+-` / `Ctrl+0` |
| 跳到開頭 / 結尾 | `Home` / `End` |
| 全螢幕 | `F11`（`Esc` 離開） |
| 匯入 / 新增收藏 / 設定 | `Ctrl+O` / `Ctrl+N` / `Ctrl+,` |
| 關閉視窗 / 結束 | `Ctrl+W` / `Ctrl+Q` |
| 有聲書：播放/暫停、停止、±15 秒、換章、音量 | `空白鍵`、`Ctrl+.`、`Ctrl+←/→`、`Ctrl+Shift+←/→`、`Ctrl+↑/↓` |

## 隱私

Pagewell 沒有帳號、廣告，也不蒐集任何使用資料（完整的[隱私權政策](PRIVACY.md#隱私權政策)）。書檔、畫線、筆記與閱讀紀錄都存在你的電腦（`%APPDATA%\Pagewell\library\`），或你選擇的同步資料夾。

只有以下情況會連網：
- 啟動時與之後每天一次，向 GitHub 查詢有沒有新版本（可以在「設定」關閉；Microsoft Store 版由 Store 負責更新，不會查詢）。
- 瀏覽「免費書庫」與「有聲書庫」時，連到 gutendex.com、gutenberg.org、librivox.org 與 archive.org。
- 選取文字後按「翻譯」或「在網路上搜尋」時，會在你的瀏覽器開啟 Google（簡體中文介面改用 Bing，因為中國大陸連不上 Google）。

## 從原始碼建置

需要 Windows 10／11 與 Node.js 22。

```bash
npm install
npm run dev          # 開發模式
npm run typecheck    # 型別檢查
npm test             # 單元測試（vitest）
npm run e2e          # 建置後以 Playwright 驅動 Electron 跑端對端測試
npm run dist         # 在 release/ 產生安裝版與免安裝版
npm run notices      # 依實際打包的程式碼重新產生 THIRD_PARTY_NOTICES.md
npm run icons        # 由 build/icon.svg 產生 App 圖示（png／ico）
PAGEWELL_EXE=release/win-unpacked/Pagewell.exe npx playwright test   # 對打包後的程式跑 E2E
npx playwright test --grep network   # 連網測試（需要 Project Gutenberg 與 LibriVox）
npx tsx e2e/tour.ts         # 視覺巡檢：自動操作並截圖到 e2e/screenshots/
npx tsx e2e/look.ts         # 深色、英文、窄視窗、設定、閱讀目標、有聲書
npx tsx e2e/desktop-shot.ts # 真實桌面截圖（含 Windows 的標題列按鈕）
npx tsx e2e/docs-shots.ts   # 用一套真實的公版書重新產生 docs/screenshots/（不開視窗；加 --zh-CN 只拍簡體中文介面）
npx tsx e2e/card-shots.ts   # 書摘卡片、閱讀回顧與展示圖（不開視窗）
```

每次推送到 GitHub，[CI](.github/workflows/ci.yml) 會在 Windows 上跑型別檢查、單元測試、第三方授權檢查與 E2E。推送 `v*` 標籤（例如 `v1.0.1`，需與 package.json 的版本相同）時，[Release](.github/workflows/release.yml) 會建置安裝檔、對打包後的程式跑 E2E，並建立 Release 草稿。

### 架構

```
src/main/            主行程：視窗（標題列、紙色）、IPC、資料庫儲存（library-store.ts）、書檔串流（folio://book，支援 Range）
src/preload/         contextBridge 暴露 window.folio API（sandbox）
src/shared/          共用型別、IPC 名稱、紙張與字體
src/renderer/src/
  library/           資料庫視窗（導覽窗格、書架、首頁、閱讀目標、免費書庫、搜尋、設定頁、匯入）
  reader/            閱讀視窗（工具列、閱讀設定、目錄、搜尋、筆記與書籤、右鍵選單、跳轉歷史）
    engine/          閱讀引擎：EPUB（epub.js，含修補與背景分頁）、PDF（pdf.js）
  audio/             有聲書播放器
  components/        共用元件（Fluent 圖示、選單、彈出面板、對話框、切換開關）
  lib/               i18n、書目、TXT 與 Kindle→EPUB、ID3、閱讀目標計算、pdf.js 設定、設定 store
tests/               vitest 單元測試
e2e/                 Playwright（Electron）端對端測試、巡檢與截圖腳本、測試用的書
scripts/             建置輔助：字型、pdf.js 資源、圖示、範例 PDF、第三方授權
docs/screenshots/    說明用截圖
```

資料存放於 `%APPDATA%\Pagewell\library\`（`library.json`、`books\`、`covers\`、`data\`）；開啟同步後改放在所選的雲端資料夾（`%APPDATA%\Pagewell\library-location.json` 記錄位置）。匯入時複製一份書檔，移除只刪副本。

Pagewell 早期名為 Folio：第一次啟動時會把 `%APPDATA%\Folio` 的資料庫複製過來，舊資料夾保留不動（`src/main/legacy-data.ts`）。程式內部的識別名稱沿用舊名，例如 `folio://` 協定、`window.folio` API、`'Folio …'` 字型名稱。

## 說明與限制

- 自動斷字（預設開啟）以 TeX 斷字規則實作，因為 Electron 在 Windows 不支援 CSS 斷字。
- 不支援有 DRM 保護的電子書，以及 Amazon 的 KFX 格式。

## 參與開發

歡迎回報問題與提出 Pull Request，請先閱讀 [CONTRIBUTING.md](CONTRIBUTING.md)。發現資安問題請依 [SECURITY.md](SECURITY.md) 私下回報，不要開公開的 issue。

## 授權

- Pagewell 是自由軟體，以 GNU General Public License 第 3 版或其後任何版本（GPL-3.0-or-later）授權，全文見 [`LICENSE`](LICENSE)。本程式不提供任何擔保。
- App 內含的第三方程式庫、字型與資料各自的授權，列在 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)（由 `npm run notices` 依實際打包的程式碼產生），App 的「設定 → 關於」也能查看。
- 測試用的書（`e2e/fixtures/`）是 Project Gutenberg 的公有領域作品，以及由它產生的範例 PDF；來源見 [`e2e/fixtures/README.md`](e2e/fixtures/README.md)。這些檔案不會打包進 App。
- 介面圖示來自 Microsoft Fluent UI System Icons（MIT 授權）。App 圖示（「頁」字方印）為本專案原創（`build/icon.svg`），字形取自思源宋體（SIL Open Font License）。
- 免費書目來自 Gutendex（Project Gutenberg）與 LibriVox 的公開 API。Pagewell 與 Project Gutenberg、LibriVox 沒有任何關係；Project Gutenberg 是 Project Gutenberg Literary Archive Foundation 的註冊商標。Windows 是 Microsoft Corporation 的商標。
