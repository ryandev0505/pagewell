/** CFIs as the places a reader is at (epub-engine.ts `place`). */
import { EpubCFI } from 'epubjs'
import type Contents from 'epubjs/types/contents'

/** The CFI of the letter a text's CFI points at (a passage's, of its first); null for an element's. */
export function cfiOfLetter(target: string): string | null {
  const cfi = new EpubCFI(target) as unknown as {
    range: boolean
    path: { terminal?: { offset: number | null } | null }
    collapse(toStart: boolean): void
    toString(): string
  }
  const passage = cfi.range
  if (passage) cfi.collapse(true)
  if (cfi.path.terminal?.offset == null) return null
  return passage ? cfi.toString() : target
}

/**
 * What epub.js can be given for a CFI from outside the reader (a place an older version or
 * another reader saved): the CFI itself; the index of its chapter when it names no step inside
 * it (epubcfi(/6/10), epubcfi(/6/10!)), which epub.js can't read; or null when it names no
 * chapter at all. (epub.js threw while reading such a CFI in the queue that shows pages: what
 * waited for the page never heard, and the book stayed on its loading ring.)
 */
export function placeOfCfi(cfi: string): string | number | null {
  const chapterOnly = /^epubcfi\(\/\d+\/(\d+)(?:\[[^\]]*\])?!?\)$/.exec(cfi)
  if (chapterOnly) {
    const step = Number(chapterOnly[1])
    return step >= 2 && step % 2 === 0 ? step / 2 - 1 : null
  }
  try {
    return (new EpubCFI(cfi) as unknown as { spinePos: number }).spinePos >= 0 ? cfi : null
  } catch {
    return null
  }
}

/** Where a CFI points in a chapter shown; null when it points at nothing there. */
export function rangeOf(contents: Contents, cfi: string): Range | null {
  try {
    return contents.range(cfi)
  } catch {
    return null
  }
}
