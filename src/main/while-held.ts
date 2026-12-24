import { errorCode } from '../shared/data-safety'

/** Does something to a file, and again while another program holds it. */
export async function whileHeld<T>(act: () => Promise<T>, ms: number): Promise<T> {
  const until = Date.now() + ms
  for (let wait = 50; ; wait *= 2) {
    try {
      return await act()
    } catch (err) {
      if (!/^E(BUSY|PERM|ACCES)$/.test(errorCode(err)) || Date.now() + wait > until) throw err
      await new Promise((done) => setTimeout(done, wait))
    }
  }
}

/** Waits with the whole process: only for a moment, and only where nothing else can be done. */
export function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}
