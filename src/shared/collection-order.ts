import type { Collection } from './types'

/** The collections with one of them moved to stand before another, or last; the same list when it is there already. */
export function movedBefore(collections: Collection[], id: string, before: string | null): Collection[] {
  const from = collections.findIndex((c) => c.id === id)
  const others = collections.filter((c) => c.id !== id)
  const to = before === null ? others.length : others.findIndex((c) => c.id === before)
  if (from < 0 || to < 0 || to === from) return collections
  return [...others.slice(0, to), collections[from], ...others.slice(to)]
}
