// What of a book is its story, for what is told of its people (people/): not a preface, a blurb or
// a list of characters, which often tell the end, nor what stands beside the story in its files.

import { CREDIT_ATTR } from '../chinese-paragraphs'
import { targetIn } from './chapter-starts'
import { NOTE_MARK_ATTR, noteElement } from './notes'
import { APART_ATTR } from './plain-text'

export type Kind = 'story' | 'other'

const NUMBER = '[0-9０-９〇零一二三四五六七八九十百千兩两]{1,7}'
/** 第三回 …, 卷二, 楔子, 番外 …: a chapter, whatever else it is called. */
const CHAPTER = new RegExp(`^(?:(?:正文)?第${NUMBER}[章回節节卷集部篇幕話话]|卷之?${NUMBER}|序[幕章曲]|楔子|引子|[緣缘]起|尾[聲声]|[終终][章曲]|番外|chapter\\b|part\\b|prologue|epilogue)`, 'i')

// What a book has round its story, in Traditional and in Simplified characters.
const PREFACE =
  '(?:(?:自|代|原|[總总]|小|大|[譯译]者?|作者|[編编]者|推[薦荐]|[新再初]版|修[訂订]版|重印|中文版|[繁簡简][體体]版|出版)?序[言文]?' +
  '|前言|弁言|引言|[緒绪][言論论]|[導导][讀读言論论]|凡例|例言|[題题][記记詞词]|[寫写]在前面|卷首[語语]|致[讀读]者)'
const BLURB =
  '(?:(?:[內内]容|故事|作品|作者|[譯译]者|[編编]者|人物|角色|本[書书]|[圖图][書书]|[劇剧]情|全[書书])?(?:[簡简]介|介[紹绍]|提要|梗概|概要|摘要)' +
  '|[關关][於于](?:作者|[譯译]者|本[書书])|(?:作者|[譯译]者|[編编]者|出版者)的?[話话]|文案)'
const PEOPLE = '(?:(?:主要|登[場场]|出[場场])?(?:人物|角色)(?:[關关][係系][表圖图]?|表|一[覽览]表?|[圖图]?[譜谱])|(?:主要|登[場场]|出[場场])(?:人物|角色))'
const PAGES =
  '(?:[總总]?目[錄录次]|版[權权](?:[頁页]|信息|[資资][訊讯料]|[聲声]明|所有)?|出版[說说]明|[編编]者?[按語语]|[編编][輯辑]推[薦荐]|封[面底]|扉[頁页]|[書书]名[頁页]?|[標标][題题][頁页]' +
  '|[獻献][詞词辭辞]|[題题][獻献]|(?:名家|各界|名人|[媒][體体])?推[薦荐][語语]?|好[評评]|[書书][評评])'
const AFTER =
  '(?:(?:[再初新]版|[譯译]|[編编])?[後后][記记]|[譯译]?[後后]?跋[語语文]?|附[錄录]|年[表譜谱]|大事[記记年]表?|[參参]考(?:[書书]目|文[獻献]|[資资]料)|[註注][釋释解]|尾[註注]|索引' +
  '|致[謝谢]|[謝谢][辭辞詞词]|(?:完本|完[結结]|上架)?感言|[結结]束?[語语])'
const ROUND = `(?:${PREFACE}|${BLURB}|${PEOPLE}|${PAGES}|${AFTER})`
const APART = '\\s:：—―─\\-–·・‧.．、，,/／|｜(（「『《〈【»›》〉」』）)】'
/** 序, 推薦序二, 附錄一 賈府世系, 導讀——… (but not 前言不搭後語) */
const STARTS = new RegExp(`^(?:${ROUND}(?:之?${NUMBER})?(?:$|[${APART}])|[獻献][給给])`)
/** 《紅樓夢》導讀, 三民版自序, 胡適序 (but not 新秩序) */
const ENDS = new RegExp(`(?:[${APART}]${ROUND}|自序|代序|[譯译總总原版薦荐]序|[導导][讀读]|[內内]容[簡简]介|[後后][記记]|人物(?:表|介[紹绍]|[關关][係系][表圖图]?)|凡例|^\\S{2,3}(?<![秩次順顺程排時时有工循語语花])序)$`)
const ENGLISH = /^(?:cover|title ?page|half ?title|copyright|(?:table of )?contents|preface|foreword|introduction|dedication|about the (?:author|translator|book)|acknowledge?ments?|afterword|appendix|(?:end|foot)?notes|index|bibliography|glossary|colophon|praise for|also by)\b/i
const GUTENBERG = /project gutenberg/i

/** A title without what stands round it, and the number before one that has a name as well: 【內容簡介】, 02. 序 */
const bare = (title: string): string => {
  const words = title.trim().replace(/^[\s【[［〔(（「『☆★]+|[】\]］〕)）」』]+$/g, '')
  return words.replace(new RegExp(`^${NUMBER}[.．、:：\\s]+(?=\\S)`), '')
}

/** Whether a title names a chapter of a story, by its number or its place. */
export const namesChapter = (title: string): boolean => CHAPTER.test(bare(title))

/** What a title of the contents says is under it. */
export function kindOfTitle(title: string): Kind {
  const words = bare(title)
  return !CHAPTER.test(words) && (STARTS.test(words) || ENDS.test(words) || ENGLISH.test(words) || GUTENBERG.test(words)) ? 'other' : 'story'
}

/** Whether a title is that of the contents, under which some books list all of their chapters. */
export const namesContents = (title: string): boolean => /^(?:[總总]?目[錄录次]|(?:table of )?contents)/i.test(bare(title))

const STORY_TYPES = /\b(?:bodymatter|(?:sub)?chapter|part|volume|prologue|epilogue)\b/
const OTHER_TYPES =
  /\b(?:frontmatter|backmatter|cover|toc|landmarks|lo[aitv]|page-list|preface|foreword|introduction|preamble|(?:half)?titlepage|copyright-page|seriespage|imprint|imprimatur|dedication|epigraph|acknowledge?ments|contributors|other-credits|errata|revision-history|colophon|appendix|afterword|glossary|biblio\w*|index|(?:end|rear|foot)notes?)\b/
const NOTE_TYPES = /\b(?:end|rear|foot)notes?\b/

/** An element's EPUB and ARIA roles. */
const typesOf = (el: Element): string =>
  `${el.getAttribute('epub:type') ?? el.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? ''} ${(el.getAttribute('role') ?? '').replace(/doc-/g, '')}`.toLowerCase()

/** What a file says itself that it is (epub:type), on its body or on the one block that holds it all. */
export function kindOfFile(doc: Document): Kind | undefined {
  let el: Element | undefined = doc.body ?? undefined
  for (let n = 0; el && n < 4; n++) {
    const types = typesOf(el)
    // (frontmatter prologue: the word that says more)
    if (STORY_TYPES.test(types)) return 'story'
    if (OTHER_TYPES.test(types)) return 'other'
    const [only, more]: Element[] = Array.from(el.children)
    el = more ? undefined : only
  }
  return undefined
}

/** What stands beside the story in a file: what Project Gutenberg adds, and links to other parts. */
const BESIDE = `#pg-header, #pg-footer, #pg-machine-header, #pg-start-separator, #pg-end-separator, .pgheader, .pgfooter, .pg-boilerplate, [${CREDIT_ATTR}], nav`

/** Where the marks of notes in a chapter lead (markNoteLinks). */
export const noteLinks = (doc: Document): string[] => Array.from(doc.querySelectorAll(`a[${NOTE_MARK_ATTR}]`), (mark) => mark.getAttribute('href') ?? '').filter((href) => href.includes('#'))

/** Marks what is in a chapter and isn't its story; `notes`: the links that lead to notes in it, looked for `until` then. */
export function markApart(doc: Document, notes: Iterable<string>, until = Infinity): void {
  const apart = Array.from(doc.querySelectorAll(BESIDE))
  // (an attribute of a namespace in the file's own markup, and of a name with a colon in the page's)
  for (const el of doc.querySelectorAll('[*|type], [epub\\:type], [role]')) if (NOTE_TYPES.test(typesOf(el))) apart.push(el)
  for (const el of doc.querySelectorAll('[class*="footnote" i], [class*="endnote" i]')) if (/^(aside|dd|div|dl|li|ol|p|section|ul)$/.test(el.localName)) apart.push(el)
  for (const link of notes) {
    if (performance.now() > until) break
    const target = targetIn(doc, link)
    const note = target && noteElement(target, false)
    if (note) apart.push(note)
  }
  for (const el of apart) el.setAttribute(APART_ATTR, '')
}
