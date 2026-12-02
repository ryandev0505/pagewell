import JSZip from 'jszip'

// ---------------------------------------------------------------------------
// Encoding detection

const COMMON_HANT = '的一是不了在人有我他這個們中來上大為和國地到以說時要就出會可也你對生能而子那得於著下自之年過發後作裡用道行所然家種事成方多經麼去法學如都同現當沒動面起看定天分還進好小部其些主樣理心她本前開但因只從想實'
const COMMON_HANS = '的一是不了在人有我他这个们中来上大为和国地到以说时要就出会可也你对生能而子那得于着下自之年过发后作里用道行所然家种事成方多经么去法学如都同现当没动面起看定天分还进好小部其些主样理心她本前开但因只从想实'
const COMMON_SET = new Set([...COMMON_HANT, ...COMMON_HANS])

const CANDIDATES = ['big5', 'gbk', 'shift_jis', 'euc-kr', 'windows-1252'] as const

function scoreDecoded(text: string, encoding: string): number {
  let common = 0
  let replacement = 0
  let kana = 0
  let hangul = 0
  let letters = 0
  for (const ch of text) {
    const code = ch.codePointAt(0)!
    if (code === 0xfffd) replacement++
    else if (COMMON_SET.has(ch)) common++
    else if (code >= 0x3040 && code <= 0x30ff) kana++
    else if (code >= 0xac00 && code <= 0xd7a3) hangul++
    else if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a)) letters++
  }
  let score = common * 4 + kana * 2 - replacement * 30
  if (encoding === 'euc-kr') score += hangul * 2
  if (encoding === 'windows-1252') score += letters * 0.02
  return score
}

export interface DecodedText {
  text: string
  encoding: string
}

/**
 * The bytes without a UTF-8 character left incomplete at the end, as when only the start of
 * a file is read: 紅 (E7 B4 85) cut after E7 B4 would make the whole text fail as UTF-8.
 */
export function completeUtf8(bytes: Uint8Array): Uint8Array {
  let i = bytes.length - 1
  let continuation = 0
  while (i >= 0 && continuation < 3 && (bytes[i] & 0xc0) === 0x80) {
    i--
    continuation++
  }
  if (i < 0) return bytes
  const lead = bytes[i]
  const length = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1
  return length > continuation + 1 ? bytes.subarray(0, i) : bytes
}

/** Decode a text file whose encoding is unknown (UTF-8/16, Big5, GBK, Shift_JIS, EUC-KR, Latin-1). */
export function decodeText(bytes: Uint8Array): DecodedText {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'utf-8' }
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'utf-16le' }
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'utf-16be' }
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8' }
  } catch {
    // not UTF-8, or the start of a file cut inside a character
  }
  const whole = completeUtf8(bytes)
  if (whole.length < bytes.length) {
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(whole), encoding: 'utf-8' }
    } catch {
      // not UTF-8
    }
  }
  // UTF-16 without BOM: lots of NUL bytes at odd (LE) or even (BE) positions.
  const sample = bytes.subarray(0, Math.min(bytes.length, 4096))
  let oddZero = 0
  let evenZero = 0
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] === 0) {
      if (i % 2) oddZero++
      else evenZero++
    }
  }
  if (oddZero > sample.length / 6) return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'utf-16le' }
  if (evenZero > sample.length / 6) return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'utf-16be' }

  const probe = bytes.subarray(0, Math.min(bytes.length, 256 * 1024))
  let best: { encoding: string; score: number } = { encoding: 'windows-1252', score: -Infinity }
  for (const encoding of CANDIDATES) {
    let decoded: string
    try {
      decoded = new TextDecoder(encoding).decode(probe)
    } catch {
      continue
    }
    const score = scoreDecoded(decoded, encoding)
    if (score > best.score) best = { encoding, score }
  }
  return { text: new TextDecoder(best.encoding).decode(bytes), encoding: best.encoding }
}

// ---------------------------------------------------------------------------
// Chapter detection

export interface TxtChapter {
  title: string
  paragraphs: string[]
}

const NUM = '0-9０-９〇零一二三四五六七八九十百千萬万两兩廿卅'
const HEADING_PATTERNS: RegExp[] = [
  new RegExp(`^第\\s*[${NUM}]+\\s*[章回節节卷集部篇幕話话](?:[\\s　:：、.．\\-—]+.{0,40})?$`),
  /^(?:序章|序言|序|楔子|引子|前言|自序|後記|后记|尾聲|尾声|終章|终章|完本感言)(?:[\s　:：、.．\-—]+.{0,30})?$/,
  /^番外.{0,30}$/,
  /^(?:chapter|part|book)\s+(?:[0-9]+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\b.{0,60}$/i,
  /^(?:prologue|epilogue|preface|introduction|afterword)\b.{0,40}$/i
]

export function isChapterHeading(line: string): boolean {
  const s = line.trim()
  if (!s || s.length > 50) return false
  return HEADING_PATTERNS.some((re) => re.test(s))
}

export function isCjkText(text: string): boolean {
  const sample = text.slice(0, 20000)
  let cjk = 0
  let letters = 0
  for (const ch of sample) {
    const c = ch.codePointAt(0)!
    if ((c >= 0x4e00 && c <= 0x9fff) || (c >= 0x3040 && c <= 0x30ff) || (c >= 0xac00 && c <= 0xd7a3)) cjk++
    else if ((c >= 0x41 && c <= 0x5a) || (c >= 0x61 && c <= 0x7a)) letters++
  }
  return cjk > letters / 4
}

const HAN_CHAR = /[㐀-鿿豈-﫿]/

function tidy(value: string | undefined): string | undefined {
  const s = value?.replace(/\s+/g, ' ').replace(/^[\s:：、,，.。\-—–_·]+|[\s:：、,，.。\-—–_·]+$/g, '')
  return s || undefined
}

/**
 * A plain-text book's title and author: from Project Gutenberg's header (Title:, Author:),
 * from 書名： and 作者： lines at the top, or from the file's name, as Chinese books are
 * named: 《書名》作者, 【書名】作者, 書名 作者：某某, 書名_作者, 書名-作者. Only what is
 * found is returned; a book keeps its file name as its title otherwise.
 */
export function txtMetadata(text: string, fileName: string): { title?: string; author?: string } {
  const head = text.slice(0, 6000).replace(/\r\n?/g, '\n')
  let title: string | undefined
  let author: string | undefined
  if (/project gutenberg/i.test(head)) {
    title = tidy(/^Title:[ \t]*(.+)$/m.exec(head)?.[1])
    author = tidy(/^Author:[ \t]*(.+)$/m.exec(head)?.[1])
  }
  for (const line of head.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 12)) {
    title ??= tidy(/^(?:書名|书名)\s*[：:]\s*(.+)$/.exec(line)?.[1])
    author ??= tidy(/^作\s*者\s*[：:]\s*(.+)$/.exec(line)?.[1])
  }
  const name = fileName.replace(/\.txt$/i, '').trim()
  const bracketed = /^[《【\[]([^》】\]]+)[》】\]](.*)$/.exec(name)
  const labelled = /^(.+?)\s*作\s*者\s*[：:]?\s*(.+)$/.exec(name)
  const joined = /^(.+?)\s*[_\-—–]\s*([^_\-—–]+)$/.exec(name)
  if (bracketed) {
    title ??= tidy(bracketed[1])
    author ??= tidy(bracketed[2].replace(/^\s*作\s*者\s*[：:]?/, ''))
  } else if (labelled && HAN_CHAR.test(labelled[1])) {
    title ??= tidy(labelled[1])
    author ??= tidy(labelled[2])
  } else if (joined && HAN_CHAR.test(joined[1]) && HAN_CHAR.test(joined[2]) && [...joined[2].trim()].length <= 6) {
    // 三體_劉慈欣; not an English file name with a hyphen in it
    title ??= tidy(joined[1])
    author ??= tidy(joined[2])
  }
  return { ...(title ? { title } : {}), ...(author ? { author } : {}) }
}

/**
 * Split plain text into chapters using common Chinese/English heading patterns,
 * falling back to fixed-size parts when the text has no recognisable headings.
 */
export function splitChapters(
  text: string,
  options: { bookTitle: string; partLabel: (n: number) => string; maxPartChars?: number }
): TxtChapter[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const headingCount = lines.reduce((n, l) => n + (isChapterHeading(l) ? 1 : 0), 0)
  const chapters: TxtChapter[] = []

  if (headingCount >= 2) {
    let current: TxtChapter = { title: options.bookTitle, paragraphs: [] }
    for (const raw of lines) {
      const line = raw.trim()
      if (isChapterHeading(line)) {
        if (current.paragraphs.length || chapters.length) chapters.push(current)
        current = { title: line.replace(/\s+/g, ' '), paragraphs: [] }
      } else if (line) {
        current.paragraphs.push(line)
      }
    }
    chapters.push(current)
    return chapters.filter((c, i) => c.paragraphs.length > 0 || i > 0)
  }

  const maxChars = options.maxPartChars ?? 6000
  let current: TxtChapter = { title: options.partLabel(1), paragraphs: [] }
  let size = 0
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    if (size > maxChars) {
      chapters.push(current)
      current = { title: options.partLabel(chapters.length + 1), paragraphs: [] }
      size = 0
    }
    current.paragraphs.push(line)
    size += line.length
  }
  if (current.paragraphs.length || chapters.length === 0) chapters.push(current)
  return chapters
}

// ---------------------------------------------------------------------------
// EPUB generation

export function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // strip characters that are illegal in XML 1.0
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
}

function chapterXhtml(chapter: TxtChapter, lang: string): string {
  const body = chapter.paragraphs.map((p) => `<p>${escapeXml(p)}</p>`).join('\n')
  return `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}" xml:lang="${lang}">
<head><meta charset="utf-8"/><title>${escapeXml(chapter.title)}</title><link rel="stylesheet" type="text/css" href="../style.css"/></head>
<body>
<h2>${escapeXml(chapter.title)}</h2>
${body}
</body>
</html>`
}

export interface TxtBook {
  chapters: TxtChapter[]
  encoding: string
  cjk: boolean
  lang: string
}

export function parseTxt(bytes: Uint8Array, bookTitle: string, partLabel: (n: number) => string): TxtBook {
  const { text, encoding } = decodeText(bytes)
  const cjk = isCjkText(text)
  const chapters = splitChapters(text, { bookTitle, partLabel })
  return { chapters, encoding, cjk, lang: cjk ? 'zh-Hant' : 'en' }
}

/** Convert a plain-text file to an in-memory EPUB 3 so it can use the EPUB reader. */
export async function txtToEpub(
  bytes: Uint8Array,
  bookTitle: string,
  partLabel: (n: number) => string
): Promise<{ epub: ArrayBuffer; book: TxtBook }> {
  const book = parseTxt(bytes, bookTitle, partLabel)
  const { chapters, cjk, lang } = book
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' })
  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`
  )
  const css = cjk
    ? // a printed Chinese book: indented two characters, no space between paragraphs
      'body{margin:0;padding:0;}h2{font-size:1.35em;text-align:center;margin:1.2em 0 1.6em;font-weight:bold;}p{text-indent:2em;margin:0;line-height:1.75;}'
    : 'body{margin:0;padding:0;}h2{font-size:1.4em;text-align:center;margin:1.2em 0 1.6em;}p{text-indent:1.5em;margin:0;line-height:1.6;}'
  zip.file('OEBPS/style.css', css)

  const ids = chapters.map((_, i) => `ch${String(i + 1).padStart(4, '0')}`)
  chapters.forEach((ch, i) => zip.file(`OEBPS/text/${ids[i]}.xhtml`, chapterXhtml(ch, lang)))

  const navItems = chapters
    .map((ch, i) => `<li><a href="text/${ids[i]}.xhtml">${escapeXml(ch.title)}</a></li>`)
    .join('\n')
  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${lang}">
<head><meta charset="utf-8"/><title>${escapeXml(bookTitle)}</title></head>
<body><nav epub:type="toc" id="toc"><ol>
${navItems}
</ol></nav></body></html>`
  )
  const navPoints = chapters
    .map(
      (ch, i) =>
        `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${escapeXml(ch.title)}</text></navLabel><content src="text/${ids[i]}.xhtml"/></navPoint>`
    )
    .join('\n')
  zip.file(
    'OEBPS/toc.ncx',
    `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
<head><meta name="dtb:uid" content="folio-txt"/></head>
<docTitle><text>${escapeXml(bookTitle)}</text></docTitle>
<navMap>${navPoints}</navMap>
</ncx>`
  )
  const manifest = ids
    .map((id) => `<item id="${id}" href="text/${id}.xhtml" media-type="application/xhtml+xml"/>`)
    .join('\n')
  const spine = ids.map((id) => `<itemref idref="${id}"/>`).join('\n')
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="${lang}">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="uid">folio-txt-${escapeXml(bookTitle)}</dc:identifier>
<dc:title>${escapeXml(bookTitle)}</dc:title>
<dc:language>${lang}</dc:language>
<meta property="dcterms:modified">2024-01-01T00:00:00Z</meta>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="css" href="style.css" media-type="text/css"/>
${manifest}
</manifest>
<spine toc="ncx">
${spine}
</spine>
</package>`
  )
  const epub = await zip.generateAsync({ type: 'arraybuffer', mimeType: 'application/epub+zip' })
  return { epub, book }
}
