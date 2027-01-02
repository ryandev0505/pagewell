// Which lines of a plain text are the headings of its chapters.

/** The digits and characters a chapter's number is written with. */
export const NUMERALS = '0-9０-９〇零一二三四五六七八九十百千萬万两兩廿卅'

/** 楔子, 序章 黎明, 後記 */
const NAMED = /^(?:序章|序言|序|楔子|引子|前言|自序|後記|后记|尾聲|尾声|終章|终章|完本感言)(?:[\s　:：、.．\-—]+.{0,30})?$/
const ENGLISH = /^(?:chapter|part|book)\s+(?:[0-9]+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\b.{0,60}$/i
const ENGLISH_NAMED = /^(?:prologue|epilogue|preface|introduction|afterword)\b.{0,40}$/i
const PATTERNS: RegExp[] = [
  new RegExp(`^第\\s*[${NUMERALS}]+\\s*[章回節节卷集部篇幕話话](?:[\\s　:：、.．\\-—]+.{0,40})?$`),
  NAMED,
  /^番外.{0,30}$/,
  ENGLISH,
  ENGLISH_NAMED
]
/** The longest a line with a heading is. */
const LONGEST = 50
/** What a heading of any form starts with: few lines of a book do, and only they are looked at closely. */
const MAY_BE_HEADING = new RegExp(`^[第序楔引前自後后尾終终完番正☆★【[［〔(（${NUMERALS}○a-eip]`, 'i')

/**
 * Whether a line is a chapter's heading by its look alone. The chapters of other books are told
 * so; a plain-text book's are told by the whole of its text (chapterHeadings), which finds more
 * of them, and isn't taken in by a sentence.
 */
export function isChapterHeading(line: string): boolean {
  const s = line.trim()
  if (!s || s.length > LONGEST || !MAY_BE_HEADING.test(s)) return false
  return PATTERNS.some((re) => re.test(s))
}

/** 十二 → 12, 一百零八 → 108, 一○八 → 108, ００４ → 4 */
export function numberOf(text: string): number {
  const s = text.normalize('NFKC').replace(/[零○]/g, '〇').replace(/[兩两]/g, '二').replace(/廿/g, '二十').replace(/卅/g, '三十')
  let total = 0
  let digits = 0
  for (const c of s) {
    const unit = { 十: 10, 百: 100, 千: 1000, 萬: 10_000, 万: 10_000 }[c]
    if (unit === 10_000) {
      total = (total + digits) * unit
      digits = 0
    } else if (unit) {
      total += (digits || 1) * unit
      digits = 0
    } else {
      digits = digits * 10 + (c >= '0' && c <= '9' ? Number(c) : '〇一二三四五六七八九'.indexOf(c))
    }
  }
  return total + digits
}

/** A line with a number, that may be a heading. */
interface NumberedLine {
  line: number
  number: number
  title: string
  /** how much of the text comes before it, in characters */
  at: number
}

// ---------------------------------------------------------------------------
// 第一章 …

/** What a site or an author puts before every title: 正文 第六章, ☆、第六章 */
const BEFORE_TITLE = /^(?:正文卷?|[☆★]、?)[\s　]*/
/** 第六章 …, 第六章…, 【第六章】…, 第一○八回 … */
const WITH_UNIT = new RegExp(`^([【[［〔(（]?)第\\s*([${NUMERALS}○]+)\\s*([章回節节卷集部篇幕話话])([】\\]］〕)）]?)(.*)$`)
/** What sets a title apart from its number */
const APART = /^[\s　:：、.．\-—]+/
/** ...or marks a part of the chapter: 第五章（上） */
const PART = /^[（(][上中下前後后一二三四五六七八九十0-9]+[)）]/
const PART_AT_END = /[（(][上中下前後后一二三四五六七八九十0-9]+[)）]$/
/** The units chapters are counted in; the others count the volumes chapters are in. */
const CHAPTER_UNIT = /[章回節話]/
/** The rest of a sentence, not a title: it ends as one, */
const SENTENCE = /[。．｡；;]|[，、：:,]$/
/** ...or goes on with one (第一章講的是, 第三章裡那個人), or with a word (第三回合, 第一節課, 第一部電影), */
const GOES_ON = /^(?:回合|[節节][课課]|集[團团]|部[電电]影|篇文章|[部篇](?:作品|小[說说])|.[裡里中]?的|.[裡里](?![應应])|.[講讲說说寫写][的得了]|.其[實实])/
/** What an author tells the readers, and what a title can say too: 第四章送上，求月票！, 第五章晚點更新, 第二卷明天開始, 第十章結束了 */
const TELLS = /^(?:[奉送]上(?![門门])|送[到達达]|更新|[稍會会將将]*晚一?[點点些]|[寫写]完|已[經经]?[發发更修重寫写完]|重[寫写]了|[明今][天日晚](?:[開开]始|[還还會会再更發发])|(?:開始|开始|結束|结束)了)/
/** 第三章 完: the end of a chapter */
const ENDS = /^[\s　(（【]*(?:完|終|终|未完|待續|待续|結束|结束|完結|完结)[\s　)）】。！!]*$/
/** ...further on in a line: 第三章今天就來了！ */
const NOTE = /更新|晚[點点]|[奉送]上|[寫写]完|求[月推訂订收]|[來来晚]了/

/** 番外, 番外一 …, 番外：…, 番外篇, 番外（上） */
const EXTRA = new RegExp(`^番外[篇卷]?[${NUMERALS}]*(?:$|[\\s　:：、.．\\-—(（「【之][^。]{0,30}$)`)
/** 番外 with its title run on, which has none of a sentence's punctuation, nor its words: not 番外寫完了 */
const EXTRA_RUN_ON = /^番外(?![寫写]?完|[寫写][得到了]|[結结]束|到[此這这]|更新|[已還还會会就也是的]|[明今]天)[^\s，。！？；：,!?;:]{1,15}$/

/** A line numbered with a unit: 第一章雪夜歸人. */
interface TitledLine extends NumberedLine {
  unit: string
  /** it reads as what an author tells the readers of the chapter: from its first words (TELLS), or further on too */
  tells: boolean
  note: boolean
  /** its number stands by itself, or apart from its title: a heading anywhere */
  sure: boolean
}

/** Lines this close to each other, in characters, have no chapter between them. */
const CLOSE = 200

/** How many of the lines after one are looked at for a number missing before it. */
const AHEAD = 100

/**
 * The headings among lines numbered with a unit. `leads`: whether the next line written after
 * one can be a heading too; `bare`: whether the text has numbered lines without a unit;
 * `length`: the text's.
 */
function titledHeadings(all: TitledLine[], leads: (line: number) => boolean, bare: boolean, length: number): TitledLine[] {
  const name = (l: TitledLine): string => l.unit + l.number
  const sure = all.filter((l) => l.sure)
  const known = new Set(sure.map(name))
  const count = (lines: TitledLine[], unit: string): number => lines.filter((l) => l.unit === unit).length
  const told = all.filter((l) => l.tells)
  const units = new Map([...new Set(all.map((l) => l.unit))].map((unit) => [unit, { all: count(all, unit), sure: count(sure, unit), told: count(told, unit) }]))
  const most = Math.max(0, ...[...units].map(([unit, n]) => (CHAPTER_UNIT.test(unit) ? n.all : 0)))
  const lines = all.filter((line, i) => {
    if (line.sure) return true
    const unit = units.get(line.unit)!
    // (the book sets its titles apart, and this number has one)
    if (unit.sure * 2 > unit.all && known.has(name(line))) return false
    // (what is said of a chapter just before its title, or at the end of the book; or in a book
    // whose chapters are numbered in another way)
    const next = all[i + 1]
    if (next && name(next) === name(line) && next.at - line.at < CLOSE && !next.note && !next.title.includes('。')) return false
    if (line.tells && (unit.told * 2 > unit.all || (!next && length - line.at < CLOSE))) return false
    // (第一回見到他 in a book of 章; and a volume's title is followed by its first chapter's)
    return CHAPTER_UNIT.test(line.unit) ? unit.all * 3 >= most : leads(line.line) || (most < 2 && !bare)
  })

  const isChapter = (i: number): boolean => CHAPTER_UNIT.test(lines[i]?.unit)
  /** The line a number comes in, in the same unit after the line `i`, before they start anew or the volume ends. */
  const coming = (i: number, number: number): TitledLine | undefined => {
    for (let k = i + 1; k < lines.length && k <= i + AHEAD; k++) {
      if (isChapter(i) && !isChapter(k)) return undefined
      if (lines[k].unit !== lines[i].unit) continue
      if (lines[k].number === number) return lines[k]
      if (lines[k].number === 1) return undefined
    }
    return undefined
  }
  // where the next number comes in the same unit
  const following: number[] = []
  const next = new Map<string, number>()
  for (let i = lines.length - 1; i >= 0; i--) {
    const at = next.get(lines[i].unit) ?? lines.length
    following[i] = lines[at]?.number === lines[i].number ? following[at] : at
    next.set(lines[i].unit, i)
  }
  /** That number, 0 for none. */
  const after = (i: number): number => lines[following[i]]?.number ?? 0
  /** Whether the number of a line that isn't sure goes on from the last heading's (`before`, 0 for none) as a chapter's does. */
  const goesOn = ({ number, unit, note, at }: TitledLine, i: number, before: number): boolean => {
    // (what is said of a chapter before its title; of two lines that read so, the title is the first, unless they are close)
    const title = note ? coming(i, number) : undefined
    if (title && (!title.note || title.at - at < CLOSE)) return false
    // the two parts of a chapter, or two numbered the same by mistake
    if (number === before) return isChapter(i) && !note
    const next = after(i)
    // the first: right under a volume's title; or the second comes next, or is missing, or none does
    if (!before && number === 1) return (isChapter(i) && i > 0 && !isChapter(i - 1)) || (next > 1 && next <= 4) || (!next && unit === '章' && !note)
    if (!before || number === 1) return number + 1 === next && !(number > 1 && coming(i, 1))
    // (numbered anew without a volume's title, its first chapter missing: three in a row, far from the last)
    if (number < before) return number + 3 <= before && number + 1 === next && number + 2 === after(following[i])
    // (chapters missing, unless they come later)
    return number === before + 1 || (!coming(i, before + 1) && (number + 1 === next || number <= before + 3))
  }
  const reached = new Map<string, number>()
  return lines.filter((line, i) => {
    if (!line.sure && !goesOn(line, i, reached.get(line.unit) ?? 0)) return false
    // (chapters are often numbered anew in each volume)
    if (!CHAPTER_UNIT.test(line.unit)) for (const unit of reached.keys()) if (CHAPTER_UNIT.test(unit)) reached.delete(unit)
    reached.set(line.unit, line.number)
    return true
  })
}

/**
 * The headings without those of the contents: three or more with nothing between them, the
 * first of which comes again, over its chapter. `empty`: whether no text is between two lines.
 */
function withoutContents(headings: TitledLine[], empty: (from: number, to: number) => boolean): TitledLine[] {
  const name = (h: TitledLine): string => h.unit + h.number
  const last = new Map(headings.map((h, i) => [name(h), i]))
  const out: TitledLine[] = []
  for (let from = 0, to = 0; from < headings.length; from = to) {
    const names = new Set<string>()
    do names.add(name(headings[to++]))
    while (to < headings.length && !names.has(name(headings[to])) && empty(headings[to - 1].line, headings[to].line))
    if (to - from < 3 || last.get(name(headings[from]))! < to) out.push(...headings.slice(from, to))
  }
  return out
}

// ---------------------------------------------------------------------------
// 一、…, 1. …, 01

/** The forms a bare number comes in, each a book's own: its title in the second group, or the third. */
const BARE_FORMS = [
  // 一、雪夜歸人, 一 雪夜歸人, 一
  /^([〇○零一二三四五六七八九十百]{1,5})(?:$|[、.．:：\s　]\s*(.+)$)/,
  // 01, 1. 雪夜歸人, 1、雪夜歸人, 001 雪夜歸人; not 1.5 or 10:30
  /^([0-9０-９]{1,4})(?:$|[、\s　]\s*(.+)$|[.．:：](?![0-9０-９])\s*(.+)$)/,
  // （一）雪夜歸人, (1)
  /^[(（【]([〇○零一二三四五六七八九十百]{1,5})[)）】]\s*(.*)$/,
  /^[(（【]([0-9０-９]{1,4})[)）】]\s*(.*)$/
]
/** A number that goes on to another: 一、二、三！ */
const COUNTS = /^[〇零一二三四五六七八九十0-9]+[、，,]/

/**
 * The headings among lines that begin with a bare number, or none. Such a number says little by
 * itself: a book's chapters run on from one to the next through all of it, each with some text
 * of its own, and hardly another line is numbered as they are. A list comes close together; the
 * sections of one piece are over before the book is; those of every chapter start again and
 * again. `volumes`: the lines the volumes start at, each of which may number its chapters anew;
 * `length`: the text's.
 */
function bareHeadings(all: NumberedLine[], volumes: number[], length: number): NumberedLine[] {
  // (with titles or without, as most of them are: 12 on a line of its own among 11、北行 and 12、棋局)
  const titled = all.filter(({ title }) => title)
  const numbered = titled.length * 3 >= all.length * 2 ? titled : titled.length * 3 <= all.length ? all.filter(({ title }) => !title) : all
  const close = (i: number): boolean => numbered[i + 1]?.number === numbered[i]?.number + 1 && numbered[i + 1].at - numbered[i].at < CLOSE
  // (three or more: two chapters may come close, one of them a word to the readers)
  const lines = numbered.filter((_, i) => !(close(i - 1) && (close(i) || close(i - 2))) && !(close(i) && close(i + 1)))
  const last = new Map(lines.map((c, i) => [c.number, i]))
  const run: NumberedLine[] = []
  let volume = 0
  lines.forEach((line, i) => {
    const before = run[run.length - 1]
    while (volumes[volume] < before?.line) volume++
    // (a chapter or two missing, as happens, unless they come later)
    const missing = !!before && line.number > before.number && line.number <= before.number + 3 && (last.get(before.number + 1) ?? -1) < i
    // (a file may be the second half of a book: 51., 52., …)
    const first = before ? line.number <= 1 && volumes[volume] < line.line : line.number <= 1 || lines[i + 1]?.number === line.number + 1
    if (line.number === before?.number + 1 || missing || first) run.push(line)
  })
  if (run.length < 3 || run.length < (lines.length * 2) / 3) return []
  const stretches = run.map(({ at }, i) => (run[i + 1]?.at ?? length) - at)
  return Math.max(run[0].at, ...stretches) <= length / 2 ? run : []
}

// ---------------------------------------------------------------------------

/**
 * Which lines of a plain text are the headings of its chapters. The forms Chinese novels have
 * are told from sentences by the whole of the text:
 * - 第一章, alone or with a title apart from it, 【第一章】, 楔子 and 番外 are headings anywhere;
 * - 第一章雪夜歸人, its title run on, is one where its number is next: 第一章講的是雪夜 can stand
 *   in any chapter (titledHeadings); so is 番外結婚, with a text of its own;
 * - 一、…, 1. … and 01 are where hardly anything else numbers the chapters (bareHeadings);
 * - the lines of the contents before the first chapter are none (withoutContents), nor is a
 *   title said again under itself.
 */
export function chapterHeadings(lines: string[]): boolean[] {
  const headings = new Array<boolean>(lines.length).fill(false)
  /** what has the look of a heading, one of those below or not */
  const maybe = new Set<number>()
  const titled: TitledLine[] = []
  const seen = new Set<string>()
  const bare: NumberedLine[][] = BARE_FORMS.map(() => [])
  /** 番外 with its title run on */
  const extras: number[] = []
  let english = 0
  let length = 0
  /** the line written last */
  let above = ''
  for (let i = 0; i < lines.length; i++) {
    const at = length
    length += lines[i].length
    const line = lines[i].trim()
    if (!line) continue
    // (a title said again just under itself is the text's)
    const again = line === above
    above = line
    if (again || line.length > LONGEST || !MAY_BE_HEADING.test(line)) continue
    const s = line.replace(BEFORE_TITLE, '')
    const found = WITH_UNIT.exec(s)
    if (found) {
      const unit = found[3].replace('节', '節').replace('话', '話')
      const apart = !found[5] || !!found[4] || APART.test(found[5]) || PART.test(found[5])
      const title = found[5].replace(APART, '').trim()
      const number = numberOf(found[2])
      const tells = TELLS.test(title) && !PART_AT_END.test(title)
      const sentence = !apart && (SENTENCE.test(title) || GOES_ON.test(found[3] + title) || (!CHAPTER_UNIT.test(unit) && (tells || /[，,]/.test(title))))
      // (第三章 完 ends the chapter it numbers; a last chapter can be called 完, but no volume is)
      const ends = ENDS.test(title) && (!apart || !CHAPTER_UNIT.test(unit) || seen.has(unit + number))
      if (sentence || ends || title.length > (apart ? 40 : 30)) continue
      titled.push({ line: i, at, number, unit, title, tells, note: tells || (NOTE.test(title) && !PART_AT_END.test(title)), sure: apart && !title.includes('。') })
      seen.add(unit + number)
      maybe.add(i)
    } else if (ENGLISH.test(s)) {
      headings[i] = true
      english++
    } else if (NAMED.test(s) || EXTRA.test(s) || ENGLISH_NAMED.test(s)) {
      headings[i] = true
    } else if (EXTRA_RUN_ON.test(s)) {
      extras.push(i)
    } else {
      BARE_FORMS.forEach((form, k) => {
        const m = form.exec(s)
        const title = m?.[2] ?? m?.[3] ?? ''
        if (!m || title.length > 30 || SENTENCE.test(title) || COUNTS.test(title)) return
        bare[k].push({ line: i, at, number: numberOf(m[1]), title })
        maybe.add(i)
      })
    }
    if (headings[i]) maybe.add(i)
  }

  const empty = (from: number, to: number): boolean => {
    for (let i = from + 1; i < to; i++) if (lines[i].trim()) return false
    return true
  }
  const leads = (line: number): boolean => {
    let next = line + 1
    while (next < lines.length && !lines[next].trim()) next++
    return maybe.has(next)
  }
  let numbered = withoutContents(titledHeadings(titled, leads, bare.some((form) => form.length > 2), length), empty)
  const isChapter = ({ unit }: TitledLine): boolean => CHAPTER_UNIT.test(unit)
  const chapters = numbered.filter(isChapter).length + english
  const volumes = numbered.filter((n) => !isChapter(n)).map(({ line }) => line)
  const run = bare.map((form) => bareHeadings(form, volumes, length)).reduce((most, each) => (each.length > most.length ? each : most))
  if (run.length && (chapters < 2 || run.length > 2 * chapters)) {
    for (const { line } of run) headings[line] = true
    // (第四章送上 is what an author says of a chapter where they are 1、, 2、, …)
    numbered = numbered.filter((n) => n.sure || !isChapter(n))
  }
  for (const { line } of numbered) headings[line] = true
  // (番外不收費 at the end of a chapter; 番外結婚 has a text of its own)
  const others = [...maybe, lines.length].sort((x, y) => x - y)
  let next = 0
  for (const line of extras) {
    while (others[next] <= line) next++
    let text = 0
    for (let i = line + 1; i < others[next] && text < CLOSE; i++) text += lines[i].trim().length
    headings[line] = text >= CLOSE
  }
  return headings
}
