import { describe, expect, it } from 'vitest'
import { profilesToDelete, type Profile, type TestLike } from '../e2e/profiles'

describe('the profiles of the end-to-end tests', () => {
  const passed: TestLike = { status: 'passed', expectedStatus: 'passed' }
  const failed: TestLike = { status: 'failed', expectedStatus: 'passed' }
  const failsAsMeant: TestLike = { status: 'failed', expectedStatus: 'failed' }
  const under: TestLike = { status: 'passed', expectedStatus: 'passed' }
  const profile = (dir: string, tests: TestLike[], p: Partial<Profile> = {}): Profile => ({ dir, ours: true, open: false, tests: new Set(tests), ...p })

  it('go once their app has closed and every test run with it went as expected', () => {
    const all = [
      profile('passed', [passed, failsAsMeant]),
      profile('failed', [passed, failed]),
      profile('open', [passed], { open: true }),
      profile('under way', [passed, under]),
      profile('given', [passed], { ours: false }),
      profile('no test', [])
    ]
    expect(profilesToDelete(all, under).map((p) => p.dir)).toEqual(['passed', 'no test'])
  })
})
