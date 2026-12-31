# 頁頁 Pagewell

[![CI](https://github.com/ryandev0505/pagewell/actions/workflows/ci.yml/badge.svg)](https://github.com/ryandev0505/pagewell/actions/workflows/ci.yml)
[![授權：GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue)](LICENSE)

**把中文書排得像一本好書的 Windows 閱讀器。**

頁頁是免費、開源的電子書閱讀器，讀 **EPUB、MOBI、AZW3、FB2、PDF、TXT**、**漫畫**（CBZ）與**有聲書**，也會**唸書給你聽**：Windows 的語音一路唸到書末，唸到哪一句就標出哪一句。遇到不懂的字詞，不用離開書就能**查字典**。中文書一開啟就排得像印刷書，可以**直排**，簡體書可以用**繁體**讀（繁體書也能用簡體讀），內附思源宋體的繁體與簡體字形。讀到喜歡的段落，做成一頁蓋著藏書印的書摘；年底把這一年讀過的日子，做成一頁版權頁和一張朱筆圈點的日曆。書和畫線都沒有數量上限；沒有帳號、沒有廣告、不追蹤。

[English](README.md) · 繁體中文 · [简体中文](README.zh-CN.md)

![書摘卡片、閱讀錄與讀書日曆](docs/screenshots/showcase.jpg)

![聽書：正在唸的句子標出來，下方是朗讀控制列](docs/screenshots/read-aloud.png)

![查字典：在《西遊記》第一回查「發明」，解釋開在那一行旁邊，標出正在讀的這一句](docs/screenshots/dictionary.png)

## 為什麼是頁頁

- **排版是正事。** 中文書不用調設定：標點用中文字型、一律全形，行距加大、左右對齊，每一回從新的一頁開始。直排每行最多 40 字，上下左右留白，由右往左翻頁。簡體書以繁體顯示，只改顯示，畫線不跑位。中英文之間留空隙，掃描書在字與字之間多出的空白會清掉。橫排時寬視窗雙頁，每行約 70 字元。
- **聽書。** 按「朗讀」，Windows 的語音從這一頁唸到書末，頁面自己翻、自己換章，直排也一樣；睡眠計時器到了就停。
- **查字典，不用離開書。** 選一個字詞按 `D`，解釋就開在那一行旁邊，直排也一樣。中文查教育部《重編國語辭典修訂本》，英文查 ECDICT 英漢字典；字典各下載一次，之後全在你的電腦上查。
- **分享出去的每一張圖都是一頁書。** 書摘卡片用古書的版框與界行排，你的筆記是旁邊的朱批，最後蓋上頁頁的藏書印。閱讀回顧有三頁：一頁版權頁、一張朱筆圈點的讀書日曆、一頁讀畢書目。只用墨色和朱紅。
- **書和筆記是你的。** 留在你的電腦裡，或你選的 OneDrive、Dropbox、Google 雲端硬碟資料夾。書櫃可以備份成一個 ZIP、隨時還原，畫線與筆記能匯出成 Markdown 或純文字；頁頁每天自動留最近七天的副本。
- **在 Windows 上好好讀書。** Windows 原生介面，每本書一個視窗，可以設為預設電子書閱讀器。

## 下載

從 [Microsoft Store](https://apps.microsoft.com/detail/9NGJ6910SZ7H) 安裝，之後由 Store 自動更新。

也可以到 [Releases](https://github.com/ryandev0505/pagewell/releases) 下載最新版：

| 檔案 | 說明 |
| --- | --- |
| `Pagewell-Setup-<版本>.exe` | 安裝版：可選安裝路徑、建立捷徑、關聯 EPUB、MOBI、AZW3、FB2、PDF、CBZ 檔 |
| `Pagewell-<版本>-portable.exe` | 免安裝版 |
| `SHA256SUMS.txt` | 檢查碼，可用 `Get-FileHash` 核對下載的檔案 |

- 系統需求：Windows 11（64 位元）。Windows 10 應該也能執行（Electron 支援），但沒有實際測試過。
- Releases 的檔案目前沒有程式碼簽章，第一次執行時 SmartScreen 可能顯示警告，按「其他資訊」→「仍要執行」即可。

加入書籍：按頁首的「加入書籍」、`Ctrl+O`，或把檔案、整個資料夾拖進視窗；按一下封面開啟（只加入一本書時會直接開啟）。在檔案總管的「開啟檔案」選單可選頁頁開啟 EPUB、MOBI、AZW3、FB2、PDF、TXT、CBZ；**設定 › 預設電子書閱讀器**會開啟 Windows 的預設應用程式，把頁頁設為預設。
想往下滑動閱讀：閱讀時按工具列的 **閱讀設定**，「版面」選 **垂直捲動**。

## 功能

### 書櫃
- **標題列**：置中的搜尋框（`Ctrl+F`），同時搜尋書櫃、免費書庫與免費有聲書；可以打好幾個詞（`村上 1Q84`），順序不拘，繁體、簡體都找得到
- **導覽窗格**：首頁、全部（可依書籍、有聲書、PDF 篩選）、想讀、已讀完、免費書庫｜我的收藏（新增／重新命名／刪除，可把書拖進收藏）｜設定
- **頁首命令列**：加入書籍、顯示方式（格狀／清單）、排序（最近、書名、作者、手動拖曳）
- **首頁**：繼續閱讀（最近讀的那本放大，顯示進度、上次閱讀與「繼續讀」）、想讀、最近加入、已讀完、**閱讀目標**（今日閱讀分鐘與連續天數、今年讀完本數，可調整目標）
- **閱讀回顧**（在閱讀目標旁邊）：把一年或一個月的閱讀做成可分享的卡片：直排的版權頁（讀了多久、開卷幾日、最長連讀、讀畢幾冊、常在幾時讀、讀最久的書，數字用中文數字）；每個讀書的日子用朱筆圈起來的日曆；直排的讀畢書目
- **免費書庫**：Project Gutenberg 的公眾領域電子書（熱門、中文經典、冒險、兒童文學、詩歌），「免費閱讀」下載後直接開啟。書櫃還沒有書的時候，首頁會擺出六本經典，點一下就下載並從正文開始讀
- **免費有聲書**（免費書庫的「有聲書」分頁）：LibriVox 志工朗讀的公眾領域有聲書，依章節串流播放，也會出現在 Windows 的媒體控制與鍵盤媒體鍵
- 每本書的「⋯」與右鍵選單：開啟、標示為已讀完／仍在閱讀、加入想讀、加入收藏、編輯完成日期、**編輯資訊**（書名、作者、封面）、在檔案總管中顯示、移除
- **封面**：沒有封面的書由頁頁畫一張：中文書名是線裝書，書名寫在題簽上；其他書名是布面精裝。TXT 會從檔頭或檔名（《書名》作者、書名_作者）讀出書名與作者
- 已讀完依年份分組；讀到最後一頁自動加入「已讀完」
- 按一下開啟、`Ctrl`／`Shift` 多選、拖曳到收藏；鍵盤：Tab 移到書上、方向鍵移動、Enter 開啟、選單鍵開啟選單；重複匯入偵測
- **加入書籍**：一次加入多本，或整個資料夾（包括子資料夾）；加不進來的檔案會逐一說明原因（不支援的格式、無法讀取、磁碟已滿…）
- **設定**（`Ctrl+,`）：應用程式主題（跟隨系統／淺色／深色）、語言（繁體中文／简体中文／English，第一次開啟時跟著 Windows 的語言）、**預設電子書閱讀器**（開啟 Windows 的預設應用程式）、自動斷字、閱讀時保持螢幕開啟、閱讀目標、**同步**（把書櫃放在 OneDrive、Dropbox 或 Google 雲端硬碟的資料夾，多台電腦共用收藏、書籤、畫線、進度與閱讀目標）、**你的資料**、關於（版本、授權、第三方授權、原始碼）
- **你的資料**（設定）：書櫃放在哪裡，以及解除安裝會不會刪掉它；**備份書櫃**（書櫃、畫線、筆記與書籤存成一個 ZIP，可勾選連書檔一起）；**從備份還原**（目前的書櫃先另存一旁，不會刪除）；**匯出所有畫線與筆記**（Markdown 或純文字，每本書一節）
- **書櫃不會無聲無息地不見**：每天自動留最近七天的書櫃與畫線副本；檔案讀不出來時不會蓋掉它，會從副本還原並說明；存檔失敗、同步資料夾連不上時，書櫃上方會出現提示

### 閱讀
- **工具列**（在標題列中，閱讀時自動淡出）：← 回到書櫃、書名｜目錄、搜尋、筆記與書籤｜朗讀（耳機）、加入書籤、閱讀設定、更多（複製書名、以電子郵件分享、在檔案總管中顯示、匯出畫線與筆記、全螢幕）
- **聽書**：按工具列的「朗讀」（`Ctrl+Shift+U`），或選一段字按「從這裡朗讀」，Windows 的語音就從這一頁一路唸到書末：正在唸的句子會標出來，頁面自己翻、自己換章，橫排、直排、垂直捲動都可以。頁面下方的朗讀控制列：上一句、播放／暫停、下一句、語速（0.5–2 倍）、語音、睡眠計時器（15、30、60 分鐘或讀完本章）、停止。EPUB、TXT、MOBI、AZW3 都能聽；記得唸到哪裡，聽的時間也算進閱讀目標。電腦沒有這種語言的語音時會說明，並開啟 Windows 的語音設定讓你新增
- **翻頁**：寬視窗雙頁；邊緣箭頭、方向鍵、Page Up/Down、空白鍵、滾輪；頁尾左邊是章名，右邊是本章還剩幾頁、依這次閱讀的速度大約幾分鐘，以及頁碼
- **捲動**：EPUB 垂直捲動（跨章節連續）；PDF 垂直或水平捲動，也可以一次看一頁或兩頁並排。PDF 的選擇和書分開記；用深色背景讀 PDF 時，照片保持原來的顏色
- **閱讀設定**（貼在視窗右側的窗格）：文字大小、紙張、字體、版面，紙張與字體分開選：
  - **紙張**：白紙、宣紙（有纖維紋理）、霧灰、牛皮紙、青瓷、高對比；每種紙都有淺色與深色，預設「自動」跟著 Windows 的深色模式切換
  - **字體**：只列出適合這本書的。中文書：原書、明體、黑體；其他書：原書、書卷、典雅、清晰。原書照出版者的字型與排版；出版者沒有指定字型的中文書，用思源宋體、加大行距、左右對齊。每種字體都用這本書的書名預覽
  - **版面**：翻頁或垂直捲動、行距、邊界、左右對齊、允許多欄
- **調整字體**：「更多文字設定」可改字型、粗體、字元間距、字詞間距；每種字體各自記住，已調整的會標示「已調整」，可一鍵還原
- **字型**：出版者字型；Windows 字型（Georgia、Palatino Linotype、Times New Roman、Segoe UI、微軟正黑體、新細明體、標楷體）；**這台電腦安裝的其他字型**（換到沒有這套字型的電腦，先用該字體風格自己的字型）；內附開源字型（Charis SIL、Crimson Pro、Source Serif 4、Inter、Fira Sans、思源宋體、思源黑體、jf open 粉圓）。「明體」字體與西文襯線字型裡的中文用思源宋體；書卷（Georgia）的中文用新細明體、典雅（Palatino）用標楷體，Windows 沒有這兩套字型時仍是思源宋體。簡體字用簡體字形（思源宋體 SC、微軟雅黑、宋體、楷體，標點位置照大陸規範），繁體字用台灣字形
- 目錄（含頁碼與目前章節）、PDF 縮圖
- **註釋**：點內文裡的註釋號碼，註釋就開在那一行旁邊，有空間時蓋住的是讀過的那一側，不必翻到書末再找路回來；想看原處就按「前往註釋」。書裡其他的連結照常跳過去，頁尾會出現「返回第 N 頁」
- **出版社做成直排的書**（台灣、日本的直排 EPUB）開啟就是直排，用頁頁的直排版面；想橫著讀，在閱讀設定關掉「直排」
- **固定版面的書**（漫畫、繪本）：每一頁照原樣依視窗縮放，視窗夠寬時兩頁並排、在書口相接，也可以一次看一頁；由右往左翻的書（漫畫），← 是下一頁；字太小時用 `Ctrl`+滾輪放大，讀完整頁才翻頁，每本書各自記住大小
- **中文書**（閱讀設定的「中文」）：
  - **直排**：任何中文書都能改成直書，每行隨視窗高度最多 40 字（印刷書一行的字數），由右往左翻頁（← 是下一頁），彎引號換成「」『』
  - **以繁體顯示**：簡體書會詢問一次要不要以繁體顯示，每本書各自記住；只改顯示、不改檔案，畫線與筆記的位置不變；可加開「台灣用語」（只換字數相同的詞，例如軟件→軟體）；用繁體搜尋也找得到書裡的簡體字
  - **以簡體顯示**：繁體書也能以簡體讀，可加開「大陸用語」；簡體中文介面開啟繁體書時會詢問一次
  - **中英文間距**：中文和英文、數字之間自動留一點空隙
  - **清掉多餘空白**：掃描或純文字轉成的書，常在字與字之間留下空格或斷行（「明明 朗朗」），顯示時自動拿掉，畫線位置不變
  - **排得像印刷書**：標點用中文字型、一律全形（Big5 舊檔的小型標點、夾在中文裡的半形逗號也改成全形）；每行都是完整的字，頁面排到最後一行；章回標題不落單在頁尾，每一回從新的一頁開始。Project Gutenberg 的中文書開啟就是正文，段首縮兩格、段與段之間不空行；擠在同一段的段落會拆開；目錄只有授權頁時，從內文找出「第一回」「學而第一」「卷一」這類標題做成目錄
  - **夾雜簡體字的書**：繁體書裡夾著簡體字時，會問一次要不要統一以繁體顯示
- 選取文字（用滑鼠選英文時自動選到整個單字）：快速選單與右鍵選單（查字典、5 色螢光筆畫線、底線、加入筆記、做成卡片、複製、在書中搜尋、翻譯、在網路上搜尋、從這裡朗讀）；點擊畫線可換色、編輯筆記、做成卡片或移除
- **查字典**（選取後的選單、右鍵選單或 `D`）：英文的變化形查得到原形（countenances：countenance）；選了幾個字而字典沒有這個詞時，列出裡面查得到的詞；字典剛好引用正在讀的這一句時，標出那個解釋。下載過的字典列在「設定」，可以看授權、移除
- **書摘卡片**：把一段文字排成一頁書：古書的版框、直排的界行、書名在最後一行，你的筆記用朱筆寫在旁邊，最後蓋上頁頁的藏書印；可選紙張、字體、橫排或直排，做成貼文 4:5、限時動態 9:16 或方形 1:1，複製或存成 PNG
- 筆記窗格：「畫線與筆記」依章節分組，「書籤」列出所有書籤，點擊跳轉；單欄時每行約 70 字元。**匯出畫線與筆記**（筆記窗格或「更多」選單）：Markdown 或純文字，存成檔案或複製
- 搜尋字詞、片語或**頁碼**；跳頁後頁尾左邊出現「返回第 N 頁」，返回後出現「回到第 N 頁」
- 自動斷字；自動記住位置與設定
- **讀完一本書**：Project Gutenberg 的書讀到故事的最後一頁就是 100%、標成已讀完，頁尾輕輕寫著「讀完了」和共讀了多久，不必再翻過整份授權條款
- **找不到書檔**（被移動、刪除，或還沒從雲端下載）：說明原因，可以「找出檔案…」或從書櫃移除
- Kindle 書（MOBI、AZW3、AZW、PRC）和 EPUB 一樣讀：目錄、圖片、書內連結、畫線、直排、簡繁轉換與聽書都能用。有版權保護（DRM）的書和 Amazon 的 KFX 格式打不開，開啟時會說明原因
- TXT：自動判斷編碼（UTF-8 / UTF-16 / Big5 / GBK…）並依「第X章 / 第X回 / Chapter X」切章，也認得網路小說的「1. 」「【第一章】」「番外」；每行固定字數就換行的檔案（Big5 的舊檔、Project Gutenberg 的 .txt）會還原成完整的段落
- 漫畫（CBZ、裝著圖片的 ZIP，或直接拖進來的圖片資料夾）：兩頁並排，跨頁的大圖攤開顯示；日式漫畫從右往左翻，檔案裡沒有註明時，可以在**閱讀設定**裡切換。圖片可以是 JPEG、PNG、GIF、WebP、BMP；CBR（RAR）、AVIF 圖片和有密碼的 ZIP 打不開
- FB2（`.fb2` 與 `.fb2.zip`）：目錄、圖片、註釋都能用，依檔案註明的編碼讀取
- 裝著書的 ZIP：裡面的書會依檔名順序一本本加進書櫃；在繁體或簡體中文 Windows 上壓的，檔名也不會變成亂碼

### 有聲書
- 匯入 MP3、M4A、M4B、AAC、WAV、OGG、FLAC；讀取 MP3 的書名、作者與封面
- 播放器：上一章／下一章、倒退／快轉 15 秒、播放速度、睡眠計時器、音量、記住播放位置；聆聽時間計入閱讀目標

| | | |
| --- | --- | --- |
| ![畫線與筆記](docs/screenshots/notes.png) | ![PDF](docs/screenshots/pdf.png) | ![有聲書](docs/screenshots/audio-player.png) |
| ![書櫃](docs/screenshots/library.png) | ![閱讀](docs/screenshots/reader.png) | ![閱讀設定](docs/screenshots/reading-settings.png) |
| ![深色書櫃](docs/screenshots/library-dark.png) | ![宣紙與書卷](docs/screenshots/paper-rice.png) | ![中文書排得像印刷書](docs/screenshots/chinese.png) |
| ![免費書庫](docs/screenshots/free-books.png) | ![搜尋](docs/screenshots/search.png) | ![書摘卡片](docs/screenshots/quote-card.png) |
| ![閱讀回顧：版權頁](docs/screenshots/review-summary.png) | ![閱讀回顧：讀畢書目](docs/screenshots/review-books.png) | ![閱讀回顧：朱筆圈點的日曆](docs/screenshots/review-calendar.png) |
| ![英文書摘卡片](docs/screenshots/quote-card-en.png) | ![英文閱讀回顧](docs/screenshots/review-summary-en.png) | ![英文讀書日曆](docs/screenshots/review-calendar-en.png) |
| ![漫畫：兩頁並排](docs/screenshots/comic.png) | ![註釋在原頁浮出來](docs/screenshots/book-note.png) | ![直排閱讀](docs/screenshots/vertical.png) |

## 鍵盤快捷鍵

| 動作 | 快捷鍵 |
| --- | --- |
| 下一頁 / 上一頁 | `→` `↓` `PageDown` `空白鍵` / `←` `↑` `PageUp` `Shift+空白鍵` |
| 目錄 / 縮圖（PDF） | `Ctrl+T` / `Ctrl+Shift+T` |
| 加入書籤 / 顯示書籤 | `Ctrl+D` / `Ctrl+Shift+D` |
| 畫線與筆記 | `Ctrl+Shift+N` |
| 查選取的字詞 | `D` |
| 搜尋（書櫃 / 書中） | `Ctrl+F` |
| 回到點連結、搜尋或目錄之前的地方 / 再回去 | `Alt+←` / `Alt+→`，或滑鼠的側鍵 |
| 放大 / 縮小 / 重設：文字，或 PDF、漫畫的頁面 | `Ctrl+=` / `Ctrl+-` / `Ctrl+0`，或 `Ctrl`+滾輪 |
| 跳到開頭 / 結尾 | `Home` / `End` |
| 全螢幕 | `F11`（`Esc` 離開） |
| 匯入 / 新增收藏 / 設定 | `Ctrl+O` / `Ctrl+N` / `Ctrl+,` |
| 關閉視窗 / 結束 | `Ctrl+W` / `Ctrl+Q` |
| 朗讀：開始／停止、暫停／繼續、上一句／下一句 | `Ctrl+Shift+U`、`空白鍵`、`Ctrl+←/→`（直排時方向相反） |
| 有聲書：播放/暫停、停止、±15 秒、換章、音量 | `空白鍵`、`Ctrl+.`、`Ctrl+←/→`、`Ctrl+Shift+←/→`、`Ctrl+↑/↓` |

## 隱私

Pagewell 沒有帳號、廣告，也不蒐集任何使用資料（完整的[隱私權政策](PRIVACY.md#隱私權政策)）。書檔、畫線、筆記與閱讀紀錄都存在你的電腦（`%APPDATA%\Pagewell\library\`），或你選擇的同步資料夾。

只有以下情況會連網：
- 啟動時與之後每天一次，向 GitHub 查詢有沒有新版本（可以在「設定」關閉；Microsoft Store 版由 Store 負責更新，不會查詢）。
- 瀏覽「免費書庫」（書籍與有聲書）時，連到 gutendex.com、gutenberg.org、librivox.org 與 archive.org。
- 你同意下載字典時，從頁頁在 GitHub 的發佈頁下載一次（之後查字詞都在你的電腦上）。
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
npm run dictionaries # 在 release/dictionaries/ 產生兩本字典（docs-shots 拍查字典時要用）
npx tsx e2e/tour.ts         # 視覺巡檢：自動操作並截圖到 e2e/screenshots/
npx tsx e2e/look.ts         # 深色、英文、窄視窗、設定、閱讀目標、有聲書
npx tsx e2e/desktop-shot.ts # 真實桌面截圖（含 Windows 的標題列按鈕）
npx tsx e2e/docs-shots.ts   # 用一套真實的公版書重新產生 docs/screenshots/（不開視窗；加 --zh-CN 只拍簡體中文介面）
npx tsx e2e/card-shots.ts   # 書摘卡片、閱讀回顧與展示圖（不開視窗）
```

每次推送到 GitHub，[CI](.github/workflows/ci.yml) 會在 Windows 上跑型別檢查、單元測試、第三方授權檢查與 E2E。推送 `v*` 標籤（例如 `v1.0.1`，需與 package.json 的版本相同）時，[Release](.github/workflows/release.yml) 會建置安裝檔、對打包後的程式跑 E2E，並建立 Release 草稿。

### 架構

```
src/main/            主行程：視窗（標題列、紙色）、IPC、書櫃儲存（library-store.ts）、書檔串流（folio://book，支援 Range）
src/preload/         contextBridge 暴露 window.folio API（sandbox）
src/shared/          共用型別、IPC 名稱、紙張與字體
src/renderer/src/
  library/           書櫃視窗（導覽窗格、書架、首頁、閱讀目標、免費書庫、搜尋、設定頁、匯入）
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

Pagewell 早期名為 Folio：第一次啟動時會把 `%APPDATA%\Folio` 的書櫃複製過來，舊資料夾保留不動（`src/main/legacy-data.ts`）。程式內部的識別名稱沿用舊名，例如 `folio://` 協定、`window.folio` API、`'Folio …'` 字型名稱。

## 說明與限制

- 自動斷字（預設開啟）以 TeX 斷字規則實作，因為 Electron 在 Windows 不支援 CSS 斷字。
- 不支援有 DRM 保護的電子書，以及 Amazon 的 KFX 格式。

## 參與開發

歡迎回報問題與提出 Pull Request，請先閱讀 [CONTRIBUTING.md](CONTRIBUTING.md)。發現資安問題請依 [SECURITY.md](SECURITY.md) 私下回報，不要開公開的 issue。

## 授權

- Pagewell 是自由軟體，以 GNU General Public License 第 3 版或其後任何版本（GPL-3.0-or-later）授權，全文見 [`LICENSE`](LICENSE)。本程式不提供任何擔保。
- App 內含的第三方程式庫、字型與資料各自的授權，列在 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)（由 `npm run notices` 依實際打包的程式碼產生），App 的「設定 → 關於」也能查看。
- 測試用的書（`e2e/fixtures/`）是 Project Gutenberg 的公眾領域作品，以及由它產生的範例 PDF；來源見 [`e2e/fixtures/README.md`](e2e/fixtures/README.md)。這些檔案不會打包進 App。
- 介面圖示來自 Microsoft Fluent UI System Icons（MIT 授權）。App 圖示（「頁」字方印）為本專案原創（`build/icon.svg`），字形取自思源宋體（SIL Open Font License）。
- 免費書目來自 Gutendex（Project Gutenberg）與 LibriVox 的公開 API。Pagewell 與 Project Gutenberg、LibriVox 沒有任何關係；Project Gutenberg 是 Project Gutenberg Literary Archive Foundation 的註冊商標。Windows 是 Microsoft Corporation 的商標。
