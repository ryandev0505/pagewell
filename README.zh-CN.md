# 页页 Pagewell

[![CI](https://github.com/ryandev0505/pagewell/actions/workflows/ci.yml/badge.svg)](https://github.com/ryandev0505/pagewell/actions/workflows/ci.yml)
[![许可证：GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue)](LICENSE)

**把中文书排得像一本好书的 Windows 阅读器。**

页页是免费、开源的电子书阅读器，能读 **EPUB、PDF、TXT** 和**有声书**。中文书可以**竖排**，繁体书可以用**简体**读，内置思源宋体（简体与繁体两种字形）。读到喜欢的段落，做成一页盖着藏书印的书摘；年底把这一年读书的日子，做成一页版权页和一张朱笔圈点的日历。没有账号、没有广告、不追踪。

[English](README.md) · [繁體中文](README.zh-TW.md) · 简体中文

![书摘卡片、阅读回顾与读书日历](docs/screenshots/showcase-zh-CN.jpg)

![竖排阅读](docs/screenshots/vertical-zh-CN.png)

## 为什么是页页

- **排版是正经事。** 简体书用简体字形排：思源宋体 SC、标点的位置按大陆的规范，竖排时句号、逗号在字的右上角。竖排每行约 30 字，四周留白，从右往左翻页。繁体书可以用简体显示，只改显示，划线不跑位。中英文之间自动留空，扫描书在字与字之间多出的空格会被清掉。
- **分享出去的每一张图都是一页书。** 书摘卡片用古书的版框和界行排，你的笔记是旁边的朱批，最后盖上页页的藏书印。阅读回顾有三页：一页版权页、一张朱笔圈点的读书日历、一页读毕书目。只用墨色和朱红。
- **在 Windows 上好好读书。** Windows 原生界面，每本书一个窗口，可以通过 OneDrive 等网盘的同步文件夹在多台电脑之间同步。书和笔记都留在你的电脑里。

## 下载

从 [Microsoft Store](https://apps.microsoft.com/detail/9NGJ6910SZ7H) 安装，之后由 Store 自动更新。

也可以在 [Releases](https://github.com/ryandev0505/pagewell/releases) 下载最新版：

| 文件 | 说明 |
| --- | --- |
| `Pagewell-Setup-<版本>.exe` | 安装版：可以选择安装位置、创建快捷方式、关联 .epub、.pdf 文件 |
| `Pagewell-<版本>-portable.exe` | 免安装版 |
| `SHA256SUMS.txt` | 校验和，可以用 `Get-FileHash` 核对下载的文件 |

- 系统要求：Windows 11（64 位）。Windows 10 应该也能运行（Electron 支持），但没有实际测试过；云母（Mica）效果需要 Windows 11 22H2 或更高版本，较旧的系统使用纯色背景。
- Releases 中的文件目前没有代码签名，第一次运行时 SmartScreen 可能会提示风险，点击“更多信息”→“仍要运行”即可。
- 系统语言是简体中文时，第一次打开就是简体中文界面；也可以在“设置”→“语言”中切换。

添加图书：点击顶部命令栏中的“添加图书”、按 `Ctrl+O`，或者把文件拖进窗口；双击封面打开。
想上下滚动阅读：阅读时点击工具栏上的**阅读设置**，“版面”选择**垂直滚动**。

## 功能

### 书库
- **标题栏**：居中的搜索框（`Ctrl+F`），同时搜索书库、免费书城和有声书城
- **导航窗格**：首页、免费书城、有声书城；全部、想读、已读完、图书、有声书、PDF、我的试读；我的收藏夹（新建、重命名、删除，可以把书拖进收藏夹）；设置
- **顶部命令栏**：添加图书、显示方式（网格、列表）、排序（最近、书名、作者、手动拖动）
- **首页**：继续阅读、想读、最近添加、已读完、**阅读目标**（今天读了几分钟、连续几天、今年读完几本，目标可以调整）
- **阅读回顾**（在阅读目标旁边）：把一年或一个月的阅读做成可以分享的卡片：竖排的版权页（读了多久、开卷几日、最长连读、读毕几册、常在几时读、读得最久的书，数字用中文数字）；每个读书的日子用朱笔圈起来的日历；竖排的读毕书目
- **免费书城**：Project Gutenberg 的公版电子书（热门、中文经典、冒险、儿童文学、诗歌），可以获取完整版或试读本
- **有声书城**：LibriVox 志愿者朗读的公版有声书，按章节在线播放
- **我的试读**：读完试读部分会显示“试读到此结束”和“获取完整版”
- 每本书的“⋯”和右键菜单：打开、标记为已读完或在读、加入想读、加入收藏夹、编辑读完日期、在文件资源管理器中显示、移除
- 已读完的书按年份分组；读到最后一页自动加入“已读完”
- 单击选中、双击打开、`Ctrl` 或 `Shift` 多选、拖到收藏夹；重复导入检测
- **设置**（`Ctrl+,`）：应用主题（跟随系统、浅色、深色）、语言（繁體中文、简体中文、English）、自动断字、阅读时屏幕常亮、阅读目标、**同步**（把书库放在网盘的同步文件夹里，多台电脑共用收藏夹、书签、划线、进度和阅读目标）、关于（版本、许可证、第三方许可、源代码）

### 阅读
- **工具栏**（在标题栏里，阅读时自动淡出）：← 返回书库、书名；目录、搜索、笔记与书签；添加书签、阅读设置、更多（复制书名、通过电子邮件分享、在文件资源管理器中显示、全屏）
- **翻页**：窗口够宽时双页；边缘的箭头、方向键、Page Up/Down、空格键、滚轮；页脚左边是章名、右边是页码，鼠标移到页码上显示“第 x 页，共 y 页，本章还剩 n 页”
- **滚动**：EPUB 垂直滚动（跨章节连续）；PDF 垂直或水平滚动
- **阅读设置**（停靠在窗口右侧的窗格）：字号、纸张、字体风格、版面，纸张和字体风格分开选：
  - **纸张**：白纸、宣纸（带纤维纹理）、雾灰、牛皮纸、青瓷、高对比；每种纸都有浅色和深色，也可以跟随系统自动切换
  - **字体风格**：原书（出版方的字体和排版）、书卷、典雅、清晰，以及给中文书的宋体、黑体（行距更宽、两端对齐）；每种字体风格都用这本书的书名预览
  - **版面**：翻页或垂直滚动、行距、页边距、两端对齐、允许多栏
- **调整字体风格**：“更多文字设置”里可以改字体、粗体、字间距、词间距；每种字体风格各自记住，调整过的会标出“已调整”，可以一键恢复
- **字体**：出版方字体；Windows 字体（Georgia、Palatino Linotype、Times New Roman、Segoe UI、微软雅黑、宋体、楷体）；内置的开源字体（Charis SIL、Crimson Pro、Source Serif 4、Inter、Fira Sans、思源宋体、思源黑体、jf open 粉圆）。简体字用简体字形（思源宋体 SC、思源黑体 SC），繁体字用繁体字形，字体列表显示的就是实际用到的字体
- 目录（带页码和当前章节）、PDF 缩略图
- **中文书**（阅读设置里的“中文”）：
  - **竖排**：任何中文书都能改成竖排，每行约 30 字、四周留白，从右往左翻页（← 是下一页），弯引号换成「」『』
  - **以简体显示**：在简体中文界面下打开繁体书时会询问一次要不要以简体显示，每本书分别记住；只改显示、不改文件，划线和笔记的位置不变；可以再打开“大陆用语”（只替换字数相同的词，例如軟體→软件）
  - **以繁体显示**：简体书也可以用繁体读，可以再打开“台湾用语”
  - **中英文间距**：中文和英文、数字之间自动留一点空隙
  - **清掉多余的空格**：扫描或纯文本转成的书，常在字与字之间留下空格或换行（“明明 朗朗”），显示时自动去掉，划线位置不变
- 选中文字：选中后弹出的菜单和右键菜单（5 色荧光笔划线、下划线、添加笔记、制作卡片、复制、在书中搜索、翻译、在网上搜索、朗读）；点击划线可以换颜色、编辑笔记、制作卡片或删除
- **书摘卡片**：把一段文字排成一页书：古书的版框、竖排的界行、书名在最后一行，你的笔记用朱笔写在旁边（楷体），最后盖上页页的藏书印；可以选纸张、字体风格、横排或竖排，尺寸有竖版 4:5、全屏 9:16 和方形 1:1，复制或保存为 PNG
- 笔记窗格：“划线与笔记”按章节分组，“书签”列出所有书签，点击即可跳转
- 搜索字词、短语或**页码**；跳转后页脚左边出现“返回第 N 页”，返回后出现“回到第 N 页”；用简体输入也能搜到繁体书里的字（反过来也一样）
- 朗读（Windows 语音；简体书使用中文（中国大陆）普通话语音）、自动断字；自动记住阅读位置和设置
- TXT：自动识别编码（UTF-8 / UTF-16 / GBK / Big5…）并按“第X章 / 第X回 / Chapter X”分章

### 有声书
- 导入 MP3、M4A、M4B、AAC、WAV、OGG、FLAC；读取 MP3 的书名、作者和封面
- 播放器：上一章、下一章、快退和快进 15 秒、播放速度、定时关闭、音量、记住播放位置；收听时间计入阅读目标

| | | |
| --- | --- | --- |
| ![书库](docs/screenshots/library-zh-CN.png) | ![简体书：宣纸与宋体](docs/screenshots/chinese-zh-CN.png) | ![阅读设置](docs/screenshots/reading-settings-zh-CN.png) |
| ![书摘卡片](docs/screenshots/quote-card-zh-CN.png) | ![阅读回顾：读毕书目](docs/screenshots/review-books-zh-CN.png) | ![阅读回顾：朱笔圈点的日历](docs/screenshots/review-calendar-zh-CN.png) |

## 键盘快捷键

| 操作 | 快捷键 |
| --- | --- |
| 下一页 / 上一页 | `→` `↓` `PageDown` `空格键` / `←` `↑` `PageUp` `Shift+空格键` |
| 目录 / 缩略图（PDF） | `Ctrl+T` / `Ctrl+Shift+T` |
| 添加书签 / 显示书签 | `Ctrl+D` / `Ctrl+Shift+D` |
| 划线与笔记 | `Ctrl+Shift+N` |
| 搜索（书库 / 书中） | `Ctrl+F` |
| 放大 / 缩小 / 重置字号 | `Ctrl+=` / `Ctrl+-` / `Ctrl+0` |
| 跳到开头 / 结尾 | `Home` / `End` |
| 全屏 | `F11`（`Esc` 退出） |
| 添加图书 / 新建收藏夹 / 设置 | `Ctrl+O` / `Ctrl+N` / `Ctrl+,` |
| 关闭窗口 / 退出 | `Ctrl+W` / `Ctrl+Q` |
| 有声书：播放/暂停、停止、±15 秒、换章、音量 | `空格键`、`Ctrl+.`、`Ctrl+←/→`、`Ctrl+Shift+←/→`、`Ctrl+↑/↓` |

## 隐私

页页没有账号、没有广告，也不收集任何使用数据（完整的[隐私政策](PRIVACY.md#隐私政策)）。书的文件、划线、笔记和阅读记录都保存在你的电脑里（`%APPDATA%\Pagewell\library\`），或者你选择的同步文件夹里。

只有以下情况会联网：
- 启动时和之后每天一次，向 GitHub 查询有没有新版本（可以在“设置”中关闭；Microsoft Store 版由 Store 负责更新，不会查询）。
- 浏览“免费书城”和“有声书城”时，连接 gutendex.com、gutenberg.org、librivox.org 和 archive.org。
- 选中文字后点击“翻译”或“在网上搜索”时，会在你的浏览器中打开必应（简体中文界面）或 Google（其他界面）。

## 从源代码构建

需要 Windows 10 或 11，以及 Node.js 22。

```bash
npm install
npm run dev          # 开发模式
npm run typecheck    # 类型检查
npm test             # 单元测试（vitest）
npm run e2e          # 构建后用 Playwright 驱动 Electron 运行端到端测试
npm run dist         # 在 release/ 生成安装版和免安装版
npm run notices      # 按实际打包的代码重新生成 THIRD_PARTY_NOTICES.md
npx tsx e2e/card-shots.ts   # 书摘卡片、阅读回顾和展示图（不打开窗口）
npx tsx e2e/docs-shots.ts   # 重新生成 docs/screenshots/
```

更多命令和项目结构见 [英文说明](README.md#building-from-source)。每次推送到 GitHub，[CI](.github/workflows/ci.yml) 都会在 Windows 上运行类型检查、单元测试、第三方许可检查和端到端测试。

## 参与开发

欢迎报告问题和提交 Pull Request，请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。发现安全问题请按 [SECURITY.md](SECURITY.md) 私下报告，不要公开提交 issue。

## 许可证

- 页页是自由软件，按照 GNU 通用公共许可证第 3 版或任何更高版本（GPL-3.0-or-later）发布，全文见 [`LICENSE`](LICENSE)。本程序不提供任何担保。
- 应用内置的第三方开源库、字体和数据各自的许可证，列在 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)（由 `npm run notices` 按实际打包的代码生成），在应用的“设置 → 关于”中也能查看。
- 测试用的书（`e2e/fixtures/`）是 Project Gutenberg 的公版作品，以及由它们生成的示例文件；来源见 [`e2e/fixtures/README.md`](e2e/fixtures/README.md)。这些文件不会打包进应用。
- 界面图标来自 Microsoft Fluent UI System Icons（MIT 许可证）。应用图标是本项目原创的（`build/icon.svg`）。
- 免费书目来自 Gutendex（Project Gutenberg）和 LibriVox 的公开 API。页页与 Project Gutenberg、LibriVox 没有任何关系；Project Gutenberg 是 Project Gutenberg Literary Archive Foundation 的注册商标。Windows 是 Microsoft Corporation 的商标。
