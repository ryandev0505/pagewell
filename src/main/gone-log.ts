// A line for each window or process of Pagewell's that ended without being closed: what is
// known of it afterwards, as the app keeps no crash dumps. The file stays on the PC (PRIVACY.md).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname } from 'path'

/** The lines kept: the last ones. */
export const GONE_LOG_LINES = 200

export interface Gone {
  /** which window (reader, library, audio) or which process (GPU, Utility/Network Service) */
  what: string
  /** Chromium's: crashed, oom, killed, launch-failed, integrity-failure… */
  reason: string
  exitCode: number
}

/** One line: when, the version, what ended, why, and its exit code in hex. Nothing of the reader's. */
export function goneLine(gone: Gone, version: string, at: Date): string {
  // (one word each, whatever a process is called)
  const word = (text: string): string => text.trim().replace(/\s+/g, '-') || '-'
  const code = `0x${(gone.exitCode >>> 0).toString(16).toUpperCase().padStart(8, '0')}`
  return [at.toISOString(), word(version), word(gone.what), word(gone.reason), code].join(' ')
}

/** Adds a line to the log, keeping the last `keep`. A window closed as usual is no news. Never throws. */
export function noteGone(file: string, gone: Gone, version: string, at = new Date(), keep = GONE_LOG_LINES): void {
  if (gone.reason === 'clean-exit') return
  const line = goneLine(gone, version, at)
  console.error('Ended unexpectedly:', line)
  try {
    mkdirSync(dirname(file), { recursive: true })
    const before = existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : []
    writeFileSync(file, [...before, line].slice(-keep).join('\n') + '\n')
  } catch (err) {
    console.error('Could not write', file, err)
  }
}

/** Which window a page is, from the address the app gives it (only that: the rest names a book). */
export function windowOf(url: string): string {
  try {
    return new URL(url).searchParams.get('window') ?? 'page'
  } catch {
    return 'page'
  }
}

/**
 * Whether crashes leave a dump: in test runs only, in the run's own profile, for a page that
 * crashed in a test to tell what happened. The app as shipped keeps none: a page's dump can hold
 * the text being read.
 */
export const keepsCrashDumps = (env: NodeJS.ProcessEnv): boolean => env.PAGEWELL_TEST === '1'
