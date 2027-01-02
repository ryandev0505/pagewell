import type { Card, Mention, Met, PeopleIndex, Place, Quote, SectionText } from './types'

/** What the window asks of the Worker, each with a number of its own, and what comes back. */
export interface Asked {
  id: number
  ask:
    | { what: 'index'; sections: SectionText[]; exclude: readonly string[] }
    | { what: 'mentions'; chapter: number }
    | { what: 'card'; name: string; until: Place }
    | { what: 'places'; name: string; until: Place; skip: number; count: number }
    | { what: 'met'; until: Place }
    | { what: 'exclude'; names: readonly string[] }
}
export interface Answer {
  id: number
  said?: unknown
  failed?: string
  count: number
}

/**
 * Has a Worker find the people of a book, and ask it about them: a long novel takes it a second.
 * Once closed it is gone, and what was still asked of it is never answered: it was of a book, or of
 * characters, that are no longer shown. `signal` closes it before it is done; `gone` is called when
 * it has come to an end of itself later on, and answers nothing more.
 */
export function indexPeople(sections: SectionText[], exclude: readonly string[], signal?: AbortSignal, gone?: () => void): Promise<PeopleIndex> {
  const worker = new Worker(new URL('./people.worker.ts', import.meta.url), { type: 'module', name: 'people' })
  const waiting = new Map<number, { done(said: unknown): void; fail(err: Error): void }>()
  let asked = 0
  let count = 0
  let closed = false
  let known = false
  const close = (): void => {
    closed = true
    worker.terminate()
    waiting.clear()
  }
  const ask = <T>(what: Asked['ask']): Promise<T> =>
    new Promise((done, fail) => {
      if (closed) return
      const id = ++asked
      waiting.set(id, { done: done as (said: unknown) => void, fail })
      worker.postMessage({ id, ask: what } satisfies Asked)
    })
  worker.onmessage = ({ data }: MessageEvent<Answer>) => {
    const question = waiting.get(data.id)
    waiting.delete(data.id)
    if (data.failed === undefined) {
      count = data.count
      question?.done(data.said)
    } else question?.fail(new Error(data.failed))
  }
  // (its file is missing, or it has run out of memory: it answers nothing more)
  worker.onerror = (e) => {
    const all = [...waiting.values()]
    close()
    for (const { fail } of all) fail(new Error(e.message || 'the Worker failed'))
    if (known) gone?.()
  }
  signal?.addEventListener('abort', close, { once: true })
  if (signal?.aborted) close()
  const index: PeopleIndex = {
    get count() {
      return count
    },
    mentions: (chapter) => ask<Mention[]>({ what: 'mentions', chapter }),
    card: (name, until) => ask<Card>({ what: 'card', name, until }),
    places: (name, until, skip, count) => ask<Quote[]>({ what: 'places', name, until, skip, count }),
    met: (until) => ask<Met[]>({ what: 'met', until }),
    exclude: (names) => ask<void>({ what: 'exclude', names }),
    close
  }
  return ask<void>({ what: 'index', sections, exclude }).then(
    () => {
      known = true
      return index
    },
    (err) => {
      close()
      throw err
    }
  )
}
