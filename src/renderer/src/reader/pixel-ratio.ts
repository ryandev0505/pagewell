import { useSyncExternalStore } from 'react'

/** Screen pixels per CSS pixel: the display's scaling with the window's zoom. */
export function pixelRatio(): number {
  return window.devicePixelRatio || 1
}

// a resolution query matches one ratio: when it stops matching, watch the new one
function subscribe(changed: () => void): () => void {
  let query: MediaQueryList | null = null
  const watch = (): void => {
    query = window.matchMedia(`(resolution: ${pixelRatio()}dppx)`)
    query.addEventListener('change', onChange, { once: true })
  }
  const onChange = (): void => {
    watch()
    changed()
  }
  watch()
  return () => query?.removeEventListener('change', onChange)
}

/** pixelRatio() as a hook: follows the window to another screen, or a change of scaling. */
export function usePixelRatio(): number {
  return useSyncExternalStore(subscribe, pixelRatio)
}
