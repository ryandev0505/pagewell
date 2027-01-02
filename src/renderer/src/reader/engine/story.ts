// What of a book is its story, for what is told of its people (people/): not a preface, a blurb or
// a list of characters, which often tell the end, nor what stands beside the story in its files.

import { CREDIT_ATTR } from '../chinese-paragraphs'
import { targetIn } from './chapter-starts'
import { NOTE_MARK_ATTR, noteElement } from './notes'
import { APART_ATTR } from './plain-text'

export type Kind = 'story' | 'other'

const NUMBER = '[0-9０-９〇零一二三四五六七八九十百千兩两]{1,7}'
/** 第三回 …, 卷二, 楔子, 番外 …: a chapter, whatever else it is called. */
const CHAPTER = new RegExp(`^(?:(?:正文)?第${NUMBER}[章回節节卷集部篇幕話话]|卷之?${NUMBER}|序[幕章曲]|楔子(?!之?前)|引子|[緣缘]起|尾[聲声]|[終终][章曲]|番外|chapter\\b|part\\b|prologue|epilogue)`, 'i')
/** ...one a story can begin with: what stands before the first of these is no story. */
const OPENING = new RegExp(`^(?:(?:正文)?第${NUMBER}[章回節节卷集部篇幕話话]|卷之?${NUMBER}|[上中下][卷冊册部篇]|正文(?:卷|$)|序[幕章曲]|楔子(?!之?前)|引子|[緣缘]起|chapter\\b|part\\b|prologue)`, 'i')
/** 01 雨夜, 一、雨夜: a number without its unit, which a list of anything can have */
const COUNTED = new RegExp(`^${NUMBER}(?:$|[.．、:：\\s])`)

// What a book has round its story, in Traditional and in Simplified characters: each of these is a
// title, or a part of one that is set apart (〈導讀〉 一部奇書).
const PREFACE =
  '(?:(?:自|代|原|[總总]|小|大|[譯译]者?|作者|[編编]者|推[薦荐]|[新再初]版|修[訂订]版|重印|中文版|[繁簡简][體体]版|出版)?序[言文]?' +
  '|.{0,6}(?:前言|[導导][讀读言論论])|弁言|引言|小引|[緒绪][言論论]|凡例|例言|[題题][記记詞词]|[寫写]在.{0,6}[前後后頭头](?:[面邊边])?(?:的[話话])?|.{0,6}[前後后](?:[面邊边])?的[話话]|卷首[語语]|[開开][場场]白|致[讀读]者|.{0,4}[閱阅導导][讀读]指南)'
const BLURB =
  '(?:.{0,6}(?:[簡简]介|介[紹绍]|提要|梗概|概要|摘要|大[綱纲]|[設设]定集?|人[設设])|[關关][於于](?:作者|[譯译]者|本[書书])|(?:作者|[譯译]者|[編编]者|出版者|[筆笔]者).{0,3}[話话]' +
  '|作者有[話话](?:要)?[說说]|文案|(?:前情|上集|上回|上文).{0,2}(?:提要|回[顧顾]|[簡简]介|摘要)?|世界[觀观](?:[設设]定)?|(?:故事|[時时]代)背景|[內内]容[標标][籤签]|(?:作品|[書书]籍|[圖图][書书])(?:相[關关]|信息|[資资][訊讯料]))'
const WHO = '(?:主要|重要|登[場场]|出[場场]|[書书]中|本[書书]|[劇剧]中|全[書书]|故事|小[說说]|相[關关]|主要登[場场])'
const PEOPLE =
  `(?:${WHO}?的?(?:人物|角色|主角|配角)(?:[們们])?(?:小[傳传]|[誌志][錄录]?|[關关][係系][表圖图]?|[對对]照?表|表|一[覽览]表?|列表|名[單单錄录]|[圖图]?[譜谱]|[圖图][鑑鉴]?|[檔档]案|[資资]料|索引|[說说]明)?|.{0,6}世系[表圖图譜谱]?|.{0,6}[族家系宗][譜谱]|.{0,6}[關关][係系][表圖图])`
const PAGES =
  '(?:[總总]?目[錄录次]|版[權权](?:[頁页]|信息|[資资][訊讯料]|[聲声]明|所有)?|.{0,4}[聲声]明|(?:出版|[編编][輯辑]|[編编]者|[譯译]者|[體体]例|[閱阅][讀读]|使用|版本|本[書书]|[補补]充)[說说]明|(?:出版|[寫写]作|[創创]作|成[書书])[緣缘]起|[編编]者?[按語语]|作者[按語语]|封[面底]|扉[頁页]|[書书]名[頁页]?|[標标][題题][頁页]' +
  '|[獻献][詞词辭辞]|[題题][獻献]|.{0,6}推[薦荐](?:[語语文詞词人]|序文?)?|.{0,6}(?:好|佳)[評评]|.{0,6}[讚赞][譽誉語语辭辞]|(?:各界|名家|[媒][體体]|[讀读]者).{0,2}[評评][價价論论]|[書书][評评])'
const AFTER =
  '(?:(?:[再初新]版|[譯译]|[編编])?[後后][記记]|[譯译]?[後后]?跋[語语文]?|附[錄录]|.{0,4}年[表譜谱]|大事[記记年]表?|[參参]考(?:[書书]目|文[獻献]|[資资]料)|[註注][釋释解]|尾[註注]|索引' +
  '|致[謝谢]|[謝谢][辭辞詞词]|(?:完本|完[結结]|上架)?感言|[結结]束?[語语])'
const ROUND = `(?:${PREFACE}|${BLURB}|${PEOPLE}|${PAGES}|${AFTER})`
/** 序, 推薦序二, 附錄一 (but not 前言不搭後語); 自序, 胡適序 (but not 新秩序); 獻給… */
const ROUND_IT = new RegExp(`^(?:${ROUND}(?:之?${NUMBER})?|.{0,8}(?:自序|代序|[譯译總总原版薦荐]序)|\\S{2,3}(?<![秩次順顺程排時时有工循語语花])序|[獻献][给給].*)$`)
/** What sets a part of a title apart. */
const APART = /[\s:：—―─\-–·・‧.．、，,/／|｜()（）「」『』《》〈〉【】[\]［］〔〕»›]+/
const ENGLISH =
  /^(?:cover|title ?page|half ?title|copyright|(?:table of )?contents|preface|foreword|introduction|dedication|about the (?:author|translator|book)|acknowledge?ments?|afterword|appendix|(?:end|foot)?notes|index|bibliography|glossary|colophon|(?:advance )?praise\b|also by|(?:(?:the )?(?:main |principal )?(?:cast|list)(?: of)?(?: the)? |the |main |principal )?characters|cast$|dramatis person|who[’']?s who|synopsis|summary|blurb|reviews?$|(?:an? )?(?:author|translator|editor|publisher)[’']?s? (?:note|preface|introduction)|family tree|genealog|timeline|chronology|maps?$)/i
const GUTENBERG = /project gutenberg/i

/** A title without what stands round it, and the number before one that has a name as well: 【內容簡介】, 02. 序 */
const bare = (title: string): string => {
  const words = title.trim().replace(/^[\s【[［〔(（「『☆★]+|[】\]］〕)）」』:：]+$/g, '')
  return words.replace(new RegExp(`^${NUMBER}[.．、:：\\s]+(?=\\S)`), '')
}

/** Whether a title names a chapter of a story, by its number or its place. */
export const namesChapter = (title: string): boolean => CHAPTER.test(bare(title))

/** Whether a title names a chapter that a story can begin with. */
export const namesOpening = (title: string): boolean => OPENING.test(bare(title))

/** Whether a title begins with a number alone. */
export const isCounted = (title: string): boolean => COUNTED.test(title.trim())

/** What a title of the contents says is under it. */
export function kindOfTitle(title: string): Kind {
  const words = bare(title)
  if (CHAPTER.test(words)) return 'story'
  // (a title is short: what is longer is looked at no further)
  const round = ENGLISH.test(words) || GUTENBERG.test(words) || words.slice(0, 80).split(APART).some((part) => ROUND_IT.test(part))
  return round ? 'other' : 'story'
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
