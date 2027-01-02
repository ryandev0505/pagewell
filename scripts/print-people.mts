// What the reader knows of the people of a few books, one thing a line, to be compared before and
// after a change to src/renderer/src/reader/people. Its rules lean on each other, and the tests see
// only some of what one of them does:
//
//   npx tsx scripts/print-people.mts > before.txt
//   (the change)
//   npx tsx scripts/print-people.mts > after.txt
//   git diff --no-index before.txt after.txt
//
// The books are the two classics of e2e/fixtures and the pages of tests/people-pages.ts, one of each
// kind of novel. For each: every name and how often it is used; whose name is whose, by what the
// story has told up to a few places; and some cards there, main characters and others.

import { People } from '../src/renderer/src/reader/people/people.ts'
import type { Quote, SectionText } from '../src/renderer/src/reader/people/types.ts'
import * as books from '../tests/people-books.ts'
import * as pages from '../tests/people-pages.ts'

const CARDS = 30

function print(title: string, sections: SectionText[], shares: number[]): void {
  const people = new People(sections)
  const line = (...words: (string | number)[]): void => console.log([title, ...words].join(' '))
  // (by name, not by number: one that is found or lost moves no other line)
  for (const [name, times] of [...people.names].sort(([a], [b]) => (a < b ? -1 : 1))) line('name', name, times)
  for (const share of shares) {
    const place = `${Math.round(share * 100)}%`
    const until = books.placeAt(sections, share)
    const met = people.met(until)
    for (const names of met.map(({ name }) => [name, ...people.card(name, until).also]).filter(({ length }) => length > 1).sort(([a], [b]) => (a < b ? -1 : 1))) line(place, 'one person', names.join(' = '))
    const quote = ({ text, name: [at, length] }: Quote): string => `${text.slice(0, at)}【${text.slice(at, at + length)}】${text.slice(at + length)}`
    for (let i = 0; i < Math.min(CARDS, met.length); i++) {
      // (half of them those named most, the others from all the rest)
      const { name, times } = met[i < CARDS / 2 || met.length <= CARDS ? i : Math.floor(CARDS / 2 + ((i - CARDS / 2) * (met.length - CARDS / 2)) / (CARDS / 2))]
      const { told, last, with: company } = people.card(name, until)
      line(place, 'card', name, times, 'with', company.join('、'))
      for (const one of told) line(place, 'card', name, 'told', quote(one))
      if (last) line(place, 'card', name, 'last', quote(last))
    }
  }
}

print('紅樓夢', books.hongloumeng(), [0.02, 0.1, 0.4, 0.99])
print('西遊記', await books.xiyouji(), [0.02, 0.1, 0.4, 0.99])
for (const [title, page] of Object.entries(pages)) if (typeof page === 'string') print(title, books.book(page), [1])
