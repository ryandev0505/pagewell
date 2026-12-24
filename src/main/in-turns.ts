/** How long the work of a turn goes on, and how long the app then has for everything else. */
const TURN_MS = 10
const PAUSE_MS = 5

/**
 * Does work that comes in small steps without the app standing still meanwhile: every window
 * waits for the main process. Each `yield` is a place where it may pause.
 */
export async function inTurns<T>(steps: Generator<void, T>): Promise<T> {
  let since = Date.now()
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
    if (Date.now() - since < TURN_MS) continue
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
