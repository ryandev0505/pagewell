// Finds the people of a book and answers what is asked of them, away from the window (index-book.ts).

import type { Answer, Asked } from './index-book'
import { People } from './people'

const window = self as unknown as { onmessage: (e: MessageEvent<Asked>) => void; postMessage(answer: Answer): void }

let people: People | undefined

function answer({ ask }: Asked): unknown {
  if (ask.what === 'index') people = new People(ask.sections, { exclude: ask.exclude })
  if (!people) return undefined
  if (ask.what === 'mentions') return people.mentions(ask.chapter)
  if (ask.what === 'card') return people.card(ask.name, ask.until)
  if (ask.what === 'places') return people.places(ask.name, ask.until, ask.skip, ask.count)
  if (ask.what === 'met') return people.met(ask.until)
  if (ask.what === 'exclude') people.exclude(ask.names)
  return undefined
}

window.onmessage = ({ data }) => {
  // (all the names found, also those the reader has said are none: a novel of six with two of them out is one still)
  const count = (): number => people?.names.size ?? 0
  try {
    const said = answer(data)
    window.postMessage({ id: data.id, said, count: count() })
  } catch (err) {
    window.postMessage({ id: data.id, failed: String(err), count: count() })
  }
}
