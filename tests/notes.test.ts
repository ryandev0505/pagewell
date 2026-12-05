import { DOMParser } from '@xmldom/xmldom'
import { describe, expect, it } from 'vitest'
import { isNoteMark, LONGEST_NOTE_SHOWN, NOTE_TAGS, noteContent, noteText } from '../src/renderer/src/reader/engine/notes'

describe('isNoteMark', () => {
  it('knows the marks books refer to notes with', () => {
    for (const mark of ['1', '12', '[1]', '(23)', '*', '†', '[a]', '①', '註1', '［注3］', '〔一〕', ' [ 4 ] ', 'iv']) {
      expect(isNoteMark(mark), mark).toBe(true)
    }
  })

  it('leaves the words of a link alone', () => {
    for (const text of ['', 'Chapter 1', 'the end of the book', 'see note', '第一回', '12345', 'Uncopyright', 'I']) {
      expect(isNoteMark(text), text).toBe(false)
    }
  })
})

/** The first element of a note's markup, parsed as a chapter is. */
function element(xhtml: string): Element {
  const doc = new DOMParser().parseFromString(
    `<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>${xhtml}</body></html>`,
    'application/xhtml+xml'
  )
  return doc.getElementsByTagName('body')[0].firstChild as unknown as Element
}

describe('noteContent', () => {
  it("keeps a note's paragraphs and emphasis, and leaves out the link back to the text", () => {
    const note = element(
      '<li id="note-1" epub:type="endnote"><p>From <i>Through the Looking-Glass</i>, 1871. <a href="chapter-1.xhtml#noteref-1" epub:type="backlink">↩</a></p></li>'
    )
    expect(noteContent(note, 'noteref-1')).toEqual([
      { tag: 'p', children: ['From ', { tag: 'i', children: ['Through the Looking-Glass'] }, ', 1871.'] }
    ])
  })

  it("leaves out a label that links back to the note's mark, as Project Gutenberg's notes have", () => {
    const note = element('<p class="foot"><a id="note-3"></a><a href="#noteref-3">[3]</a> The Dodo is the author.</p>')
    expect(noteContent(note, 'noteref-3')).toEqual([{ tag: 'p', children: ['The Dodo is the author.'] }])
  })

  it('takes nothing of the book but text and the elements it knows', () => {
    const note = element(
      '<aside epub:type="footnote"><p onclick="x()" style="color:red">A <a href="https://example.com" onclick="x()">link</a>, a picture <img src="x.png" onerror="x()"/> and <script>x()</script><span class="s">a span</span>.</p></aside>'
    )
    const content = noteContent(note, null)
    expect(content).toEqual([{ tag: 'p', children: ['A ', 'link', ', a picture ', ' and ', 'a span', '.'] }])
    expect(JSON.stringify(content)).not.toMatch(/onclick|onerror|script|style|href|src/)
  })

  it('sets a note of bare text as one paragraph, and shows it in the characters of the page', () => {
    const note = element('<aside epub:type="footnote">　东胜神洲：\n佛教所说的四大部洲之一。</aside>')
    const toTraditional = (s: string): string => s.replace('东胜', '東勝')
    const content = noteContent(note, null, toTraditional)
    expect(content).toEqual([{ tag: 'p', children: ['東勝神洲： 佛教所说的四大部洲之一。'] }])
    expect(noteText(content)).toBe('東勝神洲： 佛教所说的四大部洲之一。')
  })

  it('takes an element named like something every object has for no element at all', () => {
    const note = element('<aside epub:type="footnote"><constructor>built</constructor> <toString>in</toString> <__proto__>names</__proto__></aside>')
    const content = noteContent(note, null)
    expect(content).toEqual([{ tag: 'p', children: ['built', ' ', 'in', ' ', 'names'] }])
    const tags = (nodes: typeof content): string[] => nodes.flatMap((n) => (typeof n === 'string' ? [] : [n.tag, ...tags(n.children)]))
    for (const tag of tags(content)) expect(NOTE_TAGS.has(tag)).toBe(true)
  })

  it('shows the start of a note the book makes endless, and goes no deeper than a note does', () => {
    const long = element(`<aside epub:type="footnote"><p>${'word '.repeat(5000)}</p><p>after</p></aside>`)
    const shown = noteText(noteContent(long, null))
    expect(shown.length).toBe(LONGEST_NOTE_SHOWN + 1)
    expect(shown.endsWith('…')).toBe(true)
    expect(shown).not.toContain('after')
    const deep = element(`<aside epub:type="footnote">${'<span>'.repeat(5000)}deep${'</span>'.repeat(5000)}shallow</aside>`)
    expect(noteText(noteContent(deep, null))).toBe('shallow')
    // a note of empty elements without end: read so far and no further
    const empty = element(`<aside epub:type="footnote">start${'<br/>'.repeat(50000)}end</aside>`)
    const pieces = noteContent(empty, null)
    expect(noteText(pieces)).toBe('start')
    expect(JSON.stringify(pieces).length).toBeLessThan(200000)
  })

  it('leaves out the soft hyphens the page was hyphenated with', () => {
    const note = element('<p>A note with\u00adout its hy\u00adphens.</p>')
    expect(noteText(noteContent(note, null))).toBe('A note without its hyphens.')
  })
})
