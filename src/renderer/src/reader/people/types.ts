/** A place in the book's text: the file of the chapter (its index in the spine) and the letter in that file's text (plain-text.ts). */
export interface Place { chapter: number; at: number }
export interface Mention extends Place { name: string; length: number }
/** The text of one file of the book, in the characters the page shows. `kind`: whether it is of the story at all. */
export interface SectionText { text: string; kind: 'story' | 'other'; headings: [from: number, to: number][] }
/** A sentence of the book, and where in it the name stands. */
export interface Quote { place: Place; text: string; name: [start: number, length: number] }
/** `told`: one to three passages that together say who it is, the most telling first (all there are, of somebody named three times or less; four, of somebody named four times in few words); `last`: their last scene, when it is none of those. */
export interface Card { name: string; also: string[]; times: number; first?: Place; told: Quote[]; last?: Quote; with: string[] }
export interface Met { name: string; times: number; first: Place }
/** What the window asks of the people of a book. */
export interface PeopleIndex {
  /** how many names the whole book has */
  readonly count: number
  /** the names that stand in a file, in order, those in its headings too: for the page to find what is pressed */
  mentions(chapter: number): Promise<Mention[]>
  /** who it is, as far as the story before `until` tells; `name` may be any words */
  card(name: string, until: Place): Promise<Card>
  /** every place they are named at before `until`, the latest first, a passage each (not two that overlap) */
  places(name: string, until: Place, skip: number, count: number): Promise<Quote[]>
  /** those named twice or more before `until`, the most often first */
  met(until: Place): Promise<Met[]>
  /** the names the reader has said are none */
  exclude(names: readonly string[]): Promise<void>
  close(): void
}
