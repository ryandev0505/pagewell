# Pagewell

[![CI](https://github.com/ryandev0505/pagewell/actions/workflows/ci.yml/badge.svg)](https://github.com/ryandev0505/pagewell/actions/workflows/ci.yml)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue)](LICENSE)

**An e-book reader for Windows that sets a page the way a good book does.**

Pagewell, 頁頁 (*yè yè*, "page after page") in Chinese, is a free, open-source reader for **EPUB, MOBI, AZW3, FB2, PDF and TXT** books, **comics** (CBZ) and **audiobooks**. It **reads your books aloud**: a Windows voice reads on to the end of the book, marking each sentence as it goes. And it **looks words up**, Chinese and English, without leaving the page. Make a passage you love into a page of its own, stamped with the 頁頁 seal. At the end of the year, make your reading into a colophon and a calendar with a circle round every day you read. It takes Chinese seriously, Traditional and Simplified: Chinese books set as a printed book, **vertical text**, a book shown in the other set of characters, and Noto Serif built in, in the faces drawn for each. No limits on books or highlights; no account, no ads, no tracking.

English · [繁體中文](README.zh-TW.md) · [简体中文](README.zh-CN.md)

![A quote card, a year of reading as a colophon, and the days read](docs/screenshots/showcase-en.jpg)

![Read aloud: the sentence being read is marked, and the bar at the foot of the page plays, pauses and sets a sleep timer](docs/screenshots/read-aloud-en.png)

![說 looked up in the Analects: its entry opens beside the line, at the reading the line uses, yuè](docs/screenshots/dictionary-en.png)

## Why Pagewell

- **Typesetting comes first.** Two pages side by side on a wide window, lines kept to about 70 characters, hyphenation that works, and six papers and type styles you can adjust. Chinese books are set as a printed book from the start, and can run in vertical lines, with margins all round.
- **Read aloud.** Press Read aloud and a Windows voice reads from your page to the end of the book, turning the pages and the chapters for you, in vertical text too. A sleep timer stops it when you've had enough.
- **Look words up on the page.** Select a word and press `D`, and its entry opens beside the line. Chinese words use the Revised Mandarin Chinese Dictionary of Taiwan's Ministry of Education; English ones use ECDICT, with definitions in English and glosses in Chinese. You download each dictionary once, and after that every lookup stays on your PC.
- **What you share is a page of a book.** A quote card sets the passage in the frame of an old book's page, with your note in the margin in vermilion. A reading review is a colophon, a calendar of the days you read and a contents page of the books you finished. Ink and vermilion, nothing else.
- **Your books and notes are yours.** They stay on your PC, or in the OneDrive, Dropbox or Google Drive folder you choose. Back up your library to one ZIP and restore it, export your highlights and notes as Markdown or plain text, and Pagewell keeps a daily copy for the last seven days.
- **At home on Windows.** Windows controls in Pagewell's own ink and paper, each book in its own window, and a button to make Pagewell your default e-book reader.

## Download

Get it from the [Microsoft Store](https://apps.microsoft.com/detail/9NGJ6910SZ7H), which installs it and keeps it up to date.

Or download the latest version from [Releases](https://github.com/ryandev0505/pagewell/releases):

| File | What it is |
| --- | --- |
| `Pagewell-Setup-<version>.exe` | Installer: choose the folder, add shortcuts, open EPUB, MOBI, AZW3, FB2, PDF and CBZ files with Pagewell |
| `Pagewell-<version>-portable.exe` | Portable copy, no installation |
| `SHA256SUMS.txt` | Checksums, to check a download with `Get-FileHash` |

- Requires Windows 11 (64-bit). It should also run on Windows 10, which Electron supports, but it hasn't been tested there.
- The files on Releases are not code-signed yet, so SmartScreen may warn you the first time. Choose **More info**, then **Run anyway**.

Add books with **Add books**, `Ctrl+O`, or by dragging files or a whole folder into the window, and click a cover to open it (one book added on its own opens by itself). In File Explorer, **Open with** offers Pagewell for EPUB, MOBI, AZW3, FB2, PDF, TXT and CBZ, and **Settings › Default e-book reader** opens Windows' Default apps to make it the default. To scroll instead of turning pages, open **Reading settings** in the reader and choose **Vertical scrolling**.

## Features

**Library**
- Search in the title bar (`Ctrl+F`) across your books and Free books, its audiobooks too: each word you type is looked for in the title and the author, in any order, and in either kind of Chinese characters.
- Home with Continue, Want to read, Recently added, Finished and **Reading goals**: minutes read today with your streak, and books finished this year.
- **Reading review**: a year or a month of reading as cards to share: a colophon of what it came to (time read, days, the longest run, books finished, the hour you usually read, the book you spent longest with); a calendar with a vermilion circle round each day you read; and the books you finished as a contents page. In Chinese, the colophon and the contents run in vertical lines.
- A short sidebar: Home, Library (filtered by Books, Audiobooks or PDFs), Want to read, Finished and Free books, plus your own collections (drag books into them).
- A click opens a book; `Ctrl` and `Shift` select. With the keyboard, Tab reaches the books, the arrow keys move between them, Enter opens one and the Menu key opens its menu.
- Grid or list, sorted by recent, title, author or by hand.
- A book without a cover gets one drawn by Pagewell: a thread-bound book with its title on a paper slip for a Chinese title, a cloth binding for any other. **Edit info** changes a book's title, author and cover. A TXT book takes its title and author from its first lines or from its file name (《書名》作者).
- **Free books** from Project Gutenberg, and in a tab of their own **audiobooks** from LibriVox, all in the public domain. A library with no books yet offers six classics to start with: one click downloads one and opens it at its text.
- **Sync**: keep the library in a OneDrive, Dropbox or Google Drive folder, and share collections, bookmarks, highlights, progress and goals between PCs.
- **Add books** a few at a time or a whole folder, subfolders included; each file that can't be added comes with its reason (an unsupported format, a file that can't be read, a full disk…).
- **Your data**, in Settings: where the library is kept, and whether uninstalling deletes it. **Back up library** saves your library, highlights, notes and bookmarks as one ZIP, with the book files if you like; **Restore from backup** puts one back, keeping your current library aside rather than deleting it; **Export all highlights and notes** writes one Markdown or plain text file, a section for each book.
- **A library that never vanishes without a word**: a daily copy of the library and your highlights is kept for the last seven days. A file that can't be read is never written over; Pagewell restores the last good copy and says so. A failed save or a sync folder that can't be reached shows a notice above the library.
- Settings also make Pagewell the **default e-book reader** (it opens Windows' Default apps).
- English, Traditional Chinese and Simplified Chinese (the first start follows the Windows language), light and dark.

**Reading**
- **Read aloud**: press Read aloud (the headphones in the toolbar, `Ctrl+Shift+U`), or select a passage and choose **Read aloud from here**, and a Windows voice reads from that page to the end of the book. The sentence being read is marked, and the pages and chapters turn by themselves, across, in vertical lines or scrolling. A bar at the foot of the page has the previous sentence, play and pause, the next sentence, the speed (0.5× to 2×), the voice, a sleep timer (15, 30 or 60 minutes, or the end of the chapter) and stop. It reads EPUB, TXT, MOBI and AZW3, remembers where it got to, and listening counts towards your reading goal. If your PC has no voice for the book's language, it says so and opens Windows' speech settings to add one.
- Two pages side by side on a wide window; a single column keeps to about 70 characters a line. Turn pages with the arrows, the keyboard or the mouse wheel. A running footer shows the chapter, the pages left in it and about how long they take at your pace, and the page number.
- Scroll through an EPUB continuously across chapters; scroll a PDF vertically or horizontally, or read it one page at a time or two side by side. PDFs keep a choice of their own, and on a dark page their photographs stay as they were printed.
- Enlarge the pages of a comic or a picture book with `Ctrl` and the wheel, at the pointer: each is read through before the next is turned to.
- Pick the paper and the type separately. Six papers, each with a light and a dark page; by default the page follows Windows' dark mode. White, Rice Paper (with a fiber texture), Mist, Kraft, Celadon and High Contrast. Each book is offered the type styles that suit it, previewed with its own title: As Published, Classic, Elegant and Clear for a book in Latin letters; As Published, a Chinese serif and a Chinese sans for a Chinese one. As Published keeps the publisher's fonts and layout, and sets a Chinese book that names no font in Noto Serif, justified, with more leading.
- Adjust any type style: font, bold, line spacing, character and word spacing, margins, justification and columns. Each style remembers its own changes.
- Fonts: the publisher's, Windows fonts (Georgia, Palatino Linotype, Microsoft JhengHei and more), **the other reading fonts installed on your PC** (a PC that lacks it uses the type style's own font), and bundled open fonts (Charis SIL, Crimson Pro, Source Serif 4, Inter, Fira Sans, Noto Serif, Noto Sans, jf open huninn). Chinese text in a Latin serif falls back to Noto Serif, except in Classic (Georgia), which sets it in PMingLiU, and Elegant (Palatino), in DFKai-SB, where Windows has them. Simplified characters are set in the faces drawn for them (Noto Serif SC, Microsoft YaHei, SimSun, KaiTi), with punctuation where mainland China puts it; Traditional ones in the Taiwan faces (Noto Serif TC, Microsoft JhengHei, PMingLiU, DFKai-SB).
- **Chinese books**: set any Chinese book in **vertical lines**, read right to left, in lines that run the height of the window, up to the 40 characters of a printed column. Show a Simplified book in **Traditional** characters, or a Traditional book in **Simplified** ones (Pagewell asks once, and remembers per book); highlights and notes stay on their words, and a search finds the book's own characters too. Taiwan or mainland terms are an option. A narrow space sets Chinese apart from Latin letters and digits, and the stray spaces that scanned and plain-text books leave between characters are taken out. Chinese is set as a printed book: punctuation in a Chinese face and at full width (the small marks of old Big5 files and stray ASCII commas too), lines of whole characters, pages run to their last line, no heading left at the foot of a page, and each 回 on a new page. A Traditional book with some Simplified characters mixed in offers to show them all in Traditional. Chinese books from Project Gutenberg open at their text, with paragraphs indented two characters and no space between them; when their contents list no chapters, the chapters (第一回, 學而第一, 卷一…) are found in the text.
- English books: a drop cap two lines high, hyphenation that leaves names and headings whole, and captions kept with their pictures.
- Highlight in five marker colors or underline, and add notes; a selection made with the mouse keeps whole words. The notes pane lists them by chapter, with your bookmarks on a second tab. **Export highlights and notes** (from the notes pane or the More menu) as Markdown or plain text, to a file or the clipboard.
- **Look up** a selected word, from its menu, with a right-click or with `D`. A form of a word finds the word (countenances: countenance), and a phrase without an entry offers the words in it. When an entry quotes the line you're reading, that sense is marked. Settings lists the dictionaries you've downloaded, with their licences, and removes them.
- **Quote cards**: set a passage as a page of a book: the frame of an old book's page, ruled lines when it runs vertically, the title in the last line, your note in the margin in vermilion, and the 頁頁 seal. On your paper and in your type, horizontal or vertical, as a post (4:5), a story (9:16) or a square; copy it or save it as a PNG.
- Contents with page numbers, PDF thumbnails, and search for words, phrases or a page number. After a jump, a "Back to page N" button in the footer takes you back.
- **Notes**: click a note's mark in the text and the note opens beside its line, over what you've already read where there's room, instead of sending you to the back of the book; "Go to note" opens it where the book has it. Any other link in the book goes where it points, and the footer offers the way back.
- **Books made in vertical lines** (vertical EPUBs from Taiwan and Japan) open in them, set the way Pagewell sets vertical text; turn Vertical text off in Reading settings to read one in horizontal lines.
- **Books of fixed pages** (comics, picture books): each page is shown as made, scaled to the window, two side by side meeting at the fold when the window is wide, or one at a time. In a book that turns right to left (a manga), the left arrow goes on.
- Auto-hyphenation, and your place remembered.
- **The end of a book**: a Project Gutenberg book is 100% and finished on the last page of its story, not after its license; the footer quietly says Finished and how long you read it.
- **A book file that has gone** (moved, deleted, or not yet downloaded by your sync app): the reader says so, and offers **Locate file…** or to remove the book.
- Kindle books (MOBI, AZW3, AZW, PRC) open like any EPUB: contents, pictures, links, highlights, vertical text, Simplified/Traditional display and read aloud. Books locked by DRM, and Amazon's KFX, can't be opened; the reader says why.
- TXT files: the encoding (UTF-8, UTF-16, Big5, GBK…) is detected, text wrapped at a fixed width (most Big5 files, Project Gutenberg's .txt) gets its paragraphs back, and the text is split into chapters, those of web novels too (`第1章`, `1.`, `【第一章】`, `番外`).
- Comics (CBZ, a ZIP of pictures, or a folder of them dropped on the library): two pages side by side, a drawing across two pages shown across both, and right to left for manga, when the file says so or with a switch in **Reading settings**. Pages can be JPEG, PNG, GIF, WebP or BMP. CBR (RAR) files, AVIF pictures and ZIPs with a password can't be opened.
- FB2 books (`.fb2` and `.fb2.zip`): contents, pictures and notes, in whatever encoding the file names.
- A ZIP of books: each book in it is added, in the order of their names. Names written by Chinese Windows (Big5 or GBK) are read as they should be.

**Audiobooks**
- MP3, M4A, M4B, AAC, WAV, OGG and FLAC, with the title, author and cover read from MP3 tags.
- Chapters, 15-second skips, playback speed, a sleep timer, and your position remembered. Listening counts towards your reading goal.

| | | |
| --- | --- | --- |
| ![Notes](docs/screenshots/notes.png) | ![PDF](docs/screenshots/pdf.png) | ![Audiobook player](docs/screenshots/audio-player.png) |
| ![Dark library](docs/screenshots/library-dark.png) | ![Rice paper](docs/screenshots/paper-rice.png) | ![Reading: Pride and Prejudice, as a new reader sees it](docs/screenshots/reader-en.png) |
| ![Free books](docs/screenshots/free-books.png) | ![Search](docs/screenshots/search.png) | ![Vertical text](docs/screenshots/vertical.png) |
| ![A comic, two pages side by side](docs/screenshots/comic-en.png) | ![A note, open at its mark](docs/screenshots/book-note-en.png) | ![Contents](docs/screenshots/table-of-contents.png) |
| ![Library](docs/screenshots/library-en.png) | ![Reading settings](docs/screenshots/reading-settings.png) | ![A quote card in vertical Chinese](docs/screenshots/quote-card.png) |
| ![A year of reading as a Chinese colophon](docs/screenshots/review-summary.png) | ![The books finished, as a contents page](docs/screenshots/review-books.png) | ![The days read, circled](docs/screenshots/review-calendar.png) |

## Keyboard shortcuts

| Action | Keys |
| --- | --- |
| Next / previous page | `→` `↓` `PageDown` `Space` / `←` `↑` `PageUp` `Shift+Space` |
| Contents / thumbnails (PDF) | `Ctrl+T` / `Ctrl+Shift+T` |
| Add bookmark / show bookmarks | `Ctrl+D` / `Ctrl+Shift+D` |
| Notes and highlights | `Ctrl+Shift+N` |
| Look up the selected word | `D` |
| Search (library / book) | `Ctrl+F` |
| Back to where a link, a search or the contents was followed from / there again | `Alt+←` / `Alt+→`, or the buttons at the side of the mouse |
| Bigger / smaller / reset: text, or the pages of a PDF or a comic | `Ctrl+=` / `Ctrl+-` / `Ctrl+0`, or `Ctrl` and the wheel |
| Go to the start / end | `Home` / `End` |
| Full screen | `F11` (`Esc` to leave) |
| Add books / new collection / Settings | `Ctrl+O` / `Ctrl+N` / `Ctrl+,` |
| Close window / quit | `Ctrl+W` / `Ctrl+Q` |
| Read aloud: start/stop, pause/play, previous/next sentence | `Ctrl+Shift+U`, `Space`, `Ctrl+←/→` (the other way round in vertical text) |
| Audiobooks: play/pause, stop, ±15 s, chapter, volume | `Space`, `Ctrl+.`, `Ctrl+←/→`, `Ctrl+Shift+←/→`, `Ctrl+↑/↓` |

## Privacy

Pagewell has no accounts, no ads and no telemetry (the full [privacy policy](PRIVACY.md)). Your books, highlights, notes and reading history stay on your PC, in `%APPDATA%\Pagewell\library\`, or in the sync folder you choose.

It goes online only when:
- it checks GitHub for a new version, at start and once a day (you can turn this off in Settings; the Microsoft Store version leaves updates to the Store);
- you browse Free books, its books or its audiobooks (gutendex.com, gutenberg.org, librivox.org and archive.org);
- you agree to download a dictionary, once, from Pagewell's releases on GitHub (looking words up then stays on your PC);
- you choose **Translate** or **Search Web** for selected text, which opens Google in your browser (Bing in the Simplified Chinese interface, as Google can't be reached from mainland China).

## Building from source

You need Windows 10 or 11 and Node.js 22.

```bash
npm install
npm run dev          # run in development mode
npm run typecheck    # TypeScript checks
npm test             # unit tests (vitest)
npm run e2e          # build, then run the end-to-end tests (Playwright driving Electron)
npm run dist         # installer and portable copy in release/
npm run notices      # regenerate THIRD_PARTY_NOTICES.md from what the build bundles
npm run icons        # app icons (png, ico) from build/icon.svg
PAGEWELL_EXE=release/win-unpacked/Pagewell.exe npx playwright test   # E2E against the packaged app
npx playwright test --grep network   # the online test (needs Project Gutenberg and LibriVox)
PAGEWELL_HIDDEN=1 npx playwright test   # windows render off screen: no window appears or takes focus
npm run dictionaries # build the two dictionaries in release/dictionaries/ (docs-shots looks words up in them)
npx tsx e2e/docs-shots.ts            # regenerate docs/screenshots/ from a library of real books, off screen (--zh-CN: only the Simplified Chinese ones)
npx tsx e2e/card-shots.ts            # the quote cards, reading reviews and showcase in docs/screenshots/ (off screen)
```

Every push runs [CI](.github/workflows/ci.yml) on Windows: typecheck, unit tests, the third-party notices check and the end-to-end tests. Pushing a tag such as `v1.0.1` (it must match the version in package.json) runs [Release](.github/workflows/release.yml), which builds the installers, tests the packaged app and drafts a GitHub release.

### Project structure

```
src/main/            main process: windows (title bar, paper colors), IPC, library storage, book file streaming
src/preload/         the window.folio API exposed through contextBridge (sandboxed)
src/shared/          types, IPC channel names, papers and type styles shared by both sides
src/renderer/src/
  library/           library window: navigation, shelves, Home, reading goals, free books, search, Settings, import
  reader/            reader window: toolbar, reading settings, contents, search, notes, context menu, jump history
    engine/          reading engines: EPUB (epub.js, patched, with background pagination) and PDF (pdf.js)
  audio/             audiobook player
  components/        shared components (Fluent icons, menus, popovers, dialogs, toggle switch)
  lib/               i18n, catalogs, TXT and Kindle to EPUB, ID3 tags, reading goals, pdf.js setup, settings store
tests/               unit tests (vitest)
e2e/                 end-to-end tests (Playwright for Electron), screenshot scripts and test books
scripts/             build helpers: fonts, pdf.js assets, icons, the sample PDF, third-party notices
docs/screenshots/    screenshots for this README
```

The library is stored in `%APPDATA%\Pagewell\library\` (`library.json`, `books\`, `covers\`, `data\`). With sync on, it lives in the chosen cloud folder, and `%APPDATA%\Pagewell\library-location.json` points to it. Importing copies the book file; removing a book deletes only that copy.

Pagewell used to be called Folio. On its first start it copies the library from `%APPDATA%\Folio` and leaves the old folder untouched (`src/main/legacy-data.ts`). Some internal names still use the old one, such as the `folio://` protocol, the `window.folio` API and the `'Folio …'` font families.

## Limitations

- Auto-hyphenation uses TeX hyphenation patterns, because Electron doesn't support CSS hyphenation on Windows.
- Books with DRM, and Amazon’s KFX format, are not supported.

## Contributing

Bug reports and pull requests are welcome; please read [CONTRIBUTING.md](CONTRIBUTING.md) first. To report a security problem, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## License

- Pagewell is free software under the GNU General Public License, version 3 or (at your option) any later version. See [LICENSE](LICENSE). It comes with absolutely no warranty.
- The libraries, fonts and data included in the app keep their own licenses, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and under Settings → About in the app. `npm run notices` generates that file from what the build actually bundles.
- The test books in `e2e/fixtures/` are public-domain works from Project Gutenberg and a PDF made from one of them; see [e2e/fixtures/README.md](e2e/fixtures/README.md). They are not part of the app.
- The interface icons are Microsoft's Fluent UI System Icons (MIT). The app icon, the 頁 seal, is original to this project (`build/icon.svg`); its glyph is from Noto Serif TC (SIL Open Font License).
- Free books and its audiobooks use the public APIs of Gutendex (Project Gutenberg) and LibriVox. Pagewell is not affiliated with Project Gutenberg or LibriVox. Project Gutenberg is a registered trademark of the Project Gutenberg Literary Archive Foundation. Windows is a trademark of Microsoft Corporation.
