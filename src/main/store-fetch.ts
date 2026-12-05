import { GUTENBERG_WAIT_MS, gutenbergMirror } from '../shared/gutenberg-mirror'

export type Fetcher = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>

/**
 * Fetches a store file, from Project Gutenberg's mirror when www.gutenberg.org fails,
 * answers with an error, or hasn't started answering after `waitMs`. Only the wait for
 * the answer is limited: a big book may take as long as it needs to arrive.
 */
export async function fetchWithMirror(fetcher: Fetcher, url: string, waitMs = GUTENBERG_WAIT_MS): Promise<Response> {
  const mirror = gutenbergMirror(url)
  if (!mirror) return fetcher(url)
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(new Error(`no answer in ${waitMs} ms`)), waitMs)
  try {
    const res = await fetcher(url, { signal: abort.signal })
    if (res.ok) return res
    await res.body?.cancel().catch(() => undefined)
    console.warn(`${url} answered ${res.status}; trying ${mirror}`)
  } catch (err) {
    console.warn(`${url} failed; trying ${mirror}`, err)
  } finally {
    clearTimeout(timer)
  }
  return fetcher(mirror)
}
