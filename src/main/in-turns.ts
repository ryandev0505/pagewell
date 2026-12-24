/** How long the app has for everything else between two turns. */
const PAUSE_MS = 5

/**
 * Does work that comes in small steps without the app standing still meanwhile: every window
 * waits for the main process. Each `yield` is a place where it may pause; a turn goes on for
 * `turnMs` (longer, it is done sooner: for work the reader waits for).
 */
export async function inTurns<T>(steps: Generator<void, T>, turnMs = 10): Promise<T> {
  let since = Date.now()
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
    if (Date.now() - since < turnMs) continue
    await new Promise((resume) => setTimeout(resume, PAUSE_MS))
    since = Date.now()
  }
}

/** Does all of it at once. */
export function atOnce<T>(steps: Generator<void, T>): T {
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
  }
}
