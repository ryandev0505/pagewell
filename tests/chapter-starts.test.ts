import { DOMParser } from '@xmldom/xmldom'
import { describe, expect, it } from 'vitest'
import { chapterStartAt, Drawn, firstDrawn, leftAtTheEnd, MOST_START_PIECES, sectionPage, targetIn } from '../src/renderer/src/reader/engine/chapter-starts'

/** A chapter's document as a page lays it out: each element's box is in its data-at (left,top,width,height). */
function chapter(body: string): Document {
  return new DOMParser().parseFromString(
    `<html xmlns="http://www.w3.org/1999/xhtml"><body>${body}</body></html>`,
    'application/xhtml+xml'
  ) as unknown as Document
}

/** The boxes as the markup gives them: a letter is drawn in its element's box; no data-at, nothing drawn. */
function drawnAt(node: Node, letter?: number): Drawn | undefined {
  const el = (letter === undefined ? node : node.parentNode) as Element | null
  const at = el?.getAttribute?.('data-at')
  if (!at) return { left: 0, top: 0, width: 0, height: 0 }
  const [left, top, width, height] = at.split(',').map(Number)
  return { left, top, width, height }
}

describe('leftAtTheEnd', () => {
  const left = (body: string): boolean => leftAtTheEnd(chapter(body).getElementById('a')!)

  it('is an anchor with nothing drawn in it or after it in its file', () => {
    expect(left('<p>the end of a chapter</p><p><a id="a"/></p><div>\n <br/></div>')).toBe(true)
    for (const after of ['<h2>The next</h2>', '<div><img src="p.png"/></div>']) expect(left(`<p>before</p><a id="a"/>${after}`)).toBe(false)
    expect(left('<p>before</p><h2 id="a">A last heading</h2>')).toBe(false)
    // something to go to that has no words, or comes after much that is empty
    for (const after of ['<audio src="a.mp3"/>', '<hr/>', `${'<div><br/></div>'.repeat(300)}<p>text</p>`]) expect(left(`<p><a id="a"/></p>${after}`)).toBe(false)
    // the way back to a note's mark, at the end of the chapter's last paragraph
    expect(left('<p>The last words.<sup><a href="n.xhtml#n1">1</a></sup><a id="a"/></p>')).toBe(false)
  })
})

describe('targetIn', () => {
  /** (xmldom has no getElementsByName) */
  const page = (body: string): Document => {
    const doc = chapter(body)
    doc.getElementsByName = (name) =>
      Array.from(doc.getElementsByTagName('*')).filter((el) => el.getAttribute('name') === name) as unknown as NodeListOf<HTMLElement>
    return doc
  }
  const words = (body: string, target: string): string | null | undefined => targetIn(page(body), target)?.textContent

  it('knows a name in Chinese as it is, and as an address has it', () => {
    const body = '<h3 id="第一節">一</h3><h3 id="第二節">二</h3>'
    expect(words(body, '第一回.xhtml#第二節')).toBe('二')
    expect(words(body, `text.xhtml#${encodeURIComponent('第二節')}`)).toBe('二')
  })

  it('takes a name as it is written first: a % can be its own', () => {
    expect(words('<p id="a b">read</p><p id="a%20b">written</p>', 't.xhtml#a%20b')).toBe('written')
    expect(words('<p id="100%">all</p>', 't.xhtml#100%')).toBe('all')
  })

  it('knows an <a name>, but not what a page says of itself', () => {
    expect(words('<meta name="author" content="?"/><a name="author">by</a>', 't.xhtml#author')).toBe('by')
    expect(words('<a name="第二節">二</a>', `t.xhtml#${encodeURIComponent('第二節')}`)).toBe('二')
    expect(words('<meta name="author" content="?"/>', 't.xhtml#author')).toBeUndefined()
  })

  it('finds nothing for a chapter alone, or a name it does not have', () => {
    expect(targetIn(page('<p id="">a</p>'), 't.xhtml')).toBeNull()
    expect(targetIn(page('<p id="">a</p>'), 't.xhtml#')).toBeNull()
    expect(targetIn(page('<p id="a">a</p>'), 't.xhtml#b')).toBeNull()
  })
})

describe('chapterStartAt', () => {
  it('measures a chapter from its heading, past an empty anchor left on the page before', () => {
    const doc = chapter('<p data-at="10,700,500,20">the end of chapter I.</p><a id="ch2"/> <h2 data-at="620,40,300,30">CHAPTER II.</h2>')
    expect(chapterStartAt(doc, 'text.xhtml#ch2', false, drawnAt)).toBe(620)
    // ...and down the section, in vertical lines
    expect(chapterStartAt(doc, 'text.xhtml#ch2', true, drawnAt)).toBe(40)
  })

  it('measures a chapter that opens with a picture, where the picture is', () => {
    const doc = chapter('<a id="ch3"/><div class="figcenter"><img src="i.png" data-at="1240,20,400,300"/></div><h2 data-at="1860,40,300,30">CHAPTER III.</h2>')
    expect(chapterStartAt(doc, 'text.xhtml#ch3', false, drawnAt)).toBe(1240)
  })

  it('measures a chapter that opens with a table, at its first cell', () => {
    const doc = chapter('<a id="ch4"/><table><tr><td data-at="1860,30,100,20"> Name </td><td data-at="1960,30,100,20">Date</td></tr></table>')
    expect(chapterStartAt(doc, 'text.xhtml#ch4', false, drawnAt)).toBe(1860)
  })

  it('takes the anchor itself when it is what is drawn there', () => {
    const doc = chapter('<h2 id="ch5" data-at="2480,40,300,30"></h2>')
    expect(chapterStartAt(doc, 'text.xhtml#ch5', false, drawnAt)).toBe(2480)
  })

  it('leaves unmeasured a start with nothing drawn: a hidden or empty anchor, or no anchor at all', () => {
    // an anchor in a hidden block (display: none draws it as a box of no size), its text not shown
    expect(chapterStartAt(chapter('<div style="display: none"><a id="h"/>A hidden heading</div>'), 'text.xhtml#h', false, drawnAt)).toBeUndefined()
    // an empty anchor with nothing after it
    expect(chapterStartAt(chapter('<p data-at="10,10,500,20">Text.</p><a id="end"/>'), 'text.xhtml#end', false, drawnAt)).toBeUndefined()
    // a target that isn't in the chapter, or no target in the entry
    expect(chapterStartAt(chapter('<p data-at="10,10,500,20">Text.</p>'), 'text.xhtml#gone', false, drawnAt)).toBeUndefined()
    expect(chapterStartAt(chapter('<p data-at="10,10,500,20">Text.</p>'), 'text.xhtml', false, drawnAt)).toBeUndefined()
  })

  it('goes on past a hidden heading to the first thing drawn', () => {
    const doc = chapter('<a id="ch6"/><h2 style="display: none">For screen readers</h2><p data-at="3100,40,500,20">The text.</p>')
    expect(chapterStartAt(doc, 'text.xhtml#ch6', false, drawnAt)).toBe(3100)
  })

  it('looks only so far past the anchor, whatever the book holds there', () => {
    const empty = '<span></span>'.repeat(MOST_START_PIECES)
    const doc = chapter(`<a id="far"/>${empty}<h2 data-at="620,40,300,30">CHAPTER VII.</h2>`)
    expect(chapterStartAt(doc, 'text.xhtml#far', false, drawnAt)).toBeUndefined()
  })
})

describe('firstDrawn', () => {
  const at = (doc: Document, name: string): Element => doc.getElementsByTagName(name)[0]

  it('gives the letter a text is drawn from, past its spaces', () => {
    const p = at(chapter('<p data-at="10,40,500,20">  Alice was beginning</p>'), 'p')
    expect(firstDrawn(p, 0, drawnAt)).toMatchObject({ node: p.firstChild, letter: 2 })
  })

  it('looks in a text from the letter asked for, and in what follows from its beginning', () => {
    const doc = chapter('<p data-at="10,40,500,20">Down the rabbit-hole </p><h2 data-at="10,80,500,20">CHAPTER II.</h2>')
    const text = at(doc, 'p').firstChild!
    expect(firstDrawn(text, 4, drawnAt)).toMatchObject({ node: text, letter: 5 })
    // (from the end of the text)
    expect(firstDrawn(text, 20, drawnAt)).toMatchObject({ node: at(doc, 'h2').firstChild, letter: 0 })
  })

  it('gives a picture, which has no letter', () => {
    const doc = chapter('<div><img src="plate.jpg" data-at="620,20,400,500"/></div><p data-at="1240,20,500,20">After it.</p>')
    const first = firstDrawn(at(doc, 'div'), 0, drawnAt)
    expect(first?.node).toBe(at(doc, 'img'))
    expect(first?.letter).toBeUndefined()
  })
})

describe('sectionPage', () => {
  it('counts the pages of a section from 1, a page as wide as the page size', () => {
    expect(sectionPage(0, 620)).toBe(1)
    expect(sectionPage(600, 620)).toBe(1)
    expect(sectionPage(620 + 40, 620)).toBe(2)
    expect(sectionPage(1240 + 20, 620)).toBe(3)
  })
})
