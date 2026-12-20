# Privacy policy

English · [繁體中文](#隱私權政策) · [简体中文](#隐私政策)

_Last updated: 19 December 2026_

Pagewell (頁頁) is an e-book reader for Windows. It has no accounts, no ads, no analytics, no telemetry and no crash reporting. The developer collects no personal information, and none is sent to the developer.

## What stays on your PC

Your books, highlights, notes, bookmarks, reading positions, reading time and settings are kept on your PC:

- **Installed from GitHub, or the portable copy:** in `%APPDATA%\Pagewell\library\`. Uninstalling Pagewell leaves this folder in place; delete it yourself to remove everything.
- **Microsoft Store version:** Windows keeps the app's files in a private folder of its own, `%LOCALAPPDATA%\Packages\<Pagewell's package>\LocalCache\Roaming\Pagewell\library\`, and deletes it when you uninstall or reset Pagewell.

Settings, under Your data, shows where your library is. To keep your books and notes, use **Back up library** there (one ZIP file, in a folder you choose) or **Export all highlights and notes** (Markdown or plain text). Backups and exports are written only where you choose.

Pagewell also keeps a copy of the library's records and of your notes for each of the last seven days, in the `backups` folder of Pagewell's own data folder (`…\Pagewell\backups\`), wherever your library is, to recover them if a file is ever damaged. These copies stay on your PC.

When you delete a highlight, a note or a bookmark, Pagewell keeps what it was in the book's notes for up to 30 days, so that the deletion syncs correctly between PCs; after that it keeps only a record that it was deleted.

Dictionaries you download are kept in the `dictionaries` folder of Pagewell's own data folder (`…\Pagewell\dictionaries\`), wherever your library is. You can remove them in Settings.

If a window of Pagewell, or a process it runs, stops unexpectedly, Pagewell adds one line about it to `gone.log`, in the `logs` folder of its own data folder (`…\Pagewell\logs\`): the time, Pagewell's version, which window or process it was (for example the reader), why it stopped (for example, it crashed or ran out of memory) and its exit code. The line holds no book titles, file names, folders or text from your books. Only the last 200 lines are kept. The file stays on your PC: it is sent to no one, unless you choose to send it yourself, for example with a problem report.

If you turn on sync, your library is kept in the folder you choose instead (for example a OneDrive folder); copying that folder between PCs is done by your cloud service, under its own privacy policy. Deleting that folder deletes the library.

## When Pagewell goes online

Pagewell connects to the internet only in these cases:

- **Checking for a new version**: at start and once a day, Pagewell asks api.github.com for the number of the latest version. The request carries nothing about you or your books; GitHub receives it as it would any web request, under its own privacy statement. You can turn this off in Settings, under About. The Microsoft Store version doesn't check: the Store keeps it up to date.
- **Free Books and Free Audiobooks**: the catalogues are loaded from gutendex.com (Project Gutenberg) and librivox.org, and books and audio from gutenberg.org, its mirror gutenberg.pglaf.org, and archive.org. These services receive the requests your PC makes, as with any website, under their own privacy policies.
- **Dictionaries**: the first time you look a word up, Pagewell offers to download a dictionary, and shows its size and where it comes from. If you agree, the file is downloaded once from Pagewell's releases on GitHub, which receives the request as it would any web request, under its own privacy statement. The request says nothing about you, your books or the word. After that, words are looked up on your PC, and no lookup is sent anywhere.
- **Translate** and **Search Web** for selected text open your web browser at Google (or Bing in the Simplified Chinese interface), with the selected text in the address. What happens there is under that site's privacy policy.
- **The source of a dictionary entry**, the line under it, opens your web browser at the dictionary's own site when you click it: the Ministry of Education's (Taiwan) for Chinese, or ECDICT's page on GitHub for English. The address doesn't contain the word. What happens there is under that site's privacy policy.
- **Report a problem** and **Suggest an idea** (in Settings, under About) open your web browser at the project's issues on GitHub. A problem report fills in the Pagewell and Windows versions. Nothing is sent until you submit the form yourself.

Pagewell sends nothing else: not your books, your notes, what you read, or how long you read.

## Children

Pagewell collects no information from anyone, children included.

## Changes and contact

Changes to this policy are published in this file, with the date above. Questions: open an issue at https://github.com/ryandev0505/pagewell/issues.

---

# 隱私權政策

_最後更新：2026 年 12 月 19 日_

頁頁（Pagewell）是 Windows 的電子書閱讀器。沒有帳號、沒有廣告、沒有使用分析、沒有遙測，也沒有當機回報。開發者不蒐集任何個人資料，也不會有任何個人資料傳給開發者。

## 留在你電腦裡的資料

書籍、畫線、筆記、書籤、閱讀位置、閱讀時間與設定，都存在你的電腦：

- **從 GitHub 安裝，或免安裝版**：存在 `%APPDATA%\Pagewell\library\`。解除安裝頁頁不會刪除這個資料夾；要全部移除，請自行刪除它。
- **Microsoft Store 版**：Windows 會把 App 的檔案放在它專屬的資料夾 `%LOCALAPPDATA%\Packages\<頁頁的套件>\LocalCache\Roaming\Pagewell\library\`，解除安裝或重設頁頁時會一併刪除。

「設定」的「你的資料」會顯示書櫃的位置。要保留書與筆記，可以在那裡**備份書櫃**（在你選的資料夾存成一個 ZIP 檔），或**匯出所有畫線與筆記**（Markdown 或純文字）。備份與匯出的檔案只會寫在你選的地方。

不論書櫃放在哪裡，頁頁也會在自己的資料夾裡的 `backups`（`…\Pagewell\backups\`）保留最近七天、每天一份書櫃記錄與筆記的副本，萬一檔案損毀時用來復原。這些副本只留在你的電腦。

你刪除的畫線、筆記或書籤，頁頁會在那本書的筆記裡保留原本的內容最多 30 天，好讓刪除在電腦之間正確同步；之後只留下「已刪除」的記錄。

你下載的字典存在頁頁自己的資料夾裡的 `dictionaries`（`…\Pagewell\dictionaries\`），不論書櫃放在哪裡；可以在「設定」中移除。

頁頁的視窗或它執行的程式意外停止時，頁頁會在自己的資料夾裡的 `logs`（`…\Pagewell\logs\`）中的 `gone.log` 記下一行：時間、頁頁的版本、是哪個視窗或程式（例如閱讀視窗）、停止的原因（例如當掉或記憶體不足）與結束代碼。這一行不含書名、檔名、資料夾或書中的任何文字，檔案只保留最近 200 行。這個檔案只留在你的電腦，不會傳給任何人，除非你自己選擇傳送，例如附在問題回報裡。

開啟同步後，書櫃改存在你選擇的資料夾（例如 OneDrive 資料夾），在電腦之間的複製由你的雲端服務依其隱私權政策處理。刪除那個資料夾，書櫃就會一併刪除。

## 頁頁什麼時候會連網

只有在以下情況才會連網：

- **檢查新版本**：啟動時與之後每天一次，向 api.github.com 查詢最新的版本號碼。這個請求不含任何關於你或你的書的資料，GitHub 會和一般網站一樣收到它，並依其隱私權聲明處理。可以在「設定」的「關於」中關閉。Microsoft Store 版不會檢查，由 Store 負責更新。
- **免費書庫與有聲書庫**：書目來自 gutendex.com（Project Gutenberg）與 librivox.org，書籍與音訊來自 gutenberg.org、它的鏡像 gutenberg.pglaf.org，以及 archive.org。這些服務會和一般網站一樣收到你電腦發出的請求，並依其各自的隱私權政策處理。
- **字典**：第一次查字詞時，頁頁會詢問是否下載字典，並列出檔案大小與來源。你同意後，會從頁頁在 GitHub 的發佈頁下載一次，GitHub 會和一般網站一樣收到這個請求，並依其隱私權聲明處理。請求中不含任何關於你、你的書或所查字詞的資料。之後查詢都在你的電腦上進行，查了什麼不會傳到任何地方。
- 對選取的文字使用**翻譯**或**在網路上搜尋**時，會在你的瀏覽器開啟 Google（簡體中文介面為 Bing），網址中含有選取的文字。之後的處理依該網站的隱私權政策。
- 按下字典條目下方的**出處**時，會在你的瀏覽器開啟該字典的網站：教育部的字典網站，或 ECDICT 在 GitHub 上的頁面。網址中不含所查的字詞。之後的處理依該網站的隱私權政策。
- 「設定」的「關於」中的**回報問題**與**提出建議**，會在你的瀏覽器開啟本專案在 GitHub 上的問題頁。回報問題時會帶入頁頁與 Windows 的版本。在你自己送出表單之前，不會傳送任何資料。

除此之外，頁頁不傳送任何資料：不包括你的書、筆記、讀了什麼或讀了多久。

## 兒童

頁頁不向任何人蒐集資料，兒童也不例外。

## 變更與聯絡

本政策若有變更，會更新在這個檔案並標示日期。有任何問題，請到 https://github.com/ryandev0505/pagewell/issues 提出。

---

# 隐私政策

_最后更新：2026 年 12 月 19 日_

页页（Pagewell）是 Windows 上的电子书阅读器。没有账号、没有广告、没有使用分析、没有遥测，也没有崩溃报告。开发者不收集任何个人信息，也不会有任何个人信息发送给开发者。

## 保存在你电脑里的数据

图书、划线、笔记、书签、阅读位置、阅读时间和设置，都保存在你的电脑里：

- **从 GitHub 安装，或免安装版**：保存在 `%APPDATA%\Pagewell\library\`。卸载页页不会删除这个文件夹；要全部删除，请自己删除它。
- **Microsoft Store 版**：Windows 会把应用的文件放在它专用的文件夹 `%LOCALAPPDATA%\Packages\<页页的应用包>\LocalCache\Roaming\Pagewell\library\`，卸载或重置页页时会一并删除。

“设置”中的“你的数据”会显示书库的位置。要保留图书和笔记，可以在那里**备份书库**（在你选择的文件夹中保存为一个 ZIP 文件），或**导出所有划线和笔记**（Markdown 或纯文本）。备份和导出的文件只会写到你选择的地方。

不论书库放在哪里，页页还会在自己的数据文件夹里的 `backups`（`…\Pagewell\backups\`）保留最近七天、每天一份书库记录和笔记的副本，万一文件损坏时用来恢复。这些副本只留在你的电脑里。

你删除的划线、笔记或书签，页页会在那本书的笔记里保留原来的内容最多 30 天，以便删除在电脑之间正确同步；之后只保留“已删除”的记录。

你下载的英汉词典保存在页页自己的数据文件夹里的 `dictionaries`（`…\Pagewell\dictionaries\`），不论书库放在哪里；可以在“设置”中移除。

页页的窗口或它运行的进程意外停止时，页页会在自己的数据文件夹里的 `logs`（`…\Pagewell\logs\`）中的 `gone.log` 记下一行：时间、页页的版本、是哪个窗口或进程（例如阅读窗口）、停止的原因（例如崩溃或内存不足）和退出代码。这一行不含书名、文件名、文件夹或书中的任何文字，文件只保留最近 200 行。这个文件只留在你的电脑里，不会发送给任何人，除非你自己选择发送，例如附在问题报告里。

打开同步后，书库改为保存在你选择的文件夹中（例如 OneDrive 文件夹），在电脑之间的同步由你的网盘服务按其隐私政策处理。删除那个文件夹，书库就会一并删除。

## 页页什么时候会联网

只有在以下情况才会联网：

- **检查新版本**：启动时和之后每天一次，向 api.github.com 查询最新的版本号。这个请求不包含任何关于你或你的书的信息，GitHub 会像普通网站一样收到它，并按其隐私声明处理。可以在“设置”的“关于”中关闭。Microsoft Store 版不会检查，由 Store 负责更新。
- **免费书城和有声书城**：书目来自 gutendex.com（Project Gutenberg）和 librivox.org，图书和音频来自 gutenberg.org、它的镜像 gutenberg.pglaf.org，以及 archive.org。这些服务会像普通网站一样收到你电脑发出的请求，并按各自的隐私政策处理。
- **英汉词典**：第一次查英文单词时，页页会询问是否下载英汉词典，并列出文件大小和来源。你同意后，会从页页在 GitHub 的发布页下载一次，GitHub 会像普通网站一样收到这个请求，并按其隐私声明处理。请求中不包含任何关于你、你的书或所查单词的信息。之后的查询都在你的电脑上进行，查了什么不会传到任何地方。
- 对选中的文字使用**翻译**或**在网上搜索**时，会在你的浏览器中打开必应（简体中文界面）或 Google（其他界面），网址中包含选中的文字。之后的处理按该网站的隐私政策。
- 点击词条下方的**来源**时，会在你的浏览器中打开 ECDICT 在 GitHub 上的页面。网址中不包含所查的单词。之后的处理按该网站的隐私政策。
- “设置”的“关于”中的**报告问题**和**提出建议**，会在你的浏览器中打开本项目在 GitHub 上的问题页。报告问题时会填上页页和 Windows 的版本。在你自己提交表单之前，不会发送任何信息。

除此之外，页页不发送任何数据：不包括你的书、笔记、读了什么或读了多久。

## 儿童

页页不向任何人收集信息，儿童也不例外。

## 变更与联系

本政策如有变更，会更新在这个文件中并注明日期。有任何问题，请到 https://github.com/ryandev0505/pagewell/issues 提出。
