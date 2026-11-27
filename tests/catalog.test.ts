import { describe, expect, it } from 'vitest'
import { displayAuthor, fromGutendex, fromLibriVox, stripHtml } from '../src/renderer/src/lib/catalog'

describe('free catalogues', () => {
  it('maps Gutendex books and skips ones without an EPUB', () => {
    expect(fromGutendex({ id: 11, title: 'Alice', authors: [{ name: 'Carroll, Lewis' }], formats: {} })).toBeNull()
    expect(
      fromGutendex({
        id: 11,
        title: 'Alice',
        authors: [{ name: 'Carroll, Lewis' }],
        formats: { 'application/epub+zip': 'https://www.gutenberg.org/ebooks/11.epub3.images' }
      })
    ).toMatchObject({ source: 'gutenberg:11', author: 'Lewis Carroll', kind: 'ebook' })
  })

  it('maps LibriVox audiobooks to streamable chapter tracks', () => {
    const item = fromLibriVox({
      id: '52',
      title: 'Bleak  House',
      authors: [{ first_name: 'Charles', last_name: 'Dickens' }],
      description: '<p>A novel&nbsp;by <b>Dickens</b></p>',
      sections: [
        { title: 'Chapter 1', listen_url: 'https://archive.org/download/bleak/01.mp3', playtime: '1800' },
        { title: 'Chapter 2', listen_url: '' }
      ]
    })
    expect(item).toMatchObject({
      kind: 'audiobook',
      source: 'librivox:52',
      title: 'Bleak House',
      author: 'Charles Dickens',
      tracks: [{ title: 'Chapter 1', url: 'https://archive.org/download/bleak/01.mp3', duration: 1800 }]
    })
    expect(fromLibriVox({ id: '1', title: 'Empty', sections: [] })).toBeNull()
  })

  it('formats authors and strips HTML descriptions', () => {
    expect(displayAuthor("Wu, Cheng'en")).toBe("Cheng'en Wu")
    expect(stripHtml('One<br/>Two &amp; <i>three</i>')).toBe('One\nTwo & three')
  })
})
