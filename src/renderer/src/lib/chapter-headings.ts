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
function numberOf(text: string): number {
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
/** The units chapters are counted in; the others count the volumes chapters are in. */
const CHAPTER_UNIT = /[章回節話]/
/** The rest of a sentence, not a title: it ends as one, or goes on with one (第一章講的是, 第三章裡那個人), or with a word (第三回合, 第一節課) */
const SENTENCE = /[。．｡；;]|[，、：:,]$/
const GOES_ON = /^(?:回合|[節节][课課]|集[團团]|.[裡里中]?的|.[裡里](?![應应])|.[講讲說说寫写][的得了])/
/** 第三章 完: the end of a chapter */
const ENDS = /^[\s　(（【]*(?:完|終|终|未完|待續|待续|結束|结束|完結|完结)[\s　)）】。！!]*$/
/** What an author tells the readers of a chapter: 第三章送上！ */
const NOTE = /更新|晚[點点]|[奉送]上|[寫写]完|求[月推訂订收]|[來来晚]了/

/** 番外, 番外一 …, 番外：…, 番外篇, 番外（上） */
const EXTRA = new RegExp(`^番外[篇卷]?[${NUMERALS}]*(?:$|[\\s　:：、.．\\-—(（「【之][^。]{0,30}$)`)
/** 番外 with its title run on, which has none of a sentence's punctuation, nor its words: not 番外寫完了 */
const EXTRA_RUN_ON = /^番外(?![寫写]?完|[寫写][得到了]|[結结]束|到[此這这]|更新|[已還还會会就也是的]|[明今]天)[^\s，。！？；：,!?;:]{1,15}$/

/** A line numbered with a unit: 第一章雪夜歸人. */
interface TitledLine extends NumberedLine {
  unit: string
  title: string
  /** its number stands by itself, or apart from its title: a heading anywhere */
  sure: boolean
}

/**
 * Whether the number of a line that isn't sure goes on from the last heading's (`before`, 0
 * for none) as a chapter's does. `after`: the number of the next such line (0 for none).
 */
function goesOn({ number, unit, title }: TitledLine, before: number, after: number): boolean {
  const chapter = CHAPTER_UNIT.test(unit)
  // the two parts of a chapter, or two numbered the same by mistake; but of what an author says
  // of a chapter and its title, only the title
  if (number === before || (number === after && number === before + 1)) return chapter && !NOTE.test(title)
  // the first, here or in a new volume: the second comes next, or none
  if (!before || number === 1) return number + 1 === after || (number === 1 && !before && !after && unit === '章' && !NOTE.test(title))
  if (number < before) return false
  // (a chapter or two missing, unless they come later; more only where the numbers go on from there)
  return number === before + 1 || number + 1 === after || (number <= before + 3 && !(after > before && after < number))
}

/** The headings among lines numbered with a unit. */
function titledHeadings(lines: TitledLine[]): TitledLine[] {
  const after: number[] = []
  const next = new Map<string, number>()
  for (let i = lines.length - 1; i >= 0; i--) {
    after[i] = next.get(lines[i].unit) ?? 0
    next.set(lines[i].unit, lines[i].number)
  }
  const reached = new Map<string, number>()
  return lines.filter((line, i) => {
    if (!line.sure && !goesOn(line, reached.get(line.unit) ?? 0, after[i])) return false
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
/** Lines numbered one after another this close to each other, in characters, are a list's, or the contents'. */
const LIST_CLOSE = 200

/**
 * The headings among lines that begin with a bare number, or none. Such a number says little by
 * itself: a book's chapters run on from one to the next through all of it, each with some text
 * of its own, and hardly another line is numbered as they are. A list comes close together; the
 * sections of one piece are over before the book is; those of every chapter start again and
 * again. `volumes`: the lines the volumes start at, each of which may number its chapters anew;
 * `length`: the text's.
 */
function bareHeadings(numbered: NumberedLine[], volumes: number[], length: number): NumberedLine[] {
  const close = (i: number): boolean => numbered[i + 1]?.number === numbered[i]?.number + 1 && numbered[i + 1].at - numbered[i].at < LIST_CLOSE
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
 *   in any chapter (titledHeadings);
 * - 一、…, 1. … and 01 are where nothing else numbers the chapters (bareHeadings);
 * - the lines of the contents before the first chapter are none (withoutContents).
 */
export function chapterHeadings(lines: string[]): boolean[] {
  const headings = new Array<boolean>(lines.length).fill(false)
  const titled: TitledLine[] = []
  const seen = new Set<string>()
  const bare: NumberedLine[][] = BARE_FORMS.map(() => [])
  let english = false
  let length = 0
  for (let i = 0; i < lines.length; i++) {
    const at = length
    length += lines[i].length
    const line = lines[i].trim()
    if (!line || line.length > LONGEST || !MAY_BE_HEADING.test(line)) continue
    const s = line.replace(BEFORE_TITLE, '')
    const found = WITH_UNIT.exec(s)
    if (found) {
      const unit = found[3].replace('节', '節').replace('话', '話')
      const apart = !found[5] || !!found[4] || APART.test(found[5])
      const title = found[5].replace(APART, '').trim()
      const number = numberOf(found[2])
      const sentence = !apart && (SENTENCE.test(title) || GOES_ON.test(found[3] + title))
      // (第三章 完 ends the chapter it numbers; a last chapter can be called 完, but no volume is)
      const ends = ENDS.test(title) && (!apart || !CHAPTER_UNIT.test(unit) || seen.has(unit + number))
      if (sentence || ends || title.length > (apart ? 40 : 30)) continue
      titled.push({ line: i, at, number, unit, title, sure: apart && !title.includes('。') })
      seen.add(unit + number)
    } else if (ENGLISH.test(s)) {
      headings[i] = english = true
    } else if (NAMED.test(s) || EXTRA.test(s) || EXTRA_RUN_ON.test(s) || ENGLISH_NAMED.test(s)) {
      headings[i] = true
    } else {
      BARE_FORMS.forEach((form, k) => {
        const m = form.exec(s)
        const title = m?.[2] ?? m?.[3] ?? ''
        if (m && title.length <= 30 && !SENTENCE.test(title) && !COUNTS.test(title)) bare[k].push({ line: i, at, number: numberOf(m[1]) })
      })
    }
  }

  const empty = (from: number, to: number): boolean => {
    for (let i = from + 1; i < to; i++) if (lines[i].trim()) return false
    return true
  }
  const numbered = withoutContents(titledHeadings(titled), empty)
  for (const { line } of numbered) headings[line] = true
  if (!english && numbered.filter(({ unit }) => CHAPTER_UNIT.test(unit)).length < 2) {
    const volumes = numbered.map(({ line }) => line)
    const runs = bare.map((form) => bareHeadings(form, volumes, length))
    for (const { line } of runs.reduce((most, run) => (run.length > most.length ? run : most))) headings[line] = true
  }
  return headings
}
