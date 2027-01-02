// What of a book is its story, for what is told of its people (people/): not a preface, a blurb or
// a list of characters, which often tell the end, nor what stands beside the story in its files.

import { CREDIT_ATTR } from '../chinese-paragraphs'
import { targetIn } from './chapter-starts'
import { NOTE_MARK_ATTR, noteElement } from './notes'
import { APART_ATTR } from './plain-text'

export type Kind = 'story' | 'other'

/** What stands round a story is called so, or ends so, in Traditional and in Simplified characters. (Its text is asked too: story-parts.ts.) */
const ROUND =
  /(?:序[言文]?|自[敘叙]|前言|引言|凡例|[導导][讀读言論论]|[簡简][介表]|介[紹绍]|提要|大[綱纲]|梗概|回[顧顾]|(?:人物|角色).{0,3}|[設设]定|[關关][係系]|[表譜谱圖图]|目[錄录次]|版[權权].{0,2}|[說说]明|[聲声]明|推[薦荐].{0,2}|[好書书總总][評评]|文案|[訪访][談谈]|附[錄录]|[後后][記记]|跋|[註注][釋释解]|致[謝谢]|感言|的[話话]|[標标][籤签]|[關关][鍵键]字|主角|配角|精[彩采].{0,4}|片段|[試试][讀读閱阅]|[搶抢]先.{1,2}|[節节][錄录選选]|[書书]摘)$/
const ROUND_ENGLISH = /^(?:cover|title ?page|copyright|(?:table of )?contents|preface|foreword|introduction|dedication|about|acknowledge?ments?|afterword|appendix|(?:end|foot)?notes|index|glossary|.{0,20}characters|.{0,12}[’']s? note|synopsis|excerpts?|map)$|project ?gutenberg/i
/** What sets a part of a title apart: 〈導讀〉 一部奇書, 推薦序：… */
const APART = /[\s:：—―─\-–·・‧.．、，,/／|｜()（）「」『』《》〈〉【】[\]［］〔〕»›]+/
/** 附錄一, 推薦序二 */
const COUNTED = /[一二三四五六七八九十0-9]{1,3}$/

/** What a title says is under it. (It may be wrong: a chapter can be called 自我介紹.) */
export function kindOfTitle(title: string): Kind {
  // (a title is short: what is longer is looked at no further)
  const words = title.slice(0, 80).trim()
  return ROUND_ENGLISH.test(words) || words.split(APART).some((part) => ROUND.test(part.replace(COUNTED, ''))) ? 'other' : 'story'
}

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
