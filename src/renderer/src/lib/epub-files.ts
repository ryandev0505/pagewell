import ePub, { Book } from 'epubjs'

/**
 * Opens an EPUB. `ready` fails when epub.js cannot open the file (no zip, no package
 * document): that it tells of only by an event, and its own promise never settles.
 */
export function openEpub(data: ArrayBuffer): { book: Book; ready: Promise<unknown> } {
  const book = ePub(data)
  const failed = new Promise<never>((_, reject) => (book as unknown as { on(event: string, f: (err: Error) => void): void }).on('openFailed', reject))
  return { book, ready: Promise.race([book.ready, failed]) }
}
