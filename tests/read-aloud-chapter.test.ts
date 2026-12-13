import { describe, expect, it } from 'vitest'
import { startsBlock } from '../src/renderer/src/reader/read-aloud/chapter-text'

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
