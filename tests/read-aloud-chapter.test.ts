import { describe, expect, it } from 'vitest'
import { isNoteSup, startsBlock } from '../src/renderer/src/reader/read-aloud/chapter-text'

describe('read aloud: raised text', () => {
  it('leaves out the number of a note', () => {
    // marked up as a reference to a note
    expect(isNoteSup('1', 'noteref', false)).toBe(true)
    expect(isNoteSup('12', 'doc-noteref', false)).toBe(true)
    // a note's mark in a link (Project Gutenberg's [3], a star)
    expect(isNoteSup('1', '', true)).toBe(true)
    expect(isNoteSup('[3]', '', true)).toBe(true)
    expect(isNoteSup('*', '', true)).toBe(true)
  })

  it('reads raised text that is the text’s own', () => {
    // XIXe siècle, 10 m², the 1st, Mme
    expect(isNoteSup('e', '', false)).toBe(false)
    expect(isNoteSup('2', '', false)).toBe(false)
    expect(isNoteSup('st', '', false)).toBe(false)
    expect(isNoteSup('me', '', false)).toBe(false)
    // a link with words in it is not a mark
    expect(isNoteSup('see the notes', '', true)).toBe(false)
  })
})

describe('read aloud: the blocks of a chapter', () => {
  it('reads paragraphs, headings and list items as blocks of their own', () => {
    expect(startsBlock('p', 'block', 'none')).toBe(true)
    expect(startsBlock('h2', 'block', 'none')).toBe(true)
    expect(startsBlock('li', 'list-item', 'none')).toBe(true)
    expect(startsBlock('td', 'table-cell', 'none')).toBe(true)
  })

  it('reads the text of a line as part of its paragraph', () => {
    expect(startsBlock('span', 'inline', 'none')).toBe(false)
    expect(startsBlock('em', 'inline', 'none')).toBe(false)
    expect(startsBlock('span', 'inline-block', 'none')).toBe(false)
    expect(startsBlock('ruby', 'ruby', 'none')).toBe(false)
    expect(startsBlock('rb', 'ruby-base', 'none')).toBe(false)
  })

  it('reads a floated drop cap as the first letter of its word', () => {
    // a float makes the span a block (CSS blockifies it), but it is still part of the line
    expect(startsBlock('span', 'block', 'left')).toBe(false)
    expect(startsBlock('b', 'block', 'left')).toBe(false)
    expect(startsBlock('strong', 'block', 'right')).toBe(false)
    expect(startsBlock('a', 'block', 'left')).toBe(false)
    expect(startsBlock('font', 'block', 'left')).toBe(false)
    // a floated box of its own (a sidebar, a figure's caption) is still a block
    expect(startsBlock('div', 'block', 'left')).toBe(true)
    expect(startsBlock('p', 'block', 'right')).toBe(true)
  })
})
