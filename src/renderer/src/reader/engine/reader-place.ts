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

/** Where a CFI points in a chapter shown; null when it points at nothing there. */
export function rangeOf(contents: Contents, cfi: string): Range | null {
  try {
    return contents.range(cfi)
  } catch {
    return null
  }
}
