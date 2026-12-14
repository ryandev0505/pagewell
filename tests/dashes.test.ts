import { describe, expect, it } from 'vitest'
import { holdDashes, holdPieces } from '../src/renderer/src/reader/engine/dashes'
import { stripSoftHyphens } from '../src/renderer/src/reader/engine/hyphenation'

const WJ = String.fromCharCode(0x2060)
const NBSP = String.fromCharCode(0xa0)
const FEFF = String.fromCharCode(0xfeff)
const ZWSP = String.fromCharCode(0x200b)
/** ~ for a word joiner, _ for a no-break space, | for a zero-width space */
const shown = (text: string): string => text.replaceAll(WJ, '~').replaceAll(NBSP, '_').replaceAll(ZWSP, '|')

describe('a dash keeps to the word before it', () => {
  it('holds an em dash set close with a word joiner, and says where it went', () => {
    const held = holdDashes('barely twenty—and he was older')
    expect(shown(held.text)).toBe('barely twenty~—and he was older')
    expect(held.inserted).toEqual([13])
    // each dash of a sentence, the offsets as they are in the text returned
    const many = holdDashes('“Are you—are you fond—of—of dogs?”')
    expect(shown(many.text)).toBe('“Are you~—are you fond~—of~—of dogs?”')
    expect(many.inserted).toEqual([8, 22, 26])
    for (const at of many.inserted) expect(many.text[at]).toBe(WJ)
    // ...and the text is as it was without them
    expect(stripSoftHyphens(many.text)).toBe('“Are you—are you fond—of—of dogs?”')
  })

  it('lets a line break between a dash and the quotation after it, as it could before the dash', () => {
    const held = holdDashes('“Yes,” said he—“no.”')
    expect(shown(held.text)).toBe('“Yes,” said he~—|“no.”')
    expect(held.inserted).toEqual([14, 16])
    expect(stripSoftHyphens(held.text)).toBe('“Yes,” said he—“no.”')
    expect(shown(holdDashes('life——‘Yes’').text)).toBe('life~——|‘Yes’')
    // a quotation after a spaced dash already starts after a space
    expect(shown(holdDashes('he — “no”').text)).toBe('he_— “no”')
  })

  it('makes the space before a spaced dash a no-break space, a character for a character', () => {
    for (const text of ['barely twenty – and he', 'barely twenty — and he', 'Mr. —— said']) {
      const held = holdDashes(text)
      expect(held.text).toHaveLength(text.length)
      expect(held.inserted).toEqual([])
      expect(stripSoftHyphens(held.text)).toBe(text)
    }
    expect(shown(holdDashes('barely twenty – and he').text)).toBe('barely twenty_– and he')
    // a run of white space (a line break and an indent in the book's file) shows as one space
    expect(shown(holdDashes('barely twenty\n   — and').text)).toBe('barely twenty~~~_— and')
    // a closing mark after it, or the paragraph's end
    expect(shown(holdDashes('“If I — ” she said').text)).toBe('“If I_— ” she said')
    expect(shown(holdDashes('he thought of Mr. ——').text)).toBe('he thought of Mr._——')
    expect(shown(holdDashes('said Mr. ——', '', 'x').text)).toBe('said Mr. ——')
  })

  it('leaves the space before a dash that belongs to the word after it', () => {
    // a county named only in part, in an address (Jane Eyre): the line may break before it
    expect(holdDashes('Thornfield, near Millcote, ——shire.”').text).toBe('Thornfield, near Millcote, ——shire.”')
    // ...the word after it in the next text node (<i>)
    expect(holdDashes('near Millcote, ——', '', 's').text).toBe('near Millcote, ——')
  })

  it('looks at the text before it in the paragraph, and leaves a dash that opens one', () => {
    expect(shown(holdDashes('—and he', 'y').text)).toBe('~—and he')
    expect(holdDashes('—and he', 'y').inserted).toEqual([0])
    expect(shown(holdDashes(' – and he', 'y').text)).toBe('_– and he')
    for (const text of ['—Hello', ' — Hello', '\n— Hello']) expect(holdDashes(text).text).toBe(text)
    // white space before it in the node before as well: one space shows, and stays
    expect(holdDashes(' – and', 'said ').text).toBe(' – and')
  })

  it('leaves a dash set among Chinese, Japanese or Korean text as it is, in a book of any language', () => {
    for (const text of [
      '蒼蠅包網兒——好大面皮。', // 西遊記
      '道：「——」',
      '“——”他說',
      '中文 — 中文',
      'he wrote 好——',
      'カタカナ——ひらがな',
      '한국어——한국어'
    ]) {
      expect(holdDashes(text), text).toEqual({ text, inserted: [] })
    }
    // ...the Chinese in the text nodes either side
    expect(holdDashes('——好', '網兒').text).toBe('——好')
    expect(holdDashes('網兒——', '', '好大').text).toBe('網兒——')
    expect(holdDashes('網兒——', '', '“好').text).toBe('網兒——')
    // English in the same paragraph is held as before
    expect(shown(holdDashes('網兒——好大面皮。Then twenty—and').text)).toBe('網兒——好大面皮。Then twenty~—and')
  })

  it('looks for the text beside a dash in its paragraph, not in code beside it', () => {
    const p = {}
    const q = {}
    // <p>barely <i>twenty</i>—and</p>: held to the word in the node before
    expect(holdPieces([{ text: 'barely ', block: p }, { text: 'twenty', block: p }, { text: '—and', block: p }])).toEqual([
      null,
      null,
      { text: `${WJ}—and`, inserted: [0] }
    ])
    // <p>He typed <code>ls</code>—and…</p>: code is left as it is, and nothing is held to it
    expect(holdPieces([{ text: 'He typed ', block: p }, { text: 'ls', block: p, kept: true }, { text: '—and it ran', block: p }])).toEqual([
      null,
      null,
      null
    ])
    expect(holdPieces([{ text: 'a—b', block: p, kept: true }])).toEqual([null])
    // nor to the paragraph before
    expect(holdPieces([{ text: 'twenty', block: p }, { text: '—and', block: q }])).toEqual([null, null])
  })

  it('leaves dashes that are held already, and those a line never starts with', () => {
    for (const text of [
      `twenty${WJ}—and`, // a book's own joiner (Standard Ebooks)
      `twenty${FEFF}—and`,
      `twenty${NBSP}— and`,
      '1914–1918', // an en dash set close: a line breaks after it only
      'well-known',
      'no dash at all'
    ]) {
      const held = holdDashes(text)
      expect(held.text).toBe(text)
      expect(held.inserted).toEqual([])
    }
    // a run of dashes is held once, before its first
    expect(shown(holdDashes('situation of life——” Mrs. Philips').text)).toBe('situation of life~——” Mrs. Philips')
  })
})
