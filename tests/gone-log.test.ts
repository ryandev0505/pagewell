import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { GONE_LOG_LINES, goneLine, keepsCrashDumps, noteGone, windowOf } from '../src/main/gone-log'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pagewell-gone-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

const at = new Date('2026-12-19T13:05:00.123Z')

describe('the log of windows and processes that ended', () => {
  it('says when, which version, what, why and the exit code, in one line', () => {
    expect(goneLine({ what: 'reader', reason: 'crashed', exitCode: -1073741819 }, '1.10.1', at)).toBe(
      '2026-12-19T13:05:00.123Z 1.10.1 reader crashed 0xC0000005'
    )
    expect(goneLine({ what: 'Utility/Network Service', reason: 'oom', exitCode: 1 }, '1.10.1', at)).toBe(
      '2026-12-19T13:05:00.123Z 1.10.1 Utility/Network-Service oom 0x00000001'
    )
  })

  it('names a window by its kind alone, never by its book', () => {
    expect(windowOf('file:///C:/Program%20Files/Pagewell/resources/app.asar/out/renderer/index.html?window=reader&bookId=0f3a')).toBe('reader')
    expect(windowOf('file:///C:/x/index.html?window=library')).toBe('library')
    expect(windowOf('')).toBe('page')
    expect(windowOf('about:blank')).toBe('page')
  })

  it('keeps the last lines, in a folder of its own, and leaves out windows closed as usual', () => {
    const file = join(dir, 'logs', 'gone.log')
    noteGone(file, { what: 'library', reason: 'clean-exit', exitCode: 0 }, '1.10.1', at)
    expect(() => readFileSync(file)).toThrow()
    for (let i = 0; i < GONE_LOG_LINES + 5; i++) noteGone(file, { what: 'reader', reason: 'killed', exitCode: i }, '1.10.1', at)
    const lines = readFileSync(file, 'utf8').trimEnd().split('\n')
    expect(lines).toHaveLength(GONE_LOG_LINES)
    expect(lines[0]).toBe('2026-12-19T13:05:00.123Z 1.10.1 reader killed 0x00000005')
    expect(lines.at(-1)).toBe(`2026-12-19T13:05:00.123Z 1.10.1 reader killed 0x${(GONE_LOG_LINES + 4).toString(16).toUpperCase().padStart(8, '0')}`)
  })

  it('is never a reason to stop: a log that cannot be written is passed over', () => {
    // (a folder where the file should be)
    expect(() => noteGone(dir, { what: 'reader', reason: 'crashed', exitCode: 1 }, '1.10.1', at)).not.toThrow()
  })

  it('goes with crash dumps in test runs only', () => {
    expect(keepsCrashDumps({ PAGEWELL_TEST: '1' })).toBe(true)
    expect(keepsCrashDumps({})).toBe(false)
  })
})
