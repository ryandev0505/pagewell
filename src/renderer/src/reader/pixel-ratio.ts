import { useSyncExternalStore } from 'react'

/** Screen pixels per CSS pixel: the display's scaling with the window's zoom. */
export function pixelRatio(): number {
  return window.devicePixelRatio || 1
}

/** How often the ratio is looked at besides: a resolution query's change event can be missed. */
const CHECK_MS = 2000

// a resolution query matches one ratio: when it stops matching, watch the new one. Its change
// event didn't always come (the packaged app on CI, the ratio changed and the query matching
// it), so the ratio is also looked at now and then, which costs next to nothing.
function subscribe(changed: () => void): () => void {
  let query: MediaQueryList | null = null
  let seen = pixelRatio()
  const watch = (): void => {
    query?.removeEventListener('change', onChange)
    seen = pixelRatio()
    query = window.matchMedia(`(resolution: ${seen}dppx)`)
    query.addEventListener('change', onChange, { once: true })
  }
  const onChange = (): void => {
    watch()
    changed()
  }
  const timer = setInterval(() => {
    if (pixelRatio() !== seen) onChange()
  }, CHECK_MS)
  watch()
  return () => {
    clearInterval(timer)
    query?.removeEventListener('change', onChange)
  }
}

/** pixelRatio() as a hook: follows the window to another screen, or a change of scaling. */
export function usePixelRatio(): number {
  return useSyncExternalStore(subscribe, pixelRatio)
}
