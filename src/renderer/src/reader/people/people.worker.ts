// Finds the people of a book and answers what is asked of them, away from the window (index-book.ts).

import type { Answer, Asked } from './index-book'
import { People } from './people'

const window = self as unknown as { onmessage: (e: MessageEvent<Asked>) => void; postMessage(answer: Answer): void }

let people: People | undefined
/** how many names there are but for those the reader has said are none */
let count = 0

function counted(exclude: readonly string[]): number {
  const out = new Set(exclude)
  return [...(people?.names.keys() ?? [])].filter((name) => !out.has(name)).length
}

function answer({ ask }: Asked): unknown {
  if (ask.what === 'index') {
    people = new People(ask.sections, { exclude: ask.exclude })
    count = counted(ask.exclude)
  }
  if (!people) return undefined
  if (ask.what === 'mentions') return people.mentions(ask.chapter)
  if (ask.what === 'card') return people.card(ask.name, ask.until)
  if (ask.what === 'met') return people.met(ask.until)
  if (ask.what === 'exclude') {
    people.exclude(ask.names)
    count = counted(ask.names)
  }
  return undefined
}

window.onmessage = ({ data }) => {
  try {
    const said = answer(data)
    window.postMessage({ id: data.id, said, count })
  } catch (err) {
    window.postMessage({ id: data.id, failed: String(err), count })
  }
}
