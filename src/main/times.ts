// The times of changes, beside what was changed in a library's files: they tell which of two PCs' is the later.

/** The time a list has for something (taken away, changed), or 0. A file may hold anything. */
export function timeOf(times: object | undefined, key: string): number {
  const at: unknown = times && typeof times === 'object' && Object.hasOwn(times, key) ? (times as Record<string, unknown>)[key] : 0
  return typeof at === 'number' && at > 0 && at <= Number.MAX_SAFE_INTEGER ? at : 0
}

/** Now, but later than a time that a PC whose clock is ahead may have noted. */
export const laterThan = (at: number): number => Math.max(Date.now(), at + 1)
