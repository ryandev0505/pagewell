import { describe, expect, it } from 'vitest'
import { gutenbergMirror } from '../src/shared/gutenberg-mirror'

describe('gutenbergMirror', () => {
  it('maps cached files (covers) to the same path on the PGLAF mirror', () => {
    expect(gutenbergMirror('https://www.gutenberg.org/cache/epub/11/pg11.cover.medium.jpg')).toBe(
      'https://gutenberg.pglaf.org/cache/epub/11/pg11.cover.medium.jpg'
    )
  })

  it('maps the EPUB links Gutendex gives to the cached files they redirect to', () => {
    expect(gutenbergMirror('https://www.gutenberg.org/ebooks/11.epub3.images')).toBe(
      'https://gutenberg.pglaf.org/cache/epub/11/pg11-images-3.epub'
    )
    expect(gutenbergMirror('https://www.gutenberg.org/ebooks/23962.epub.images')).toBe(
      'https://gutenberg.pglaf.org/cache/epub/23962/pg23962-images.epub'
    )
    expect(gutenbergMirror('https://www.gutenberg.org/ebooks/23962.epub.noimages')).toBe(
      'https://gutenberg.pglaf.org/cache/epub/23962/pg23962.epub'
    )
  })

  it('also accepts gutenberg.org without www, and plain http', () => {
    expect(gutenbergMirror('http://gutenberg.org/ebooks/11.epub3.images')).toBe(
      'https://gutenberg.pglaf.org/cache/epub/11/pg11-images-3.epub'
    )
  })

  it('has no mirror for other hosts or other kinds of links', () => {
    expect(gutenbergMirror('https://archive.org/download/bleak/01.mp3')).toBeNull()
    expect(gutenbergMirror('https://www.gutenberg.org/ebooks/11')).toBeNull()
    expect(gutenbergMirror('https://www.gutenberg.org/ebooks/11.txt.utf-8')).toBeNull()
    expect(gutenbergMirror('https://evil.example/cache/epub/11/pg11.epub')).toBeNull()
    expect(gutenbergMirror('https://www.gutenberg.org.evil.example/cache/epub/11/x.epub')).toBeNull()
    expect(gutenbergMirror('not a url')).toBeNull()
  })

  it('keeps ids numeric, so a crafted path cannot leave /cache/epub/', () => {
    expect(gutenbergMirror('https://www.gutenberg.org/cache/epub/../../etc/passwd')).toBeNull()
    expect(gutenbergMirror('https://www.gutenberg.org/ebooks/..%2F11.epub3.images')).toBeNull()
  })
})
