import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchWithMirror, type Fetcher } from '../src/main/store-fetch'

const BOOK = 'https://www.gutenberg.org/ebooks/11.epub3.images'
const MIRROR = 'https://gutenberg.pglaf.org/cache/epub/11/pg11-images-3.epub'

/** A fetcher that answers each URL as told, and records what was asked. */
function fakeFetch(answers: Record<string, 'ok' | 503 | 'fail' | 'hang'>): Fetcher & { asked: string[]; signals: (AbortSignal | undefined)[] } {
  const asked: string[] = []
  const signals: (AbortSignal | undefined)[] = []
  const fetcher = (url: string, init?: { signal?: AbortSignal }): Promise<Response> => {
    asked.push(url)
    signals.push(init?.signal)
    const answer = answers[url]
    if (answer === 'ok') return Promise.resolve(new Response(`body of ${url}`))
    if (answer === 503) return Promise.resolve(new Response('Temporarily Down for Maintenance', { status: 503 }))
    if (answer === 'fail') return Promise.reject(new Error('net::ERR_CONNECTION_RESET'))
    // takes the request and never answers, until aborted
    return new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)))
  }
  return Object.assign(fetcher, { asked, signals })
}

describe('fetching a free book or cover', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('takes it from www.gutenberg.org when that works', async () => {
    const fetcher = fakeFetch({ [BOOK]: 'ok' })
    expect(await (await fetchWithMirror(fetcher, BOOK)).text()).toBe(`body of ${BOOK}`)
    expect(fetcher.asked).toEqual([BOOK])
  })

  it('asks the mirror when www.gutenberg.org answers with an error or fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    for (const down of [503, 'fail'] as const) {
      const fetcher = fakeFetch({ [BOOK]: down, [MIRROR]: 'ok' })
      expect(await (await fetchWithMirror(fetcher, BOOK)).text()).toBe(`body of ${MIRROR}`)
      expect(fetcher.asked).toEqual([BOOK, MIRROR])
    }
  })

  it("asks the mirror when www.gutenberg.org doesn't answer in time", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const fetcher = fakeFetch({ [BOOK]: 'hang', [MIRROR]: 'ok' })
    const started = Date.now()
    expect(await (await fetchWithMirror(fetcher, BOOK, 50)).text()).toBe(`body of ${MIRROR}`)
    expect(Date.now() - started).toBeLessThan(2000)
    expect(fetcher.asked).toEqual([BOOK, MIRROR])
    expect(fetcher.signals[0]?.aborted).toBe(true)
  })

  it('lets a file that has started arriving take as long as it needs', async () => {
    const fetcher = fakeFetch({ [BOOK]: 'ok' })
    await fetchWithMirror(fetcher, BOOK, 20)
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(fetcher.signals[0]?.aborted).toBe(false)
  })

  it('leaves other hosts alone: no mirror, no time limit', async () => {
    const audio = 'https://archive.org/download/alice/alice_01.mp3'
    const fetcher = fakeFetch({ [audio]: 503 })
    expect((await fetchWithMirror(fetcher, audio, 20)).status).toBe(503)
    expect(fetcher.asked).toEqual([audio])
    expect(fetcher.signals).toEqual([undefined])
    await expect(fetchWithMirror(fakeFetch({ [audio]: 'fail' }), audio)).rejects.toThrow('ERR_CONNECTION_RESET')
  })
})
